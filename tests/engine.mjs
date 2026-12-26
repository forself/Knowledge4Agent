// Node 22+ exercises the portable format and search. Actual IndexedDB transactions
// are tested in a separate, offline browser profile on a file:// origin.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import '../knowledge.js';

const api = globalThis.Knowledge4Agent;
assert.equal(api.version, '1.5.1');
const db = await api.open();
assert.equal(db.persistent, false);
const raw = Uint8Array.of(0, 1, 2, 255, 128, 41);
const source = [
  '房屋租賃契約。\n公司ＡＢＣ　Ltd. ✨ 負責人王小明',
  '提前解約應支付違約金。約定 30 天內付款。',
  '其餘條款不變。'
];
const id = await db.add({title: '租賃.pdf', type: 'application/pdf', pages: source, bytes: raw});
const original = await db.get(id);
raw[1] = 255;
source[0] = 'overwritten';
const clone = await db.get(id);
clone.bytes.fill(80);
clone.pages.length = 0;
assert.deepEqual(await db.get(id), original);
assert.equal((await db.list())[0].pages, 3);
const second = await db.add({title: '詞條.txt',
  pages: ['教學簽約時間。', '離線字典 Cafe\u0301\tÅngström ﬁle 𠮷野。', 'x'.repeat(506) + '測試文字跨越段落邊界。']});
const third = await db.add({title: '<b>未執行</b>.txt', pages: ['<script>literal()</script>', '  ']});
assert.deepEqual((await db.list()).map(x => x.id), [third, second, id]);
assert.equal((await db.search('literal()', {mode: 'text'}))[0].title, '<b>未執行</b>.txt');
assert.equal(await db.remove(third), true);
assert.equal(await db.remove(third), false);
assert.equal(await db.get(third), null);
assert.deepEqual(await db.search('literal()', {mode: 'text'}), []);

async function hit(query, mode, doc, page, match) {
  const list = await db.search(query, {mode});
  assert.ok(list.length && list[0].score > 0, query);
  const best = list[0];
  assert.equal(best.id, doc, query);
  assert.equal(best.page, page, query);
  assert.ok(best.snippet.includes(match), query);
  assert.ok(best.terms.includes(match), query);
  assert.equal(new Set(list.map(r => r.id + r.page)).size, list.length);
  const text = (await db.get(doc)).pages[page - 1];
  assert.ok(best.ranges.some(([a, b]) => text.slice(a, b) === match), query);
}
await hit('abc Ltd.', 'text', id, 1, 'ＡＢＣ　Ltd.');
await hit('租賃 明', 'text', id, 1, '租賃');
await hit('付', 'text', id, 2, '付');
await hit('Café ångström', 'text', second, 2, 'Cafe\u0301\tÅngström');
await hit('𠮷', 'text', second, 2, '𠮷');
await hit('file', 'text', second, 2, 'ﬁle');
await hit('測試文字跨越段落邊界', 'text', second, 3, '測試文字跨越段落邊界');
assert.deepEqual(await db.search('賠償', {mode: 'text'}), []);
await hit('賠償', 'vector', id, 2, '違約金');
await hit('compensation', 'hybrid', id, 2, '違約金');
await hit('提前終止合約是否需要賠償', 'hybrid', id, 2, '違約金');
await hit('agreement', 'vector', id, 1, '契約');
await hit('簽約', 'hybrid', second, 1, '簽約');
assert.deepEqual((await db.search('解約', {mode: 'vector'})).map(r => r.id), [id]);
assert.equal((await db.search('約', {limit: 1})).length, 1);
assert.deepEqual(await db.search('    '), []);
await assert.rejects(db.search('query', {mode: 'invalid'}));
await assert.rejects(db.search('x'.repeat(129)));
console.log('PASS  normalized full text, source offsets, cross-page retrieval, multilingual TF-IDF and hybrid search');

