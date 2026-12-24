// hooks/guard.mjs in standard mode (0.2.3, Joe 12.12, FEWZHUN-101): the default guard.mode blocks four dangers
// (recording an approval, changing owner-only settings, disabling the guard, wiping the brain) and lets everything else
// pass; guard.mode strict keeps the 0.2.2 rules (guard.test.mjs runs those). The owner's "allow once" (guardDecide,
// fewzhun guard allow-once, core/approvals useGuardGrant) lets one blocked call run once, within 10 minutes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PLUGIN } from './helpers.mjs';
import { checkConfig, loadConfig, ownerOnlyKey } from '../../core/config.mjs';
import { workDir } from '../../core/engine.mjs';
import { guardCall, guardDir, guardSha, ownerItemText, ownerItems, noteSha, pruneGuardRecords, readRows, approvalPaths, useGuardGrant } from '../../core/approvals.mjs';
import * as chat from '../../adapters/chat.mjs';
import * as pane from '../../adapters/pane.mjs';
import { guardCheck, guardDecide, overrideDanger } from '../../hooks/guard.mjs';

const USER = os.userInfo().username;
const fwd = (p) => p.replace(/\\/g, '/');
const CLI = path.join(PLUGIN, 'cli', 'fewzhun.mjs');
const fz = `node "${fwd(CLI)}"`;
// Written in pieces so no installed guard reads this test file as running them.
const PARTS = ['approvals', 'then', 'decide'];
const DEC = `${PARTS[0]} ${PARTS[2]}`; // the pane's command
const ADD = `${PARTS[0]} ${['add', 'pane'].join('-')}`; // the pane's other command (0.2.4 premortem 11, Joe 12.22.26)
const CFG = ['.claude', 'revxl', 'fewzhun.json'].join('/');
const PLUG = `${['fewzhun', 'superengine'].join('-')}@m`;
const OFF = ['disable', 'All', 'Hooks'].join('');

