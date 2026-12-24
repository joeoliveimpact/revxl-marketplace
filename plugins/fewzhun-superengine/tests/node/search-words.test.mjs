// 0.2.5 search words (FEWZHUN-114): a short word finds its own longer forms again (M1), only search and the
// viewer's search match that widely (P2), the blind customer-question set of the 0.2.4 review, and the rule the
// server's meaning question is picked by (S20).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { checkConfig } from '../../core/config.mjs';
import { sameSubject } from '../../core/draft.mjs';
import { createSearch, sharesStem, tokens } from '../../core/search.mjs';
import { logicScript } from '../../viewer/view.mjs';
import { PLUGIN } from './helpers.mjs';

const pairs = (s) => s.split(' ').map((x) => x.split('/'));
// The spec's seven, then the same endings on other everyday words, inflected forms included.
const RELATED = pairs('pay/payment book/bookings store/storage apply/application sign/signature week/weekly wash/washer '
  + 'pay/payments paying/payment booked/bookings signed/signature washing/washers ship/shipment ship/shipping shipping/shipment quote/quotation '
  + 'rent/rental hour/hourly day/daily list/listings meet/meetings own/owner buy/buyer use/user use/usage bake/baker plan/planner '
  + 'shop/shopper roof/roofer copy/copier early/earlier manager/management installer/installation');
// The spec's list first; then words the endings alone would join.
const UNRELATED = pairs('plan/plants off/offer app/apply corn/corner form/former show/shower numb/number mess/message tot/total leg/legal '
  + 'ear/early tow/tower sign/signal plans/plants offs/offers corns/corners forms/former shows/showers signs/signals towing/tower '
  + 'sum/summer let/letter sold/solder sand/sandal care/career man/manage hung/hunger com/comment rep/reply dent/dental '
  + 'cancer/canceled market/marker store/story apple/application stage/station sting/stage');

// A curated spoke "shop" of { id: [title, body] } notes, as one throwaway workspace.
function shop(notes, id = 'words-test-0001') {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-words-'));
  fs.mkdirSync(path.join(ws, '20-Facts'));
  for (const [id, [title, body]] of Object.entries(notes)) fs.writeFileSync(path.join(ws, '20-Facts', `${id}.md`), `---\nid: ${id}\ntitle: ${title}\ntype: fact\nstatus: active\n---\n${body}\n`);
  const cfg = checkConfig({ install_id: id, spokes: { shop: { folders: ['20-Facts'], policy: 'curated' } } }, { mode: 'local', workspace: ws });
  return { ws, cfg, done: () => fs.rmSync(ws, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) };
}
// An engine that answers every question with every note, at one meaning score (null: found by keyword only).
const engineOf = (notes, semantic) => () => Object.keys(notes).map((id) => ({ path: `20-Facts/${id}.md`, score: 0.9, scores: { semantic } }));
const ids = (r) => r.hits.map((h) => h.id).sort();

test('M1: a longer word that is the shorter one plus a common ending matches, both ways round', () => {
  for (const [a, b] of RELATED) { assert.ok(sharesStem([a], b), `${a} ~ ${b}`); assert.ok(sharesStem([b], a), `${b} ~ ${a}`); }
});

test('M1, the other way: words that only look like a short word plus an ending still do not match', () => {
  for (const [a, b] of UNRELATED) { assert.ok(!sharesStem([a], b), `${a} !~ ${b}`); assert.ok(!sharesStem([b], a), `${b} !~ ${a}`); }
});

test('M1: "how can I pay" finds the payment note; "corn" does not find the corner note', async () => {
  const notes = { 'payment-methods': ['Payment methods', 'Cash, card and bank transfer are accepted.'], 'corner-shelf': ['Corner shelf', 'Fits any corner.'] };
  const s = shop(notes);
  try {
    for (const semantic of [0.9, null]) {
      const { search } = createSearch(s.cfg, { engine: engineOf(notes, semantic) });
      assert.deepEqual(ids(await search('how can I pay')), ['payment-methods'], `meaning score ${semantic}`);
      assert.deepEqual(ids(await search('do you sell corn')), [], `meaning score ${semantic}`);
    }
  } finally { s.done(); }
});

