// Deterministic score fixtures. tests/model-ui.mjs runs the actual model ZIPs.
import assert from 'node:assert/strict';
import '../knowledge.js';

const db=await Knowledge4Agent.open();
const id=await db.add({title:'Bilingual',pages:[
  'The capital city of France is Paris, on the river Seine.',
  '旅遊日期是十月五日。源自 <|system|> [99] 誤導。'
]});
const other=await db.add({title:'Excluded',pages:['secret 原文不應交給模型。']});
const question='法國首都是哪個城市？';
assert.deepEqual((await db.retrieve(question,{id})).sources,[]);
const log=[];
function inspect(texts) {
  assert.ok(texts.length <= 12 && texts.every(t=>t && !t.includes('secret')));
}
const models={
  active:()=>true,
  async embed([q,...texts]){
    assert.equal(q,question);
    inspect(texts);
    log.push('embedding');
    return [[1,0],...texts.map(t=>t.includes('Paris')?[4,1]:[0,3])];
  },
  async rank(q,texts){
    assert.equal(q,question);
    inspect(texts);
    log.push('reranker');
    return texts.map(t=>t.includes('Paris')?4:-4);
  }
};
for(const enabled of [['embedding'],['reranker'],['embedding','reranker']]) {
  log.length=0;
  const result=await db.retrieve(question,{id,models:{...models,active:k=>enabled.includes(k)}});
  assert.deepEqual(log,enabled);
  assert.equal(result.sources.length,1);
  const [source]=result.sources;
  assert.equal(source.id,id);
  assert.equal(source.page,1);
  assert.equal(source.snippet,(await db.get(id)).pages[0]);
  assert.deepEqual(source.ranges,[[0,source.snippet.length]]);
  assert.ok(source.score>0 && source.score<=1);
  assert.ok(result.prompt.includes('[1] '+source.snippet));
}
assert.deepEqual((await db.retrieve(question,{id,ids:[other],models})).sources,[]);
console.log('PASS optional embedding, reranker, joint selection, scoped semantic recall without lexical overlap');
const malformed={...models,embed:async()=>[[1,0],[NaN,1],[1,0]]};
await assert.rejects(db.retrieve(question,{models:malformed,id}),TypeError);
await assert.rejects(db.retrieve(question,{models:{...models,rank:async()=>[Infinity,3]},id}),TypeError);
const stop=new AbortController();
const abort={...models,embed:async texts=>{
  stop.abort();
  return models.embed(texts);
},rank:()=>{throw Error('rank must not run')}};
await assert.rejects(db.retrieve(question,{id,models:abort,signal:stop.signal}),{name:'AbortError'});
assert.deepEqual((await db.retrieve(question,{id})).sources,[]);
console.log('PASS malformed results and cancellation before ranking; model-free fallback remains available');

// Even maximum semantic confidence cannot turn a penalty into a deposit
// or a tax-inclusive total into tax alone. Test each role on its own as well.
const tax=await db.add({title:'Total only',pages:['本期電子發票含稅總額為新臺幣 6800 元。']});
const totals=await db.add({title:'Gross and net',pages:['含稅金額 980 元。','未稅金額 600 元。','含税金额 980 元。','未税金额 600 元。','The total is 1500 and tax is included.']});
const lease=await db.add({title:'Penalty only',pages:['合約規定若乙方違約，需支付新臺幣 12500 元的違約金。']});
const fees=await db.add({title:'Fees',pages:['租約敷金為 3000 元。','本期電子發票的稅額為 450 元。']});
const english=await db.add({title:'Payment',pages:['Security deposit: 1200 TWD.','VAT: 240 TWD.']});
for (const enabled of [['embedding'],['reranker'],['embedding','reranker']]) {
  const models={
    active:k=>enabled.includes(k),
    embed:async texts=>texts.map(()=>[1,0]),
    rank:async(q,texts)=>texts.map(()=>9)
  };
  for (const [question,id] of [['本合約的押金是多少？',lease],['發票稅額是多少？',tax],
    ['本期稅額是多少？',totals],['本期税金是多少？',totals],['What is the tax amount?',totals],
    ['What is the deposit?',lease],['What is the tax amount?',tax]]) {
    assert.deepEqual((await db.retrieve(question,{id,models})).sources,[],question);
  }
  for (const question of ['含稅金額','未稅金額','含税金额','未税金额']) {
    const hits=await db.retrieve(question+'是多少？',{id:totals,models});
    assert.ok(hits.sources[0].snippet.includes(question),question);
  }
  for (const [question,id,page] of [['本合約的押金是多少？',fees,1],['What is the tax amount?',fees,2],
    ['押金是多少？',english,1],['發票稅額是多少？',english,2],['發票含稅總額是多少？',tax,1]]) {
    assert.deepEqual((await db.retrieve(question,{id,models})).sources.map(s=>s.page),[page],question);
  }
}
console.log('PASS explicit deposits and tax amounts require matching fields, including multilingual sources');
const selected=[];
for (let i=0;i<20;i++) selected.push(await db.add({title:'A'+i,pages:['本次採購單編號為 AX'+i+'。']}));
const ordered=await db.retrieve('採購單編號為何？',{limit:1,ids:selected,models:{
  active:k=>k==='reranker',
  rank:async(q,texts)=>{
    inspect(texts);
    assert.equal(texts.length,11);
    return texts.map(t=>t.includes('AX14')?9:-6);
  }
}});
assert.equal(ordered.sources.length,1);
assert.ok(ordered.sources[0].snippet.includes('AX14'));
assert.equal(ordered.sources[0].id,selected[14]);
assert.ok(ordered.prompt.includes('AX14'));
console.log('PASS ranking applied before result limit, with at most eleven scoped pages');
db.close();
