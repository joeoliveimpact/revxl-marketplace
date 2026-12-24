// engine.mjs: the one pinned search engine (obsidian-hybrid-search 0.12.7), run as a child process,
// for a local workspace and a server alike. Ported from the desktop plugin's engine.mjs and the
// server's lib/engine.mjs. Node 20+, standard library only; the engine itself is never imported.
// - Local: installed per user in local app data, and every spoke is indexed from a MIRROR kept
//   there too, so the index database never sits in the workspace or in a synced folder.
// - Server: installed in code_root (as the 0.1.0 installer does); a spoke's copy is <root>/spokes/<spoke>.
// - The engine never sees an OPENAI_* or embedding setting (one silently switches the embedding
//   model and the next reindex wipes the index), so it always uses its local offline model.
// - Never `status` (it phones the npm registry), `--force` or `--rerank` (the large extra model).
// - Installing runs npm, and only when a caller asks (installEngine); nothing here installs on its own.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { isPrivateNote, isPrivatePath, isVisible, listNotes, normalize, parseNote, stripPrivate, syncedFolder, writeFileAtomic } from './notes.mjs';
import { slug } from './ids.mjs';

export const ENGINE_PKG = 'obsidian-hybrid-search';
export const ENGINE_VERSION = '0.12.7';
export const SQLITE_PKG = 'better-sqlite3';
export const SQLITE_VERSION = '12.11.1';
export const DB_FILE = '.obsidian-hybrid-search.db';
export const POINTER = 'fewzhun-engine.json';
// Every setting 0.12.7 reads from the environment, except the two set below (dist/src/config.js).
export const SCRUB_RX = /^(OPENAI_|OBSIDIAN_)|^(LOCAL_EMBEDDING_MODEL|RERANKER_MODEL)$/i;

export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, ...opts });
  return {
    code: r.status, stdout: r.stdout || '', stderr: r.stderr || '',
    error: r.error ? (r.error.code || r.error.message) : null, signal: r.signal || null,
  };
}

// ---------- where things live ----------
const toPosix = (p) => String(p).replace(/\\/g, '/');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