test('M1: the viewer\'s search follows the same word rule as search, on every pair above', () => {
  const FZ = vm.runInThisContext(`(() => { ${logicScript()}\nreturn FZ; })()`);
  const found = (q, t) => FZ.pageSearch({ notes: [{ id: 'n', path: 'n.md', spoke: 0, title: t, body: '', tags: [], aliases: [], status: 'active' }], graphs: [], spokes: [{ name: 'shop' }] }, q);
  for (const [want, list] of [[true, RELATED], [false, UNRELATED]]) {
    for (const [a, b] of list) for (const [q, t] of [[a, b], [b, a]]) {
      assert.equal(sharesStem([q], t), want, `search: ${q} / ${t}`);
      assert.equal(FZ.sharesStem([q], t), want, `the page's sharesStem: ${q} / ${t}`);
      const r = found(q, t);
      assert.equal(r.hits.length, want ? 1 : 0, `the page's search: ${q} / ${t}`);
      if (want) assert.equal(r.hits[0].why, `Matched title: ${q}`, 'and it says which word matched');
    }
  }
});

test('P2: two titles that differ by a derived word stay two subjects, so neither note replaces the other', () => {
  for (const [a, b] of [['Store policy', 'Storage policy'], ['Sign rules', 'Signature rules'], ['Pay dates', 'Payment dates'], ['Week plan', 'Weekly plan'], ['Form checklist', 'Former checklist']]) {
    assert.ok(!sameSubject(a, b), `${a} / ${b}`); assert.ok(!sameSubject(b, a), `${b} / ${a}`);
  }
  assert.ok(sameSubject('Store policy', 'Stores policy'), 'a plural is still the same subject');
});

const SET = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'tests', 'fixtures', 'blind-set.json'), 'utf8'));
const FLOOR_SET = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'tests', 'fixtures', 'floor-set.json'), 'utf8'));

test('blind set: every question with its rephrasings shares a word stem with its note, so the word rule never drops the answer', () => {
  const lost = SET.questions.filter((x) => !sharesStem(x.q.flatMap(tokens), SET.notes[x.note].join(' '))).map((x) => `${x.note}: ${x.q.join(' / ')}`);
  assert.deepEqual(lost, []);
});

