// Run after placing the original release ZIP in dist/. No external requests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {fileURLToPath} from 'node:url';
import JSZip from 'jszip';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const file='dist/Knowledge4Agent-Qwen.zip';
const catalog=fs.readFileSync('models/catalog.js','utf8');
const pin=JSON.parse(catalog.slice(catalog.indexOf('['),catalog.lastIndexOf(']')+1)).find(m=>m.id==='qwen-05');
const hash=b=>createHash('sha256').update(b).digest('hex');
{
  const raw=fs.readFileSync(file);
  assert.equal(hash(raw),pin.sha256);
  const zip=await JSZip.loadAsync(raw);
  const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
  for(const [name,entry] of Object.entries(manifest.entries)){
    assert.equal(hash(await zip.file(name).async('nodebuffer')),entry.sha256,name);
    if(name.startsWith('model-notices/')){
      const local=name==='model-notices/README.md'?'models/model-notices/Qwen-original.md':'models/'+name;
      assert.equal(entry.sha256,hash(fs.readFileSync(local)));
    }
  }
  for(const name of Object.keys(JSON.parse(fs.readFileSync('models/model-notices/sources.json'))))assert.ok(manifest.entries['model-notices/'+name]);
  assert.equal(hash(raw.subarray(...pin.weights)),pin.modelSHA);
  assert.equal(hash(raw.subarray(...pin.worker)),pin.workerSHA);
  assert.equal(hash(raw.subarray(...pin.wasm)),pin.wasmSHA);
  console.log('PASS model ZIP, model, JS, WASM and notices',pin.sha256);
}
const browser=await chromium.launch({channel:process.env.K4A_BROWSER||'chrome'});
try{
  const ctx=await browser.newContext({offline:true});
  const page=await ctx.newPage();
  const requests=[];
  page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.method())});
  await page.goto(new URL('../index.html',import.meta.url).href);
  await page.evaluate(()=>{const f=document.createElement('input');f.type='file';f.id='probe';f.hidden=true;document.body.append(f)});
  await page.locator('#probe').setInputFiles(file);
  const result=await page.evaluate(async offsets=>{
    const api=window.KnowledgeModel,file=document.querySelector('#probe').files[0];
    let workers=0;
    const OriginalWorker=window.Worker;
    window.Worker=class extends OriginalWorker{constructor(...args){workers++;super(...args)}};
    const failed=[];
    for(const offset of offsets){
      const v=new Uint8Array(await file.slice(offset,offset+1).arrayBuffer());
      v[0]^=1;
      const corrupt=new Blob([file.slice(0,offset),v,file.slice(offset+1)]);
      try{await api.load(corrupt)}catch(e){failed.push(e instanceof Error && !!e.message)}
      if(api.ready)throw Error('Accepted corrupted archive');
    }
    window.Worker=OriginalWorker;
    return {failed,workers};
  },[pin.worker[0],pin.wasm[0],pin.weights[0]+20000000,pin.bytes-1]);
  assert.deepEqual(result,{failed:[true,true,true,true],workers:0});
  assert.deepEqual(requests,[]);
  console.log('PASS modified worker, WASM, model and trailing bytes rejected before worker creation');
}finally{await browser.close()}
