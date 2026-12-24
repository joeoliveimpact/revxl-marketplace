// 0.2.5 review of 12.24.26, group B: lessons the harvest lost, repeated or made up. No real engine and no real model.
// Every lesson below is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cliWs } from './helpers.mjs';
import { workDir } from '../../core/engine.mjs';
import { ownerItems } from '../../core/approvals.mjs';
import { writeDraft, draftFromMaterials } from '../../core/draft.mjs';
import { engineScorer, harvestLocal, itemsOf, readLedger } from '../../core/harvest.mjs';
import { parseNote } from '../../core/notes.mjs';

const TODAY = '2026-12-22';
const ME = { channel: 'chat', id: os.userInfo().username, name: 'Owner' };
function shop(harvest = {}, tips = {}, extra = {}) {
  const w = cliWs({ approvers: [ME] }, { spokes: { tips: { folders: ['70-Tips'], policy: 'curated', ...tips } }, harvest: { spoke: 'tips', ...harvest }, ...extra });
  w.put('.claude/workspace.yml', 'layout: 2\n');
  let n = 0;
  w.session = (date, sections, { status = 'closed', id = `s${String(++n).padStart(7, '0')}`, top = `${id}-top` } = {}) => {
    w.put(`sessions/${date}-${id}.md`, ['---', 'format: 1', `session_id: ${id}-x`, `top_session_id: ${top}`, `status: ${status}`, '---', ...Object.entries(sections).flatMap(([s, xs]) => [`## ${s}`, ...xs.map((x) => `- ${x}`)]), ''].join('\n'));
    return id;
  };
  w.set = (fn) => { const raw = w.raw(); fn(raw); fs.writeFileSync(w.file, JSON.stringify(raw)); };
  w.run = (scorer, claude, o = {}) => harvestLocal(w.cfg(), { today: TODAY, env: w.env, scorer, claude, ...o });
  w.notes = () => { try { return fs.readdirSync(path.join(w.ws, '70-Tips')).sort().map((f) => parseNote(fs.readFileSync(path.join(w.ws, '70-Tips', f), 'utf8'))); } catch { return []; } };
  w.ledger = () => readLedger(w.cfg(), { env: w.env });
  w.ledgerFile = () => path.join(workDir(w.cfg(), { env: w.env }), 'harvest', 'ledger.json');
  return w;
}
// The gate's scorer. keep: what an earlier run indexed (0.2.4 indexed no hand-marked line).
const scorerOf = (score) => { const t = new Map(); return { add: (k, x) => t.set(k, x), reindex: () => {}, text: (k) => t.get(k), t,
  search: (x) => [...t].map(([key, y]) => ({ key, semantic: score(x, y) })).sort((a, b) => b.semantic - a.semantic).slice(0, 50) }; };
const both = (rx, a, b) => rx.some((r) => r.test(a) && r.test(b));
const near = (...rx) => scorerOf((a, b) => (both(rx, a, b) ? 0.93 : 0.4));
const none = () => scorerOf(() => 0.2);
const model = (same) => { const f = async (p) => { const [, a, b] = /=== A ===\n([\s\S]*)\n\n=== B ===\n([\s\S]*)\n$/.exec(p); f.asked.push([a, b]); return { text: JSON.stringify({ same: same(a, b) }) }; }; f.asked = []; return f; };
const says = (...rx) => model((a, b) => both(rx, a, b));
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
// 0.2.4's key for a line: only a to z and 0 to 9 counted.
const oldKey = (id, date, text) => `${id.slice(0, 8)}-${date}-${sha(text.toLowerCase().replace(/^(decision|finding|fix)\s*:\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim()).slice(0, 12)}`;

// ---------- B1 ----------
test('B1: a spoke or a types list that can hold no lesson stops the harvest with a reason, and correcting it brings every lesson in', async () => {
  for (const [what, tips, extra, fix] of [
    ['a content spoke', { profile: 'content' }, {}, (r) => { delete r.spokes.tips.profile; }],
    ['types without lesson and decision', {}, { types: ['tip', 'fact'] }, (r) => { delete r.types; }],
  ]) {
    const w = shop({}, tips, extra);
    try {
      w.session('2026-03-01', { Decisions: ['Invoices go out on Fridays. [lasting]'], Findings: ['The van needs oil in spring. [lasting]'] });
      const r = await w.run(none(), says());
      assert.deepEqual([r.ok, r.created, r.blocked], [false, 0, 0], `${what}: ${JSON.stringify(r)}`);
      assert.match(r.reason, /harvest/);
      w.set(fix);
      assert.equal((await w.run(none(), says())).created, 2, what);
    } finally { w.done(); }
  }
});
test('B1: a line blocked for its phone number comes in once the owner says the spoke is for internal use', async () => {
  const w = shop();
  try {
    w.session('2026-03-01', { Findings: ['The plumber is on 914-555-0142. [lasting]', 'The van needs oil in spring. [lasting]'] });
    assert.deepEqual([(await w.run(none(), says())).blocked, w.notes().length], [1, 1]);
    assert.equal((await w.run(none(), says())).created, 0);
    w.set((r) => { r.spokes.tips.use = 'internal'; });
    assert.equal((await w.run(none(), says())).created, 1);
    assert.equal((await w.run(none(), says())).created, 0);
  } finally { w.done(); }
});

