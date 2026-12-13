// The WSSE contract (references/shared-format.md, "WSSE contract"): what workspace-superengine relies on.
// FEWZHUN-91: a program that never runs the CLI may name its path; FEWZHUN-92: WSSE's exact CLI shapes pass
// on a strict (unsigned) and a narrow (signed) install; FEWZHUN-95: the SessionStart hook writes cli.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PLUGIN } from './helpers.mjs';
import { loadConfig } from '../../core/config.mjs';
import { workDir } from '../../core/engine.mjs';
import { guardCheck } from '../../hooks/guard.mjs';
import * as pane from '../../adapters/pane.mjs';

const fwd = (p) => p.replace(/\\/g, '/');
const CLI = ['cli', 'fewzhun.mjs'].join('/');

// An unsigned local install (strict) and a signed one (narrow), data and home in tmp. plugin = the guard's root.
function installs(plugin = PLUGIN) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-wsse-'));
  const data = path.join(tmp, 'data'); const home = path.join(tmp, 'home');
  const env = { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data, HOME: home, USERPROFILE: home };
  delete env.FEWZHUN_CONFIG; delete env.FEWZHUN_BOX_CONFIG;
  const key = Buffer.alloc(32, 7).toString('base64');
  const mk = (name, signed) => {
    const ws = path.join(tmp, name); const file = path.join(ws, '.claude', 'revxl', 'fewzhun.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.mkdirSync(path.join(ws, '.secrets'), { recursive: true });
    fs.writeFileSync(path.join(ws, '.secrets', 'signer-token'), 'tok');
    const approvals = signed ? { signing: { required: true, install: name, public_keys: [{ id: 'k1', ed25519_public_key_b64: key }], signer_url: 'https://signer.example', token_file: '.secrets/signer-token' } }
      : { telegram: { mode: 'bot', token_file: '.secrets/signer-token', chat_id: '1' } };
    fs.writeFileSync(file, JSON.stringify({ install_id: `${name}-0123456789`, spokes: { tips: { folders: ['70-Tips'] } }, approvals }));
    const wd = workDir(loadConfig({ dir: ws, env }), { env });
    fs.mkdirSync(path.join(wd, 'approvals', 'pending'), { recursive: true });
    return { name, ws, g: (tool_name, command) => guardCheck({ tool_name, tool_input: { command }, cwd: ws }, { env, serverFiles: [], plugin }) };
  };
  return { tmp, installs: [mk('shop', false), mk('studio', true)], done: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}
const call = (c) => (Array.isArray(c) ? c : ['Bash', c]);
const judge = (s, list) => s.installs.flatMap((i) => list.map(call).map(([tool, cmd]) => ({ who: `${i.name}: ${cmd.slice(0, 140)}`, r: i.g(tool, cmd) })));

test('WSSE 91: a program that never runs the CLI may name its path (git grep, grep, rg, ls, cat, type, Get-Content, findstr); a real run outside the skills\' shapes is still denied', () => {
  const s = installs();
  try {
    const allow = [`git grep -n "${CLI}"`, `git grep -n ${CLI} -- plugins`, `grep -rn "${CLI}" plugins`, `rg "${CLI}" plugins`, `rg -n ${CLI}`,
      `ls ${CLI}`, `cat ${CLI}`, `type ${CLI}`, ['PowerShell', `Get-Content ${CLI}`], `findstr /n search ${CLI}`, `findstr /n "${CLI}" README.md`,
      'ls ~/AppData/Local/revxl', 'git grep -n revxl'];
    const deny = [`node ${CLI}`, `node "${fwd(PLUGIN)}/${CLI}" jev ask x`, `node "${fwd(PLUGIN)}/${CLI}"`, `python -c "print(open('${fwd(PLUGIN)}/${CLI}').read())"`,
      'findstr /s tok .secrets', 'findstr /s /i tok .', 'findstr /si tok .'];
    assert.deepEqual(judge(s, allow).filter((x) => x.r).map((x) => `${x.who} -> ${x.r.slice(0, 120)}`), [], 'wrongly denied');
    assert.deepEqual(judge(s, deny).filter((x) => !x.r).map((x) => x.who), [], 'wrongly allowed');
  } finally { s.done(); }
});

const SHAPES = (fz) => [`${fz} search "brake noise" --brief`, `${fz} search "brake noise" "squeal" --spokes tips --limit 5 --json`, `${fz} approvals pending --json`, `${fz} check --json`,
  `printf '%s' 'Refunds over 50 need the owner.' | ${fz} draft --spoke tips --type tip --title "Refund rule" --source wsse:9f3c2a1b@2026-12-08`,
  `cat summary-body.txt | ${fz} draft --spoke tips --type tip --title "Refund rule" --source wsse:9f3c2a1b@2026-12-08`,
  `${fz} draft --spoke tips --type tip --title "Refund rule" --source wsse:9f3c2a1b@2026-12-08 <<'EOF'\nRefunds over 50 need the owner.\nEOF`,
  `${fz} draft --build --spoke tips --plan "import the session lessons"`];

test('WSSE 92: search, approvals pending --json, check --json, draft (body on stdin by a pipe and a heredoc, --source wsse:<id>@<date>) and draft --build --plan pass on a strict and a narrow install', () => {
  const s = installs();
  try {
    assert.deepEqual(judge(s, SHAPES(`node "${fwd(PLUGIN)}/${CLI}"`)).filter((x) => x.r).map((x) => `${x.who} -> ${x.r.slice(0, 120)}`), [], 'wrongly denied');
  } finally { s.done(); }
});

// Runs the SessionStart hook of the plugin at root with its data folder in tmp; -> { r, file, dir }.
function runHook(root, tmp, cwd = tmp) {
  const data = path.join(tmp, 'data');
  const env = { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data, HOME: path.join(tmp, 'home'), USERPROFILE: path.join(tmp, 'home') };
  delete env.FEWZHUN_CONFIG; delete env.FEWZHUN_BOX_CONFIG;
  const r = spawnSync(process.execPath, [path.join(root, 'hooks', 'cli-pointer.mjs')], { cwd, env, input: '{}', encoding: 'utf8', timeout: 10000 });
  const dir = path.join(data, 'revxl', 'fewzhun-superengine');
  return { r, dir, file: path.join(dir, 'cli.json') };
}

test('WSSE 95: session start writes cli.json (cli path, plugin version, written_at) with no config, replaces an old one whole, says nothing and exits 0', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-clijson-'));
  try {
    const { r, dir, file } = runHook(PLUGIN, tmp);
    assert.equal(r.status, 0); assert.equal(r.stdout, ''); assert.equal(r.stderr, '');
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(Object.keys(j).sort(), ['cli', 'version', 'written_at']);
    assert.equal(path.resolve(j.cli), path.resolve(PLUGIN, 'cli', 'fewzhun.mjs'));
    assert.ok(fs.existsSync(j.cli));
    assert.equal(j.version, JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8')).version);
    assert.match(j.written_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    fs.writeFileSync(file, '{"cli": "old"');
    assert.equal(runHook(PLUGIN, tmp).r.status, 0);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).cli, j.cli, 'a broken old file is replaced');
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('cli.json')), ['cli.json'], 'no temporary file is left');
    // A data folder that cannot be made: still silent, still exit 0.
    const blocked = path.join(tmp, 'blocked'); fs.writeFileSync(blocked, 'x');
    const r2 = spawnSync(process.execPath, [path.join(PLUGIN, 'hooks', 'cli-pointer.mjs')], { cwd: tmp, env: { ...process.env, LOCALAPPDATA: blocked, XDG_DATA_HOME: blocked }, input: '', encoding: 'utf8', timeout: 10000 });
    assert.equal(r2.status, 0); assert.equal(r2.stdout + r2.stderr, '');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

// A local workspace with a curated tips spoke and the current OS user as a pane approver; data and home in tmp.
// -> { ws, env, cfg(), cli(args, input) -> { code, json, out, err }, put, done }.
function localWs(extra = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-wsse-ws-'));
  const ws = path.join(tmp, 'ws'); const data = path.join(tmp, 'data'); const home = path.join(tmp, 'home');
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, LOCALAPPDATA: data, XDG_DATA_HOME: data, HOME: home, USERPROFILE: home, TEMP: process.env.TEMP, TMP: process.env.TMP };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const put = (rel, text) => { const f = path.join(ws, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return text; };
  put('.claude/revxl/fewzhun.json', JSON.stringify({ install_id: 'wsse-test-0123', spokes: { tips: { folders: ['70-Tips'], policy: 'curated' } },
    approvals: { approvers: [{ channel: 'pane', id: os.userInfo().username, name: 'Owner' }] }, ...extra }));
  const cli = (args, input = '') => {
    const r = spawnSync(process.execPath, [path.join(PLUGIN, 'cli', 'fewzhun.mjs'), ...args], { cwd: ws, env, input, encoding: 'utf8', timeout: 60000, windowsHide: true });
    let json = null;
    try { json = JSON.parse(r.stdout); } catch { /* text */ }
    return { code: r.status, json, out: r.stdout, err: r.stderr };
  };
  return { ws, env, data, cli, put, cfg: () => loadConfig({ dir: ws, env }), done: () => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }) };
}