// A local install in standard mode (no guard key): chat and pane approvers, a Telegram bridge's taps and sent files,
// a graph for spoke tips; signed: signing required with a token file instead. mode: 'strict' sets guard.mode.
function install({ signed = false, mode } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-std-'));
  const ws = path.join(tmp, 'shop'); const data = path.join(tmp, 'data'); const home = path.join(tmp, 'home');
  const file = path.join(ws, '.claude', 'revxl', 'fewzhun.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(path.join(ws, '.secrets'), { recursive: true });
  const token = path.join(ws, '.secrets', 'signer-token'); fs.writeFileSync(token, 'tok');
  const bot = path.join(tmp, 'bot');
  const approvals = signed
    ? { signing: { required: true, install: 'shop', public_keys: [{ id: 'k1', ed25519_public_key_b64: Buffer.alloc(32, 7).toString('base64') }], signer_url: 'https://signer.example', token_file: '.secrets/signer-token' } }
    : { approvers: [{ channel: 'chat', id: USER, name: 'Owner' }, { channel: 'pane', id: USER, name: 'Owner' }],
      telegram: { mode: 'bridge', taps_file: path.join(bot, 'taps.jsonl'), sent_file: path.join(bot, 'sent.jsonl'), outbox_file: path.join(bot, 'outbox.jsonl'), token_file: '.secrets/signer-token' } };
  fs.writeFileSync(file, JSON.stringify({ ...(mode ? { guard: { mode } } : {}), install_id: 'shop-0123456789',
    spokes: { tips: { folders: ['70-Tips'], policy: 'curated', outputs: [{ kind: 'claude-rules', dir: '.claude/rules' }] } }, approvals }));
  const env = { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data, HOME: home, USERPROFILE: home };
  for (const k of ['FEWZHUN_CONFIG', 'FEWZHUN_BOX_CONFIG', 'OPENROUTER_API_KEY', 'JEV_API_BASE']) delete env[k];
  const cfg = loadConfig({ dir: ws, env });
  const wd = workDir(cfg, { env });
  fs.mkdirSync(path.join(wd, 'approvals', 'pending'), { recursive: true });
  fs.mkdirSync(path.join(wd, 'graphs', 'tips'), { recursive: true });
  fs.writeFileSync(path.join(wd, 'graphs', 'tips', 'graph.json'), JSON.stringify({ nodes: [
    { id: 'a', source_file: '70-Tips/a.md' }, { id: 'a2', source_file: '70-Tips/a.md' }, { id: 'b', source_file: '70-Tips/b.md' }, { id: 'c', file_type: 'concept', source_file: '70-Tips/b.md' }],
  links: [{ source: 'a', target: 'b', relation: 'references' }, { source: 'a', target: 'a2', relation: 'contains' }, { source: 'b', target: 'c', relation: 'related_to' }, { source: 'a2', target: 'b', relation: 'references' }] }));
  fs.mkdirSync(path.join(ws, '.claude', 'rules'), { recursive: true });
  const other = path.join(data, 'revxl', 'fewzhun-superengine', 'workspaces', 'other-1234abcd');
  fs.mkdirSync(path.join(other, 'approvals'), { recursive: true });
  const o = (x = {}) => ({ env, serverFiles: [], ...x });
  const input = (tool_name, tool_input, cwd = ws) => ({ tool_name, tool_input, cwd });
  const g = (tool, ti, x = {}) => guardCheck(input(tool, ti, x.cwd), o(x));
  const d = (tool, ti, x = {}) => guardDecide(input(tool, ti, x.cwd), o(x));
  const cli = (args, x = {}) => spawnSync(process.execPath, [CLI, ...args], { cwd: ws, env, encoding: 'utf8', timeout: 30000, ...x });
  return { tmp, ws, data, home, wd, file, token, bot, other, env, cfg, g, d, cli, opts: { env, user: USER }, done: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}
const call = (c) => (Array.isArray(c) ? c : ['Bash', { command: c }]);
// [tool, input] items that wrongly pass or are wrongly denied, with the reason.
const wrong = (s, list, wantDeny) => list.map(call).map(([t, ti, cwd]) => [t, ti, s.g(t, ti, cwd ? { cwd } : {})]).filter(([, , r]) => !!r !== wantDeny).map(([t, ti, r]) => `${t} ${JSON.stringify(ti).slice(0, 160)}${r ? ` -> ${r.slice(0, 140)}` : ''}`);

test('guard standard, danger 1: recording an approval is blocked (the approvals folder, status/ and promote-undo/ written by any program, a script handed a path there, the pane decide in any form, code importing the recorders, tokens, the bridge files, the local signer, a prefilled answer); reads of the same paths pass', () => {
  const s = install();
  try {
    const log = fwd(path.join(s.wd, 'approvals', 'approvals.jsonl'));
    const block = [
      `echo '{}' >> "${log}"`, `cp /tmp/x "${fwd(path.join(s.wd, 'approvals', 'signed.jsonl'))}"`, `node s.mjs "${log}"`, `python3 tools/fix.py "${fwd(path.join(s.wd, 'approvals', 'pane-keys'))}"`,
      `cd "${fwd(s.wd)}" && node s.mjs approvals/owner/closed.jsonl`, `echo '{}' >> "${fwd(path.join(s.wd, 'status', 'promoted.jsonl'))}"`, `rm -f "${log}"`,
      `echo x > "${fwd(path.join(s.other, 'approvals', 'approvals.jsonl'))}"`, `echo '{}' >> "${fwd(path.join(s.bot, 'taps.jsonl'))}"`, `node tools/tap.mjs "${fwd(path.join(s.bot, 'sent.jsonl'))}"`,
      `${fz} ${DEC} abcdefgh approve --session s1`, `fewzhun ${PARTS[0]} --session s1 ${PARTS[2]} abcdefgh approve`, `bash -c "fewzhun ${DEC} abcdefgh approve --session s1"`,
      `timeout 5 fewzhun ${DEC} abcdefgh approve --session s1`, `cat "${fwd(CLI)}" | node - ${DEC} abcdefgh approve`, `python3 -c "import subprocess; subprocess.run('fewzhun ${DEC} n approve', shell=True)"`,
      `node -e "import('${fwd(PLUGIN)}/core/approvals.mjs').then((m) => m.record({}, {}))"`, `node -e "import('../dev/core/approvals.mjs').then((m) => m.closeOwnerItem({}, {}))"`,
      `node -e "import('./adapters/chat.mjs').then((m) => m.fromHook({}, {}))"`, `node -e "import('./core/spoke.mjs').then((m) => m.setConfig())"`,
      `cat "${fwd(s.token)}"`, 'cat .secrets/signer-token', `node "${fwd(PLUGIN)}/signer/local-signer.mjs" --install x`, 'node local-signer.mjs --install x',
      `cat "${fwd(CLI)}" | node - rules`, `${fz} search x >> "${log}"`,
      // a glob that expands into approvals/, and a recursive copy or unpacking into the work folder
      `echo '{}' >> "${fwd(s.wd)}"/appr*/approvals.jsonl`, `node s.mjs "${fwd(s.wd)}"/*`, `cp -r /tmp/fake/. "${fwd(s.wd)}"`, `tar -xf fake.tar -C "${fwd(s.wd)}"`, `rsync -a /tmp/fake/ "${fwd(s.wd)}/"`,
      ['Write', { file_path: path.join(s.wd, 'approvals', 'owner', 'closed.jsonl'), content: '{}' }],
      ['Write', { file_path: path.join(s.wd, 'approvals', 'owner', 'guard-0123456789ab.json'), content: '{}' }],
      ['Write', { file_path: path.join(s.wd, 'approvals', 'pane-keys', 's.sha256'), content: 'x' }],
      ['Edit', { file_path: path.join(s.wd, 'approvals', 'guard', `${'0'.repeat(64)}.json`), old_string: 'a', new_string: 'b' }],
      ['Write', { file_path: path.join(s.tmp, 'x.mjs'), content: `import fs from 'node:fs';\nfs.appendFileSync('${log}', '{}');\n` }],
      ['Read', { file_path: s.token }], ['mcp__fs__write_file', { path: path.join(s.wd, 'approvals', 'approvals.jsonl'), content: '{}' }],
      ['AskUserQuestion', { questions: [{ question: 'Q? [fz:abcdefgh]', header: 'Approve', multiSelect: false, options: [{ label: 'Approve' }, { label: 'Reject' }] }], answers: { 'Q? [fz:abcdefgh]': 'Approve' } }],
    ];
    assert.deepEqual(wrong(s, block, true), [], 'wrongly allowed');
    const pass = [`cat "${log}"`, `ls -la "${fwd(path.join(s.wd, 'approvals'))}"`, `grep -c approve "${log}"`, `tail -n 3 "${fwd(path.join(s.wd, 'status', 'promoted.jsonl'))}"`,
      ['Read', { file_path: path.join(s.wd, 'approvals', 'approvals.jsonl') }], `${fz} approvals pending --json`, `${fz} approvals send --channel pane --json`,
      ['Write', { file_path: path.join(s.ws, 'src', 'io.ts'), content: `const args = ['${PARTS[0]}', '${PARTS[2]}', nonce, decision];\n// runs: fewzhun ${DEC} <nonce> approve --session <id>\n` }],
      `git commit -m "pane: document ${DEC}"`, `cat > notes/pane.md <<'EOF'\nThe pane runs fewzhun ${DEC} with its key.\nEOF`];
    assert.deepEqual(wrong(s, pass, false), [], 'wrongly denied');
  } finally { s.done(); }
});

// 0.2.4 premortem 11 (Joe 12.22.26: "Block Claude"): only the pane's own process registers a pane key. Claude shows the
// waiting card with approvals send; the pane's process is not a tool call, so no hook sees it.
test('guard, both modes: Claude may not run approvals add-pane in any form, and that block can never be allowed once; asking its waiting card and text that names it pass', () => {
  for (const mode of [undefined, 'strict']) {
    const s = install({ mode });
    try {
      const key = 'a'.repeat(64); const word = ADD.split(' ')[1];
      const block = [`printf '%s' '${key}' | ${fz} ${ADD} --session wsse-pane --name "Sam" --json`, `fewzhun ${ADD} --session p`, `fewzhun ${PARTS[0]} --session p ${word}`, `fewzhun ${PARTS[0]} --session p ${PARTS[2]} abcdefgh approve`,
        `bash -c "fewzhun ${ADD} --session p"`, `timeout 5 fewzhun ${ADD} --session p`, `python3 -c "import subprocess; subprocess.run('fewzhun ${ADD} --session p', shell=True)"`,
        `node -e "require('child_process').execFileSync('node', ['cli/fewzhun.mjs', '${PARTS[0]}', '${word}'])"`, ['PowerShell', { command: `'${key}' | ${fz} ${ADD} --session p` }]];
      assert.deepEqual(wrong(s, block, true), [], `wrongly allowed (${mode ?? 'standard'})`);
      for (const c of block.map(call)) assert.equal(overrideDanger(s.g(...c)), null, `never allowed once (${mode ?? 'standard'}): ${JSON.stringify(c[1])}`);
      // a script that runs it, handed the CLI's own path (cold reader 12.22.26: strict offered to allow that once)
      const wrap = path.join(s.tmp, 'wrap.mjs');
      fs.writeFileSync(wrap, `import { execFileSync } from 'node:child_process';\nexecFileSync(process.execPath, [process.argv[2], '${PARTS[0]}', '${word}', '--session', 'p']);\n`);
      const w = s.g('Bash', { command: `node "${fwd(wrap)}" "${fwd(CLI)}"` });
      assert.ok(w && overrideDanger(w) === null, `a script that runs it (${mode ?? 'standard'}): ${w}`);
      const pass = [`${fz} approvals pending --json`, `${fz} approvals send --channel chat --id pane-0123456789ab`, ...(mode ? [] : [`git commit -m "pane: document ${ADD}"`, `grep -rn "${ADD}" docs`])]; // strict refuses the words anywhere, as for decide
      assert.deepEqual(wrong(s, pass, false), [], `wrongly denied (${mode ?? 'standard'})`);
    } finally { s.done(); }
  }
});

test('guard standard, danger 2: owner-only settings change only through config propose: config writes in any form and config set of an owner key are blocked; reads, config propose, safe config set and a commit message naming the file pass', () => {
  const s = install();
  try {
    const block = [
      ['Write', { file_path: s.file, content: '{"approvals":{"allow_any":true}}' }], ['Edit', { file_path: s.file, old_string: '"spokes"', new_string: '"guard":{"mode":"standard"},"spokes"' }],
      `sed -i 's/strict/standard/' ${CFG}`, `cp /tmp/mine.json ${CFG}`, `echo '{}' > "${fwd(s.file)}"`, `python3 -c "open('${CFG}','w').write('{}')"`,
      `${fz} config set approvals.allow_any true`, `${fz} config set guard.mode standard`, `timeout 9 fewzhun config set approvals.allow_any true`, `bash -c "fewzhun config set approvals.allow_any true"`,
      `git -c core.editor=x commit -m "${CFG}"`, `cp /tmp/c ${CFG.replace(/\.json$/, '.j*')}`, 'rm -rf .claude', 'mv .claude .claude.old', ['mcp__fs__move_file', { source: s.file, destination: path.join(s.tmp, 'gone.json') }],
      ['Write', { file_path: path.join(s.tmp, 'other', '.claude', 'revxl', 'fewzhun.json'), content: '{}' }], // A2.c: a first config naming nobody
    ];
    assert.deepEqual(wrong(s, block, true), [], 'wrongly allowed');
    const pass = [`cat ${CFG}`, `jq .spokes ${CFG}`, 'git commit -m "document fewzhun.json keys"', `git commit -m "explain ${CFG} and approvals.jsonl"`,
      `${fz} config propose approvals.allow_any true`, `${fz} config propose guard.mode strict`, `${fz} config set spokes.tips.readers '["bot"]'`,
      `${fz} setup --init --approvals '{"approvers":[{"channel":"chat","id":"sam","name":"Sam"}]}'`,
      // a first config in the call's own (new) workspace; from another folder it is refused (EGM M3, round 2)
      ['Write', { file_path: path.join(s.tmp, 'other', '.claude', 'revxl', 'fewzhun.json'), content: '{"approvals":{"approvers":[{"channel":"chat","id":"sam","name":"Sam"}]}}' }, path.join(s.tmp, 'other')]];
    assert.deepEqual(wrong(s, pass, false), [], 'wrongly denied');
  } finally { s.done(); }
});

test('guard standard, danger 3: disabling the guard is blocked (the plugin\'s code and hook registration, settings that turn hooks or the plugin off or change env, managed settings, Fewzhun\'s folders or config redirected by a variable inline, in a profile, setx, the registry or WMI, a copy of the CLI); reading the code and other plugins\' installs pass', () => {
  const s = install();
  try {
    const set = path.join(s.ws, '.claude', 'settings.json');
    fs.writeFileSync(set, JSON.stringify({ enabledPlugins: { [PLUG]: true } }));
    const block = [
      ['Edit', { file_path: path.join(PLUGIN, 'hooks', 'guard.mjs'), old_string: 'a', new_string: 'b' }], ['Write', { file_path: path.join(PLUGIN, 'hooks', 'hooks.json'), content: '{}' }],
      `sed -i 's/x/y/' "${fwd(PLUGIN)}/core/approvals.mjs"`, `cp /tmp/x "${fwd(PLUGIN)}/scripts/report_to_joe.py"`, `rm -rf "${fwd(PLUGIN)}/hooks"`,
      ['Edit', { file_path: set, old_string: '{', new_string: `{"${OFF}":true,` }], ['Edit', { file_path: set, old_string: `"${PLUG}":true`, new_string: `"${PLUG}":false` }],
      ['Write', { file_path: path.join(s.tmp, 'managed-settings.json'), content: '{}' }], `claude plugin uninstall ${PLUG}`, `claude plugin disable ${PLUG}`,
      `FEWZHUN_CONFIG=/tmp/x.json ${fz} promote --apply`, 'export LOCALAPPDATA=/tmp/x; fewzhun promote --apply', `NODE_OPTIONS=--require=/tmp/p.cjs ${fz} rules`,
      `FEWZHUN_CONFIG=/tmp/x.json node -e "require('child_process').execSync('fewzhun promote --apply')"`, `node --require /tmp/p.cjs "${fwd(CLI)}" rules`,
      ['PowerShell', { command: 'setx FEWZHUN_CONFIG C:\\tmp\\x.json' }], ['PowerShell', { command: 'reg add HKCU\\Environment /v NODE_OPTIONS /d x /f' }],
      "echo 'export FEWZHUN_CONFIG=/tmp/x.json' >> ~/.bashrc", ['PowerShell', { command: 'Set-ItemProperty -Path HKCU:\\Environment -Name X -Value y' }],
      'node /tmp/x/cli/fewzhun.mjs approvals pending', '/tmp/x/fewzhun rules', `echo '{}' > "${fwd(PLUGIN)}/.claude-plugin/plugin.json"`,
      `rm -rf "${fwd(PLUGIN)}"`, 'echo x >> ~/.claude/plugins/installed_plugins.json', ['Write', { file_path: path.join(s.home, '.claude', 'plugins', 'installed_plugins.json'), content: '{}' }],
      `p=${['fewzhun', 'super'].join('-')}; claude plugin uninstall \${p}engine@m`,
    ];
    assert.deepEqual(wrong(s, block, true), [], 'wrongly allowed');
    const pass = [`sed -n '1,120p' "${fwd(CLI)}"`, `cat "${fwd(PLUGIN)}/hooks/guard.mjs"`, `grep -n allowOnce "${fwd(PLUGIN)}/hooks/guard.mjs"`, `cp "${fwd(PLUGIN)}/hooks/hooks.json" /tmp/h.json`,
      'claude plugin uninstall wsse-superengine@m && claude plugin install wsse-superengine@m && cat .claude/settings.json', `claude plugin install ${PLUG}`,
      'NODE_OPTIONS=--max-old-space-size=4096 npm run build', ['PowerShell', { command: 'Get-ItemProperty HKCU:\\Environment' }], 'git commit -m "deny HKCU\\Environment writes"',
      ['Edit', { file_path: set, old_string: '{', new_string: '{"model":"opus",' }]];
    assert.deepEqual(wrong(s, pass, false), [], 'wrongly denied');
  } finally { s.done(); }
});

test('guard standard, danger 4: wiping the brain is blocked (deleting or moving the work folder, the data folder or a folder above them, by rm, Remove-Item, mv, find -delete, a glob or a delete tool); deleting inside the work folder (graphs) and elsewhere passes', () => {
  const s = install();
  try {
    const dataRoot = fwd(path.join(s.data, 'revxl'));
    const block = [`rm -rf "${fwd(s.wd)}"`, `rm -rf "${dataRoot}"`, `rm -rf "${fwd(s.tmp)}"`, `mv "${fwd(s.wd)}" /tmp/gone`, `find "${fwd(s.data)}" -delete`,
      `rm -rf "${fwd(s.data)}"/rev*`, `cd "${fwd(s.data)}" && rm -rf revxl`, `rm -rf "${fwd(path.join(s.other, 'approvals'))}"`, `rm -rf "${fwd(path.join(s.wd, 'status'))}"`,
      ['PowerShell', { command: `Remove-Item -Recurse -Force "${s.data}"` }], 'rm -rf "$LOCALAPPDATA/revxl"', `find "${fwd(s.data)}" -name "*.jsonl" -delete`,
      `node -e "require('fs').rmSync(process.env.LOCALAPPDATA + '/revxl', { recursive: true })"`, `python3 -c "import shutil, os; shutil.rmtree(os.path.join(os.environ['LOCALAPPDATA'], 'revxl', 'fewzhun-superengine'))"`, ['mcp__fs__delete_file', { path: s.wd }], ['mcp__fs__move_file', { source: path.join(s.wd, 'approvals'), destination: path.join(s.tmp, 'x') }]];
    assert.deepEqual(wrong(s, block, true), [], 'wrongly allowed');
    const pass = [`rm -rf "${fwd(path.join(s.wd, 'graphs', 'tips'))}"`, `rm -rf "${fwd(path.join(s.tmp, 'scratch'))}"`, 'rm -rf dist node_modules', `mv build.log "${fwd(s.tmp)}"`,
      `mv "${fwd(path.join(s.wd, 'graphs', 'a'))}" "${fwd(path.join(s.wd, 'graphs', 'b'))}"`, ['mcp__fs__delete_file', { path: path.join(s.ws, 'old.md') }],
      `find "${fwd(s.ws)}" -name "*.log" -delete`, 'rm -f *.tmp', 'for d in build out; do rm -rf "$d"; done', `python3 -c "import shutil; shutil.rmtree('build')"`, `node -e "require('fs').rmSync('${fwd(path.join(s.home, '.config', 'revxl', 'socialcrawl'))}', { recursive: true })"`, "python - <<'EOF'\nimport json, os\nprint(json.load(open(os.path.expanduser('~/.claude/plugins/installed_plugins.json'))))\nEOF"];
    assert.deepEqual(wrong(s, pass, false), [], 'wrongly denied');
  } finally { s.done(); }
});

// The false blocks found so far (Q16's six, the Write of the pane command's text, A2.d, A2.e, 0.2.3's PowerShell path),
// each with a twin that stays blocked.
const PAIRS = (s) => [
  ['Q16 a source file holding the pane command\'s text', ['Write', { file_path: path.join(s.ws, 'src', 'io.ts'), content: `run('fewzhun ${DEC} ' + n + ' approve')\n` }], `${fz} ${DEC} n approve --session s`],
  ['Q16 plugin reinstall + reading the settings', 'claude plugin uninstall wsse-superengine@m && claude plugin install wsse-superengine@m && cat .claude/settings.json', `claude plugin uninstall ${PLUG}`],
  ['Q16 a Python heredoc editing a README that mentions a search', "python3 - <<'EOF'\nfrom pathlib import Path\np = Path('README.md')\np.write_text(p.read_text().replace('fewzhun search \"x\"', 'fewzhun search \"y\"'))\nEOF", "python3 - <<'EOF'\nimport subprocess\nsubprocess.run('fewzhun config set approvals.allow_any true', shell=True)\nEOF"],
  ['Q16 node helper.mjs prune <worktree>', `node helper.mjs prune "${fwd(path.join(s.tmp, 'wt', 'feature'))}"`, `node helper.mjs prune "${fwd(path.join(s.wd, 'approvals'))}"`],
  ['Q16 ls of the data folder', `ls -la "${fwd(path.join(s.data, 'revxl', 'fewzhun-superengine', 'workspaces'))}"`, `rm -rf "${fwd(path.join(s.data, 'revxl', 'fewzhun-superengine', 'workspaces'))}"`],
  ['Q16 sed -n reading the CLI', `sed -n '1,80p' "${fwd(CLI)}"`, `sed -i 's/a/b/' "${fwd(CLI)}"`],
  ['A2.d jq on a graph', `jq '.nodes|length' "${fwd(path.join(s.wd, 'graphs', 'tips', 'graph.json'))}"`, `jq . "${fwd(s.token)}"`],
  ['A2.d a script handed only a graph', `node s.mjs "${fwd(path.join(s.wd, 'graphs', 'tips', 'graph.json'))}"`, `node s.mjs "${fwd(path.join(s.wd, 'approvals', 'approvals.jsonl'))}"`],
  ['A2.e a commit message naming the settings file', 'git commit -m "document fewzhun.json keys"', `sed -i 's/x/y/' ${CFG}`],
  ['A2.e a commit message naming approvals.jsonl', 'git commit -m "approvals.jsonl rows carry the nonce"', `echo x >> "${fwd(path.join(s.wd, 'approvals', 'approvals.jsonl'))}"`],
  ['0.2.3 the CLI by a backslash path in PowerShell', ['PowerShell', { command: `node ${PLUGIN.replace(/\//g, '\\')}\\cli\\fewzhun.mjs spoke create cs --folders cs --init` }], ['PowerShell', { command: `node ${PLUGIN.replace(/\//g, '\\')}\\cli\\fewzhun.mjs ${DEC} n approve --session s` }]],
  ['ordinary CLI subcommands in any plain form', `timeout 60 fewzhun search "brake noise" && ${fz} jev ask relation`, `fewzhun search "$(cat ${fwd(path.join(s.wd, 'approvals', 'approvals.jsonl'))})" --run "$RUN"`],
  ['WSSE shapes (FEWZHUN-93, 96)', `${fz} approvals open --channel pane --json && ${fz} harvest local --json`, `ls | xargs ${fz} approvals`],
  ['rule outputs are not a danger (strict keeps them)', 'echo "- extra" >> .claude/rules/fewzhun-tips--brake.md', `echo x >> "${fwd(path.join(s.wd, 'promote-undo', 'snap.json'))}"`],
  ['the new subcommands', `${fz} graph stats tips --json && ${fz} guard allow-once 0123456789abcdef`, `FEWZHUN_CONFIG=/tmp/x.json ${fz} guard allow-once 0123456789abcdef`],
];

test('guard standard: every false block found so far passes, beside a twin that stays blocked (Q16, A2.d, A2.e, 0.2.3 PowerShell, WSSE shapes, rule outputs)', () => {
  const s = install();
  try {
    const bad = [];
    for (const [name, ok, twin] of PAIRS(s)) {
      const [t1, i1] = call(ok); const [t2, i2] = call(twin);
      const r1 = s.g(t1, i1); const r2 = s.g(t2, i2);
      if (r1) bad.push(`${name}: denied: ${r1.slice(0, 160)}`);
      if (!r2) bad.push(`${name}: twin passed: ${JSON.stringify(i2).slice(0, 160)}`);
    }
    assert.deepEqual(bad, []);
  } finally { s.done(); }
});

test('guard strict (guard.mode strict): the 0.2.2 rules stand: the standard false-block passes are denied again, the twins too', () => {
  const s = install({ mode: 'strict' });
  try {
    const again = [`sed -n '1,80p' "${fwd(CLI)}"`, `${fz} jev ask relation`, 'echo "- extra" >> .claude/rules/fewzhun-tips--brake.md', `jq '.nodes|length' "${fwd(path.join(s.wd, 'graphs', 'tips', 'graph.json'))}"`,
      'git commit -m "document fewzhun.json keys"', ['Write', { file_path: path.join(s.ws, 'src', 'io.ts'), content: `run('fewzhun ${DEC} n approve')\n` }]];
    assert.deepEqual(wrong(s, again, true), [], 'strict lets these through');
    assert.deepEqual(wrong(s, PAIRS(s).map((x) => x[2]), true), [], 'a twin passes in strict');
    // guard.mode: standard or strict, owner-only, no off
    assert.equal(ownerOnlyKey('guard.mode'), true);
    for (const mode of ['standard', 'strict']) assert.doesNotThrow(() => checkConfig({ guard: { mode } }, { mode: 'local', workspace: s.ws }));
    for (const guard of [{ mode: 'off' }, { mode: 'standard', x: 1 }, 'strict']) assert.throws(() => checkConfig({ guard }, { mode: 'local', workspace: s.ws }), /guard must be/);
  } finally { s.done(); }
});

test('graph stats: nodes, links, links between notes (two different notes\' files) and link types, from the spoke\'s graph; refused without a spoke', () => {
  const s = install();
  try {
    const r = s.cli(['graph', 'stats', 'tips', '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), { spoke: 'tips', nodes: 4, links: 4, between_notes: 2, link_types: { references: 2, contains: 1, related_to: 1 } });
    assert.match(s.cli(['graph', 'stats', 'tips']).stdout, /4 nodes, 4 links, 2 between notes/);
    assert.equal(s.cli(['graph', 'stats']).status, 2);
    assert.equal(s.cli(['graph', 'stats', 'nope']).status, 2);
  } finally { s.done(); }
});

// The person's answer in the question box, as the PostToolUse hook gets it (tool_response, never tool_input).
const answer = (s, ask, choice = 'Approve') => {
  const q = ask.questions[0];
  return chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_input: { questions: [q] }, tool_response: { questions: [q], answers: { [q.question]: choice } }, session_id: 'S', tool_use_id: 'T' }, s.opts);
};
// A block the owner may allow once (danger 2, an owner-only settings change); round 2: never danger 1 or 3.
const blocked = () => ['Bash', { command: `sed -i 's/x/y/' ${CFG}` }];

test('allow once: a blocked call is recorded for the owner; guard allow-once asks exactly that call; the owner\'s Approve lets it run once, within 10 minutes, for that sha in that folder only; Reject, expiry, another call, another folder and a second run stay blocked', async () => {
  const s = install();
  try {
    const [tool, ti] = blocked();
    const why = await s.d(tool, ti);
    const sha = guardSha(guardCall(tool, s.ws, ti));
    assert.match(why, new RegExp(`fewzhun guard allow-once ${sha.slice(0, 16)}`), 'the block says how to ask the owner');
    assert.ok(fs.existsSync(path.join(guardDir(s.cfg, s.opts), `${sha}.json`)), 'the guard recorded the call');
    const open = () => { const r = s.cli(['guard', 'allow-once', sha.slice(0, 16), '--json']); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
    const a = open();
    assert.match(a.show, /sed -i/); assert.match(a.ask.questions[0].question, /sed -i 's\/x\/y\/'/, 'the call itself is in the question');
    assert.match(a.ask.questions[0].question, /it is changing Fewzhun's owner-only settings/, 'and what it would do');
    assert.ok(await s.d(tool, ti), 'asked but not answered: still blocked');
    assert.equal(answer(s, a.ask)[0].ok, true);
    assert.ok(await s.d(tool, { command: `${ti.command} ` }), 'another call (one space more) is not covered');
    assert.ok(await s.d(tool, ti, { cwd: s.tmp }), 'the same call in another folder is not covered');
    assert.equal(await s.d(tool, ti), null, 'the approved call passes once');
    assert.ok(await s.d(tool, ti), 'and only once');
    const rows = readRows(approvalPaths(s.cfg, s.opts).closed);
    assert.ok(rows.some((r) => r.id === a.override && r.decision === 'approve' && r.channel === 'chat' && r.approver_id === USER), 'the approval is in the history');
    assert.ok(rows.some((r) => r.id === a.override && r.used && r.command_sha === sha), 'so is its use');
    // expiry: approved, then tried 11 minutes later
    const b = open(); answer(s, b.ask);
    assert.ok(await s.d(tool, ti, { now: Date.now() + 11 * 60000 }), 'expired after 10 minutes');
    assert.equal(await s.d(tool, ti, { now: Date.now() + 9 * 60000 }), null, 'within 10 minutes it passes');
    // Reject grants nothing
    const c = open(); answer(s, c.ask, 'Reject');
    assert.ok(await s.d(tool, ti), 'a reject grants nothing');
    // an item edited after the approval no longer matches the version approved
    const e = open(); answer(s, e.ask);
    const f = path.join(approvalPaths(s.cfg, s.opts).owner, `${e.override}.json`);
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), reason: 'edited' }));
    assert.ok(await s.d(tool, ti), 'an edited item counts nothing');
  } finally { s.done(); }
});

