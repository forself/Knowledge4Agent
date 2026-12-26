// Browser integration. Use a real pack for each role, no mocked inference.
// node tests/model-ui.mjs [--root folder | --url https://site/] [--mobile] [--edge]
//    [--packs path/to/Model4Agent/dist] [--legacy path/to/Knowledge4Agent-Qwen.zip]
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const flag=key=>process.argv.includes(key);
const arg=(k,d)=>flag(k)?process.argv[process.argv.indexOf(k)+1]:d;
const project=fileURLToPath(new URL('../',import.meta.url));
const root=path.resolve(arg('--root',project));
const packs=path.resolve(arg('--packs',path.join(project,'../Model4Agent/dist')));
const legacy=path.resolve(arg('--legacy',path.join(project,'dist/Knowledge4Agent-Qwen.zip')));
const site=new URL(arg('--url',pathToFileURL(path.join(root,'index.html')).href));
const offline=site.protocol==='file:';
const channel=flag('--edge')?'msedge':'chrome';
const width=Number(arg('--width',flag('--mobile')?390:1366));
const touch=width<=768;
const label=arg('--label','');
assert.match(label,/^[a-zA-Z0-9_.-]*$/);
const out=path.join('output','models-'+(offline?'file':site.hostname)+'-'+channel+'-'+width+(label?'-'+label:''));
await fs.mkdir(out,{recursive:true});
const input=(name,text)=>({name:name+'.txt',mimeType:'text/plain',buffer:Buffer.from(text)});
const files=[
  input('fruit','果園種植各式水果，包括芒果、鳳梨和香蕉。'),
  input('france','The capital city of France is Paris, on the river Seine.'),
  input('invoice','本期電子發票含稅總額為新臺幣 6800 元。'),
  input('contract','合約規定若乙方違約，需支付新臺幣 12500 元的違約金。')
];
const browser=await chromium.launch({channel,headless:true});
const ctx=await browser.newContext({offline,locale:'zh-TW',serviceWorkers:'block',viewport:{width,height:touch?844:900},
  isMobile:touch,hasTouch:touch});
const page=await ctx.newPage();
const report={pass:false,site:offline?'file://':site.href,channel,browser:browser.version(),width,touch,offline,
  cases:[],errors:[],network:[],blocked:[],timingsMs:{}};
page.setDefaultTimeout(30000);
const allowed=new Set(['','index.html','app.css','knowledge.js','app.js','model.js','vendor/bricks.js',
  'vendor/palette.css','vendor/cards.css','vendor/theme.css','vendor/buttons.css','models/retrieval.js','models/catalog.js',
  'models/manager.js','models/qwen-accelerator.js','models/semantic-accelerator.js','models/panel.js','models/panel.css','models/connection.css','models/providers.js','models/connection.js'].map(x=>new URL(x,site).href));
