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
assert.match(lock.bricks.commit,/^[0-9a-f]{40}$/);
assert.match(read('LICENSE'),/MIT License/);
const notices=read('THIRD_PARTY_NOTICES.md');
for(const f of ['Bricks4Agent','PDF.js','Apache','MIT','授權']) assert.ok(notices.includes(f),f);
for(const f of fs.readdirSync('licenses')){
  assert.ok(lock.files['licenses/'+f] && read('licenses/'+f).length>100,f);
}
assert.match(html,/Content-Security-Policy/);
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
