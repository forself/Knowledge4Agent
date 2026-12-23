// Isolated browser fixture. Local service URLs are intercepted before navigation.
// No provider API, genuine credential or running service is needed.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const has=name=>process.argv.includes(name);
const arg=(key,defaultValue)=>has(key)?process.argv[process.argv.indexOf(key)+1]:defaultValue;
const project=fileURLToPath(new URL('../',import.meta.url));
const root=path.resolve(arg('--root',project));
const site=new URL(arg('--url',pathToFileURL(path.join(root,'index.html')).href));
const local=site.protocol==='file:';
const channel=has('--edge')?'msedge':'chrome';
const width=Number(arg('--width',has('--mobile')?390:1366));
const touch=width<=768;
const label=arg('--label','');
assert.match(label,/^[a-zA-Z0-9_.-]*$/);
const out=path.join('output','providers-'+(local?'file':site.hostname)+'-'+channel+'-'+width+(label?'-'+label:''));
await fs.mkdir(out,{recursive:true});
const packs=has('--packs')?path.resolve(arg('--packs')):null;
const browser=await chromium.launch({channel,headless:true});
const ctx=await browser.newContext({locale:'zh-TW',serviceWorkers:'block',offline:local,hasTouch:touch,isMobile:touch,
  viewport:{width,height:touch?844:900}});
const page=await ctx.newPage();
const report={pass:false,channel,browser:browser.version(),offline:local,touch,width,fixture:true,models:!!packs,
  cases:[],errors:[],blocked:[],network:[],submitted:[]};
page.setDefaultTimeout(25000);
const assets=['','index.html','app.css','knowledge.js','model.js','app.js','vendor/bricks.js',
  'vendor/theme.css','vendor/cards.css','vendor/palette.css','vendor/buttons.css','models/retrieval.js','models/catalog.js',
  'models/manager.js','models/panel.js','models/panel.css','models/connection.css','models/providers.js',
  'models/connection.js','models/bridge.html','models/bridge.js'];
const allowed=new Set(assets.map(s=>new URL(s,site).href));
const pairing='a'.repeat(32); // Synthetic pairing code. Never written to the report.
const model='fixture-v1';
const paths=new Set(['ollama','lmstudio','openai','anthropic','gemini','deepseek'].map(id=>'/'+id+'/chat'));
let pending=null, bridgeLoads=0, calls=0, invalid=0, response='ok';
page.on('request',r=>{if(r.url()===new URL('models/bridge.html',site).href)bridgeLoads++});
page.on('pageerror',e=>report.errors.push(e.name));
page.on('download',()=>report.errors.push('unexpected download'));
await ctx.route(/^https?:/i,route=>{
  const req=route.request(),url=new URL(req.url()),method=req.method();
  if(!local && allowed.has(req.url()) && method==='GET')return route.continue();
  if(url.origin==='http://127.0.0.1:17431' && paths.has(url.pathname)){
    const headers={
      'Access-Control-Allow-Origin':req.headers().origin || '*',
      'Access-Control-Allow-Methods':'POST,OPTIONS',
      'Access-Control-Allow-Headers':'content-type,authorization',
      'Access-Control-Allow-Private-Network':'true',
      'Cache-Control':'no-store'
    };
    calls++;
    if(method==='OPTIONS' && pending)return route.fulfill({status:204,headers});
    if(!pending || method!=='POST' || url.pathname!=='/'+pending.provider+'/chat' ||
      url.search!=='' || req.headers().authorization!=='Bearer '+pairing ||
      JSON.stringify(pending.body)!==req.postData() || req.headers().cookie || req.headers().referer) {
      invalid++;
      return route.abort();
    }
    report.submitted.push(pending.provider);
    pending=null;
    const refusal=response==='error';
    return route.fulfill({status:refusal?502:200,headers,json:refusal?{error:'hidden-upstream-text'}:{
      text:response==='cross'?'法國首都是巴黎 [1]。':'發票含稅總額是 6800 元 [1]。<img data-injected="yes">'}});
  }
  if(!local && req.resourceType()==='script')report.blocked.push('extra script');
  else report.network.push(req.resourceType());
  return route.abort();
});
await ctx.addInitScript(()=>{
  window.dbAccess=0;
  const open=IDBFactory.prototype.open;
  IDBFactory.prototype.open=function(...args){window.dbAccess++;return open.apply(this,args)};
});
const ui=s=>page.locator(s);
const click=s=>touch?ui(s).tap():ui(s).click();
const field=id=>ui('input#'+id+', #'+id+' input');
const choose=async (id,value)=>{
  await click('#'+id+' [role=combobox]');
  await click('.dropdown__option[data-value="'+value+'"]:visible');
};
const screenshot=name=>page.screenshot({path:path.join(out,name+'.png')});
const pass=msg=>{report.cases.push(msg);console.log('PASS',msg)};
const layout=async()=>assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open]')]
  .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.id || 'page')),[]);
