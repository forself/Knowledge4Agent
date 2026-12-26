// End-to-end tests. Run from a new browser profile, with the network disconnected
// before opening local files. --pack must point to a real release ZIP.
// node tests/analysis-ui.mjs [--root path | --url https://site/] [--edge] [--mobile] [--pack path] [--label name]
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import JSZip from 'jszip';
import {PDFDocument, StandardFonts} from 'pdf-lib';

const flag = key => process.argv.includes(key);
function arg(key, fallback) {
  if (!flag(key)) return fallback;
  const value = process.argv[process.argv.indexOf(key) + 1];
  assert.ok(value && !value.startsWith('--'), 'Missing value for ' + key);
  return value;
}
const root = path.resolve(arg('--root',fileURLToPath(new URL('../',import.meta.url))));
const site = new URL(arg('--url',pathToFileURL(path.join(root,'index.html')).href));
const local = site.protocol === 'file:';
const channel = flag('--edge') ? 'msedge' : 'chrome';
const width = Number(arg('--width',flag('--mobile') ? 390 : 1366));
const touch = width <= 768;
const pack = flag('--pack') && path.resolve(arg('--pack'));
if (pack) assert.ok((await fs.stat(pack)).isFile(), 'Missing model ZIP');
const label = arg('--label','');
assert.match(label,/^[A-Za-z0-9_.-]*$/);
const out = path.join('output', 'analysis-' + (local ? 'file' : site.hostname) + '-' + channel + '-' + width + (label ? '-' + label : ''));
await fs.mkdir(out,{recursive:true});

const lease = await PDFDocument.create();
const font = await lease.embedFont(StandardFonts.Helvetica);
for(const lines of [
  ['Residential lease agreement', 'The tenant signs the lease contract.'],
  ['The monthly rent is 12000 TWD.', 'Payment is due on the third day of each month.']
]) {
  const page = lease.addPage([510,270]);
  lines.forEach((text,index)=>page.drawText(text,{x:28,y:187-index*45,size:18,font}));
}
const file = (name,text) => ({name,mimeType:'text/plain',buffer:Buffer.from(text)});
const invoice = '電子發票\n發票號碼 AB12345678\n買受人 松木公司\n本期含稅總額為 6800 元。';
const files = [
  {name:'lease.pdf',mimeType:'application/pdf',buffer:Buffer.from(await lease.save())},
  file('A.txt',invoice), file('B.txt',invoice), file('C.txt',invoice.replace('AB12345678','AB12345679')),
  file('D.txt','藍莓記號 <img data-probe="no" src="invalid" onerror="alert(1)">')
];
const bad = new JSZip();
bad.file('untrusted.js','throw Error("unverified pack executed")');
const invalidPack = {name:'Knowledge4Agent-Qwen.zip', mimeType:'application/zip', buffer:await bad.generateAsync({type:'nodebuffer'})};

const browser = await chromium.launch({channel,headless:true});
const ctx = await browser.newContext({offline:local,serviceWorkers:'block',locale:'zh-TW',
  viewport:{width,height:touch ? 844 : 900},hasTouch:touch,isMobile:touch});
const page = await ctx.newPage();
page.setDefaultTimeout(30000);
const report = {pass:false,channel,browser:browser.version(),offline:local,width,touch,model:!!pack,
  blocked:[],network:[],errors:[],cases:[],timingsMs:{}};
const localPaths = ['','index.html','app.css','app.js','knowledge.js','model.js','models/retrieval.js','models/catalog.js','models/panel.css','models/connection.css','models/providers.js','models/connection.js','models/manager.js','models/qwen-accelerator.js','models/semantic-accelerator.js','models/panel.js','vendor/bricks.js',
  'vendor/theme.css','vendor/buttons.css','vendor/cards.css','vendor/palette.css','vendor/pdfjs.js','../portable/pdfjs.js'];
