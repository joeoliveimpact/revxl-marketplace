// walk.mjs: the "related notes" step after search (PREREG-v5 section 5, frozen; merged by section 6 in
// core/search.mjs). OFF by default (config search.walk: true turns it on) and NOT measured yet.
// It reads a spoke's graphify graph.json as plain JSON; graphify itself is never run here (its query,
// path and explain write a stamp file next to the graph). Where the graph is: graphFile below. This file
// also installs a local install's own graphify (graph install / graph build in cli/fewzhun.mjs).
//   seeds: every node whose source_file is a hit's path, whatever its file_type;
//   paths: doc -> concept -> doc, or doc -> concept -> concept -> doc (at most 3 edges); semantic edges
//     only (no `contains`, nothing touching a code node); a hyperedge is a transit node whose links are
//     its members; a transit node with more than 50 links is skipped;
//   score: the arrival count (distinct paths, summed over seeds); the hits' own files never count;
//   ties: shorter minimum depth, then the better rank of the hit it came from, then path; cap 10;
//   reached more than 35% of the graph's documents: [] 'saturated'; nothing: [] 'isolated'; no graph
//   (the file is missing or does not parse): [] 'no_graph', and search adds nothing (output unchanged).
// Results are vault-relative paths; the caller re-checks each through search's load() (spoke folders,
// show rule, private paths, retired versions). ponytail: no live-head step for a superseded note (load
// drops it; its superseded_by head is not followed), and the graph is parsed on every search.
// Node 20+, standard library only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataDir, run, workDir } from './engine.mjs';
import { listNotes } from './notes.mjs';

export const MAX_LINKS = 50;
export const CAP = 10;
export const SATURATION = 0.35;
// Server: <root>/graphs/<spoke>/graph.json (the nightly graph job). Local: <workspace data>/graphs/<spoke>/graph.json
// (graph build; the workspace's own data folder, so two workspaces with a spoke of the same name never share
// a graph), else the 0.2.1 place, <workspace>/graphify-out/graph.json.
export function graphFile(cfg, spoke, opts = {}) {
  if (cfg.mode !== 'local') return path.join(cfg.root, 'graphs', spoke, 'graph.json');
  try {
    const f = path.join(workDir(cfg, opts), 'graphs', spoke, 'graph.json');
    if (fs.existsSync(f)) return f;
  } catch { /* the data folder is refused (inside a synced folder): only the old place */ }
  return path.join(cfg.workspace, 'graphify-out', 'graph.json');
}

