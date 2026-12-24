// core/harvest.mjs, 0.2.5 (FEWZHUN-115): how lessons are joined, chosen, drafted and counted. The shapes WSSE reads
// stay locked in wsse-contract.test.mjs. No real engine and no real model runs here, except in the last tests, which
// are skipped unless FEWZHUN_REAL_ENGINE=1. Every lesson below is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FAKE_ENGINE, PLUGIN, tgRecord } from './helpers.mjs';
import { loadConfig } from '../../core/config.mjs';
import { engineDir, workDir } from '../../core/engine.mjs';
import * as harvest from '../../core/harvest.mjs';
import { ownerItems, pending } from '../../core/approvals.mjs';
import { writeDraft } from '../../core/draft.mjs';
import { parseNote } from '../../core/notes.mjs';

const { CHECKS_AT_ONCE, MAX_CHECKS, SAME_LESSON, harvestLocal, readLedger } = harvest;

const TODAY = '2026-12-22';
// A local install with a curated tips spoke the harvest writes to, on a workspace-superengine layout 2 workspace.
function shop(harvest = {}, extra = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-harvest-'));
  const ws = path.join(tmp, 'ws'); const data = path.join(tmp, 'data'); const home = path.join(tmp, 'home');
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, LOCALAPPDATA: data, XDG_DATA_HOME: data, HOME: home, USERPROFILE: home, TEMP: process.env.TEMP, TMP: process.env.TMP };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  fs.mkdirSync(home, { recursive: true });
  const put = (rel, text) => { const f = path.join(ws, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  put('.claude/workspace.yml', 'layout: 2\n');
  put('.claude/revxl/fewzhun.json', JSON.stringify({ install_id: 'harvest-test-0123', spokes: { tips: { folders: ['70-Tips'], policy: 'curated' } }, harvest: { spoke: 'tips', ...harvest },
    approvals: { approvers: [{ channel: 'chat', id: os.userInfo().username, name: 'Owner' }] }, ...extra }));
  const cfg = () => loadConfig({ dir: ws, env });
  let n = 0;
  // One closed session record; sections = { Findings: ['...'] }. top: the top session it belongs to (its own by default).
  const session = (date, sections, { status = 'closed', format = 1, id = `s${String(++n).padStart(7, '0')}`, top = `${id}-top`, dir = 'sessions' } = {}) => {
    put(`${dir}/${date}-${id}.md`, ['---', ...(format == null ? [] : [`format: ${format}`]), `session_id: ${id}-x`, `top_session_id: ${top}`, 'title: A session', `status: ${status}`, '---',
      ...['Decisions', 'Findings', 'Fixes', 'Troubleshooting', 'Open items'].flatMap((s) => [`## ${s}`, ...(sections[s] || ['none']).map((x) => `- ${x}`)]), ''].join('\n'));
    return id;
  };
  const cli = (args, extraEnv = {}) => {
    const r = spawnSync(process.execPath, [path.join(PLUGIN, 'cli', 'fewzhun.mjs'), ...args], { cwd: ws, env: { ...env, ...extraEnv }, input: '', encoding: 'utf8', timeout: 60000, windowsHide: true });
    let json = null;
    try { json = JSON.parse(r.stdout); } catch { /* text */ }
    return { code: r.status, json, out: r.stdout, err: r.stderr };
  };
  // The fake engine where a local install has the real one. It matches a note that contains the query and takes the
  // meaning score from the text (fake_semantic: 0.95).
  const fakeEngine = () => { const dst = path.join(engineDir(cfg(), { env }), 'node_modules', 'obsidian-hybrid-search'); fs.cpSync(path.dirname(path.dirname(path.dirname(FAKE_ENGINE))), dst, { recursive: true }); };
  return { tmp, ws, env, home, data, put, session, cfg, cli, fakeEngine, work: () => workDir(cfg(), { env }), done: () => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) };
}
const lockOf = (w) => path.join(w.work(), 'harvest', 'ledger.json.lock');
const putLock = (w, text) => { fs.mkdirSync(path.dirname(lockOf(w)), { recursive: true }); fs.writeFileSync(lockOf(w), text); };

// ---------- S16: one engine session, and a lock that knows its process is gone ----------
test('S16: a run starts the engine once for the index and once for all its searches, however many lines it reads', () => {
  const w = shop();
  try {
    w.fakeEngine();
    const log = path.join(w.tmp, 'engine.log');
    for (let i = 0; i < 6; i++) w.session(`2026-11-1${i}`, { Findings: [`Grease the gate hinge ${i} in spring.`, `Label shelf ${i} by room.`] });
    const r = w.cli(['harvest', 'local', '--json'], { FAKE_ENGINE_LOG: log });
    assert.equal(r.json?.ok, true, r.out + r.err);
    assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l).args[0]), ['reindex'], 'no search starts an engine of its own');
    assert.equal(fs.readFileSync(path.join(w.work(), 'starts.log'), 'utf8').trim().split('\n').length, 1, 'one engine session for the 12 searches');
  } finally { w.done(); }
});

test('S16: a lock whose process is gone, or whose process number now belongs to another program, does not block the next run; a live run still does', async () => {
  const w = shop();
  try {
    const go = () => harvestLocal(w.cfg(), { today: TODAY, env: w.env });
    const dead = spawnSync(process.execPath, ['-e', ''], { windowsHide: true }).pid;
    putLock(w, JSON.stringify({ pid: dead, at: Date.now() }));
    assert.equal((await go()).ok, true, 'its process is gone');
    // This test's own process, named by a lock written long before it started: the number was used again.
    putLock(w, JSON.stringify({ pid: process.pid, at: Date.now() - 86400000 }));
    assert.equal((await go()).ok, true, 'another program has that process number now');
    assert.equal(fs.existsSync(lockOf(w)), false, 'the run took its own lock away again');
    putLock(w, JSON.stringify({ pid: process.pid, at: Date.now() }));
    const held = await go();
    assert.equal(held.ok, false);
    assert.match(held.reason, /another harvest is running here/);
    assert.equal(fs.existsSync(lockOf(w)), true, 'a live run keeps its lock');
    // A lock from 0.2.4 names no process: it counts for an hour, as before.
    putLock(w, '');
    assert.equal((await go()).ok, false);
    const old = new Date(Date.now() - 3700000);
    fs.utimesSync(lockOf(w), old, old);
    assert.equal((await go()).ok, true);
  } finally { w.done(); }
});

// ---------- stand-ins ----------
// The gate's scorer: score(a, b) for every two lines, the nearest `limit` returned, as the engine does.
const scorerOf = (score, limit = 50) => { const t = new Map(); return { add: (k, x) => t.set(k, x), reindex: () => {}, text: (k) => t.get(k),
  search: (x) => [...t].map(([key, y]) => ({ key, semantic: score(x, y) })).sort((a, b) => b.semantic - a.semantic).slice(0, limit) }; };
