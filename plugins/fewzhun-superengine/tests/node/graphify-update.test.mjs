// Self-updating graphify (0.2.2 task 14): graph update finds a newer graphifyy, installs it in a side venv,
// tests it with the graph job on the built-in sample notes, and switches only when it passes; a later build
// that fails on it switches back; a failed test deletes the side venv and sends a report with no note text.
// The SessionStart hook starts it at most weekly, under a lock, and is silent. Stand-ins only: no PyPI, no
// pip, no real graphify and no model (a fake runner, stand-in graphify scripts and a stand-in claude).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { PLUGIN } from './helpers.mjs';
import { CONSTRAINTS, TESTED_VERSIONS, activeGraphify, findPython, graphifyHome, graphifyPaths, installGraphify, readRecord, venvPaths, writeRecord } from '../../core/walk.mjs';
import { FIXTURES, PROBE_SPOKE, graphShape, lockFile, sendReport, sideVenv, statusFile, updateGraphify, updateText } from '../../core/graphify-update.mjs';

const WIN = process.platform === 'win32';
const CLI = path.join(PLUGIN, 'cli', 'fewzhun.mjs');
const HOOK = path.join(PLUGIN, 'hooks', 'graphify-update.mjs');
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const put = (root, rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
let home; let PY; let claude; let limited; const made = [];
const STAND_IN = (mode) => `import json, os, shutil, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__))
a = sys.argv[1:]
with open(os.path.join(here, "graphify-calls.jsonl"), "a") as f:
    f.write(json.dumps(a) + "\\n")
if a[0] == "cluster-only":
    open(os.path.join(a[1], "graphify-out", "graph.html"), "w").write("<html>graph</html>")
    sys.exit(0)
if "${mode}" == "fail":
    print("error: the stand-in graphify broke on purpose")
    sys.exit(1)
src, out = a[1], os.path.join(a[a.index("--out") + 1], "graphify-out")
claude = shutil.which("claude.cmd") if os.name == "nt" else shutil.which("claude")
p = subprocess.run([claude, "-p", "--output-format", "json", "--no-session-persistence"], input="NOTE", capture_output=True, text=True)
if p.returncode:
    print("claude failed")
    sys.exit(1)
files = sorted(os.path.relpath(os.path.join(b, n), src) for b, d, ns in os.walk(src) for n in ns)
g = {"nodes": [{"id": f, "file_type": "document", "source_file": f} for f in files], "links": [{"source": files[0], "target": files[1], "relation": "related"}]}
if "${mode}" == "pass":
    g["hyperedges"] = []
json.dump(g, open(os.path.join(out, "graph.json"), "w"))
`;

before(() => {
  home = tmp('fz-gu-home-'); made.push(home);
  PY = execFileSync(WIN ? 'python' : 'python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).trim();
  put(home, 'fake_claude.py', `import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
json.dump(sys.argv[1:], open(os.path.join(here, "claude-argv.json"), "w"))
sys.stdin.read()
print(json.dumps({"type": "system", "subtype": "init", "tools": [], "mcp_servers": [], "model": "claude-haiku-4-5", "apiKeySource": "none"}))
print(json.dumps({"type": "result", "subtype": "success", "is_error": False, "result": "{}", "modelUsage": {"claude-haiku-4-5": {}}}))
`);
  put(home, 'fake_claude_limit.py', `import json, sys
sys.stdin.read()
print(json.dumps({"type": "system", "subtype": "init", "tools": [], "mcp_servers": [], "model": "claude-haiku-4-5", "apiKeySource": "none"}))
print(json.dumps({"type": "result", "subtype": "error", "is_error": True, "result": "rate limit reached"}))
`);
  limited = WIN ? put(home, 'bin2/claude.cmd', `@"${PY}" "${path.join(home, 'fake_claude_limit.py')}" %*\r\n`)
    : put(home, 'bin2/claude', `#!/bin/sh\nexec "${PY}" "${path.join(home, 'fake_claude_limit.py')}" "$@"\n`);
  if (!WIN) fs.chmodSync(limited, 0o755);
  claude = WIN ? put(home, 'bin/claude.cmd', `@"${PY}" "${path.join(home, 'fake_claude.py')}" %*\r\n`)
    : put(home, 'bin/claude', `#!/bin/sh\nexec "${PY}" "${path.join(home, 'fake_claude.py')}" "$@"\n`);
  if (!WIN) fs.chmodSync(claude, 0o755);
  for (const m of ['pass', 'fail', 'nohyper']) put(home, `graphify-${m}.py`, STAND_IN(m));
});
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

// A local install with the pinned 0.9.112 "installed" (its graphify file exists) in a fresh data folder.
function install() {
  const data = tmp('fz-gu-data-'); made.push(data);
  const opts = { env: { LOCALAPPDATA: data, XDG_DATA_HOME: data } };
  const g = graphifyHome(opts);
  put(g, path.relative(g, graphifyPaths(g).graphify), '');
  writeRecord(g, { version: '0.9.112', installed_at: '2026-12-01T00:00:00.000Z' });
  return { data, opts, g };
}
// venv / pip / report_to_joe.py stand-ins; every call is logged.
function fakeRunner(calls, { draft = 'C:/drafts/d.json', sendCode = 0 } = {}) {
  return (cmd, args, o = {}) => {
    calls.push({ cmd, args, input: o.input });
    if (args.at(-2) === '-c') return { code: 0, stdout: `${PY}\n`, stderr: '' };
    if (args[0] === '-m' && args[1] === 'venv') put(args[2], path.relative(args[2], venvPaths(args[2]).python), '');
    if (args[0] === '-m' && args[1] === 'pip') put(path.dirname(cmd), WIN ? 'graphify.exe' : 'graphify', '');
    if (String(args[2]).endsWith('report_to_joe.py')) return args[3] === 'draft' ? { code: 0, stdout: `DRAFT: ${draft}\n----- PREVIEW -----\n`, stderr: '' } : { code: sendCode, stdout: sendCode ? 'SAVED LOCALLY: /r/x.md\n' : 'SENT: x.md\n', stderr: '' };
    return { code: 0, stdout: '', stderr: '' };
  };
}
const jobBase = () => ({ timezone: 'UTC', claude: { local: true, bin: claude, model: 'haiku', retries: 1, retry_minutes: 0,
  env: Object.fromEntries(Object.entries({ PATH: process.env.PATH, SYSTEMROOT: process.env.SystemRoot, COMSPEC: process.env.ComSpec, PATHEXT: process.env.PATHEXT, HOME: home, USERPROFILE: home }).filter(([, v]) => v)) } });
const env = () => Object.fromEntries(Object.entries({ PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home }).filter(([, v]) => v));
const update = (g, calls, mode, latest, extra = {}) => updateGraphify({ home: g, pin: '0.9.112', local: true, jobBase: jobBase(), jobPython: PY, env: env(),
  standIn: path.join(home, `graphify-${mode}.py`), latest: async () => latest, runner: fakeRunner(calls, extra.runner), tested: ['0.9.112', latest], ...extra });
const graphifyCalls = () => { const f = path.join(home, 'graphify-calls.jsonl'); const l = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map((x) => JSON.parse(x)) : []; fs.rmSync(f, { force: true }); return l; };

test('newer version, test passes: installed in a side venv, tested with the job (extract + cluster-only --no-label through the guard shim) on the sample notes, switched to; the old one kept as the fallback and never downgraded', async () => {
  const { g, opts } = install();
  graphifyCalls();
  const calls = [];
  const r = await update(g, calls, 'pass', '0.9.113');
  assert.equal(r.result, 'switched', JSON.stringify(r));
  const side = sideVenv(g, '0.9.113');
  assert.deepEqual(calls.filter((c) => c.args[0] === '-m').map((c) => c.args.slice(0, 2).concat(c.args.at(-1))), [['-m', 'venv', side], ['-m', 'pip', 'graphifyy==0.9.113']], 'a side venv, never the working one');
  assert.deepEqual(calls.find((c) => c.args[1] === 'pip').args.slice(-3), ['-c', CONSTRAINTS, 'graphifyy==0.9.113'], 'pip installs with the tested constraints');
  const gc = graphifyCalls();
  assert.deepEqual(gc.map((a) => [a[0], ...a.slice(2)]).map((a) => a.filter((x) => !path.isAbsolute(x))), [['extract', '--backend', 'claude-cli', '--out'], ['cluster-only', '--no-label']]);
  assert.match(gc[0][1].replace(/\\/g, '/'), new RegExp(`/${PROBE_SPOKE}/notes$`), 'extract ran on the staged sample notes');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'claude-argv.json'), 'utf8')).slice(0, 3), ['-p', '--model', 'haiku'], 'the model call went through the guard\'s shim');
  const rec = readRecord(g);
  assert.deepEqual([rec.version, rec.active.version, rec.active.venv, rec.fallback], ['0.9.112', '0.9.113', side, { version: '0.9.112', venv: graphifyPaths(g).venv }]);
  assert.ok(fs.existsSync(graphifyPaths(g).graphify), 'the old venv is kept');
  assert.equal(activeGraphify('0.9.112', opts).graphify, venvPaths(side).graphify, 'builds and graph questions use the new one');
  const pip = [];
  const again = installGraphify('0.9.112', { ...opts, runner: (c, a) => { pip.push(a); return { code: 0, stdout: '', stderr: '' }; } });
  assert.deepEqual([again.version, again.reused, pip.length], ['0.9.113', true, 0], 'graph install never downgrades to the pin');
  const st = JSON.parse(fs.readFileSync(statusFile(g), 'utf8'));
  assert.equal(st.result, 'switched');
  assert.ok(Date.now() - Date.parse(st.checked_at) < 60000);
  assert.ok(!fs.existsSync(lockFile(g)), 'the lock is released');
});