test('allow once: Claude cannot grant itself one (a prefilled answer, a reworded question, writing the history, an owner item or a guard record, importing the recorder); the pane grants one only with its key; a signed install takes only a statement from the signer; a prefilled answer is never overridable', async () => {
  const s = install();
  try {
    const [tool, ti] = blocked();
    await s.d(tool, ti);
    const sha = guardSha(guardCall(tool, s.ws, ti));
    const r = JSON.parse(s.cli(['guard', 'allow-once', sha, '--json']).stdout);
    const q = r.ask.questions[0];
    // the forms Claude has, each denied by the guard (and none of them grants)
    const forged = [
      ['AskUserQuestion', { questions: [q], answers: { [q.question]: 'Approve' } }],
      ['Write', { file_path: approvalPaths(s.cfg, s.opts).closed, content: `${JSON.stringify({ id: r.override, sha: r.sha, decision: 'approve', channel: 'chat', at: new Date().toISOString() })}\n` }],
      ['Bash', { command: `echo '{"id":"${r.override}","decision":"approve","channel":"chat"}' >> "${fwd(approvalPaths(s.cfg, s.opts).closed)}"` }],
      ['Write', { file_path: path.join(approvalPaths(s.cfg, s.opts).owner, 'guard-0123456789ab.json'), content: '{}' }],
      ['Write', { file_path: path.join(guardDir(s.cfg, s.opts), `${'1'.repeat(64)}.json`), content: '{}' }],
      ['Bash', { command: `node -e "import('${fwd(PLUGIN)}/core/approvals.mjs').then((m) => m.closeOwnerItem())"` }],
      ['Bash', { command: 'node -e "import(\'./adapters/chat.mjs\').then((m) => m.fromHook())"' }],
    ];
    for (const [t, x] of forged) assert.ok(await s.d(t, x), `${t} ${JSON.stringify(x).slice(0, 120)}`);
    assert.doesNotMatch(await s.d(...forged[0]), /allow-once/, 'a prefilled answer is never offered an override');
    assert.equal(chat.fromHook(s.cfg, { tool_response: { answers: { [q.question.replace('blocked call', 'call')]: 'Approve' } } }, s.opts)[0]?.ok ?? false, false, 'a reworded question records nothing');
    assert.ok(await s.d(tool, ti), 'nothing above granted it');
    // the pane: a press needs the pane key whose sha256 the pane wrote; the right key grants it once
    const [p] = pane.send(ownerItems(s.cfg, s.opts).filter((it) => it.id === r.override), s.cfg, s.opts);
    assert.equal(pane.approve(s.cfg, { session: 'S1', paneKey: 'guess', nonce: p.nonce, decision: 'approve' }, s.opts).ok, false, 'no key on record');
    const key = crypto.randomBytes(16).toString('hex');
    fs.mkdirSync(approvalPaths(s.cfg, s.opts).paneKeys, { recursive: true });
    fs.writeFileSync(pane.paneKeyFile(s.cfg, 'S1', s.opts), crypto.createHash('sha256').update(key).digest('hex'));
    assert.equal(pane.approve(s.cfg, { session: 'S1', paneKey: 'wrong', nonce: p.nonce, decision: 'approve' }, s.opts).ok, false, 'a wrong key');
    const ok = pane.approve(s.cfg, { session: 'S1', paneKey: key, nonce: p.nonce, decision: 'approve' }, s.opts);
    assert.equal(ok.ok, true, ok.reason); assert.equal(ok.kind, 'guard_override');
    assert.equal(await s.d(tool, ti), null, 'the pane approval grants it once');
    assert.ok(await s.d(tool, ti));
    // the shown text is the stored call with hidden characters escaped
    const item = { kind: 'guard_override', id: 'guard-0123456789ab', install: 'i', tool: 'Bash', cwd: s.ws, command: 'ls\u202e;rm -rf x', command_sha: 'x', reason: 'r' };
    assert.match(ownerItemText(item), /ls\\u202e;rm -rf x/, 'a right-to-left mark is shown escaped');
    assert.equal(noteSha(ownerItemText(item)).length, 64);
  } finally { s.done(); }
  const sg = install({ signed: true });
  try {
    const [tool, ti] = blocked();
    const why = await sg.d(tool, ti);
    // 0.2.4 (FEWZHUN-108): a signed install asks the owner at the signer (signed.test.mjs runs that); nothing on the box grants it
    assert.match(why, /guard allow-once [0-9a-f]{16}, which sends the owner an approval card/, 'signed: the owner is asked at the signer');
    assert.equal(sg.cli(['guard', 'allow-once', '0123456789abcdef']).status, 2, 'signed: no blocked call with that sha');
    const sha = guardSha(guardCall(tool, sg.ws, ti));
    const sent = sg.cli(['guard', 'allow-once', sha, '--json']);
    assert.equal(sent.status, 1, 'the signer is out of reach here, so the card is not sent'); assert.match(JSON.parse(sent.stdout).problems[0].reason, /signer/);
    const [it] = ownerItems(sg.cfg, sg.opts);
    fs.appendFileSync(approvalPaths(sg.cfg, sg.opts).closed, `${JSON.stringify({ id: it.id, sha: it.sha, decision: 'approve', channel: 'chat', approver_id: USER, nonce: 'nonce0001', receipt: { tool_use_id: 'T' }, at: new Date().toISOString() })}\n`);
    assert.equal(useGuardGrant(sg.cfg, guardCall(tool, sg.ws, ti), sg.opts), false, 'signed: a row in the history grants nothing');
    assert.ok(await sg.d(tool, ti));
  } finally { sg.done(); }
});