const both = (rx, a, b) => rx.some((r) => r.test(a) && r.test(b));
const near = (rx, hit = 0.9, miss = 0.5) => scorerOf((a, b) => (both(rx, a, b) ? hit : miss));
// Sonnet: yes when same(a, b). .asked = the pairs it was asked, .models, .most = how many ran at once.
function sonnet(same, { ms = 0 } = {}) {
  let now = 0;
  const f = async (prompt, o) => {
    const [, a, b] = /=== A ===\n([\s\S]*)\n\n=== B ===\n([\s\S]*)\n$/.exec(prompt);
    f.asked.push([a, b]); f.prompts.push(prompt); f.models.add(o.model); f.most = Math.max(f.most, ++now);
    await new Promise((ok) => setTimeout(ok, ms));
    now--;
    return { text: JSON.stringify({ same: same(a, b) }) };
  };
  return Object.assign(f, { asked: [], prompts: [], models: new Set(), most: 0 });
}
const says = (...rx) => sonnet((a, b) => both(rx, a, b));
const down = () => { const f = async () => { f.n++; throw new Error('not signed in'); }; f.n = 0; return f; };
const run = (w, scorer, claude, o = {}) => harvestLocal(w.cfg(), { today: TODAY, env: w.env, scorer, claude, ...o });
// The notes on disk: [{ fm, body }], and one build card's note ids in the order they are listed.
const notes = (w) => { try { return fs.readdirSync(path.join(w.ws, '70-Tips')).sort().map((f) => parseNote(fs.readFileSync(path.join(w.ws, '70-Tips', f), 'utf8'))); } catch { return []; } };
const cards = (w) => ownerItems(w.cfg(), { env: w.env }).filter((x) => x.kind === 'build');
const ledger = (w) => readLedger(w.cfg(), { env: w.env });
const ref = (date, id) => `[[${date}-${id}]]`;

// ---------- M2: what "the same lesson" is ----------
test('M2: two lessons are the same only at 0.88 or more AND a yes from Sonnet: no score is a yes on its own, and a lower score is not even asked', async () => {
  assert.equal(SAME_LESSON, 0.88);
  const two = (x, y) => { const w = shop(); w.session('2026-12-01', { Findings: [x] }); w.session('2026-12-02', { Findings: [y] }); return w; };
  for (const [score, same, created, checks] of [[0.99, false, 0, 1], [0.88, true, 1, 1], [0.87, true, 0, 0]]) {
    const w = two('Grease the gate hinge in spring.', 'In spring the gate hinge needs grease.');
    try {
      const claude = sonnet(() => same);
      const r = await run(w, scorerOf(() => score), claude);
      assert.deepEqual([r.ok, r.created, r.held, r.checks, claude.asked.length], [true, created, created ? 0 : 2, checks, checks], `${score} ${same}: ${JSON.stringify(r)}`);
      if (checks) assert.deepEqual([...claude.models], ['sonnet']);
      if (checks) assert.equal(claude.prompts[0].split('\n')[0], 'Two lessons written down after two different work sessions. Are they the same lesson: the same advice, rule or fact, possibly worded differently? Reply with only {"same": true} or {"same": false}.', 'the prompt that was measured');
    } finally { w.done(); }
  }
});

const WORDS = ['gate', 'till', 'oven', 'roof', 'dog', 'paint', 'invoice', 'glove', 'photo', 'crane', 'waiver', 'grinder', 'label', 'frost', 'refund', 'tax', 'caption', 'charger', 'alarm', 'coupon', 'mower', 'filter', 'ladder', 'trailer', 'permit', 'hose', 'magnet', 'pallet', 'receipt', 'shelf'];
const word = (x) => WORDS.find((t) => x.includes(`the ${t} `)) ?? x;
const sayOne = (t) => `Check the ${t} before the job starts.`;
const sayTwo = (t) => `Before a job, look at the ${t} first.`;
test('M2: thirty lessons in two sessions each, every one of them near all the others: thirty drafts, none mixed, checked a few at a time', async () => {
  const w = shop();
  try {
    WORDS.forEach((t, i) => { const d = String(1 + (i % 28)).padStart(2, '0'); w.session(`2026-10-${d}`, { Findings: [sayOne(t)] }); w.session(`2026-11-${d}`, { Findings: [sayTwo(t)] }); });
    const claude = sonnet((a, b) => word(a) === word(b), { ms: 5 });
    const r = await run(w, scorerOf((a, b) => (word(a) === word(b) ? 0.93 : 0.89)), claude);
    assert.deepEqual([r.created, r.held, r.left, r.blocked], [30, 0, 0, 0], JSON.stringify({ ...r, drafts: r.drafts.length }));
    assert.ok(r.checks >= 30 && r.checks === claude.asked.length && r.checks <= MAX_CHECKS, `${r.checks} checks`);
    assert.ok(claude.most > 1 && claude.most <= CHECKS_AT_ONCE, `${claude.most} checks at once`);
    for (const n of notes(w)) assert.equal(n.fm.sources.length, 2, `${n.fm.id} is linked to its own two sessions`);
    assert.equal(new Set(notes(w).map((n) => word(n.body))).size, 30);
  } finally { w.done(); }
});

test('M2: Claude can\'t be reached: nothing is merged, the lessons wait, the asking stops, and the next run still reaches their old sessions', async () => {
  const w = shop();
  try {
    // Old sessions: only the one-time look back reaches them.
    for (let i = 0; i < 8; i++) { w.session(`2026-03-1${i}`, { Findings: [sayOne(WORDS[i])] }); w.session(`2026-04-1${i}`, { Findings: [sayTwo(WORDS[i])] }); }
    w.session('2026-05-01', { Findings: ['Nothing is near this line about parking.'] });
    const sc = scorerOf((a, b) => (word(a) === word(b) ? 0.93 : 0.4));
    const off = down();
    const r = await run(w, sc, off);
    assert.deepEqual([r.ok, r.created, r.held, r.left, r.model_errors], [true, 0, 1, 16, off.n], JSON.stringify(r));
    assert.match(r.reason, /^Claude could not be reached for \d+ of \d+ same-lesson check\(s\), so 16 line\(s\) wait for the next run$/);
    assert.ok(off.n >= 3 && off.n <= 6, `it stopped asking after ${off.n} failures`);
    assert.equal(ledger(w).scan.left, true, 'the look back is made, and the sessions with a waiting line stay on the list to read');
    assert.equal(ledger(w).unconfirmed.length, 16);
    const again = await run(w, sc, sonnet((a, b) => word(a) === word(b)));
    assert.deepEqual([again.created, again.left, again.model_errors], [8, 0, 0], JSON.stringify(again));
    assert.equal(ledger(w).scan.left, undefined);
    assert.equal((await run(w, sc, down())).created, 0, 'and nothing twice');
  } finally { w.done(); }
});