test('newer version, test fails: the side venv is deleted, the working version stays, and the report is sent with only the versions, the step and the error line (no note text)', async () => {
  const { g } = install();
  graphifyCalls();
  const calls = [];
  const r = await update(g, calls, 'fail', '0.9.113');
  assert.deepEqual([r.result, r.step, r.report], ['failed', 'extract', 'sent'], JSON.stringify(r));
  assert.match(r.error, /the stand-in graphify broke on purpose/);
  assert.ok(!fs.existsSync(sideVenv(g, '0.9.113')), 'side venv deleted');
  assert.equal(readRecord(g).active, undefined, 'working version unchanged');
  assert.equal(activeGraphify('0.9.112', { home: g }).graphify, graphifyPaths(g).graphify);
  const rep = calls.filter((c) => String(c.args[2]).endsWith('report_to_joe.py'));
  assert.deepEqual(rep.map((c) => c.args[3]), ['draft', 'send'], 'draft then send, nobody asked');
  const d = rep[0].args;
  const flag = (k) => d[d.indexOf(k) + 1];
  assert.deepEqual([flag('--plugin'), flag('--skill'), flag('--step')], ['fewzhun-superengine', 'graph-update', 'extract']);
  assert.match(flag('--error-line'), /broke on purpose/);
  assert.match(rep[0].input, /old version \(still in use\): 0\.9\.112\nnew version \(removed\): 0\.9\.113\nfailing step: extract\nerror line: /);
  assert.equal(rep[1].args[4], 'C:/drafts/d.json');
  const payload = `${d.join('\n')}\n${rep[0].input}`;
  for (const f of fs.readdirSync(path.join(FIXTURES, PROBE_SPOKE))) {
    const body = fs.readFileSync(path.join(FIXTURES, PROBE_SPOKE, f), 'utf8').split('---').pop();
    for (const line of body.split('\n').filter((l) => l.trim())) assert.ok(!payload.includes(line.trim()), 'no note line is in the report');
    for (const w of body.match(/[A-Za-z]{8,}/g)) assert.ok(!payload.includes(w), `note word "${w}" is not in the report`);
  }
  assert.equal(JSON.parse(fs.readFileSync(statusFile(g), 'utf8')).result, 'failed');

  // a graph.json without hyperedges fails at the check step
  const c2 = [];
  const r2 = await update(g, c2, 'nohyper', '0.9.113', { report: () => 'stub' });
  assert.deepEqual([r2.result, r2.step, r2.error], ['failed', 'check', 'graph.json has no hyperedges']);
});