// ---------- B2 ----------
// What a 0.2.4 run left: a ledger without the version, notes with 0.2.4's keys, and a look back already done.
function from024(w, items, { scan = true } = {}) {
  fs.mkdirSync(path.dirname(w.ledgerFile()), { recursive: true });
  const lessons = {}; for (const [k, it] of Object.entries(items)) lessons[it.lesson || `lesson-${k}`] = { tops: [it.top], state: it.id ? 'proposed' : 'waiting' };
  fs.writeFileSync(w.ledgerFile(), JSON.stringify({ v: 1, items, lessons, ...(scan ? { scan: { at: 'x', day: '2026-12-20' } } : {}) }));
}
const note024 = (w, id, key, body, type = 'lesson') => w.put(`70-Tips/${id}.md`, `---\ntitle: ${body.slice(0, 60)}\nid: ${id}\naliases: []\ntype: ${type}\nstatus: draft\nsot_policy: blended\napplies_to: all-agents\nsources: [wsse:${key.slice(0, 8)}@${key.slice(9, 19)}]\nsource_date: ${key.slice(9, 19)}\nlast_verified: 2026-12-20\nconfidence: medium\ntags: []\nharvest_key: ${key}\n---\n${body}\n`);
test('B2: after 0.2.4 a line with an accent keeps its note, by the ledger or by the note alone; it is not drafted again', async () => {
  for (const withLedger of [true, false]) {
    const w = shop();
    try {
      const line = 'The café opens at nine.'; const id = w.session('2026-12-10', { Findings: [`${line} [lasting]`] });
      const k = oldKey(id, '2026-12-10', line);
      note024(w, 'the-cafe-opens-at-nine', k, line);
      if (withLedger) from024(w, { [k]: { state: 'drafted', id: 'the-cafe-opens-at-nine', at: 'x' } });
      const r = await w.run(none(), says());
      assert.deepEqual([r.ok, r.created, w.notes().length], [true, 0, 1], `${withLedger}: ${JSON.stringify(r)}`);
      assert.equal((await w.run(none(), says())).created, 0);
    } finally { w.done(); }
  }
});
test('B2: a lesson 0.2.4 drafted from a hand-marked line is compared with a new one that says it in other words', async () => {
  const w = shop();
  try {
    const line = 'Deposits are never refunded.'; const id = w.session('2026-12-10', { Findings: [`${line} [lasting]`] });
    const k = oldKey(id, '2026-12-10', line);
    note024(w, 'deposits', k, line); from024(w, { [k]: { state: 'drafted', id: 'deposits', at: 'x' } });
    w.session('2026-12-21', { Findings: ['A deposit is not paid back. [lasting]'] });
    const claude = says(/deposit/i);
    const r = await w.run(near(/deposit/i), claude);
    assert.deepEqual([r.created, claude.asked.length, r.joined], [0, 1, { deposits: 1 }], JSON.stringify(r));
  } finally { w.done(); }
});
test('B2: what 0.2.4 left over the cap is remembered, and lessons it joined by score alone are looked at again', async () => {
  const w = shop();
  try {
    // Over the cap: 0.2.4 wrote nothing about it. A new session says it once.
    w.session('2026-02-01', { Findings: ['The till needs a paper roll on Mondays.'] });
    // Joined by score alone to the gate note: two different gate lessons, each in two sessions.
    const a = w.session('2026-02-02', { Findings: ['The gate code changes in May.'] }); const b = w.session('2026-02-03', { Findings: ['The gate hinge needs grease.'] }); const c = w.session('2026-02-04', { Findings: ['The gate hinge needs grease.'] });
    const keys = [oldKey(a, '2026-02-02', 'The gate code changes in May.'), oldKey(b, '2026-02-03', 'The gate hinge needs grease.'), oldKey(c, '2026-02-04', 'The gate hinge needs grease.')];
    note024(w, 'gate-code', keys[0], 'The gate code changes in May.');
    from024(w, Object.fromEntries(keys.map((k, i) => [k, { state: i ? 'seen' : 'drafted', ...(i ? {} : { id: 'gate-code' }), lesson: 'lesson-gate', top: `t${i}`, at: 'x' }])));
    w.session('2026-12-21', { Findings: ['The till needs a paper roll on Mondays.'] });
    const r = await w.run(near(/gate/i), model((x, y) => x === y));
    assert.deepEqual(r.drafts.map((d) => d.replace(/-(on|every).*/, '')).sort(), ['the-gate-hinge-needs-grease', 'the-till-needs-a-paper-roll'], JSON.stringify(r));
    assert.equal((await w.run(near(/gate/i), model((x, y) => x === y))).created, 0, 'the second look back is once too');
  } finally { w.done(); }
});

