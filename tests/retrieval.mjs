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
