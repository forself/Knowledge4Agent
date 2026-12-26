// Exercise the released UI and the original model archive. Every trial uses a
// fresh browser context without shared HTTP cache, application state or workers.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';

const flag=name=>process.argv.includes(name);
const arg=(name,def)=>flag(name)?process.argv[process.argv.indexOf(name)+1]:def;
const project=fileURLToPath(new URL('../',import.meta.url));
const root=path.resolve(arg('--root',project));
const packs=path.resolve(arg('--packs',path.join(project,'../Model4Agent/dist')));
const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json')));
const snapshot=JSON.parse(fs.readFileSync(path.join(root,'models/SNAPSHOT.json')));
const widths=arg('--widths','1366,768,390').split(',').map(Number);
const runs=Number(arg('--runs',3)),parallel=Number(arg('--parallel',1));
const live=arg('--url',''),label=arg('--label',live?'online':'local');
assert(widths.every(x=>Number.isInteger(x)&&x>=320&&x<=4096));
assert(Number.isInteger(runs)&&runs>0&&runs<=30&&[1,2,3].includes(parallel));
assert.match(label,/^[a-z0-9._-]+$/i);
const out=path.join(project,'output','cold-'+label);fs.mkdirSync(out,{recursive:true});
const channel=flag('--edge')?'msedge':'chrome';
const mode=flag('--prime-qwen')?'qwen-first':'minilm-first';
const args=process.env.GPU_LUID?['--use-adapter-luid='+process.env.GPU_LUID]:[];
const browser=await chromium.launch({channel,args});
const server=http.createServer((req,res)=>{
  const item=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
  if(!Object.hasOwn(manifest.entries,item)){res.writeHead(404);res.end();return}
  const type={'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8'};
  res.writeHead(200,{'Content-Type':type[path.extname(item)]||'application/octet-stream','Cache-Control':'no-store'});
  fs.createReadStream(path.join(root,item)).pipe(res);
});
if(!live)await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const sources=live?{https:new URL(live)}:{
  file:pathToFileURL(path.join(root,'index.html')),
  http:new URL('http://127.0.0.1:'+server.address().port+'/')
};
if(live)assert.equal(sources.https.protocol,'https:');
const rows=[];
async function trial({source,width,iteration}){
  const url=new URL(sources[source]);url.hash='private';
  const touch=width<=820,file=source==='file';
  const context=await browser.newContext({locale:'zh-TW',serviceWorkers:'block',isMobile:touch,hasTouch:touch,offline:file,viewport:{width,height:width===768?1024:touch?844:900}});
  const page=await context.newPage(),ui=s=>page.locator(s),press=s=>touch?ui(s).tap():ui(s).click();
  page.setDefaultTimeout(60000);
  const rec={source,width,iteration,mode,assets:[],network:[],errors:[],pass:false};
  const assets=new Map();
  let t0=performance.now();
  const elapsed=()=>Math.round(performance.now()-t0);
  page.on('request',req=>{
    const u=new URL(req.url());
    if(/^https?:$/.test(u.protocol)&&(file||u.origin!==url.origin))rec.network.push(u.hostname);
    if(u.pathname.endsWith('-accelerator.js')){
      const data={file:path.basename(u.pathname),start:elapsed()};assets.set(req,data);rec.assets.push(data);
    }
  });
  page.on('response',r=>{const entry=assets.get(r.request());if(entry){entry.status=r.status();entry.firstByte=elapsed()}});
  page.on('requestfinished',r=>{const entry=assets.get(r);if(entry)entry.finish=elapsed()});
  page.on('requestfailed',r=>{const entry=assets.get(r);if(entry)entry.failure=r.failure()?.errorText});
  page.on('pageerror',e=>rec.errors.push(e.message.slice(0,120)));
  try{
    await page.goto(url.href);
    await ui('body[data-ready=true][data-storage=memory]').waitFor();
    const catalog=await page.evaluate(()=>Model4Agent.catalog);
    rec.version=await page.evaluate(()=>[Knowledge4Agent.version,Model4Agent.version,navigator.onLine]);
    assert.deepEqual(rec.version,[manifest.version,snapshot.version,!file]);
    await press('#ask');await ui('#qa[open] #m4a-import').waitFor();
    assert.equal(await ui('#m4a-compute').getAttribute('data-bricks-mounted'),'Dropdown');
    assert.deepEqual(rec.assets,[]);
    const load=async(id,requested)=>{
      const {kind,archive,bytes}=catalog.find(x=>x.id===id),pack=path.join(packs,archive);
      assert.equal(fs.statSync(pack).size,bytes);
      await ui('#m4a-file').setInputFiles(pack,{timeout:150000});
      await page.waitForFunction(({id,kind,requested})=>
        (Model4Agent.active(kind)?.id===id&&Model4Agent.backend(kind)?.requested===requested&&
          document.querySelector('#qaStatus').dataset.state==='ready')||
        document.querySelector('#qaStatus').dataset.state==='error',{id,kind,requested},{timeout:180000});
      return page.evaluate(k=>Model4Agent.backend(k),kind);
    };
    if(flag('--prime-qwen')){
      rec.qwen=await load('qwen-05','auto');
      assert.equal(rec.qwen?.backend,'webgpu');
      const text=await page.evaluate(()=>Model4Agent.generate({system:'請只根據原文，用繁體中文簡短回答，不要補充說明。',prompt:'原文：星河圖書館新館位於臺中市北屯區，將於 2026 年 9 月 12 日開放。新館特展成人票每張 120 元，兒童票每張 60 元。\n問題：新館開放日期是什麼？請只回答日期。'}));
      assert.equal(text.replace(/\s/g,''),'2026年9月12日');
    }
    await press('#m4a-compute [role=combobox]');
    await press('#m4a-compute [role=option][data-value="gpu"]');
    assert(!rec.assets.some(x=>x.file==='semantic-accelerator.js'));
    t0=performance.now();
    rec.loaded=await load('minilm','gpu');
    rec.loadMs=elapsed();
    // Capture CPU fallback timing and result as well. Never count a retry as GPU success.
    let worker;
    for(const candidate of page.workers()){
      if((await candidate.evaluate(()=>self.name)).includes('minilm'))worker=candidate;
    }
    assert(worker,'Expected live MiniLM worker');
    await worker.evaluate(()=>{
      self.counters={dispatch:0,submit:0};
      for(const [target,methods] of [[self.GPUQueue,['submit']],[self.GPUComputePassEncoder,['dispatchWorkgroups','dispatchWorkgroupsIndirect']]]){
        for(const key of methods){
          const object=target?.prototype,call=object?.[key];
          if(call)object[key]=function(...args){const out=call.apply(this,args);self.counters[key==='submit'?'submit':'dispatch']++;return out};
        }
      }
    });
    rec.output=await page.evaluate(async()=>{
      const start=performance.now();
      const [q,...docs]=await Model4Agent.embed(['差旅費須在幾天內申請？','出國差旅費應在返國後十五天內申請，並附機票和收據。','員工每年有五天的教育訓練假。']);
      return {ms:Math.round(performance.now()-start),size:q.length,norm:Math.hypot(...q),
        scores:docs.map(d=>q.reduce((sum,x,i)=>sum+x*d[i],0)),state:Model4Agent.backend('embedding'),
        overflow:[document.documentElement,document.querySelector('#qa')].map(el=>Math.max(0,el.scrollWidth-el.clientWidth))};
    });
    rec.counters=await worker.evaluate(()=>self.counters).catch(()=>null);
    assert.equal(rec.output.size,384);
    assert(Math.abs(rec.output.norm-1)<1e-5&&rec.output.scores[0]>rec.output.scores[1]);
    assert(rec.output.overflow.every(x=>x<=1));
    assert.equal(rec.loaded.backend,'webgpu');
    assert.equal(rec.output.state.backend,'webgpu');
    assert(rec.counters?.submit>0&&rec.counters.dispatch>0);
    const semantic=rec.assets.filter(x=>x.file==='semantic-accelerator.js');
    assert.equal(semantic.length,rec.loaded.resourceRetried?2:1);
    if(file)assert.equal(semantic.length,1,'Direct file mode must not retry a network resource');
    await press('#qaClose');
    await page.waitForFunction(()=>!Model4Agent.active('llm')&&!Model4Agent.active('embedding'));
    assert.deepEqual(rec.network,[]);assert.deepEqual(rec.errors,[]);
    rec.pass=true;
  }catch(e){
    rec.error=String(e).slice(0,250);
    process.exitCode=1;
  }finally{
    await context.close();
    rows.push(rec);
    console.log(rec.pass?'PASS':'FAIL',source,width,iteration,rec.loadMs,rec.loaded?.reason,rec.counters?.dispatch,rec.error||'');
    fs.writeFileSync(path.join(out,source+'-'+width+'-'+iteration+'.json'),JSON.stringify(rec,null,2)+'\n');
  }
}
const jobs=[];
for(let iteration=1;iteration<=runs;iteration++)for(const source of Object.keys(sources))for(const width of widths)jobs.push({iteration,source,width});
try{
  for(let i=0;i<jobs.length;i+=parallel)await Promise.all(jobs.slice(i,i+parallel).map(trial));
}finally{
  if(!live)server.close();
  await browser.close();
  const summary={channel,version:browser.version(),mode,runs,parallel,pass:rows.filter(r=>r.pass).length,total:jobs.length,rows};
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(summary,null,2)+'\n');
  console.log('MiniLM GPU',summary.pass+'/'+summary.total);
}