const state=async expected=>{
  await page.waitForFunction(value=>[value,'error'].includes(document.querySelector('#qaStatus').dataset.state),
    expected,{timeout:30000});
  assert.equal(await ui('#qaStatus').getAttribute('data-state'),expected,await ui('#qaStatus').textContent());
};
const testFile=(name,text)=>({name:'private-name-'+name+'.txt',mimeType:'text/plain',buffer:Buffer.from(text)});
const files=['甲','乙','丙','丁'].map(label=>testFile(label,'電子發票含稅總額為 6800 元，所屬部門為'+label+'組。'));
files.push(testFile('unrelated','不要傳送這個機密代碼 ZK-NOT-ALLOWED。'));
files.push(testFile('France','The capital city of France is Paris, on the river Seine.'));
const open=async hash=>{
  await page.goto(site.href.split('#')[0]+hash);
  await ui('body[data-ready=true][data-storage=memory]').waitFor();
  await ui('#files').setInputFiles(files);
  await page.waitForFunction(n=>document.querySelectorAll('#results [data-result]').length===n,files.length);
  await click('#ask');
  await ui('#qa[open]').waitFor();
};
const qa='發票含稅總額是多少？';
const cross='法國首都是哪個城市？';
const ask=async(question=qa)=>{
  await ui('#question').fill(question);
  await click('#askSubmit');
};
const configure=async(mode,provider,limit=1)=>{
  await choose('m4a-mode',mode);
  await choose('m4a-provider',provider);
  await field('m4a-model').fill(model);
  await field('m4a-pair').fill(pairing);
  if(limit!==1) await choose('qaPassages',String(limit));
  await layout();
};
const preview=async(question,number)=>{
  const before=[calls,bridgeLoads];
  await ask(question);
  await ui('#m4a-preview[open]').waitFor();
  await layout();
  const raw=await ui('#m4a-payload').innerText();
  const body=JSON.parse(raw),prompt=body.messages.at(-1).content;
  assert.equal(body.model,model);
  assert.equal((prompt.match(/^\[\d+\] /gm)||[]).length,number);
  assert.ok(prompt.includes(question));
  assert.doesNotMatch(raw,/private-name-|ZK-NOT-ALLOWED|a{32}/);
  assert.deepEqual([calls,bridgeLoads],before,'No bridge before confirmation');
  return body;
};
async function approve(provider,count,question=qa) {
  const body=await preview(question,count);
  pending={provider,body};
  await click('#m4a-confirm');
  await state(response==='error'?'error':'answered');
  assert.equal(pending,null);
  assert.equal(invalid,0);
  assert.equal(await ui('#citations [data-citation]').count(),count);
  if(response==='error') {
    assert.doesNotMatch(await ui('#qaStatus').innerText(),/hidden-upstream-text|a{32}/);
    assert.equal(await ui('#answer').textContent(),'');
  } else {
    assert.match(await ui('#answer').innerText(),question===cross?/巴黎/:/6800/);
    assert.equal(await ui('img[data-injected]').count(),0);
  }
}
try {
  await open('#private');
  assert.equal(await ui('#m4a-mode').count(),0);
  assert.equal(await field('m4a-pair').count(),0);
  await page.evaluate(()=>{location.hash='library'});
  await ask();
  await state('evidence');
  assert.equal(await ui('#sharing').isVisible(),false);
  assert.equal(await ui('#mode').isDisabled(),true);
  assert.equal(await page.evaluate(()=>window.dbAccess),0);
  assert.equal(await ui('#m4a-download').isVisible(),false);
  assert.equal(await ui('#zip').isVisible(),false);
  assert.deepEqual([calls,bridgeLoads],[0,0]);
  pass('sensitive sessions hide connections and stay local after changing the URL fragment');
  await page.goto('about:blank');
  await open('');
  await ask();
  await state('evidence');
  assert.equal(await ui('#sharing').isVisible(),false);
  assert.deepEqual([calls,bridgeLoads],[0,0]);
  pass('browser-only retrieval is the default without a bridge or pairing');
  await configure('local','ollama');
  assert.match(await ui('#qaPassages').innerText(),/1/);
  await ask('明天天氣如何？');
  await state('unsupported');
  assert.deepEqual([calls,bridgeLoads],[0,0]);
  pass('no matching excerpt means no preview or transfer');
  await preview(qa,1);
  await screenshot('preview');
  await ui('#m4a-confirm').evaluate(node=>node.click());
  assert.equal(await ui('#m4a-preview').isVisible(),true);
  assert.deepEqual([calls,bridgeLoads],[0,0]);
  await click('#m4a-decline');
  await state('cancelled');
  assert.deepEqual([calls,bridgeLoads],[0,0]);
  pass('cancel preview before any bridge or loopback request');
  await approve('ollama',1);
  pass('Ollama request matches exact preview, includes just one excerpt and renders only text');
  await configure('local','lmstudio',2);
  await approve('lmstudio',2);
  pass('LM Studio request respects the two-excerpt limit');
  await configure('cloud','openai',3);
  assert.equal(await ui('#modelPanel').isVisible(),false);
  await approve('openai',3);
  pass('OpenAI fixture request matches the three-excerpt preview');
  await configure('cloud','anthropic',4);
  await approve('anthropic',4);
  pass('Anthropic system message and four excerpts match the preview');
  await configure('cloud','gemini',2);
  await approve('gemini',2);
  pass('Gemini request retains exact approved body and citations');
  await configure('hybrid','deepseek',2);
  await approve('deepseek',2);
  pass('DeepSeek hybrid request with local term retrieval and optional models absent');
  response='error';
  await approve('deepseek',2);
  assert.equal(report.submitted.length,7);
  pass('service error is redacted and never retries or changes provider');
  await click('#qaClose');
  await click('#ask');
  assert.equal(await ui('#sharing').isVisible(),false);
  await choose('m4a-mode','cloud');
  assert.equal(await field('m4a-pair').inputValue(),'');
  assert.match(await ui('#qaPassages').innerText(),/1/);
  pass('closing resets pairing, service and excerpt limit');
  if(packs){
    await choose('m4a-mode','device');
    for(const [key,name] of [['embedding','MiniLM'],['reranker','mMARCO']]){
      await ui('#m4a-file').setInputFiles(path.join(packs,'Model4Agent-'+name+'.zip'));
      await page.waitForFunction(kind=>window.Model4Agent.active(kind),key,{timeout:180000});
      await state('ready');
    }
    await configure('cloud','openai');
    const before=[calls,bridgeLoads];
    await ask(cross);
    await state('unsupported');
    assert.deepEqual([calls,bridgeLoads],before);
    await configure('hybrid','openai');
    response='cross';
    await approve('openai',1,cross);
    assert.match(await ui('#citations').innerText(),/Paris/);
    pass('cloud leaves encoders unused; hybrid finds an English source with local MiniLM and mMARCO');
  }
  await screenshot('answer');
  await layout();
  await configure('cloud','openai',2);
  await preview(qa,2);
  const beforeLock=[calls,bridgeLoads];
  const loaded=page.waitForEvent('load');
  await page.evaluate(()=>{location.hash='private'});
  await loaded;
  await ui('body[data-ready=true][data-storage=memory]').waitFor();
  assert.equal(await ui('#m4a-mode').count(),0);
  assert.equal(await ui('#m4a-preview').count(),0);
  assert.deepEqual([calls,bridgeLoads],beforeLock);
  pass('entering private mode during approval clears the preview without transmission');
  assert.equal(invalid,0);
  assert.deepEqual(report.errors,[]);
  assert.deepEqual(report.network,[]);
  pass('no actual API or unsolicited requests, errors or horizontal overflow');
  report.pass=true;
} catch (error) {
  if(await field('m4a-pair').count())await field('m4a-pair').evaluate(node=>node.value='').catch(()=>{});
  await screenshot('error').catch(()=>{});
  console.error('state',await ui('#qaStatus').getAttribute('data-state',{timeout:500}).catch(()=>null),
    'unexpected local calls',invalid,'network',report.network,'errors',report.errors);
  throw error;
} finally {
  await browser.close();
  await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
}
