// A local install's own graph (0.2.2 tasks 10 and 12): Fewzhun's pinned graphify in a venv in the per-user
// data folder, `graph build <spoke>` (the server's job, estimate first, --yes to spend), the walk reading the
// new graph place, and `graph query|path|explain` against the local graph. No real graphify, pip or model:
// a fake runner, a stand-in graphify (FEWZHUN_GRAPHIFY) and a stand-in claude (FEWZHUN_CLAUDE).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { PLUGIN } from './helpers.mjs';
import { checkConfig, loadConfig } from '../../core/config.mjs';
import { workDir } from '../../core/engine.mjs';
import { createSearch } from '../../core/search.mjs';
import { CONSTRAINTS, findClaude, graphFile, graphifyHome, graphifyPaths, installGraphify } from '../../core/walk.mjs';

const CLI = path.join(PLUGIN, 'cli', 'fewzhun.mjs');
const WIN = process.platform === 'win32';
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const put = (root, rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const note = (status, body) => `---\ntitle: ${body}\nstatus: ${status}\n---\n${body}\n`;
let ws; let data; let home; let env; let PY;

function fz(args, extra = {}) {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { cwd: ws, env: { ...env, ...extra }, encoding: 'utf8', timeout: 120000, windowsHide: true }, (e, out, err) => {
      resolve({ code: e ? (typeof e.code === 'number' ? e.code : 99) : 0, out, err });
    });
  });
}
const cfg = () => loadConfig({ dir: ws, env });