test('M2: one run makes at most 300 checks; the lines it did not get to wait, and the next run pays for no check twice', async () => {
  const w = shop();
  try {
    const all = Array.from({ length: 240 }, (_, i) => `Odd job number ${i} is unlike every other.`);
    for (let i = 0; i < 240; i += 12) w.session(`2026-0${1 + Math.floor(i / 120)}-${10 + (i % 120) / 12}`, { Findings: all.slice(i, i + 12) });
    const sc = scorerOf(() => 0.9, 240);
    const claude = sonnet(() => false);
    const a = await run(w, sc, claude);
    assert.equal(MAX_CHECKS, 300);
    assert.equal(a.checks, 300);
    assert.ok(a.left > 0 && a.held + a.left === 240, JSON.stringify(a));
    let left = a.left;
    for (let i = 0; left && i < 12; i++) { const b = await run(w, sc, claude); assert.ok(b.ok && b.checks > 0 && b.checks <= 300, 'every run gets further'); left = b.left; }
    assert.equal(left, 0);
    assert.ok(claude.asked.length <= 10 * 240, 'at most 10 checks a line (0.2.5 review: at 3, a real twin behind three nearer lines was never found)');
    assert.equal(new Set(claude.asked.map((p) => [...p].sort().join('|'))).size, claude.asked.length, 'no pair is asked twice');
    assert.equal(Object.keys(ledger(w).answers ?? {}).length, 0, 'settled answers are not kept');
  } finally { w.done(); }
});

// ---------- S15, S12: one lesson, one draft ----------
test('S15: one lesson worded 40 ways in 40 sessions is one draft linked to all 40, though a search shows only its 10 nearest', async () => {
  const w = shop();
  try {
    const at = (x) => (Number(/way (\d+)/.exec(x)[1]) * 17) % 40; // near in wording is not near in time
    for (let i = 0; i < 40; i++) w.session(`2026-${i < 20 ? '10' : '11'}-${10 + (i % 20)}`, { Findings: [`Zinc primer goes on the gate before paint, way ${i}.`] });
    const claude = sonnet(() => true);
    const r = await run(w, scorerOf((a, b) => 0.95 - Math.abs(at(a) - at(b)) / 1000, 10), claude);
    assert.deepEqual([r.created, r.held, r.left], [1, 0, 0], JSON.stringify(r));
    assert.equal(notes(w)[0].fm.related.length, 40);
    assert.equal(r.checks, 39, 'one check for each copy that joins, not one for each pair');
  } finally { w.done(); }
});

test('S12: the same [rule] or [lasting] line in ten sessions is one draft and one slot, linked to all ten; reworded ones join like any other lesson', async () => {
  const w = shop({ max_items: 3 });
  try {
    const ids = Array.from({ length: 10 }, (_, i) => w.session(`2026-11-${10 + i}`, { Findings: ['[rule] Never quote a price before the site visit.'] }));
    for (let i = 0; i < 10; i++) w.session(`2026-10-${10 + i}`, { Decisions: [`Quotes are valid for ${i % 2 ? 'thirty' : 'Thirty'} days. [lasting]`] });
    w.session('2026-09-01', { Decisions: ['[lasting] Deposits are never refunded.'] });
    w.session('2026-09-02', { Decisions: ['A deposit is not paid back. [lasting]'] });
    const r = await run(w, near([/deposit/i]), says(/deposit/i));
    assert.deepEqual([r.created, r.checks, r.scan.dropped], [3, 1, 0], `three lessons, three slots: ${JSON.stringify(r)}`);
    const rule = notes(w).filter((n) => n.fm.type === 'rule');
    assert.equal(rule.length, 1);
    assert.deepEqual(rule[0].fm.related, ids.map((id, i) => ref(`2026-11-${10 + i}`, id)));
    assert.equal(notes(w).find((n) => /thirty days/i.test(n.body)).fm.related.length, 10);
    assert.equal(notes(w).find((n) => /deposit/i.test(n.body)).fm.related.length, 2);
  } finally { w.done(); }
});

// ---------- S10, S14: which wording is drafted ----------
test('S10: the newest wording of a lesson is drafted, with its own date', async () => {
  const w = shop();
  try {
    w.session('2026-01-10', { Decisions: ['The deposit for custom orders is 20 percent of the total.'] });
    w.session('2026-03-10', { Decisions: ['The deposit for custom orders is 20 percent of the order total.'] });
    w.session('2026-09-10', { Decisions: ['The deposit for custom orders is now 30 percent of the total.'] });
    const r = await run(w, near([/deposit/i]), says(/deposit/i));
    assert.equal(r.created, 1, JSON.stringify(r));
    const [n] = notes(w);
    assert.match(n.body, /now 30 percent/);
    assert.deepEqual([n.fm.source_date, n.fm.sources.length], ['2026-09-10', 3]);
  } finally { w.done(); }
});

// A line the note check blocks: it holds a shell command.
const CMD = '`sudo rm -rf /srv/cache`';
test('S14: when the newest copy is blocked by the note check, the next one is drafted; with every copy blocked the report says so and nothing counts as taken; a clean copy later is drafted', async () => {
  const w = shop();
  try {
    w.session('2026-01-10', { Fixes: ['Restart the label printer after a paper jam or the queue stays stuck.'] });
    w.session('2026-02-10', { Fixes: [`Restart the label printer after a paper jam (${CMD}) or the queue stays stuck.`] });
    w.session('2026-01-11', { Fixes: [`Clean the oven fan (${CMD}) every month.`] });
    w.session('2026-02-11', { Fixes: [`Every month, clean the oven fan (${CMD}).`] });
    const rx = [/label printer/i, /oven/i]; const sc = near(rx);
    const r = await run(w, sc, says(...rx));
    assert.deepEqual([r.created, r.blocked, r.held, r.left], [1, 2, 0, 0], JSON.stringify(r));
    assert.equal(notes(w)[0].body.trim(), 'Restart the label printer after a paper jam or the queue stays stuck.');
    assert.equal(notes(w)[0].fm.source_date, '2026-01-10', 'the date of the wording that was drafted');
    assert.ok(r.blocked_items.every((b) => b.reason), 'each blocked line has its reason');
    assert.equal((await run(w, sc, says(...rx))).blocked, 0, 'a blocked line is not tried again');
    w.session('2026-12-20', { Fixes: ['Clean the oven fan every month.'] });
    const later = await run(w, sc, says(...rx));
    assert.deepEqual([later.created, later.blocked], [1, 0], JSON.stringify(later));
    assert.equal(notes(w).find((n) => /oven/.test(n.body)).fm.related.length, 3);
  } finally { w.done(); }
});