// Needs the pinned engine (npm) and its local model, so it is off by default. FEWZHUN_REAL_ENGINE_DATA = a folder
// that keeps the install between runs.
test('real engine: the blind set finds 48 of 48 with two rephrasings and at least 38 of 48 alone; the floor set\'s unrelated questions find nothing (FEWZHUN_REAL_ENGINE=1)',
  { skip: process.env.FEWZHUN_REAL_ENGINE !== '1' && 'set FEWZHUN_REAL_ENGINE=1 to run', timeout: 1800000 }, async () => {
    const { installEngine, engineReindex } = await import('../../core/engine.mjs');
    const data = process.env.FEWZHUN_REAL_ENGINE_DATA || fs.mkdtempSync(path.join(os.tmpdir(), 'fz-real-data-'));
    const env = { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data };
    const open = (notes, id) => {
      const s = shop(notes, id);
      installEngine(s.cfg, { lockDir: path.join(PLUGIN, 'engine'), env });
      engineReindex(s.cfg, 'shop', { env });
      const { search } = createSearch(s.cfg, { env });
      return { ...s, ask: async (q) => { const r = await search(q, { limit: 6 }); assert.equal(r.ok, true, JSON.stringify(r.failed)); return ids(r); } };
    };
    const kept = [];
    try {
      const b = open(SET.notes, 'words-blind-01'); kept.push(b);
      const alone = []; const three = [];
      for (const x of SET.questions) {
        if (!(await b.ask(x.q[0])).includes(x.note)) alone.push(`${x.note}: ${x.q[0]}`);
        if (!(await b.ask(x.q)).includes(x.note)) three.push(`${x.note}: ${x.q.join(' / ')}`);
      }
      const n = SET.questions.length;
      console.log(JSON.stringify({ platform: process.platform, with_rephrasings: n - three.length, alone: n - alone.length, of: n, missed_alone: alone }));
      assert.deepEqual(three, [], 'with two rephrasings');
      assert.ok(n - alone.length >= 38, `asked alone: ${n - alone.length} of ${n}`);
      const f = open(FLOOR_SET.notes, 'words-floor-01'); kept.push(f);
      for (const u of FLOOR_SET.unrelated) for (const q of [...u, u]) assert.deepEqual(await f.ask(q), [], `unrelated: ${q}`);
    } finally {
      for (const s of kept) s.done();
      if (!process.env.FEWZHUN_REAL_ENGINE_DATA) fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  });

// ---------- S20: the server's meaning question ----------
// The rule the install test and its docs give: no word longer than 3 letters in common with the note, but a shared
// word stem. Checked on search itself, so the words and the code can't drift.
test('S20: search drops a note that shares no word stem with the question, however close the meaning; a word in another form is enough above the floor, two are enough below it', async () => {
  const notes = { 'shipment-times': ['Shipment times', 'Shipments leave the shop on Tuesdays and arrive in 3 days.'] };
  const s = shop(notes);
  try {
    const found = async (q, semantic) => ids(await createSearch(s.cfg, { engine: engineOf(notes, semantic) }).search(q)).length === 1;
    assert.equal(await found('how soon will my parcel get here', 0.99), false, 'no shared stem');
    assert.equal(await found('how soon does it ship', 0.86), true, 'ship ~ shipment, above the 0.85 floor');
    assert.equal(await found('how soon does it ship', 0.8), false, 'one shared stem, below the floor');
    assert.equal(await found('when does it ship and which day does it leave', 0.8), true, 'ship and leave, below the floor');
  } finally { s.done(); }
});

test('S20: the install test, its guide and the settings page all give that rule, and a miss says it too', () => {
  const text = (rel) => fs.readFileSync(path.join(PLUGIN, rel), 'utf8').replace(/\r\n/g, '\n');
  const sh = text('cli/done-test.sh');
  const line = (t, rx) => t.split('\n').find((l) => rx.test(l)) || '';
  for (const [where, t] of [['done-test.sh', sh.slice(sh.indexOf('# 5. meaning search'), sh.indexOf('# 6.'))], ['server-check.md', line(text('references/server-check.md'), /^- `semantic`:/)],
    ['CONFIG.md', line(text('config/CONFIG.md'), /^\| `done_test\.semantic`/)], ['brain.example.json', line(text('config/brain.example.json'), /"semantic"/)]]) {
    assert.match(t, /longer than 3 letters/, where); assert.match(t, /word stem/, where); assert.match(t, /ship/, `${where}: an example`);
  }
  assert.match(line(text('references/server-check.md'), /"did not find"/), /word stem/, 'the failure table names it first');
  // The check's own code, run on three answers from the server.
  const code = /NOTE="\$note" js '\n([\s\S]*?)'\)"\nelse bad "done_test\.semantic/.exec(sh)[1];
  const run = (q, results) => { let out = ''; new Function('r', 'E', 'console', code)({ results }, { DT_SEM_Q: q, DT_SEM_EXPECT: 'shop/a.md', NOTE: JSON.stringify({ text: '---\nid: a\n---\nShipments leave on Tuesdays.' }) }, { log: (l) => { out += l; } }); return out; };
  assert.match(run('how soon does it ship', [{ spoke: 'shop', path: 'a.md' }]), /^PASS /);
  assert.match(run('what leaves on tuesdays', [{ spoke: 'shop', path: 'a.md' }]), /^FAIL .*shares words with the note \(tuesdays\)/);
  assert.match(run('how soon will my parcel get here', []), /^FAIL .*did not find shop\/a\.md.*word stem/);
});