const allowed = new Set(localPaths.map(name=>new URL(name,site).href));
allowed.add(site.href.split('#')[0]);
let startup = true;
await ctx.route(/^https?:/i,route=>{
  const r = route.request();
  if (!local && allowed.has(r.url()) && r.method()==='GET') return route.continue();
  if (!local && startup && r.resourceType()==='script') report.blocked.push('extra startup script');
  else report.network.push(r.resourceType());
  return route.abort();
});
page.on('download',()=>report.errors.push('Unrequested download'));
page.on('pageerror',e=>report.errors.push(e.message));
page.on('dialog',async d=>{report.errors.push('Unexpected '+d.type());await d.dismiss()});
const ui = selector => page.locator(selector);
const click = async item => {
  const loc = typeof item==='string' ? ui(item) : item;
  await (touch ? loc.tap() : loc.click());
};
const pass = name => {report.cases.push(name);console.log('PASS',name)};
const shot = name => page.screenshot({path:path.join(out,name+'.png')});
const layout = async () => {
  const overflow = await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open]')]
    .filter(el=>el.scrollWidth > el.clientWidth+1).map(el=>el.id || 'page'));
  assert.deepEqual(overflow,[],'horizontal overflow in '+overflow.join(', '));
};
const waitCount = n => page.waitForFunction(n=>document.querySelectorAll('#results [data-result]').length===n,n);
const card = title => ui('#results [data-result]').filter({hasText:title});
const filter = async (name,n) => {
  await click('#category [role=combobox]');
  await click(page.getByRole('option',{name}));
  await waitCount(n);
};
const state = async (value,timeout=30000) => {
  await page.waitForFunction(value=>{
    const phase = document.getElementById('qaStatus')?.dataset.state;
    return phase===value || phase==='error';
  },value,{timeout});
  const status = ui('#qaStatus');
  assert.equal(await status.getAttribute('data-state'),value,await status.textContent());
};
const ask = async (question,expected,timeout) => {
  await ui('#question').fill(question);
  await click('#askSubmit');
  await state(expected,timeout);
};
const invoiceQuestion = '這張發票的含稅總額是多少？';
const evidence = ui('#citations [data-citation]');
const absent = async () => {
  await ask('月球繞地球一圈要多久？','unsupported');
  assert.equal(await evidence.count(),0);
  assert.doesNotMatch(await ui('#answer').textContent(),/6800|12000/);
};
const ready = () => page.evaluate(()=>Boolean(window.KnowledgeModel?.ready));
const privateStore = () => page.evaluate(async()=>({
  db:(await indexedDB.databases()).map(d=>d.name).sort(), keys:Object.keys(localStorage).sort()
}));

