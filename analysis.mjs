// Clang AST JSON -> function definitions and conservative references. No C regex parser.
export function analyzeAST(ast,path){
  const defs=new Map(),decls=new Map(),globals=new Map(),byId=new Map();
  const norm=s=>String(s||'').replace(/^\//,'').replace(/^\.\//,'');
  const own=n=>{const l=n.loc?.expansionLoc||n.loc||{};return l.offset!==undefined&&!l.includedFrom&&(!l.file||norm(l.file)===norm(path));};
  const walk=(n,fn)=>{if(!n||typeof n!=='object')return;fn(n);for(const x of n.inner||[])walk(x,fn);};
  const body=n=>(n.inner||[]).find(x=>x.kind==='CompoundStmt');
  for(const n of ast.inner||[]){
    if(n.kind==='FunctionDecl'&&n.name){
      const d={name:n.name,type:n.type?.qualType||'',params:(n.inner||[]).filter(x=>x.kind==='ParmVarDecl').map(p=>({name:p.name||'',type:p.type?.qualType||''})),variadic:!!n.variadic,storage:n.storageClass||'',body:!!body(n)};
      if(!decls.has(n.name)||d.body)decls.set(n.name,d);
      if(body(n)&&own(n))defs.set(n.name,{...d,node:n});
    }else if(n.kind==='VarDecl'&&n.name){
      const d={name:n.name,type:n.type?.qualType||'',external:n.storageClass==='extern'&&!(n.inner||[]).length};
      globals.set(n.name,d);if(n.id)byId.set(n.id,d);
    }
  }
  const targets=[];
  for(const [name,d] of defs){
    const refs=new Map(),seen=new Set();let indirect=0;
    const visit=key=>{
      if(seen.has(key))return;seen.add(key);const n=defs.get(key)?.node;if(!n)return;
      walk(body(n),x=>{
        if(x.kind==='CallExpr'){
          const callee=x.inner?.[0];let direct=false;
          walk(callee,y=>{if(y.kind==='DeclRefExpr'&&y.referencedDecl?.kind==='FunctionDecl')direct=true;});
          if(!direct)indirect++;
        }
        if(x.kind!=='DeclRefExpr')return;
        const r=x.referencedDecl;if(!r?.name)return;
        if(r.kind==='FunctionDecl'){
          if(defs.has(r.name)){if(r.name!==name)refs.set(r.name,{name:r.name,kind:'local function',type:decls.get(r.name)?.type||''});visit(r.name);}
          else refs.set(r.name,{name:r.name,kind:decls.get(r.name)?.body?'header function':'external function',type:r.type?.qualType||''});
        }else if(r.kind==='VarDecl'&&byId.has(r.id)){
          const g=byId.get(r.id);refs.set(r.name,{name:r.name,kind:g.external?'external data':'global state',type:g.type});
        }
      });
    };
    visit(name);const {node,...meta}=d;
    targets.push({...meta,references:[...refs.values()].sort((a,b)=>a.kind.localeCompare(b.kind)||a.name.localeCompare(b.name)),indirectCalls:indirect});
  }
  return {targets,declarations:[...decls.values()]};
}

export function unresolved(text){return [...new Set([...text.matchAll(/undefined symbol:\s*([^\s\r\n]+)/g)].map(m=>m[1]))];}

// Only synthesize declarators that can be represented unambiguously by a simple C type.
export function trapStub(d){
  if(!d||d.body||d.variadic||!/^[_a-zA-Z]\w*$/.test(d.name))return null;
  const ret=d.type.split('(')[0].trim();
  const simple=t=>/^(?:[A-Za-z_]\w*[\s*]*)+$/.test(t)&&!/\b(?:__attribute__|typeof|_Atomic)\b/.test(t);
  if(!simple(ret)||!d.params.every(p=>simple(p.type)))return null;
  return '#include <stdio.h>\n'+(d.storage==='static'?'static ':'')+ret+' '+d.name+'('+ (d.params.map((p,i)=>p.type+' stub_arg_'+i).join(', ')||'void') +') {\n  fprintf(stderr, "Unmodeled dependency: '+d.name+'\\n");\n  __builtin_trap();\n}\n';
}