// ---------- a local install's own graphify ----------
// The pinned graphifyy in its own venv in the per-user data folder; never the workspace's or the system's
// graphify. graphifyy 0.9.112 needs Python 3.11 to 3.14.
export const graphifyHome = (opts = {}) => path.join(dataDir(opts), 'graphify');
const CONFIG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'config');
// pip constraints from the tested venv (every graphifyy dependency pinned): graph install, graph update and a
// server's cli/install.sh install with `-c` this file, so pip never pulls a dependency nobody tested.
export const CONSTRAINTS = path.join(CONFIG_DIR, 'graphify-constraints.txt');
// The graphifyy versions this plugin release was tested with. graph update switches only to one of these; a
// newer one PyPI has is tried in a side venv and reported, never used (core/graphify-update.mjs). A list that is
// missing or does not read: none, so nothing is ever switched to (a copy of the code without config/ still loads).
export const TESTED_VERSIONS = (() => { try { return JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, 'graphify-versions.json'), 'utf8')).filter((v) => typeof v === 'string'); } catch { return []; } })();
export function venvPaths(venv, platform = process.platform) {
  const win = platform === 'win32';
  const p = win ? path.win32 : path.posix;
  const bin = p.join(venv, win ? 'Scripts' : 'bin');
  return { venv, python: p.join(bin, win ? 'python.exe' : 'python'), graphify: p.join(bin, win ? 'graphify.exe' : 'graphify') };
}
export function graphifyPaths(home, platform = process.platform) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  return { ...venvPaths(p.join(home, 'venv'), platform), shim: p.join(home, 'shim') };
}
// <home>/graphify.json records which graphify runs. Local: home = graphifyHome, the pin in <home>/venv. Server:
// home = <code_root>/graphify, the pin in <code_root>/venv (cli/install.sh); py/graph_job.py reads the same record.
//   version, installed_at: the pinned graphifyy (graph install writes them; a server's record has none);
//   active { version, venv, since }: a newer graphifyy that passed graph update's test (core/graphify-update.mjs);
//   fallback { version, venv }: what ran before it; rejected: versions a build failed on, never tried again.
export const readRecord = (home) => { try { const r = JSON.parse(fs.readFileSync(path.join(home, 'graphify.json'), 'utf8')); return r && typeof r === 'object' ? r : {}; } catch { return {}; } };
export function writeRecord(home, rec) {
  const f = path.join(home, 'graphify.json');
  fs.writeFileSync(`${f}.tmp`, `${JSON.stringify(rec, null, 2)}\n`);
  fs.renameSync(`${f}.tmp`, f);
}
// a is newer than b (exact x.y.z versions; anything else is never newer).
export function newer(a, b) {
  const x = String(a).split('.').map(Number); const y = String(b).split('.').map(Number);
  if (x.length !== 3 || y.length !== 3) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
// The graphify a build or a graph question runs: the record's active version while it is newer than the pin
// and still installed (so never a downgrade to the pin), else the pinned one (opts.pinVenv, default <home>/venv).
// -> { venv, python, graphify, shim, version, active }.
export function activeGraphify(pin, opts = {}) {
  const platform = opts.platform || process.platform;
  const home = opts.home || graphifyHome(opts);
  const rec = readRecord(home);
  const base = { ...graphifyPaths(home, platform), ...(opts.pinVenv ? venvPaths(opts.pinVenv, platform) : {}) };
  const a = rec.active;
  if (a?.venv && newer(a.version, pin)) {
    const g = { ...base, ...venvPaths(a.venv, platform) };
    if (fs.existsSync(g.graphify)) return { ...g, version: a.version, active: true };
  }
  return { ...base, version: rec.version ?? null, active: false };
}
// The claude command line a graph build (and graph update's test) runs: claude on PATH (Windows: .exe, then
// .cmd), else Claude Desktop's own (CLAUDE_CODE_EXECPATH, set in every Claude Code session, e.g.
// %APPDATA%\Claude\claude-code\<version>\claude.exe) while that file exists. -> its full path, or null.
export function findClaude(env = process.env, platform = process.platform) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const exts = platform === 'win32' ? ['.exe', '.cmd'] : [''];
  for (const dir of String(env.PATH || '').split(p.delimiter).filter(Boolean)) for (const e of exts) { const f = p.join(dir, `claude${e}`); if (fs.existsSync(f)) return f; }
  return env.CLAUDE_CODE_EXECPATH && fs.existsSync(env.CLAUDE_CODE_EXECPATH) ? env.CLAUDE_CODE_EXECPATH : null;
}
// What Claude runs, unattended, when no usable Python is found (the client types nothing).
export const PYTHON_INSTALL = {
  win32: 'winget install --id Python.Python.3.12 --exact --silent --scope user --accept-package-agreements --accept-source-agreements',
  darwin: 'brew install python@3.12',
};
const PY_CHECK = 'import sys; v = sys.version_info[:2]; print(sys.executable if (3, 11) <= v < (3, 15) else "", v[1], sep="\\t")';
// -> the full path of a Python 3.11 to 3.13 (a 3.14 only when there is no other), or null. Windows also looks
// where a per-user install puts it, so a Python installed a moment ago is found before the shell's PATH knows
// it, and skips the Microsoft Store's python (a ...\WindowsApps\... alias: sandboxed, its venvs misbehave).
export function findPython({ runner = run, env = process.env, platform = process.platform } = {}) {
  const perUser = platform === 'win32' && env.LOCALAPPDATA ? ['13', '12', '11'].map((v) => [path.win32.join(env.LOCALAPPDATA, 'Programs', 'Python', `Python3${v}`, 'python.exe')]) : [];
  const cands = platform === 'win32' ? [['py', '-3.13'], ['py', '-3.12'], ['py', '-3.11'], ...perUser, ['python'], ['python3']]
    : [['python3.13'], ['python3.12'], ['python3.11'], ['python3'], ['python']];
  let late = null;
  for (const [bin, ...pre] of cands) {
    const r = runner(bin, [...pre, '-c', PY_CHECK], { timeout: 30000 });
    const [exe, minor] = r.code === 0 ? String(r.stdout).trim().split('\t') : [''];
    if (!exe || /[\\/]WindowsApps[\\/]/i.test(exe)) continue;
    if (Number(minor) >= 14) { late ??= exe; continue; }
    return exe;
  }
  return late;
}
export const tail = (r) => String(r.stderr || r.error || r.stdout || `exit ${r.code}`).trim().split('\n').slice(-3).join(' ');
// Installs graphifyy==version in the venv. The same version already there, or a newer one that passed graph
// update's test (activeGraphify): nothing runs.
// -> { venv, python, graphify, shim, version, reused }. Throws a plain message (no Python: what Claude installs).
export function installGraphify(version, { runner = run, ...opts } = {}) {
  const platform = opts.platform || process.platform;
  const home = graphifyHome(opts);
  const g = graphifyPaths(home, platform);
  const act = activeGraphify(version, { ...opts, home, platform });
  if (act.active) return { ...act, reused: true };
  const had = readRecord(home).version ?? null;
  if (had === version && fs.existsSync(g.graphify)) return { ...g, version, reused: true };
  if (!fs.existsSync(g.python)) {
    const base = findPython({ runner, env: opts.env, platform });
    if (!base) {
      const fix = PYTHON_INSTALL[platform];
      throw new Error(`graphify needs Python 3.11 or newer, and none was found. ${fix ? `Claude installs it unattended with: ${fix}` : 'The owner installs Python 3.12 with the system\'s package manager (it asks for their password)'}; then run graph install again.`);
    }
    fs.mkdirSync(home, { recursive: true });
    const r = runner(base, ['-m', 'venv', g.venv], { timeout: 300000 });
    if (r.code !== 0 || !fs.existsSync(g.python)) throw new Error(`could not make graphify's venv in ${g.venv}: ${tail(r)}`);
  }
  const r = runner(g.python, ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '-c', CONSTRAINTS, `graphifyy==${version}`], { timeout: 900000 });
  if (r.code !== 0 || !fs.existsSync(g.graphify)) throw new Error(`graphify install failed: ${tail(r)}`);
  writeRecord(home, { ...readRecord(home), version, installed_at: new Date().toISOString() });
  return { ...g, version, reused: false };
}

