// 0.2.5 review of 12.24.26, groups D and E: notes OneDrive keeps online only, and the things that stopped without a word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FAKE_ENGINE, cliWs } from './helpers.mjs';
import { engineDir, engineReindex, mirrorDir, workDir } from '../../core/engine.mjs';
import { createSearch } from '../../core/search.mjs';
import { pending } from '../../core/approvals.mjs';

const ME = { channel: 'chat', id: os.userInfo().username, name: 'Owner' };
const NOTE = (id, body, status = 'active') => `---\nid: ${id}\ntype: tip\ntitle: ${id}\nstatus: ${status}\n---\n${body}\n`;
function shop(extra = {}) {
  const w = cliWs({ approvers: [ME] }, extra);
  fs.cpSync(path.dirname(path.dirname(path.dirname(FAKE_ENGINE))), path.join(engineDir(w.cfg(), w.opts), 'node_modules', 'obsidian-hybrid-search'), { recursive: true });
  return w;
}
const away = (...ids) => (_v, rels) => rels.filter((r) => ids.some((id) => r.endsWith(`/${id}.md`)));
// A search ends its engine process on its own; Windows keeps that process's folder until it has.
const gone = async (w) => { for (let i = 0; ; i++) { try { w.done(); return; } catch (e) { if (i > 40) throw e; await new Promise((ok) => setTimeout(ok, 100)); } } };
const ask = (w, q, cloudOnly) => createSearch(w.cfg(), { env: w.env, cloudOnly }).search(q);

