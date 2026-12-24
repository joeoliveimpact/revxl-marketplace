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
import { FAKE_ENGINE, PLUGIN } from './helpers.mjs';
import { loadConfig } from '../../core/config.mjs';
import { engineDir, workDir } from '../../core/engine.mjs';
import { approvalPaths, ownerItems, pending } from '../../core/approvals.mjs';
import { DEFAULT_CUTOFF_DAYS, SAME_LESSON, fence, harvestLocal, itemKey, rankByStrength, readLedger, statusFile } from '../../core/harvest.mjs';
import { writeDraft } from '../../core/draft.mjs';
import { parseNote } from '../../core/notes.mjs';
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
    const deny = [`node ${CLI}`, `node "${fwd(PLUGIN)}/${CLI}" config set approvals.allow_any true`, `node "${fwd(PLUGIN)}/${CLI}"`, `python -c "print(open('${fwd(PLUGIN)}/${CLI}').read())"`,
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
    assert.deepEqual(Object.keys(j).sort(), ['cli', 'terms', 'version', 'written_at']);
    assert.deepEqual(j.terms, {}, 'no config here, so no terms entry');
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

test('FEWZHUN-110: the first session after an update from 0.2.2 tells the owner of an unsigned install once, in plain words, that the guard moved to standard mode; never a fresh install, a signed one, one set to strict, or an update from 0.2.3', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-notice-'));
  try {
    const key = Buffer.alloc(32, 7).toString('base64');
    const signing = { required: true, install: 'shop', public_keys: [{ id: 'k1', ed25519_public_key_b64: key }], signer_url: 'https://signer.example', token_file: 'tok' };
    const ws = (name, extra = {}) => {
      const dir = path.join(tmp, name);
      fs.mkdirSync(path.join(dir, '.claude', 'revxl'), { recursive: true });
      fs.writeFileSync(path.join(dir, '.claude', 'revxl', 'fewzhun.json'), JSON.stringify({ install_id: `${name}-0123456789`, spokes: { tips: { folders: ['70-Tips'] } }, ...extra }));
      return dir;
    };
    const [plain, second, signed, strict, fresh] = [ws('plain'), ws('second', { approvals: { approvers: [{ channel: 'chat', id: 'sam', name: 'Sam' }] } }), ws('signed', { approvals: { signing } }), ws('strict', { guard: { mode: 'strict' } }), ws('fresh')];
    const data = path.join(tmp, 'data', 'revxl', 'fewzhun-superengine');
    const cliJson = path.join(data, 'cli.json');
    // what a 0.2.2 box holds: its cli.json and one data folder per install it had (not the fresh one)
    for (const n of ['plain', 'second', 'signed', 'strict']) fs.mkdirSync(path.join(data, 'workspaces', `id-${n}-0123456789`), { recursive: true });
    const was = (version) => fs.writeFileSync(cliJson, JSON.stringify({ cli: 'x', version, written_at: 'x', terms: {} }));
    const said = (cwd) => { const { r } = runHook(PLUGIN, tmp, cwd); assert.equal(r.status, 0); assert.equal(r.stderr, ''); return r.stdout; };
    was('0.2.2');
    const out = JSON.parse(said(plain));
    assert.match(out.systemMessage, /safety guard now works in a lighter way/);
    assert.match(out.systemMessage, /ask Claude to switch it back; you will get a card to approve/);
    assert.doesNotMatch(out.systemMessage, /fewzhun |guard\.mode|config propose|0\.2\./, 'plain words for the owner: no command, setting name or version');
    assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
    assert.match(out.hookSpecificOutput.additionalContext, /config propose/, 'Claude is told how the owner switches back');
    // premortem fix 10: this install names no approver (set up before 0.2.3), so the card to switch back would be refused: Claude is told to name the approver first
    assert.match(out.hookSpecificOutput.additionalContext, /nobody is named to approve here yet.*first.*approvals\.approvers.*only after the owner has approved that/i);
    assert.notEqual(JSON.parse(fs.readFileSync(cliJson, 'utf8')).version, '0.2.2', 'cli.json is still written');
    assert.equal(said(plain), '', 'once: the next session there says nothing');
    assert.equal(said(fresh), '', 'an install made after the update is never told');
    assert.equal(said(signed), '', 'a signed install is not told');
    assert.equal(said(strict), '', 'an install set to strict did not change, so it is not told');
    const two = JSON.parse(said(second));
    assert.match(two.systemMessage, /lighter way/, 'another install from before the update is told at its own first session');
    assert.ok(/guard\.mode strict/.test(two.hookSpecificOutput.additionalContext) && !/nobody is named/i.test(two.hookSpecificOutput.additionalContext), 'an install that names an approver gets the plain switch-back step');
    assert.equal(said(second), '');
    // premortem fix 9: the used-up list is kept (empty), so the notice cannot come back
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data, 'guard-notice.json'), 'utf8')).installs, [], 'nothing left to tell, and the file stays');
    fs.mkdirSync(path.join(data, 'workspaces', 'id-fresh-0123456789'), { recursive: true }); // the fresh install has its data folder by now
    was('0.2.2'); // an older session, still on the 0.2.2 plugin, writes cli.json again
    assert.equal(said(plain), '', 'not shown a second time');
    assert.equal(said(fresh), '', 'and never to the install made after the update');
    // an update from 0.2.3 (already standard) and a first install (no cli.json) say nothing
    fs.rmSync(path.join(data, 'guard-notice.json')); // a box that never saw the update from 0.2.2
    was('0.2.3'); assert.equal(said(plain), '');
    assert.ok(!fs.existsSync(path.join(data, 'guard-notice.json')), 'an update from 0.2.3 makes no list');
    // no cli.json: with installs there already it is an update from 0.2.0 or 0.2.1, which wrote none (0.2.5, EGM nit 11); with none, a first install
    fs.rmSync(cliJson); assert.match(JSON.parse(said(plain)).systemMessage, /lighter way/);
    for (const f of [cliJson, path.join(data, 'guard-notice.json')]) fs.rmSync(f);
    fs.rmSync(path.join(data, 'workspaces'), { recursive: true }); assert.equal(said(plain), '');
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