before(() => {
  ws = tmp('fz-graph-ws-'); data = tmp('fz-graph-data-'); home = tmp('fz-graph-home-');
  // A real Python runs the graph job (as the venv's would); its full path, because the shim runs with graphify's PATH.
  PY = execFileSync(WIN ? 'python' : 'python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).trim();
  put(ws, '.claude/revxl/fewzhun.json', `${JSON.stringify({ install_id: 'graph-test-0001', spokes: { tips: { folders: ['70-Tips'], policy: 'curated' }, empty: { folders: ['80-Empty'], policy: 'curated' } } }, null, 2)}\n`);
  // a.md carries the label step's output (tags, tag_candidates, [term-id] labels) and a related link (0.2.3 A2.a)
  put(ws, '70-Tips/a.md', '---\ntitle: rotor runout\nstatus: active\ntags: [rotor, brakes]\ntag_candidates:\n  - runout\nrelated: ["[[b]]"]\n---\n[rotor][brakes] rotor runout\n- [rotor] check it\n');
  put(ws, '70-Tips/b.md', note('active', 'pad bedding'));
  put(ws, '70-Tips/c.md', note('draft', 'not shown yet'));
  // stand-in claude: the shim's real `claude` (a .cmd on Windows, as npm installs it); records its arguments
  put(home, 'fake_claude.py', `import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
json.dump(sys.argv[1:], open(os.path.join(here, "claude-argv.json"), "w"))
sys.stdin.read()
m = "claude-" + sys.argv[sys.argv.index("--model") + 1] + "-test"
print(json.dumps({"type": "system", "subtype": "init", "tools": [], "mcp_servers": [], "model": m, "apiKeySource": "none"}))
print(json.dumps({"type": "result", "subtype": "success", "is_error": False, "result": "{}", "modelUsage": {m: {}}}))
`);
  const claude = WIN ? put(home, 'bin/claude.cmd', `@"${PY}" "${path.join(home, 'fake_claude.py')}" %*\r\n`)
    : put(home, 'bin/claude', `#!/bin/sh\nexec "${PY}" "${path.join(home, 'fake_claude.py')}" "$@"\n`);
  if (!WIN) fs.chmodSync(claude, 0o755);
  // stand-in graphify: logs each command, finds `claude` on PATH the way graphify 0.9.112 does, writes graph.json / graph.html
  put(home, 'fake_graphify.py', `import json, os, shutil, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__))
a = sys.argv[1:]
with open(os.path.join(here, "graphify-calls.jsonl"), "a") as f:
    f.write(json.dumps(a) + "\\n")
if a[0] == "cluster-only":
    open(os.path.join(a[1], "graphify-out", "graph.html"), "w").write("<html>graph</html>")
    sys.exit(0)
src, out = a[1], os.path.join(a[a.index("--out") + 1], "graphify-out")
files = sorted(os.path.relpath(os.path.join(b, n), src).replace(os.sep, "/") for b, d, ns in os.walk(src) for n in ns)
json.dump(files, open(os.path.join(here, "staged.json"), "w"))
json.dump({f: open(os.path.join(src, f), encoding="utf-8").read() for f in files}, open(os.path.join(here, "staged-text.json"), "w"))
claude = shutil.which("claude.cmd") if os.name == "nt" else shutil.which("claude")
p = subprocess.run([claude, "-p", "--output-format", "json", "--no-session-persistence"], input="NOTE", capture_output=True, text=True)
res = json.loads(p.stdout.strip().splitlines()[-1])
if p.returncode or res.get("is_error"):
    print("claude failed:", res.get("result"))
    sys.exit(1)
nodes = [{"id": f, "file_type": "document", "source_file": os.path.join(src, f)} for f in files]
json.dump({"nodes": nodes, "links": [], "hyperedges": []}, open(os.path.join(out, "graph.json"), "w"))
`);
  env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, LOCALAPPDATA: data, XDG_DATA_HOME: data, HOME: home, USERPROFILE: home,
    TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR, FEWZHUN_CLAUDE: claude, FEWZHUN_GRAPHIFY: path.join(home, 'fake_graphify.py'), FEWZHUN_PYTHON: PY };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
});
after(() => { for (const d of [ws, data, home]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

test('graphify paths: the venv in the per-user data folder; Scripts\\graphify.exe on Windows, bin/graphify on macOS and Linux', () => {
  assert.deepEqual(graphifyPaths('C:\\Data\\graphify', 'win32'), { venv: 'C:\\Data\\graphify\\venv', python: 'C:\\Data\\graphify\\venv\\Scripts\\python.exe', graphify: 'C:\\Data\\graphify\\venv\\Scripts\\graphify.exe', shim: 'C:\\Data\\graphify\\shim' });
  for (const os_ of ['darwin', 'linux']) assert.deepEqual(graphifyPaths('/data/graphify', os_), { venv: '/data/graphify/venv', python: '/data/graphify/venv/bin/python', graphify: '/data/graphify/venv/bin/graphify', shim: '/data/graphify/shim' });
  assert.equal(graphifyHome({ env: { LOCALAPPDATA: data, XDG_DATA_HOME: data } }), path.join(data, 'revxl', 'fewzhun-superengine', 'graphify'));
});

test('graph install: venv + pinned graphifyy once; the same version again runs nothing; a new version only pip; no Python names what Claude installs', () => {
  const d = tmp('fz-graph-inst-');
  try {
    const opts = { env: { LOCALAPPDATA: d, XDG_DATA_HOME: d } };
    const g = graphifyPaths(graphifyHome(opts));
    const calls = [];
    const runner = (cmd, args) => {
      calls.push([cmd, ...args]);
      if (args.at(-2) === '-c') return { code: 0, stdout: `${path.join(d, 'base-python')}\n`, stderr: '' };
      if (args[0] === '-m' && args[1] === 'venv') put(args[2], path.relative(g.venv, g.python), '');
      if (args[0] === '-m' && args[1] === 'pip') put(g.venv, path.relative(g.venv, g.graphify), '');
      return { code: 0, stdout: '', stderr: '' };
    };
    const r1 = installGraphify('0.9.112', { runner, ...opts });
    assert.deepEqual([r1.reused, r1.version, r1.graphify], [false, '0.9.112', g.graphify]);
    assert.deepEqual(calls.map((c) => c.slice(1, 3)), [calls[0].slice(1, 3), ['-m', 'venv'], ['-m', 'pip']]);
    assert.deepEqual(calls[1], [path.join(d, 'base-python'), '-m', 'venv', g.venv]);
    assert.deepEqual(calls[2], [g.python, '-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '-c', CONSTRAINTS, 'graphifyy==0.9.112']);
    const r2 = installGraphify('0.9.112', { runner, ...opts });
    assert.equal(r2.reused, true);
    assert.equal(calls.length, 3, 'same version: nothing runs');
    const r3 = installGraphify('0.9.113', { runner, ...opts });
    assert.deepEqual([r3.reused, calls.length, calls[3].at(-1)], [false, 4, 'graphifyy==0.9.113'], 'a new pin: pip only, the venv is kept');
    const none = () => ({ code: 1, stdout: '', stderr: 'not found' });
    assert.throws(() => installGraphify('0.9.112', { runner: none, env: { LOCALAPPDATA: tmp('fz-graph-nopy-') }, platform: 'win32' }),
      /Python 3\.11 or newer.*Claude installs it unattended with: winget install --id Python\.Python\.3\.12 --exact --silent --scope user/);
    assert.throws(() => installGraphify('0.9.112', { runner: none, env: { XDG_DATA_HOME: tmp('fz-graph-nopy-') }, platform: 'darwin' }), /unattended with: brew install python@3\.12/);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('walk: a local install reads <workspace data>/graphs/<spoke>/graph.json first, then the old <workspace>/graphify-out/graph.json; search walks the new one', async () => {
  const w = tmp('fz-graph-walk-'); const d = tmp('fz-graph-walk-data-');
  const saved = { LOCALAPPDATA: process.env.LOCALAPPDATA, XDG_DATA_HOME: process.env.XDG_DATA_HOME };
  process.env.LOCALAPPDATA = d; process.env.XDG_DATA_HOME = d; // search calls graphFile with the process's own env
  try {
    const opts = { env: { LOCALAPPDATA: d, XDG_DATA_HOME: d } };
    const c = checkConfig({ install_id: 'walk-test-0001', spokes: { tips: { folders: ['70-Tips'], policy: 'curated' } }, search: { walk: true } }, { mode: 'local', workspace: w });
    const oldF = path.join(w, 'graphify-out', 'graph.json');
    const newF = path.join(workDir(c, opts), 'graphs', 'tips', 'graph.json');
    assert.equal(graphFile(c, 'tips', opts), oldF, 'no graph anywhere: the old place');
    const hits = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => `70-Tips/${x}.md`);
    for (const h of [...hits, '70-Tips/w1.md']) put(w, h, note('active', 'zebra crossing notes'));
    const doc = (id, file) => ({ id, file_type: 'document', source_file: file });
    const pad = Array.from({ length: 20 }, (_, i) => doc(`p${i}`, `pad/p${i}.md`));
    const graph = { nodes: [...hits.map((h) => doc(h, `/staged/notes/${h}`)), doc('w1', '/staged/notes/70-Tips/w1.md'), { id: 'k', file_type: 'concept' }, ...pad], links: [{ source: '70-Tips/a.md', target: 'k' }, { source: 'k', target: 'w1' }] };
    put(w, 'graphify-out/graph.json', '{"nodes": []}');
    assert.equal(graphFile(c, 'tips', opts), oldF, 'only the old graph: still read');
    put(path.dirname(newF), 'graph.json', JSON.stringify(graph));
    assert.equal(graphFile(c, 'tips', opts), newF, 'the new place wins');
    assert.equal(graphFile({ mode: 'server', root: '/srv/root' }, 'tips'), path.join('/srv/root', 'graphs', 'tips', 'graph.json'), 'server unchanged');
    const engine = (spoke, q, o) => hits.map((p, i) => ({ path: p, score: 1 - i * 0.01 })).slice(0, o.limit);
    const r = await createSearch(c, { engine, today: '2026-12-01' }).search('zebra', { limit: 6 });
    assert.deepEqual(r.hits.map((h) => h.path), ['a', 'b', 'c', 'd', 'w1', 'e'].map((x) => `70-Tips/${x}.md`));
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    for (const x of [w, d]) fs.rmSync(x, { recursive: true, force: true });
  }
});

test('graph build: the estimate (notes, model calls, price) and nothing run without --yes; with --yes it stages the shown notes, runs extract then cluster-only --no-label through the guard shim, and writes <data>/graphs/<spoke>/graph.json', async () => {
  const log = path.join(home, 'graphify-calls.jsonl');
  const file = path.join(workDir(cfg(), { env }), 'graphs', 'tips', 'graph.json');
  let r = await fz(['graph', 'build', 'tips']);
  assert.equal(r.code, 1, r.err);
  // 0.2.3 A2.f: the graph default is sonnet at high effort, priced at sonnet's list price (never "Haiku prices")
  assert.match(r.out, /The graph of tips \(2 notes\) takes about 1 model call\(s\) with the sonnet model at high effort on this computer's Claude login: about \$0\.\d\d at sonnet's list price \(padded 3\.4x\)/);
  assert.doesNotMatch(r.out, /Haiku prices/);
  assert.match(r.out, /Nothing was run: add --yes once the owner agrees\./);
  assert.ok(!fs.existsSync(log) && !fs.existsSync(file), 'no graphify run, no graph');
  assert.equal((await fz(['graph', 'build', 'nope', '--yes'])).code, 2, 'unknown spoke refused');
  assert.match((await fz(['graph', 'build', 'empty', '--yes'])).out, /empty has no shown notes yet/);

  r = await fz(['graph', 'build', 'tips', '--yes']);
  assert.equal(r.code, 0, `${r.out}${r.err}`);
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const work = path.join(workDir(cfg(), { env }), 'graph-work', 'tips');
  assert.deepEqual(calls, [['extract', path.join(work, 'notes'), '--backend', 'claude-cli', '--out', work], ['cluster-only', work, '--no-label']]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'staged.json'), 'utf8')), ['70-Tips/a.md', '70-Tips/b.md'], 'only the shown notes are staged');
  // A2.a: graphify reads the note's own text: no tags or tag_candidates keys, no leading [term-id] labels; related stays.
  const staged = JSON.parse(fs.readFileSync(path.join(home, 'staged-text.json'), 'utf8'))['70-Tips/a.md'].replace(/\r\n/g, '\n');
  assert.equal(staged, '---\ntitle: rotor runout\nstatus: active\nrelated: ["[[b]]"]\n---\nrotor runout\n- check it\n');
  assert.match(fs.readFileSync(path.join(ws, '70-Tips/a.md'), 'utf8'), /\[rotor\]\[brakes\] rotor runout/, 'the note itself is unchanged');
  assert.ok(!fs.existsSync(path.join(work, 'notes')) && fs.existsSync(path.join(work, 'graphify-out', 'graph.json')), 'staging removed; the work folder and its cache kept');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).nodes.length, 2);
  assert.ok(fs.existsSync(path.join(path.dirname(file), 'graph.html')));
  assert.match(r.out, new RegExp(`The graph of tips is built: 2 nodes, 1 model call\\(s\\)\\. Saved to ${file.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}\\.`));
  const argv = JSON.parse(fs.readFileSync(path.join(home, 'claude-argv.json'), 'utf8'));
  assert.deepEqual(argv.slice(0, 13), ['-p', '--model', 'sonnet', '--effort', 'high', '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--setting-sources', '', '--disable-slash-commands'], 'the model call ran the guard\'s no-tools command, on the graph\'s model and effort');
  assert.equal(graphFile(cfg(), 'tips', { env }), file, 'the walk reads the graph the build made');
});

test('graph query|path|explain on a local install run graphify against the local graph (a temporary copy, removed after); no graph is a plain skip', async () => {
  const inspect = put(home, 'inspect-graph.mjs', `import fs from 'node:fs';
const args = process.argv.slice(2); const file = args.at(-1);
fs.writeFileSync(new URL('./graph-used', import.meta.url), file);
console.log(JSON.stringify({ args, nodes: JSON.parse(fs.readFileSync(file)).nodes.length }));
`);
  const file = path.join(workDir(cfg(), { env }), 'graphs', 'tips', 'graph.json');
  if (!fs.existsSync(file)) put(path.dirname(file), 'graph.json', JSON.stringify({ nodes: [{ id: 'a' }, { id: 'b' }], links: [] }));
  for (const args of [['query', 'rotor'], ['path', 'a', 'b'], ['explain', 'rotor']]) {
    const r = await fz(['graph', ...args, 'tips'], { FEWZHUN_GRAPHIFY: inspect });
    assert.equal(r.code, 0, `${r.out}${r.err}`);
    const out = JSON.parse(r.out.split('\n')[0]);
    assert.deepEqual([out.args.slice(0, -1), out.nodes], [[...args, '--graph'], JSON.parse(fs.readFileSync(file, 'utf8')).nodes.length]);
    assert.notEqual(out.args.at(-1), file, 'a copy, never the graph itself');
    assert.ok(!fs.existsSync(fs.readFileSync(path.join(home, 'graph-used'), 'utf8')), 'the copy is removed');
    assert.match(r.out, new RegExp(`Brain: graph of tips \\(graphify ${args[0]}\\)`));
  }
  const r = await fz(['graph', 'query', 'rotor', 'empty'], { FEWZHUN_GRAPHIFY: inspect });
  assert.equal(r.code, 1);
  assert.match(r.out, /Brain: skipped \(no graph yet for empty \(graph build empty makes it\)\)/);
});

test('graph query|path|explain never read the 0.2.1 graph in <workspace>/graphify-out (graphify over the raw notes: a label can carry <private> text); without a graph Fewzhun built it is the plain "no graph yet" skip', async () => {
  const inspect = put(home, 'inspect-old.mjs', `import fs from 'node:fs';
fs.writeFileSync(new URL('./old-graph-used', import.meta.url), process.argv.at(-1));
console.log(fs.readFileSync(process.argv.at(-1), 'utf8'));
`);
  const used = path.join(home, 'old-graph-used');
  const old = put(ws, 'graphify-out/graph.json', JSON.stringify({ nodes: [{ id: 'c', label: 'door code 4471 from a private part', source_file: '70-Tips/c.md' }], links: [] }));
  try {
    for (const args of [['query', 'door'], ['path', 'c', 'c'], ['explain', 'door']]) {
      fs.rmSync(used, { force: true });
      const r = await fz(['graph', ...args, 'empty'], { FEWZHUN_GRAPHIFY: inspect });
      assert.equal(r.code, 1, `${r.out}${r.err}`);
      assert.match(r.out, /Brain: skipped \(no graph yet for empty \(graph build empty makes it\)\)/);
      assert.ok(!r.out.includes('4471') && !fs.existsSync(used), `graphify ${args[0]} never ran on the old graph`);
    }
  } finally { fs.rmSync(path.dirname(old), { recursive: true, force: true }); }
});

test('graph build: a note deeper than Windows\' 260-character path limit is staged under a short name and its graph node keeps the real path; a note that still cannot be staged is left out by name, never the whole build', async () => {
  const notes = path.join(workDir(cfg(), { env }), 'graph-work', 'tips', 'notes');
  const pad = 269 - path.join(notes, '70-Tips', '', 'note.md').length; // its staged copy at the real path: 270 characters
  assert.ok(pad > 0 && pad < 250, `pad ${pad}`);
  const deep = `70-Tips/${'d'.repeat(pad)}/note.md`;
  const long = `70-Tips/${'n'.repeat(230)}.md`; // its own name is too long even under a short folder
  put(ws, deep, note('active', 'deep rotor'));
  put(ws, long, note('active', 'long name'));
  try {
    const r = await fz(['graph', 'build', 'tips', '--yes']);
    assert.equal(r.code, 0, `${r.out}${r.err}`);
    const staged = JSON.parse(fs.readFileSync(path.join(home, 'staged.json'), 'utf8'));
    assert.deepEqual(staged.filter((f) => f.startsWith('70-Tips/')), ['70-Tips/a.md', '70-Tips/b.md'], 'notes that fit keep their path');
    assert.equal(staged.length, 3);
    assert.match(staged.find((f) => !f.startsWith('70-Tips/')), /^[0-9a-f]{12}\/note\.md$/, 'the deep note: a short folder, its own name');
    const nodes = JSON.parse(fs.readFileSync(graphFile(cfg(), 'tips', { env }), 'utf8')).nodes.map((n) => n.source_file.replace(/\\/g, '/'));
    assert.equal(nodes.length, 3);
    assert.equal(nodes.filter((f) => f.endsWith(`/${deep}`)).length, 1, 'the published graph names the deep note by its real path (the walk matches on it)');
    assert.ok(!nodes.some((f) => /\/[0-9a-f]{12}\/note\.md$/.test(f) || f.includes('n'.repeat(230))));
    assert.ok(r.out.includes(`Left out of the graph: ${long} (its file name is too long for this computer's path limit).`), r.out);
    assert.match(r.out, /The graph of tips is built: 3 nodes/);
  } finally {
    for (const f of [deep, long]) fs.rmSync(path.join(ws, f));
  }
});

// A local build's stuck check, through the job itself, with a stand-in graphify. "slow": reads (caches) a note every
// 1.5 s, 6 of them, well past the old cap (claude.max_run_minutes 0.05 = 3 s), then finishes; "stall": reads nothing and
// hangs; "child": starts a child process that hangs (its pid in child.pid), then hangs too. Stuck window: 0.05 min.
function stuckBench() {
  const d = tmp('fz-graph-stuck-');
  put(d, 'spokes/s1/a.md', '# A\n');
  const fake = put(d, 'slow_graphify.py', `import json, os, subprocess, sys, time
here = os.path.dirname(os.path.abspath(__file__))
a = sys.argv[1:]
if a[0] == "cluster-only":
    open(os.path.join(a[1], "graphify-out", "graph.html"), "w").write("<html>graph</html>")
    sys.exit(0)
out = os.path.join(a[a.index("--out") + 1], "graphify-out")
runs = os.path.join(here, "runs")
n = (int(open(runs).read()) if os.path.exists(runs) else 0) + 1
open(runs, "w").write(str(n))
mode = open(os.path.join(here, "mode")).read()
if mode == "slow":
    os.makedirs(os.path.join(out, "cache", "semantic"), exist_ok=True)
    for i in range(6):
        open(os.path.join(out, "cache", "semantic", str(i) * 64 + ".json"), "w").write("{}")
        time.sleep(1.5)
    json.dump({"nodes": [{"id": "a", "file_type": "document", "source_file": "a.md"}], "links": []}, open(os.path.join(out, "graph.json"), "w"))
    sys.exit(0)
if mode == "empty":
    json.dump({"nodes": [], "links": []}, open(os.path.join(out, "graph.json"), "w"))
    sys.exit(0)
if mode == "child":
    c = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(90)"])
    open(os.path.join(here, "child.pid"), "w").write(str(c.pid))
print("reading a.md", flush=True)
time.sleep(90)
`);
  const run = (mode, retries) => {
    fs.writeFileSync(path.join(d, 'mode'), mode);
    const job = put(d, 'job.json', JSON.stringify({ root: path.join(d, 'root'), timezone: 'UTC', spokes: { s1: {} },
      graph: { enabled: true, backend: 'claude-cli', min_nodes: 1, graphify: [PY, fake], spokes_dir: path.join(d, 'spokes'), work_root: path.join(d, 'work'), shim_dir: path.join(d, 'shim'), stuck_minutes: 0.05, stuck_retries: retries },
      claude: { local: true, bin: env.FEWZHUN_CLAUDE, model: 'haiku', max_run_minutes: 0.05, retries: 1, retry_minutes: 0 } }));
    const t0 = Date.now();
    const status = path.join(d, 'root', 'status', 'graph.json'); // none when the job itself was cut off by the 60 s timeout
    return new Promise((resolve) => execFile(PY, ['-E', '-s', path.join(PLUGIN, 'py', 'graph_job.py'), '--config', job, '--spoke', 's1'], { env, encoding: 'utf8', timeout: 60000, windowsHide: true },
      (e, out) => resolve({ code: e ? e.code : 0, out, secs: (Date.now() - t0) / 1000, runs: Number(fs.readFileSync(path.join(d, 'runs'), 'utf8')), s: fs.existsSync(status) ? JSON.parse(fs.readFileSync(status, 'utf8')).spokes.s1 : {} })));
  };
  return { d, run, done: () => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }) };
}

