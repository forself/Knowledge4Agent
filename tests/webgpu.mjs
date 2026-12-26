// Local integration against the original model ZIPs. With --hardware this
// also exercises real WebGPU work before interrupting a subsequent request.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const flag=key=>process.argv.includes(key);
const arg=(key,fallback)=>flag(key)?process.argv[process.argv.indexOf(key)+1]:fallback;
const project=fileURLToPath(new URL('../',import.meta.url));
const root=path.resolve(arg('--root',project));
const packs=path.resolve(arg('--packs',path.join(project,'../Model4Agent/dist')));
const url=new URL(arg('--url',pathToFileURL(path.join(root,'index.html')).href));
url.hash='private';
const offline=url.protocol==='file:',width=Number(arg('--width',390)),touch=width<=820;
const hardware=flag('--hardware');
const channel=flag('--edge')?'msedge':'chrome';
const log={channel,offline,width,hardware,accelerators:[],external:[],errors:[],states:[]};
const out=path.join(project,'output','gpu-'+[channel,offline?'file':url.hostname,width,hardware?'hardware':'fallback'].join('-'));
fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel,args:hardware?[]:['--disable-gpu']});
try{
  const p=await browser.newPage({offline,locale:'zh-TW',serviceWorkers:'block',
    viewport:{width,height:touch?864:900},isMobile:touch,hasTouch:touch});
  p.setDefaultTimeout(30000);
  p.on('request',req=>{
    const u=new URL(req.url());
    if(/-accelerator\.js$/.test(u.pathname))log.accelerators.push(path.basename(u.pathname));
    if(/^https?:$/.test(u.protocol)&&(offline||u.origin!==url.origin))log.external.push(u.hostname);
  });
  p.on('pageerror',e=>log.errors.push(e.message));
  await p.addInitScript(()=>{
    window.gpuWork=0;
    window.lastGPU=null;
    window.Worker=class extends Worker{
      constructor(src,options){
        super(src,options);
        if(!options?.name?.endsWith('-webgpu'))return;
        window.lastGPU=this;
        this.addEventListener('message',({data})=>{if(data?.type==='done')window.gpuWork++});
      }
    };
  });
  await p.goto(url.href);
  const ui=sel=>p.locator(sel),press=sel=>touch?ui(sel).tap():ui(sel).click();
  const state=kind=>p.evaluate(kind=>Model4Agent.backend(kind),kind);
  const catalog=await p.evaluate(()=>Model4Agent.catalog);
  await ui('body[data-ready=true][data-storage=memory]').waitFor();
  assert.equal(await p.evaluate(()=>navigator.onLine),!offline);
  await ui('#files').setInputFiles([
    {name:'fruit.txt',mimeType:'text/plain',buffer:Buffer.from('果園有各式水果，包括芒果、鳳梨和香蕉。')},
    {name:'france.txt',mimeType:'text/plain',buffer:Buffer.from('The capital city of France is Paris, on the river Seine.')}
  ]);
  await p.waitForFunction(()=>document.querySelectorAll('#results [data-result]').length===2);
  await press('#ask');
  await ui('#qa[open] #m4a-import').waitFor();
  assert.equal(await ui('#m4a-compute').getAttribute('data-bricks-mounted'),'Dropdown');
  assert.equal(await ui('#m4a-download').getAttribute('href'),null);
  const choose=async mode=>{
    await press('#m4a-compute [role=combobox]');
    await press('#m4a-compute [role=option][data-value="'+mode+'"]');
  };
  const load=async(id,backend)=>{
    const pin=catalog.find(v=>v.id===id);
    const file=path.join(packs,pin.archive);
    assert.equal(fs.statSync(file).size,pin.bytes);
    await ui('#m4a-file').setInputFiles(file,{timeout:120000});
    await p.waitForFunction(({id,kind,backend})=>(
      Model4Agent.active(kind)?.id===id && Model4Agent.backend(kind)?.requested===backend
        && document.querySelector('#qaStatus').dataset.state==='ready') ||
      document.querySelector('#qaStatus').dataset.state==='error',
      {id,kind:pin.kind,backend},{timeout:180000});
    const record=await state(pin.kind);
    assert.equal(record?.requested,backend,await ui('#qaStatus').innerText());
    log.states.push({id,...record});
    assert.deepEqual(await p.evaluate(()=>[document.documentElement,document.querySelector('#qa')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.tagName)),[]);
    return record;
  };
  const ask=async()=>{
    await ui('#question').fill('法國首都是哪個城市？');
    await press('#askSubmit');
    await p.waitForFunction(()=>['evidence','error','unsupported'].includes(document.querySelector('#qaStatus').dataset.state),null,{timeout:90000});
    assert.equal(await ui('#qaStatus').getAttribute('data-state'),'evidence',await ui('#qaStatus').innerText());
    assert.match(await ui('#citations [data-citation]').first().innerText(),/Paris/);
  };
  assert.equal((await load('minilm','auto')).backend,'cpu');
  await choose('cpu');
  assert.equal((await load('mmarco','cpu')).backend,'cpu');
  assert.deepEqual(log.accelerators,[]);
  await ask();
  await press('#m4a-unload-reranker');
  await choose('gpu');
  assert.equal((await state('embedding')).requested,'auto','selecting a device must not reload an active model');
  const active=await load('minilm','gpu');
  assert.equal(active.backend,hardware?'webgpu':'cpu');
  await ask();
  if(hardware){
    assert.deepEqual(log.accelerators,['semantic-accelerator.js']);
    assert((await p.evaluate(()=>window.gpuWork))>0);
    // Trigger the worker failure handler only after the real GPU run above.
    await p.evaluate(()=>{
      const gpu=window.lastGPU;
      const post=gpu.postMessage.bind(gpu);
      gpu.postMessage=(payload,...args)=>{
        post(payload,...args);
        if(payload.type==='embed')gpu.dispatchEvent(new ErrorEvent('error',{message:'simulated device loss'}));
      };
    });
    await ask();
    const recovered=await state('embedding');
    assert.equal(recovered.backend,'cpu');
    assert.equal(recovered.reason,'gpu-run');
    log.states.push({id:'minilm',...recovered});
    assert.match(await ui('.m4a-shelf').innerText(),/CPU/);
  }else{
    assert.equal(active.reason,'unsupported');
    await choose('auto');
    assert.equal((await load('qwen-05','auto')).backend,'cpu');
    assert.deepEqual(await p.evaluate(()=>KnowledgeModel.backend),await state('llm'));
    assert.equal((await state('llm')).reason,'unsupported');
    assert.deepEqual(log.accelerators,[]);
  }
  await p.screenshot({path:path.join(out,'device.png')});
  await press('#qaClose');
  await p.waitForFunction(()=>['llm','embedding','reranker'].every(k=>!Model4Agent.active(k)&&!Model4Agent.backend(k)));
  assert.deepEqual(log.external,[]);
  assert.deepEqual(log.errors,[]);
  log.pass=true;
  console.log('PASS',JSON.stringify(log));
}finally{
  await browser.close();
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(log,null,2)+'\n');
}