let startup=true;
await ctx.route(/^https?:/i,route=>{
  const req=route.request();
  if (!offline && allowed.has(req.url()) && req.method()==='GET') return route.continue();
  if (!offline && startup && req.resourceType()==='script') report.blocked.push('extra startup script');
  else report.network.push(req.resourceType());
  return route.abort();
});
await ctx.addInitScript(()=>{
  window.dbAccess=0;
  const original=IDBFactory.prototype.open;
  IDBFactory.prototype.open=function(...args){window.dbAccess++;return original.apply(this,args)};
});
page.on('pageerror',e=>report.errors.push(e.message));
page.on('download',()=>report.errors.push('unsolicited download'));
const ui=selector=>page.locator(selector);
const click=selector=>touch?ui(selector).tap():ui(selector).click();
const pass=name=>{report.cases.push(name);console.log('PASS',name)};
const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
const layout=async()=>{
  assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open]')]
    .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.id || 'page')),[],'horizontal overflow');
};
const state=async value=>{
  await page.waitForFunction(value=>[value,'error'].includes(document.querySelector('#qaStatus').dataset.state),
    value,{timeout:240000});
  assert.equal(await ui('#qaStatus').getAttribute('data-state'),value,await ui('#qaStatus').innerText());
};
const active=kind=>page.evaluate(k=>window.Model4Agent.active(k)?.id||null,kind);
const loaded=()=>Promise.all(['llm','embedding','reranker'].map(active));
const question=async (q,end,key)=>{
  await ui('#question').fill(q);
  const now=Date.now();
  await click('#askSubmit');
  await state(end);
  report.timingsMs[key]=Date.now()-now;
  await layout();
};
const citations=ui('#citations [data-citation]');
const cross='法國首都是哪個城市？';
const retrieve=async key=>{
  await question(cross,'evidence',key);
  assert.equal(await citations.count(),1);
  assert.match(await citations.first().innerText(),/Paris/);
};
try {
  await page.goto(site.href.split('#')[0]+'#private');
  await ui('body[data-ready=true][data-storage=memory]').waitFor();
  startup=false;
  assert.equal(await page.evaluate(()=>navigator.onLine),!offline);
  const catalog=await page.evaluate(()=>window.Model4Agent.catalog);
  assert.deepEqual(catalog.map(x=>x.id).sort(),['minilm','mmarco','qwen-05','qwen-15']);
  const load=async id=>{
    const entry=catalog.find(x=>x.id===id);
    const file=id==='qwen-05'?legacy:path.join(packs,new URL(entry.url).pathname.split('/').at(-1));
    assert.equal((await fs.stat(file)).size,entry.bytes);
    const now=Date.now();
    await ui('#m4a-file').setInputFiles(file,{timeout:120000});
    await page.waitForFunction(({kind,id})=>window.Model4Agent.active(kind)?.id===id ||
      document.querySelector('#qaStatus').dataset.state==='error',{kind:entry.kind,id},{timeout:240000});
    await state('ready');
    assert.equal(await active(entry.kind),id);
    report.timingsMs['load-'+id]=Date.now()-now;
    await layout();
  };
  assert.deepEqual(await loaded(),[null,null,null]);
  await ui('#files').setInputFiles(files);
  await page.waitForFunction(()=>document.querySelectorAll('#results [data-result]').length===4);
  await click('#ask');
  await ui('#qa[open]').waitFor();
  assert.equal(await ui('#m4a-download').isVisible(),false);
  assert.equal(await ui('#m4a-download').getAttribute('href'),null);
  await question(cross,'unsupported','lexical');
  pass('private mode has no download destination; lexical retrieval alone cannot match the cross-language fixture');
  await load('minilm');
  await retrieve('embedding');
  await shot('embedding');
  await click('#citations [data-citation="1"]');
  await ui('#reader[open]').waitFor();
  assert.match(await ui('#excerpt mark').first().innerText(),/Paris/);
  await click('#readerClose');
  pass('embedding independently retrieves the English passage and opens the highlighted source');
  await load('mmarco');
  await retrieve('combined');
  await question('明天天氣如何？','unsupported','unrelated');
  assert.equal(await citations.count(),0);
  for(const [q,key] of [['本合約的押金是多少？','missingDeposit'],['發票稅額是多少？','missingTax']]) {
    await question(q,'unsupported',key);
    assert.equal(await citations.count(),0);
  }
  pass('embedding and reranker retrieve grounded evidence and reject weather, absent deposit and absent tax values');
  await click('#m4a-unload-embedding');
  assert.deepEqual(await loaded(),[null,null,'mmarco']);
  await retrieve('reranker');
  pass('reranker independently retrieves the English passage after unloading the embedding');
  await load('minilm');
  await load('qwen-05');
  assert.deepEqual(await loaded(),['qwen-05','minilm','mmarco']);
  await question('發票含稅總額是多少？','answered','qwen05');
  assert.match((await ui('#answer').innerText()).replace(/[\s,，]/g,''),/6800/);
  assert.match(await citations.first().innerText(),/invoice\.txt/);
  pass('three active packs generate the invoice amount with the original Knowledge4Agent 1.1.0 ZIP');
  await load('qwen-15');
  assert.deepEqual(await loaded(),['qwen-15','minilm','mmarco']);
  await question('合約的違約金是多少？','answered','qwen15');
  assert.match((await ui('#answer').innerText()).replace(/[\s,，]/g,''),/12500/);
  assert.match(await citations.first().innerText(),/contract\.txt/);
  await shot('answer');
  pass('replace only the LLM and generate the contract amount from the correct cited file');
  await click('#qaClose');
  await page.waitForFunction(()=>['llm','embedding','reranker'].every(k=>!window.Model4Agent.active(k)));
  assert.equal(await page.evaluate(()=>window.dbAccess),0);
  pass('closing sensitive questions unloads all three models without opening IndexedDB');
  await page.goto('about:blank');
  startup=true;
  await page.goto(site.href.split('#')[0]);
  await ui('body[data-ready=true][data-storage=memory]').waitFor();
  startup=false;
  await click('#ask');
  await ui('#m4a-download').waitFor();
  for (const entry of catalog) {
    await click('#m4a-select [role="combobox"]');
    const option=page.getByRole('option').filter({hasText:entry.name});
    await (touch?option.tap():option.click());
    assert.equal(await ui('#m4a-download').getAttribute('href'),entry.url);
    assert.equal(await ui('.m4a-title').textContent(),entry.name);
    await layout();
  }
  pass('all four model selections show the matching archive and manual download link');
  assert.deepEqual(await loaded(),[null,null,null]);
  await layout();
  await ui('#m4a-download').scrollIntoViewIfNeeded();
  await shot('panel');
  assert.deepEqual(report.network,[]);
  assert.deepEqual(report.errors,[]);
  pass('ordinary mode offers manual catalog downloads only, no unexpected network, browser errors or overflow');
  report.pass=true;
} catch (error) {
  await shot('error').catch(()=>{});
  console.error(String(error),await ui('#qaStatus').textContent({timeout:1000}).catch(()=>null),
    await ui('#m4a-status').textContent({timeout:1000}).catch(()=>null),report.errors,report.network);
  throw error;
} finally {
  await browser.close();
  await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
}