test('S14: when the two newest copies do not match, the older ones that do are still drafted', async () => {
  const w = shop({ max_items: 1 });
  try {
    const T = ['Zinc primer goes on metal gates before paint, old wording A.', 'Zinc primer goes on metal gates before paint, old wording B.', 'Zinc primer goes on metal gates before paint, NEW wording.'];
    T.forEach((t, i) => w.session(`2026-0${i + 1}-10`, { Findings: [t] }));
    const r = await run(w, near([/old wording/]), says(/old wording/));
    assert.deepEqual([r.created, r.held], [1, 1], JSON.stringify(r));
    assert.match(notes(w)[0].body, /old wording B/);
  } finally { w.done(); }
});

// ---------- S11: the card ----------
test('S11: the card lists the strongest lessons first, shows those in full, and says how many strong ones did not fit and what becomes of them', async () => {
  const w = shop({ max_items: 4 });
  try {
    // The strongest lesson sorts last by file name; two more come up in three sessions, the marked ones in one.
    for (let i = 1; i <= 5; i++) w.session(`2026-12-0${i}`, { Findings: [`Zinc primer goes on metal gates before paint, or the paint peels (day ${i}).`] });
    for (let i = 1; i <= 3; i++) w.session(`2026-12-1${i}`, { Findings: [`Yearly, oil the shutter rails (time ${i}).`, `X-ray plates go in the lead drawer (time ${i}).`] });
    w.session('2026-12-20', { Findings: ['Ask for the gate code before driving out. [lasting]', 'Bring the long ladder to two storey jobs. [lasting]', 'Call the office when a job runs late. [lasting]'] });
    w.session('2026-02-01', { Findings: ['Double check the hedge line with the client. [lasting]', 'Empty the van on Fridays. [lasting]'] });
    const rx = [/zinc/i, /shutter/i, /x-ray/i];
    const r = await run(w, near(rx), says(...rx));
    assert.equal(r.created, 4, JSON.stringify(r));
    const [card] = cards(w);
    assert.deepEqual(card.notes.map((n) => n.id.split('-')[0]), ['zinc', 'yearly', 'x', 'ask'], 'five sessions, then three, then the marked ones, newest first');
    assert.deepEqual(card.sample.map((s) => s.id.split('-')[0]), ['zinc', 'yearly', 'x']);
    assert.match(card.plan, /4 more strong lesson\(s\) did not fit on this card: 2 come with the next run, 2 from older sessions come back when a new session says them again$/);
    assert.deepEqual([r.over, r.scan.dropped], [{ next: 2, old: 2 }, 4]);
    // And that is what happens: the next run brings the two, the old ones stay out until a session says one again.
    const next = await run(w, near(rx), says(...rx));
    assert.deepEqual([next.created, next.over], [2, { next: 0, old: 0 }], JSON.stringify(next));
    assert.ok(!/did not fit/.test(cards(w).find((c) => c.id === next.build).plan));
    assert.equal((await run(w, near(rx), says(...rx))).created, 0);
    w.session('2026-12-21', { Fixes: ['Empty the van on Fridays.'] });
    const back = await run(w, near(rx), says(...rx));
    assert.equal(back.created, 1, JSON.stringify(back));
    assert.equal(notes(w).find((n) => /Empty the van/.test(n.body)).fm.related.length, 2);
  } finally { w.done(); }
});

// ---------- S13, C1: the one-time look back ----------
test('S13: a run that reads no usable summary does not use up the one-time look back, and says why; files that look like session summaries but can\'t be read are counted', async () => {
  const w = shop();
  try {
    const rx = [/zinc/i]; const sc = near(rx);
    const empty = await run(w, sc, says(...rx));
    assert.deepEqual([empty.ok, empty.created, empty.skipped, ledger(w).scan], [true, 0, 0, undefined]);
    assert.match(empty.reason, /no session notes with a lesson in them could be read yet; the one-time look back over past sessions waits/);
    w.put('sessions/session-summary-12-01-26.md', '# An old style summary\n- Zinc primer goes on first.\n');
    w.put('sessions/archive/session-summary-11-30-26-2.md', '# Another\n');
    w.put('sessions/2026-11-29-notes.md', '# Named by hand\n');
    w.session('2026-11-28', { Findings: ['No format line.'] }, { format: null });
    w.session('2026-11-27', { Findings: ['No status that means anything.'] }, { status: 'done' });
    w.session('2026-11-26', { Findings: ['Still open.'] }, { status: 'in-progress' });
    w.put('sessions/kickoff-2026-12-04.md', '# not a summary\n'); w.put('sessions/lasting.md', '# not a summary\n');
    const old = await run(w, sc, says(...rx));
    assert.deepEqual([old.ok, old.skipped, ledger(w).scan], [true, 5, undefined], JSON.stringify(old));
    assert.match(old.reason, /5 file\(s\) look like session notes but are in another format/);
    // The history becomes readable later: it is still read whole, however old it is.
    w.session('2026-03-01', { Findings: ['Zinc primer goes on before paint on gates.'] });
    w.session('2026-04-01', { Findings: ['Before paint, gates get zinc primer.'] });
    const r = await run(w, sc, says(...rx));
    assert.deepEqual([r.created, r.reason], [1, null], JSON.stringify(r));
    assert.equal(ledger(w).scan.day, TODAY);
  } finally { w.done(); }
});

test('C1: with no cutoff the first run reads the whole history once, at most max_items lessons on one card; later runs read from 30 days before that first run', async () => {
  const w = shop();
  try {
    const months = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10'];
    for (let i = 0; i < 60; i++) w.session(`2025-${months[i % 10]}-${10 + (i % 6)}`, { Decisions: [`Standing decision number ${i} about the shop. [lasting]`] });
    const none = scorerOf(() => 0.2);
    const first = await run(w, none, down());
    assert.deepEqual([first.created, first.scan.summaries, first.over], [50, 60, { next: 0, old: 10 }], JSON.stringify(first.scan));
    assert.deepEqual(cards(w).map((c) => c.notes.length), [50], 'one card, at most 50');
    w.session('2026-11-21', { Decisions: ['Too old by one day. [lasting]'] });
    w.session('2026-11-22', { Decisions: ['Thirty days before the first run. [lasting]'] });
    const later = await run(w, none, down(), { today: '2027-02-01' });
    assert.deepEqual([later.created, later.scan], [1, null], JSON.stringify(later));
    assert.match(later.drafts[0], /thirty-days-before/);
  } finally { w.done(); }
});