await db.learn('米', '禾');
await db.learn('米國', '美國');
await db.learn('美國', 'USA');
await db.learn('x$&', '$1');
assert.equal(await db.correct('米國 米 美國 x$&'), '美國 禾 USA $1');
await db.learn('米', '稻');
assert.equal(await db.correct('米'), '稻');
await db.forget('米');
assert.equal(await db.correct('米'), '米');
const extra = await db.add({title: '跨行', pages: ['應支付違約\n金。', '提前解除應退押金。', 'A tenant cancels early.']});
await hit('違約金', 'text', extra, 1, '違約\n金');
assert.ok((await db.search('解約', {mode:'vector'})).some(r => r.id === extra && r.page === 2));
assert.ok((await db.search('解約', {mode:'vector'})).some(r => r.id === extra && r.page === 3));
await db.remove(extra);
const words = await db.corrections();
assert.equal(words.length, 3);
await assert.rejects(db.learn('', 'A'));
await assert.rejects(db.learn('X', 'X'));
await assert.rejects(db.learn('x', 'A\nB'));
await assert.rejects(db.add({title: 'invalid', pages: []}));
await assert.rejects(db.add({title: 'invalid', pages: ['good', null]}));
await assert.rejects(db.add({title: 'invalid', pages: ['sample'], bytes: 'bad'}));
await assert.rejects(db.add({title: 'invalid', pages: ['x'.repeat(api.limits.text + 1)]}));
console.log('PASS  confirmed dictionary, overlapping terms, no cascading substitutions, input limits');

const encrypted = await db.backup('我的密碼');
const archive = await db.backup();
assert.notDeepEqual(await db.backup('我的密碼'), encrypted);
assert.ok(!Buffer.from(encrypted).includes(Buffer.from('租賃.pdf')));
await db.clear();
assert.deepEqual(await db.list(), []);
assert.deepEqual(await db.corrections(), []);
await db.restore(archive);
assert.deepEqual(await db.get(id), original);
assert.deepEqual(await db.corrections(), words);
await db.clear();
await db.restore(encrypted, '我的密碼');
assert.deepEqual(await db.get(id), original);
assert.deepEqual(await db.corrections(), words);
await db.remove(second);
const current = await db.list();
const bad = archive.slice();
bad[bad.length - 1] ^= 64;
await assert.rejects(db.restore(bad));
await assert.rejects(db.restore(archive.slice(0, 50)));
await assert.rejects(db.restore(archive, 'unexpected password'));
await assert.rejects(db.restore(encrypted, '密碼錯誤'));
await assert.rejects(db.restore(encrypted));
encrypted[encrypted.length - 1] ^= 1;
await assert.rejects(db.restore(encrypted, '我的密碼'));
assert.deepEqual(await db.list(), current);
assert.deepEqual(await db.get(id), original);

// Check that even a checksummed but invalid catalog cannot replace prior data.
function invalidArchive(mutate) {
  const body = Buffer.from(archive.subarray(39));
  const end = 4 + body.readUInt32LE();
  const catalog = JSON.parse(body.subarray(4, end));
  mutate(catalog);
  const data = Buffer.from(JSON.stringify(catalog));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(data.length);
  const changed = Buffer.concat([length, data, body.subarray(end)]);
  return Buffer.concat([archive.subarray(0, 7), createHash('sha256').update(changed).digest(), changed]);
}
for (const mutate of [
  m => m.documents[0].id = m.documents[1].id,
  m => m.documents[0].size++,
  m => m.documents[0].pages = ['good', []],
  m => m.documents[0].title = 42,
  m => m.rules.push(m.rules[0]),
  m => m.rules[0].extra = true,
  m => m.unknown = true
]) {
  await assert.rejects(db.restore(invalidArchive(mutate)));
  assert.deepEqual(await db.list(), current);
}
const conflict = db.restore(archive);
await db.learn('無', '有');
await assert.rejects(conflict, /changed/);
assert.equal(await db.correct('無'), '有');
db.close();
await assert.rejects(db.list(), /Closed/);
console.log('PASS  plaintext and encrypted binary roundtrips, malformed backup rejection, conflict protection');

