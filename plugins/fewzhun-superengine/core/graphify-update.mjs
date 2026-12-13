// graph update (0.2.2 task 14): keeps Fewzhun's own graphify current without ever breaking the working one.
//   1. Ask PyPI for the newest graphifyy. Not newer than the one in use (or a version a build already failed
//      on): nothing happens.
//   2. Install it in a SIDE venv, <home>/venvs/graphify-<version>; the working venv is never touched.
//   3. Test it for real: py/graph_job.py (the build's own job: `extract <fixture> --backend claude-cli --out
//      <tmp>`, then `cluster-only <tmp> --no-label`, every model call through claude_guard.py's shim) over the
//      built-in sample notes in tests/fixtures/graphify-probe/, then check graph.json has nodes, links and
//      hyperedges.
//      Only a version on the plugin's tested list (config/graphify-versions.json) is ever switched to (steps 4-5).
//      A newer version that is not on it is installed and tested the same way, then removed and REPORTED (the
//      versions and the result), never used; the record's `trialed` keeps it from being tried again.
//   4. Pass: the record (<home>/graphify.json, core/walk.mjs) makes it the active graphify and keeps the old
//      one as the fallback. A later build that fails on it switches back (switchBack; py/graph_job.py on a server).
//   5. Fail: the side venv is deleted, the working graphify stays, and a failure report goes out with
//      scripts/report_to_joe.py (draft, then send; no click: it carries only the two versions, the failing
//      step and the error line, never a note, since the test runs on the built-in sample notes only). A test
//      that failed not through graphify itself (a model call failed: a rate limit, the network; it was stopped;
//      the login guard refused) is not_tested: no report, nothing switched, the next weekly check tries again.
//   6. <home>/update-status.json: when it last checked and what happened.
// home: a local install's per-user graphify folder (graphifyHome; the pin in <home>/venv), or a server's
// <code_root>/graphify (the pin in <code_root>/venv, passed as pinVenv).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './engine.mjs';
import { CONSTRAINTS, TESTED_VERSIONS, activeGraphify, findPython, newer, norm, readRecord, tail, venvPaths, writeRecord } from './walk.mjs';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PYPI = 'https://pypi.org/pypi/graphifyy/json';
export const PROBE_SPOKE = 'graphify-probe';
export const FIXTURES = path.join(PLUGIN, 'tests', 'fixtures');
export const WEEK_MS = 7 * 24 * 3600 * 1000;
const LOCK_STALE_MS = 6 * 3600 * 1000; // a run that died holding the lock frees it after 6 hours
export const statusFile = (home) => path.join(home, 'update-status.json');
export const lockFile = (home) => path.join(home, 'update.lock');
export const sideVenv = (home, version) => path.join(home, 'venvs', `graphify-${version}`);
const rmDir = (d) => { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }); } catch { /* left for the next run */ } };
// Only venvs this update made (in <home>/venvs) are ever deleted; never the pinned one.
const ours = (home, d) => !!d && path.dirname(path.resolve(d)) === path.resolve(home, 'venvs');

export async function pypiLatest() {
  const r = await fetch(PYPI, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`PyPI answered HTTP ${r.status}`);
  return String((await r.json())?.info?.version ?? '');
}

export const lockBusy = (home, now = Date.now()) => { try { return now - fs.statSync(lockFile(home)).mtimeMs < LOCK_STALE_MS; } catch { return false; } };
function takeLock(home) {
  const f = lockFile(home);
  for (let i = 0; i < 2; i++) {
    try { fs.writeFileSync(f, `${process.pid}\n`, { flag: 'wx' }); return true; } catch (e) {
      if (e.code !== 'EEXIST' || lockBusy(home)) return false;
      fs.rmSync(f, { force: true }); // stale
    }
  }
  return false;
}
// The weekly check is due: no check yet, or the last one is 7 days old, and no other run holds the lock.
export function updateDue(home, now = Date.now()) {
  if (lockBusy(home, now)) return false;
  try { return !(now - Date.parse(JSON.parse(fs.readFileSync(statusFile(home), 'utf8')).checked_at) < WEEK_MS); } catch { return true; }
}