// ---------- C2, N3: nothing is drafted twice ----------
test('C2: a line that already has a note from the same session record is skipped, rejected ones included, and another session\'s copy joins that note', async () => {
  const w = shop({}, { spokes: { tips: { folders: ['70-Tips'], policy: 'curated' }, facts: { folders: ['20-Facts'], policy: 'curated' } }, approvals: { approvers: [{ channel: 'telegram', id: '7', name: 'Owner' }] } });
  try {
    // What workspace-superengine's upgrade does: one import summary, its [lasting] lines drafted with `draft --source`.
    const long = 'The studio opens at nine on weekdays and at ten on Saturdays, and the back door stays locked until the first class of the day.';
    w.session('2026-12-20', { Decisions: ['Invoices go out on Fridays. [lasting]'], Findings: [`${long} (from sessions/archive/handoff-old.md) [lasting]`, 'The spare key is with the neighbour. [lasting] (from sessions/archive/GOALS.md)', 'The van needs oil every spring. [lasting]'] }, { id: 'import00' });
    const draft = (title, body, spoke) => writeDraft(w.cfg(), { title, body, type: 'decision', spoke, source: 'wsse:import00@2026-12-20' }, { env: w.env });
    const kept = await draft('Invoices go out on Fridays.', 'Invoices go out on Fridays.', 'facts'); // another spoke than the harvest's
    const cut = await draft(long.slice(0, 80), `Edited by the owner since. ${long}`, 'tips'); // its title is still the line's first 80 characters
    const no = await draft('The spare key is with the neighbour.', 'The spare key is with the neighbour.', 'tips');
    assert.ok(kept.written && cut.written && no.written);
    // The owner rejects one; the file stays, with the decision in the approvals log.
    const d = pending(w.cfg(), { env: w.env }).find((x) => x.id === no.id);
    assert.equal(tgRecord(w.cfg(), { id: d.id, sha: d.sha, spoke: d.spoke, decision: 'reject', channel: 'telegram', approver_id: '7', approver_name: 'Owner', receipt: { message_id: 1 } }, { env: w.env }).ok, true);
    w.session('2026-12-21', { Decisions: ['On Fridays the invoices go out.'] });
    const r = await run(w, near([/invoices/i]), says(/invoices/i));
    assert.deepEqual([r.ok, r.created, r.held, r.left], [true, 1, 0, 0], JSON.stringify(r));
    assert.match(r.drafts[0], /van-needs-oil/, 'only the line with no note yet');
    assert.deepEqual(cards(w).flatMap((c) => c.notes.map((n) => n.id)), r.drafts, 'notes made another way are not put on the harvest\'s card');
    assert.equal(Object.values(ledger(w).items).filter((x) => x.id === kept.id).length, 1);
    assert.equal((await run(w, near([/invoices/i]), says(/invoices/i))).created, 0);
  } finally { w.done(); }
});

test('C2: on a new computer (no ledger) the notes of earlier harvests keep their lessons from being drafted again', async () => {
  const w = shop();
  try {
    const rx = [/zinc/i];
    w.session('2026-11-01', { Findings: ['Zinc primer goes on before paint.'] });
    w.session('2026-11-02', { Findings: ['Before paint, zinc primer.'] });
    w.session('2026-11-03', { Findings: ['Paint goes over zinc primer, never under it.'] });
    assert.equal((await run(w, near(rx), says(...rx))).created, 1);
    fs.rmSync(path.join(w.work(), 'harvest'), { recursive: true });
    const again = await run(w, near(rx), says(...rx));
    assert.deepEqual([again.ok, again.created, notes(w).length], [true, 0, 1], JSON.stringify(again));
  } finally { w.done(); }
});

test('N3: a session record closed, reopened and closed again drafts nothing twice; only its new line comes in', async () => {
  const w = shop();
  try {
    const none = () => scorerOf(() => 0.2); const rec = (o, status) => w.session('2026-12-10', o, { id: 'again001', status });
    const lines = { Decisions: ['Gift boxes cost 2.35 each. [lasting]'], Findings: ['[rule] Never ship on a Sunday.'] };
    rec(lines, 'closed');
    assert.equal((await run(w, none(), down())).created, 2);
    rec(lines, 'in-progress');
    assert.equal((await run(w, none(), down())).created, 0, 'an open record is left alone');
    rec({ ...lines, Fixes: ['Reboot the till when it freezes.'], Decisions: [...lines.Decisions, 'The shop closes at six. [lasting]'] }, 'closed');
    const r = await run(w, none(), down());
    assert.deepEqual([r.created, r.held], [1, 1], JSON.stringify(r));
    assert.match(r.drafts[0], /shop-closes-at-six/);
    assert.equal((await run(w, none(), down())).created, 0);
    assert.equal(notes(w).length, 3);
  } finally { w.done(); }
});

test('two lines in an alphabet without a to z are two lines, not one', async () => {
  const w = shop();
  try {
    w.session('2026-12-10', { Decisions: ['Κλείνουμε την Κυριακή. [lasting]', 'Ανοίγουμε στις εννιά. [lasting]'] });
    const r = await run(w, scorerOf(() => 0.2), down());
    assert.equal(r.created, 2, JSON.stringify(r));
  } finally { w.done(); }
});

// ---------- need N1 (D10): a line that is not confirmed yet waits ----------
test('N1: a line ending in (unconfirmed) is not drafted, not taken and counted; once the mark is gone the next run takes it, corrected or not, however old its session is', async () => {
  const w = shop();
  try {
    const none = () => scorerOf(() => 0.2);
    const old = (a, b, status) => w.session('2025-02-03', { Decisions: [a, b, 'Rent is due on the first. [lasting]'] }, { id: 'oldrec01', status });
    old('Gift boxes cost 2.35 each. (unconfirmed) [lasting]', 'The van holds 40 crates [lasting] (Unconfirmed).');
    w.session('2026-12-10', { Findings: ['[rule] Never ship on a Sunday (unconfirmed)', 'An (unconfirmed) rumour is still a line. [lasting]'], Fixes: ['Reboot the till twice (unconfirmed) [lasting]'] });
    const r = await run(w, none(), down());
    assert.deepEqual([r.ok, r.created, r.unconfirmed, r.held, r.left], [true, 2, 4, 0, 0], JSON.stringify(r));
    assert.ok(!notes(w).some((n) => /2\.35|40 crates|Sunday/.test(n.body)));
    // It waits run after run, long after the 30 days, and never reads as a problem.
    const wait = await run(w, none(), down(), { today: '2027-06-01' });
    assert.deepEqual([wait.ok, wait.created, wait.unconfirmed, wait.reason], [true, 0, 4, null], JSON.stringify(wait));
    // The record is reopened to settle the lines, then closed: one confirmed as it was, one corrected.
    old('Gift boxes cost 2.35 each. [lasting]', 'The van holds 36 crates. [lasting]', 'in-progress');
    assert.equal((await run(w, none(), down(), { today: '2027-06-02' })).created, 0);
    old('Gift boxes cost 2.35 each. [lasting]', 'The van holds 36 crates. [lasting]', 'closed');
    const done = await run(w, none(), down(), { today: '2027-06-03' });
    assert.deepEqual([done.created, done.unconfirmed], [2, 2], JSON.stringify(done));
    assert.deepEqual(notes(w).filter((n) => /2\.35|36 crates/.test(n.body)).map((n) => n.fm.source_date), ['2025-02-03', '2025-02-03']);
    assert.equal((await run(w, none(), down(), { today: '2027-06-04' })).created, 0, 'and nothing twice');
  } finally { w.done(); }
});