test('WSSE 93: approvals open --channel pane --json lists cards with one nonce each (twice, same nonce); a press with a key in pane_keys_dir approves it; the item leaves the listing', () => {
  const w = localWs();
  try {
    w.put('70-Tips/brake-tip.md', '---\nid: brake-tip\ntype: tip\ntitle: Brake squeal\nstatus: draft\n---\nCheck the wear indicator first.\n');
    const a = w.cli(['approvals', 'open', '--channel', 'pane', '--json']);
    const b = w.cli(['approvals', 'open', '--channel', 'pane', '--json']);
    assert.equal(a.code, 0, a.err);
    assert.deepEqual(Object.keys(a.json).sort(), ['approved_suggestions', 'items', 'pane_can_approve', 'pane_keys_dir', 'session_rule']);
    assert.deepEqual(a.json.items.map((x) => [x.kind, x.id, x.title, x.what]), [['note', 'brake-tip', 'Brake squeal', 'Check the wear indicator first.']]);
    assert.equal(b.json.items[0].nonce, a.json.items[0].nonce);
    assert.equal(a.json.pane_can_approve, true);
    fs.mkdirSync(a.json.pane_keys_dir, { recursive: true });
    fs.writeFileSync(path.join(a.json.pane_keys_dir, 'sess-1.sha256'), crypto.createHash('sha256').update('KEY1').digest('hex'));
    // The press itself is the pane's own child process (the CLI's pane subcommand runs exactly this function).
    const d = pane.approve(w.cfg(), { session: 'sess-1', paneKey: 'KEY1', nonce: a.json.items[0].nonce, decision: 'approve' }, { env: w.env });
    assert.deepEqual([d.ok, d.kind, d.id, d.decision, d.row.channel], [true, 'note', 'brake-tip', 'approve', 'pane'], d.reason);
    assert.deepEqual(w.cli(['approvals', 'open', '--channel', 'pane', '--json']).json.items, []);
    assert.equal(w.cli(['approvals', 'open', '--json']).code, 2, 'the channel is named');
  } finally { w.done(); }
});

test('WSSE 92+95: after an update (a cache folder with a new version) cli.json names the new root, and that path in WSSE\'s shapes passes the new session\'s guard', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-update-'));
  try {
    const root = path.join(tmp, 'cache', 'revxl-marketplace', 'fewzhun-superengine', '9.9.9');
    for (const d of ['core', 'hooks', 'cli', 'lib', '.claude-plugin']) fs.cpSync(path.join(PLUGIN, d), path.join(root, d), { recursive: true });
    const pj = path.join(root, '.claude-plugin', 'plugin.json');
    fs.writeFileSync(pj, JSON.stringify({ ...JSON.parse(fs.readFileSync(pj, 'utf8')), version: '9.9.9' }));
    runHook(PLUGIN, tmp);
    const { r, file } = runHook(root, tmp);
    assert.equal(r.status, 0);
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(j.version, '9.9.9');
    assert.equal(path.resolve(j.cli), path.resolve(root, 'cli', 'fewzhun.mjs'));
    const s = installs(root);
    try {
      assert.deepEqual(judge(s, SHAPES(`node "${fwd(j.cli)}"`)).filter((x) => x.r).map((x) => `${x.who} -> ${x.r.slice(0, 120)}`), [], 'wrongly denied');
    } finally { s.done(); }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