// ---------- B3 ----------
test('B3: a line that gets (unconfirmed) after a harvest read it is not one of the two sessions, and counts again once it is confirmed', async () => {
  const w = shop();
  try {
    const id = w.session('2026-12-01', { Findings: ['Stock boxed filters.'] });
    const sc = near(/boxed filters/i); // one index for every run, as an install has
    const go = () => w.run(sc, says(/boxed filters/i));
    assert.equal((await go()).held, 1);
    w.session('2026-12-01', { Findings: ['Stock boxed filters. (unconfirmed)'] }, { id });
    w.session('2026-12-02', { Findings: ['Keep boxed filters in stock.'] });
    const r = await go();
    assert.deepEqual([r.created, r.unconfirmed, r.held], [0, 1, 1], JSON.stringify(r));
    w.session('2026-12-01', { Findings: ['Stock boxed filters.'] }, { id });
    assert.equal((await go()).created, 1);
  } finally { w.done(); }
});
test('B3: a late (suggested) mark before a tag still takes the line out of the count', async () => {
  const w = shop();
  try {
    const id = w.session('2026-12-01', { Fixes: ['Reboot the till. [lasting]'] });
    const sc = near(/till/i);
    await w.run(sc, says(/till/i));
    w.session('2026-12-01', { Fixes: ['Reboot the till. (suggested) [lasting]'] }, { id });
    w.session('2026-12-02', { Fixes: ['The till wants a reboot.'] });
    assert.equal((await w.run(sc, says(/till/i))).created, 0);
  } finally { w.done(); }
});

// ---------- B4 ----------
test('B4: two lines that differ only in a sign are two lessons', async () => {
  for (const [a, b] of [['Priority applies at balance < 40.', 'Priority applies at balance > 40.'], ['Set the offset to -5.', 'Set the offset to 5.'], ['Ship when stock = 0.', 'Ship when stock != 0.'], ['Tax is 5% here.', 'Tax is $5 here.']]) {
    const w = shop();
    try {
      w.session('2026-12-01', { Findings: [`${a} [lasting]`, `${b} [lasting]`] });
      const r = await w.run(none(), says());
      assert.deepEqual([r.lines.read, r.created], [2, 2], `${a} | ${b}: ${JSON.stringify(r)}`);
      assert.equal((await w.run(none(), says())).created, 0);
    } finally { w.done(); }
  }
});

// ---------- B5 ----------
test('B5: a lesson that starts with a note\'s title but says something else is checked and drafted; one that says the same is joined; with no answer it waits', async () => {
  const title = 'The booking desk releases reserved inventory';
  for (const [claude, want] of [[model(() => false), [1, 0, 0]], [model(() => true), [0, 1, 0]], [async () => { throw new Error('off'); }, [0, 0, 1]]]) {
    const w = shop();
    try {
      const id = w.session('2026-12-10', { Findings: [`${title} after a refund. [lasting]`] });
      await writeDraft(w.cfg(), { title, body: `${title} after two days.`, type: 'lesson', spoke: 'tips', source: `wsse:${id}@2026-12-10` }, { env: w.env });
      const r = await w.run(none(), claude);
      assert.deepEqual([r.created, r.lines.joined, r.left], want, JSON.stringify(r));
      if (want[2]) assert.equal((await w.run(none(), model(() => false))).created, 1);
    } finally { w.done(); }
  }
});

// ---------- B6, B15 ----------
test('B6: past the checks of one run no lesson is drafted while a check about it is still to be made, however strong it is', async () => {
  const w = shop();
  try {
    // 305 pairs of plain lines that are near and never the same use up the run's checks; five hand-marked lessons in two
    // wordings each are a little less near, so their checks come last.
    for (const k of [0, 1]) for (let i = 0; i < 305; i += 61) w.session(`2026-10-${10 + k * 5 + i / 61}`, { Findings: Array.from({ length: 61 }, (_, j) => `Odd job ${i + j} is ${k ? 'unlike' : 'not like'} the others.`) });
    for (const k of [0, 1]) w.session(`2026-11-1${k}`, { Findings: Array.from({ length: 5 }, (_, i) => `${k ? 'So goes' : 'This is'} lesson number ${i}. [lasting]`) });
    const no = (x) => /number (\d+)/.exec(x)?.[1]; const job = (x) => /job (\d+)/.exec(x)[1];
    const sc = scorerOf((a, b) => (!no(a) && !no(b) ? (job(a) === job(b) ? 0.95 : 0.3) : no(a) === no(b) ? 0.9 : 0.3)); const claude = model((a, b) => !!no(a) && no(a) === no(b));
    const r = await w.run(sc, claude);
    assert.deepEqual([r.checks, r.created], [300, 0], JSON.stringify({ ...r, joined: 0 }));
    assert.ok(r.left >= 10);
    let made = 0; let left = r.left;
    for (let i = 0; left && i < 6; i++) { const b = await w.run(sc, claude); made += b.created; left = b.left; }
    assert.deepEqual([made, left, w.notes().length], [5, 0, 5], 'each once');
  } finally { w.done(); }
});
test('B15: a real twin is still found after three nearer lines were each told "not the same"', async () => {
  const w = shop();
  try {
    w.session('2026-12-01', { Findings: ['Twin one says grease the hinge.'] }); w.session('2026-12-02', { Findings: ['Twin two says grease the hinge.'] });
    for (let i = 0; i < 6; i++) w.session(`2026-12-1${i}`, { Findings: [`Decoy ${i < 3 ? 'one' : 'two'} ${i} is close.`] });
    const who = (x) => /(one|two)/.exec(x)[1];
    const sc = scorerOf((a, b) => (/Twin/.test(a) && /Twin/.test(b) ? 0.9 : /Twin/.test(a) !== /Twin/.test(b) && who(a) === who(b) ? 0.95 : 0.3));
    const claude = model((a, b) => /Twin/.test(a) && /Twin/.test(b));
    const r = await w.run(sc, claude);
    assert.deepEqual([r.created, r.checks], [1, 7], JSON.stringify(r));
  } finally { w.done(); }
});