test('N1: lines that wait to be confirmed never turn check into a warning: the harvest reads ok, with no line about them', async () => {
  const w = shop();
  try {
    w.fakeEngine();
    w.session('2026-12-10', { Findings: ['Never ship on a Sunday (unconfirmed)'], Decisions: ['Rent is due on the first. [lasting]'] });
    const clean = w.cli(['check', '--json']);
    const r = w.cli(['harvest', 'local', '--json']);
    assert.deepEqual([r.code, r.json.ok, r.json.unconfirmed], [0, true, 1], r.out + r.err);
    const after = w.cli(['check', '--json']);
    assert.deepEqual([after.json.harvest.ok, after.code], [true, clean.code]);
    assert.equal(after.json.lines.filter((l) => /^harvest:/.test(l)).length, 1);
    assert.match(after.json.lines.find((l) => /^harvest:/.test(l)), /^harvest: ok at \S+$/);
    assert.ok(!after.json.lines.some((l) => /unconfirmed|WARN.*harvest/i.test(l)), after.json.lines.join('\n'));
  } finally { w.done(); }
});

// ---------- N4 (Joe 12.24.26, "Ask once"): a line workspace-superengine offered as a suggestion is left alone ----------
test('N4: a line ending in (suggested) is never drafted, [rule] and [lasting] included, and is counted; a plain line with the word in it still is', async () => {
  const w = shop();
  try {
    w.session('2026-12-10', { Decisions: ['Gift boxes cost 2.35 each. [lasting] (Suggested).', 'We suggested a deposit to every caller. [lasting]'],
      Findings: ['[rule] Never ship on a Sunday (suggested)', 'The (suggested) price list hangs by the till. [lasting]'], Fixes: ['Reboot the till twice (suggested)'], Troubleshooting: ['The label printer jams when it is damp (suggested)'] });
    const r = await run(w, scorerOf(() => 0.2), down());
    assert.deepEqual([r.ok, r.created, r.suggested, r.unconfirmed, r.held, r.left, r.lines.read], [true, 2, 4, 0, 0, 0, 2], JSON.stringify(r));
    assert.deepEqual(notes(w).map((n) => /deposit|price list/.test(n.body)), [true, true]);
    const later = await run(w, scorerOf(() => 0.2), down(), { today: '2027-06-01' });
    assert.deepEqual([later.ok, later.created, later.suggested, later.reason], [true, 0, 4, null], JSON.stringify(later));
  } finally { w.done(); }
});

test('N4: with both marks a line is left alone too: (unconfirmed) (suggested) is settled, and one that still waits to be confirmed comes back as a suggestion, never as a draft', async () => {
  const w = shop();
  try {
    const put = (last) => w.session('2026-12-10', { Decisions: ['Gift boxes cost 2.35 each. [lasting] (unconfirmed) (suggested)', last, 'Rent is due on the first. [lasting]'] }, { id: 'bothmark' });
    put('The van holds 40 crates. [lasting] (suggested) (unconfirmed)');
    const r = await run(w, scorerOf(() => 0.2), down());
    assert.deepEqual([r.created, r.suggested, r.unconfirmed], [1, 1, 1], JSON.stringify(r));
    put('The van holds 40 crates. [lasting] (suggested)');
    const done = await run(w, scorerOf(() => 0.2), down());
    assert.deepEqual([done.created, done.suggested, done.unconfirmed], [0, 2, 0], JSON.stringify(done));
  } finally { w.done(); }
});

test('N4: a suggested line is not one of the two sessions a lesson needs, also when it got the mark after a harvest had read it', async () => {
  const w = shop();
  try {
    const sc = scorerOf((a, b) => (a === b ? 0.95 : 0.2)); const yes = sonnet(() => true);
    w.session('2026-12-01', { Findings: ['Grease the gate hinge in spring. (suggested)'] });
    w.session('2026-12-02', { Findings: ['Grease the gate hinge in spring.'] });
    w.session('2026-12-03', { Findings: ['Label every shelf by room.'] }, { id: 'reopened' });
    const r = await run(w, sc, yes);
    assert.deepEqual([r.created, r.held, r.suggested], [0, 2, 1], JSON.stringify(r));
    // The third session is picked up again, and its line is offered as a suggestion this time.
    w.session('2026-12-03', { Findings: ['Label every shelf by room. (suggested)'] }, { id: 'reopened' });
    w.session('2026-12-12', { Findings: ['Label every shelf by room.'] });
    const after = await run(w, sc, yes);
    assert.deepEqual([after.created, after.held, after.suggested], [0, 1, 2], JSON.stringify(after));
    assert.equal(notes(w).length, 0);
  } finally { w.done(); }
});

test('N4: a history with nothing but suggested lines says so in the harvest line, with no word about unreadable summaries, and check stays quiet', () => {
  const w = shop();
  try {
    w.fakeEngine();
    w.session('2026-12-10', { Findings: ['[rule] Never ship on a Sunday (suggested)', 'Reboot the till twice (suggested)'] });
    const r = w.cli(['harvest', 'local']);
    assert.equal(r.code, 0, r.out + r.err);
    assert.match(r.out, /^harvest: 0 draft\(s\);.*; 2 line\(s\) left alone, already offered as suggestions/);
    assert.doesNotMatch(r.out, /could be read yet/);
    assert.ok(!w.cli(['check', '--json']).json.lines.some((l) => /suggest|WARN.*harvest/i.test(l)));
  } finally { w.done(); }
});