test('WSSE Q20: cli.json carries each local install\'s resolved terms path (default, and a custom terms_file), kept across sessions in other workspaces', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-terms-'));
  try {
    const mk = (name, cfg) => { const ws = path.join(tmp, name); fs.mkdirSync(path.join(ws, '.claude', 'revxl'), { recursive: true }); fs.writeFileSync(path.join(ws, '.claude', 'revxl', 'fewzhun.json'), JSON.stringify(cfg)); return ws; };
    const a = mk('shop', { spokes: { tips: { folders: ['70-Tips'] } } });
    const b = mk('studio', { spokes: { tips: { folders: ['70-Tips'] } }, terms_file: 'vocab/terms.json' });
    runHook(PLUGIN, tmp, a);
    const { r, file } = runHook(PLUGIN, tmp, path.join(b));
    assert.equal(r.status, 0);
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(j.terms, { [path.resolve(a)]: path.join(a, '.claude', 'revxl', 'fewzhun-terms.json'), [path.resolve(b)]: path.resolve(b, 'vocab', 'terms.json') });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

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

// FEWZHUN-112 (0.2.4): approvals add-pane. The caller sends sha256 of its key on stdin and keeps the key; it never
// writes Fewzhun's data folder or reads its config. ONE owner card (the chat question box) registers it.
const ME = os.userInfo().username;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const keys = (o) => Object.keys(o).sort();
const TIP = (id, body) => `---\nid: ${id}\ntype: tip\ntitle: ${id}\nstatus: draft\n---\n${body}\n`;
// The person's answer in the question box, as Claude Code hands it to the PostToolUse hook.
const answer = (w, ask, pick = 'Approve') => spawnSync(process.execPath, [path.join(PLUGIN, 'hooks', 'approval-answer.mjs')], { cwd: w.ws, env: w.env, encoding: 'utf8', timeout: 20000,
  input: JSON.stringify({ session_id: 's', cwd: w.ws, hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', tool_input: ask, tool_response: { answers: { [ask.questions[0].question]: pick } } }) }).stdout;
const ADD = ['approvals', 'add-pane', '--session', 'wsse-pane', '--name', 'Sam', '--json'];

test('WSSE 112: approvals add-pane registers the pane through ONE owner card and returns what decide needs; decide keeps its 0.2.3 command line and output', () => {
  const w = localWs({ approvals: { approvers: [{ channel: 'chat', id: ME, name: 'Owner' }], channels: ['chat'] } });
  try {
    w.put('70-Tips/a.md', TIP('tip-a', 'Check the wear indicator first.'));
    w.put('70-Tips/b.md', TIP('tip-b', 'Torque the wheel nuts in a star pattern.'));
    const file = path.join(w.ws, '.claude', 'revxl', 'fewzhun.json');
    const before = fs.readFileSync(file, 'utf8');
    assert.equal(w.cli(['approvals', 'open', '--channel', 'pane', '--json']).json.pane_can_approve, false);
    // refused input: exit 2, { ok: false, error, exit }
    for (const [args, input] of [[['approvals', 'add-pane', '--json'], sha('K')], [['approvals', 'add-pane', '--session', 'bad id', '--json'], sha('K')], [ADD, 'K'], [ADD, '']]) {
      const bad = w.cli(args, input);
      assert.deepEqual([bad.code, keys(bad.json), bad.json.ok, bad.json.exit], [2, ['error', 'exit', 'ok'], false, 2], bad.out);
    }
    const a = w.cli(ADD, `${sha('K')}\n`);
    assert.equal(a.code, 0, a.out + a.err);
    assert.deepEqual(keys(a.json), ['ask', 'change', 'key_fp', 'nonce', 'ok', 'registered', 'session', 'session_rule', 'sha', 'show', 'user']);
    assert.deepEqual([a.json.ok, a.json.registered, a.json.user, a.json.session, a.json.key_fp], [true, false, ME, 'wsse-pane', sha(sha('K')).slice(0, 16)]);
    assert.ok(new RegExp(a.json.session_rule).test('wsse-pane'));
    assert.match(a.json.change, /^pane-[0-9a-f]{12}$/);
    assert.match(a.json.show, new RegExp(`^Fewzhun pane approver pane-[0-9a-f]{12}\\ninstall: .*\\nperson: Sam \\(this computer's user .*\\)\\npane session: wsse-pane\\npane key sha256: ${sha('K')}\\n`));
    assert.deepEqual(keys(a.json.ask.questions[0]), ['header', 'multiSelect', 'options', 'question']);
    assert.ok(a.json.ask.questions[0].question.endsWith(`[fz:${a.json.nonce}]`));
    assert.ok(!a.out.includes('"K"') && fs.readFileSync(file, 'utf8') === before, 'nothing changes before the owner answers');
    const again = w.cli(ADD, sha('K'));
    assert.deepEqual([again.json.change, again.json.nonce, again.json.ask], [a.json.change, a.json.nonce, a.json.ask], 'asking again is the same one card');
    assert.equal(w.cfg().approvals.approvers.length, 1);
    // the owner's answer: the approver, the pane channel and this session's key, in one approval
    assert.match(answer(w, a.json.ask), /Fewzhun recorded: approve pane-/);
    const ap = JSON.parse(fs.readFileSync(file, 'utf8')).approvals;
    assert.deepEqual(ap, { approvers: [{ channel: 'chat', id: ME, name: 'Owner' }, { channel: 'pane', id: ME, name: 'Sam' }], channels: ['chat', 'pane'] });
    const done = w.cli(ADD, sha('K'));
    assert.deepEqual([done.code, keys(done.json), done.json.registered], [0, ['key_fp', 'ok', 'registered', 'session', 'session_rule', 'user'], true]);
    // decide: the 0.2.3 command line and output; the registered key works press after press, a wrong one never
    const open = w.cli(['approvals', 'open', '--channel', 'pane', '--json']).json;
    assert.equal(open.pane_can_approve, true);
    assert.deepEqual(open.items.map((x) => x.id), ['tip-a', 'tip-b'], 'the decided card is gone');
    const press = (nonce, d, key) => w.cli(['approvals', 'decide', nonce, d, '--session', 'wsse-pane', '--json'], key);
    const no = press(open.items[0].nonce, 'approve', 'not-the-key');
    assert.deepEqual([no.code, keys(no.json), no.json.ok], [1, ['ok', 'reason'], false]);
    const p1 = press(open.items[0].nonce, 'approve', 'K'); const p2 = press(open.items[1].nonce, 'reject', 'K');
    for (const [p, id, d] of [[p1, 'tip-a', 'approve'], [p2, 'tip-b', 'reject']]) {
      assert.deepEqual([p.code, keys(p.json), p.json.ok, p.json.kind, p.json.id, p.json.decision], [0, ['decision', 'id', 'kind', 'ok', 'row'], true, 'note', id, d], p.out);
      assert.deepEqual([p.json.row.channel, p.json.row.approver_id, p.json.row.approver_name, p.json.row.receipt], ['pane', ME, 'Sam', { session: 'wsse-pane', key_fp: a.json.key_fp }]);
    }
    assert.equal(press(open.items[0].nonce, 'approve', 'K').code, 1, 'a decided item records nothing');
    // a new key for the session is a new card; until the owner answers, the old key stays the one on record
    const k2 = w.cli(ADD, sha('K2'));
    assert.deepEqual([k2.json.registered, k2.json.change !== a.json.change], [false, true]);
    assert.match(answer(w, k2.json.ask, 'Reject'), /Fewzhun recorded: reject pane-/);
    assert.equal(w.cli(ADD, sha('K')).json.registered, true);
  } finally { w.done(); }
  // the guard refuses add-pane and decide to Claude's own tools (Joe 12.22.26); the pane runs both as its own process
  const s = installs();
  try {
    const fz = `node "${fwd(PLUGIN)}/${CLI}"`;
    assert.match(s.installs[0].g('Bash', `printf '%s' '${sha('K')}' | ${fz} approvals add-pane --session wsse-pane --name "Sam" --json`), /only the pane's own program may run/);
    assert.ok(s.installs[0].g('Bash', `printf '%s' 'K' | ${fz} approvals decide abcdefgh12345678 approve --session wsse-pane --json`));
  } finally { s.done(); }
});

test('WSSE 112: after the pane\'s process ran add-pane, Claude asks the waiting card with approvals send (it never runs add-pane), and the answer registers the pane', () => {
  const w = localWs({ approvals: { approvers: [{ channel: 'chat', id: ME, name: 'Owner' }] } });
  try {
    const a = w.cli(ADD, sha('K')); // the pane's own process
    assert.deepEqual(w.cli(['approvals', 'pending', '--json']).json.owner.map((x) => x.id), [a.json.change]);
    const sent = w.cli(['approvals', 'send', '--channel', 'chat', '--id', a.json.change, '--json']);
    assert.equal(sent.code, 0, sent.out + sent.err);
    assert.match(answer(w, sent.json[0].ask), /Fewzhun recorded: approve pane-/);
    assert.equal(w.cli(ADD, sha('K')).json.registered, true);
  } finally { w.done(); }
});

test('WSSE 112: add-pane error cases: nobody here can answer the card (exit 1), signed approvals (exit 2); on an install with no approver at all the person at this computer answers it (FEWZHUN-105)', () => {
  // someone on the list can answer in Telegram, so the person here may not (0.2.5, D11: with nobody able to answer they may, who-approves.test.mjs)
  const other = localWs({ approvals: { approvers: [{ channel: 'telegram', id: '1001', name: 'Owner' }], telegram: { mode: 'bridge', outbox_file: 'o.jsonl', sent_file: 's.jsonl', taps_file: 't.jsonl' } } });
  try {
    const r = other.cli(ADD, sha('K'));
    assert.deepEqual([r.code, keys(r.json), r.json.ok], [1, ['ok', 'reason'], false], r.out);
    assert.match(r.json.reason, /is not an approver/);
  } finally { other.done(); }
  const key = Buffer.alloc(32, 7).toString('base64');
  const signed = localWs({ approvals: { signing: { required: true, install: 'studio', public_keys: [{ id: 'k1', ed25519_public_key_b64: key }], signer_url: 'https://signer.example', token_file: '.secrets/signer-token' } } });
  try {
    const r = signed.cli(ADD, sha('K'));
    assert.deepEqual([r.code, r.json.ok, r.json.exit], [2, false, 2], r.out);
  } finally { signed.done(); }
  const old = localWs({ approvals: undefined }); // a 0.2.2-shaped config: nobody may approve
  try {
    // the unlock is for the card that names who approves, nothing else
    const other = old.cli(['config', 'propose', 'approvals.allow_any', 'true', '--json']);
    assert.match(answer(old, other.json.ask), /did not record an answer: chat user .* is not an approver/);
    assert.equal(old.cfg().approvals.allow_any, false);
    const a = old.cli(ADD, sha('K'));
    assert.equal(a.code, 0, a.out + a.err);
    assert.match(answer(old, a.json.ask), /Fewzhun recorded: approve pane-/);
    // premortem fix 1 (ruling 4): that one answer also names the person as the approver in the chat, so the owner is not locked out
    assert.deepEqual(old.cfg().approvals.approvers, [{ channel: 'chat', id: ME, name: 'Sam' }, { channel: 'pane', id: ME, name: 'Sam' }]);
    assert.match(a.json.show, /Nobody is named to approve here yet, so approving also names this person as the approver in the chat\./, 'the card says so');
    assert.deepEqual(old.cfg().approvals.channels, [], 'an install that does not limit its channels is left that way');
    assert.equal(old.cli(ADD, sha('K')).json.registered, true);
    assert.ok(!old.cli(['check', '--json']).json.lines.some((l) => /nobody may approve/.test(l)));
    const later = old.cli(['config', 'propose', 'guard.mode', '"strict"', '--json']);
    assert.equal(later.code, 0, later.out + later.err);
    assert.match(answer(old, later.json.ask), /Fewzhun recorded: approve cfg-/, 'the owner can still answer a later settings card in the chat');
    assert.equal(old.cfg().guard.mode, 'strict');
  } finally { old.done(); }
  // an install that already names approvers: add-pane adds the pane approver only (no chat approver, no extra line on the card)
  const named = localWs({ approvals: { approvers: [{ channel: 'chat', id: ME, name: 'Owner' }] } });
  try {
    const a = named.cli(ADD, sha('K'));
    assert.ok(!/Nobody is named/.test(a.json.show));
    assert.match(answer(named, a.json.ask), /Fewzhun recorded: approve pane-/);
    assert.deepEqual(named.cfg().approvals.approvers, [{ channel: 'chat', id: ME, name: 'Owner' }, { channel: 'pane', id: ME, name: 'Sam' }]);
  } finally { named.done(); }
});

// premortem fix 4: the FEWZHUN-105 unlock is only for an install where nobody can answer. With approver A reachable in
// Telegram, this computer's user (not listed) answering a card that names approvers records nothing and changes nothing.
// (With A only at another computer, the person here may add themselves: D11, who-approves.test.mjs.)
test('FEWZHUN-105: on an install whose approver can answer in Telegram, another chat user cannot answer an approvers card (refused, config unchanged)', () => {
  const w = localWs({ approvals: { approvers: [{ channel: 'telegram', id: '1001', name: 'A' }], telegram: { mode: 'bridge', outbox_file: 'o.jsonl', sent_file: 's.jsonl', taps_file: 't.jsonl' } } });
  try {
    const file = path.join(w.ws, '.claude', 'revxl', 'fewzhun.json');
    const before = fs.readFileSync(file, 'utf8');
    const r = w.cli(['config', 'propose', 'approvals.approvers', JSON.stringify([{ channel: 'chat', id: ME, name: 'B' }]), '--json']);
    assert.equal(r.code, 0, r.out + r.err);
    const asked = w.cli(['approvals', 'send', '--channel', 'chat', '--id', r.json.change, '--json']); // asked here anyway
    assert.match(answer(w, asked.json[0].ask), /did not record an answer: chat user .* is not an approver/);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.equal(w.cli(['approvals', 'pending', '--json']).json.owner.length, 1, 'the card is still open, undecided');
  } finally { w.done(); }
});

// premortem fix 4: a registered pane key (approvals add-pane) is checked on every press: a wrong key, and no key, record nothing.
test('FEWZHUN-112: a registered pane key works press after press only as that key (checkPaneKey)', () => {
  const w = localWs();
  try {
    const cfg = w.cfg(); const o = { env: w.env };
    const reg = approvalPaths(cfg, o).paneRegistered;
    fs.mkdirSync(reg, { recursive: true });
    fs.writeFileSync(path.join(reg, 'wsse-pane.sha256'), `${sha('K')}\n`);
    for (let i = 0; i < 2; i++) assert.deepEqual(pane.checkPaneKey(cfg, { session: 'wsse-pane', paneKey: 'K' }, o), { ok: true, pane: { session: 'wsse-pane', key_fp: sha(sha('K')).slice(0, 16) } });
    for (const k of ['not-the-key', sha('K'), '']) assert.equal(pane.checkPaneKey(cfg, { session: 'wsse-pane', paneKey: k }, o).ok, false, k);
    assert.equal(pane.checkPaneKey(cfg, { session: 'other-session', paneKey: 'K' }, o).ok, false, 'another session has no key on record');
  } finally { w.done(); }
});

// The output shapes WSSE reads (FEWZHUN-112, "Done when" 3): a key added, renamed or dropped fails here first.
test('WSSE 112: the --json shapes WSSE reads are locked: approvals open --channel pane, approvals pending, check (harvest) and spoke list', async () => {
  const w = localWs({ harvest: { spoke: 'tips' } });
  try {
    w.put('70-Tips/a.md', TIP('tip-a', 'Check the wear indicator first.'));
    w.put('70-Tips/b.md', TIP('tip-b', 'Torque the wheel nuts in a star pattern.'));
    const cfg = w.cfg();
    const { openBuild } = await import('../../core/draft.mjs');
    openBuild(cfg, { spoke: 'tips', plan: 'one lesson', notes: pending(cfg, { env: w.env }).filter((d) => d.id === 'tip-b') }, { env: w.env });
    const open = w.cli(['approvals', 'open', '--channel', 'pane', '--json']);
    assert.equal(open.code, 0, open.err);
    assert.deepEqual(keys(open.json), ['approved_suggestions', 'items', 'pane_can_approve', 'pane_keys_dir', 'session_rule']);
    assert.deepEqual(open.json.items.map((x) => [x.kind, keys(x)]), [['note', ['id', 'kind', 'nonce', 'path', 'replaces', 'sha', 'spoke', 'title', 'what', 'why']],
      ['build', ['id', 'kind', 'nonce', 'notes', 'sha', 'spoke', 'title', 'what', 'why']]]);
    assert.deepEqual([typeof open.json.pane_can_approve, typeof open.json.pane_keys_dir, typeof open.json.session_rule, open.json.approved_suggestions], ['boolean', 'string', 'string', []]);
    const pend = w.cli(['approvals', 'pending', '--json']);
    assert.equal(pend.code, 0, pend.err);
    assert.deepEqual(keys(pend.json), ['no_id', 'no_spoke', 'owner', 'pending']);
    assert.deepEqual(pend.json.pending.map(keys), [['id', 'path', 'sha', 'spoke', 'title']]);
    assert.deepEqual(pend.json.owner.map(keys), [['card', 'created', 'id', 'install', 'kind', 'notes', 'plan', 'sample', 'sha', 'spoke']]); // card: 2 from 0.2.4 (premortem fix 2), 3 from 0.2.5
    assert.equal(pend.json.owner[0].card, 3);
    assert.deepEqual([pend.json.no_id, pend.json.no_spoke], [[], []]);
    const chk = w.cli(['check', '--json']);
    assert.deepEqual(keys(chk.json), ['harvest', 'lines', 'ok']);
    assert.deepEqual(chk.json.harvest, { set_up: true, spoke: 'tips', last_run: null, ok: null });
    assert.ok(typeof chk.json.ok === 'boolean' && chk.json.lines.every((l) => typeof l === 'string'));
    const spokes = w.cli(['spoke', 'list', '--json']);
    assert.equal(spokes.code, 0, spokes.err);
    assert.deepEqual(spokes.json, [{ spoke: 'tips', policy: 'curated', folders: ['70-Tips'], readers: [], decay: null, outputs: 0, description: '' }]);
  } finally { w.done(); }
});

// FEWZHUN-96: the local harvest. A summary in WSSE's format 1.
const summary = (sid, top, sections, { status = 'closed', format = 1 } = {}) => [
  '---', ...(format == null ? [] : [`format: ${format}`]), `session_id: ${sid}`, ...(top ? [`top_session_id: ${top}`] : []), 'title: A session', `status: ${status}`, 'updated: 2026-12-08T09:10:00Z', 'transcript: none', 'plugin_version: 0.17.0', '---',
  ...['Decisions', 'Findings', 'Fixes', 'Troubleshooting', 'Changes', 'Tools used', 'Open items'].flatMap((s) => [`## ${s}`, ...(sections[s] || ['- none'])]), ''].join('\n');
const A = 'aaaaaaaa-1111-4111-8111-111111111111'; const B = 'bbbbbbbb-2222-4222-8222-222222222222'; const C = 'cccccccc-3333-4333-8333-333333333333'; const D = 'dddddddd-4444-4444-8444-444444444444';
// The gate's scorer, faked: lessons about the same thing score 0.9 (above the floor); "near" ones 0.7; the rest 0.5.
const group = (x) => (/restart the engine/i.test(x) ? 'engine' : /pane key/i.test(x) ? 'pane' : null);
const fakeScorer = () => { const t = new Map(); return { add: (k, x) => t.set(k, x), reindex: () => {}, text: (k) => t.get(k),
  search: (x) => [...t].map(([key, y]) => ({ key, semantic: group(x) && group(x) === group(y) ? 0.9 : /oil/i.test(x) && /oil/i.test(y) ? 0.7 : 0.5 })) }; };
function harvestWs(yml = 'layout: 2\n') {
  const w = localWs({ harvest: { spoke: 'tips' } });
  if (yml !== null) w.put('.claude/workspace.yml', yml);
  w.put(`sessions/2026-12-01-${A.slice(0, 8)}.md`, summary(A, A, {
    Decisions: ['- Keep the harvest local; run `fewzhun check` with $HOME set, a=b, REVXL. [lasting]', '- retracts: Use port 8080 for SearXNG'],
    Findings: ['- [rule] Shell reads of the work folder are blocked; use the Read tool.'],
    Fixes: ['- Restart the engine after a reindex failure.'],
    Troubleshooting: ['- The pane key file must be written before the press.'],
    Changes: ['- scripts/build.py: new [lasting]'], 'Tools used': ['- Restart the engine after a reindex failure.'], 'Open items': ['- [ ] OI-aaaaaaaa-1 (P0) Run the probe'] }));
  w.put(`sessions/archive/2026-12-02-${B.slice(0, 8)}.md`, summary(B, B, { Fixes: ['- Restart the engine whenever a reindex fails.'] }));
  w.put(`sessions/2026-12-03-${C.slice(0, 8)}.md`, summary(C, A, { Troubleshooting: ['- Write the pane key file before pressing.'] })); // A's side session
  w.put('sessions/2026-12-04-eeeeeeee.md', summary('eeeeeeee-x', 'eeeeeeee-x', { Decisions: ['- An open session. [lasting]'] }, { status: 'in-progress' }));
  w.put('sessions/2026-12-04-ffffffff.md', summary('ffffffff-x', 'ffffffff-x', { Decisions: ['- No format line. [lasting]'] }, { format: null }));
  w.put('sessions/kickoff-2026-12-04.md', summary('k', 'k', { Decisions: ['- A kickoff file. [lasting]'] }));
  return w;
}

test('WSSE 96: a fixture summaries folder arrives as one approval batch; a lesson seen in one top session is held, in a second it is proposed; a rerun creates nothing', async () => {
  const w = harvestWs();
  try {
    const cfg = w.cfg(); const o = { env: w.env }; const sc = fakeScorer(); // one index, kept across runs like the engine's
    const r = await harvestLocal(cfg, { scorer: sc, today: '2026-12-08', ...o }); // a named day: the default cutoff counts from the first run (FEWZHUN-107)
    assert.equal(r.ok, true, r.reason);
    const drafts = pending(cfg, o);
    const fm = (id) => parseNote(fs.readFileSync(path.join(w.ws, drafts.find((d) => d.id === id)?.path ?? 'none'), 'utf8')).fm;
    assert.equal(r.created, 3, JSON.stringify(r));
    const owner = ownerItems(cfg, o);
    assert.equal(owner.length, 1, 'one approval for the batch');
    assert.equal(owner[0].kind, 'build'); assert.equal(r.build, owner[0].id);
    assert.equal(owner[0].notes.length, 2, 'the lasting decision and the proposed lesson; the rule is asked one by one');
    assert.deepEqual(drafts.map((d) => fm(d.id).type), ['rule'], 'only the rule waits on its own');
    assert.deepEqual(fm(drafts[0].id).sources, ['wsse:aaaaaaaa@2026-12-01']);
    assert.ok(drafts[0].text.includes('Shell reads of the work folder are blocked') && !/\[rule\]/i.test(drafts[0].text));
    const onBuild = owner[0].notes.map((n) => n.id);
    assert.ok(onBuild.some((id) => /restart-the-engine-whenever/.test(id)), `the second session's wording is drafted: ${onBuild}`);
    assert.ok(onBuild.some((id) => /keep-the-harvest-local/.test(id)));
    assert.equal(r.held, 1, 'one lesson waits (pane key): a top session and its own side session count once');
    assert.equal(r.skipped, 1, 'the file without format: 1');
    const st = JSON.parse(fs.readFileSync(statusFile(cfg, o), 'utf8'));
    assert.deepEqual([st.ok, st.created, st.blocked, st.denied, st.skipped, st.build], [true, 3, 0, 0, 1, r.build]);
    const again = await harvestLocal(cfg, { scorer: sc, ...o });
    assert.deepEqual([again.ok, again.created, again.build, again.held], [true, 0, null, 0]);
    assert.equal(ownerItems(cfg, o).length, 1, 'a rerun sends nothing');
    // A third top session: the engine lesson was already proposed (never again); the pane-key lesson reaches 2 tops.
    w.put(`sessions/2026-12-05-${D.slice(0, 8)}.md`, summary(D, D, { Fixes: ['- Restart the engine if reindex fails again.'], Troubleshooting: ['- The pane key must be on disk before the press.'] }));
    const third = await harvestLocal(cfg, { scorer: sc, today: '2026-12-08', ...o });
    assert.equal(third.created, 1, JSON.stringify(third));
    assert.equal(ownerItems(cfg, o).length, 2, 'its own build');
    assert.ok(/pane-key/.test(ownerItems(cfg, o).find((x) => x.id === third.build).notes[0].id));
  } finally { w.done(); }
});

test('WSSE 96: fences fail closed (workspace.yml layout and privacy.feed_fewzhun); no harvest spoke exits quietly; a log spoke is refused; --ask-model joins a near miss on a yes and never on a failed call', async () => {
  const runs = [['no workspace.yml', null, 0], ['no layout', 'title: x\n', 0], ['layout 1', 'layout: 1\n', 0], ['bad yaml privacy', 'layout: 2\nprivacy: nope\n', 0],
    ...['false', 'no', 'False', '"false"', 'false  # note', ''].flatMap((v) => [[`block ${v}`, `layout: 2\nprivacy:\n  feed_fewzhun: ${v}\n`, 0], [`flow ${v}`, `layout: 2\nprivacy: {redact_client_names: true, feed_fewzhun: ${v}}\n`, 0]]),
    ['layout 3 + true # note', 'layout: 3\nprivacy:\n  redact_client_names: false\n  feed_fewzhun: true  # note\n', 3], ['flow true', 'layout: 2\nprivacy: {feed_fewzhun: true}\n', 3]];
  for (const [name, yml, want] of runs) {
    const w = harvestWs(yml);
    try {
      const r = await harvestLocal(w.cfg(), { scorer: fakeScorer(), env: w.env });
      assert.equal(r.created, want, `${name}: ${r.reason}`);
      if (!want) assert.equal(ownerItems(w.cfg(), { env: w.env }).length, 0, name);
    } finally { w.done(); }
  }
  const w = localWs({ spokes: { tips: { folders: ['70-Tips'], policy: 'curated' }, log: { folders: ['80-Log'], policy: 'log' } } });
  try {
    w.put('.claude/workspace.yml', 'layout: 2\n');
    const none = w.cli(['harvest', 'local', '--json']);
    assert.deepEqual([none.code, none.json.ok, none.json.created], [0, true, 0], none.out + none.err);
    assert.match(none.json.reason, /no harvest spoke/);
    const cfg = { ...w.cfg(), harvest: { spoke: 'log' } };
    assert.match((await harvestLocal(cfg, { env: w.env })).reason, /needs a curated one/);
    // --ask-model: two oil lessons score 0.7 (under the floor, above NEAR)
    const c2 = { ...w.cfg(), harvest: { spoke: 'tips' } };
    w.put(`sessions/2026-12-01-${A.slice(0, 8)}.md`, summary(A, A, { Fixes: ['- Check the oil level cold.'] }));
    w.put(`sessions/2026-12-02-${B.slice(0, 8)}.md`, summary(B, B, { Fixes: ['- Read the oil dipstick only on a cold engine.'] }));
    const sc = fakeScorer();
    let asked = 0;
    const failing = async () => { asked++; throw new Error('boom'); };
    const r1 = await harvestLocal(c2, { scorer: sc, askModel: true, claude: failing, today: '2026-12-08', env: w.env });
    assert.deepEqual([r1.created, r1.held, r1.model_errors, asked], [0, 2, 1, 1], 'a failed call is never a yes');
    w.put(`sessions/2026-12-03-${C.slice(0, 8)}.md`, summary(C, C, { Fixes: ['- Oil: check it cold.'] }));
    const yes = async () => ({ text: '{"same": true}' });
    const r2 = await harvestLocal(c2, { scorer: sc, askModel: true, claude: yes, today: '2026-12-08', env: w.env });
    assert.equal(r2.created, 1, JSON.stringify(r2));
  } finally { w.done(); }
});

test('harvest: its own sameness threshold (premortem F9), a comment line never hides feed_fewzhun: false (EGM S-S6), a cutoff that is not YYYY-MM-DD stops the run (S-S7)', async () => {
  assert.equal(SAME_LESSON, 0.82);
  // the search floor is not the harvest's number: two lessons at 0.83 are the same even under a 0.9 search floor
  const w = harvestWs();
  try {
    const c = { ...w.cfg(), search: { floor: 0.9 } };
    const sc = (() => { const t = new Map(); return { add: (k, x) => t.set(k, x), reindex: () => {}, text: (k) => t.get(k), search: () => [...t.keys()].map((key) => ({ key, semantic: 0.83 })) }; })();
    w.put(`sessions/2026-12-05-${D.slice(0, 8)}.md`, summary(D, D, { Fixes: ['- Something else entirely.'] }));
    const r = await harvestLocal(c, { scorer: sc, env: w.env });
    assert.ok(r.ok && r.created >= 2, JSON.stringify(r));
  } finally { w.done(); }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-fence-'));
  try {
    fs.mkdirSync(path.join(dir, '.claude'));
    for (const [yml, open] of [['layout: 2\nprivacy:\n# owners: keep this off\n  feed_fewzhun: false\n', false], ['layout: 2\nprivacy:\n  # a note\n  feed_fewzhun: true\n', true],
      ['layout: 2\nprivacy:\n# note\nother: 1\n  feed_fewzhun: false\n', true]]) {
      fs.writeFileSync(path.join(dir, '.claude', 'workspace.yml'), yml);
      assert.equal(fence(dir) === null, open, yml);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  for (const [cutoff, ok] of [['12.01.26', false], [20261201, false], ['2026-12-01', true], [null, true]]) {
    const v = harvestWs();
    try {
      const r = await harvestLocal({ ...v.cfg(), harvest: { spoke: 'tips', cutoff } }, { scorer: fakeScorer(), env: v.env });
      assert.equal(r.ok, ok, `${cutoff}: ${r.reason}`);
      if (!ok) assert.match(r.reason, /harvest\.cutoff must be a day written YYYY-MM-DD/);
    } finally { v.done(); }
  }
});

test('harvest: newest sessions first (Joe 12.13.26): the per-run cap takes the most recent lesson, older ones wait', async () => {
  const w = harvestWs();
  try {
    w.put(`sessions/2026-12-05-${D.slice(0, 8)}.md`, summary(D, D, { Decisions: ['- The newest lesson of all. [lasting]'] }));
    const r = await harvestLocal({ ...w.cfg(), harvest: { spoke: 'tips', max_items: 1 } }, { scorer: fakeScorer(), env: w.env });
    assert.ok(r.ok && r.created === 1 && r.left > 0, JSON.stringify(r));
    assert.match(r.drafts[0], /newest/i, 'the one draft comes from the newest summary');
  } finally { w.done(); }
  // A draft a crashed run already wrote (no ledger, no card) rejoins the run even outside the newest-first window.
  const v = harvestWs();
  try {
    const cfg = { ...v.cfg(), harvest: { spoke: 'tips', max_items: 1 } };
    const text = 'Keep the harvest local; run `fewzhun check` with $HOME set, a=b, REVXL.';
    const key = itemKey({ id8: A.slice(0, 8), date: '2026-12-01' }, text);
    const pre = await writeDraft(cfg, { title: 'Keep the harvest local', body: text, type: 'decision', spoke: 'tips', source: 'wsse:aaaaaaaa@2026-12-01', fields: { harvest_key: key } }, { env: v.env });
    assert.ok(pre.ok && pre.written, JSON.stringify(pre));
    v.put(`sessions/2026-12-05-${D.slice(0, 8)}.md`, summary(D, D, { Decisions: ['- The newest lesson of all. [lasting]'] }));
    const r = await harvestLocal(cfg, { scorer: fakeScorer(), env: v.env });
    assert.ok(r.ok && r.build, JSON.stringify(r));
    assert.ok(ownerItems(cfg, { env: v.env }).find((x) => x.id === r.build).notes.some((n) => n.id === pre.id), 'the crashed run\'s draft is on the card');
    assert.ok(!r.drafts.includes(pre.id), 'and it is not written again');
  } finally { v.done(); }
});

// FEWZHUN-107: a history longer than the cap. Three old summaries (three top sessions) hold the same lesson, one
// old summary holds a hand-marked decision, and eight newer ones hold one unrelated lesson each.
const ODD = ['Label the paint tins by room.', 'Grease the gate hinge in spring.', 'Count the till every Friday.', 'Order flour before the holiday rush.',
  'Sweep the loading bay at close.', 'Check the fridge seal monthly.', 'Rotate the stock by date.', 'Wipe the display glass at lunch.'];
function longHistory() {
  const w = localWs({ harvest: { spoke: 'tips', max_items: 4 } });
  w.put('.claude/workspace.yml', 'layout: 2\n');
  const one = (date, id8, sections) => w.put(`sessions/${date}-${id8}.md`, summary(`${id8}-x`, `${id8}-x`, sections));
  one('2025-03-01', 'old00001', { Fixes: ['- Restart the engine after a reindex failure.'] });
  one('2025-04-01', 'old00002', { Fixes: ['- Restart the engine whenever a reindex fails.'] });
  one('2025-05-01', 'old00003', { Fixes: ['- Restart the engine if the reindex fails again.'] });
  one('2025-06-01', 'old00004', { Decisions: ['- Quotes are valid for thirty days. [lasting]'] });
  ODD.forEach((x, i) => one(`2026-01-0${i + 1}`, `odd0000${i + 1}`, { Findings: [`- ${x}`] }));
  return w;
}

test('harvest 107: before the first run a scan reads the whole history and takes the strongest lessons first; each draft links to its source summaries; no index note; the drafts wait on one approval', async () => {
  const w = longHistory();
  try {
    const cfg = w.cfg(); const o = { env: w.env };
    const r = await harvestLocal(cfg, { scorer: fakeScorer(), today: '2026-12-08', ...o });
    assert.equal(r.ok, true, r.reason);
    assert.deepEqual(r.scan, { summaries: 12, items: 12, lessons: 2, dropped: 0 }, 'the scan read all 12 summaries; 2 lessons are strong (one in 3 sessions, one hand-marked)');
    assert.equal(r.created, 2, `the cap is 4 lessons and the 8 newest items are unrelated: only a scan reaches the old lessons. ${JSON.stringify(r)}`);
    assert.equal(r.left, 0, 'the old unrelated items are not queued for later runs');
    const files = fs.readdirSync(path.join(w.ws, '70-Tips')).sort();
    assert.equal(files.length, 2, `the two drafts and nothing else (no index note): ${files}`);
    const notes = files.map((f) => parseNote(fs.readFileSync(path.join(w.ws, '70-Tips', f), 'utf8')));
    const lesson = notes.find((n) => /Restart the engine/.test(n.body)); const marked = notes.find((n) => /thirty days/.test(n.body));
    assert.deepEqual(lesson.fm.related, ['[[2025-03-01-old00001]]', '[[2025-04-01-old00002]]', '[[2025-05-01-old00003]]'], 'a wikilink to every summary the lesson came from');
    assert.deepEqual(lesson.fm.sources, ['wsse:old00001@2025-03-01', 'wsse:old00002@2025-04-01', 'wsse:old00003@2025-05-01']);
    assert.deepEqual([marked.fm.related, marked.fm.sources], [['[[2025-06-01-old00004]]'], ['wsse:old00004@2025-06-01']]);
    assert.deepEqual(notes.map((n) => n.fm.status), ['draft', 'draft'], 'nothing is approved by the harvest');
    const owner = ownerItems(cfg, o);
    assert.deepEqual([owner.length, owner[0].kind, owner[0].notes.length], [1, 'build', 2], 'both drafts wait on ONE approval');
    assert.match(owner[0].plan, /^first harvest \(12 session summaries read, the strongest lessons first\): 2 note\(s\) on this one approval/);
    assert.equal(fs.existsSync(path.join(w.ws, 'sessions', '2025-03-01-old00001.md')), true, 'the links point at files that exist');
  } finally { w.done(); }
});

test('harvest 107: after the scan the cap and newest-first hold, and with no harvest.cutoff set later runs read from 30 days before the first run (no backfill; a long gap between runs loses nothing); a cutoff that is set wins', async () => {
  const w = longHistory();
  try {
    const cfg = w.cfg(); const o = { env: w.env }; const sc = fakeScorer();
    await harvestLocal(cfg, { scorer: sc, today: '2026-12-08', ...o });
    assert.equal(DEFAULT_CUTOFF_DAYS, 30);
    assert.equal(Object.keys(readLedger(cfg, o).items).length, 6, 'the scan run took 4 lessons (its cap): 3 items of the engine lesson, the marked one, 2 unrelated');
    // No cutoff set: the 6 old unrelated items the scan left (January) stay where they are, run after run.
    const quiet = await harvestLocal(cfg, { scorer: sc, today: '2027-03-01', ...o });
    assert.deepEqual([quiet.ok, quiet.scan, quiet.created, quiet.left, Object.keys(readLedger(cfg, o).items).length], [true, null, 0, 0, 6], 'one scan only, and no backfill');
    // New summaries, harvested months later: the cap takes the newest first, the older one waits; one dated a day before the window is left alone.
    for (const [date, id8, text] of [['2026-11-07', 'new00000', 'Too old by one day.'], ['2026-12-06', 'new00001', 'The older new decision.'], ['2026-12-07', 'new00002', 'The newest decision of all.']]) {
      w.put(`sessions/${date}-${id8}.md`, summary(`${id8}-x`, `${id8}-x`, { Decisions: [`- ${text} [lasting]`] }));
    }
    const one = { ...cfg, harvest: { spoke: 'tips', max_items: 1 } };
    const later = await harvestLocal(one, { scorer: sc, today: '2027-03-01', ...o });
    assert.deepEqual([later.created, later.left], [1, 1], JSON.stringify(later));
    assert.match(later.drafts[0], /newest/, 'newest first');
    const next = await harvestLocal(one, { scorer: sc, today: '2027-03-01', ...o });
    assert.match(next.drafts[0], /older-new/);
    assert.deepEqual([next.created, next.left], [1, 0], 'the 2026-11-07 summary is one day outside the default window');
    // A cutoff the owner set is used as written: the run goes back to that day (cap and newest-first as ever).
    const back = await harvestLocal({ ...cfg, harvest: { spoke: 'tips', cutoff: '2026-01-05', max_items: 50 } }, { scorer: sc, today: '2027-03-01', ...o });
    assert.equal(back.ok, true, back.reason);
    assert.equal(Object.keys(readLedger(cfg, o).items).length, 6 + 2 + 1 + 2, 'the too-old decision and January 5th and 6th (the scan took the 7th and 8th)');
  } finally { w.done(); }
});

test('harvest 107: a ledger from before the scan existed (0.2.3) gets its scan on the next run; an explicit cutoff limits the scan too', async () => {
  const w = longHistory();
  try {
    const cfg = w.cfg(); const o = { env: w.env };
    const r = await harvestLocal({ ...cfg, harvest: { spoke: 'tips', cutoff: '2025-05-01', max_items: 4 } }, { scorer: fakeScorer(), today: '2026-12-08', ...o });
    assert.deepEqual(r.scan, { summaries: 10, items: 10, lessons: 1, dropped: 0 }, 'summaries before the cutoff are not read: the engine lesson has one session left, so only the marked one is strong');
    assert.equal(r.created, 1, JSON.stringify(r));
  } finally { w.done(); }
  const v = longHistory();
  try {
    const cfg = v.cfg(); const o = { env: v.env };
    const file = path.join(workDir(cfg, o), 'harvest', 'ledger.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ v: 1, items: { 'odd00008-2026-01-08-000000000000': { state: 'seen', lesson: 'lesson-x', top: 'odd00008-x' } }, lessons: { 'lesson-x': { tops: ['odd00008-x'], state: 'waiting' } } }));
    const r = await harvestLocal(cfg, { scorer: fakeScorer(), today: '2026-12-08', ...o });
    assert.ok(r.scan && r.created === 2, JSON.stringify(r));
    assert.ok(readLedger(cfg, o).scan?.at, 'the ledger remembers that the scan ran');
  } finally { v.done(); }
});

test('WSSE 96: harvest local through the CLI, with the engine as the gate\'s scorer (fake engine), reads the summaries itself; a second run sends nothing', () => {
  const w = harvestWs();
  try {
    const cfg = w.cfg();
    const dst = path.join(engineDir(cfg, { env: w.env }), 'node_modules', 'obsidian-hybrid-search');
    fs.mkdirSync(dst, { recursive: true });
    fs.cpSync(path.dirname(path.dirname(FAKE_ENGINE)), path.join(dst, 'dist'), { recursive: true });
    // The fake engine matches a lesson that contains the query and reads its meaning score from the text.
    w.put(`sessions/2026-12-06-${D.slice(0, 8)}.md`, summary(D, D, { Fixes: ['- Clear the cache fake_semantic: 0.95'] }));
    w.put('sessions/2026-12-07-99999999.md', summary('99999999-x', '99999999-x', { Fixes: ['- Clear the cache fake_semantic: 0.95'] }));
    const r = w.cli(['harvest', 'local', '--json']);
    assert.equal(r.code, 0, r.out + r.err);
    assert.equal(r.json.ok, true, r.json.reason);
    assert.equal(r.json.created, 3, JSON.stringify(r.json));
    const again = w.cli(['harvest', 'local', '--json']);
    assert.deepEqual([again.code, again.json.created, again.json.build], [0, 0, null]);
    const chk = w.cli(['check', '--json']);
    assert.deepEqual([chk.json.harvest.set_up, chk.json.harvest.spoke, chk.json.harvest.ok], [true, 'tips', true]);
  } finally { w.done(); }
});

// 0.2.4 premortem 7: the scan spent its cap on copies of the most repeated lesson (rank-cap-probe.mjs: 31 strong
// lessons, the 50 items taken covered 5) and told nobody about the rest. Joe 12.22.26: the cap counts lessons.
test('harvest 107: the scan\'s cap counts lessons (two items each first, at most two items per lesson of the cap), and the strong lessons that did not fit are counted', () => {
  const lesson = (n) => `lesson${n} alpha${n} bravo${n} charlie${n} delta${n} echo${n}`;
  const items = [];
  for (let i = 0; i < 40; i++) items.push({ text: `${lesson(0)} variant${i}`, top: `top-a${i}` }); // one lesson seen in 40 sessions
  for (let L = 1; L <= 30; L++) for (let j = 0; j < 3; j++) items.push({ text: `${lesson(L)} take${j}`, top: `top-${L}-${j}` }); // 30 lessons, 3 sessions each
  const all = rankByStrength(items, 50);
  assert.deepEqual([new Set(all.items.slice(0, all.take).map((it) => /lesson(\d+)/.exec(it.text)[1])).size, all.dropped], [31, 0], 'a cap of 50 holds all 31 lessons');
  assert.equal(all.take, 100, 'copies fill the room that is left, never past two items per lesson of the cap');
  const r = rankByStrength(items, 25);
  assert.equal(r.items.length, items.length, 'nothing is removed, only reordered');
  assert.equal(r.take, 50);
  const taken = r.items.slice(0, r.take);
  const per = new Map();
  for (const it of taken) { const n = /lesson(\d+)/.exec(it.text)[1]; per.set(n, [...(per.get(n) || []), it.top]); }
  assert.equal(per.size, 25, 'a cap of 25 is 25 lessons, two items each');
  for (const tops of per.values()) assert.equal(new Set(tops).size, 2, 'from two different sessions, so the 2-session gate passes');
  assert.deepEqual([r.lessons, r.dropped], [31, 6]);
  // Room to spare: a lesson's other copies still come in ahead of the one-session items, so every source is linked.
  const few = rankByStrength([{ text: 'odd one out here', top: 'z' }, ...items.slice(0, 5)], 50);
  assert.deepEqual([few.items.slice(0, 5).every((it) => /lesson0/.test(it.text)), few.take, few.dropped], [true, 6, 0]);
  // A hand-marked item is drafted on its own, so each one is a lesson of its own under the cap: never more drafts than the cap.
  const marked = Array.from({ length: 6 }, (_, i) => ({ text: `never push the release branch ${i}`, top: `m${i}`, rule: true }));
  const m = rankByStrength(marked, 4);
  assert.deepEqual([m.take, m.lessons, m.dropped], [4, 6, 2], 'cold reader 12.22.26: a hand-marked item that did not fit is counted, never left out in silence');
});

test('harvest 107: the first run reports the strong lessons it left out, in the status and in the CLI line', () => {
  const w = localWs({ harvest: { spoke: 'tips', max_items: 2 } });
  try {
    w.put('.claude/workspace.yml', 'layout: 2\n');
    const cfg = w.cfg();
    const dst = path.join(engineDir(cfg, { env: w.env }), 'node_modules', 'obsidian-hybrid-search');
    fs.mkdirSync(dst, { recursive: true });
    fs.cpSync(path.dirname(path.dirname(FAKE_ENGINE)), path.join(dst, 'dist'), { recursive: true });
    ['Clear the cache', 'Grease the hinge', 'Label the tins'].forEach((x, i) => { for (let j = 1; j <= 3; j++) w.put(`sessions/2025-0${i + 1}-0${j}-rep${i}000${j}.md`, summary(`rep${i}000${j}-x`, `rep${i}000${j}-x`, { Fixes: [`- ${x} fake_semantic: 0.95`] })); });
    const r = w.cli(['harvest', 'local']);
    assert.equal(r.code, 0, r.out + r.err);
    assert.match(r.out, /first run: 9 summaries read, 2 strong lesson\(s\) taken first; 1 more strong lesson\(s\) did not fit and were left out/);
    const st = JSON.parse(fs.readFileSync(statusFile(cfg, { env: w.env }), 'utf8'));
    assert.deepEqual([st.created, st.scan], [2, { summaries: 9, items: 9, lessons: 3, dropped: 1 }], JSON.stringify(st));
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