// ---------- B7 ----------
test('B7: a marked lesson reworded in a reopened session joins its note; a rule whose first session is open again takes its copy in', async () => {
  const w = shop();
  try {
    const id = w.session('2026-12-10', { Findings: ['Gift boxes cost 2.35 each. [lasting]', '[rule] Never ship on a Sunday.'] });
    const sc = near(/gift box/i, /sunday/i);
    const go = () => w.run(sc, says(/gift box/i, /sunday/i));
    assert.equal((await go()).created, 2);
    w.session('2026-12-10', { Findings: ['Each gift box costs 2.35. [lasting]', '[rule] Never ship on a Sunday.'] }, { id });
    assert.equal((await go()).created, 0, 'reworded');
    w.session('2026-12-10', { Findings: ['[rule] Never ship on a Sunday.'] }, { id, status: 'in-progress' });
    w.session('2026-12-11', { Findings: ['[rule] Never ship on a Sunday.'] });
    assert.equal((await go()).created, 0, 'the first session is open again');
    assert.equal(w.notes().length, 2);
  } finally { w.done(); }
});

// ---------- B8, B12, B11, B14 ----------
test('B8: a line that starts with more than one dash does not stop the harvest', async () => {
  const w = shop();
  try {
    const seen = []; const eng = engineScorer(w.cfg(), { env: w.env, session: { search: async (q) => { if (q.startsWith('-')) throw new Error('a query may not start with "-"'); seen.push(q); return []; }, close() {} } });
    assert.deepEqual(await eng.search('- - --json is needed here'), []);
    assert.deepEqual(await eng.search('- - '), []);
    assert.deepEqual(seen, ['json is needed here']);
  } finally { w.done(); }
});
test('B14: <private> text goes into neither the local search folder, the question to Claude nor a title', async () => {
  const w = shop();
  try {
    const q = []; const eng = engineScorer(w.cfg(), { env: w.env, session: { search: async (x) => { q.push(x); return []; }, close() {} } });
    eng.add('k1', 'The gate opens <private>with 4471</private> at nine.');
    await eng.search('The gate opens <private>with 4471</private> at nine.');
    assert.doesNotMatch(eng.text('k1') + q.join(), /4471/);
    w.session('2026-12-01', { Findings: ['<private>Dana 4471</private> The gate opens at nine.', '<private>all of it</private>'] });
    w.session('2026-12-02', { Findings: ['At nine <private>Dana 4471</private> the gate opens.'] });
    const claude = says(/gate/i);
    const r = await w.run(near(/gate/i), claude);
    assert.deepEqual([r.ok, r.created], [true, 1], JSON.stringify(r));
    assert.doesNotMatch(JSON.stringify(claude.asked) + w.notes()[0].fm.title + r.drafts, /4471|private/);
    assert.equal(r.lines.read, 2, 'a line that is all private is no lesson');
  } finally { w.done(); }
});
test('B12: Fewzhun\'s own approval questions, "None." and an empty label are no lessons', () => {
  const body = '## Decisions\n- Asked: Approve these 12 note(s) in spoke tips? [fz:abcdefgh1234] Answer: Approve\n- None.\n- Decision:\n- Real one.\n';
  assert.deepEqual(itemsOf(body).map((x) => x.text), ['Real one.']);
});
test('B11: a fact the person retracted is not drafted; the retraction reaches other sessions up to its own day, and a later session can say it again', async () => {
  const w = shop();
  try {
    w.session('2026-11-01', { Decisions: ['Use port 8080 for the till. [lasting]', 'Invoices go out on Fridays. [lasting]'] });
    w.session('2026-11-05', { Decisions: ['retracts: Decision: use port 8080  for the till ([[2026-11-01-s0000001]])'] });
    const r = await w.run(none(), says());
    assert.deepEqual([r.created, r.retracted], [1, 1], JSON.stringify(r));
    assert.match(r.drafts[0], /invoices/);
    w.session('2026-12-20', { Decisions: ['Use port 8080 for the till. [lasting]'] });
    assert.equal((await w.run(none(), says())).created, 1);
  } finally { w.done(); }
});