// ---------- nothing is lost quietly ----------
test('nothing is lost quietly: every line read ends as drafted, joined to a named draft, held, blocked with a reason, left for a later run or too old to fit, and the counts add up', async () => {
  const w = shop({ max_items: 5 });
  try {
    const rx = [/zinc/i, /oven/i, /shutter/i, /flaky/i]; const said = new Map(); // "<date>-<id>" -> its lines, counted from the test's own side
    const put = (date, xs) => { const id = w.session(date, { Findings: xs }); said.set(`${date}-${id}`, xs); };
    for (let i = 1; i <= 5; i++) put(`2026-12-0${i}`, [`Zinc primer goes on metal gates before paint (day ${i}).`, `A one-off remark, number ${i}.`]); // drafted once, joined four times; held
    for (let i = 1; i <= 2; i++) put(`2026-12-1${i}`, [`Clean the oven fan (${CMD}), week ${i}.`]);                                 // blocked
    for (let i = 1; i <= 2; i++) put(`2026-02-1${i}`, [`Oil the shutter rails, round ${i}.`]);                                       // drafted once, joined once
    put('2026-12-15', ['Newest marked line. [lasting]', 'Next marked line. [lasting]', 'Third marked line. [lasting]']);             // drafted
    put('2026-01-15', ['Old marked line. [lasting]', 'Older marked line. [lasting]']);                                               // over the cap: old
    for (let i = 1; i <= 2; i++) put(`2026-11-0${i}`, [`A flaky line about the till, take ${i}.`]);                                  // its check fails: left
    const claude = async (p, o) => { if (/flaky/i.test(p)) throw new Error('timed out'); return says(...rx)(p, o); };
    const total = [...said.values()].flat().length;
    const check = (r, extra = 0) => {
      const { read, ...ways } = r.lines;
      assert.equal(Object.values(ways).reduce((a, b) => a + b, 0), read, JSON.stringify(r.lines));
      assert.deepEqual([ways.drafted, ways.left, Object.values(r.joined).reduce((a, b) => a + b, 0)], [r.created, r.left, ways.joined]);
      assert.equal(r.blocked_items.filter((b) => b.reason).length, ways.blocked, 'every blocked line has a reason');
      for (const id of Object.keys(r.joined)) assert.ok(notes(w).some((n) => n.fm.id === id), `joined to a note that is there: ${id}`);
      return read + extra;
    };
    const r = await run(w, near(rx), claude);
    assert.equal(check(r), total, 'every line on disk is accounted for');
    // The flaky pair waits by itself; it does not make the next run read the whole history again (0.2.5 review), so what did
    // not fit from the old sessions is counted as old.
    assert.deepEqual([r.lines, r.over], [{ read: 21, drafted: 5, joined: 5, held: 5, blocked: 2, left: 2, old: 2 }, { next: 0, old: 2 }], JSON.stringify(r));
    // Each line's own way, from the files: a line is in a note, or in the ledger waiting or blocked, or a later run brings it.
    const kept = new Set(notes(w).flatMap((n) => n.fm.related));
    for (const [name, xs] of said) if (xs.some((x) => /zinc|shutter/i.test(x))) assert.ok(kept.has(`[[${name}]]`), `${name} is linked from its draft`);
    const led = ledger(w);
    assert.equal(Object.values(led.items).filter((x) => x.state === 'blocked' && x.reason).length, 2);
    assert.equal(Object.values(led.lessons).filter((l) => l.state === 'waiting' && l.tops.length === 1).length >= 5, true);
    // Claude answers again: the pair joins, and nothing is left over in silence.
    const second = await run(w, near(rx), says(...rx));
    check(second);
    assert.deepEqual(second.lines, { read: 2, drafted: 1, joined: 1, held: 0, blocked: 0, left: 0, old: 0 }, JSON.stringify(second));
    assert.ok(ledger(w).scan?.at);
    assert.equal(new Set(notes(w).map((n) => n.fm.harvest_key)).size, 6, 'six lessons, six notes');
    const last = await run(w, near(rx), says(...rx));
    assert.deepEqual([last.created, last.lines.read], [0, 0], JSON.stringify(last));
  } finally { w.done(); }
});

test('nothing is lost quietly: a strong old lesson that did not fit is counted as old, and stays in the ledger for the session that says it again', async () => {
  const w = shop({ max_items: 1 });
  try {
    w.session('2026-01-15', { Decisions: ['Old marked line. [lasting]', 'Older marked line. [lasting]'] });
    const r = await run(w, scorerOf(() => 0.2), down());
    assert.deepEqual(r.lines, { read: 2, drafted: 1, joined: 0, held: 0, blocked: 0, left: 0, old: 1 });
    assert.deepEqual([r.left, r.over, r.scan.dropped], [0, { next: 0, old: 1 }, 1]);
    assert.equal((await run(w, scorerOf(() => 0.2), down())).created, 0);
    const back = await harvestLocal({ ...w.cfg(), harvest: { spoke: 'tips', cutoff: '2026-01-01' } }, { today: TODAY, env: w.env, scorer: scorerOf(() => 0.2), claude: down() });
    assert.equal(back.created, 1, 'an earlier cutoff, set by the owner, brings it in too');
  } finally { w.done(); }
});

test('S12: a [rule] line is still proposed as a rule when a note that is no rule says the same; a rule already proposed takes its copies in', async () => {
  const w = shop();
  try {
    const rx = [/site visit/i]; const sc = near(rx);
    w.session('2026-12-01', { Findings: ['Quoting a price before the site visit went wrong.'] });
    w.session('2026-12-02', { Findings: ['We quoted before the site visit and lost money.'] });
    assert.equal((await run(w, sc, says(...rx))).created, 1);
    w.session('2026-12-03', { Findings: ['[rule] Never quote a price before the site visit.'] });
    const r = await run(w, sc, says(...rx));
    assert.deepEqual([r.created, notes(w).map((n) => n.fm.type).sort()], [1, ['lesson', 'rule']], JSON.stringify(r));
    w.session('2026-12-04', { Findings: ['[rule] No quotes before a site visit.'] });
    const again = await run(w, sc, says(...rx));
    assert.deepEqual([again.created, again.lines.joined], [0, 1], JSON.stringify(again));
  } finally { w.done(); }
});