// Machine-local data, never roaming: %LOCALAPPDATA%, $XDG_DATA_HOME (macOS: when set, else
// ~/Library/Application Support).
export function localDataDir({ env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  if (platform === 'win32') return env.LOCALAPPDATA || p.join(home, 'AppData', 'Local');
  if (platform === 'darwin') return env.XDG_DATA_HOME || p.join(home, 'Library', 'Application Support');
  return env.XDG_DATA_HOME || p.join(home, '.local', 'share');
}

// syncedFolder lives in notes.mjs (listNotes needs it for the cloud-only check); re-exported here.
export { syncedFolder };

// Fewzhun's local data folder. Refused when it would sit in a synced folder.
export function dataDir(opts = {}) {
  const base = localDataDir(opts);
  const dir = ((opts.platform || process.platform) === 'win32' ? path.win32 : path.posix).join(base, 'revxl', 'fewzhun-superengine');
  const synced = syncedFolder(dir, opts.env || process.env);
  if (synced) throw new Error(`Fewzhun's local data folder ${dir} is inside a synced folder (${synced}); the search index must stay on this computer. Point LOCALAPPDATA / XDG_DATA_HOME at a folder that does not sync.`);
  return dir;
}

export function workspaceSlug(workspace) {
  const abs = path.resolve(workspace);
  return `${slug(path.basename(abs), 40)}-${sha256(toPosix(abs).toLowerCase()).slice(0, 8)}`;
}

// Per-install working folder: local = <data>/workspaces/<install_id> (the config's own id, so a moved
// workspace keeps its approvals), or <workspace slug> for a config without one; server = root.
export const workDir = (cfg, opts = {}) => (cfg.mode === 'local' ? path.join(dataDir(opts), 'workspaces', cfg.install_id ? `id-${cfg.install_id}` : workspaceSlug(cfg.workspace)) : cfg.root);
// Where the engine is installed: local = <data>/engine (one per user); server = code_root.
export const engineDir = (cfg, opts = {}) => (cfg.mode === 'local' ? path.join(dataDir(opts), 'engine') : cfg.code_root);
// The engine's CLI. A server may name it (config `engine`); a local workspace never does, so a
// workspace config can never point Fewzhun at a script of its choosing.
export const enginePath = (cfg, opts = {}) => (cfg.mode !== 'local' && cfg.engine) || path.join(engineDir(cfg, opts), 'node_modules', ENGINE_PKG, 'dist', 'src', 'cli.js');

export function mirrorDir(cfg, spoke, opts = {}) {
  if (!cfg.spokes || !Object.hasOwn(cfg.spokes, spoke)) throw new Error(`no spoke called "${spoke}"`);
  return cfg.mode === 'local' ? path.join(workDir(cfg, opts), 'mirror', spoke) : path.join(cfg.root, 'spokes', spoke);
}

// ---------- running it ----------
const scrub = (base) => Object.fromEntries(Object.entries(base).filter(([k]) => !SCRUB_RX.test(k)));
export function engineEnv(dir, base = process.env) {
  const env = scrub(base);
  env.OBSIDIAN_VAULT_PATH = dir;
  env.OBSIDIAN_IGNORE_PATTERNS = '.obsidian/**'; // the mirror holds only notes; the default would drop templates/
  return env;
}

export function checkArgs(args) {
  if (args[0] === 'status' || args.some((a) => /^--(force|rerank)(=|$)/.test(String(a)))) throw new Error(`refused engine argument: ${args.join(' ')}`);
}

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

export function engineRun(cfg, spoke, args, { timeoutMs = 600000, ...opts } = {}) {
  checkArgs(args);
  let cli;
  try { cli = fs.realpathSync(enginePath(cfg, opts)); } catch {
    const e = new Error(`search engine not found at ${enginePath(cfg, opts)} (run setup to install it)`);
    e.code = 'ENGINE_MISSING';
    throw e;
  }
  // The Node that installed it: better-sqlite3 is built for that Node's ABI.
  const ptr = readJson(path.join(engineDir(cfg, opts), POINTER));
  const node = ptr && ptr.node && fs.existsSync(ptr.node) ? ptr.node : process.execPath;
  const dir = mirrorDir(cfg, spoke, opts);
  fs.mkdirSync(dir, { recursive: true });
  const r = run(node, [cli, ...args], { cwd: dir, env: engineEnv(dir, opts.env), timeout: timeoutMs });
  if (r.error || r.code !== 0) {
    const e = new Error(`engine ${args[0]} failed: ${r.error || r.signal || `exit ${r.code}`} ${r.stderr.trim().slice(-300)}`);
    e.code = 'ENGINE_FAILED';
    throw e;
  }
  return r;
}

// -> hits with posix paths; hits.engineCount = how many the engine returned (the window was full?).
// query: one string, or several (the question and its rephrasings), which the engine merges by RRF.
export function engineSearch(cfg, spoke, query, { mode = 'hybrid', limit = 24, timeoutMs = 20000, ...opts } = {}) {
  const qs = (Array.isArray(query) ? query : [query]).map(String);
  if (qs.some((q) => q.startsWith('-'))) throw new Error('a query may not start with "-"');
  const r = engineRun(cfg, spoke, ['search', ...qs, '--mode', String(mode), '--json', '--limit', String(limit)], { timeoutMs, ...opts });
  let hits;
  try { hits = JSON.parse(r.stdout || '[]'); } catch { throw new Error('engine returned something that is not JSON'); }
  if (!Array.isArray(hits)) throw new Error('engine returned something that is not a hit list');
  const out = hits.filter((h) => h && typeof h.path === 'string').map((h) => ({ ...h, path: toPosix(h.path) }));
  out.engineCount = hits.length;
  return out;
}

// One engine process for one spoke, for the length of one search: server/engine-worker.mjs loads the
// embedding model once, then answers every rephrasing (and any wider retry) of that search; close() ends it.
// Started the way engineRun starts the CLI (the installing Node, the mirror as cwd, the scrubbed env), never
// the way the server starts its long-lived workers. -> { search(q, { limit, mode }) -> hits, close() (settles once
// the process is gone, for a caller that wants its folder back) }.
const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'engine-worker.mjs');
export function engineSession(cfg, spoke, { timeoutMs = 20000, ...opts } = {}) {
  let cli;
  try { cli = fs.realpathSync(enginePath(cfg, opts)); } catch {
    const e = new Error(`search engine not found at ${enginePath(cfg, opts)} (run setup to install it)`);
    e.code = 'ENGINE_MISSING';
    throw e;
  }
  const ptr = readJson(path.join(engineDir(cfg, opts), POINTER));
  const node = ptr && ptr.node && fs.existsSync(ptr.node) ? ptr.node : process.execPath;
  const dir = mirrorDir(cfg, spoke, opts);
  fs.mkdirSync(dir, { recursive: true });
  const child = spawn(node, [WORKER, path.dirname(cli)], { cwd: dir, env: engineEnv(dir, opts.env), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const pending = new Map(); let seq = 0; let dead = null; let err = '';
  child.stderr.on('data', (d) => { err = (err + d).slice(-300); });
  child.stdin.on('error', () => { /* it died; exit reports it */ });
  const fail = (why) => { dead = why; for (const p of pending.values()) p.reject(Object.assign(new Error(`engine search failed: ${why} ${err.trim()}`), { code: 'ENGINE_FAILED' })); pending.clear(); };
  child.on('exit', (code, sig) => fail(sig || `exit ${code}`));
  child.on('error', (e) => fail(e.code || e.message));
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    let m = null;
    try { m = JSON.parse(line); } catch { return; }
    const p = m && pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.reject(Object.assign(new Error(`engine search failed: ${m.error}`), { code: 'ENGINE_FAILED' })); else p.resolve(m.results);
  });
  function search(q, { mode = 'hybrid', limit = 24 } = {}) {
    if (String(q).startsWith('-')) return Promise.reject(new Error('a query may not start with "-"'));
    if (dead) return Promise.reject(Object.assign(new Error(`engine search failed: ${dead} ${err.trim()}`), { code: 'ENGINE_FAILED' }));
    return new Promise((resolve, reject) => {
      const id = ++seq;
      // The first request also waits for the model to load, so its clock is the same as one CLI run's.
      const timer = setTimeout(() => { pending.delete(id); child.kill('SIGKILL'); reject(Object.assign(new Error(`engine search failed: timed out after ${timeoutMs} ms`), { code: 'ENGINE_FAILED' })); }, timeoutMs);
      pending.set(id, {
        resolve: (hits) => {
          clearTimeout(timer);
          if (!Array.isArray(hits)) return reject(new Error('engine returned something that is not a hit list'));
          const out = hits.filter((h) => h && typeof h.path === 'string').map((h) => ({ ...h, path: toPosix(h.path) }));
          out.engineCount = hits.length;
          return resolve(out);
        },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      child.stdin.write(`${JSON.stringify({ id, q: String(q), limit, mode: String(mode) })}\n`);
    });
  }
  return { search, close: () => new Promise((gone) => { if (dead) { gone(); return; } child.once('exit', gone); child.once('error', gone); child.stdin.end(); setTimeout(() => child.kill('SIGKILL'), 5000).unref(); }) };
}

// ---------- the mirror ----------
// The files an import left out of a spoke (Out by rule and Needs your call: { rel: reason }), kept in the
// install's work folder, never the workspace. The mirror and search hide them; each import rewrites the
// list for the files it saw, so a file taken in with --in leaves it.
export const outListFile = (cfg, spoke, opts = {}) => path.join(workDir(cfg, opts), 'import-out', `${encodeURIComponent(spoke)}.json`);
export function readOutList(cfg, spoke, opts = {}) {
  try { const j = JSON.parse(fs.readFileSync(outListFile(cfg, spoke, opts), 'utf8')); return j?.out && typeof j.out === 'object' ? j.out : {}; } catch { return {}; }
}
const onlineFile = (cfg, opts = {}) => path.join(workDir(cfg, opts), 'status', 'online-only.json');
// The spoke's notes that were online-only at the last reindex.
export const readOnline = (cfg, spoke, opts = {}) => { const l = cfg.mode === 'local' ? (readJson(onlineFile(cfg, opts)) || {})[spoke] : null; return Array.isArray(l) ? l : []; };
// The spoke's notes that its show rule lets through, as LF text without a BOM (the server sync's
// copies). Content compare, so no edit is missed; the engine's database files are never touched.
// Never in the mirror: notes under a private/ folder or marked pii/private/sensitive (the flags the
// import skips), files an import left out of the spoke (its out list) and <private> text. A cloud-only file is never
// opened; one that was here before keeps its last copy, so it is still found (0.2.5 review: search said "nothing" for it).
// Which ones are cloud-only is kept in status/online-only.json for search (readOnline).
export function syncMirror(cfg, spoke, opts = {}) {
  const dir = mirrorDir(cfg, spoke, opts);
  const sp = cfg.spokes[spoke];
  const want = new Map();
  const notes = listNotes(cfg.vault, sp.folders, opts);
  const left = readOutList(cfg, spoke, opts);
  let priv = 0; let leftOut = 0;
  for (const rel of notes) {
    if (isPrivatePath(rel)) { priv++; continue; }
    if (Object.hasOwn(left, rel)) { leftOut++; continue; }
    let text;
    try { text = stripPrivate(normalize(fs.readFileSync(path.join(cfg.vault, rel), 'utf8'))); } catch { continue; } // vanished mid-sync
    const { fm } = parseNote(text);
    if (isPrivateNote(fm)) { priv++; continue; }
    if (isVisible(fm, sp.policy)) want.set(rel, text);
  }
  let copied = 0; let removed = 0;
  for (const [rel, text] of want) {
    const dst = path.join(dir, rel);
    let old = null;
    try { old = fs.readFileSync(dst, 'utf8'); } catch { /* new */ }
    if (old === text) continue;
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(`${dst}.fz-tmp`, text);
    fs.renameSync(`${dst}.fz-tmp`, dst);
    copied++;
  }
  const online = new Set(notes.cloudOnly.filter((rel) => !isPrivatePath(rel) && !Object.hasOwn(left, rel)));
  const kept = new Set();
  for (const rel of listNotes(dir, [''], { cloudOnly: () => [] })) { // the mirror is local data, never cloud-only
    if (want.has(rel)) continue;
    if (online.has(rel)) { kept.add(rel); continue; }
    fs.unlinkSync(path.join(dir, rel));
    removed++;
  }
  if (cfg.mode === 'local') {
    const all = readJson(onlineFile(cfg, opts)) || {};
    if (JSON.stringify(all[spoke] ?? []) !== JSON.stringify([...online])) writeFileAtomic(onlineFile(cfg, opts), `${JSON.stringify({ ...all, [spoke]: [...online] })}\n`);
  }
  return { dir, files: want.size, copied, removed, private: priv, left_out: leftOut, cloud_only: notes.cloudOnly.length, not_searchable: online.size - kept.size, ...(notes.cloudError ? { cloud_error: notes.cloudError } : {}) };
}

// Mirror first, then an incremental reindex (never --force).
export function engineReindex(cfg, spoke, { timeoutMs = 600000, ...opts } = {}) {
  const mirror = syncMirror(cfg, spoke, opts);
  engineRun(cfg, spoke, ['reindex'], { timeoutMs, ...opts });
  return mirror;
}

// ---------- install (only when a caller asks) ----------
// npm's own script for this Node: the first place that has it (FEWZHUN-98). The place next to node stays first, so an
// install that worked goes on as it did. Homebrew keeps npm outside Node's own folder (<prefix>/Cellar/node/<version>):
// in <prefix>/lib, with a copy in that folder's libexec. Its fixed prefixes are tried too, because Claude Desktop can
// start with a short PATH; last, the npm on the PATH. prefixes = a test seam. -> { npm (or null), tried }.
export function findNpm(node, { env = process.env, platform = process.platform, prefixes = ['/opt/homebrew', '/usr/local'] } = {}) {
  const script = ['node_modules', 'npm', 'bin', 'npm-cli.js'];
  const inLib = (dir) => path.join(dir, 'lib', ...script);
  const own = path.dirname(path.dirname(node)); // <own>/bin/node
  const tried = [];
  if (platform === 'win32') tried.push(path.join(path.dirname(node), ...script));
  else {
    const brew = /^(.*)[\\/]Cellar[\\/]node[^\\/]*[\\/]/.exec(node);
    tried.push(inLib(own), ...(brew ? [inLib(brew[1]), inLib(path.join(own, 'libexec'))] : []), ...[env.HOMEBREW_PREFIX, ...prefixes].filter(Boolean).map(inLib));
    for (const dir of String(env.PATH || '').split(path.delimiter).filter(Boolean)) {
      try { const real = fs.realpathSync(path.join(dir, 'npm')); if (path.basename(real) === 'npm-cli.js') tried.push(real); } catch { /* no npm there */ }
    }
  }
  const places = [...new Set(tried)];
  return { npm: places.find((f) => fs.existsSync(f)) || null, tried: places };
}
// lockDir holds the pinned package.json + package-lock.json (the plugin ships them). They are
// checked for the one engine version and the better-sqlite3 override, copied in, and `npm ci` runs
// with the npm that belongs to `node` (findNpm). Already installed at this version: nothing runs.
export function installEngine(cfg, { lockDir, node = process.execPath, npmCli, runner = run, timeoutMs = 900000, ...opts } = {}) {
  const dir = engineDir(cfg, opts);
  const cli = enginePath(cfg, opts);
  const installed = () => (readJson(path.join(dir, 'node_modules', ENGINE_PKG, 'package.json')) || {}).version;
  const ptr = readJson(path.join(dir, POINTER));
  if (fs.existsSync(cli) && installed() === ENGINE_VERSION && ptr && ptr.node === node) return { dir, cli, node, version: ENGINE_VERSION, reused: true };
  if (!lockDir) throw new Error('installEngine needs lockDir (the folder with the pinned package.json and package-lock.json)');
  const pkg = readJson(path.join(lockDir, 'package.json'));
  if (!pkg || pkg.dependencies?.[ENGINE_PKG] !== ENGINE_VERSION || pkg.overrides?.[SQLITE_PKG] !== SQLITE_VERSION) {
    throw new Error(`${path.join(lockDir, 'package.json')} must pin ${ENGINE_PKG} ${ENGINE_VERSION} with the ${SQLITE_PKG} ${SQLITE_VERSION} override`);
  }
  if (!fs.existsSync(path.join(lockDir, 'package-lock.json'))) throw new Error(`no package-lock.json in ${lockDir}`);
  const { npm, tried } = npmCli ? { npm: fs.existsSync(npmCli) ? npmCli : null, tried: [npmCli] } : findNpm(node, opts);
  if (!npm) throw new Error(`npm was not found for ${node}. Looked in: ${tried.join(', ')}. npm comes with Node: install Node again (on a Mac with Homebrew: brew reinstall node), then try again`);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(lockDir, f), path.join(dir, f));
  const env = { ...scrub(opts.env || process.env), npm_config_update_notifier: 'false', npm_config_fund: 'false' };
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH'; // Windows spells it Path
  env[pathKey] = `${path.dirname(node)}${path.delimiter}${env[pathKey] || ''}`;
  const r = runner(node, [npm, 'ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: dir, env, timeout: timeoutMs });
  if (r.code !== 0 || !fs.existsSync(cli) || installed() !== ENGINE_VERSION) {
    throw new Error(`engine install failed: ${String(r.stderr || r.error || `found version ${installed() || 'none'}`).trim().split('\n').slice(-3).join(' ')}`);
  }
  fs.writeFileSync(path.join(dir, POINTER), `${JSON.stringify({ node, version: ENGINE_VERSION, installed_at: new Date().toISOString() }, null, 2)}\n`);
  return { dir, cli, node, version: ENGINE_VERSION, reused: false };
}