// ---------- B9 ----------
test('B9: a file that already has a new note\'s name does not stop a draft, the harvest or a paid build; the note gets another id', async () => {
  const w = shop();
  try {
    w.put('70-Tips/the-van-needs-oil-in-spring.md', 'the owner\'s own file\n'); w.put('70-Tips/late-fee.md', '');
    w.session('2026-12-01', { Findings: ['The van needs oil in spring. [lasting]'] });
    const r = await w.run(none(), says());
    assert.deepEqual([r.ok, r.drafts], [true, ['the-van-needs-oil-in-spring-2']], JSON.stringify(r));
    assert.equal(fs.readFileSync(path.join(w.ws, '70-Tips/the-van-needs-oil-in-spring.md'), 'utf8'), 'the owner\'s own file\n');
    const m = await draftFromMaterials(w.cfg(), [{ name: 'a', text: 'x' }], { spoke: 'tips', yes: true, env: w.env, claude: async () => ({ text: JSON.stringify({ notes: [{ title: 'Late fee', type: 'fact', body: 'Five percent.' }, { title: 'Hours', type: 'fact', body: 'Nine to five.' }] }) }) });
    assert.deepEqual(m.results.map((x) => [x.id, x.written]), [['late-fee-2', true], ['hours', true]]);
    const own = await writeDraft(w.cfg(), { id: 'late-fee', title: 'Late fee', body: 'x y', type: 'fact', spoke: 'tips' }, { env: w.env });
    assert.match(own.refused, /late-fee\.md is already there/);
  } finally { w.done(); }
});
test('B9: online-only notes: their file names count as used, and the first look back waits instead of drafting every lesson again', async () => {
  const w = shop();
  try {
    w.put('70-Tips/the-van-needs-oil-in-spring.md', 'x');
    const cloudOnly = (_v, rels) => rels.filter((r) => /the-van/.test(r));
    w.session('2026-12-01', { Findings: ['The van needs oil in spring. [lasting]'] });
    const r = await w.run(none(), says(), { cloudOnly });
    assert.deepEqual([r.ok, r.created], [false, 0]);
    assert.match(r.reason, /1 note\(s\) are online-only.*the-van-needs-oil-in-spring\.md/);
    assert.equal(w.ledger().scan, undefined);
    assert.equal((await writeDraft(w.cfg(), { title: 'The van needs oil in spring', body: 'x y', type: 'fact', spoke: 'tips' }, { env: w.env, cloudOnly })).id, 'the-van-needs-oil-in-spring-2');
  } finally { w.done(); }
});

// ---------- B10, B13 ----------
test('B10: a session that could not be opened, or was still open, on the first run is read once it can be, and the run says so', async () => {
  const w = shop();
  try {
    w.session('2026-03-01', { Findings: ['The van needs oil in spring. [lasting]'] });
    const id = w.session('2026-03-02', { Findings: ['Invoices go out on Fridays. [lasting]'] }, { status: 'in-progress' });
    // A folder with a session's name can't be read as a file: what a lock does, on every system.
    fs.mkdirSync(path.join(w.ws, 'sessions/2026-03-03-lockedaa.md'));
    const r = await w.run(none(), says());
    assert.deepEqual([r.created, r.unread], [1, 1], JSON.stringify(r));
    w.session('2026-03-02', { Findings: ['Invoices go out on Fridays. [lasting]'] }, { id });
    fs.rmdirSync(path.join(w.ws, 'sessions/2026-03-03-lockedaa.md'));
    w.session('2026-03-03', { Findings: ['The till freezes in the cold. [lasting]'] }, { id: 'lockedaa' });
    const b = await w.run(none(), says());
    assert.deepEqual([b.created, b.unread], [2, 0], JSON.stringify(b));
    assert.equal((await w.run(none(), says())).created, 0);
  } finally { w.done(); }
});
test('B13: one check that keeps failing does not bring the old history in again and again, and the message does not say Claude was unreachable', async () => {
  const w = shop({ max_items: 5 });
  try {
    for (let i = 0; i < 12; i++) w.session(`2026-02-${10 + i}`, { Findings: [`Standing lesson ${i} about the shop. [lasting]`] });
    w.session('2026-03-01', { Findings: ['The gate hinge needs grease.'] }); w.session('2026-03-02', { Findings: ['Grease the gate hinge.'] });
    const unclear = async () => ({ text: 'I am not sure.' });
    const a = await w.run(near(/hinge/i), unclear);
    assert.deepEqual([a.created, a.left, a.over.old], [5, 2, 7], JSON.stringify(a));
    assert.match(a.reason, /^Claude gave no clear answer to 1 of 1 same-lesson check\(s\), so 2 line\(s\) wait for the next run$/);
    const b = await w.run(near(/hinge/i), unclear);
    assert.deepEqual([b.created, b.scan, b.left], [0, null, 2], JSON.stringify(b));
    assert.equal((await w.run(near(/hinge/i), says(/hinge/i))).created, 1, 'the waiting lesson is still there');
    assert.equal(ownerItems(w.cfg(), { env: w.env }).length, 2);
  } finally { w.done(); }
});
test('B13: a yes or no with a sentence around it is read; two different answers in one reply are not', async () => {
  for (const [text, created] of [['Here you go: {"same": true} as they match.', 1], ['{"same": true} or maybe {"same": false}', 0]]) {
    const w = shop();
    try {
      w.session('2026-12-01', { Findings: ['The gate hinge needs grease.'] }); w.session('2026-12-02', { Findings: ['Grease the gate hinge.'] });
      assert.equal((await w.run(near(/hinge/i), async () => ({ text }))).created, created, text);
    } finally { w.done(); }
  }
});

