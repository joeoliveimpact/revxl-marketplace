// Shared test helpers: a throwaway box (root, etc, config, tokens) and a running server on 127.0.0.1.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkConfig, loadConfig } from '../../core/config.mjs';
import { approvalPaths, openRequest, record } from '../../core/approvals.mjs';

// Records a Telegram decision the way a real tap lands: a card sent (request + sent-card row with the
// receipt's message id), then the decision carrying that card's nonce. -> record()'s result.
export function tgRecord(cfg, d, opts = {}) {
  const nonce = openRequest(cfg, d, 'telegram', {}, opts).nonce;
  const sent = approvalPaths(cfg, opts).sent;
  fs.mkdirSync(path.dirname(sent), { recursive: true });
  fs.appendFileSync(sent, `${JSON.stringify({ nonce, message_id: d.receipt?.message_id })}\n`);
  return record(cfg, { ...d, nonce }, opts);
}

export const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FAKE_ENGINE = path.join(PLUGIN, 'tests', 'fixtures', 'fake-engine', 'dist', 'src', 'cli.js');
export const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

export function makeBox(extra = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fbx-test-'));
  const root = path.join(tmp, 'root');
  const etc = path.join(tmp, 'etc');
  fs.mkdirSync(etc, { recursive: true });
  fs.mkdirSync(path.join(tmp, 'log'), { recursive: true });
  const cfg = {
    tokens_dir: path.join(etc, 'tokens'),
    root, bind: '127.0.0.1', port: 0, timezone: 'UTC', log_dir: path.join(tmp, 'log'), engine: FAKE_ENGINE,
    timeout_ms: 4000, max_procs: 2, warm: 'all',
    spokes: { guidance: { folders: ['Guidance'], decay: 'never' }, log: { folders: ['Calls'], decay: true }, ops: { folders: ['Ops'], decay: false } },
    readers: { bot: { spokes: ['guidance', 'log'], view: true }, workers: { spokes: ['guidance'], view: false }, admin: { spokes: ['guidance', 'log', 'ops'], view: true } },
    ...extra,
  };
  const file = path.join(etc, 'brain.json');
  fs.writeFileSync(file, `${JSON.stringify(cfg, null, 2)}\n`);
  const state = path.join(tmp, 'state');
  const env = { ...process.env, FEWZHUN_BOX_CONFIG: file, FEWZHUN_BOX_STATE_DIR: state };
  delete env.FEWZHUN_CONFIG;
  return { tmp, root, etc, file, cfg, env, state, log: path.join(tmp, 'log', 'queries.jsonl') };
}

export function addToken(box, name) {
  return execFileSync(process.execPath, [path.join(PLUGIN, 'cli', 'tokens.mjs'), 'add', name], { env: box.env, encoding: 'utf8' });
}
export const tokenOf = (box, name) => fs.readFileSync(path.join(box.etc, 'tokens', name), 'utf8').trim();

// A note at <root>/vault/<rel> (what the search re-reads) and its copy in <root>/spokes/<spoke>/<rel>
// (what the engine indexes; sync makes it on a real server). rel is vault-relative.
export function note(root, spoke, rel, fm, body = 'zebra crossing notes') {
  const text = `---\n${Object.entries(fm).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n${body}\n`;
  for (const f of [path.join(root, 'vault', rel), path.join(root, 'spokes', spoke, rel)]) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  }
}