// ---------- D1 ----------
test('D1: a note that goes online-only keeps its copy in the index and is still found and read, without opening the file', async () => {
  const w = shop();
  try {
    w.put('70-Tips/zinc.md', NOTE('zinc', 'Zinc primer goes on first.')); w.put('70-Tips/oven.md', NOTE('oven', 'The oven runs hot.'));
    engineReindex(w.cfg(), 'tips', w.opts);
    const r = engineReindex(w.cfg(), 'tips', { ...w.opts, cloudOnly: away('zinc') });
    assert.deepEqual([r.removed, r.cloud_only, r.not_searchable], [0, 1, 0]);
    const reads = []; const real = fs.readFileSync; const file = path.join(w.ws, '70-Tips', 'zinc.md');
    fs.readFileSync = (f, ...a) => { if (typeof f === 'string' && path.resolve(f) === fs.realpathSync(file)) reads.push(f); return real(f, ...a); };
    let hit;
    try { hit = await ask(w, 'zinc primer', away('zinc')); } finally { fs.readFileSync = real; }
    assert.deepEqual([hit.hits.map((h) => h.id), reads], [['zinc'], []]);
    fs.rmSync(file);
    assert.equal(engineReindex(w.cfg(), 'tips', w.opts).removed, 1, 'a note that is really gone still leaves the index');
  } finally { await gone(w); }
});
test('D1: on a new computer an empty search says which notes it could not read, never that the brain holds nothing', async () => {
  const w = shop();
  try {
    w.put('70-Tips/zinc.md', NOTE('zinc', 'Zinc primer goes on first.')); w.put('70-Tips/oven.md', NOTE('oven', 'The oven runs hot.'));
    const r = engineReindex(w.cfg(), 'tips', { ...w.opts, cloudOnly: away('zinc') });
    assert.deepEqual([r.files, r.not_searchable], [1, 1]);
    const none = await ask(w, 'zinc primer', away('zinc'));
    assert.deepEqual([none.hits.length, none.cloud_only], [0, 1]);
    assert.match(none.text, /1 note\(s\) are online-only.*zinc\.md/s);
    assert.doesNotMatch(none.text, /Nothing in the brain/);
    const some = await ask(w, 'oven', away('zinc'));
    assert.deepEqual([some.hits.length, some.cloud_only], [1, 1], 'said beside the hits too');
    const all = await ask(w, 'parking', away());
    assert.deepEqual([all.text, all.cloud_only], ['Nothing in the brain matches that.', undefined]);
  } finally { await gone(w); }
});
test('D1: online-only drafts are named in what waits for approval', () => {
  const w = shop();
  try {
    w.put('70-Tips/zinc.md', NOTE('zinc', 'x', 'draft'));
    assert.deepEqual(pending(w.cfg(), { ...w.opts, cloudOnly: away('zinc') }).cloudOnly, ['70-Tips/zinc.md']);
  } finally { w.done(); }
});
// The file marks OneDrive sets, on real files in a folder of its name: what every command says on such a computer.
test('D1: the commands on a computer whose notes are online-only', { skip: process.platform !== 'win32' }, () => {
  const w = shop();
  const moved = path.join(w.tmp, 'OneDrive', 'ws');
  try {
    w.put('70-Tips/zinc.md', NOTE('zinc', 'Zinc primer goes on first.')); w.put('70-Tips/late.md', NOTE('late', 'x', 'draft'));
    fs.mkdirSync(path.dirname(moved)); fs.renameSync(w.ws, moved);
    for (const f of ['zinc', 'late']) assert.equal(spawnSync('attrib', ['+O', path.join(moved, '70-Tips', `${f}.md`)]).status, 0);
    const cli = (...args) => { const r = spawnSync(process.execPath, [path.join(import.meta.dirname, '..', '..', 'cli', 'fewzhun.mjs'), ...args], { cwd: moved, env: w.env, encoding: 'utf8', windowsHide: true, timeout: 60000 }); return { code: r.status, out: r.stdout + r.stderr }; };
    const re = cli('engine', 'reindex');
    assert.match(re.out, /2 online-only.*can't be searched/);
    const s = cli('search', 'zinc primer');
    assert.deepEqual([s.code, /2 note\(s\) are online-only/.test(s.out), /not in the brain|Nothing in the brain/.test(s.out)], [4, true, false], s.out);
    assert.match(cli('search', 'zinc primer', '--brief').out, /online-only/);
    const p = cli('approvals', 'pending');
    assert.match(p.out, /2 note\(s\) are online-only/); assert.doesNotMatch(p.out, /nothing waits/);
    const c = cli('check');
    assert.equal(c.code, 1, c.out);
    assert.match(c.out, /2 note\(s\) are online-only.*Always keep on this device/);
  } finally { spawnSync('attrib', ['-O', path.join(moved, '70-Tips', '*.md')]); w.done(); }
});

// ---------- E1 ----------
test('E1: check and approvals pending say how many approved notes were not moved in yet, and nothing once they are', () => {
  const w = shop();
  try {
    for (const t of ['One', 'Two']) assert.equal(w.cli(['draft', '--spoke', 'tips', '--type', 'tip', '--title', t], 'Check the wear indicator first.').code, 0);
    assert.doesNotMatch(w.cli(['check']).out, /approved but not/);
    assert.match(w.answer(w.cli(['draft', '--build', '--spoke', 'tips', '--json']).json && JSON.parse(/\{"questions".*\}/.exec(w.cli(['approvals', 'send', '--channel', 'chat', '--id', pendingBuild(w)]).out)[0])), /recorded: approve build-/);
    const c = w.cli(['check', '--json']).json;
    assert.match(c.lines.join('\n'), /approvals: 2 note\(s\) are approved but not moved in yet.*promote --apply.*engine reindex/);
    assert.equal(c.approved_waiting, 2);
    assert.match(w.cli(['approvals', 'pending']).out, /2 note\(s\) are approved but not moved in yet/);
    assert.equal(w.cli(['promote', '--apply']).code, 0);
    assert.doesNotMatch(w.cli(['check']).out + w.cli(['approvals', 'pending']).out, /approved but not/);
  } finally { w.done(); }
});
const pendingBuild = (w) => w.cli(['approvals', 'pending', '--json']).json.owner.find((x) => x.kind === 'build').id;

// ---------- E2 ----------
test('E2: a harvest that failed, or that has not run since newer sessions closed, does not leave check passing', () => {
  const w = shop({ harvest: { spoke: 'tips' } });
  try {
    engineReindex(w.cfg(), 'tips', w.opts);
    const status = (o) => { const f = path.join(workDir(w.cfg(), w.opts), 'status', 'harvest.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); };
    const day = (n) => new Date(Date.now() - n * 864e5).toISOString();
    const session = (n) => w.put(`sessions/${day(n).slice(0, 10)}-abcd123${n % 10}.md`, `---\nformat: 1\nsession_id: a\nstatus: closed\n---\n`);
    const check = () => w.cli(['check']);
    status({ ok: true, last_run: day(1) });
    assert.equal(check().code, 0, check().out);
    status({ ok: false, last_run: day(1), reason: 'the engine stopped' });
    assert.deepEqual([check().code, /harvest: FAILED.*the engine stopped/.test(check().out)], [1, true]);
    session(90); status({ ok: true, last_run: day(84) });
    assert.equal(check().code, 0, 'no session since: nothing was missed');
    session(3);
    const c = check();
    assert.equal(c.code, 1);
    assert.match(c.out, /harvest: last ran 84 days ago, and 1 session\(s\) closed since are not read/);
  } finally { w.done(); }
});

// ---------- the independent re-check of 12.24.26 ----------
test('D1 re-check: a note that is on this computer again is read from its own file, however small, before any reindex', async () => {
  const w = shop();
  try {
    w.put('70-Tips/zinc.md', NOTE('zinc', 'Zinc primer costs 10.')); engineReindex(w.cfg(), 'tips', w.opts);
    engineReindex(w.cfg(), 'tips', { ...w.opts, cloudOnly: away('zinc') });
    w.put('70-Tips/zinc.md', NOTE('zinc', 'Zinc primer costs 99.'));
    const read = (o = {}) => createSearch(w.cfg(), { env: w.env, ...o }).read('70-Tips/zinc.md', { spoke: 'tips' });
    assert.match(read().text, /costs 99/, 'no seam: what the disk really says');
    w.put('70-Tips/zinc.md', NOTE('zinc', 'Zinc primer costs 99.', 'superseded'));
    assert.equal(read().ok, false);
    const r = read({ cloudOnly: away('zinc') });
    assert.deepEqual([/costs 10/.test(r.text), r.last_copy], [true, true], 'online-only: the copy, and it says it is one');
    const s = await ask(w, 'zinc primer', away('zinc'));
    assert.equal(s.hits[0].last_copy, true); assert.match(s.text, /last copy on this computer/);
  } finally { await gone(w); }
});
test('D1 re-check: an empty search looks for online-only notes once, not once per spoke', async () => {
  const spokes = Object.fromEntries(['a', 'b', 'c', 'd'].map((x) => [x, { folders: [x], policy: 'curated' }]));
  const w = shop({ spokes });
  try {
    for (const x of 'abcd') w.put(`${x}/n${x}.md`, NOTE(`n${x}`, 'Text.'));
    for (const x of 'abcd') engineReindex(w.cfg(), x, w.opts);
    let calls = 0; const none = await ask(w, 'parking', (_v, rels) => { calls++; return rels.filter((r) => r.startsWith('c/')); });
    assert.deepEqual([calls, none.hits.length], [1, 0]);
  } finally { await gone(w); }
});
test('E1 re-check: notes of a build that is still open are not called approved, and on a server a promoted staged draft is not either', async () => {
  const w = shop();
  try {
    assert.equal(w.cli(['draft', '--spoke', 'tips', '--type', 'tip', '--title', 'One'], 'Check the wear indicator first.').code, 0);
    w.cli(['draft', '--build', '--spoke', 'tips']);
    const { ownerItems, recordBuild } = await import('../../core/approvals.mjs');
    recordBuild(w.cfg(), ownerItems(w.cfg(), w.opts)[0], { id: os.userInfo().username, name: 'O' }, { nonce: 'n'.repeat(16) }, w.opts); // cut off before the build closed
    assert.deepEqual(pending(w.cfg(), w.opts).approved, []);
  } finally { w.done(); }
  const { approvalsInstall, tgRecord } = await import('./helpers.mjs'); const { checkConfig } = await import('../../core/config.mjs'); const { writeDraft } = await import('../../core/draft.mjs'); const { promote } = await import('../../core/promote.mjs');
  const s = approvalsInstall();
  try {
    const repo = path.join(s.home, 'clone'); fs.mkdirSync(repo);
    const g = (...a) => spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' }); g('init', '-q'); g('config', 'user.name', 'x'); g('config', 'user.email', 'x@example.com');
    s.cfg = checkConfig({ root: s.home, bind: '127.0.0.1', port: 1, readers: { r: { spokes: ['tips'] } }, spokes: { tips: { folders: ['70-Tips'], policy: 'curated' } }, harvest: { promote: { repo } }, approvals: { approvers: [{ channel: 'telegram', id: '7', name: 'Joe' }] } }, { mode: 'server' });
    const o = { ...s.opts, today: '2026-12-01' };
    const d = await writeDraft(s.cfg, { title: 'One', body: 'Check it.', type: 'tip', spoke: 'tips' }, o);
    const p = pending(s.cfg, o)[0];
    assert.equal(tgRecord(s.cfg, { id: d.id, sha: p.sha, spoke: 'tips', decision: 'approve', channel: 'telegram', approver_id: '7', receipt: { message_id: 1 } }, o).ok, true);
    assert.deepEqual(pending(s.cfg, o).approved, [d.id]);
    const r = promote(s.cfg, { apply: true, ...o });
    assert.equal(r.report.filter((x) => x.kind === 'promoted').length, 1, JSON.stringify(r));
    assert.deepEqual(pending(s.cfg, o).approved, []);
  } finally { s.done(); }
});