test('newer version whose test could not run, not through graphify itself (a rate limit on the model call): no report, nothing switched, the working version stays, tried again next week', async () => {
  const { g } = install();
  graphifyCalls();
  const calls = [];
  const r = await update(g, calls, 'pass', '0.9.113', { jobBase: { ...jobBase(), claude: { ...jobBase().claude, bin: limited } }, report: () => assert.fail('no report') });
  assert.deepEqual([r.result, r.working, r.latest, r.step], ['not_tested', '0.9.112', '0.9.113', 'extract'], JSON.stringify(r));
  assert.match(r.error, /^graphify extract exited 1/);
  assert.equal(graphifyCalls().length, 1, 'the test ran graphify (extract), which failed on its model call');
  assert.ok(!fs.existsSync(sideVenv(g, '0.9.113')), 'side venv deleted');
  const rec = readRecord(g);
  assert.deepEqual([rec.active, rec.rejected], [undefined, undefined], 'nothing switched, the version not rejected');
  assert.equal(activeGraphify('0.9.112', { home: g }).graphify, graphifyPaths(g).graphify);
  assert.ok(!calls.some((c) => String(c.args[2]).endsWith('report_to_joe.py')), 'no report');
  assert.equal(JSON.parse(fs.readFileSync(statusFile(g), 'utf8')).result, 'not_tested');
});

test('premortem 1a: a newer version NOT on the tested list is installed in a side venv, tested, removed and reported (versions + result), never switched to, and not tried again', async () => {
  assert.deepEqual(TESTED_VERSIONS, ['0.9.112'], 'the shipped tested list');
  for (const [mode, passed] of [['pass', true], ['fail', false]]) {
    const { g, opts } = install();
    graphifyCalls();
    const calls = [];
    const reports = [];
    const r = await update(g, calls, mode, '0.9.128', { tested: ['0.9.112'], report: (a) => { reports.push(a); return 'sent'; } });
    assert.deepEqual([r.result, r.passed, r.working, r.latest], ['trialed', passed, '0.9.112', '0.9.128'], JSON.stringify(r));
    assert.ok(graphifyCalls().length >= 1, 'the trial ran the job');
    assert.ok(!fs.existsSync(sideVenv(g, '0.9.128')), 'side venv removed');
    const rec = readRecord(g);
    assert.deepEqual([rec.active, rec.trialed], [undefined, ['0.9.128']], 'never switched to');
    assert.equal(activeGraphify('0.9.112', opts).graphify, graphifyPaths(g).graphify);
    assert.deepEqual(reports.map((x) => [x.from, x.to, x.trial, x.passed]), [['0.9.112', '0.9.128', true, passed]]);
    const again = await update(g, [], mode, '0.9.128', { tested: ['0.9.112'], report: () => assert.fail('no second report') });
    assert.equal(again.result, 'trialed_before');
  }
  // the report body says it was not used
  const calls = [];
  sendReport({ python: PY, from: '0.9.112', to: '0.9.128', step: 'none', error: 'none', home, trial: true, passed: true, runner: fakeRunner(calls) });
  assert.match(calls[0].input, /NOT used\.\nversion in use: 0\.9\.112\ntried version \(removed\): 0\.9\.128\ntrial result: passed/);
  // a tested version above the one in use is switched to even when PyPI has a newer, untested one
  const { g } = install();
  const r = await update(g, [], 'pass', '0.9.128', { tested: ['0.9.112', '0.9.115'] });
  assert.deepEqual([r.result, r.latest, readRecord(g).active.version], ['switched', '0.9.115', '0.9.115']);
});