test('graph build (local): no time limit; a build that keeps reading notes runs past the old cap in one run and finishes', async () => {
  const b = stuckBench();
  try {
    const r = await b.run('slow', 2);
    assert.equal(r.code, 0, r.out);
    assert.equal(r.runs, 1, 'never stopped while it kept reading notes');
    assert.ok(r.secs >= 9, `ran past the old 3 s cap (${r.secs} s)`);
    assert.ok(r.s.ok && fs.existsSync(path.join(b.d, 'root', 'graphs', 's1', 'graph.json')));
    assert.equal(r.s.messages, undefined);
  } finally { b.done(); }
});

test('graph build (local): a build that reads no new note for graph.stuck_minutes is stopped, run again graph.stuck_retries times (2: three runs; 0: one), then reported stuck', async () => {
  const b = stuckBench();
  try {
    let r = await b.run('stall', 2);
    assert.equal(r.code, 1, r.out);
    assert.equal(r.runs, 3, 'stuck, then run again 2 times');
    assert.ok(r.secs >= 9, `three stuck windows (${r.secs} s)`);
    assert.equal(r.s.ok, false);
    assert.equal(r.s.stuck, true);
    assert.equal(r.s.graphify_fault, undefined, 'a stopped run is not graphify\'s fault, so its version is never rejected for it');
    assert.equal(r.s.reason, 'stuck: graphify read no new note for 0.05 minute(s) while reading the notes, 3 times in a row; the 0 note(s) read so far are kept and the next build goes on from them (graphify\'s last line: reading a.md)');
    assert.deepEqual(r.s.messages, [1, 2].map((k) => `graphify read no new note for 0.05 minute(s) (0 read so far), so it was stopped; trying again from where it stopped (${k} of 2).`));
    assert.ok(r.out.includes(`s1: ${r.s.messages[0]}`), 'each try is printed as it happens');
    fs.rmSync(path.join(b.d, 'runs'));
    r = await b.run('stall', 0);
    assert.equal(r.code, 1, r.out);
    assert.equal(r.runs, 1, 'no quiet tries: stuck after the first stall');
    assert.ok(r.secs >= 3, `stopped only after the stuck window (${r.secs} s)`);
    assert.equal(r.s.stuck, true);
    assert.match(r.s.reason, /^stuck: graphify read no new note for 0\.05 minute\(s\) while reading the notes; the 0 note/);
    assert.equal(r.s.messages, undefined);
    assert.equal(r.s.graphify_fault, undefined);
  } finally { b.done(); }
});

