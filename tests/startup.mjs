// Run against an extracted distribution: node tests/startup.mjs --root output/extracted-...
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
const args=process.argv.slice(2),arg=(name,fallback)=>args.includes(name)?args[args.indexOf(name)+1]:fallback;
const root=path.resolve(arg('--root','.')),label=arg('--label','result');
assert.match(label,/^[a-z0-9-]+$/);
const out='output/startup-'+label;fs.mkdirSync(out,{recursive:true});
const allowed=new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(root,'manifest.json'))).entries));
const formats={'.css':'text/css','.js':'text/javascript','.html':'text/html; charset=utf-8'};
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
 if(!allowed.has(name)){res.writeHead(404);res.end();return}
 const reply=()=>{res.writeHead(200,{'Content-Type':formats[path.extname(name)]||'application/octet-stream','Cache-Control':'no-store'});res.end(fs.readFileSync(path.join(root,name)))};
 if(delay && name===delay)setTimeout(reply,350);else reply();
});
let delay;
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const local=pathToFileURL(path.join(root,'index.html')).href;
const remote='http://127.0.0.1:'+server.address().port+'/';
const records=[];
function probe(){
 const shifts=[],frames=[],paints=[];
 const rect=r=>[r.x,r.y,r.width,r.height].map(x=>Math.round(x));
 const node=n=>n?.id||n?.className||n?.nodeName;
 new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput)shifts.push({at:Math.round(e.startTime),value:e.value,sources:e.sources.map(s=>[node(s.node),rect(s.previousRect),rect(s.currentRect)])})}).observe({type:'layout-shift',buffered:true});
 new PerformanceObserver(list=>{for(const e of list.getEntries())paints.push([node(e.element),Math.round(e.startTime)])}).observe({type:'largest-contentful-paint',buffered:true});
 const observer=new MutationObserver(()=>{if(document.body?.dataset.ready){window.readyAt=Math.round(performance.now());observer.disconnect()}});
 observer.observe(document,{attributes:true,subtree:true,attributeFilter:['data-ready']});
 let before='';
 function frame(){
  const current=Object.fromEntries(['header','.intro','#scope','#modeSlot','.find','#querySlot','#method','#go','#askSlot','#tip','.heading','#empty','footer','#zip'].map(s=>[s,document.querySelector(s)]).filter(([,n])=>n).map(([s,n])=>[s,rect(n.getBoundingClientRect())]));
  const now=JSON.stringify(current);
  if(now!==before){frames.push({at:Math.round(performance.now()),boxes:current});before=now}
  if(!window.readyAt||performance.now()-window.readyAt<80)requestAnimationFrame(frame);
 }
 requestAnimationFrame(frame);
 window.summary=()=>({shifts,frames,paints,ready:window.readyAt,cls:shifts.reduce((n,e)=>n+e.value,0),fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,overflow:document.documentElement.scrollWidth-innerWidth,resources:performance.getEntriesByType('resource').map(r=>r.name.split('/').slice(-1)[0])});
}
try{
for(const [channel,width,height] of [['chrome',1440,900],['msedge',1024,768],['chrome',768,1024],['chrome',600,800],['msedge',390,844]]){
 const browser=await chromium.launch({channel,headless:true,args:['--disable-gpu','--hide-scrollbars']});
 try{
 for(const profile of ['http','slow-app','file']){
  delay=profile==='slow-app'?'app.js':null;
  const offline=profile==='file',url=offline?local:remote;
  const context=await browser.newContext({viewport:{width,height},offline,serviceWorkers:'block',hasTouch:width<=1024,isMobile:width<600,locale:'zh-TW'});
  const page=await context.newPage(),errors=[],unexpected=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url())&&(offline||!r.url().startsWith(remote)))unexpected.push(r.resourceType())});
  const accelerators=[];
  page.on('request',r=>{if(/-accelerator\.js(?:[?#]|$)/.test(r.url()))accelerators.push(r.url())});
  await page.addInitScript(probe);
  await page.goto(url);await page.waitForSelector('body[data-ready=true]');await page.waitForTimeout(450);
  const result=await page.evaluate(()=>window.summary());
  assert.equal(await page.evaluate(()=>!!window.Model4AgentPanel),false,'Do not load model controls at startup');
  if(profile==='slow-app') {
    const [initial]=result.frames.filter(f=>f.boxes['.find']);
    const final=result.frames.at(-1);
    assert(initial.at<result.ready,'must measure before the delayed mount');
    for(const selector of ['header','.find','.heading','footer']){
      assert(Math.abs(initial.boxes[selector][1]-final.boxes[selector][1])<=1,selector+' moved after mount');
    }
  }
  const record={channel,width,height,profile,errors,unexpected,...result};
  records.push(record);
  console.log(profile,width,'CLS',result.cls.toFixed(5),'FCP',result.fcp,'ready',result.ready,'requests',result.resources.length);
  if(profile==='file')await page.screenshot({path:out+'/'+width+'.png',fullPage:true});
  await page.locator('#ask').click();
  await page.locator('#qa[open] #m4a-import').waitFor();
  assert.equal(await page.locator('#m4a-import').getAttribute('data-bricks-mounted'),'BasicButton');
  assert.equal(await page.locator('#m4a-compute').getAttribute('data-bricks-mounted'),'Dropdown');
  assert.deepEqual(accelerators,[],'Do not initialize accelerators until a model needs them');
  await page.locator('#qaClose').click();
  await context.close();
 }
 } finally {await browser.close()}
}
} finally {server.close();fs.writeFileSync(out+'/results.json',JSON.stringify(records,null,2))}
assert(records.every(r=>!r.errors.length&&!r.unexpected.length&&!r.overflow&&r.ready&&r.cls<0.01));
