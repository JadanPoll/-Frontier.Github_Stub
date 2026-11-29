import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage();
  page.on('console',m=>console.log('browser:',m.text()));
  page.on('pageerror',e=>console.log('page error:',e));
  await page.goto('http://127.0.0.1:8765');
  // Test the actual CDN compiler in a real worker, not a JS stand-in.
  const reports=await page.evaluate(async()=>{
    const worker=new Worker('./compiler-worker.mjs',{type:'module'});
    const request=payload=>new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('worker timeout')),180000);
      worker.onmessage=({data:m})=>{if(m.type==='result'||m.type==='analysis'){clearTimeout(timeout);resolve(m);}};
      worker.onerror=e=>{clearTimeout(timeout);reject(Error(e.message));};
      worker.postMessage(payload);
    });
    const spec={path:'probe.c',files:{'probe.c':'extern int dependency(int); static int unused(void){return dependency(9);} int target(int x){return dependency(x)+1;}'},includeDirs:[],cflags:''};
    try{
      const analysis=await request({type:'analyze',...spec});
      if(analysis.type!=='analysis')return {analysis};
      const input={...spec,type:'run',target:'target',driver:'int main(void){return target(6)!=13;}',declarations:analysis.declarations};
      const missing=await request(input);
      const real=await request({...input,stub:'int dependency(int x){return x*2;}'});
      const trap=await request({...input,stub:'int dependency(int x){__builtin_trap();}'});
      return {analysis,missing,real,trap};
    }finally{worker.terminate();}
  });
  console.log(JSON.stringify(reports,null,2));
  assert.equal(reports.analysis.type,'analysis');
  assert(reports.analysis.targets.find(t=>t.name==='target').references.some(r=>r.name==='dependency'));
  assert.equal(reports.missing.report.barrier.stage,'link');
  assert(reports.missing.report.unresolvedSymbols.includes('dependency'));
  assert.equal(reports.real.report.status,'driver_passed');
  assert.equal(reports.trap.report.barrier.stage,'execute');
  await page.locator('#open').click();
  await page.waitForFunction(()=>Array.from(document.querySelector('#target').options).some(o=>o.value==='adler32'),{},{timeout:180000});
  await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#log').textContent.includes('"status": "driver_passed"'),{},{timeout:180000});
  assert((await page.locator('#log').textContent()).includes('11e60398'));
  console.log('Real upstream zlib browser flow passed.');
  await page.locator('#file').selectOption('uncompr.c');
  await page.waitForFunction(()=>document.querySelector('#target').value==='uncompress2'&&!document.querySelector('#run').disabled,{},{timeout:180000});
  await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#log').textContent.includes('"unresolvedSymbols"'),{},{timeout:180000});
  const failure=JSON.parse(await page.locator('#log').textContent());
  assert.equal(failure.barrier.stage,'link');
  for(const name of ['inflateInit_','inflate','inflateEnd'])assert(failure.unresolvedSymbols.includes(name));
  assert(failure.suggestions.length>0);
  console.log('Actual zlib dependency boundary exposed.');

}finally{await browser.close();}