test('graph job: a bad graph (fewer nodes than graph.min_nodes) is graphify\'s own fault (graphify_fault: the version is rejected); a stopped run is not (above)', async () => {
  const b = stuckBench();
  try {
    const r = await b.run('empty', 0);
    assert.equal(r.code, 1, r.out);
    assert.equal(r.s.ok, false);
    assert.equal(r.s.reason, 'new graph has 0 nodes (< floor 1); kept the old graph');
    assert.equal(r.s.graphify_fault, true);
  } finally { b.done(); }
});

test('graph build (local): a stuck stop ends the run\'s whole process tree (Windows: p.kill() alone leaves the children running)', async () => {
  const b = stuckBench();
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  let child = 0;
  try {
    const r = await b.run('child', 0);
    child = Number(fs.readFileSync(path.join(b.d, 'child.pid'), 'utf8'));
    for (let i = 0; i < 20 && alive(child); i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.equal(alive(child), false, 'the stuck run\'s child process is stopped too');
    assert.equal(r.s.stuck, true, r.out);
  } finally {
    if (child && alive(child)) process.kill(child);
    b.done();
  }
});

test('graph build (local): graph_stuck_retries is a safe key and graph.stuck_minutes owner-only; both reach the job, and a stuck build tells Claude to ask the person, never decide', async () => {
  const file = path.join(ws, '.claude', 'revxl', 'fewzhun.json');
  const saved = fs.readFileSync(file, 'utf8');
  const stall = put(home, 'stall_graphify.py', 'import sys, time\nif sys.argv[1] == "cluster-only":\n    sys.exit(0)\nprint("reading a.md", flush=True)\ntime.sleep(90)\n');
  try {
    let r = await fz(['config', 'set', 'graph.stuck_minutes', '0.05']);
    assert.equal(r.code, 1, `${r.out}${r.err}`);
    assert.match(r.out, /owner-only/);
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(saved), graph: { stuck_minutes: 0.05 } })); // the owner's own change
    r = await fz(['config', 'set', 'graph_stuck_retries', '0']);
    assert.equal(r.code, 0, `${r.out}${r.err}`);
    r = await fz(['graph', 'build', 'tips', '--yes'], { FEWZHUN_GRAPHIFY: stall });
    assert.equal(r.code, 1, `${r.out}${r.err}`);
    const job = JSON.parse(fs.readFileSync(path.join(workDir(cfg(), { env }), 'graph-work', 'job.json'), 'utf8'));
    assert.deepEqual([job.graph.stuck_minutes, job.graph.stuck_retries], [0.05, 0]);
    assert.match(r.out, /There is no time limit: it runs as long as it keeps reading notes\./);
    assert.match(r.out, /The graph of tips got stuck: graphify read no new note for 0\.05 minute\(s\) while reading the notes; the \d+ note\(s\) read so far are kept and the next build goes on from them \(graphify's last line: reading a\.md\)\. Nothing it read is lost/);
    assert.ok(r.out.includes('one plain question with three choices: "Building the graph has stopped making progress. Keep waiting, try again, or stop for now?"'), r.out);
    assert.match(r.out, /Keep waiting and Try again are the same: run this build again \(graph build tips --yes\); it goes on from where it stopped\. Stop: leave it; the next build goes on from here\./);
  } finally { fs.writeFileSync(file, saved); }
});

