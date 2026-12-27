import {chromium} from 'playwright';
import {resolve,extname} from 'node:path';import {pathToFileURL} from 'node:url';
import {createServer} from 'node:http';import fs from 'node:fs';import assert from 'node:assert/strict';
const root=resolve(process.env.TEST_ROOT||'output/extracted-'+fs.readFileSync('downloads/Knowledge4Agent.zip.sha256','utf8').slice(0,12)),packs=resolve('../Model4Agent/dist');
const url=process.argv[2],widths=(process.env.TEST_WIDTHS||'1366,768,390').split(',').map(Number);
const manifest=JSON.parse(fs.readFileSync(root+'/manifest.json'));
assert.equal(manifest.version,'1.5.2');
const out='output/matrix-152-'+(url?'azure':'local');fs.mkdirSync(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',args:process.env.GPU_LUID?['--use-adapter-luid='+process.env.GPU_LUID]:[]});
const server=createServer((req,res)=>{
 const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1))||'index.html';
 if(!Object.hasOwn(manifest.entries,name)){res.writeHead(404);res.end();return}
 res.writeHead(200,{'Content-Type':({'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8'})[extname(name)]||'application/octet-stream','Cache-Control':'no-store'});
 fs.createReadStream(resolve(root,name)).pipe(res);
});
if(!url)await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const modes=url?{azure:new URL(url).href}:{file:pathToFileURL(root+'/index.html').href,http:'http://127.0.0.1:'+server.address().port+'/'};
async function run(mode,address,width){
 const report={mode,width,browser:browser.version(),network:[],extra:[],errors:[],operations:[],overflow:[],pass:false};
 const touch=width<=768, offline=mode==='file',name=mode+'-'+width;
 const context=await browser.newContext({offline,locale:'zh-TW',viewport:{width,height:width===768?1024:width===390?844:900},hasTouch:touch,isMobile:touch,serviceWorkers:'block'});
 const page=await context.newPage();const ui=s=>page.locator(s),click=s=>touch?ui(s).tap():ui(s).click();
 page.setDefaultTimeout(45000);
 page.on('pageerror',e=>report.errors.push(e.message.slice(0,160)));
 page.on('request',req=>{const u=new URL(req.url());if(/^https?:$/.test(u.protocol)&&(offline||u.origin!==new URL(address).origin))report.extra.push(u.hostname);
 if(/-accelerator\.js$/.test(u.pathname))report.network.push(u.pathname.split('/').at(-1))});
 await page.addInitScript(()=>{
   window.gpuEvents=[];
   window.Worker=class extends Worker{constructor(url,opts){
     super(url,opts);if(!opts?.name?.startsWith('Model4Agent-'))return;
     this.addEventListener('message',({data})=>{if(data.type==='ready'||data.type==='done')window.gpuEvents.push({name:opts.name,type:data.type,gpu:data.gpu})})
   }};
 });
 try{
   await page.goto(address+'#private');
   await ui('body[data-ready=true][data-storage=memory]').waitFor();
   const versions=await page.evaluate(async()=>{
     const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});
     return {api:Model4Agent.version,k:Knowledge4Agent.version,on:navigator.onLine,gpu:adapter?.info.vendor,arch:adapter?.info.architecture,f16:adapter?.features.has('shader-f16')};
   });
   report.versions=versions;
   assert.equal(versions.api,'1.7.2');assert.equal(versions.k,'1.5.2');assert.equal(versions.on,!offline);assert(versions.f16);
   await click('#ask');await ui('#qa[open] #m4a-import').waitFor();assert.deepEqual(report.network,[]);
   assert.equal(await ui('#m4a-compute').getAttribute('data-bricks-mounted'),'Dropdown');
   const catalog=await page.evaluate(()=>Model4Agent.catalog);
   const choose=async backend=>{await click('#m4a-compute [role=combobox]');await click('#m4a-compute [role=option][data-value="'+backend+'"]')};
   const check=async(id,backend)=>{
     const source=catalog.find(m=>m.id===id),file=resolve(packs,source.archive);assert.equal(fs.statSync(file).size,source.bytes);
     const t=Date.now();
     await ui('#m4a-file').setInputFiles(file,{timeout:160000});
     await page.waitForFunction(({k,id,backend})=>Model4Agent.active(k)?.id===id&&Model4Agent.backend(k)?.requested===backend&&document.querySelector('#qaStatus').dataset.state==='ready'||document.querySelector('#qaStatus').dataset.state==='error',{k:source.kind,id,backend},{timeout:160000});
     const loadMs=Date.now()-t;
     const stats=await page.evaluate(async({id,k})=>{
       const state=Model4Agent.backend(k),start=performance.now();
       const docs=['差旅費應在返國後十五天內申請，並附上機票和收據。','員工每年可申請五天教育訓練假。'],query='差旅費須在幾天內申請？';
       let result;
       if(k==='llm')result=await Model4Agent.generate({system:'請只根據原文，用繁體中文簡短回答，不要補充說明。',prompt:'原文：星河圖書館新館位於臺中市北屯區，將於 2026 年 9 月 12 日開放。新館特展成人票每張 120 元，兒童票每張 60 元。\n問題：新館開放日期是什麼？請只回答日期。'});
       else if(k==='embedding'){
         const [q,...vectors]=await Model4Agent.embed([query,...docs]);
         result=vectors.map(v=>q.reduce((s,x,i)=>s+x*v[i],0));
       }else result=await Model4Agent.rank(query,docs);
       const done=Model4Agent.backend(k);
       return {state,done,result,runMs:Math.round(performance.now()-start),events:gpuEvents.splice(0),overflow:[document.documentElement,document.querySelector('#qa')].map(x=>Math.max(x.scrollWidth-x.clientWidth,0))};
     },{id,k:source.kind});
     const op={id,backend,loadMs,...stats};report.operations.push(op);
     assert.equal(stats.state.requested,backend);assert.equal(stats.done.backend,backend==='gpu'||source.kind==='llm'?'webgpu':'cpu');
     assert(stats.overflow.every(n=>n<=1));
     if(source.kind==='llm'){
       assert.equal(stats.result.replace(/\s/g,''),'2026年9月12日');
       const dispatch=stats.events.filter(e=>e.gpu).map(e=>e.gpu.dispatch);
       assert(dispatch.length>=2&&dispatch.at(-1)>dispatch[0]);
     }else assert(stats.result[0]>stats.result[1]);
     console.log(name,id,backend,loadMs,stats.runMs,stats.result);
   };
   await check('minilm','auto');
   await choose('cpu');await check('mmarco','cpu');
   assert.deepEqual(report.network,[]);
   await choose('gpu');await check('minilm','gpu');await check('mmarco','gpu');
   await choose('auto');await check('qwen-05','auto');await check('qwen-15','auto');
   await ui('.m4a-shelf').scrollIntoViewIfNeeded();
   await page.screenshot({path:out+'/'+name+'.png'});
   assert.deepEqual([...new Set(report.network)].sort(),['qwen-accelerator.js','semantic-accelerator.js']);
   await click('#qaClose');
   await page.waitForFunction(()=>['llm','embedding','reranker'].every(k=>!Model4Agent.active(k)&&!Model4Agent.backend(k)));
   assert.deepEqual(report.extra,[]);assert.deepEqual(report.errors,[]);
   report.pass=true;
 }catch(e){report.error=String(e).slice(0,650);console.error(name,report.error);await page.screenshot({path:out+'/'+name+'-error.png'}).catch(()=>{});process.exitCode=1}
 finally{await context.close();fs.writeFileSync(out+'/'+name+'.json',JSON.stringify(report,null,2))}
}
try{
 const jobs=Object.entries(modes).flatMap(([mode,address])=>widths.map(width=>[mode,address,width]));
 for(let i=0;i<jobs.length;i+=2)await Promise.all(jobs.slice(i,i+2).map(job=>run(...job)));
}finally{await browser.close();if(!url)server.close()}