// What a graph build sends, at most: graphify packs the notes into calls of about 60,000 tokens (4 characters
// a token, 160 more per note) and adds its instructions (about 1,500 tokens) to each; about 4,000 tokens come
// back per call. A note already in the graph and unchanged is not sent again. -> { notes, calls, minutes, plain_usd }
// at price = the model's list price (claude.mjs priceOf; the caller passes it), and minutes at about 2.5 a call (measured 12.07.26 on Haiku;
// a Sonnet high build took about 3.3 a call, 12.09.26).
// ponytail: one minutes figure for every model; per-model figures once more builds are measured.
export const MINUTES_PER_CALL = 2.5;
export const BIG_BUILD_CALLS = 20;
export function graphEstimate(dir, p) {
  const notes = listNotes(dir, [''], { cloudOnly: () => [] });
  const tokens = notes.reduce((a, rel) => a + (fs.statSync(path.join(dir, rel)).size + 160) / 4, 0);
  const calls = Math.ceil(tokens / 60000);
  return { notes: notes.length, calls, minutes: Math.ceil(calls * MINUTES_PER_CALL), plain_usd: ((tokens + calls * 1500) * p.price_in + calls * 4000 * p.price_out) / 1e6 };
}
// The parsed graph, or null when there is none (or it does not parse).
export function readGraph(file) {
  try { const g = JSON.parse(fs.readFileSync(file, 'utf8')); return g && Array.isArray(g.nodes) ? g : null; } catch { return null; }
}