// ---------- need N2: safe as a background program ----------
// A stand-in claude for the CLI: answers every same-lesson check with yes, or never answers while HANG is set.
const fakeClaude = (w) => w.put('../fake-claude.mjs', `import fs from 'node:fs';
let input = ''; for await (const c of process.stdin) input += c;
fs.appendFileSync(new URL('./claude.log', import.meta.url), process.pid + '\\n');
if (fs.existsSync(new URL('./HANG', import.meta.url))) await new Promise((r) => setTimeout(r, 60000));
const model = process.argv[process.argv.indexOf('--model') + 1];
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
out({ type: 'system', subtype: 'init', tools: [], mcp_servers: [], model: 'claude-' + model + '-test', apiKeySource: 'none' });
out({ type: 'result', is_error: false, result: '{"same": true}', total_cost_usd: 0.004, modelUsage: { ['claude-' + model + '-test']: {} } });
`);
const until = async (ok, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (ok()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };

test('N2: `harvest local --json` as a background program asks nothing, reads no input and ends by itself; a run stopped half way does not block the next', async () => {
  const w = shop();
  const pids = () => { try { return fs.readFileSync(path.join(w.tmp, 'claude.log'), 'utf8').trim().split('\n').map(Number); } catch { return []; } };
  try {
    w.fakeEngine(); fakeClaude(w);
    w.session('2026-03-01', { Fixes: ['Clear the cache fake_semantic: 0.95'] });
    w.session('2026-04-01', { Fixes: ['Clear the cache fake_semantic: 0.95 after every update'] });
    // Started the way a hook would: on its own, its input left open and never written to.
    const start = () => {
      const c = spawn(process.execPath, [path.join(PLUGIN, 'cli', 'fewzhun.mjs'), 'harvest', 'local', '--json'], { cwd: w.ws, env: { ...w.env, FEWZHUN_CLAUDE: path.join(w.tmp, 'fake-claude.mjs') }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
      const r = { c, out: '', err: '' };
      c.stdout.on('data', (d) => { r.out += d; }); c.stderr.on('data', (d) => { r.err += d; });
      r.exit = new Promise((ok) => c.on('close', ok));
      return r;
    };
    fs.writeFileSync(path.join(w.tmp, 'HANG'), '');
    const first = start();
    assert.ok(await until(() => pids().length === 1), `the first run is waiting for Claude: ${first.out}${first.err}`);
    assert.ok(fs.existsSync(lockOf(w)));
    first.c.kill('SIGKILL');
    for (const pid of pids()) try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
    await first.exit;
    assert.ok(fs.existsSync(lockOf(w)), 'the stopped run left its lock behind');
    fs.rmSync(path.join(w.tmp, 'HANG'));
    const next = start();
    const code = await Promise.race([next.exit, new Promise((r) => setTimeout(() => r('still running'), 45000).unref())]);
    if (code === 'still running') next.c.kill('SIGKILL');
    assert.equal(code, 0, next.out + next.err);
    const j = JSON.parse(next.out);
    assert.deepEqual([j.ok, j.created, j.checks, j.reason], [true, 1, 1, null], next.out);
    assert.ok(!('ask' in j) && !('show' in j), 'no question comes with it');
    assert.equal(next.err, '');
    assert.equal(fs.existsSync(lockOf(w)), false);
  } finally { w.done(); }
});

// ---------- nit 1: what the command says ----------
test('nit 1: the harvest line never says a lesson was left out when the next run takes it, names no owner setting, and says how many lines wait and how many checks were made', () => {
  const w = shop({ max_items: 1, cutoff: '2026-01-01' });
  try {
    w.fakeEngine(); fakeClaude(w);
    const env = { FEWZHUN_CLAUDE: path.join(w.tmp, 'fake-claude.mjs') };
    w.session('2026-05-01', { Findings: ['Clear the cache fake_semantic: 0.95', 'Prices go up in May (unconfirmed)'] });
    w.session('2026-06-01', { Findings: ['Clear the cache fake_semantic: 0.95 after an update'] });
    w.session('2026-06-02', { Decisions: ['Rent is due on the first. [lasting]', 'The shop closes at six. [lasting]'] });
    const r = w.cli(['harvest', 'local'], env);
    assert.equal(r.code, 0, r.out + r.err);
    assert.match(r.out, /^harvest: 1 draft\(s\).*; 3 line\(s\) left for the next run; 1 line\(s\) wait to be confirmed; 1 same-lesson check\(s\) made with Claude; first run: 3 session notes read, 3 strong lesson\(s\) found; 2 strong lesson\(s\) did not fit: the next run takes 2$/m);
    assert.ok(!/left out|cutoff|taken first/.test(r.out), r.out);
    assert.match(w.cli(['harvest', 'local'], env).out, /^harvest: 1 draft/);
    assert.match(w.cli(['harvest', 'local', '--ask-model'], env).out, /^harvest: 1 draft/, 'the old flag is still taken');
    assert.match(w.cli(['harvest', 'local'], env).out, /^harvest: 0 draft\(s\); 0 lesson\(s\) held until a second session; 0 blocked; 1 line\(s\) wait to be confirmed$/m);
  } finally { w.done(); }
});

// ---------- the real engine and the real Sonnet (FEWZHUN_REAL_ENGINE=1) ----------
// Skipped by default. They install the pinned engine (see core-search.test.mjs; FEWZHUN_REAL_ENGINE_DATA keeps it between
// runs) and make real yes/no checks on the signed-in Claude plan, about $0.004 each. Only made-up lessons are sent.
const REAL = { skip: process.env.FEWZHUN_REAL_ENGINE !== '1' && 'set FEWZHUN_REAL_ENGINE=1 to run', timeout: 1800000 };
const LESSONS = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'tests', 'fixtures', 'harvest-lessons.json'), 'utf8'));
async function real(fn) {
  const { installEngine, workDir } = await import('../../core/engine.mjs');
  const keep = process.env.FEWZHUN_REAL_ENGINE_DATA; const data = keep || fs.mkdtempSync(path.join(os.tmpdir(), 'fz-real-data-'));
  const w = shop({}, { install_id: `real-${process.pid}-${Date.now()}` });
  w.env = { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data }; delete w.env.FEWZHUN_CONFIG; // the person's own login, a throwaway data folder
  const cfg = loadConfig({ dir: w.ws, env: w.env });
  try {
    installEngine(cfg, { lockDir: path.join(PLUGIN, 'engine'), env: w.env });
    await fn(w, async () => {
      const t = Date.now(); const r = await harvestLocal(cfg, { today: TODAY, env: w.env });
      console.log(JSON.stringify({ seconds: (Date.now() - t) / 1000, created: r.created, held: r.held, left: r.left, checks: r.checks, model_errors: r.model_errors, reason: r.reason }));
      return r;
    });
  } finally {
    w.done();
    // Kept folder: its own index only, because another test file may be searching beside it.
    if (keep) fs.rmSync(workDir(cfg, { env: w.env }), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    else fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

test('real engine: thirty made-up lessons from sixty sessions are thirty drafts, none mixed (M2)', REAL, () => real(async (w, go) => {
  const day = (n) => new Date(Date.UTC(2026, 10, 1 + (n % 28))).toISOString().slice(0, 10);
  const from = new Map(); // "[[date-id]]" -> which lesson that session holds
  LESSONS.pairs.forEach((two, i) => two.forEach((text, k) => { const d = day(i + 9 * k); from.set(ref(d, w.session(d, { Findings: [text] })), i); }));
  // A real call can fail (seen once in WSL, 3 of 30, with everything running at once): its two lessons wait, and the next run takes them.
  let r = await go(); let created = r.created;
  for (let i = 0; i < 2 && r.model_errors; i++) { assert.equal(r.lines.left, 2 * r.model_errors, JSON.stringify(r)); r = await go(); created += r.created; }
  assert.deepEqual([r.ok, created, r.held, r.left], [true, 30, 0, 0], JSON.stringify(r));
  for (const n of notes(w)) {
    assert.equal(n.fm.related.length, 2, n.fm.id);
    assert.equal(new Set(n.fm.related.map((x) => from.get(x))).size, 1, `${n.fm.id} joins two different lessons: ${n.fm.related}`);
  }
}));

test('real engine: one made-up lesson in forty wordings from forty sessions is one draft (S15)', REAL, () => real(async (w, go) => {
  LESSONS.forty.forEach((text, i) => w.session(`2026-${i < 20 ? '10' : '11'}-${10 + (i % 20)}`, { Findings: [text] }));
  const r = await go();
  assert.deepEqual([r.ok, r.created], [true, 1], JSON.stringify(r));
  console.log(`linked to ${notes(w)[0].fm.related.length} of 40 sessions`);
}));
