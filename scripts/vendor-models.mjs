// Build-time snapshot. End users need no network, package manager or sibling repository.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const upstream=path.resolve(process.env.MODEL4AGENT || '../Model4Agent');
const base='models';
const snapshot='SNAPSHOT.json';
const source='https://github.com/forself/Model4Agent';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const required=['retrieval.js','catalog.js','manager.js','semantic-accelerator.js','qwen-accelerator.js','panel.js','panel.css','providers.js','connection.js','connection.css',
  'bridge.html','bridge.js','relay.mjs','CONNECT.md','LICENSE','THIRD_PARTY_NOTICES.md',
  // Preserve relative references in the original upstream notice, without including vision code or models.
  'licenses/Bricks4Agent-MIT.txt','licenses/Apache-2.0.txt','vision/NOTICES.md'];
const notices=['model-notices','vision/licenses'];
const files=(dir,folder)=>fs.readdirSync(path.join(dir,folder),{withFileTypes:true}).map(entry=>{
  assert.ok(entry.isFile() && /^[\w.-]+$/.test(entry.name),entry.name);
  if(folder==='vision/licenses') assert.ok(entry.name.endsWith('.txt'));
  return folder+'/'+entry.name;
});
if (!process.argv.includes('--check')) {
  const git=(...args)=>execFileSync('git',args,{cwd:upstream,encoding:'utf8'}).trim();
  const commit=git('rev-parse','HEAD');
  const version=git('show',commit+':manager.js').match(/version:\s*['"]([\d.]+)['"]/)[1];
  const names=[...required,...notices.flatMap(folder=>files(upstream,folder))].sort();
  assert.equal(git('status','--porcelain','--',...names),'','Commit Model4Agent before importing');
  const entries={};
  for (const name of names) {
    const data=fs.readFileSync(path.join(upstream,name));
    const file=path.join(base,name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,data);
    entries[name]=digest(data);
  }
  fs.writeFileSync(path.join(base,snapshot),JSON.stringify({version,commit,source,entries},null,2)+'\n');
}
const pin=JSON.parse(fs.readFileSync(path.join(base,snapshot)));
assert.equal(pin.source,source);
assert.match(pin.commit,/^[a-f0-9]{40}$/);
assert.equal(pin.version,'1.7.0');
const manager=fs.readFileSync(path.join(base,'manager.js'),'utf8');
assert.equal(manager.match(/version:\s*['"]([\d.]+)['"]/)[1],pin.version);
const expected=[...required,...notices.flatMap(folder=>files(base,folder))].sort();
assert.deepEqual(Object.keys(pin.entries),expected);
const actual=fs.readdirSync(base,{recursive:true,withFileTypes:true}).filter(e=>!e.isDirectory()).map(e=>{
  assert.ok(e.isFile(),e.name);
  return path.relative(base,path.join(e.parentPath,e.name)).split(path.sep).join('/');
});
assert.deepEqual(actual.sort(),[...expected,snapshot].sort());
for (const file of required.concat('model-notices/README.md','model-notices/sources.json','model-notices/origins.json',
  ...['ort-MIT.txt','ort-ThirdPartyNotices.txt','tokenizers.txt','Apache-2.0.txt','unicode.txt','llama.cpp.txt','wllama-MIT.txt'].map(n=>'model-notices/'+n))) {
  assert.ok(pin.entries[file],file);
}
for (const [name,sha] of Object.entries(pin.entries)) {
  assert.equal(digest(fs.readFileSync(path.join(base,name))),sha,name);
}
// Keep each localized source reference tied to the original licenses and packs.
const documentJSON=name=>JSON.parse(fs.readFileSync(path.join(base,'model-notices',name)));
const origins={...documentJSON('sources.json'),...documentJSON('origins.json')};
for (const [name,meta] of Object.entries(origins)) {
  if (meta.sha256) assert.equal(pin.entries['model-notices/'+name],meta.sha256,name);
}
const script=fs.readFileSync(path.join(base,'catalog.js'),'utf8');
const catalog=JSON.parse(script.slice(script.indexOf('['),script.lastIndexOf(']')+1));
assert.deepEqual([...new Set(catalog.map(m=>m.kind))].sort(),['embedding','llm','reranker']);
for (const entry of catalog) {
  assert.equal(origins[entry.id].source,'https://huggingface.co/'+entry.repo+'/tree/'+entry.revision);
  assert.equal(origins[entry.id].license,entry.license);
  assert.match(entry.url,/^https:\/\/github\.com\/forself\/(Knowledge|Model)4Agent\/releases\/download\/v[\d.]+\/[\w.-]+\.zip$/);
  assert.ok(entry.url.endsWith('/'+entry.archive));
  assert.match(entry.sha256,/^[a-f0-9]{64}$/);
  assert.equal(entry.chunks.length,Math.ceil(entry.bytes/entry.blockSize));
}
console.log('Verified Model4Agent '+pin.version+' @ '+pin.commit+' · '+expected.length+' runtime files and notices.');