// ---------- the independent re-check of 12.24.26 ----------
test('B2 re-check: a hand-marked lesson 0.2.4 drafted is not drafted again in Greek, when its session is gone or open, or once it is confirmed', async () => {
  for (const [what, was, now, then] of [['Greek', 'Το κατάστημα ανοίγει στις εννέα.', 'Το κατάστημα ανοίγει στις εννέα.', 'closed'],
    ['session gone', 'Deposits are never refunded.', 'Deposits are never refunded.', null], ['session open', 'Deposits are never refunded.', 'Deposits are never refunded.', 'in-progress'],
    ['confirmed since', 'Deposits are never refunded. (unconfirmed)', 'Deposits are never refunded.', null]]) {
    const w = shop();
    try {
      const id = 'oldsess1'; const k = oldKey(id, '2026-12-10', was);
      if (then) w.session('2026-12-10', { Findings: [`${was} [lasting]`] }, { id, status: then });
      note024(w, 'old-note', k, was); from024(w, { [k]: { state: 'drafted', id: 'old-note', at: 'x' } });
      w.session('2026-12-21', { Findings: [`${now} [lasting]`] });
      const r = await w.run(none(), async () => { throw new Error('off'); });
      assert.deepEqual([r.ok, r.created, w.notes().length], [true, 0, 1], `${what}: ${JSON.stringify(r)}`);
    } finally { w.done(); }
  }
});
test('B2 re-check: a reworded copy is compared with the note of a session that is gone', async () => {
  const w = shop();
  try {
    const was = 'Deposits are never refunded.'; const k = oldKey('oldsess1', '2026-12-10', was);
    note024(w, 'deposits', k, was); from024(w, { [k]: { state: 'drafted', id: 'deposits', at: 'x' } });
    w.session('2026-12-21', { Findings: ['A deposit is not paid back. [lasting]'] });
    const claude = says(/deposit/i); const r = await w.run(near(/deposit/i), claude);
    assert.deepEqual([r.created, claude.asked.length, r.joined], [0, 1, { deposits: 1 }], JSON.stringify(r));
  } finally { w.done(); }
});
test('B14 re-check: lines inside a <private> block that spans lines are no lessons; the lines around it still are', () => {
  const of = (b) => itemsOf(`## Findings\n${b}\n`).map((x) => x.text);
  assert.deepEqual(of('- Before.\n<private>\n- Dana owes four hundred.\n</private>\n- After.'), ['Before.', 'After.']);
  assert.deepEqual(of('- Partly <private>hidden\n- hidden too</private> tail\n- After.'), ['After.']);
  assert.deepEqual(of('- Before.\n<private>\n- Never closed.'), ['Before.']);
  assert.deepEqual(of('- The <private> tag hides text.\n- After.').at(-1), 'After.', 'a line that only names the tag does not swallow the rest');
});
test('B14 re-check: the index files an older version left, <private> text included, are cleared once', async () => {
  const w = shop();
  try {
    const dir = path.join(workDir(w.cfg(), { env: w.env }), 'mirror', '.lessons'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'old.md'), 'The gate <private>with 4471</private>\n');
    from024(w, {}); w.session('2026-12-21', { Findings: ['The van needs oil.'] });
    await w.run(none(), says());
    assert.deepEqual(fs.readdirSync(dir), []);
    fs.writeFileSync(path.join(dir, 'new.md'), 'x\n');
    w.session('2026-12-21', { Findings: ['The till freezes.'] });
    await w.run(none(), says());
    assert.deepEqual(fs.readdirSync(dir), ['new.md'], 'only at the upgrade');
  } finally { w.done(); }
});
test('B1 re-check: a line that stays blocked in an internal spoke is tried there once, not in every run', async () => {
  const w = shop({}, { use: 'internal' });
  try {
    w.session('2026-12-01', { Findings: ['Supplier account 12345678 is closed. [lasting]'] });
    assert.equal((await w.run(none(), says())).blocked, 1);
    assert.deepEqual([(await w.run(none(), says())).blocked, (await w.run(none(), says())).lines.read], [0, 0]);
  } finally { w.done(); }
});
test('B6 re-check: a pair whose check failed waits also when both its lines were told "no" ten times by others', async () => {
  const w = shop({ max_items: 100 });
  try {
    w.session('2026-12-01', { Findings: ['Twin one says grease the hinge. [lasting]'] }); w.session('2026-12-02', { Findings: ['Twin two says grease the hinge. [lasting]'] });
    for (let i = 0; i < 24; i += 4) w.session(`2026-11-${10 + i / 4}`, { Findings: Array.from({ length: 4 }, (_, j) => `Decoy ${i + j < 12 ? 'one' : 'two'} ${i + j} is close.`) });
    const who = (x) => /(one|two)/.exec(x)[1]; const twin = (x) => /Twin/.test(x);
    const sc = scorerOf((a, b) => (twin(a) && twin(b) ? 0.99 : twin(a) !== twin(b) && who(a) === who(b) ? 0.95 : 0.3));
    let off = true; const claude = async (p) => { const both2 = (p.match(/Twin/g) || []).length === 2; if (both2 && off) throw new Error('timed out'); return { text: JSON.stringify({ same: both2 }) }; };
    const a = await w.run(sc, claude);
    assert.deepEqual([a.created, a.left], [0, 2], JSON.stringify(a));
    off = false;
    assert.equal((await w.run(sc, claude)).created, 1);
    assert.equal(w.notes().length, 1);
  } finally { w.done(); }
});
test('B7 re-check: a rule note is a rule also after its line lost the [rule] tag: the next [rule] line that says it joins', async () => {
  const w = shop();
  try {
    const id = w.session('2026-12-10', { Findings: ['[rule] Never ship on a Sunday.'] });
    const sc = near(/sunday/i);
    assert.equal((await w.run(sc, says(/sunday/i))).created, 1);
    w.session('2026-12-10', { Findings: ['Never ship on a Sunday.'] }, { id });
    w.session('2026-12-11', { Findings: ['[rule] Never ship on a Sunday.'] });
    assert.equal((await w.run(sc, says(/sunday/i))).created, 0);
  } finally { w.done(); }
});
test('B10 re-check: the owner\'s cutoff also holds for sessions that were open at the first run', async () => {
  const w = shop({ cutoff: '2026-11-01' });
  try {
    w.session('2026-11-05', { Findings: ['The van needs oil in spring. [lasting]'] });
    const id = w.session('2026-03-02', { Findings: ['Invoices go out on Fridays. [lasting]'] }, { status: 'in-progress' });
    await w.run(none(), says());
    w.session('2026-03-02', { Findings: ['Invoices go out on Fridays. [lasting]'] }, { id });
    assert.equal((await w.run(none(), says())).created, 0);
  } finally { w.done(); }
});
test('B3 re-check: an old line marked (unconfirmed) after a harvest is counted, and comes back once it is confirmed', async () => {
  const w = shop();
  try {
    const sc = near(/boxed filters/i); const go = () => w.run(sc, says(/boxed filters/i));
    const id = w.session('2026-03-01', { Findings: ['Stock boxed filters.'] });
    await go();
    w.session('2026-03-01', { Findings: ['Stock boxed filters. (unconfirmed)'] }, { id });
    assert.equal((await go()).unconfirmed, 1);
    w.session('2026-03-01', { Findings: ['Stock boxed filters.'] }, { id });
    w.session('2026-12-21', { Findings: ['Keep boxed filters in stock.'] });
    assert.equal((await go()).created, 1);
  } finally { w.done(); }
});
test('B4, B11 re-check: more signs that change a value; a retraction with a tag or in bold; a damaged ledger is started again', async () => {
  for (const [a, b] of [['Wait 3-5 days.', 'Wait 3.5 days.'], ['Write it in C#.', 'Write it in C.'], ['Set x=-5 here.', 'Set x=5 here.'], ['Use x / 2 here.', 'Use x * 2 here.']]) {
    const w = shop();
    try { w.session('2026-12-01', { Findings: [`${a} [lasting]`, `${b} [lasting]`] }); assert.equal((await w.run(none(), says())).created, 2, a); } finally { w.done(); }
  }
  const x = itemsOf('## Decisions\n- [lasting] retracts: Use port 8080\n- **retracts:** Use port 9090\n');
  assert.deepEqual([x.length, x.retracts], [0, ['Use port 8080', 'Use port 9090']]);
  const w = shop();
  try {
    fs.mkdirSync(path.dirname(w.ledgerFile()), { recursive: true }); fs.writeFileSync(w.ledgerFile(), 'null');
    w.session('2026-12-01', { Findings: ['The van needs oil. [lasting]'] });
    assert.equal((await w.run(none(), says())).created, 1);
  } finally { w.done(); }
});
// Made-up histories over several runs: sessions open, close, get reworded, marked or deleted, and Claude fails now and then.
test('re-check: over many made-up histories no lesson is drafted twice, every line is counted, and an idle run does nothing', async () => {
  let seed = 1; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const SAY = [(k) => `Lesson ${k} goes like this.`, (k) => `This is how lesson ${k} goes.`, (k) => `So goes lesson ${k}, as ever.`]; const no = (x) => /lesson (\d+)/i.exec(x)[1];
  for (let h = 0; h < 14; h++) {
    const w = shop({ max_items: 2 + rnd(6) });
    try {
      const sc = scorerOf((a, b) => (no(a) === no(b) ? 0.95 : rnd(5) === 0 ? 0.89 : 0.4)); const recs = [];
      let flaky = true; const claude = async (p) => { if (flaky && rnd(5) === 0) throw new Error('off'); const [, a, b] = /=== A ===\n([\s\S]*)\n\n=== B ===\n([\s\S]*)\n$/.exec(p); return { text: JSON.stringify({ same: no(a) === no(b) }) }; };
      const line = () => { const k = rnd(9); const m = k % 3 === 0 ? (rnd(2) ? ' [lasting]' : ' [rule]') : ''; return `${SAY[rnd(3)](k)}${rnd(9) === 0 ? ' (unconfirmed)' : ''}${m}`; };
      const save = (r) => w.session(r.date, { Findings: [...new Set(r.lines)] }, { id: r.id, status: r.open ? 'in-progress' : 'closed' });
      for (let run = 0; run < 7; run++) {
        for (let i = 0; i < 3; i++) { const r = { id: `h${String(recs.length).padStart(7, '0')}`, date: `2026-${rnd(2) ? '12' : '04'}-${10 + rnd(12)}`, open: rnd(6) === 0, lines: [line(), line()] }; recs.push(r); save(r); }
        const r = recs[rnd(recs.length)]; if (rnd(2)) { r.lines[rnd(2)] = line(); r.open = false; } else r.open = !r.open; save(r);
        if (run > 4) flaky = false;
        const out = await w.run(sc, claude); const { read, ...ways } = out.lines;
        assert.equal(out.ok, true, out.reason); assert.equal(Object.values(ways).reduce((a, b) => a + b, 0), read);
      }
      for (let i = 0; i < 12; i++) { const out = await w.run(sc, claude); if (!out.created && !out.left) break; }
      const idle = await w.run(sc, claude); assert.deepEqual([idle.created, idle.lines.read], [0, 0], `history ${h}`);
      const by = {}; for (const n of w.notes()) { const k = `${no(n.body)} ${n.fm.type === 'rule' ? 'rule' : 'note'}`; by[k] = (by[k] || 0) + 1; }
      assert.deepEqual(Object.entries(by).filter(([, n]) => n > 1), [], `history ${h}`);
    } finally { w.done(); }
  }
});

