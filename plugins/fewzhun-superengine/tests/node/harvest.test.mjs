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
import { harvestLocal } from '../../core/harvest.mjs';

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
