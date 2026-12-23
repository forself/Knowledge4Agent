// End-to-end boundary checks using the same classic scripts as the released ZIP.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({channel:process.env.K4A_BROWSER || 'chrome'});
try {
  const page=await browser.newPage({offline:true});
  const network=[];
  page.on('request',request=>{if(/^https?:/.test(request.url()))network.push(request.method())});
  await page.goto(new URL('../index.html',import.meta.url).href);
  await page.locator('body[data-ready=true]').waitFor();
  // Exercise the legacy classic-script entry without explicitly importing the sibling.
  await page.evaluate(()=>{delete window.Model4AgentRetrieval;delete window.Knowledge4Agent});
  await page.addScriptTag({url:new URL('../knowledge.js',import.meta.url).href});
  const result=await page.evaluate(async()=>{
    const api=window.Knowledge4Agent;
    const old=await api.open();
    await old.add({title:'legacy',pages:['發票含稅總額為 6800 元。']});
    const compatibility=(await old.search('含稅總額')).length;
    old.close();
    const shared=window.Model4AgentRetrieval;
    const snapshots=[],methods=[];
    window.Model4AgentRetrieval={...shared,createIndex(docs,opts) {
      snapshots.push(docs.map(doc=>Object.keys(doc).sort()));
      const index=shared.createIndex(docs,opts);
      return Object.fromEntries(Object.entries(index).map(([name,method])=>[name,(...args)=>{
        methods.push(name);
        return method(...args);
      }]));
    }};
    const db=await api.open({sensitive:true});
    await db.learn('tyop','typo');
    const corrected=await db.correct('tyop');
    const id=await db.add({title:'a',pages:['發票含稅總額為 6800 元。'],bytes:new Uint8Array([1,2,3])});
    await db.search('發票');
    await db.classify();
    await db.related(id);
    const {sources}=await shared.answer('發票含稅總額是多少？',{retrieve:db.retrieve});
    await db.remove(id);
    const empty=await db.retrieve('發票含稅總額是多少？');
    db.close();
    return {compatibility,corrected,snapshots,methods,first:sources[0].snippet,after:empty.sources.length};
  });
  assert.deepEqual(result,{
    compatibility:1,corrected:'typo',snapshots:[[['id','pages','title']],[]],
    methods:['search','classify','related','retrieve','retrieve'],first:'發票含稅總額為 6800 元。',after:0
  });
  assert.deepEqual(network,[]);
  console.log('PASS legacy file:// entry, delegated search/classification/similarity/Q&A, cache invalidation and text-only scope');
} finally { await browser.close(); }
