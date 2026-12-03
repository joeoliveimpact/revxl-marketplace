// sync.mjs: vault -> spokes on a server. Pull the client's notes repo (read-only deploy key,
// fast-forward only), copy each spoke's SHOWN notes (the spoke's own show rule, core/notes.mjs) from
// its folders into <root>/spokes/<spoke>/ (core/engine.mjs syncMirror: real copies, LF, no BOM, no
// private/ notes or <private> text), delete copies whose source became hidden or vanished, then
// reindex only the spokes that changed (incremental: never --force, never status). A spoke whose
// reindex failed stays pending and is retried next run. Writes <state dir>/status/sync.json either way.
import fs from 'node:fs';
import path from 'node:path';
import { syncGitPaths } from './config.mjs';
import { engineRun, run, syncMirror } from '../core/engine.mjs';
import { syncStatusDir } from './status.mjs';

function removeEmptyDirs(dir, keep) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const d = path.join(dir, e.name);
    removeEmptyDirs(d, false);
  }
  if (!keep && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
}

export function gitPull(cfg, runner = run) {
  const vault = path.resolve(cfg.root, 'vault');
  const safe = syncGitPaths(cfg).flatMap((p) => ['-c', `safe.directory=${p}`]);
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: cfg.sync.git_config || '/etc/fewzhun-box/sync.gitconfig',
    GIT_TERMINAL_PROMPT: '0',
    GIT_SSH_COMMAND: `ssh -i ${cfg.sync.deploy_key} -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new`,
  };
  const git = (args) => {
    const r = runner('git', [...safe, ...args], { env, timeout: 300000 });
    if (r.error || r.code !== 0) throw new Error(`git ${args.find((a) => !a.startsWith('-') && a !== vault)} failed: ${r.error || `exit ${r.code}`} ${r.stderr.trim().slice(-300)}`);
    return r;
  };
  if (fs.existsSync(path.join(vault, '.git'))) { git(['-C', vault, 'pull', '--ff-only', '--quiet']); return 'pulled'; }
  if (fs.existsSync(vault) && fs.readdirSync(vault).length) throw new Error(`${vault} has files but is not a git clone; move them away or turn sync off`);
  git(['clone', '--quiet', '--', cfg.sync.repo, vault]);
  return 'cloned';
}

// One spoke: returns { files, copied, removed }.
export function copySpoke(cfg, spoke) {
  const m = syncMirror(cfg, spoke);
  fs.mkdirSync(m.dir, { recursive: true });
  if (m.removed) removeEmptyDirs(m.dir, true);
  return { files: m.files, copied: m.copied, removed: m.removed };
}

export function sync(cfg, { log = () => {} } = {}) {
  process.umask(0o007);
  const statusDir = syncStatusDir();
  const statusFile = path.join(statusDir, 'sync.json');
  let prev = {};
  try { prev = JSON.parse(fs.readFileSync(statusFile, 'utf8')); } catch { /* first run */ }
  const pending = new Set((prev.pending || []).filter((s) => cfg.spokes[s]));
  const st = { job: 'sync', started: new Date().toISOString(), ok: false, git: null, spokes: {}, pending: [], errors: [] };
  const save = () => {
    fs.mkdirSync(statusDir, { recursive: true });
    // ok + ts + reason: the same shape the graph/harvest jobs and the failure alert use.
    const data = { ...st, ts: new Date().toISOString(), ...(st.errors.length ? { reason: st.errors.join('; ').slice(0, 500) } : {}), pending: [...pending] };
    fs.writeFileSync(`${statusFile}.tmp`, `${JSON.stringify(data, null, 2)}\n`);
    fs.renameSync(`${statusFile}.tmp`, statusFile);
  };
  try {
    if (cfg.sync.enabled) { st.git = gitPull(cfg); log(`git: ${st.git}`); }
    if (!fs.existsSync(path.join(cfg.root, 'vault'))) throw new Error(`no vault folder at ${path.join(cfg.root, 'vault')} (turn sync on, or put the notes there)`);
    for (const s of Object.keys(cfg.spokes)) {
      st.spokes[s] = copySpoke(cfg, s);
      if (st.spokes[s].copied || st.spokes[s].removed) pending.add(s);
      log(`${s}: ${st.spokes[s].files} shown note(s), ${st.spokes[s].copied} copied, ${st.spokes[s].removed} removed`);
    }
    save(); // pending is on disk before any reindex, so a crash mid-reindex retries next run
    for (const s of [...pending]) {
      try {
        engineRun(cfg, s, ['reindex']);
        pending.delete(s);
        log(`${s}: reindexed`);
      } catch (e) { st.errors.push(`${s}: ${e.message}`); log(`${s}: reindex failed: ${e.message}`); }
    }
    st.ok = !st.errors.length;
  } catch (e) {
    st.errors.push(e.message);
  }
  st.finished = new Date().toISOString();
  save();
  return { ...st, pending: [...pending] };
}