try {
  await page.goto(site.href.split('#')[0]+'#private');
  await ui('body[data-ready=true][data-storage=memory]').waitFor();
  startup = false;
  assert.equal(await page.evaluate(()=>navigator.onLine),!local);
  assert.equal(await ui('#mode').isDisabled(),true);
  const before = await privateStore();
  await ui('#files').setInputFiles(files);
  await waitCount(files.length);
  assert.equal(await ui('#m4a-import').count(),0,'Model panel mounts on first question');
  for (const id of ['ask','qaCancel','askSubmit']) {
    assert.equal(await ui('#'+id).getAttribute('data-bricks-mounted'),'BasicButton',id);
  }
  assert.equal(await ui('#category').getAttribute('data-bricks-mounted'),'Dropdown');
  assert.equal(await card('lease.pdf').locator('[data-category="合約與法律"]').count(),1);
  for (const title of ['A.txt','B.txt','C.txt']) {
    assert.equal(await card(title).locator('[data-category="發票與收據"]').count(),1,title);
  }
  await layout();
  await shot('classification');
  pass('English lease and Traditional Chinese invoice classification with Bricks controls');
  await filter(/合約與法律/,1);
  assert.equal(await card('lease.pdf').count(),1);
  await click('#ask');
  await ui('#qa[open]').waitFor();
  assert.equal(await ui('#m4a-import').getAttribute('data-bricks-mounted'),'BasicButton');
  assert.equal(await ui('#m4a-download').isVisible(),false);
  await ask(invoiceQuestion,'unsupported');
  assert.equal(await evidence.count(),0);
  await click('#qaClose');
  await filter(/發票與收據/,3);
  assert.equal(await card('lease.pdf').count(),0);
  await filter(/全部分類/,files.length);
  pass('category filter limits question scope and can be reset');
  const getId = title=>card(title).getAttribute('data-result');
  const [original,copy,revision] = await Promise.all(['A.txt','B.txt','C.txt'].map(getId));
  assert.equal(new Set([original,copy,revision]).size,3);
  await click('[data-ask="'+original+'"]');
  await ui('#qa[open]').waitFor();
  assert.match(await ui('#qaScope').innerText(),/A\.txt/);
  await ask(invoiceQuestion,'evidence');
  assert.equal(await evidence.count(),1);
  assert.match(await evidence.first().innerText(),/A\.txt/);
  assert.equal(await ui('#response').isVisible(),false);
  await click('#qaClose');
  pass('single-document scope excludes a duplicate and a revision');
  await click('[data-similar="'+original+'"]');
  const related = id=>ui('#related [data-related="'+id+'"]');
  await related(copy).waitFor();
  assert.equal(await related(copy).getAttribute('data-kind'),'identical');
  assert.equal(await related(revision).getAttribute('data-kind'),'similar');
  assert.equal(await related(original).count(),0);
  assert.equal(await related(await getId('lease.pdf')).count(),0);
  const matches = await ui('#related [data-related]').evaluateAll(els=>els.map(el=>el.dataset.related));
  assert.ok(matches.indexOf(copy)<matches.indexOf(revision));
  assert.equal(Number(await related(copy).getAttribute('data-score')),1);
  const score = Number(await related(revision).getAttribute('data-score'));
  assert.ok(score>0 && score<1,'revised invoice must not be marked identical');
  await layout();
  await shot('similarity');
  await click(related(revision));
  await ui('#reader[open]').waitFor();
  assert.equal(await ui('#readerTitle').innerText(),'C.txt');
  assert.match(await ui('#excerpt').innerText(),/AB12345679/);
  await click('#readerClose');
  if(await ui('#related').isVisible()) await click('#relatedClose');
  pass('exact duplicate and changed number ranked separately, revision opens at source');

  await click('#ask');
  await ui('#qa[open]').waitFor();
  assert.equal(await ready(),false);
  await absent();
  pass('question without supporting evidence abstains without a model');
  await ask('藍莓記號','evidence');
  assert.equal(await evidence.count(),1);
  await click(evidence.first());
  await ui('#reader[open]').waitFor();
  assert.match(await ui('#excerpt').innerText(),/<img data-probe=/);
  assert.equal(await ui('img[data-probe]').count(),0);
  await click('#readerClose');
  if(!await ui('#qa').isVisible()) await click('#ask');
  pass('document markup remains inert in evidence and reader');

  await ask('What is the monthly rent?','evidence');
  assert.equal(await ready(),false);
  const citation = ui('#citations [data-citation="1"]');
  await citation.filter({hasText:'lease.pdf'}).waitFor();
  await layout();
  await click(citation);
  await ui('#paper').waitFor();
  assert.equal(await ui('#readerTitle').innerText(),'lease.pdf');
  assert.match(await ui('#number').innerText(),/2\s*\/\s*2/);
  assert.match(await ui('#excerpt').innerText(),/12000 TWD/);
  assert.match((await ui('#excerpt mark').allTextContents()).join(' '),/monthly|rent/i);
  await layout();
  await shot('citation');
  await click('#readerClose');
  if(!await ui('#qa').isVisible()) await click('#ask');
  pass('retrieval-only question opens the right PDF page with a highlighted passage');
  await ui('#m4a-file').setInputFiles(invalidPack);
  await state('error');
  assert.equal(await ready(),false);
  assert.ok((await ui('#qaStatus').innerText()).trim().length);
  pass('wrong ZIP rejected without loading executable code');
  if (pack) {
    const start = Date.now();
    await ui('#m4a-file').setInputFiles(pack,{timeout:120000});
    await state('loading',120000);
    await ui('#m4a-progress').waitFor();
    await state('ready',240000);
    report.timingsMs.load = Date.now()-start;
    assert.equal(await ready(),true);
    pass('verified model pack loaded on demand');
    const now = Date.now();
    await ask(invoiceQuestion,'answered',240000);
    assert.equal(await ui('#response').isVisible(),true);
    report.timingsMs.answer = Date.now()-now;
    const answer = (await ui('#answer').innerText()).trim();
    assert.match(answer.replace(/[\s,，]/g,''),/6800/);
    assert.doesNotMatch(answer,/12000/);
    assert.match(await citation.innerText(),/[ABC]\.txt/);
    await layout();
    await shot('local-answer');
    await click(citation);
    await ui('#reader[open]').waitFor();
    assert.match(await ui('#excerpt').innerText(),/6800/);
    await click('#readerClose');
    if(!await ui('#qa').isVisible()) await click('#ask');
    pass('real local generation returned the known invoice amount and a matching source');
    await absent();
    assert.equal(await ready(),true);
    pass('model abstains when evidence is absent and clears prior citations');
    await click('#m4a-unload-llm');
    await page.waitForFunction(()=>!window.KnowledgeModel.ready);
    pass('unload releases the active model');
    await ui('#m4a-file').setInputFiles(pack,{timeout:120000});
    await state('loading',120000);
    await click('#m4a-cancel');
    await state('cancelled');
    assert.equal(await ready(),false);
    await ask('What is the monthly rent?','evidence');
    assert.match(await citation.innerText(),/lease\.pdf/);
    pass('cancel in progress and return to retrieval without a model');
  }
  await click('#qaClose');
  startup = true;
  await page.reload();
  await ui('body[data-ready=true][data-storage=memory]').waitFor();
  startup = false;
  await waitCount(0);
  assert.equal(await ready(),false);
  assert.deepEqual(await privateStore(),before);
  await page.goto('about:blank');
  startup = true;
  await page.goto(site.href.split('#')[0]);
  await ui('body[data-ready=true][data-storage=memory]').waitFor();
  startup = false;
  await click('#ask');
  const link = ui('#m4a-download');
  await link.waitFor();
  const download = new URL(await link.getAttribute('href'));
  assert.equal(download.origin,'https://github.com');
  assert.match(download.pathname,/^\/forself\/Knowledge4Agent\/releases\/download\/v[\d.]+\/Knowledge4Agent-Qwen\.zip$/);
  assert.equal(await ready(),false);
  assert.deepEqual(report.errors,[]);
  assert.deepEqual(report.network,[]);
  pass('private session clears on reload and normal sessions offer a manual model download only');
  report.pass = true;
} catch (error) {
  await shot('error').catch(()=>{});
  console.error(await page.evaluate(()=>({
    status:document.getElementById('status')?.textContent,
    qaStatus:document.getElementById('qaStatus')?.textContent,
    state:document.getElementById('qaStatus')?.dataset.state,
    dialog:document.querySelector('dialog[open]')?.id
  })).catch(()=>null),report.network,report.errors);
  throw error;
} finally {
  await browser.close();
  await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
}