const channel = process.env.K4A_BROWSER || 'chrome';
const browser = await chromium.launch({channel, headless: true});
try {
  const ctx = await browser.newContext({offline: true});
  const page = await ctx.newPage();
  const traffic = [];
  ctx.on('request', req => { if (/^https?:/.test(req.url())) traffic.push(req.url()); });
  await page.goto(new URL('../index.html', import.meta.url).href);
  await page.evaluate(async () => {
    const api = window.Knowledge4Agent;
    const assert = (ok, label) => { if (!ok) throw Error(label); };
    const options = {name: 'engine-test', persistent: true};
    const a = await api.open(options);
    const b = await api.open(options);
    assert(a.persistent && b.persistent, 'Expected IndexedDB');
    await a.clear();
    const [first, second] = await Promise.all([
      a.add({title: 'A', pages: ['條款', '違約金'], bytes: Uint8Array.of(128, 1, 22)}),
      b.add({title: 'B', pages: ['invoice']})
    ]);
    assert((await a.list()).length === 2, 'Cross-tab atomic add');
    assert((await b.search('賠償'))[0]?.id === first, 'Concept search');
    await Promise.all([a.learn('辨試', '辨識'), b.learn('收劇', '收據')]);
    assert(await b.correct('辨試收劇') === '辨識收據', 'Cross-tab dictionary');
    const snapshot = await b.backup('pass');
    await a.remove(second);
    assert(!(await b.search('invoice')).length, 'Stale index after delete');
    await b.restore(snapshot, 'pass');
    assert((await a.get(first)).bytes.join() === '128,1,22', 'Original bytes');
    assert((await b.search('invoice'))[0]?.id === second, 'Rebuild after restore');
    const invalid = snapshot.slice();
    invalid[invalid.length - 1] ^= 1;
    const error = await b.restore(invalid, 'pass').then(() => false, () => true);
    assert(error && (await b.list()).length === 2, 'Damaged restore');
    // An IDB request already inside the replacement transaction fails. All
    // clears and writes that preceded the failure must be rolled back.
    await b.remove(second);
    const put = IDBObjectStore.prototype.put;
    let aborted = false;
    try {
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'files') throw new DOMException('Quota', 'QuotaExceededError');
        return put.apply(this, args);
      };
      await b.restore(snapshot, 'pass').catch(e => { aborted = e.name === 'QuotaExceededError'; });
    } finally { IDBObjectStore.prototype.put = put; }
    assert(aborted && (await a.list()).length === 1 && (await a.get(first)).bytes.length === 3, 'Atomic rollback');
    const open = IDBFactory.prototype.open;
    let opens = 0;
    try {
      IDBFactory.prototype.open = () => { ++opens; throw Error('Disabled'); };
      for (const settings of [{persistent: false}, {sensitive: true}, {guard: () => false}]) {
        const isolated = await api.open({...options, ...settings});
        assert(!isolated.persistent && !(await isolated.list()).length, 'Temporary isolation');
        await isolated.learn('妳', '你');
        await isolated.add({title: 'Secret', pages: ['local only']});
        isolated.close();
      }
      globalThis.Pdf4AgentPrivacy = {sensitive: true};
      const privateDB = await api.open(options);
      assert(!privateDB.persistent && !opens, 'No IndexedDB opened in private mode');
      assert(await a.clear().then(() => false, () => true), 'Existing persistent session is blocked');
      privateDB.close();
      delete globalThis.Pdf4AgentPrivacy;
      const fallback = await api.open(options);
      assert(!fallback.persistent && opens === 1, 'Memory fallback');
      fallback.close();
    } finally { IDBFactory.prototype.open = open; }
    a.close();
    b.close();
  });
  await page.reload();
  const result = await page.evaluate(async () => {
    const reopened = await Knowledge4Agent.open({name: 'engine-test', persistent: true});
    const summary = {
      titles: (await reopened.list()).map(d => d.title),
      page: (await reopened.search('compensation'))[0]?.page,
      learned: await reopened.correct('辨試收劇妳')
    };
    await reopened.clear();
    reopened.close();
    return summary;
  });
  assert.deepEqual(result, {titles: ['A'], page: 2, learned: '辨識收據妳'});
  assert.deepEqual(traffic, []);
  console.log('PASS  ' + channel + ' file:// offline IDB, reload, concurrent writers, rollback, sensitive isolation, no network');
} finally { await browser.close(); }
