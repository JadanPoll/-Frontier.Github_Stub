import {analyzeAST,unresolved,trapStub} from './analysis.mjs';
import {createWasi} from './vendor/wasi-host.mjs';

const TOOLCHAIN='https://cdn.jsdelivr.net/npm/@yowasp/clang@21.1.4-3/gen/bundle.js';
let toolchain;
const emit=(type,data={})=>self.postMessage({type,...data});
const text=(chunks)=>{const decoder=new TextDecoder();return chunks.map(c=>decoder.decode(c,{stream:true})).join('')+decoder.decode();};
const set=(root,path,value)=>{const parts=path.split('/');let dir=root;for(const part of parts.slice(0,-1)){if(!Object.hasOwn(dir,part))Object.defineProperty(dir,part,{value:{},enumerable:true,writable:true,configurable:true});dir=dir[part];}Object.defineProperty(dir,parts.at(-1),{value,enumerable:true,writable:true,configurable:true});};
const flags=s=>String(s||'').match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map(x=>x.replace(/["']/g,''))||[];
function vfs(s){
  const files={};for(const [path,contents] of Object.entries(s.files))set(files,'repo/'+path,contents);
  return files;
}
function compilerFlags(s){return ['-std=gnu17','-fno-color-diagnostics','-I/repo',...s.includeDirs.map(d=>'-I/repo/'+d),...flags(s.cflags)];}
async function clang(args,files){
  const out=[],err=[];let output,error;
  try{
    toolchain??=await import(TOOLCHAIN);
    output=await toolchain.runClang(['clang',...args],files,{decodeASCII:false,stdout:b=>{if(b)out.push(new Uint8Array(b));},stderr:b=>{if(b)err.push(new Uint8Array(b));},fetchProgress:p=>{if(p.totalLength)emit('progress',{percent:Math.round(100*p.doneLength/p.totalLength)});}});
  }catch(e){error=e;}
  return {output,error,stdout:text(out),stderr:text(err),args};
}
const stage=(name,r)=>({stage:name,command:['clang',...r.args],stdout:name==='analysis'?'':r.stdout,stderr:r.stderr,...(r.error?{error:String(r.error)}:{})});
const fail=(name,r,extra={})=>emit('result',{report:{status:'blocked',barrier:{stage:name,diagnostic:r.stderr||String(r.error||'Expected output missing')},...extra}});
self.onmessage=async({data:s})=>{
  let current='toolchain';let stages=[];
  try{
    if(s.type==='analyze'){
      current='analysis';emit('stage',{stage:current});
      const r=await clang([...compilerFlags(s),'-Xclang','-ast-dump=json','-fsyntax-only','/repo/'+s.path],vfs(s));
      if(r.error){fail(current,r,{stages:[stage(current,r)]});return;}
      const result=analyzeAST(JSON.parse(r.stdout),'/repo/'+s.path);
      emit('analysis',{...result,diagnostics:r.stderr});return;
    }
    if(s.type!=='run')return;
    const files=vfs(s);
    const include='#include "/repo/'+s.path.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"\n';
    files['frontier_driver.c']=(s.target==='main'?include:'#define main frontier_original_main\n'+include+'#undef main\n')+'\n'+(s.stub||'')+'\n'+(s.target==='main'?'':s.driver);
    current='compile';emit('stage',{stage:current});
    let r=await clang([...compilerFlags(s),'-O0','-ffunction-sections','-fdata-sections','-c','frontier_driver.c','-o','frontier.o'],files);
    stages.push(stage(current,r));if(r.error||!r.output?.['frontier.o']){fail(current,r,{stages});return;}
    const linkFiles={'frontier.o':r.output['frontier.o']};const objects=['frontier.o'];
    // Explicitly retained source files are compiled separately, preserving normal translation-unit boundaries.
    for(const [i,path] of (s.extra||[]).entries()){
      const obj='extra'+i+'.o';r=await clang([...compilerFlags(s),'-O0','-ffunction-sections','-fdata-sections','-c','/repo/'+path,'-o',obj],vfs(s));
      stages.push(stage('compile '+path,r));if(r.error||!r.output?.[obj]){fail('compile '+path,r,{stages});return;}
      linkFiles[obj]=r.output[obj];objects.push(obj);
    }
    current='link';emit('stage',{stage:current});
    r=await clang([...objects,'-Wl,--gc-sections',...flags(s.ldflags),'-o','frontier.wasm'],linkFiles);
    stages.push(stage(current,r));
    if(r.error||!r.output?.['frontier.wasm']){
      const missing=unresolved(r.stderr);
      const suggestions=missing.map(name=>({name,code:trapStub((s.declarations||[]).find(d=>d.name===name))})).filter(x=>x.code);
      fail(current,r,{stages,unresolvedSymbols:missing,suggestions});return;
    }
    current='instantiate';emit('stage',{stage:current});
    const binary=r.output['frontier.wasm'],module=await WebAssembly.compile(binary);
    const imports=WebAssembly.Module.imports(module);let stdout='',stderr='';const limit=100000;
    const wasi=createWasi({args:['frontier'],stdin:new TextEncoder().encode(s.stdin||''),write:(fd,t)=>{if(fd===2)stderr=(stderr+t).slice(0,limit);else stdout=(stdout+t).slice(0,limit);}});
    const instance=await WebAssembly.instantiate(module,wasi.imports);
    current='execute';emit('stage',{stage:current});
    try{
      const exit=wasi.start(instance);stages.push({stage:current,exit,stdout,stderr});
      emit('result',{report:{status:exit===0?'driver_passed':'driver_failed',exit,wasmBytes:binary.byteLength,imports,stages}});
    }catch(e){
      stages.push({stage:current,stdout,stderr,error:String(e)});
      emit('result',{report:{status:'blocked',barrier:{stage:current,diagnostic:String(e),note:'A trap may be an intentionally unmodeled dependency; inspect replacements.'},imports,stages}});
    }
  }catch(e){emit('result',{report:{status:'blocked',barrier:{stage:current,diagnostic:String(e)},stages}});}
};
