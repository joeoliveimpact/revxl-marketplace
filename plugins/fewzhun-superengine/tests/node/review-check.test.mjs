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