export const norm = (p) => String(p ?? '').replace(/\\/g, '/').replace(/^\.\//, '');

// fewzhun graph stats (A2.d): { nodes, links, between_notes (a link whose two ends come from two different notes'
// source files), link_types: { relation: count } }, so a graph can be measured without a script over graphs/.
export function graphStats(graph) {
  const file = new Map((graph.nodes || []).filter((n) => n?.id != null).map((n) => [String(n.id), n.file_type !== 'concept' && n.source_file ? norm(n.source_file) : null]));
  const links = graph.links || graph.edges || [];
  const types = {};
  let between = 0;
  for (const l of links) {
    const r = String(l?.relation ?? 'related'); types[r] = (types[r] || 0) + 1;
    const a = file.get(String(l?.source)); const b = file.get(String(l?.target));
    if (a && b && a !== b) between++;
  }
  return { nodes: file.size, links: links.length, between_notes: between, link_types: Object.fromEntries(Object.entries(types).sort((x, y) => y[1] - x[1] || cmp(x[0], y[0]))) };
}
export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// graph: a parsed graph.json (readGraph; null: no graph); hits: vault-relative paths, best first.
// -> { reason: 'ok' | 'isolated' | 'saturated' | 'no_graph', paths: [{ path, score, depth }] }.
export function walk(graph, hits) {
  if (!graph) return { reason: 'no_graph', paths: [] };
  const nodes = new Map(); // id -> { file (documents only), transit }
  for (const n of graph.nodes || []) {
    if (n?.id == null) continue;
    const transit = n.file_type === 'concept';
    nodes.set(String(n.id), { transit, code: n.file_type === 'code', file: !transit && n.source_file ? norm(n.source_file) : null });
  }
  const adj = new Map();
  const link = (a, b) => {
    if (a === b || !nodes.has(a) || !nodes.has(b) || nodes.get(a).code || nodes.get(b).code) return;
    for (const [x, y] of [[a, b], [b, a]]) { if (!adj.has(x)) adj.set(x, new Set()); adj.get(x).add(y); }
  };
  for (const l of graph.links || graph.edges || []) if (l && l.relation !== 'contains') link(String(l.source), String(l.target));
  (graph.hyperedges || []).forEach((h, i) => { const id = `\0hyper:${h?.id ?? i}`; nodes.set(id, { transit: true, file: null }); for (const m of h?.nodes || []) link(id, String(m)); });
  const byFile = new Map();
  for (const [id, n] of nodes) if (n.file) { if (!byFile.has(n.file)) byFile.set(n.file, []); byFile.get(n.file).push(id); }
  // A graph built over a staged copy keeps a folder in front of each path: found from the first hit that matches.
  let prefix = null;
  const seedFiles = new Set(); const got = new Map(); // file -> { score, depth, rank }
  const passes = (id) => nodes.get(id).transit && (adj.get(id)?.size ?? 0) <= MAX_LINKS;
  const arrive = (file, depth, rank) => {
    if (!file) return;
    const g = got.get(file) || { score: 0, depth, rank };
    got.set(file, { score: g.score + 1, depth: Math.min(g.depth, depth), rank: Math.min(g.rank, rank) });
  };
  hits.forEach((hit, rank) => {
    const rel = norm(hit);
    for (const [file, ids] of byFile) {
      if (file !== rel && !file.endsWith(`/${rel}`)) continue;
      prefix ??= file.slice(0, file.length - rel.length);
      seedFiles.add(file);
      for (const s of ids) for (const t1 of adj.get(s) || []) {
        if (!passes(t1)) continue;
        for (const x of adj.get(t1)) {
          if (!nodes.get(x).transit) arrive(nodes.get(x).file, 2, rank);
          else if (passes(x)) for (const d of adj.get(x)) if (!nodes.get(d).transit) arrive(nodes.get(d).file, 3, rank);
        }
      }
    }
  });
  for (const f of seedFiles) got.delete(f);
  if (!got.size) return { reason: 'isolated', paths: [] };
  if (got.size > SATURATION * byFile.size) return { reason: 'saturated', paths: [] };
  const paths = [...got].sort((a, b) => b[1].score - a[1].score || a[1].depth - b[1].depth || a[1].rank - b[1].rank || cmp(a[0], b[0])).slice(0, CAP)
    .filter(([f]) => !prefix || f.startsWith(prefix)).map(([f, g]) => ({ path: prefix ? f.slice(prefix.length) : f, score: g.score, depth: g.depth }));
  return { reason: 'ok', paths };
}