test('premortem 2: the claude command line is PATH claude, else Claude Desktop\'s CLAUDE_CODE_EXECPATH while it exists; without one a graph is neither offered nor priced', async () => {
  const bin = tmp('fz-graph-claude-'); const empty = tmp('fz-graph-nopath-');
  try {
    const desk = put(bin, 'desktop/claude.exe', '');
    const onPath = put(bin, WIN ? 'p/claude.exe' : 'p/claude', '');
    assert.equal(findClaude({ PATH: path.dirname(onPath), CLAUDE_CODE_EXECPATH: desk }), onPath, 'PATH first');
    assert.equal(findClaude({ PATH: empty, CLAUDE_CODE_EXECPATH: desk }), desk, 'Desktop\'s own');
    assert.equal(findClaude({ PATH: empty, CLAUDE_CODE_EXECPATH: path.join(bin, 'gone.exe') }), null, 'a Desktop path that is gone');
    assert.equal(findClaude({ PATH: empty }), null);
    let r = await fz(['graph', 'build', 'tips'], { FEWZHUN_CLAUDE: '', PATH: empty });
    assert.notEqual(r.code, 0);
    assert.match(r.out + r.err, /can't be made on this computer yet/);
    assert.doesNotMatch(r.out + r.err, /about \d+ model call|\$\d/, 'not priced');
    r = await fz(['graph', 'build', 'tips'], { FEWZHUN_CLAUDE: '', PATH: empty, CLAUDE_CODE_EXECPATH: desk });
    assert.match(r.out, /about 1 model call\(s\) .* and about 3 minutes \(about 2\.5 minutes a call\)\./, r.out + r.err);
    assert.doesNotMatch(r.out, /big build/);
  } finally { for (const d of [bin, empty]) fs.rmSync(d, { recursive: true, force: true }); }
});

test('premortem 4b/6: over 20 calls the estimate warns of a big build; the Windows shim switches cmd.exe to UTF-8 first', async () => {
  const big = 'x '.repeat(130000);
  for (let i = 0; i < 21; i++) put(ws, `80-Empty/big-${i}.md`, note('active', `big ${i} ${big}`));
  try {
    const r = await fz(['graph', 'build', 'empty']);
    assert.match(r.out, /about 46 model call\(s\).*and about 1\.9 hours.* This is a big build: it uses a meaningful share of the Claude plan's usage window and runs for hours in the background, so the owner may prefer to build it later or overnight\./, r.out);
  } finally { for (let i = 0; i < 21; i++) fs.rmSync(path.join(ws, `80-Empty/big-${i}.md`)); }
  const r2 = await fz(['graph', 'build', 'tips', '--yes']);
  assert.equal(r2.code, 0, r2.out + r2.err);
  const shim = fs.readFileSync(path.join(graphifyPaths(graphifyHome({ env: { LOCALAPPDATA: data, XDG_DATA_HOME: data } })).shim, WIN ? 'claude.cmd' : 'claude'), 'utf8');
  if (WIN) assert.match(shim, /^@chcp 65001>nul\r\n@"/); else assert.match(shim, /^#!\/bin\/sh\n/);
});

test('premortem 5: check lists failure reports saved on this computer and not sent; none, no line', async () => {
  let r = await fz(['check']);
  assert.doesNotMatch(r.out + r.err, /failure reports:/);
  const dir = path.join(ws, '.fewzhun-superengine', 'reports');
  put(dir, 'report-body.md', 'the body the skill wrote\n'); // the skills' body file is never a saved report
  try {
    r = await fz(['check']);
    assert.doesNotMatch(r.out + r.err, /failure reports:/, 'report-body.md alone is not an unsent report');
    put(dir, '2026-12-08 0000 - fewzhun-superengine - graph failed.md', 'saved\n'); put(dir, 'drafts/x.json', '{}');
    put(graphifyHome({ env: { LOCALAPPDATA: data, XDG_DATA_HOME: data } }), 'reports/2026-12-08 0001 - fewzhun-superengine - graphify 0.9.128 failed its test-1.md', 'saved\n');
    r = await fz(['check']);
    assert.match(r.out + r.err, /^failure reports: 2 saved on this computer and not sent \(no reporting key on this install, or the relay was down\): /m, r.out + r.err);
    assert.match(r.out, /^failure report: 2026-12-08 00:01, skill \(not given\), step \(not given\)\r?\n^failure report: 2026-12-08 00:00, /m, 'one line each, newest first');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(path.join(graphifyHome({ env: { LOCALAPPDATA: data, XDG_DATA_HOME: data } }), 'reports'), { recursive: true, force: true }); }
});

test('0.2.3 task 4: check lists each unsent report (date, skill, step): newest 10 + "N more"; --details lists all', async () => {
  const dir = path.join(ws, '.fewzhun-superengine', 'reports');
  const saved = (skill, step) => `# it failed\n\n- **Plugin:** fewzhun-superengine 0.2.3\n- **Skill:** ${skill}\n- **Step:** ${step}\n- **Error line:** x\n\n---\n\nbody\n`;
  for (let i = 1; i <= 12; i++) put(dir, `2026-12-${String(i).padStart(2, '0')} 0930 - fewzhun-superengine - r${i}.md`, saved(`skill-${i}`, `step ${i}`));
  try {
    let r = await fz(['check']);
    const rows = r.out.split(/\r?\n/).filter((l) => l.startsWith('failure report: '));
    assert.equal(rows.length, 10, r.out);
    assert.equal(rows[0], 'failure report: 2026-12-12 09:30, skill skill-12, step step 12');
    assert.equal(rows[9], 'failure report: 2026-12-03 09:30, skill skill-3, step step 3');
    assert.match(r.out, /^failure reports: 2 more \(node "[^"]+fewzhun\.mjs" check --details lists them all\)$/m);
    r = await fz(['check', '--details']);
    assert.equal(r.out.split(/\r?\n/).filter((l) => l.startsWith('failure report: ')).length, 12, r.out);
    assert.match(r.out, /^failure report: 2026-12-01 09:30, skill skill-1, step step 1$/m);
    assert.doesNotMatch(r.out, /more \(.* check --details/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