// ---------- the second re-check of 12.24.26 ----------
test('B14 second re-check: a line that only names <private> does not swallow the lines, or the heading, before the next private block', () => {
  const got = itemsOf('## Decisions\n- Wrap names in <private> tags.\n- Second.\n## Findings\n- Third.\n- The gate <private>4471</private> is new.\n- Fifth.\n');
  assert.deepEqual(got.map((x) => `${x.section}: ${x.text}`).filter((x) => !/<private>/.test(x)), ['Decisions: Second.', 'Findings: Third.', 'Findings: Fifth.']);
  assert.equal(got.length, 5);
  for (const named of ['Put names in a `<private>` block.', '<private> tags hide text.', 'Use "<private>" for names.', 'One <private> tag is enough.'])
    assert.ok(itemsOf(`## Findings\n- ${named}\n- After.\n`).some((x) => x.text === 'After.'), named);
});
test('B14 second re-check: a <private> that opens anywhere in a line and is not closed there hides the lines after it, up to its end tag or to the end', () => {
  const of = (b) => itemsOf(`## Findings\n- Before.\n${b}\n`).map((x) => x.text).join(' | ');
  for (const open of ['- About Dana <private>owes money', '1. <private> Dana', '> <private>Dana', '- [rule] <private> Dana', '- [ ] <private>Dana', '- Finding: <private> Dana', '- `<private>Dana', '- *<private>* Dana']) {
    assert.doesNotMatch(of(`${open}\n- She pays before her surgery.`), /surgery/, open);
    assert.doesNotMatch(of(`${open}\n- She pays before her surgery.\n- The gate <private>4471</private> is new.`), /surgery/, `${open}, with a closed block later`);
  }
  assert.match(of('- <private>a</private> stays, <private>b</private> too.\n- After.'), /After\./);
  assert.match(of('- <private>a</private> stays.\n- Middle.\n- Close it with `</private>`.\n- A stray </private> too.\n- After.'), /Middle\..*After\./);
});
test('B14 second re-check: every line between an outer <private> and its own end tag is hidden, however many blocks are inside or whatever word follows it', () => {
  assert.deepEqual(itemsOf('## Findings\n- <private> tags: Dana, debt\n- secret\n</private>\n- After.\n').map((x) => x.text), ['After.']);
  assert.deepEqual(itemsOf('## Findings\n- One <private>a <private>b</private> secret</private> line.\n- After.\n').map((x) => x.text), ['After.']);
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  for (let run = 0; run < 3000; run++) {
    let depth = 0; const lines = [];
    for (let i = 0; i < 9; i++) { const x = rnd(4); if (x === 0) { depth++; lines.push('<private>'); } else if (x === 1 && depth) { depth--; lines.push('</private>'); } else lines.push(`- ${depth ? 'secret' : 'open'} ${i}`); }
    const got = itemsOf(`## Findings\n${lines.join('\n')}\n`).map((x) => x.text);
    assert.deepEqual(got, lines.filter((l) => l.startsWith('- open')).map((l) => l.slice(2)), lines.join('\n'));
  }
});
test('B14 second re-check: a line that starts with <private> and never closes hides everything after it, also after an earlier closed block', () => {
  const of = (b) => itemsOf(`## Findings\n${b}\n`).map((x) => x.text);
  for (const open of ['- <private> Dana owes money:', '- **<private>**', '* <private>', '<private> Dana owes money:', '- <private>']) {
    assert.deepEqual(of(`- Before.\n${open}\n- Four hundred, hidden.`), ['Before.'], open);
    assert.deepEqual(of(`- Before.\n- <private>4471</private> is the code.\n- Between.\n${open}\n- Four hundred, hidden.`).filter((x) => !/4471/.test(x)), ['Before.', 'Between.'], `${open}, after a closed one`);
  }
  assert.deepEqual(of('- Before.\n<private>\n- Hidden <private>4471</private> too.\n- And this.\n</private>'), ['Before.'], 'one block inside another');
});
test('B6 second re-check: pairs that never get a clear answer do not keep the others from being checked', async () => {
  const w = shop();
  try {
    for (const d of ['1', '2']) w.session(`2026-12-0${d}`, { Findings: Array.from({ length: 10 }, (_, i) => `${d === '1' ? 'This is' : 'So goes'} ${i < 6 ? 'murky' : 'plain'} lesson number ${i}.`) });
    const no = (x) => /number (\d+)/.exec(x)[1];
    const sc = scorerOf((a, b) => (no(a) !== no(b) ? 0.3 : /murky/.test(a) ? 0.97 : 0.9));
    const claude = async (p) => ({ text: /murky/.test(p) ? 'Hard to say.' : '{"same": true}' });
    const a = await w.run(sc, claude); const b = await w.run(sc, claude);
    assert.equal(a.created + b.created, 4, JSON.stringify([a, b]));
  } finally { w.done(); }
});