export async function startServer(box) {
  const srv = spawn(process.execPath, [path.join(PLUGIN, 'server', 'brain-server.mjs')], {
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, FEWZHUN_BOX_CONFIG: box.file, FEWZHUN_BOX_STATE_DIR: box.state },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errOut = '';
  srv.stderr.on('data', (d) => { errOut += d; });
  const base = await new Promise((resolve, reject) => {
    let out = '';
    srv.stdout.on('data', (d) => { out += d; const m = /listening on ([\d.]+):(\d+)/.exec(out); if (m) resolve(`http://${m[1]}:${m[2]}`); });
    srv.on('exit', (c) => reject(new Error(`server exited ${c}: ${errOut}`)));
    setTimeout(() => reject(new Error(`server did not start: ${errOut}`)), 10000);
  });
  const stop = async () => {
    const pids = [];
    try {
      for (const l of fs.readFileSync(path.join(box.root, 'starts.log'), 'utf8').trim().split('\n')) {
        const pid = Number(l.split(' ')[1]);
        if (!Number.isInteger(pid) || pid <= 0) continue;
        try { process.kill(pid, 'SIGKILL'); pids.push(pid); } catch { /* gone */ }
      }
    } catch { /* no workers */ }
    if (srv.exitCode === null && srv.signalCode === null) {
      const exited = new Promise((res) => srv.once('exit', res));
      srv.kill();
      await exited;
    }
    // Windows can retain file handles briefly after TerminateProcess returns.
    for (let i = 0; i < 100 && pids.some((pid) => { try { process.kill(pid, 0); return true; } catch { return false; } }); i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  return { base, stop, stderr: () => errOut };
}

export async function get(base, p, token) {
  const r = await fetch(base + p, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text, headers: r.headers };
}

// Deletes a throwaway folder, trying again for up to 10 s. When the server is killed, Windows ends its engine workers
// a moment later, and until then their folder can't be deleted (EPERM). rmSync's own maxRetries does not cover that
// on Node 24: it gives up at once. More likely on a busy PC (12.24.26: 4 of 21 runs before the review fixes, 5 of 18 after them).
export function rmTree(dir) {
  for (const end = Date.now() + 10000; ;) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch (e) {
      if (!['EPERM', 'EBUSY', 'ENOTEMPTY', 'EACCES'].includes(e.code) || Date.now() > end) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}
export const cleanup = (box) => rmTree(box.tmp);

// A local workspace with a tips spoke, its own data folder, and the approvals settings given.
export function approvalsInstall(approvals = {}, extra = {}) {
  const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
  const ws = tmp('fz-appr-ws-');
  const data = tmp('fz-appr-data-');
  const home = tmp('fz-appr-home-');
  const cfg = checkConfig({ spokes: { tips: { folders: ['70-Tips'], description: 'Practical repair tips.' } }, approvals, ...extra }, { mode: 'local', workspace: ws });
  const env = { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data };
  for (const k of ['OPENROUTER_API_KEY', 'JEV_API_BASE', 'FEWZHUN_CONFIG', 'FEWZHUN_BOX_CONFIG']) delete env[k];
  const opts = { env, home };
  const put = (rel, text) => { const f = path.join(ws, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return text; };
  const done = () => { for (const d of [ws, data, home]) rmTree(d); };
  return { ws, data, home, cfg, env, opts, put, done };
}

// A local workspace used through its own processes, as a session does: the command line, the hook that reads the
// person's answer and the session-start hook. The approvals settings are the ones given; data and home are in tmp.
export function cliWs(approvals, extra = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-cli-ws-'));
  const ws = path.join(tmp, 'ws'); const data = path.join(tmp, 'data'); const home = path.join(tmp, 'home');
  fs.mkdirSync(home, { recursive: true });
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, LOCALAPPDATA: data, XDG_DATA_HOME: data, HOME: home, USERPROFILE: home, TEMP: process.env.TEMP, TMP: process.env.TMP };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const put = (rel, text) => { const f = path.join(ws, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  const file = put('.claude/revxl/fewzhun.json', JSON.stringify({ install_id: 'cli-ws-0123456789', spokes: { tips: { folders: ['70-Tips'], policy: 'curated' } }, ...(approvals ? { approvals } : {}), ...extra }));
  const node = (script, input, more = {}) => spawnSync(process.execPath, script, { cwd: ws, env: { ...env, ...more }, input, encoding: 'utf8', timeout: 120000, windowsHide: true });
  const context = (r) => { try { return JSON.parse(r.stdout).hookSpecificOutput.additionalContext; } catch { return r.stdout; } };
  const w = { tmp, ws, env, data, put, file, opts: { env },
    raw: () => JSON.parse(fs.readFileSync(file, 'utf8')), cfg: () => loadConfig({ dir: ws, env }),
    cli: (args, input = '', more = {}) => { const r = node([path.join(PLUGIN, 'cli', 'fewzhun.mjs'), ...args], input, more); let json = null; try { json = JSON.parse(r.stdout); } catch { /* text */ } return { code: r.status, json, out: r.stdout, err: r.stderr }; },
    answer: (ask, pick = 'Approve', more = {}) => context(node([path.join(PLUGIN, 'hooks', 'approval-answer.mjs')], JSON.stringify({ session_id: 's', cwd: ws, hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', tool_use_id: 't1', tool_input: ask, tool_response: { answers: { [ask.questions[0].question]: pick } } }), more)),
    start: (more = {}) => context(node([path.join(PLUGIN, 'hooks', 'brain-context.mjs')], JSON.stringify({ hook_event_name: 'SessionStart', cwd: ws }), more)),
    draft: (id, body = 'Check the wear indicator first.') => put(`70-Tips/${id}.md`, `---\nid: ${id}\ntype: tip\ntitle: ${id}\nstatus: draft\n---\n${body}\n`),
    done: () => rmTree(tmp) };
  return w;
}

// What a person reads of a Telegram card: the tags off, the escapes back.
export const plainCard = (h) => h.replace(/<[^>]*>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
