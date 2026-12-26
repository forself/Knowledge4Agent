import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const read=name=>fs.readFileSync(name,'utf8');
const html=read('index.html');
execFileSync(process.execPath,['scripts/build-ui.mjs','--check'],{stdio:'inherit'});
const lock=JSON.parse(read('vendor/sources.json'));
assert.ok(lock.bricks.components.includes('FeatureCard'));
assert.ok(lock.bricks.components.includes('NativeDialog'));
assert.ok(lock.bricks.components.includes('Dropdown'));
assert.match(read('licenses/Apache-2.0.txt'),/Apache License/);
assert.match(read('licenses/Bricks4Agent-MIT.txt'),/Bricks4Agent contributors/);
assert.match(lock.bricks.commit,/^[0-9a-f]{40}$/);
assert.match(read('LICENSE'),/MIT License/);
const notices=read('THIRD_PARTY_NOTICES.md');
for(const f of ['Bricks4Agent','PDF.js','Apache','MIT','授權']) assert.ok(notices.includes(f),f);
for(const f of fs.readdirSync('licenses')){
  assert.ok(lock.files['licenses/'+f] && read('licenses/'+f).length>100,f);
}
assert.match(html,/Content-Security-Policy/);
assert.match(html,/frame-src 'self'; connect-src blob:;/);
assert.doesNotMatch(html,/<iframe|models\/(?:bridge|relay)/i);
assert.doesNotMatch(read('app.js'),/\b(?:Authorization|Bearer)\b|(?:https?:\/\/|127\.0\.0\.1)/);
for(const name of ['models/bridge.js','models/relay.mjs']) execFileSync(process.execPath,['--check',name]);
assert.doesNotMatch(html,/<(?:button|input|select|textarea|dialog)\b/i,'Use Bricks controls');
for(const match of html.matchAll(/(?:href|src)="([^"]+)"/g)){
  const link=match[1];
  if(link.startsWith('#')||link.startsWith('data:')||link==='downloads/Knowledge4Agent.zip') continue;
  assert.ok(!link.includes(':')&&!link.startsWith('/')&&!link.includes('..')&&fs.existsSync(link),link);
}
for(const f of ['knowledge.js','app.js']){
  execFileSync(process.execPath,['--check',f]);
  assert.doesNotMatch(read(f).replace(/async fetch\(\{(?:name|filename)\}\)/g,''),/\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|EventSource|eval)\s*\(/,f);
}
console.log('Local paths, public Bricks controls, notices and offline entry checked.');

const {createHash}=await import('node:crypto');
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const client=read('model.js');
const catalog=read('models/catalog.js');
const pin=JSON.parse(catalog.slice(catalog.indexOf('['),catalog.lastIndexOf(']')+1)).find(m=>m.id==='qwen-05');
assert.equal(pin.sha256,'5bf437ef5061644bc4a78df455db0990001e0982009a7fead87b928f2187a172');
for (const path of ['scripts/inference.mjs','scripts/build-model.mjs','scripts/legacy-pin.json','model-notices'])
  assert.ok(!fs.existsSync(path),'Model4Agent must own '+path);
assert.ok(!JSON.parse(read('package.json')).devDependencies['@wllama/wllama']);
assert.ok(html.indexOf('src="models/retrieval.js"')<html.indexOf('src="knowledge.js"'));
assert.match(read('app.js'),/retrieval\.answer\(/);
assert.match(read('knowledge.js'),/engine\.createIndex\(/);
for (const path of ['knowledge.js','app.js']) {
  assert.doesNotMatch(read(path),/\b(?:grounded|classifyDocs|relatedDocs|scorePassages|answerWarning)\s*\(|\.(?:embed|rank|generate)\s*\(|new Wllama\(/);
}
execFileSync(process.execPath,['scripts/vendor-models.mjs','--check'],{stdio:'inherit'});
assert.equal(pin.licenses,sha('models/model-notices/sources.json'));
assert.equal(pin.readme,sha('models/model-notices/Qwen-original.md'));
assert.equal(pin.chunks.length,Math.ceil(pin.bytes/pin.blockSize));
assert.ok(pin.url.endsWith('/v1.1.0/Knowledge4Agent-Qwen.zip'));
assert.ok(read('models/catalog.js').includes(pin.sha256),'Legacy Qwen 1.1.0 ZIP compatibility');
assert.ok(notices.includes('models/THIRD_PARTY_NOTICES.md'));
for (const entry of ['retrieval','catalog','manager','panel','providers','connection']) {
  const src='src="models/'+entry+'.js"';
  assert.ok(html.includes(src) && html.indexOf(src) < html.indexOf('src="model.js"'));
  execFileSync(process.execPath,['--check','models/'+entry+'.js']);
}
assert.match(pin.sha256,/^[a-f\d]{64}$/);
assert.equal(pin.modelSHA,'74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db');
const included=JSON.parse(read('models/model-notices/sources.json'));
for(const f of ['Qwen-Apache-2.0.txt','llama.cpp.txt','wllama-MIT.txt','esbuild-MIT.txt','musl-COPYRIGHT.txt','emscripten.txt','llvm.txt'])assert.ok(included[f],f);
for(const [path,meta] of Object.entries(included))assert.equal(sha('models/model-notices/'+path),meta.sha256,path);
assert.ok(read('models/model-notices/Qwen-original.md').includes('授權')&&read('models/model-notices/Qwen-original.md').includes('licensing'));
assert.ok(notices.includes('models/model-notices/README.md'));
for(const name of ['Apache-2.0.txt','Google Material Design Icons','Bricks4Agent-MIT.txt','ort-MIT.txt','ort-ThirdPartyNotices.txt','tokenizers.txt','unicode.txt','llama.cpp.txt','wllama-MIT.txt']) {
  assert.ok(notices.includes(name),name);
}
// All relative attribution links in the unmodified Model4Agent notice must work in an offline ZIP.
for (const [,link] of read('models/THIRD_PARTY_NOTICES.md').matchAll(/\]\(([^)]+)\)/g)) {
  if (!link.startsWith('https://')) assert.ok(fs.existsSync('models/'+link),link);
}
for(const file of ['Bricks4Agent-MIT.txt','Apache-2.0.txt'])assert.equal(sha('licenses/'+file),sha('models/licenses/'+file),file);
assert.ok(notices.includes('WebGPU 加速') && notices.includes('WebGPU acceleration'));
for(const file of ['qwen-accelerator.js','semantic-accelerator.js']){
  assert.ok(!html.includes(file),'Do not load '+file+' at startup');
  const bytes=fs.readFileSync('models/'+file);
  const sri='sha256-'+createHash('sha256').update(bytes).digest('base64');
  assert.ok(read('models/manager.js').includes(sri),'Missing acceleration integrity pin for '+file);
}
assert.equal(html.split('src="model.js"').length,2);
assert.ok(html.indexOf('src="model.js"')<html.indexOf('src="app.js"'));
execFileSync(process.execPath,['--check','model.js']);
assert.doesNotMatch(client,/\b(?:fetch|XMLHttpRequest|sendBeacon|WebSocket|eval)\s*\(/);
console.log('Verified model release pins, '+Object.keys(included).length+' notices and local model loader.');