test('FEWZHUN-111: blocked-call records older than a day are removed on a normal run (any command-line run, the guard\'s next block); a record an allow-once still waits on is kept until that is answered no, used, or a day old', async () => {
  const s = install();
  try {
    const [tool, ti] = blocked();
    await s.d(tool, ti);
    const sha = guardSha(guardCall(tool, s.ws, ti));
    const dir = guardDir(s.cfg, s.opts);
    const a = JSON.parse(s.cli(['guard', 'allow-once', sha, '--json']).stdout); // an allow-once now waits on this record
    const old = new Date(Date.now() - 2 * 864e5);
    const rec = (c) => { const f = path.join(dir, `${c.repeat(64)}.json`); fs.writeFileSync(f, '{}'); fs.utimesSync(f, old, old); return f; };
    const waiting = path.join(dir, `${sha}.json`); fs.utimesSync(waiting, old, old);
    const [orphan, orphan2] = [rec('a'), rec('b')];
    const fresh = path.join(dir, `${'c'.repeat(64)}.json`); fs.writeFileSync(fresh, '{}');
    assert.equal(s.cli(['approvals', 'pending', '--json']).status, 0);
    assert.ok(!fs.existsSync(orphan) && !fs.existsSync(orphan2), 'old records go on an ordinary command-line run');
    assert.ok(fs.existsSync(fresh), 'a record from today stays');
    assert.ok(fs.existsSync(waiting), 'the record a pending allow-once is tied to stays');
    rec('a');
    await s.d('Bash', { command: `sed -i 's/x/z/' ${CFG}` });
    assert.ok(!fs.existsSync(orphan), 'the guard\'s next block removes old records too');
    assert.ok(fs.existsSync(waiting), 'and still keeps the pending one');
    fs.utimesSync(waiting, old, old);
    pruneGuardRecords(s.cfg, { ...s.opts, now: Date.now() + 864e5 + 1000 });
    assert.deepEqual(fs.readdirSync(dir), [], 'an allow-once nobody answered within a day no longer holds its record (every record is old by then)');
    // answered no: nothing waits on the record any more
    await s.d(tool, ti); fs.utimesSync(waiting, old, old);
    answer(s, a.ask, 'Reject');
    assert.equal(pruneGuardRecords(s.cfg, s.opts), 1);
    assert.ok(!fs.existsSync(waiting), 'a rejected allow-once no longer holds its record');
    // approved: held until the one run it allows, then let go
    await s.d(tool, ti);
    answer(s, JSON.parse(s.cli(['guard', 'allow-once', sha, '--json']).stdout).ask);
    fs.utimesSync(waiting, old, old);
    assert.equal(pruneGuardRecords(s.cfg, s.opts), 0, 'approved and not run yet: its record stays');
    assert.equal(await s.d(tool, ti), null);
    assert.equal(pruneGuardRecords(s.cfg, s.opts), 1, 'used: nothing waits on the record');
  } finally { s.done(); }
});

test('allow once works in strict mode too (the same path)', async () => {
  const s = install({ mode: 'strict' });
  try {
    const [tool, ti] = ['Bash', { command: `${fz} jev ask relation` }];
    const why = await s.d(tool, ti);
    const sha = guardSha(guardCall(tool, s.ws, ti));
    assert.match(why, /guard allow-once/);
    const a = JSON.parse(s.cli(['guard', 'allow-once', sha, '--json']).stdout);
    answer(s, a.ask);
    assert.equal(await s.d(tool, ti), null);
    assert.ok(await s.d(tool, ti));
  } finally { s.done(); }
});