test('the constraints pin networkx and numpy for Python 3.11 too (their newest versions need 3.12)', () => {
  const lines = fs.readFileSync(CONSTRAINTS, 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
  const pins = (v) => Object.fromEntries(lines.filter((l) => !l.includes(';') || l.includes(v === '3.11' ? 'python_version < "3.12"' : 'python_version >= "3.12"')).map((l) => l.split(';')[0].trim().split('==')));
  assert.deepEqual([pins('3.11').networkx, pins('3.11').numpy, pins('3.13').networkx, pins('3.13').numpy], ['3.6.1', '2.4.6', '3.7', '2.5.5']);
  assert.deepEqual(Object.keys(pins('3.11')), Object.keys(pins('3.13')), 'the same packages pinned for both');
});

test('graph update prints a plain line for a trial and for a version already tried', () => {
  for (const passed of [true, false]) {
    assert.equal(updateText({ result: 'trialed', working: '0.9.112', latest: '0.9.128', passed }),
      `graph update: graphify 0.9.128 is newer than the tested 0.9.112; it was tried on the sample notes (${passed ? 'passed' : 'failed'}) and reported, but 0.9.112 stays in use until a Fewzhun update lists it.`);
  }
  // through the command line: a version already tried
  const { data, g } = install();
  writeRecord(g, { ...readRecord(g), trialed: ['0.9.128'] });
  const ws = tmp('fz-gu-tried-'); made.push(ws);
  put(ws, '.claude/revxl/fewzhun.json', `${JSON.stringify({ install_id: 'gu-tried-0001', spokes: { tips: { folders: ['70-Tips'], policy: 'curated' } } }, null, 2)}\n`);
  const e = { ...env(), LOCALAPPDATA: data, XDG_DATA_HOME: data, TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR, FEWZHUN_PYPI_LATEST: '0.9.128', FEWZHUN_CLAUDE: claude };
  for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
  const out = execFileSync(process.execPath, [CLI, 'graph', 'update'], { cwd: ws, env: e, encoding: 'utf8', windowsHide: true });
  assert.equal(out, 'graph update: graphify 0.9.128 was already tried; 0.9.112 stays in use.\n');
});

test('premortem 1b: the switch test checks the fields walk.mjs and view.mjs read', () => {
  const notes = ['a.md', 'b.md'];
  const ok = { nodes: [{ id: 'a', file_type: 'document', source_file: 'x/a.md' }, { id: 'c', file_type: 'concept', label: 'C' }], links: [{ source: 'a', target: 'c', relation: 'mentions' }], hyperedges: [{ id: 'h', nodes: ['a', 'c'] }] };
  assert.equal(graphShape(ok, notes), '');
  const bad = (patch) => graphShape({ ...structuredClone(ok), ...patch }, notes);
  assert.equal(graphShape(null, notes), 'graph.json is missing or does not parse');
  assert.equal(bad({ hyperedges: undefined }), 'graph.json has no hyperedges');
  assert.match(bad({ nodes: [{ file_type: 'document', source_file: 'a.md' }] }), /without an id/);
  assert.match(bad({ nodes: [{ id: 'a', file_type: 'document', source_file: 'zzz.md' }, { id: 'c' }] }), /source_file is a sample note/);
  assert.match(bad({ links: [] }), /no links/);
  assert.match(bad({ links: [{ source: 'a', target: 'gone' }] }), /not a node/);
  assert.match(bad({ links: [{ source: 'a', target: 'c', relation: 3 }] }), /not a node \(or its relation/);
  assert.match(bad({ hyperedges: [{ id: 'h' }] }), /hyperedge has no nodes/);
});

test('premortem 1c: the constraints file pins every dependency of the tested venv, but never graphifyy itself', () => {
  const lines = fs.readFileSync(CONSTRAINTS, 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
  assert.ok(lines.length > 20 && lines.every((l) => /^[A-Za-z0-9_.-]+==[\w.]+(?: ; python_version (?:<|>=) "3\.12")?$/.test(l)), lines.join(' '));
  assert.ok(!lines.some((l) => /^graphifyy==/i.test(l)), 'graphifyy is pinned by graph install / update, not the constraints');
  assert.ok(lines.some((l) => /^networkx==/.test(l)));
});

test('premortem 1d: the server update unit may write only <code_root>/graphify and the login home; the installer pins with the constraints', () => {
  const unit = fs.readFileSync(path.join(PLUGIN, 'systemd', 'fewzhun-graphify-update.service'), 'utf8');
  assert.match(unit, /^ReadWritePaths=@CODE_ROOT@\/graphify @CLAUDE_HOME@\r?$/m);
  assert.match(unit, /^ReadOnlyPaths=-@CODE_ROOT@\/app -@CODE_ROOT@\/venv\r?$/m);
  assert.match(unit, /^ProtectSystem=strict\r?$/m);
  const sh = fs.readFileSync(path.join(PLUGIN, 'cli', 'install.sh'), 'utf8');
  assert.match(sh, /pip install --quiet --disable-pip-version-check -c '\$CODE_ROOT\/app\/config\/graphify-constraints\.txt' 'graphifyy==\$GRAPHIFY_VERSION'/);
});

test('premortem 6: findPython skips the Store alias (WindowsApps), prefers 3.11 to 3.13 and takes a 3.14 only when nothing else is found', () => {
  const answers = (list) => { let i = 0; return () => { const a = list[i++]; return a ? { code: 0, stdout: a } : { code: 1, stdout: '' }; }; };
  const store = 'C:\\Users\\x\\AppData\\Local\\Microsoft\\WindowsApps\\PythonSoftwareFoundation.Python.3.12_qbz\\python.exe\t12\n';
  const p314 = 'C:\\Python314\\python.exe\t14\n';
  const p312 = 'C:\\Python312\\python.exe\t12\n';
  const env = { LOCALAPPDATA: 'C:\\L' };
  assert.equal(findPython({ runner: answers([store, p314, p312]), env, platform: 'win32' }), 'C:\\Python312\\python.exe');
  assert.equal(findPython({ runner: answers([p314, store]), env, platform: 'win32' }), 'C:\\Python314\\python.exe');
  assert.equal(findPython({ runner: answers([store]), env, platform: 'win32' }), null);
  assert.equal(findPython({ runner: answers(['/usr/bin/python3.13\t13\n']), platform: 'linux' }), '/usr/bin/python3.13');
});

test('the failure report names no user: home folders in the error line (this user\'s however spelled, C:\\Users\\<name>, /home/<name>, /Users/<name>, %USERPROFILE%) go out as ~', () => {
  const calls = [];
  const me = 'C:\\Users\\Sam Owner';
  const error = `graphify extract exited 1: ${me}\\AppData\\Local\\fewzhun\\x.py; C:/Users/Sam Owner/y.py /home/kimq/z /Users/leeq/w C:\\Users\\maxq\\v /c/Users/annq/u %USERPROFILE%\\t`;
  sendReport({ python: PY, from: '0.9.112', to: '0.9.113', step: 'extract', error, home, env: { USERPROFILE: me, HOME: me }, runner: fakeRunner(calls) });
  const d = calls[0].args;
  const payload = `${d.join('\n')}\n${calls[0].input}`;
  for (const n of ['Sam', 'Owner', 'kimq', 'leeq', 'maxq', 'annq', 'USERPROFILE']) assert.ok(!payload.includes(n), `${n} is in the report`);
  assert.equal(d[d.indexOf('--error-line') + 1], 'graphify extract exited 1: ~\\AppData\\Local\\fewzhun\\x.py; ~/y.py ~/z ~/w ~\\v ~/u ~\\t');
  assert.match(calls[0].input, /error line: graphify extract exited 1: ~\\AppData/);
});

test('no newer version on PyPI (or one a build already failed on): nothing is installed or run', async () => {
  const { g } = install();
  graphifyCalls();
  for (const [latest, result, rejected] of [['0.9.112', 'up_to_date'], ['0.9.111', 'up_to_date'], ['0.9.113', 'rejected_before', ['0.9.113']]]) {
    if (rejected) writeRecord(g, { ...readRecord(g), rejected });
    const calls = [];
    const r = await update(g, calls, 'pass', latest, { report: () => assert.fail('no report') });
    assert.equal(r.result, result);
    assert.deepEqual([calls.length, graphifyCalls().length, fs.existsSync(path.join(g, 'venvs'))], [0, 0, false]);
    assert.equal(JSON.parse(fs.readFileSync(statusFile(g), 'utf8')).result, result);
  }
  // not installed: nothing at all
  const empty = tmp('fz-gu-empty-'); made.push(empty);
  assert.equal((await update(empty, [], 'pass', '0.9.113')).result, 'not_installed');
  // the lock held by another run: busy, nothing written
  fs.writeFileSync(lockFile(g), 'other\n');
  fs.rmSync(statusFile(g));
  assert.equal((await update(g, [], 'pass', '0.9.113')).result, 'busy');
  assert.ok(!fs.existsSync(statusFile(g)) && fs.existsSync(lockFile(g)));
});

test('graph build that fails on the newer graphify switches back to the fallback, says so, and never uses that version again', async () => {
  const { data, g } = install();
  const ws = tmp('fz-gu-ws-'); made.push(ws);
  put(ws, '.claude/revxl/fewzhun.json', `${JSON.stringify({ install_id: 'gu-test-0001', spokes: { tips: { folders: ['70-Tips'], policy: 'curated' } } }, null, 2)}\n`);
  put(ws, '70-Tips/a.md', '---\ntitle: rotor runout\nstatus: active\n---\nrotor runout\n');
  const side = sideVenv(g, '0.9.113');
  put(side, path.relative(side, venvPaths(side).graphify), '');
  writeRecord(g, { ...readRecord(g), active: { version: '0.9.113', venv: side, since: '2026-12-02T00:00:00.000Z' }, fallback: { version: '0.9.112', venv: graphifyPaths(g).venv } });
  const e = { ...env(), LOCALAPPDATA: data, XDG_DATA_HOME: data, TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR, ComSpec: process.env.ComSpec,
    FEWZHUN_CLAUDE: claude, FEWZHUN_GRAPHIFY: path.join(home, 'graphify-fail.py'), FEWZHUN_PYTHON: PY };
  for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
  const r = await new Promise((resolve) => {
    execFile(process.execPath, [CLI, 'graph', 'build', 'tips', '--yes'], { cwd: ws, env: e, encoding: 'utf8', timeout: 120000, windowsHide: true }, (err, out, er) => resolve({ code: err ? err.code : 0, out, er }));
  });
  assert.equal(r.code, 1, r.er);
  assert.match(r.out, /The graph of tips was not built: graphify extract exited 1/);
  assert.match(r.out, /This build used the newer graphify 0\.9\.113, so Fewzhun switched back to graphify 0\.9\.112 and will not use 0\.9\.113 again\. Run the build again\./);
  const rec = readRecord(g);
  assert.deepEqual([rec.active, rec.fallback, rec.rejected], [{ version: '0.9.112', venv: graphifyPaths(g).venv }, null, ['0.9.113']]);
  assert.ok(!fs.existsSync(side), 'the failed venv is deleted');
  assert.equal(activeGraphify('0.9.112', { home: g }).graphify, graphifyPaths(g).graphify);
});

test('graph build on the newer graphify that fails through a model call (a rate limit), not graphify itself: switched back for now, the version not rejected', async () => {
  const { data, g } = install();
  const ws = tmp('fz-gu-ws-'); made.push(ws);
  put(ws, '.claude/revxl/fewzhun.json', `${JSON.stringify({ install_id: 'gu-test-0002', spokes: { tips: { folders: ['70-Tips'], policy: 'curated' } } }, null, 2)}\n`);
  put(ws, '70-Tips/a.md', '---\ntitle: rotor runout\nstatus: active\n---\nrotor runout\n');
  const side = sideVenv(g, '0.9.113');
  put(side, path.relative(side, venvPaths(side).graphify), '');
  writeRecord(g, { ...readRecord(g), active: { version: '0.9.113', venv: side, since: '2026-12-02T00:00:00.000Z' }, fallback: { version: '0.9.112', venv: graphifyPaths(g).venv } });
  const e = { ...env(), LOCALAPPDATA: data, XDG_DATA_HOME: data, TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR, ComSpec: process.env.ComSpec,
    FEWZHUN_CLAUDE: limited, FEWZHUN_GRAPHIFY: path.join(home, 'graphify-pass.py'), FEWZHUN_PYTHON: PY };
  for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
  const r = await new Promise((resolve) => {
    execFile(process.execPath, [CLI, 'graph', 'build', 'tips', '--yes'], { cwd: ws, env: e, encoding: 'utf8', timeout: 120000, windowsHide: true }, (err, out, er) => resolve({ code: err ? err.code : 0, out, er }));
  });
  assert.equal(r.code, 1, r.er);
  assert.match(r.out, /The graph of tips was not built: graphify extract exited 1/);
  assert.match(r.out, /This build used the newer graphify 0\.9\.113 and failed, not through graphify itself \(a model call failed or the run was stopped\), so Fewzhun switched back to graphify 0\.9\.112 for now; a later graph update may try 0\.9\.113 again\./);
  const rec = readRecord(g);
  assert.deepEqual([rec.active, rec.fallback, rec.rejected], [{ version: '0.9.112', venv: graphifyPaths(g).venv }, null, undefined]);
  assert.equal(activeGraphify('0.9.112', { home: g }).graphify, graphifyPaths(g).graphify);
});

test('server: the graph job runs the recorded newer graphify (never the pin while it is newer) and a failed run switches the record back', () => {
  const root = tmp('fz-gu-srv-'); made.push(root);
  const side = path.join(root, 'graphify', 'venvs', 'graphify-0.9.113');
  put(side, 'bin/graphify', '');
  put(root, 'graphify/graphify.json', JSON.stringify({ active: { version: '0.9.113', venv: side }, fallback: { version: '0.9.112', venv: path.join(root, 'venv') } }));
  const out = execFileSync(PY, ['-c', `import json, sys
sys.path.insert(0, sys.argv[1])
import graph_job
cfg = {"code_root": sys.argv[2], "graph": {"graphify_version": "0.9.112", "graphify": None}}
before = graph_job.graphify_cmd(cfg)
pinned_newer = graph_job.active_graphify({"code_root": sys.argv[2], "graph": {"graphify_version": "0.9.114"}})
back = graph_job.switch_back(cfg, "0.9.113")
print(json.dumps([before, pinned_newer, back, graph_job.graphify_cmd(cfg), graph_job.switch_back(cfg, "0.9.113")]))
`, path.join(PLUGIN, 'py'), root], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  const [before, pinnedNewer, back, after, again] = JSON.parse(out);
  assert.deepEqual(before, [path.join(side, 'bin', 'graphify')]);
  assert.equal(pinnedNewer, null, 'a newer pin wins');
  assert.equal(back, '0.9.112');
  assert.deepEqual(after, [path.join(root, 'venv', 'bin', 'graphify')]);
  assert.equal(again, null, 'only once');
  const rec = JSON.parse(fs.readFileSync(path.join(root, 'graphify', 'graphify.json'), 'utf8'));
  assert.deepEqual([rec.active.version, rec.fallback, rec.rejected], ['0.9.112', null, ['0.9.113']]);
  assert.ok(!fs.existsSync(side));
});

test('server: a failed graph job switches back; only graphify\'s own failure (graphify_fault) rejects the version, a failed model call or a stop does not', () => {
  for (const [fault, rejected] of [[true, ['0.9.113']], [false, undefined]]) {
    const root = tmp('fz-gu-srv2-'); made.push(root);
    const side = path.join(root, 'graphify', 'venvs', 'graphify-0.9.113');
    put(side, 'bin/graphify', '');
    put(root, 'graphify/graphify.json', JSON.stringify({ active: { version: '0.9.113', venv: side }, fallback: { version: '0.9.112', venv: path.join(root, 'venv') } }));
    const code = execFileSync(PY, ['-c', `import json, sys
sys.path.insert(0, sys.argv[1])
import graph_job
cfg = {"root": sys.argv[2], "code_root": sys.argv[2], "spokes": {"tips": {}}, "claude": {"max_run_minutes": 1},
       "graph": {"enabled": True, "graphify_version": "0.9.112", "graphify": None}}
graph_job.boxlib.load_config = lambda p=None: cfg
graph_job.boxlib.write_status = lambda *a, **k: None
graph_job.claude_guard.wait_ready = lambda *a, **k: None
res = {"ok": False, "reason": "graphify extract exited 1 (exit 1): error", "llm_calls": 1}
if sys.argv[3] == "1":
    res["graphify_fault"] = True
graph_job.run_spoke = lambda c, s, d: dict(res)
print(graph_job.main(["--spoke", "tips"]))
`, path.join(PLUGIN, 'py'), root, fault ? '1' : '0'], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, stdio: ['ignore', 'pipe', 'ignore'] });
    assert.equal(code.trim().split('\n').pop().trim(), '1', 'main exits 1');
    const rec = JSON.parse(fs.readFileSync(path.join(root, 'graphify', 'graphify.json'), 'utf8'));
    assert.deepEqual([rec.active.version, rec.fallback, rec.rejected], ['0.9.112', null, rejected], `graphify_fault ${fault}`);
  }
});

test('server: the real graph job on the newer graphify: a run stopped at the time cap is not graphify\'s fault (switched back, not rejected); a bad graph (fewer nodes than min_nodes) is (rejected)', () => {
  for (const [mode, rejected] of [['stopped', undefined], ['bad', ['0.9.113']]]) {
    const root = tmp('fz-gu-srv3-'); made.push(root);
    const side = path.join(root, 'graphify', 'venvs', 'graphify-0.9.113');
    put(side, 'bin/graphify', '');
    put(root, 'graphify/graphify.json', JSON.stringify({ active: { version: '0.9.113', venv: side }, fallback: { version: '0.9.112', venv: path.join(root, 'venv') } }));
    put(root, 'spokes/tips/a.md', '# A\n');
    // graphify itself is a stand-in at run_guarded: "stopped" is killed at the time cap; "bad" writes a graph with no nodes
    const code = execFileSync(PY, ['-c', `import json, os, sys
sys.path.insert(0, sys.argv[1])
import graph_job
root, mode = sys.argv[2], sys.argv[3]
cfg = {"_path": os.path.join(root, "brain.json"), "root": root, "code_root": root, "spokes": {"tips": {}}, "claude": {"max_run_minutes": 1},
       "graph": {"enabled": True, "graphify_version": "0.9.112", "graphify": None, "backend": "claude-cli", "min_nodes": 1, "stuck_minutes": 10,
                 "stuck_retries": 2, "spokes_dir": os.path.join(root, "spokes"), "work_root": os.path.join(root, "work"), "shim_dir": os.path.join(root, "shim")}}
graph_job.boxlib.load_config = lambda p=None: cfg
graph_job.boxlib.write_status = lambda *a, **k: None
graph_job.claude_guard.wait_ready = lambda *a, **k: None
def run(argv, env, cwd, timeout_s, *a, **k):
    if mode == "stopped":
        return -9, "reading a.md", True
    out = os.path.join(cwd, "graphify-out")
    if argv[1] == "extract":
        json.dump({"nodes": [], "links": []}, open(os.path.join(out, "graph.json"), "w"))
    else:
        open(os.path.join(out, "graph.html"), "w").write("<html>graph</html>")
    return 0, "", False
graph_job.claude_guard.run_guarded = run
print(graph_job.main(["--spoke", "tips"]))
`, path.join(PLUGIN, 'py'), root, mode], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, stdio: ['ignore', 'pipe', 'ignore'] });
    assert.equal(code.trim().split('\n').pop().trim(), '1', 'main exits 1');
    const rec = JSON.parse(fs.readFileSync(path.join(root, 'graphify', 'graphify.json'), 'utf8'));
    assert.deepEqual([rec.active.version, rec.fallback, rec.rejected], ['0.9.112', null, rejected], mode);
  }
});

// ---------- the SessionStart hook ----------
function hook(cwd, e) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const p = execFile(process.execPath, [HOOK], { cwd, env: e, encoding: 'utf8', timeout: 30000, windowsHide: true }, (err, out, er) => resolve({ code: err ? err.code : 0, out, er, ms: Date.now() - t0 }));
    p.stdin.end(JSON.stringify({ cwd, hook_event_name: 'SessionStart' }));
  });
}
async function waitFor(f, ms) { for (let t = 0; t < ms; t += 200) { if (f()) return true; await sleep(200); } return f(); }

