// core/harvest.mjs, 0.2.5 (FEWZHUN-115): how lessons are joined, chosen, drafted and counted. The shapes WSSE reads
// stay locked in wsse-contract.test.mjs. No real engine and no real model runs here, except in the last tests, which
// are skipped unless FEWZHUN_REAL_ENGINE=1. Every lesson below is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FAKE_ENGINE, PLUGIN } from './helpers.mjs';
import { loadConfig } from '../../core/config.mjs';
import { engineDir, workDir } from '../../core/engine.mjs';
import * as harvest from '../../core/harvest.mjs';
import { ownerItems } from '../../core/approvals.mjs';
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
    assert.ok(r.checks >= 30 && r.checks === claude.asked.length && r.checks <= 30 + 3 * 60, `at most three wrong guesses a line: ${r.checks} checks`);
    assert.ok(claude.most > 1 && claude.most <= CHECKS_AT_ONCE, `${claude.most} checks at once`);
    for (const n of notes(w)) assert.equal(n.fm.sources.length, 2, `${n.fm.id} is linked to its own two sessions`);
    assert.equal(new Set(notes(w).map((n) => word(n.body))).size, 30);
  } finally { w.done(); }
});

test('M2: Claude can\'t be reached: nothing is merged, the lessons wait, the asking stops, and the one-time look back is still there for the next run', async () => {
  const w = shop();
  try {
    // Old sessions: only the one-time look back reaches them.
    for (let i = 0; i < 8; i++) { w.session(`2026-03-1${i}`, { Findings: [sayOne(WORDS[i])] }); w.session(`2026-04-1${i}`, { Findings: [sayTwo(WORDS[i])] }); }
    w.session('2026-05-01', { Findings: ['Nothing is near this line about parking.'] });
    const sc = scorerOf((a, b) => (word(a) === word(b) ? 0.93 : 0.4));
    const off = down();
    const r = await run(w, sc, off);
    assert.deepEqual([r.ok, r.created, r.held, r.left, r.model_errors], [true, 0, 1, 16, off.n], JSON.stringify(r));
    assert.ok(off.n >= 3 && off.n <= 6, `it stopped asking after ${off.n} failures`);
    assert.equal(ledger(w).scan, undefined, 'the look back is not used up');
    const again = await run(w, sc, sonnet((a, b) => word(a) === word(b)));
    assert.deepEqual([again.created, again.left, again.model_errors], [8, 0, 0], JSON.stringify(again));
    assert.ok(ledger(w).scan?.at);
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
    for (let i = 0; left && i < 5; i++) { const b = await run(w, sc, claude); assert.ok(b.ok && b.checks > 0 && b.checks <= 300, 'every run gets further'); left = b.left; }
    assert.equal(left, 0);
    assert.ok(claude.asked.length <= 3 * 240, 'at most 3 checks a line');
    assert.equal(new Set(claude.asked.map((p) => [...p].sort().join('|'))).size, claude.asked.length, 'no pair is asked twice');
    assert.equal(Object.keys(ledger(w).answers ?? {}).length, 0, 'settled answers are not kept');
  } finally { w.done(); }
});

// ---------- S15, S12: one lesson, one draft ----------
test('S15: one lesson worded 40 ways in 40 sessions is one draft linked to all 40, though a search shows only its 10 nearest', async () => {
  const w = shop();
  try {
    const at = (x) => Number(/way (\d+)/.exec(x)[1]);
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