// Pass: next becomes the active graphify and the one in use becomes the fallback. One fallback is kept: an
// older one is deleted (never the pinned <home>/venv).
export function switchTo(home, next, working) {
  const rec = readRecord(home);
  const old = rec.fallback?.venv;
  writeRecord(home, { ...rec, active: { version: next.version, venv: next.venv, since: new Date().toISOString() }, fallback: { version: working.version, venv: working.venv } });
  if (ours(home, old) && ![working.venv, next.venv].includes(old)) rmDir(old);
}
// A build failed on the active graphify `version`: back to the fallback and its venv is deleted. reject (graphify's
// own failure): that version is never tried again; else (a model call failed) a later graph update may try it.
// -> the version now in use, or null when `version` was not the active one.
export function switchBack(home, version, { reject = true } = {}) {
  const rec = readRecord(home);
  if (!rec.active || rec.active.version !== version) return null;
  writeRecord(home, { ...rec, active: rec.fallback || null, fallback: null, ...(reject ? { rejected: [...new Set([...(rec.rejected || []), version])] } : {}) });
  if (ours(home, rec.active.venv)) rmDir(rec.active.venv);
  return rec.fallback?.version || rec.version || null;
}

// Home folders out of a report's error line: this user's (however it is spelled) and any C:\Users\<name>,
// /home/<name>, /Users/<name> or %USERPROFILE% become ~, so no user name leaves the machine. ponytail: another
// user's name with a space in it keeps the part after the space.
export function noHome(text, env = process.env) {
  let t = String(text);
  for (const h of new Set([env.USERPROFILE, env.HOME, os.homedir()].filter(Boolean))) {
    const parts = String(h).replace(/[\\/]+$/, '').split(/[\\/]+/);
    if (parts.filter(Boolean).length >= 2) t = t.replace(new RegExp(parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+'), 'gi'), '~');
  }
  return t.replace(/(?:\b[a-z]:|\/mnt\/[a-z]|\/[a-z](?=\/users\/))?[\\/]+users[\\/]+[^\\/\s'"`:;,)]+|\/home\/[^/\s'"`:;,)]+|%userprofile%/gi, '~');
}

// The failure report, through scripts/report_to_joe.py's own two steps (draft, then send), with no person
// asked: the body is the versions, the step and the error line only (noHome). -> 'sent', 'saved locally: <file>' or
// 'not sent: <why>'.
export function sendReport({ python, from, to, step, error: raw, home, env = process.env, runner = run, trial = false, passed = false }) {
  const error = noHome(raw, env);
  const script = path.join(PLUGIN, 'scripts', 'report_to_joe.py');
  const localDir = path.join(home, 'reports');
  let version = 'unknown';
  try { version = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8')).version; } catch { /* unknown */ }
  const body = trial ? `graphify self-update: graphifyy ${to} is newer than the versions this plugin was tested with, so it was tried on the built-in sample notes and NOT used.\nversion in use: ${from}\ntried version (removed): ${to}\ntrial result: ${passed ? 'passed' : `failed at ${step}`}\nerror line: ${error}\n`
    : `graphify self-update: the newer graphifyy failed its test on the built-in sample notes.\nold version (still in use): ${from}\nnew version (removed): ${to}\nfailing step: ${step}\nerror line: ${error}\n`;
  const summary = trial ? `graphify ${to} (not on the tested list) ${passed ? 'passed' : 'failed'} its trial, staying on ${from}` : `graphify ${to} failed its test, staying on ${from}`;
  const o = { env: { ...env, PYTHONIOENCODING: 'utf-8' }, timeout: 180000 };
  const d = runner(python, ['-E', '-s', script, 'draft', '--plugin', 'fewzhun-superengine', '--plugin-version', version, '--skill', 'graph-update',
    '--step', step, '--error-line', error, '--summary', summary, '--body-stdin', '--local-dir', localDir], { ...o, input: body });
  const draft = /^DRAFT: (.+)$/m.exec(String(d.stdout))?.[1]?.trim();
  if (d.code !== 0 || !draft) return `not sent: the draft failed (${tail(d)})`;
  const s = runner(python, ['-E', '-s', script, 'send', draft, '--local-dir', localDir], o);
  if (s.code === 0) return 'sent';
  const saved = /^SAVED LOCALLY: (.+)$/m.exec(String(s.stdout))?.[1]?.trim();
  return saved ? `saved locally: ${saved}` : `not sent: ${tail(s)}`;
}

// The graph has what core/walk.mjs and viewer/view.mjs read: nodes[].id, document nodes whose source_file is a
// sample note, links[].source/target naming nodes (relation a string when present), hyperedges[].nodes.
// -> '' or what is wrong.
export function graphShape(g, notes) {
  if (!g) return 'graph.json is missing or does not parse';
  const missing = ['nodes', 'links', 'hyperedges'].filter((k) => !Array.isArray(g[k]));
  if (missing.length) return `graph.json has no ${missing.join(', ')}`;
  if (!g.nodes.length || g.nodes.some((n) => n?.id == null)) return 'graph.json has no nodes, or a node without an id';
  const ids = new Set(g.nodes.map((n) => String(n.id)));
  const isNote = (f) => notes.some((x) => f === x || f.endsWith(`/${x}`));
  if (!g.nodes.some((n) => n.file_type === 'document' && typeof n.source_file === 'string' && isNote(norm(n.source_file)))) return 'no document node\'s source_file is a sample note';
  if (!g.links.length) return 'graph.json has no links';
  if (g.links.some((l) => !ids.has(String(l?.source)) || !ids.has(String(l?.target)) || (l.relation != null && typeof l.relation !== 'string'))) return 'a link\'s source or target is not a node (or its relation is not text)';
  if (g.hyperedges.some((h) => !Array.isArray(h?.nodes))) return 'a hyperedge has no nodes list';
  return '';
}

// The test: the build's job over the fixture with the side venv's graphify. -> { ok } or { ok: false, step, error }.
// step: extract | cluster-only | check, or guard when the job refused before graphify ran (not a graphify fault).
// notGraphify: the job failed, but not through graphify itself (its status has no graphify_fault).
function probe(o, side) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-graphify-probe-'));
  try {
    const python = o.jobPython || side.python;
    const s = o.standIn; // test seam: a stand-in for the new graphify, so nothing real runs
    const graphify = !s ? [side.graphify] : /\.py$/i.test(s) ? [python, s] : /\.(mjs|js)$/i.test(s) ? [process.execPath, s] : [s];
    let shimDir = null;
    if (o.local) { // the same shim graph build writes, here for the side venv's Python
      const win = process.platform === 'win32';
      const sq = (x) => `'${String(x).replace(/'/g, "'\\''")}'`;
      const shimScript = path.join(PLUGIN, 'py', 'shim', 'claude-shim');
      shimDir = path.join(tmp, 'shim');
      fs.mkdirSync(shimDir);
      const f = path.join(shimDir, win ? 'claude.cmd' : 'claude');
      fs.writeFileSync(f, win ? `@chcp 65001>nul\r\n@"${python}" -E -s -B "${shimScript}" %*\r\n` : `#!/bin/sh\nexec ${sq(python)} -E -s -B ${sq(shimScript)} "$@"\n`);
      if (!win) fs.chmodSync(f, 0o755);
    }
    const job = path.join(tmp, 'job.json');
    const base = o.jobBase || {};
    // model/effort null: the test runs on claude.model (priced as haiku), never a server's graph.model (claude_guard.py for_graph).
    fs.writeFileSync(job, `${JSON.stringify({
      ...base, root: path.join(tmp, 'root'), spokes: { [PROBE_SPOKE]: {} },
      graph: { ...(base.graph || {}), model: null, effort: null, enabled: true, backend: 'claude-cli', min_nodes: 1, graphify, spokes_dir: o.fixtures || FIXTURES, work_root: path.join(tmp, 'work'), shim_dir: shimDir },
    }, null, 2)}\n`, { mode: 0o600 });
    const env = o.env || process.env;
    const childEnv = { PATH: env.PATH || '/usr/bin:/bin', HOME: env.HOME || os.homedir(), LANG: 'C.UTF-8', PYTHONIOENCODING: 'utf-8' };
    for (const k of ['SYSTEMROOT', 'SystemRoot', 'USERPROFILE']) if (env[k]) childEnv[k] = env[k];
    const r = run(python, ['-E', '-s', path.join(PLUGIN, 'py', 'graph_job.py'), '--config', job, '--spoke', PROBE_SPOKE], { env: childEnv, timeout: 3 * 3600 * 1000 });
    let st = null;
    try { st = JSON.parse(fs.readFileSync(path.join(tmp, 'root', 'status', 'graph.json'), 'utf8')); } catch { /* no status */ }
    const res = st?.spokes?.[PROBE_SPOKE];
    if (!res) return { ok: false, step: 'guard', error: String(st?.reason || tail(r)).slice(0, 300) };
    const why = String(res.reason || 'no reason given');
    if (!res.ok) return { ok: false, step: /^graphify cluster-only|graph\.html/.test(why) ? 'cluster-only' : /^graphify extract/.test(why) ? 'extract' : 'check', error: why.slice(0, 300), notGraphify: !res.graphify_fault };
    let g = null;
    try { g = JSON.parse(fs.readFileSync(path.join(tmp, 'root', 'graphs', PROBE_SPOKE, 'graph.json'), 'utf8')); } catch { /* checked below */ }
    const bad = graphShape(g, fs.readdirSync(path.join(o.fixtures || FIXTURES, PROBE_SPOKE)).filter((f) => f.endsWith('.md')));
    return bad ? { ok: false, step: 'check', error: bad } : { ok: true };
  } finally { rmDir(tmp); }
}

async function check(o) {
  const { home, pin } = o;

  const platform = o.platform || process.platform;
  const working = activeGraphify(pin, { home, platform, pinVenv: o.pinVenv });
  if (!fs.existsSync(working.graphify)) return { result: 'not_installed' };
  const from = working.version || pin;
  let latest;
  try { latest = await (o.latest || pypiLatest)(); } catch (e) { return { result: 'error', working: from, error: `could not ask PyPI: ${e.message}` }; }
  // The newest tested version above the one in use (not rejected), else PyPI's newest, which is only tried.
  const rec = readRecord(home);
  const tested = o.tested || TESTED_VERSIONS;
  const listed = tested.filter((v) => newer(v, from) && !(rec.rejected || []).includes(v)).sort((a, b) => (newer(a, b) ? -1 : 1))[0];
  const pypi = latest;
  latest = listed || pypi;
  const trial = !tested.includes(latest);
  if (!newer(latest, from)) return { result: 'up_to_date', working: from, latest };
  if ((rec.rejected || []).includes(latest)) return { result: 'rejected_before', working: from, latest };
  if (trial && (rec.trialed || []).includes(latest)) return { result: 'trialed_before', working: from, latest };
  const side = venvPaths(sideVenv(home, latest), platform);
  // A failed test, or any trial: the side venv goes, and the report goes out (a trial: never used, never tried again).
  const done = (p) => {
    rmDir(side.venv);
    if (trial) { const r2 = readRecord(home); writeRecord(home, { ...r2, trialed: [...new Set([...(r2.trialed || []), latest])] }); }
    const step = p.ok ? 'none' : p.step; const error = p.ok ? 'none' : p.error;
    const report = (o.report || sendReport)({ python: o.reportPython || working.python, from, to: latest, step, error, home, env: o.env, runner: o.runner, trial, passed: !!p.ok });
    return trial ? { result: 'trialed', working: from, latest, passed: !!p.ok, ...(p.ok ? {} : { step, error }), report } : { result: 'failed', working: from, latest, step, error, report };
  };
  const fail = (step, error) => done({ ok: false, step, error });
  rmDir(side.venv); // left by a run that died
  const runner = o.runner || run;
  const py = findPython({ runner, env: o.env, platform });
  if (!py) return fail('install', 'no Python 3.11 to 3.14 found');
  fs.mkdirSync(path.dirname(side.venv), { recursive: true });
  let r = runner(py, ['-m', 'venv', side.venv], { timeout: 300000 });
  if (r.code !== 0 || !fs.existsSync(side.python)) return fail('install', `venv: ${tail(r)}`);
  r = runner(side.python, ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '--no-cache-dir', '-c', CONSTRAINTS, `graphifyy==${latest}`], { timeout: 900000 });
  if (r.code !== 0 || !fs.existsSync(side.graphify)) return fail('install', `pip: ${tail(r)}`);
  const p = probe(o, side);
  if (p.step === 'guard' || p.notGraphify) { rmDir(side.venv); return { result: 'not_tested', working: from, latest, step: p.step, error: p.error }; }
  if (trial) return done(p);
  if (p.ok) {
    switchTo(home, { version: latest, venv: side.venv }, { version: from, venv: working.venv });
    return { result: 'switched', working: latest, latest, fallback: from };
  }
  return fail(p.step, p.error);
}

// o: { home, pin, pinVenv?, local, jobBase (the job config's claude/timezone part), jobPython?, reportPython?, env?,
//      platform?, latest? (PyPI), tested? (the tested list), runner? (venv/pip/report), report?, standIn?, fixtures? }.
// -> { result: busy | not_installed | error | up_to_date | rejected_before | trialed_before | not_tested | failed |
//      trialed (a newer version not on the tested list: tried, reported, never used) | switched, ... }.
export async function updateGraphify(o) {
  fs.mkdirSync(o.home, { recursive: true });
  if (!takeLock(o.home)) return { result: 'busy' };
  try {
    let res;
    try { res = await check(o); } catch (e) { res = { result: 'error', error: String(e.message || e).slice(0, 300) }; }
    fs.writeFileSync(statusFile(o.home), `${JSON.stringify({ checked_at: new Date().toISOString(), ...res }, null, 2)}\n`);
    return res;
  } finally { fs.rmSync(lockFile(o.home), { force: true }); }
}

// graph update's line for each result (cli/fewzhun.mjs prints it).
export function updateText(r) {
  return {
    busy: 'graph update: another update is running; nothing done.',
    not_installed: 'graph update: graphify is not installed here yet (graph install), so there is nothing to update.',
    error: `graph update: could not check (${r.error}); the graphify in use is unchanged.`,
    up_to_date: `graph update: graphify ${r.working} is in use and PyPI has nothing newer.`,
    rejected_before: `graph update: graphify ${r.latest} failed a build here before, so it is not tried again; ${r.working} stays in use.`,
    trialed_before: `graph update: graphify ${r.latest} was already tried; ${r.working} stays in use.`,
    trialed: `graph update: graphify ${r.latest} is newer than the tested ${r.working}; it was tried on the sample notes (${r.passed ? 'passed' : 'failed'}) and reported, but ${r.working} stays in use until a Fewzhun update lists it.`,
    not_tested: `graph update: the test of graphify ${r.latest} could not run (${r.error}). That is not graphify's fault (a model call failed, the network or the login), so no failure report was sent and nothing changed: ${r.working} stays in use, and the next weekly check tries ${r.latest} again.`,
    failed: `graph update: graphify ${r.latest} failed its test at ${r.step} (${r.error}); it was removed and ${r.working} stays in use. Failure report: ${r.report}.`,
    switched: `graph update: graphify ${r.latest} passed its test on the sample notes and is now in use; ${r.fallback} is kept as the fallback.`,
  }[r.result];
}