test('hook: starts graph update in the background when a week has passed; does nothing under 7 days, while another run holds the lock, or without graphify; silent, exit 0', async () => {
  const { data, g } = install();
  const ws = tmp('fz-gu-hookws-'); made.push(ws);
  put(ws, '.claude/revxl/fewzhun.json', `${JSON.stringify({ install_id: 'gu-hook-0001', spokes: { tips: { folders: ['70-Tips'], policy: 'curated' } } }, null, 2)}\n`);
  const e = { ...env(), LOCALAPPDATA: data, XDG_DATA_HOME: data, TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR, FEWZHUN_PYPI_LATEST: '0.9.112', FEWZHUN_CLAUDE: claude };
  for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
  const st = () => { try { return JSON.parse(fs.readFileSync(statusFile(g), 'utf8')); } catch { return null; } };
  const quiet = (r) => { assert.deepEqual([r.code, r.out, r.er], [0, '', '']); };

  // under 7 days: nothing
  const recent = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  fs.writeFileSync(statusFile(g), JSON.stringify({ checked_at: recent, result: 'up_to_date' }));
  quiet(await hook(ws, e));
  await sleep(3000);
  assert.equal(st().checked_at, recent, 'under 7 days: no update ran');

  // 8 days, but another session's update holds the lock: nothing
  const old = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString();
  fs.writeFileSync(statusFile(g), JSON.stringify({ checked_at: old, result: 'up_to_date' }));
  fs.writeFileSync(lockFile(g), 'other\n');
  quiet(await hook(ws, e));
  await sleep(3000);
  assert.equal(st().checked_at, old, 'the lock is held: no update ran');
  fs.rmSync(lockFile(g));

  // 8 days, no lock: graph update starts detached, the hook returns at once, the update writes its status
  const r = await hook(ws, e);
  quiet(r);
  assert.ok(r.ms < 10000, `the hook returned in ${r.ms} ms`);
  assert.ok(await waitFor(() => st()?.checked_at !== old, 30000), 'graph update ran in the background');
  assert.equal(st().result, 'up_to_date');

  // premortem 8: no claude command line (none on PATH, no CLAUDE_CODE_EXECPATH): nothing
  fs.writeFileSync(statusFile(g), JSON.stringify({ checked_at: old, result: 'up_to_date' }));
  const noClaude = { ...e, PATH: tmp('fz-gu-nopath-') };
  delete noClaude.FEWZHUN_CLAUDE; delete noClaude.CLAUDE_CODE_EXECPATH;
  quiet(await hook(ws, noClaude));
  await sleep(3000);
  assert.equal(st().checked_at, old, 'no claude: no update ran');

  // graphify not installed: nothing
  fs.writeFileSync(statusFile(g), JSON.stringify({ checked_at: old, result: 'up_to_date' }));
  fs.rmSync(graphifyPaths(g).graphify);
  quiet(await hook(ws, e));
  await sleep(3000);
  assert.equal(st().checked_at, old, 'no graphify: nothing');
});

test('hook: Fewzhun not configured here: silent exit 0 and nothing written', async () => {
  const { data, g } = install();
  const bare = tmp('fz-gu-bare-'); made.push(bare);
  const e = { ...env(), LOCALAPPDATA: data, XDG_DATA_HOME: data, TEMP: process.env.TEMP, TMP: process.env.TMP, FEWZHUN_PYPI_LATEST: '0.9.112' };
  for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
  const r = await hook(bare, e);
  assert.deepEqual([r.code, r.out, r.er], [0, '', '']);
  await sleep(3000);
  assert.ok(!fs.existsSync(statusFile(g)), 'no update ran');
});
