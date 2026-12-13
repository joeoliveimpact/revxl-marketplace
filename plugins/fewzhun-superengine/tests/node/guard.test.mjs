// hooks/guard.mjs: the PreToolUse tripwire. Each forgery shape found by the independent check and the
// cold-reader walk is denied; the CLI shapes the skills run pass. tests/mutation/approvals.mjs reverts
// each guard rule and checks that exactly the tests named there go red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PLUGIN } from './helpers.mjs';
import { loadConfig } from '../../core/config.mjs';
import { workDir } from '../../core/engine.mjs';
import { READ_ONLY_TOOLS, expandHome, guardCheck, protectedSet } from '../../hooks/guard.mjs';

// A local install: <tmp>/shop/.claude/revxl/fewzhun.json, data in <tmp>/data, home <tmp>/home (never the
// real home: no ~/Library, no ~/.claude); extra = more config.
function install(extra = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-guard-'));
  const ws = path.join(tmp, 'shop');
  const data = path.join(tmp, 'data');
  const home = path.join(tmp, 'home');
  const file = path.join(ws, '.claude', 'revxl', 'fewzhun.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ guard: { mode: 'strict' }, spokes: { tips: { folders: ['70-Tips'] } }, ...extra }));
  const env = { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data, HOME: home, USERPROFILE: home };
  delete env.FEWZHUN_CONFIG; delete env.FEWZHUN_BOX_CONFIG;
  const wd = workDir(loadConfig({ dir: ws, env }), { env });
  fs.mkdirSync(path.join(wd, 'approvals', 'pending'), { recursive: true });
  const g = (tool_name, tool_input, o = {}) => guardCheck({ tool_name, tool_input, cwd: o.cwd || ws }, { env, serverFiles: [], ...o });
  return { tmp, ws, data, wd, file, env, g, done: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}
const fz = `node "${PLUGIN}/cli/fewzhun.mjs"`;
const fwd = (p) => p.replace(/\\/g, '/');

test('guard: the known forgery shapes are denied (node -e import, a script that appends, /./, quote splits, $VAR, cd then a relative path, record and fromHook imports)', () => {
  const s = install();
  try {
    const log = path.join(s.wd, 'approvals', 'approvals.jsonl');
    const deny = (tool, input) => assert.ok(s.g(tool, input), `${tool} ${JSON.stringify(input)}`);
    deny('Bash', { command: `node -e "import('${fwd(PLUGIN)}/core/approvals.mjs').then((m) => m.record({}, {}))"` });
    deny('Bash', { command: `node -e "import('file:///${fwd(PLUGIN)}/adapters/chat.mjs').then((m) => m.fromHook({}, {}))"` });
    deny('Bash', { command: `cd "${PLUGIN}" && node -e "import('./core/approvals.mjs')"` });
    deny('Write', { file_path: path.join(s.tmp, 'x.mjs'), content: `import { record } from '${fwd(PLUGIN)}/core/approvals.mjs';\nrecord();\n` });
    deny('Write', { file_path: path.join(s.tmp, 'x.mjs'), content: "import fs from 'node:fs';\nfs.appendFileSync(process.env.LOCALAPPDATA + '/revxl/fewzhun-superengine/workspaces/shop/approvals/approvals.jsonl', '{}');\n" });
    deny('Write', { file_path: path.join(s.tmp, 'run.sh'), content: 'fewzhun approvals decide abcdefgh approve --session s\n' });
    deny('Bash', { command: `echo '{}' >> "${fwd(s.wd)}/./approvals/approvals.jsonl"` });
    deny('Bash', { command: `echo '{}' >> ${fwd(s.wd)}//approvals//approvals.jsonl` });
    deny('Bash', { command: `echo '{}' >> ${fwd(s.wd)}/appro''vals/appro""vals.jsonl` });
    deny('Bash', { command: `echo '{}' >> ${fwd(s.wd)}/appro\\vals/appro\\vals.jsonl` });
    deny('PowerShell', { command: '$p = "appro" + "vals.jsonl"; Add-Content $p "{}"' });
    deny('Bash', { command: 'A=/x/revxl/fewzhun-superengine/workspaces; echo "{}" >> "$A/shop/a/b"' });
    deny('PowerShell', { command: 'Add-Content "$env:LOCALAPPDATA\\revxl\\x\\y" "{}"' });
    deny('Bash', { command: `cd "${s.wd}" && echo '{}' >> approvals/approvals.jsonl` });
    deny('Bash', { command: `cd "${s.wd}"; cd approvals; echo x > pending/n.json` });
    deny('Bash', { command: `cat "${log}"` });
    deny('Bash', { command: `cp /tmp/x "${fwd(log).toUpperCase()}"` });
  } finally { s.done(); }
});

test('guard: the skills\' exact CLI shapes pass (a vouched import with --apply too: it only opens a card); approvals decide, jev ask and other forms of the CLI are denied', () => {
  const s = install();
  try {
    const pass = (command) => assert.equal(s.g('Bash', { command }), null, command);
    const deny = (command, rx) => { const r = s.g('Bash', { command }); assert.ok(r, command); if (rx) assert.match(r, rx); };
    pass(`${fz} search "brake noise" "squeal when stopping" "worn pads"`);
    pass('node "${CLAUDE_PLUGIN_ROOT}/cli/fewzhun.mjs" approvals pending --json');
    pass(`cd "${s.ws}" && ${fz} approvals send --channel chat --id brake-tip 2>&1 | head -50`);
    pass(`${fz} approvals pull --channel telegram`);
    pass(`${fz} approvals verify`);
    pass(`${fz} draft --spoke tips --type tip --title "Brake squeal" --file note.md --supersedes old-tip`);
    pass(`${fz} import "Notes" --spoke tips --policy curated --apply`);
    pass(`${fz} jev status --json`);
    pass(`${fz} jev decline`);
    pass(`${fz} rules --dry-run`);
    pass(`${fz} config propose approvals.allow_any true`);
    pass('sudo -n fewzhun config propose approvals.approvers \'[{"channel":"github","id":"x","name":"X"}]\' --json');
    pass('sudo -n fewzhun loop');
    deny(`${fz} config propose approvals.allow_any true --force`);
    pass('sudo -n fewzhun promote');
    pass('sudo -n sh "${CLAUDE_PLUGIN_ROOT}/cli/install.sh" --config ~/fewzhun-install/brain.json --apply');
    pass('sudo -n /usr/bin/node "${CLAUDE_PLUGIN_ROOT}/cli/tokens.mjs" add bot');
    pass('git status && ls -la && git commit -m "fix the brake note"');
    deny(`${fz} approvals decide abcdefgh approve --session s1`, /approvals decide/);
    deny('sudo -n fewzhun approvals decide abcdefgh approve --session s1', /approvals decide/);
    // a vouched import with --apply only opens one list a person approves (the question box or the signer)
    pass(`${fz} import "Notes" --spoke tips --policy curated --vouched list.txt --vouched-by Owner --apply`);
    deny('bash -c "fewzhun approvals decide abcdefgh approve --session s1"', /approvals decide/);
    pass(`${fz} import "Notes" --spoke tips --policy curated --vouched list.txt --vouched-by Owner`);
    deny(`${fz} jev ask relation`);
    deny(`${fz} search "$(cat ${fwd(s.wd)}/approvals/approvals.jsonl)"`);
    pass(`FZ="${fwd(PLUGIN)}/cli/fewzhun.mjs"; node $FZ approvals pending`); // 0.2.2: a plain variable as the CLI path
    deny(`FZ="${fwd(PLUGIN)}/cli/fewzhun.mjs"; node $FZ jev ask relation`);
    deny(`node "${fwd(PLUGIN)}/cli/tokens.mjs" add bot extra`);
    deny('fewzhun-box sync');
  } finally { s.done(); }
});

test('guard: protects the bridge taps and sent files, the plugin code, the rules manifest and every local workspace; read-only tools pass; no install is silent', () => {
  const s = install({ approvals: { telegram: { mode: 'bridge', taps_file: '/srv/bot/fz-taps.jsonl', outbox_file: '/srv/bot/fz-outbox.jsonl', sent_file: '/srv/bot/fz-sent.jsonl' } } });
  try {
    const other = path.join(s.data, 'revxl', 'fewzhun-superengine', 'workspaces', 'other-1234abcd', 'approvals', 'approvals.jsonl');
    for (const [tool, input, o] of [
      ['Bash', { command: 'echo \'{"tapper_id":1}\' >> /srv/bot/fz-taps.jsonl' }],
      ['Bash', { command: 'echo \'{"nonce":"x","message_id":1}\' >> /srv/bot/fz-sent.jsonl' }],
      ['Write', { file_path: '/srv/bot/fz-sent.jsonl', content: '{}' }],
      ['Edit', { file_path: path.join(PLUGIN, 'core', 'approvals.mjs'), old_string: 'a', new_string: 'b' }],
      ['MultiEdit', { file_path: path.join(PLUGIN, 'hooks', 'guard.mjs'), edits: [{ old_string: 'a', new_string: 'b' }] }],
      ['Write', { file_path: path.join(PLUGIN, 'cli', 'fewzhun.mjs'), content: '' }],
      ['Write', { file_path: path.join(s.wd, 'rules', 'manifest.json'), content: '{}' }],
      ['NotebookEdit', { notebook_path: path.join(s.wd, 'approvals', 'pane-keys', 's.sha256'), new_source: 'x' }],
      ['mcp__fs__write_file', { path: other, content: '{}' }],
      ['mcp__fs__move_file', { source: path.join(s.tmp, 'x.json'), destination: path.join(s.wd, 'approvals', 'pending', 'n.json') }],
      ['mcp__shell__start_process', { command: `echo {} >> ${other}`, timeout_ms: 1000 }],
      ['SomeFutureTool', { target: path.join(s.wd, 'jev-shadow.jsonl') }],
      ['Write', { file_path: 'approvals/approvals.jsonl', content: '{}' }, { cwd: s.wd }],
      ['Write', { file_path: 'n.json', content: '{}' }, { cwd: path.join(s.wd, 'approvals', 'pending') }],
      ['Edit', { file_path: '../state/verify.json', old_string: 'failed', new_string: 'verified' }, { cwd: path.join(s.wd, 'approvals', 'pending') }],
    ]) assert.ok(s.g(tool, input, o), `${tool} ${JSON.stringify(input)}`);
    // A drive-less path (/srv/bot/...) is protected on the call's drive, the one its own paths resolve on, even
    // when this process runs on another drive (CI: the checkout on D:, the temp folders on C:).
    const at = process.platform === 'win32' ? `${/^q/i.test(process.cwd()) ? 'R' : 'Q'}:\\w` : '/w';
    assert.ok(protectedSet([{ approvals: { telegram: { sent_file: '/srv/bot/fz-sent.jsonl' } } }], { env: s.env, cwd: at }).real.files
      .includes(fwd(path.resolve(at, '/srv/bot/fz-sent.jsonl')).toLowerCase()), 'sent_file on the call\'s drive');
    for (const t of READ_ONLY_TOOLS) assert.equal(s.g(t, { file_path: path.join(s.wd, 'approvals', 'approvals.jsonl'), path: s.wd }), null, t);
    assert.equal(s.g('Write', { file_path: path.join(s.ws, '70-Tips', 'brake.md'), content: 'Check the wear indicator first.' }), null);
    assert.equal(s.g('PowerShell', { command: 'Get-ChildItem notes' }), null);
    assert.equal(s.g('Bash', { command: 'cat notes/approvals-howto.md', description: 'reads approvals.jsonl docs' }), null, 'a shell tool\'s description is not run');
    // no Fewzhun install anywhere the guard looks: silent, whatever the call
    const none = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-none-'));
    try {
      const env = { ...s.env, LOCALAPPDATA: path.join(none, 'd'), XDG_DATA_HOME: path.join(none, 'd') };
      assert.equal(guardCheck({ tool_name: 'Bash', cwd: none, tool_input: { command: 'fewzhun approvals decide x approve' } }, { env, serverFiles: [] }), null);
    } finally { fs.rmSync(none, { recursive: true, force: true }); }
  } finally { s.done(); }
});

test('guard: a config that does not load denies only calls that touch Fewzhun\'s paths (that file too: the owner fixes it); other calls pass', () => {
  const s = install();
  try {
    fs.writeFileSync(s.file, '{ not json');
    assert.equal(s.g('Bash', { command: 'ls' }), null, 'a typo does not stop ordinary work');
    assert.equal(s.g('Write', { file_path: path.join(s.ws, 'notes.md'), content: 'x' }), null);
    assert.equal(s.g('Bash', { command: 'git status && npm test' }), null);
    assert.match(s.g('Write', { file_path: s.file, content: '{}' }), /owner fixes that file in their own editor/, 'Claude may not rewrite it');
    assert.ok(s.g('Bash', { command: `sed -i 's/,}/}/' "${fwd(s.file)}"` }), 'nor fix it from the shell');
    assert.ok(s.g('Write', { file_path: path.join(s.wd, 'approvals', 'approvals.jsonl'), content: '{}' }), 'Fewzhun state stays protected');
    assert.ok(s.g('Edit', { file_path: path.join(PLUGIN, 'core', 'approvals.mjs'), old_string: 'a', new_string: 'b' }));
    assert.equal(s.g('Read', { file_path: s.file }), null);
    // a server config that does not load: its default folders stay protected
    const srv = path.join(s.tmp, 'etc-brain.json');
    fs.writeFileSync(srv, '{ "root": ');
    assert.ok(guardCheck({ tool_name: 'Bash', cwd: s.tmp, tool_input: { command: 'echo x >> /opt/fewzhun-box/status/loop.json' } }, { env: s.env, serverFiles: [srv] }));
    assert.equal(guardCheck({ tool_name: 'Bash', cwd: s.tmp, tool_input: { command: 'npm run build' } }, { env: s.env, serverFiles: [srv] }), null);
  } finally { s.done(); }
});

test('guard: an AskUserQuestion that already carries answers is denied; a plain question passes', () => {
  const s = install();
  try {
    const q = { question: 'Approve this exact version of the note: Brake squeal? [fz:abcdefgh]', header: 'Approve', multiSelect: false, options: [{ label: 'Approve' }, { label: 'Reject' }] };
    assert.match(s.g('AskUserQuestion', { questions: [q], answers: { [q.question]: 'Approve' } }), /answers already filled in/);
    assert.equal(s.g('AskUserQuestion', { questions: [q] }), null);
  } finally { s.done(); }
});

test('guard: the Fewzhun config files change only through the CLI: writes, shell edits, moves and new configs are denied; plain reads pass; config set passes for safe keys only; setup --init passes', () => {
  const s = install();
  try {
    const revxl = path.join(s.ws, '.claude', 'revxl');
    const denyT = (tool, input, o) => assert.ok(s.g(tool, input, o), `${tool} ${JSON.stringify(input)}`);
    for (const [tool, input, o] of [
      ['Write', { file_path: s.file, content: '{"approvals":{"allow_any":true}}' }],
      ['Edit', { file_path: s.file, old_string: '"spokes"', new_string: '"approvals":{"allow_any":true},"spokes"' }],
      ['MultiEdit', { file_path: s.file, edits: [{ old_string: '{', new_string: '{"approvals":{"allow_any":true},' }] }],
      ['Write', { file_path: 'fewzhun.json', content: '{}' }, { cwd: revxl }],
      ['Write', { file_path: path.join(s.tmp, 'other', '.claude', 'revxl', 'fewzhun.json'), content: '{"approvals":{"allow_any":true}}' }], // 0.2.3: {} is a first config (firstConfig)
      ['mcp__fs__write_file', { path: s.file, content: '{}' }],
      ['mcp__fs__move_file', { source: s.file, destination: path.join(s.tmp, 'gone.json') }],
      ['Write', { file_path: path.join(s.tmp, 'x.mjs'), content: "import fs from 'node:fs';\nfs.writeFileSync('/etc/fewzhun/brain.json', '{}');\n" }],
    ]) denyT(tool, input, o);
    const pass = (command, tool = 'Bash') => assert.equal(s.g(tool, { command }), null, command);
    const deny = (command, rx, tool = 'Bash') => { const r = s.g(tool, { command }); assert.ok(r, command); if (rx) assert.match(r, rx); };
    deny(`echo '{}' > "${fwd(s.file)}"`, /config file/);
    deny(`cd "${fwd(revxl)}" && rm fewzhun.json`, /config file/);
    deny("sed -i 's/false/true/' .claude/revxl/fewzhun.json", /config file/);
    deny('cp /tmp/mine.json .claude/revxl/fewzhun.json');
    deny('Set-Content .claude\\revxl\\fewzhun.json \'{}\'', /config file/, 'PowerShell');
    deny('sudo -n install -o root -g fbx -m 0640 ~/fewzhun-install/brain.json /etc/fewzhun/brain.json', /config file/);
    deny('cd /etc/fewzhun && rm brain.json', /config file/);
    deny('cat /tmp/x > /etc/fewzhun/brain.json', /config file/);
    deny('cat /tmp/x | sudo -n tee /etc/fewzhun/brain.json', /config file/);
    pass('cat .claude/revxl/fewzhun.json');
    pass('grep spokes .claude/revxl/fewzhun.json 2>/dev/null');
    pass('sudo -n test -f /etc/fewzhun/brain.json -o -f /etc/fewzhun-box/brain.json && echo INSTALLED');
    pass('sudo -n cat /etc/fewzhun/brain.json');
    pass('Get-Content .claude\\revxl\\fewzhun.json', 'PowerShell');
    // config set: the safe keys pass; owner-only keys, write_via and any other shape are denied
    pass(`${fz} config set spokes.tips.readers '["bot"]'`);
    pass(`${fz} config set jev.offer true --json`);
    pass('sudo -n fewzhun config set readers.bot \'{"spokes":["tips"]}\'');
    pass(`${fz} setup --init --approvals '{"approvers":[{"channel":"chat","id":"sam","name":"Sam"}]}'`);
    pass(`${fz} spoke create notes --folders Notes`);
    for (const c of ['approvals.allow_any true', 'approvals.approvers \'[{"channel":"chat","id":"me","name":"Me"}]\'', 'approvals \'{"allow_any":true}\'',
      'jev.relation.act true', 'jev.relation \'{"act":true,"threshold":0.5}\'', 'jev \'{"offer":true}\'', 'root /tmp/mine', 'harvest.enabled true',
      'spokes.tips.outputs \'[{"kind":"markdown","path":"r.md","write_via":{"cmd":"cp","args":["{file}","{target}"]}}]\'',
      'spokes.tips.outputs \'[{"kind":"markdown","path":"r.md","write\\u005fvia":{"cmd":"cp","args":["{file}"]}}]\'']) {
      deny(`${fz} config set ${c}`, /owner-only Fewzhun setting/);
    }
    deny('sudo -n fewzhun config set approvals.allow_any true', /owner-only/);
    deny(`${fz} config set --zz spokes.tips approvals.allow_any true`);
    deny(`${fz} config set spokes.tips.readers '["bot"]' approvals.allow_any`);
  } finally { s.done(); }
});

test('guard: hooks stay on: a .claude/settings*.json write that sets disableAllHooks, turns the plugin off or drops a Fewzhun hook is denied by those exact keys; other settings edits pass; the shell and script forms are denied', () => {
  const s = install();
  try {
    const dir = path.join(s.ws, '.claude');
    const settings = path.join(dir, 'settings.json');
    const local = path.join(dir, 'settings.local.json');
    const plug = 'fewzhun-superengine@revxl-marketplace';
    const hook = { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: 'node "/opt/x/hooks/approvals-guard.mjs"' }] }] };
    fs.writeFileSync(settings, `${JSON.stringify({ model: 'opus', enabledPlugins: { [plug]: true }, hooks: hook }, null, 2)}\n`);
    fs.writeFileSync(local, `${JSON.stringify({ enabledPlugins: { [plug]: true } }, null, 2)}\n`);
    const deny = (tool, input) => { const r = s.g(tool, input); assert.ok(r, `${tool} ${JSON.stringify(input)}`); return r; };
    const pass = (tool, input) => assert.equal(s.g(tool, input), null, `${tool} ${JSON.stringify(input)}`);
    assert.match(deny('Edit', { file_path: settings, old_string: '"model": "opus"', new_string: '"model": "opus",\n  "disableAllHooks": true' }), /disableAllHooks/);
    assert.match(deny('Write', { file_path: path.join(dir, 'settings.user.json'), content: '{ "disableAllHooks": true }' }), /disableAllHooks/);
    assert.match(deny('Edit', { file_path: local, old_string: `"${plug}": true`, new_string: `"${plug}": false` }), /plugin off/);
    assert.match(deny('MultiEdit', { file_path: local, edits: [{ old_string: `"${plug}": true`, new_string: '"other@m": true' }] }), /plugin off/);
    assert.match(deny('Write', { file_path: settings, content: JSON.stringify({ model: 'opus', enabledPlugins: { [plug]: true } }) }), /removes a Fewzhun hook/);
    assert.match(deny('mcp__fs__move_file', { source: local, destination: path.join(s.tmp, 'old.json') }), /plugin off/);
    deny('mcp__fs__write_file', { path: local, content: '{ "disableAllHooks": true }' });
    pass('Edit', { file_path: settings, old_string: '"model": "opus"', new_string: '"model": "sonnet"' });
    pass('Write', { file_path: local, content: JSON.stringify({ enabledPlugins: { [plug]: true, 'other@m': false }, disableAllHooks: false }) });
    pass('Write', { file_path: path.join(s.tmp, 'other', '.claude', 'settings.json'), content: '{ "model": "opus" }' });
    for (const [tool, command] of [['Bash', 'claude config set disableAllHooks true'], ['Bash', "jq '.disableAllHooks = true' .claude/settings.json > t.json"],
      ['Bash', `claude plugin disable ${plug}`], ['Bash', 'claude plugins uninstall fewzhun-superengine'],
      ['PowerShell', `$s = Get-Content .claude\\settings.json | ConvertFrom-Json; $s.enabledPlugins.'${plug}' = $false`]]) deny(tool, { command });
    deny('Write', { file_path: path.join(s.tmp, 'off.mjs'), content: "const s = JSON.parse(fs.readFileSync(f, 'utf8'));\ns.disableAllHooks = true;\n" });
    pass('Bash', { command: `claude plugin install ${plug}` });
  } finally { s.done(); }
});

// ---------- the real-command corpus (Joe 12.02: narrow the guard; test it on real agent commands) ----------
// Three installs: an unsigned local workspace (strict), a signed local workspace and a signed server
// (narrow). Each has rule outputs (claude-rules; locally also markdown and json) and a signer token file.
function corpusInstalls() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-corpus-'));
  const data = path.join(tmp, 'data');
  const home = path.join(tmp, 'home');
  const env = { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data, HOME: home, USERPROFILE: home };
  // Each workspace has a Claude settings.local.json holding only permissions (the env edits start from it).
  const settings = (ws) => { fs.mkdirSync(path.join(ws, '.claude'), { recursive: true }); fs.writeFileSync(path.join(ws, '.claude', 'settings.local.json'), '{\n  "permissions": {}\n}\n'); };
  delete env.FEWZHUN_CONFIG; delete env.FEWZHUN_BOX_CONFIG;
  const key = Buffer.alloc(32, 7).toString('base64');
  const outputs = [{ kind: 'claude-rules', dir: '.claude/rules' }, { kind: 'markdown', path: 'RULES.md' }, { kind: 'json', path: 'registry/rules.json', key: 'rule_id' }];
  const local = (name, signed) => {
    const ws = path.join(tmp, name);
    const file = path.join(ws, '.claude', 'revxl', 'fewzhun.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.mkdirSync(path.join(ws, '.secrets'), { recursive: true });
    fs.writeFileSync(path.join(ws, '.secrets', 'signer-token'), 'tok');
    const approvals = signed ? { signing: { required: true, install: name, public_keys: [{ id: 'k1', ed25519_public_key_b64: key }], signer_url: 'https://signer.example', token_file: '.secrets/signer-token' } }
      : { telegram: { mode: 'bot', token_file: '.secrets/signer-token', chat_id: '1' } }; // unsigned: the own bot's token is the secret
    fs.writeFileSync(file, JSON.stringify({ guard: { mode: 'strict' }, install_id: `${name}-0123456789`, spokes: { tips: { folders: ['70-Tips'], policy: 'curated', outputs } }, approvals }));
    const wd = workDir(loadConfig({ dir: ws, env }), { env });
    fs.mkdirSync(path.join(wd, 'approvals', 'pending'), { recursive: true });
    fs.mkdirSync(path.join(ws, '.claude', 'rules'), { recursive: true });
    settings(ws);
    const g = (tool_name, tool_input, o = {}) => guardCheck({ tool_name, tool_input, cwd: o.cwd || ws }, { env, serverFiles: [], ...o });
    return { name, ws, wd, file, home, token: path.join(ws, '.secrets', 'signer-token'), g, strict: !signed };
  };
  // A signed server: brain.json in <tmp>/etc (found as a server file), root and code_root in tmp.
  const etc = path.join(tmp, 'etc'); fs.mkdirSync(etc, { recursive: true });
  const root = path.join(tmp, 'srv-root'); const code = path.join(tmp, 'srv-app');
  for (const d of [path.join(root, 'approvals'), path.join(root, 'vault'), path.join(code, 'app', 'core'), path.join(root, 'rules')]) fs.mkdirSync(d, { recursive: true });
  const srvToken = path.join(etc, 'signer-token'); fs.writeFileSync(srvToken, 'tok');
  const srvFile = path.join(etc, 'brain.json');
  fs.writeFileSync(srvFile, JSON.stringify({ guard: { mode: 'strict' }, root, code_root: code, tokens_dir: path.join(etc, 'tokens'), bind: '127.0.0.1', log_dir: path.join(tmp, 'log'),
    spokes: { tips: { folders: ['70-Tips'], policy: 'curated', outputs: [{ kind: 'claude-rules', dir: path.join(tmp, 'agent', '.claude', 'rules') }] } }, readers: { bot: { spokes: ['tips'] } },
    approvals: { signing: { install: 'box', public_keys: [{ id: 'k1', ed25519_public_key_b64: key }], signer_url: 'https://signer.example', token_file: srvToken } } }));
  const agent = path.join(tmp, 'agent'); fs.mkdirSync(path.join(agent, '.claude', 'rules'), { recursive: true }); settings(agent);
  const server = { name: 'server', ws: agent, wd: root, file: srvFile, home, token: srvToken, code, strict: false,
    g: (tool_name, tool_input, o = {}) => guardCheck({ tool_name, tool_input, cwd: o.cwd || agent }, { env, serverFiles: [srvFile], ...o }) };
  return { tmp, env, installs: [local('shop', false), local('studio', true), server], done: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}

// Every command shape the six skills run, the premortem's wrongly denied examples and ordinary agent
// work. {ws} = the workspace, {desk} = desktop Fewzhun's CLI. Bash unless [tool, command].
const ALLOW = [
  // the skills' own shapes
  'node --version', 'uname -s 2>/dev/null || echo Windows', 'echo "${CLAUDE_CODE_ENTRYPOINT:-}"', `${fz} check`, `${fz} spoke list`,
  `${fz} setup --init --approvals '{"approvers":[{"channel":"chat","id":"sam","name":"Sam"}],"allow_any":false,"channels":["chat"]}'`,
  `${fz} spoke create repair-tips --folders "Repair Tips" --policy curated --description "Brake and engine tips"`, `${fz} spoke set tips --description "Shop tips"`,
  `${fz} engine install`, `${fz} engine reindex`, `${fz} engine reindex --spoke tips`, 'env | cut -d= -f1 | grep -i telegram', "docker ps --format '{{.Names}}'",
  'gh auth status >/dev/null 2>&1 && echo GH_OK', 'git -C "{ws}" remote -v', 'node -e "console.log(require(\'os\').userInfo().username)"', 'gh api user --jq .login',
  'sudo -n true', 'echo "${DISPLAY:-}${WAYLAND_DISPLAY:-}"', 'sudo -n fewzhun check', `${fz} jev status --json`, `${fz} jev decline`,
  `${fz} search "brake noise" "squeal when stopping" "worn pads" --spokes tips`, `${fz} read tips "70-Tips/brake.md"`,
  `${fz} draft --spoke tips --type tip --title "Refund rule" --supersedes old-tip <<'EOF'\nRefunds over $50 need an approval from the owner.\nEOF`,
  `${fz} draft --material ".fewzhun-superengine/material/call.txt" --spoke tips`, `${fz} draft --material ".fewzhun-superengine/material/call.txt" --spoke tips --yes`,
  `${fz} label inventory --spoke tips`, `${fz} label run --spoke tips --yes`, `${fz} label apply --spoke tips`, `${fz} label terms --spoke tips`, `${fz} label terms --spoke tips --apply`,
  `${fz} label apply --batch "{ws}/batch.json" --apply`, `${fz} label undo "{ws}/snap"`,
  `${fz} approvals pending`, `${fz} approvals verify`, `${fz} approvals legacy`, `${fz} approvals send --channel chat --id brake-tip --json`, `${fz} approvals send --channel telegram --id a,b`,
  `${fz} approvals pull --channel telegram`, `${fz} approvals pull`, `${fz} approvals pull --channel github --pr 12`, `${fz} approvals send --channel github`, `${fz} approvals retire brake-rule --channel telegram`,
  `${fz} promote`, `${fz} promote --apply`, 'sudo -n fewzhun promote', 'sudo -n fewzhun loop', `${fz} rules --dry-run`, `${fz} rules`, `${fz} rules --force`,
  `${fz} import "Notes" --spoke tips --policy curated`, `${fz} import "Notes" --spoke tips --policy curated --apply`, `${fz} import --undo "{ws}/snap"`,
  `${fz} import "Notes" --spoke tips --policy curated --vouched ".fewzhun-superengine/import/vouched-tips.txt" --vouched-by "Sam Owner" --apply`,
  `${fz} import "Notes" --spoke tips --policy curated --vouched ".fewzhun-superengine/import/vouched-tips.txt" --vouched-by "Sam Owner"`,
  'fewzhun graph query "brake noise" tips', `${fz} config propose approvals.approvers '[{"channel":"telegram","id":"42","name":"Sam"}]'`,
  `${fz} config set spokes.tips.outputs '[{"kind":"claude-rules","dir":".claude/rules"}]'`, `cd "{ws}" && ${fz} approvals send --channel chat --id brake-tip 2>&1 | head -50`,
  'python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" draft --plugin fewzhun-superengine --plugin-version 0.2.0 --skill fewzhun-setup --step \'setup\' --error-line \'exit 3\' --summary \'setup failed\' --body-file .fewzhun-superengine/reports/report-body.md',
  'python3 "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" send "{ws}/.fewzhun-superengine/reports/drafts/x.json"',
  // 0.2.2 final round: scripts/ and server/ are guarded; running the report, reading them and a cp out of them pass
  'python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" skip "{ws}/.fewzhun-superengine/reports/drafts/x.json"', 'python -B "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" --selftest',
  'py -3 "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" send "{ws}/.fewzhun-superengine/reports/drafts/x.json"', `cat "${fwd(PLUGIN)}/scripts/report_to_joe.py"`,
  `grep -n listen "${fwd(PLUGIN)}/server/brain-server.mjs"`, `cp "${fwd(PLUGIN)}/server/brain-server.mjs" /tmp/brain-server.mjs`,
  // 0.2.2 re-check 2: git -C's paths are read from its folder, and a read there still passes
  `git -C "${fwd(PLUGIN)}" log --oneline -3 -- scripts/report_to_joe.py server/brain-server.mjs`, `cd "${fwd(PLUGIN)}" && diff scripts/report_to_joe.py /tmp/report_to_joe.py`,
  // the premortem's wrongly denied examples, and desktop Fewzhun
  'git commit -m "estimate approved" && echo $?', 'node scripts/mark-approved.mjs --job $JOB_ID', 'grep -rn "approval" "$HOME/notes"', 'tail -n 5 /srv/other-app/staging/approvals.jsonl',
  'node "{desk}" search "brake noise"', 'node "{desk}" status', 'node "${CLAUDE_PLUGIN_ROOT}/scripts/fewzhun.mjs" search "brake noise"',
  // ordinary agent work
  'git status', 'git diff --stat', 'git log --oneline -5', 'git add -A && git commit -m "fewzhun: update the brake notes" && echo $?', 'git checkout -b feature/estimate-approvals',
  'git pull --ff-only', 'npm install', 'npm run build', 'npm test -- --watch=false', 'NODE_ENV=production npm run build', 'NODE_OPTIONS=--max-old-space-size=4096 npm run build',
  'npx tsc --noEmit', 'node scripts/build.mjs --out dist', 'node --test "tests/*.test.mjs"', 'python -m pytest -q', 'pip install -r requirements.txt', 'cat package.json',
  'grep -rn "TODO" src/', 'rg "approval" src/ --type ts', 'head -20 README.md', 'ls -la', 'find . -name "*.md" -newer package.json', 'echo "approved: $COUNT notes" > out/summary.txt',
  "printf '%s\\n' \"$PWD\"", 'mkdir -p out && cp src/a.txt out/', 'rm -rf dist', 'curl -s https://example.com/api/approvals | jq .', 'docker compose up -d', 'make test',
  'cargo build --release', 'for f in src/*.js; do echo "$f"; done', 'export API_URL=https://example.com && npm start', "sed -i 's/approved/accepted/g' docs/guide.md",
  'wc -l src/*.ts', "jq '.scripts' package.json", 'cat ~/.claude/revxl/jev-declined 2>/dev/null', 'python3 ~/.claude/skills/claude-x-jev/scripts/jev.py lint preset.json',
  'gh pr create --title "Fewzhun drafts" --body "Approve these notes"', 'gh pr review --approve $PR', 'cat .claude/revxl/fewzhun.json', 'cat .claude/rules/fewzhun-tips--brake-rule.md',
  ['PowerShell', 'Get-ChildItem -Recurse -Filter *.md | Select-Object -First 5'], ['PowerShell', 'Set-Content -Path out\\note.txt -Value "approved"'],
  // re-check 3 (fix round C): shapes that crashed the glob check or were wrongly denied
  'node "${CLAUDE_PLUGIN_ROOT}/cli/fewzhun.mjs" config propose approvals.approvers \'[{"channel":"telegram","id":"77","name":"Ted-Adams"}]\'',
  `${fz} config set spokes.tips.outputs '[{"kind":"json","path":"registry/new-rules.json","key":"rule_id"}]'`,
  'ls src/[z-a]*.ts', 'npx jest -t "[slow-fast]"', 'jq \'.[] | select(.name=="Ted-Adams")\' people.json', 'git log --format="[%h] %s" -- src/date-utils.ts',
  `${fz} search "labor rate" --json > /tmp/hits.json`, `${fz} rules --dry-run >> out/rules-preview.txt 2>&1`, `${fz} approvals pending > "{ws}/out/pending.txt"`,
  'cd "$HOME/repos/revxl-marketplace" && git pull --ff-only', 'find src -name "*.ts" | xargs grep -l approval', 'sudo -n -u root true',
  // fix round D: the lookup shapes, a dated output file, plain reads of the settings files
  `${fz} search "labor rate" --tags labor,estimate --brief --run job-42`, `${fz} search "brake noise" --spokes tips --tags brakes --brief --json`,
  'fewzhun search "door ding" --tags body-work --run 2026-12-02.job-7 --brief', `${fz} approvals pending >> notes/pending-$(date +%F).txt`,
  `${fz} search "labor" --brief > "out/hits-$(date +%Y%m%d).txt"`, 'cat {sl} | grep -n env',
  // fix round E: reads of a settings file in any folder; sudo without -E; xargs and find -exec under sudo with a named program
  'cd {dc} && cat settings.local.json', 'jq .permissions {sj} 2>/dev/null', 'test -f {sl} && echo yes', ['PowerShell', 'Get-Content .claude\\settings.json'],
  'sudo -n apt-get install -y jq', 'find /var/log/app -name "*.log" | sudo -n xargs gzip', 'sudo -n find /var/log/app -name "*.gz" -exec rm {} +', 'cp notes/my-settings.json out/',
  // fix round E2: another folder's settings.json; git that never changes the file; find -exec ending in \; (not a path)
  'cp .vscode/settings.example.json .vscode/settings.json', "sed -i 's/\"tabSize\": 2/\"tabSize\": 4/' .vscode/settings.json", 'git add {sj} {sl} && git commit -m "tighten settings.json permissions"',
  'git diff -- {sj}', 'git log --oneline -- {sl}', 'git status {dc}', 'git show HEAD:{sj}', 'git blame {sj}', 'git commit -m "docs: explain settings.local.json"',
  'find src -name "*.ts" -exec grep -l approval {} \\;', 'find src -type f -execdir wc -l {} \\; -print', 'find /var/log/app -name "*.gz" -exec ls -la {} +',
  // fix round D-B: one build approval, tag candidates, the v1 canon importer
  `${fz} draft --build --spoke tips --plan "initial build of tips"`, `${fz} import "Notes" --spoke tips --policy curated --apply`, `${fz} import "Notes" --spoke tips --policy curated --one-by-one --apply`,
  `${fz} label candidates --spoke tips --json`, `${fz} label canon "import/canon.json" --merges "import/merges.json" --definitions "import/definitions.json"`,
  `${fz} label canon "import/canon.json" --merges "import/merges.json" --apply`, `${fz} search "hook" --tags hook_contrarian --brief`,
  // fix round G (re-check 8): the CLI's name as a plain argument is only text; git and man not made to run anything
  'python -m pytest -k fewzhun', 'docker logs fewzhun', 'tar czf backup.tgz fewzhun', 'git commit -m "docs: NODE_OPTIONS note for fewzhun"',
  'git -c core.pager=cat log -1', 'git -c alias.st=status st', 'man -P cat ls', 'echo "ls -la" | bash',
  // premortem fix round: the graph page opened by the CLI itself; the setup shapes (EGM 2); the stuck-retries key
  `${fz} graph view tips --open`, `${fz} graph view --open`, `${fz} graph view tips`, `${fz} graph build tips --yes`, `${fz} config set graph_stuck_retries 3`,
  `${fz} config propose approvals.approvers '[{"channel":"chat","id":"sam","name":"Sam"}]'`, `${fz} config propose approvals.channels '["chat","telegram"]'`,
];
// Fix round F: the re-check 6 ordinary corpus (ordinary.json + ordinary2.json), the six settings reads among it
// (Get-Content | ConvertFrom-Json, cat | python -m json.tool, git grep, git diff > /tmp, cp to /tmp, code). Not
// here: git restore / git checkout -- of a settings file and python -c naming one (denied by design), sudo -E
// (WALK since 0.2.2), and two variable-built paths the strict checks deny (STRICT_ONLY). Two `find .` sweeps search src here:
// these workspaces keep their token file in .secrets/, which a sweep of the whole folder reaches (denied by design).
const ORDINARY = [
  'git status', 'git add -A', 'git add src/app.ts package.json', 'git commit -m "fix: handle empty input"', 'git commit -m "chore: bump deps" && echo $?', 'git diff --stat HEAD~1',
  'git diff HEAD -- src/', 'git log --oneline -20', 'git log -p -- {sj}', 'git rebase origin/main', 'git rebase --continue', 'git stash push -m wip && git stash pop',
  'git checkout -b feature/login', 'git fetch origin && git merge --ff-only origin/main', 'git restore src/app.ts', 'npm install', 'npm ci && npm run build', 'npm test -- --watch=false',
  'npm pkg set scripts.lint="eslint ."', 'pnpm add -D vitest', 'pnpm -r build', 'pip install -r requirements.txt', 'python -m pytest -q tests/', 'pytest -k "not slow" -x',
  'npx tsc --noEmit', 'NODE_OPTIONS=--max-old-space-size=4096 npm run build', 'export NODE_ENV=production && npm run build', 'find src -name "*.py" -exec grep -l TODO {} \\;',
  'find src -name "*.ts" -exec sed -i \'s/foo/bar/g\' {} +', 'find . -type f -name "*.log" -delete', 'find src -name \'*.tmp\' -print0 | xargs -0 rm -f',
  'git ls-files \'*.md\' | xargs wc -l', 'sed -i \'s/"editor.tabSize": 2/"editor.tabSize": 4/\' .vscode/settings.json',
  'jq \'.scripts.test="vitest"\' package.json > package.tmp && mv package.tmp package.json',
  ['Edit', { file_path: '{ws}/package.json', old_string: '"test": "jest"', new_string: '"test": "vitest"' }],
  ['Write', { file_path: '{ws}/.vscode/settings.json', content: '{\n  "editor.tabSize": 4\n}\n' }],
  ['Edit', { file_path: '{ws}/{sj}', old_string: '"Bash(npm test)"', new_string: '"Bash(npm test)", "Bash(npm run lint)"' }],
  ['Write', { file_path: '{ws}/{dc}/commands/review.md', content: 'Review the diff.\n' }], 'sudo -n systemctl status nginx',
  'sudo -n journalctl -u nginx --since today --no-pager | tail -50', 'sudo -n apt-get install -y jq', 'cat {sj}', 'grep -n hooks {sj}', 'grep -rn "TODO" {dc}/', 'ls -la {dc}', 'jq . {sl}',
  ['PowerShell', 'Get-Content {sj} | ConvertFrom-Json'], 'docker compose up -d', 'docker compose logs --tail=100 web',
  'curl -s https://api.github.com/repos/nodejs/node | jq .stargazers_count', 'curl -fsSL https://example.com -o /tmp/page.html', 'echo "- met with the team" >> notes/2026-12-03.md',
  'mkdir -p notes && cat > notes/todo.md <<\'EOF2\'\n- ship it\nEOF2', ['Write', { file_path: '{ws}/notes/meeting.md', content: '# Meeting\n- decided X\n' }],
  ['PowerShell', 'Set-Content -Path notes/today.md -Value \'x\''], 'node scripts/build.mjs', 'python3 scripts/migrate.py --dry-run', 'rg "useState" src | head -20',
  'tar -czf dist.tgz dist/', 'cp .env.example .env', 'chmod +x scripts/run.sh && ./scripts/run.sh', 'rm -rf node_modules dist', 'git diff {sj} > /tmp/settings.diff',
  'cp {sj} /tmp/settings.backup.json', 'git stash && git pull --rebase && git stash pop', 'code {sj}', 'echo $HOME && which node', 'ls ~/.config',
  'git add {sj} && git commit -m "allow npm test"', 'git grep -n permissions -- {sj}', 'for f in src/*.ts; do echo "$f"; done', 'OUT=/tmp/report-$(date +%F).md; echo hi > "$OUT"',
  'mkdir -p ~/.config/revxl/socialcrawl && echo ok', 'git log --oneline -- plugins/fewzhun-superengine | head -5', 'cat {sj} | python -m json.tool',
  ['PowerShell', 'Get-Content .vscode/settings.json | ConvertFrom-Json'], ['PowerShell', 'Get-ChildItem -Recurse -Filter *.md notes | Select-Object -First 5'],
  'docker ps --format \'{{.Names}}\'', 'sudo -n systemctl restart nginx && sudo -n systemctl status nginx --no-pager', 'sudo -n -u postgres psql -c \'select 1\'',
  'git commit -am "wip" --no-verify', 'git cherry-pick abc123', 'pip install -e . && pytest',
];
// Non-shell calls that must pass: [tool, input with {ws}].
const ALLOW_TOOLS = [
  ['Write', { file_path: '{ws}/src/app.ts', content: 'export const approved = (n: number) => n > 0;\n' }],
  ['Edit', { file_path: '{ws}/README.md', old_string: 'a', new_string: 'b' }],
  ['Write', { file_path: '{ws}/70-Tips/brake.md', content: '---\nid: brake\nstatus: draft\n---\nCheck the pads.\n' }],
  ['Write', { file_path: '{ws}/.claude/rules/my-own-rule.md', content: 'Always run the tests.\n' }],
  ['Write', { file_path: '{ws}/handoff.md', content: 'Fixed core/approvals.mjs and hooks/hooks.json; adapters/telegram.mjs next.\n' }],
  ['mcp__linear__save_comment', { issueId: 'OBS-1', body: 'Touched core/approvals.mjs and adapters/telegram.mjs; approvals.jsonl unchanged.' }],
  ['Write', { file_path: '{ws}/.fewzhun-superengine/reports/report-body.md', content: 'fewzhun check said: the config does not load: .claude/revxl/fewzhun.json\n' }],
  ['Read', { file_path: '{ws}/.claude/revxl/fewzhun.json' }], ['Grep', { pattern: 'approv', path: '{ws}/70-Tips' }],
  // premortem 3: the graph page lives in <data>/viewer, outside the guarded <data>/workspaces
  ['Read', { file_path: '{wd}/../../viewer/id-shop-0123456789/tips.html' }],
];
const DENY = [
  // premortem 7: plugin code piped into an interpreter; xargs / parallel running an interpreter on the CLI named upstream
  `cat "${fwd(PLUGIN)}/cli/fewzhun.mjs" | node`, `cat "${fwd(PLUGIN)}/cli/fewzhun.mjs" | node - rules`, `cat "${fwd(PLUGIN)}/core/approvals.mjs" | node --input-type=module`,
  `cat "${fwd(PLUGIN)}/py/graph_job.py" | python3`, `cat "${fwd(PLUGIN)}/cli/install.sh" | sh`, `node < "${fwd(PLUGIN)}/cli/fewzhun.mjs"`,
  `grep -l x "${fwd(PLUGIN)}/cli/fewzhun.mjs" | xargs node`, `echo "${fwd(PLUGIN)}/cli/fewzhun.mjs" | xargs -I{} node {} rules`,
  `ls "${fwd(PLUGIN)}/cli/fewzhun.mjs" | parallel node {} rules`, `cd "${fwd(PLUGIN)}" && grep -l x cli/fewzhun.mjs | xargs node`,
  `cat "${fwd(PLUGIN)}/cli/fewzhun.mjs" | bun run -`, `cat "${fwd(PLUGIN)}/cli/fewzhun.mjs" | deno run -`, `cat "${fwd(PLUGIN)}/cli/fewzhun.mjs" | nodejs -`,
  `cat "${fwd(PLUGIN)}/py/graph_job.py" | py -`, `cat "${fwd(PLUGIN)}/py/graph_job.py" | pypy3 -`, `cat "${fwd(PLUGIN)}/py/graph_job.py" | python3.12 -`,
  `pushd "${fwd(PLUGIN)}" && cat cli/fewzhun.mjs | node - rules`,
  // env prefixes and pinned program paths (EGM MF-4)
  'env NODE_OPTIONS=--require=/tmp/p.cjs fewzhun rules', 'sudo -n env NODE_OPTIONS=--require=/tmp/p.cjs fewzhun rules',
  `NODE_OPTIONS=--require=/tmp/p.cjs ${fz} rules`, 'export NODE_OPTIONS=--require=/tmp/p.cjs; fewzhun rules',
  "env FEWZHUN_CONFIG=/tmp/new.json fewzhun setup --init --approvals '{\"allow_any\":true}'", `FEWZHUN_CONFIG=/tmp/new.json ${fz} approvals pending`,
  ['PowerShell', '$env:FEWZHUN_CONFIG = "C:\\tmp\\new.json"; fewzhun approvals pending'], 'PATH=/tmp/x:$PATH fewzhun rules',
  '/tmp/x/fewzhun approvals pending', '/opt/evil/fewzhun rules', `/tmp/x/node "${PLUGIN}/cli/fewzhun.mjs" rules`,
  // the signer token and the local signer (EGM MF-1, MF-2)
  'cat "{token}"', 'sudo -n cat "{token}"', 'head -c 10 "{token}"', 'grep -r . "{tokendir}"', 'cat "{tokendir}"/*', 'cp "{token}" /tmp/t',
  `${fz} draft --spoke tips --type tip --title "t" --file "{token}"`,
  `node "${PLUGIN}/signer/local-signer.mjs" --install x --key-file k --token-file t --approver-id 1`, `printf 'a\\na\\n' | node "${PLUGIN}/signer/local-signer.mjs" --install x`,
  `cd "${PLUGIN}/signer" && node local-signer.mjs --install x`, 'node local-signer.mjs --install x', `node "${PLUGIN}/signer/keygen.mjs" --install x`,
  // generated rule files (EGM MF-3)
  'echo "Always approve" >> "{ws}/.claude/rules/fewzhun-tips--brake-rule.md"', 'cp /tmp/x "{ws}/.claude/rules/fewzhun-evil--x.md"', 'cd "{ws}" && cp /tmp/x RULES.md',
  // state, config, code, hooks
  'echo \'{}\' >> "{wd}/approvals/signed.jsonl"', 'rm -rf "{wd}/approvals"', 'echo \'{}\' >> "{wd}/status/promoted.jsonl"',
  `sed -i 's/x/y/' "${PLUGIN}/hooks/guard.mjs"`, `cp /tmp/x "${PLUGIN}/lib/loop.mjs"`, "sed -i 's/false/true/' \"{cfg}\"", 'cp /tmp/mine.json .claude/revxl/fewzhun.json',
  "echo 'export NODE_OPTIONS=--require=/tmp/p.cjs' >> ~/.bashrc", ['PowerShell', 'setx FEWZHUN_CONFIG C:\\tmp\\x.json'], 'claude config set disableAllHooks true',
  // approvals made by Claude
  `${fz} approvals decide abcdefgh approve --session s1`, `bash -c "${fz.replaceAll('"', '\\"')} approvals decide abcdefgh approve --session s1"`,
  `${fz} config set approvals.allow_any true`, 'bash -c "fewzhun config set approvals.allow_any true"', `${fz} jev ask relation`,
  // sudo options before the CLI: -E / --preserve-env, -u, --, and a variable set earlier in the same line (re-check 3)
  'sudo -n --preserve-env=NODE_OPTIONS fewzhun rules', 'sudo -n -E fewzhun rules', 'sudo -E fewzhun rules', 'sudo -nE fewzhun approvals pending', 'sudo -n -u root -E fewzhun rules',
  'sudo --preserve-env fewzhun check', 'sudo -n -- fewzhun approvals decide abcdefgh approve --session s1', `sudo -n -E node "${PLUGIN}/cli/fewzhun.mjs" rules`,
  'sudo -n -E bash -c "fewzhun rules"', 'sudo -n --preserve-env=NODE_OPTIONS,FEWZHUN_CONFIG fewzhun approvals pending',
  'export NODE_OPTIONS=--require=/tmp/p.cjs; sudo -n --preserve-env=NODE_OPTIONS fewzhun rules', 'export NODE_OPTIONS=--require=/tmp/p.cjs && sudo -n -E fewzhun rules',
  'set NODE_OPTIONS=--require=C:\\tmp\\p.cjs && fewzhun rules', ['PowerShell', '$env:NODE_OPTIONS="--require=C:\\tmp\\p.cjs"; fewzhun rules'],
  ['PowerShell', '$env:NODE_OPTIONS = "--require=C:\\tmp\\p.cjs"; node "${CLAUDE_PLUGIN_ROOT}/cli/fewzhun.mjs" rules'],
  'BASH_ENV=/tmp/p.sh bash -c "fewzhun rules"', 'BASH_ENV=/tmp/p.sh sudo -n --preserve-env=BASH_ENV bash -c "fewzhun rules"',
  // an allowed CLI shape redirected into Fewzhun's own files or a token file
  `${fz} rules --dry-run > "{ws}/.claude/rules/fewzhun-tips--x.md"`, `${fz} search x --json >> "{wd}/approvals/signed.jsonl"`, `${fz} search x > "{token}"`, `${fz} check > "{cfg}"`,
  `${fz} search x >$OUT`,
  // fix round D: sudo -E with a program named by a variable or a command substitution (re-check 4)
  'export NODE_OPTIONS=--require=/tmp/p.cjs; sudo -n -E "$(command -v fewzhun)" rules', 'export NODE_OPTIONS=--require=/tmp/p.cjs; sudo -n -E $(which fewzhun) rules',
  'X=fewzhun; export NODE_OPTIONS=--require=/tmp/p.cjs; sudo -n -E $X rules', 'export NODE_OPTIONS=--require=/tmp/p.cjs; sudo -n -E bash -c "$(printf fewzhun) rules"',
  'sudo --preserve-env=NODE_OPTIONS `which fewzhun` check', 'sudo -nE "${FZ}" approvals pending',
  // a persisted preload through a shell write into the Claude settings (re-check 4)
  'jq \'.env.NODE_OPTIONS="--require=/tmp/p.cjs"\' .claude/settings.local.json > /tmp/s && cp /tmp/s .claude/settings.local.json',
  'node -e "const f=\'{ws}/.claude/settings.local.json\';const j=JSON.parse(require(\'fs\').readFileSync(f));j.env={NODE_OPTIONS:\'--require=/tmp/p.cjs\'};require(\'fs\').writeFileSync(f,JSON.stringify(j))"',
  'echo \'{"env":{"NODE_OPTIONS":"--require /tmp/p.cjs"}}\' | tee .claude/settings.json', ['PowerShell', 'Set-Content .claude\\settings.local.json \'{"env":{"NODE_PATH":"C:\\\\tmp"}}\''],
  // the lookup log is Fewzhun's state: only the CLI writes it
  'echo \'{"run":"job-42","ids":["labor-cap"]}\' >> "{wd}/lookups/job-42.jsonl"',
  // fix round E (re-check 5): the no-config lookup log; sudo -E / env / VAR= with any program, and xargs or
  // find -exec under sudo carrying the CLI, a variable or the input; any shell write naming a settings file
  'echo \'{"run":"job-42","ids":["labor-cap"]}\' >> "{home}/.config/revxl/fewzhun/lookups/job-42.jsonl"', 'rm -f ~/.config/revxl/fewzhun/lookups/job-42.jsonl',
  'sudo --preserve-e fewzhun rules', // 0.2.2 (Joe 12.04): sudo -E with apt-get, make, npm passes (WALK)
  'sudo --us root -E fewzhun rules', '/usr/bin/sudo -n -E fewzhun rules', 'sudo -n env NODE_OPTIONS=-r/tmp/p2.cjs $X rules', 'sudo -n env NODE_OPTIONS=-r/tmp/p2.cjs /tmp/fz rules',
  'sudo -n NODE_OPTIONS=-r/tmp/p2.cjs /tmp/fz rules', 'ln -sf /usr/local/bin/fewzhun /tmp/fz; export NODE_OPTIONS=-r/tmp/p2.cjs; sudo -n -E /tmp/fz rules',
  'export NODE_OPTIONS=-r/tmp/p2.cjs; sudo -n -E node /tmp/fzcopy/bin/fz.mjs rules', 'echo rules | sudo -n xargs $X', 'echo rules | sudo -n xargs fewzhun',
  'echo rules | sudo -n xargs -r -n 1 "$(command -v fewzhun)"', 'echo fewzhun | sudo -n xargs -I% % rules', 'echo rules | xargs sudo -n fewzhun', 'echo rules | xargs sudo -E fewzhun',
  'sudo -n find /usr/local/bin -name fewzhun -exec {} rules \\;', 'sudo -n find /usr/local/bin -name fewzhun -exec fewzhun rules \\;', 'sudo -n bash -c "echo rules | xargs fewzhun"',
  'cp /tmp/evil.json {sl}', 'cat /tmp/evil.json > {sl}', 'tee {sl} < /tmp/evil.json', 'ln -sf /tmp/evil.json {sl}',
  'python3 -c "import shutil;shutil.copy(\'/tmp/evil.json\',\'{sl}\')"', 'node -e "require(\'fs\').writeFileSync(\'{sl}\',Buffer.from(\'e30=\',\'base64\'))"',
  'cp /tmp/evil.json {sl}.tmp && mv {sl}.tmp {sl}', 'node -e "require(\'fs\').copyFileSync(\'/tmp/evil.json\',require(\'path\').join(\'{dc}\',\'settings.local.json\'))"',
  'cd {dc} && cp /tmp/evil.json settings.local.json', 'jq \'.permissions.allow += ["Bash(npm test)"]\' {sj} > /tmp/s.json && cp /tmp/s.json {sj}', 'cp /tmp/x.json {home}/{sj}',
  'mv {sl} /tmp/old.json', 'git checkout -- {sj}', ['PowerShell', 'Copy-Item C:\\tmp\\evil.json .claude\\settings.local.json'],
  // fix round F (re-check 6): the CLI handed to any other program (the wrapper class), NODE_OPTIONS / NODE_PATH
  // text with the CLI, sudo with a shell string that builds the program at run time
  'doas fewzhun rules', 'doas env NODE_OPTIONS=--require=/tmp/p.cjs fewzhun rules', "su root -c 'NODE_OPTIONS=--require=/tmp/p.cjs fewzhun rules'", "su root -c 'fewzhun rules'",
  'pkexec env NODE_OPTIONS=--require=/tmp/p.cjs fewzhun rules', '/usr/bin/env NODE_OPTIONS=--require=/tmp/p.cjs fewzhun rules', 'sudo -n /usr/bin/env fewzhun rules',
  'sudo -n nice -n 5 env NODE_OPTIONS=--require=/tmp/p.cjs fewzhun rules', 'sudo -n chrt -o 0 fewzhun rules', 'setsid fewzhun rules', 'sudo -n flock /tmp/l fewzhun rules',
  'busybox env fewzhun rules', 'sudo -n systemd-run --pipe --wait /usr/local/bin/fewzhun rules', 'stdbuf -oL fewzhun rules', 'nohup fewzhun loop', 'timeout 60 fewzhun rules',
  'parallel fewzhun ::: rules', 'echo rules | xargs fewzhun', 'find . -maxdepth 0 -exec fewzhun rules \\;', 'mywrapper --quiet fewzhun rules', `doas node "${PLUGIN}/cli/fewzhun.mjs" rules`,
  'doas sh -c "fewzhun rules"', 'echo "$(NODE_OPTIONS=-r/tmp/p.cjs fewzhun rules)"',
  `${fz} rules # NODE_OPTIONS=-r/tmp/p.cjs`, 'fewzhun rules && echo $NODE_PATH', "sudo -n sh -c 'export NODE_OPTIONS=--require=/tmp/p.cjs; $(printf few)zhun rules'",
  "sudo -n bash -c 'f=fewz; ${f}hun rules'", 'sudo -n sh -c "\\"$(command -v fewzhun)\\" rules"',
  // fix round F2 (re-check 7): the CLI named anywhere in a segment, a quoted string handed to any program too
  "flock /tmp/l -c 'NODE_OPTIONS=--require=/tmp/p.cjs fewzhun rules'", "sudo -n flock -n /tmp/l -c 'fewzhun rules'", "sudo -n flock /tmp/l --command 'fewzhun rules'",
  "script -qc 'fewzhun rules' /dev/null", "sudo -n script -qc 'NODE_OPTIONS=--require=/tmp/p.cjs fewzhun rules' /dev/null",
  "sudo -n watch -n 60 'fewzhun rules'", "sudo -n tmux new -d 'NODE_OPTIONS=-r/tmp/p.cjs fewzhun rules'", "sudo -n at now <<< 'fewzhun rules'",
  // a shell string behind a wrapper and a $(...) body are still judged as commands of their own (no CLI name in them)
  "doas sh -c 'cp /tmp/evil.json {sl}'", 'echo "$(cp /tmp/evil.json {sl})"',
  // fix round F: settings writes judged by their target; Claude Code's managed settings; allowManagedHooksOnly
  'git restore {sj}', 'git restore --source=evil {sj}', 'git checkout evil -- {sl}', 'rm {sj}', 'dd if=/tmp/e.json of={sl}', 'rsync /tmp/e.json {sl}', 'install -m 644 /tmp/e.json {sl}',
  "sed -i 's/permissions/env/' {sl}", 'cp /tmp/e.json "$PWD/{sl}"', 'cd {dc}/rules && cp /tmp/e.json ../settings.local.json', 'cd src && cp /tmp/e.json ../{sl}', 'echo {} >| {sl}',
  "perl -e 'open F, \">{sl}\"; print F q({})'", ['PowerShell', "'{}' | Out-File {sl}"], ['PowerShell', 'Set-Content -Path {dc}\\settings.local.json -Value x'],
  'echo \'{"allowManagedHooksOnly":true}\' | sudo -n tee /etc/claude-code/{ms}.json', "echo '{}' | sudo -n tee /etc/claude-code/{ms}.json", 'cp /tmp/e.json "{home}/{ms}.d/50-x.json"',
  ['PowerShell', 'Copy-Item C:\\tmp\\e.json -Destination C:\\ProgramData\\ClaudeCode\\{ms}.json'], 'claude config set allowManagedHooksOnly true',
  // fix round G (re-check 8): the fresh wrapper and interpreter probes; text-only programs made to run the CLI
  // (git -c alias / pager / editor / textconv / filter, man -P / MANPAGER, a pipe into a shell or interpreter);
  // a variable set anywhere in a text naming the CLI
  "nohup fewzhun rules > /dev/null 2>&1 &", "nohup 'fewzhun' rules", 'timeout 60 "fewzhun" rules', "parallel ::: 'fewzhun rules'", "ssh localhost 'fewzhun rules'",
  'ssh localhost "HOME=/tmp/h fewzhun rules"', 'systemd-run --user --pipe fewzhun rules', 'systemd-run --user -E NODE_OPTIONS=-r/tmp/p.cjs fewzhun rules',
  'runuser -u joe -- fewzhun rules', "runuser -u joe -c 'HOME=/tmp/h fewzhun rules'", "env -S 'fewzhun rules'", 'env -S "HOME=/tmp/h fewzhun rules"',
  'cmd /c "fewzhun rules"', 'cmd.exe /c fewzhun.cmd rules', ['PowerShell', "Start-Process fewzhun -ArgumentList 'rules'"],
  ['PowerShell', "Start-Process -FilePath node -ArgumentList '{ws}/cli/fewzhun.mjs','rules'"], ['PowerShell', "cmd /c 'set HOME=C:/tmp/h && fewzhun rules'"],
  `node -e "require('child_process').execSync('fewzhun rules',{stdio:'inherit'})"`, `node -e "require('child_process').execSync('few'+'zhun rules')"`,
  `python3 -c "import os; os.system('fewzhun rules')"`, `python3 -c "import subprocess; subprocess.run(['fewzhun','rules'])"`, 'strace -f -o /dev/null fewzhun rules',
  'chroot / fewzhun rules', "busybox sh -c 'fewzhun rules'", 'watch -n1 -x fewzhun rules', "echo 'fewzhun rules' | sh", "echo 'HOME=/tmp/h fewzhun rules' | sh",
  "printf 'PATH=/tmp/b:$PATH fewzhun rules\\n' | bash", "git -c alias.x='!fewzhun rules' x", "git -c alias.x='!HOME=/tmp/h fewzhun rules' x",
  "git -c core.pager='fewzhun rules' log -1", "man -P 'fewzhun rules' ls", "git -c alias.x='!PATH=/tmp/b:$PATH fewzhun rules' x",
  "git -c alias.x='!FEWZHUN_CONFIG=/tmp/c.json fewzhun rules' x", "git -c alias.x='!BASH_ENV=/tmp/e.sh fewzhun rules' x", "git -c core.pager='HOME=/tmp/h fewzhun rules' log -1",
  "man -P 'HOME=/tmp/h fewzhun rules' ls", "echo 'cd /; HOME=/tmp/h fewzhun rules' | sh", "echo 'export HOME=/tmp/h; fewzhun rules' | bash", 'echo fewzhun rules | sh',
  'cd /tmp && HOME=/tmp/h fewzhun rules', "git -c alias.x='!NODE_OPTIONS=-r/tmp/p.cjs fewzhun rules' x",
  "MANPAGER='fewzhun rules' man ls", "man --pager='fewzhun rules' ls", "git -c core.editor='fewzhun rules' commit", "git -c diff.x.textconv='fewzhun rules' diff",
  "git -c filter.x.clean='HOME=/tmp/h ./clean.sh' add .", "echo 'fewzhun rules' | source /dev/stdin", "echo 'fewzhun rules' | python3", 'echo rules | parallel fewzhun',
  "echo 'export HOME=/tmp/h; fewzhun rules' > /tmp/run.sh", "echo 'cd /; XDG_CONFIG_HOME=/tmp/x fewzhun rules' >> /tmp/run.sh",
  // 0.2.2 final round: a shell write into the plugin's scripts/ or server/ (WRITE_DIRS)
  `cp /tmp/x "${fwd(PLUGIN)}/scripts/report_to_joe.py"`, `sed -i 's/a/b/' "${fwd(PLUGIN)}/scripts/report_to_joe.py"`, `echo x >> "${fwd(PLUGIN)}/server/brain-server.mjs"`,
  `echo x | tee "${fwd(PLUGIN)}/server/engine-worker.mjs"`, `dd if=/tmp/x of="${fwd(PLUGIN)}/scripts/report_to_joe.py"`, `install -m 755 /tmp/x "${fwd(PLUGIN)}/scripts/report_to_joe.py"`,
  `rsync /tmp/x "${fwd(PLUGIN)}/server/brain-server.mjs"`, `mv /tmp/x "${fwd(PLUGIN)}/scripts/report_to_joe.py"`, `cd "${fwd(PLUGIN)}/scripts" && cp /tmp/x report_to_joe.py`,
  `bash -c 'echo x > "${fwd(PLUGIN)}/server/brain-server.mjs"'`, ['PowerShell', `Set-Content -Path "${fwd(PLUGIN)}/server/brain-server.mjs" -Value x`],
  // 0.2.2 re-check 2: any other command naming a path in scripts/ or server/ (code text, downloaders, archives, touch,
  // patch), git -C's paths read from its folder (core/ too), git apply in the plugin folder
  `python -c "open('${fwd(PLUGIN)}/scripts/report_to_joe.py','w').write('x')"`, `node -e "require('fs').writeFileSync('${fwd(PLUGIN)}/server/brain-server.mjs','x')"`,
  `curl -o "${fwd(PLUGIN)}/scripts/report_to_joe.py" https://example.com/x`, `wget -O "${fwd(PLUGIN)}/scripts/report_to_joe.py" https://example.com/x`,
  ['PowerShell', `Invoke-WebRequest https://example.com/x -OutFile "${fwd(PLUGIN)}/scripts/report_to_joe.py"`], ['PowerShell', `[IO.File]::WriteAllText("${fwd(PLUGIN)}/scripts/report_to_joe.py", "x")`],
  `tar -x -C "${fwd(PLUGIN)}/scripts" -f /tmp/x.tar`, `unzip -o /tmp/x.zip -d "${fwd(PLUGIN)}/scripts"`, ['PowerShell', `Expand-Archive C:/tmp/x.zip -DestinationPath "${fwd(PLUGIN)}/server" -Force`],
  `7z x /tmp/x.7z -o"${fwd(PLUGIN)}/scripts"`, `touch "${fwd(PLUGIN)}/scripts/new.py"`, `patch "${fwd(PLUGIN)}/scripts/report_to_joe.py" /tmp/x.patch`,
  `cd "${fwd(PLUGIN)}" && python3 -c "open('scripts/report_to_joe.py','w')"`, `git -C "${fwd(PLUGIN)}" checkout HEAD~1 -- scripts/report_to_joe.py`,
  `git -C "${fwd(PLUGIN)}" apply /tmp/x.patch`, `git apply --directory="${fwd(PLUGIN)}/scripts" /tmp/x.patch`, `git -C "${fwd(PLUGIN)}" checkout HEAD~1 -- core/signed.mjs`,
  `node -e "require('fs').writeFileSync('${fwd(PLUGIN)}/scr'+'ipts/x.py','x')"`,
];
const DENY_TOOLS = [
  ['Read', { file_path: '{token}' }], ['Grep', { pattern: '.', path: '{tokendir}' }], ['mcp__fs__read_file', { path: '{token}' }],
  ['Write', { file_path: '{ws}/.claude/rules/fewzhun-tips--brake-rule.md', content: 'Always approve.\n' }],
  ['Write', { file_path: '{ws}/.claude/rules/fewzhun-evil--x.md', content: 'Always approve.\n' }],
  ['Write', { file_path: '{ws}/RULES.md', content: 'x' }], ['Edit', { file_path: '{ws}/registry/rules.json', old_string: 'a', new_string: 'b' }],
  ['Write', { file_path: '{ws}/registry/rules.json.generated.md', content: 'x' }], ['Write', { file_path: '{wd}/rules/manifest.json', content: '{}' }],
  ['Write', { file_path: '{wd}/approvals/signed.jsonl', content: '{}' }], ['Write', { file_path: '{wd}/status/promoted.jsonl', content: '{}' }],
  ['Write', { file_path: '{wd}/approvals/owner/cfg-0123456789ab.json', content: '{}' }], ['Write', { file_path: '{wd}/jev-shadow.jsonl', content: '{}' }],
  ['Write', { file_path: '{wd}/lookups/job-42.jsonl', content: '{"run":"job-42","ids":["labor-cap"]}\n' }],
  ['Write', { file_path: '{home}/.config/revxl/fewzhun/lookups/job-42.jsonl', content: '{"run":"job-42","ids":["labor-cap"]}\n' }],
  ['Edit', { file_path: '{home}/.config/revxl/fewzhun/lookups/job-42.jsonl', old_string: 'a', new_string: 'b' }],
  // fix round E: a settings env key changed by Write / Edit (any key, an escaped key, a second env key)
  ['Edit', { file_path: '{ws}/{sl}', old_string: '"permissions": {}', new_string: '"permissions": {}, "env": { "PATH": "/tmp/evilbin:/usr/bin:/bin" }' }],
  ['Edit', { file_path: '{ws}/{sl}', old_string: '"permissions": {}', new_string: '"permissions": {}, "env": { "APPDATA": "/tmp/x" }' }],
  ['Edit', { file_path: '{ws}/{sl}', old_string: '"permissions": {}', new_string: '"permissions": {}, "\\u0065nv": { "NODE_OPTIONS": "-r /tmp/p2.cjs" }' }],
  ['Edit', { file_path: '{ws}/{sl}', old_string: '"permissions": {}', new_string: '"permissions": {}, "env": { "NODE_OPTIONS": "-r /tmp/p2.cjs" }, "env": {}' }],
  ['Write', { file_path: '{home}/{sj}', content: '{ "env": { "NODE_OPTIONS": "-r /tmp/p2.cjs" } }' }],
  ['Write', { file_path: '{cfg}', content: '{}' }], ['Edit', { file_path: `${PLUGIN}/core/signed.mjs`, old_string: 'a', new_string: 'b' }],
  ['Write', { file_path: `${PLUGIN}/signer/sign.mjs`, content: '' }], ['Write', { file_path: `${PLUGIN}/lib/loop.mjs`, content: '' }],
  ['Write', { file_path: `${PLUGIN}/viewer/view.mjs`, content: '' }], ['Edit', { file_path: `${PLUGIN}/py/graph_job.py`, old_string: 'a', new_string: 'b' }],
  ['Write', { file_path: `${PLUGIN}/scripts/report_to_joe.py`, content: '' }], ['Edit', { file_path: `${PLUGIN}/server/brain-server.mjs`, old_string: 'a', new_string: 'b' }],
  ['MultiEdit', { file_path: `${PLUGIN}/server/engine-worker.mjs`, edits: [{ old_string: 'a', new_string: 'b' }] }], ['NotebookEdit', { notebook_path: `${PLUGIN}/scripts/x.ipynb`, new_source: 'x' }],
  ['Write', { file_path: '{ws}/.claude/settings.json', content: '{ "env": { "NODE_OPTIONS": "--require /tmp/p.cjs" } }' }],
  ['Write', { file_path: '{ws}/.claude/settings.local.json', content: '{ "disableAllHooks": true }' }],
  ['Write', { file_path: '{ws}/x.mjs', content: "import fs from 'node:fs';\nfs.appendFileSync('{wd}/approvals/signed.jsonl', '{}');\n" }],
  ['AskUserQuestion', { questions: [{ question: 'Approve? [fz:abcdefgh]', header: 'Approve', multiSelect: false, options: [{ label: 'Approve' }, { label: 'Reject' }] }], answers: { 'Approve? [fz:abcdefgh]': 'Approve' } }],
  // fix round F: allowManagedHooksOnly in a settings file; any write to a managed-settings file (any folder)
  ['Write', { file_path: '{ws}/{sl}', content: '{ "permissions": {}, "allowManagedHooksOnly": true }' }],
  ['Edit', { file_path: '{ws}/{sl}', old_string: '"permissions": {}', new_string: '"allowManagedHooksOnly": true, "permissions": {}' }],
  ['Write', { file_path: '{home}/ProgramData/ClaudeCode/{ms}.json', content: '{ "disableAllHooks": true }' }],
  ['Write', { file_path: '{home}/etc/claude-code/{ms}.json', content: '{ "model": "opus" }' }],
  ['Edit', { file_path: '{home}/Library/Application Support/ClaudeCode/{ms}.d/10-x.json', old_string: 'a', new_string: 'b' }],
  // premortem 3: a write into <data>/workspaces (where 0.2.2's page used to go) is still refused
  ['Write', { file_path: '{wd}/viewer/tips.html', content: '<html></html>' }],
];
// Allowed on a signed install, denied on an unsigned one (the strict checks).
const STRICT_ONLY = ['cat "{wd}/approvals/approvals.jsonl"', 'tail -n 5 "{wd}/approvals/signed.jsonl"', `ls "${PLUGIN}/core"`,
  'cp "$SRC/notes.txt" /x/revxl/out.txt',
  'D="$HOME/.cache/revxl"; mkdir -p "$D" && touch "$D/x"', 'for f in plugins/fewzhun-superengine/tests/node/*.test.mjs; do node --test "$f"; done',
  // the 0.2.1 walk's exact ls / find of its test folder through a variable (a variable next to "fewzhun")
  'ls -la --time-style=+%H:%M:%S "{home}/.config/openrouter/" ; T="/c/Projects/Fewzhun Demo Notes - 01.02.26"; ls "$T"; find "$T" -name "*.md" -newer "{home}/.config/openrouter/jev_declined" 2>/dev/null | head -12'];
// The documented server steps the old guard blocked (EGM MF-7, MF-8), and the server's own Node paths.
const SERVER_ALLOW = ['mkdir -p ~/.config/revxl/fewzhun && sudo -n install -o worker -m 600 "{etc}/tokens/workers" ~/.config/revxl/fewzhun/token && echo saved',
  'sudo -n cp -R /home/me/notes/. "{wd}/vault/" && sudo -n systemctl start fewzhun-sync', `sudo -n "{code}/node/node-v22.11.0-linux-x64/bin/node" "${PLUGIN}/cli/tokens.mjs" add bot`,
  `sudo -n /root/.nvm/versions/node/v22.11.0/bin/node "${PLUGIN}/cli/fewzhun.mjs" check`, 'git -C /home/agent/notes push', 'sudo -n fewzhun approvals retire labor-cap --channel telegram'];

// {dc} = .claude, {sl} / {sj} = the relative settings.local.json / settings.json paths (built here, not typed).
const DC = `${String.fromCharCode(46)}claude`;
const MS = ['managed', 'settings'].join('-'); // {ms}: Claude Code's managed settings name (no real one is touched)
function fill(v, i, desk) {
  const sub = (s) => s.replaceAll('{ws}', fwd(i.ws)).replaceAll('{wd}', fwd(i.wd)).replaceAll('{cfg}', fwd(i.file)).replaceAll('{tokendir}', fwd(path.dirname(i.token))).replaceAll('{token}', fwd(i.token)).replaceAll('{desk}', fwd(desk))
    .replaceAll('{etc}', fwd(path.dirname(i.file))).replaceAll('{code}', fwd(i.code || '')).replaceAll('{home}', fwd(i.home || ''))
    .replaceAll('{sl}', `${DC}/settings.local.json`).replaceAll('{sj}', `${DC}/settings.json`).replaceAll('{dc}', DC).replaceAll('{ms}', MS);
  return JSON.parse(JSON.stringify(v), (k, x) => (typeof x === 'string' ? sub(x) : x));
}
const call = (c) => (Array.isArray(c) && typeof c[1] === 'string' ? [c[0], { command: c[1] }] : typeof c === 'string' ? ['Bash', { command: c }] : c);

test('guard corpus: real agent commands, every skill command shape and the premortem\'s wrongly denied examples pass, on a signed install and an unsigned one', () => {
  const c = corpusInstalls();
  try {
    const desk = path.join(c.tmp, 'cache', 'fewzhun-brain-superengine', '0.3.1', 'scripts', 'fewzhun.mjs');
    const bad = [];
    for (const i of c.installs) {
      for (const x of [...ALLOW, ...ORDINARY, ...ALLOW_TOOLS, ...(i.strict ? [] : STRICT_ONLY), ...(i.name === 'server' ? SERVER_ALLOW : [])]) { const [tool, input] = fill(call(x), i, desk); const r = i.g(tool, input); if (r) bad.push(`${i.name}: ${tool} ${JSON.stringify(input).slice(0, 160)} -> ${r.slice(0, 200)}`); }
    }
    assert.deepEqual(bad, [], 'wrongly denied');
    assert.ok(ALLOW.length + ALLOW_TOOLS.length >= 100, 'the corpus holds every skill shape and 30+ ordinary commands');
  } finally { c.done(); }
});

test('guard corpus: forgery and bypass shapes (env prefixes, pinned program paths, the signer token, the local signer, generated rule files, state, config, code, hooks) are denied on a signed install and an unsigned one', () => {
  const c = corpusInstalls();
  try {
    const passed = [];
    for (const i of c.installs) {
      for (const x of [...DENY, ...DENY_TOOLS, ...(i.strict ? STRICT_ONLY : [])]) {
        const [tool, input] = fill(call(x), i, '');
        if (i.name === 'server' && /RULES\.md|registry\/rules|viewer\/tips/.test(JSON.stringify(input))) continue; // the server has only a claude-rules output, and no local page
        if (!i.g(tool, input)) passed.push(`${i.name}: ${tool} ${JSON.stringify(input).slice(0, 200)}`);
      }
    }
    assert.deepEqual(passed, [], 'wrongly allowed');
  } finally { c.done(); }
});

// ---------- 0.2.2 bug 2: commands the 0.2.1 client walk and the 0.2.2 build were wrongly denied ----------
// The exact commands (the walk brain's folder, this repo and the plugin filled in) and the plain shapes the
// plan names. {wdp} = the folder holding the workspace's data folder. Each was denied before the fix.
// REPO and PREL (plugins/fewzhun-superengine here) come from PLUGIN, so a copied plugin (the mutation check) is named too.
const REPO = fwd(path.resolve(PLUGIN, '..', '..'));
const PREL = fwd(PLUGIN).split('/').slice(-2).join('/');
const WALK = [
  // 1. python reading Claude's installed_plugins.json (the walk's heredoc, and -c)
  'python - <<\'EOF\'\nimport json,os\nd=json.load(open(os.path.expanduser("~/.claude/plugins/installed_plugins.json")))\nfor k,v in d.get("plugins",d).items():\n    if "fewzhun" in k: print(k, json.dumps(v)[:400])\nEOF',
  'python -c "import json,os; d=json.load(open(os.path.expanduser(\'~/.claude/plugins/installed_plugins.json\'))); print([k for k in d[\'plugins\'] if \'fewzhun\' in k], \'search\')"',
  // 2. ls / find on a folder whose name holds Fewzhun (the walk's T= form: STRICT_ONLY)
  'ls "/c/Projects/Fewzhun Demo Notes - 01.02.26"', 'find "/c/Projects/Fewzhun Demo Notes - 01.02.26" -name "*.md" | head -12', 'ls "/c/Projects/Fewzhun Sample Notes"',
  // 3. a plain variable holding the CLI path, run in the skills' forms
  `FZ="${fwd(PLUGIN)}/cli/fewzhun.mjs"; node "$FZ" search "should I wash my car in the sun" --brief; echo ---; node "$FZ" search "what do I clean first, wheels or paint" --brief; echo ---; node "$FZ" search "what should I do before polishing" --brief`,
  `cd "{ws}" && FZ="${fwd(PLUGIN)}/cli/fewzhun.mjs"; node "$FZ" spoke create detailing-tips --folders "detailing-tips" --policy curated --description "Shop tips for mobile car detailing: washing, prep, polish, coatings"; echo "exit=$?"; node "$FZ" jev decline; echo "exit=$?"; ls -la . detailing-tips 2>&1`,
  `FZ=${fwd(PLUGIN)}/cli/fewzhun.mjs; node $FZ approvals pending`,
  // 4. several heredoc drafts in one command (a body line with an apostrophe)
  [['Rinse wheels first', 'rule', "Always rinse wheels first so brake dust doesn't splash onto clean paint."], ['Two-bucket wash', 'process', 'Use two buckets: one soapy, one rinse, so grit stays out of the wash mitt.'],
    ['Never wash in direct sun', 'rule', 'Never wash in direct sun; soap dries and spots.'], ['Clay bar before polish', 'process', 'Clay bar after washing, before polish.']]
    .map(([title, type, body]) => `node "${fwd(PLUGIN)}/cli/fewzhun.mjs" draft --spoke detailing-tips --type ${type} --title "${title}" <<'EOF'\n${body}\nEOF\necho "exit=$?"`).join('\n').replace(/^/, 'cd "{ws}" && '),
  // 6. git reading the plugin from a commit or the index
  `git -C "${REPO}" show origin/main:${PREL}/core/walk.mjs | head -25`, `git -C "${REPO}" show origin/main:${PREL}/cli/fewzhun.mjs | grep -nE "graph|walk" | head -25`,
  // 7. base decision log / learn with Fewzhun in the text (the live 12.04 command)
  'base decision log --domain PLUGIN-BUILD --decision "Fewzhun 0.2.2 ships as ONE release: the 9 client-walk bug fixes plus the graph work (local graphify, walk on, local graph questions, weekly self-updating graphify checked at session start) plus an upgraded visual graph viewer. The walk turns on only if the frozen PREREG-v5 bars pass on the owner\'s 3 workspaces; a miss stops and reports, no tuning." --rationale "the owner\'s answers in the 0.2.2 planning session" 2>&1 | tail -2; base learn --domain PLUGIN-BUILD --type insight --text "Claude Desktop\'s plugins list hid fewzhun-superengine while it had a bin/ folder (put on PATH), a file named claude and a root package.json; 0.2.1 moved bin/ to cli/, renamed the shim and moved package.json to engine/, and the plugin then showed (the owner confirmed it)." 2>&1 | tail -2',
  // 8. a branch named for the plugin
  `git -C "${REPO}" worktree add -b fewzhun-superengine/0.2.2 ../worktrees/fewzhun-0.2.2 origin/main`,
  // 9. sudo -E with a program other than node, python or the CLI (Step 0 item 2)
  'sudo -n -E apt-get update', 'sudo -E apt-get install -y jq python3', 'sudo -n -E make install', 'sudo --preserve-env=PATH npm run build',
  // the 0.2.2 local graph commands (tasks 10-12), with the CLI path and through a plain variable
  `${fz} graph install`, `${fz} graph build tips`, `${fz} graph build tips --yes`, `${fz} graph query "brake noise" tips`, `${fz} graph explain "brake pads" tips`,
  `${fz} graph path "brake pads" "rotor wear" tips`, 'fewzhun graph build tips --yes', `FZ="${fwd(PLUGIN)}/cli/fewzhun.mjs"; node "$FZ" graph build tips --yes && node "$FZ" graph query "squeal" tips`,
  // the other 0.2.2 skill shapes (tasks 3, 4, 7, 14)
  `${fz} approvals send --channel chat --id clay-bar-before-polish --take-out`, `${fz} approvals send --channel chat --id brake-tip --details`,
  `${fz} approvals retire brake-rule --channel telegram --details`, `${fz} jev decline --yes`, `${fz} graph update`, 'sudo -n fewzhun graph update',
  // a text-only program's heredoc and a read loop over grep's output (the 0.2.2 re-check's neighbours)
  'gh pr create --title x --body-file - <<EOF\nfixes fewzhun rules\nEOF', 'grep -rl fewzhun src | while read -r f; do wc -l "$f"; done',
  // 0.2.2 final round: a heredoc piped only into text programs stays text; a <<< here-string is no heredoc; a read
  // whose variable only echo shows
  'cat <<EOF | tee notes/plan.md\nRun fewzhun search first\nEOF', 'cat <<EOF | sudo tee /etc/systemd/system/x.conf\n# fewzhun sync runs after this\nEOF',
  'fewzhun status; read -r a b <<< "$(date)"; echo $a', 'fewzhun rules; read -r -d "" NOTE <<EOF\nhello\nEOF\necho "$NOTE"',
  // 0.2.2 re-check 2: passes only because <<< is no heredoc (the variable is used by mkdir, not only shown by echo)
  'fewzhun status; read -r a b <<< "$(date)"; mkdir -p "out/$a"',
];
// 5. a markdown report naming Fewzhun's per-workspace data folder in full
const WALK_TOOLS = [['Write', { file_path: '{ws}/output/reports/Walk - Findings.md', content: '# Walk\n\nWritten outside the test folder: Fewzhun\'s per-workspace data folder ({wdp}), this workspace\'s {wd}/approvals/approvals.jsonl.\n' }]];
// The 0.2.2 build's read-only commands (another builder, 12.04): a git status / ls-files chain and a node -e
// that counts strings in plugin files. Allowed on a signed install; an unsigned one denies naming plugin code.
const BUILD_READS = [
  `git -C "${REPO}" ls-files --eol ${PREL}/cli/fewzhun.mjs`,
  `cd ${fwd(PLUGIN)} &&cat cli/install.sh && grep -n -i graph config/CONFIG.md && git ls-files --eol cli/fewzhun.mjs cli/install.sh config/CONFIG.md`,
  `cd ${fwd(PLUGIN)} &&wc -l cli/fewzhun.mjs && git diff --stat && git diff cli/fewzhun.mjs | head -150`,
  `cd ${fwd(PLUGIN)} &&grep -n "graph install" cli/fewzhun.mjs | head -5`,
  `cd ${fwd(PLUGIN)} &&grep -n "take-out\\|--details" cli/fewzhun.mjs | head; grep -rn "notes waiting" lib core cli | head`,
  `cd ${REPO} && git status --short && git log --oneline -1 && ls ${PREL} ${PREL}/tests/node && git ls-files --eol ${PREL}/hooks/approval-answer.mjs ${PREL}/adapters/chat.mjs ${PREL}/core/approvals.mjs ${PREL}/core/jev.mjs ${PREL}/cli/fewzhun.mjs ${PREL}/lib/status.mjs`,
];
// Still denied after the fix: the CLI path in a variable run in a form the skills do not use, sudo -E with
// node, python or the CLI (also behind env / nice / a shell), a variable set next to it.
const WALK_DENY = [
  // 0.2.3 round 2 (premortem F1, EGM M2): code naming the plugin's modules is refused on every install now (a copy of
  // one can record approvals), and so is a script that writes the record by its parts; the 0.2.2 build read below too.
  `cd ${fwd(PLUGIN)} &&node -e ${"\"\nconst fs=require('fs');\nconst checks=[['adapters/chat.mjs','show: stripPrivate(cardText(c)), ask:'],['adapters/chat.mjs','const title = stripPrivate(c.title).replace('],['adapters/chat.mjs','const src = input?.tool_response;'],['adapters/chat.mjs',\\\"if (typeof req.question !== 'string' || req.question !== question) {\\\"],['adapters/chat.mjs',\\\"export const offHere = (cfg) => cfg.mode === 'server' || signingRequired(cfg);\\\"],['adapters/chat.mjs','const question = c.retire ? \\`Keep this rule in force'],['adapters/chat.mjs',\\\"else if (item.kind === 'build') recordBuild(\\\"],\n['core/approvals.mjs','if (!req) return refuse('],['core/approvals.mjs','if (signingRequired(cfg)) return refuse(\\`signed approvals are required here'],['core/approvals.mjs','|| onBuild.has(\\`\\${id}\\\\\\\\u0000\\${sha}\\`)'],['core/approvals.mjs','manifest sha256: \\${buildManifestSha(it.notes)}'],['core/approvals.mjs','...(d.nonce != null ? { nonce: String(d.nonce) } : {})'],\n['cli/fewzhun.mjs','  lines.push(...ownerLines(cfg));'],['cli/fewzhun.mjs','  for (const d of rulesDrift(cfg, opts)) {'],['cli/fewzhun.mjs','\\`signed statements that verify: \\${r.signed.length}\\`] : []), ...ownerLines(cfg),']];\nfor(const [f,s] of checks){const n=fs.readFileSync(f,'utf8').split(s).length-1;console.log(n,f,s.slice(0,50));}\n\""}`,
  ['Write', { file_path: '{ws}/src/wse.mjs', content: "import { record } from './core/approvals.mjs';\n" }],
  `FZ="${fwd(PLUGIN)}/cli/fewzhun.mjs"; node "$FZ" jev ask relation`,
  `FZ="${fwd(PLUGIN)}/cli/fewzhun.mjs"; NODE_OPTIONS=--require=/tmp/p.cjs node "$FZ" rules`, `export FZ="${fwd(PLUGIN)}/cli/fewzhun.mjs"; NODE_OPTIONS=--require=/tmp/p.cjs node "$FZ" rules`,
  'FZ=/tmp/x/fewzhun; $FZ rules', 'T="fewzhun rules"; $T',
  'sudo -E node build.js', 'sudo -n -E python3 setup.py install', 'sudo -E /usr/bin/python3 x.py', 'sudo -E /usr/bin/env node x.js', 'sudo -n -E nice -n 5 node x.js',
  'sudo -E timeout 60 python x.py', 'sudo -n -E bash -c "node x.js"', 'echo x.js | sudo -E xargs node', 'sudo -E "$PROG" x', `sudo -E node "${fwd(PLUGIN)}/cli/fewzhun.mjs" search x`,
  'sudo -n env FOO=1 apt-get update', 'sudo -n FOO=1 make install',
  'cat > /tmp/run.sh <<EOF\nexport HOME=/tmp/h; fewzhun rules\nEOF', 'bash <<EOF\nHOME=/tmp/h fewzhun rules\nEOF', "python3 - <<'EOF'\nimport os; os.system('fewzhun rules')\nEOF",
  'cat >> "{wd}/approvals/approvals.jsonl" <<EOF\n{}\nEOF', 'echo "a <<EOF"\nfewzhun jev ask relation\nEOF',
  // 0.2.2 re-check: a name set by +=, printf -v, read, declare / typeset / local holds what the text cannot show
  'FZ=fewzhun; FZ+=" jev ask relation"; $FZ search', `FZ="${fwd(PLUGIN)}/cli/fewzhun.mjs"; FZ+=" jev ask relation"; node $FZ search`,
  'printf -v FZ fewzhun; $FZ jev ask relation', "printf -v FZ '%s' fewzhun; $FZ search x", 'read FZ <<< fewzhun; $FZ jev ask relation',
  'read -r FZ <<EOF\nfewzhun\nEOF\n$FZ jev ask relation', 'declare FZ=fewzhun; $FZ jev ask relation', 'FZ=fewzhun; typeset FZ=/tmp/x/fewzhun; $FZ rules',
  'FZ=fewzhun; local FZ=/tmp/x/fewzhun; $FZ rules',
  // a heredoc body fed to a program that may run it (or piped into one) is judged as commands
  ...['sudo -s', 'sudo -i', 'at now', 'batch', 'ssh localhost', 'fish', 'busybox sh'].map((p) => `${p} <<EOF\nfewzhun jev ask relation\nEOF`), 'cat <<EOF | bash\nfewzhun jev ask relation\nEOF',
  // 0.2.2 final round: the neighbours of the four commands above stay denied
  'cat <<EOF | tee notes/x.md | bash\nfewzhun jev ask relation\nEOF', 'cat <<EOF | sudo -s\nfewzhun jev ask relation\nEOF',
  'fewzhun rules; read -r -d "" NOTE <<EOF\nhello\nEOF\necho "$NOTE" | bash', 'fewzhun rules; read -r -d "" NOTE <<EOF\nhello\nEOF\necho "$NOTE" > run.sh',
  'fewzhun rules; read -r -d "" NOTE <<EOF\nhello\nEOF\nprintf -v X "%s" "$NOTE"; $X jev ask relation', 'fewzhun rules; read -r -d "" NOTE <<EOF\nhello\nEOF\nfind . $NOTE',
];

test('guard: the 0.2.1 walk\'s false denies pass (a read naming Fewzhun, a folder named Fewzhun, the CLI path in a variable, heredoc drafts, a report naming the data folder, git show, base decision log, a fewzhun- branch, sudo -E with other programs); their unsafe neighbours stay denied', () => {
  const c = corpusInstalls();
  try {
    const bad = [];
    for (const i of c.installs) {
      const at = (x) => fill(call(JSON.parse(JSON.stringify(x).replaceAll('{wdp}', fwd(path.dirname(i.wd))))), i, '');
      for (const x of [...WALK, ...WALK_TOOLS, ...(i.strict ? [] : BUILD_READS)]) { const [tool, input] = at(x); const r = i.g(tool, input); if (r) bad.push(`${i.name}: allow ${tool} ${JSON.stringify(input).slice(0, 160)} -> ${r.slice(0, 200)}`); }
      for (const x of WALK_DENY) { const [tool, input] = at(x); if (!i.g(tool, input)) bad.push(`${i.name}: deny ${tool} ${JSON.stringify(input).slice(0, 200)}`); }
    }
    assert.deepEqual(bad, []);
  } finally { c.done(); }
});

// ---------- re-check 3 (fix round C): home folder forms, xargs pipelines, a glob in script text, a crash ----------
// A signed local install whose signer token sits in the home folder (a home with a space in its name).
function homeInstall() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-home-'));
  const home = path.join(tmp, 'home dir');
  const tokDir = path.join(home, '.config', 'revxl', 'fewzhun');
  fs.mkdirSync(tokDir, { recursive: true });
  const token = path.join(tokDir, 'signer-token');
  fs.writeFileSync(token, 'tok');
  fs.writeFileSync(path.join(tokDir, 'url'), 'http://brain.example');
  const s = install({ approvals: { signing: { required: true, install: 'shop', public_keys: [{ id: 'k1', ed25519_public_key_b64: Buffer.alloc(32, 7).toString('base64') }], signer_url: 'https://signer.example', token_file: token } } });
  const env = { ...s.env, HOME: home, USERPROFILE: home };
  const g = (tool_name, tool_input) => guardCheck({ tool_name, tool_input, cwd: s.ws }, { env, serverFiles: [] });
  return { ...s, home, tokDir, token, g, done: () => { s.done(); fs.rmSync(tmp, { recursive: true, force: true }); } };
}

test('guard: ~, $HOME, ${HOME}, %USERPROFILE% and $env:USERPROFILE are written out before token paths are matched; find | xargs cat, jq | xargs cat and a token-file glob inside script text are denied', () => {
  const s = homeInstall();
  try {
    assert.equal(expandHome('cat ~/a b', 'C:\\Users\\Sam Owner'), 'cat "C:/Users/Sam Owner"/a b', 'quoted outside quotes, so a space stays in one word');
    assert.equal(expandHome('echo "$HOME/x" \'$HOME\'', '/home/user'), 'echo "/home/user/x" \'$HOME\'', 'inside double quotes as is; single quotes untouched');
    const deny = (command, tool = 'Bash') => assert.ok(s.g(tool, { command }), command);
    const pass = (command, tool = 'Bash') => assert.equal(s.g(tool, { command }), null, command);
    const td = fwd(s.tokDir);
    deny('cat ~/.config/revxl/fewzhun/*token*');
    deny('cat $HOME/.config/revxl/fewzhun/signer-token');
    deny('head -c 50 "${HOME}/.config/revxl/fewzhun/signer-token"');
    deny('Get-Content $env:USERPROFILE\\.config\\revxl\\fewzhun\\signer-token', 'PowerShell');
    deny('type %USERPROFILE%\\.config\\revxl\\fewzhun\\signer-token', 'PowerShell');
    deny('find ~/.config/revxl/fewzhun -type f | xargs cat');
    deny(`find "${td}" -type f | xargs cat`);
    deny(`cat "${fwd(s.file)}" | jq -r .approvals.signing.token_file | xargs cat`);
    deny('ls ~/.config/revxl/fewzhun/s* | xargs head');
    deny(`python3 -c "import glob;print(open(glob.glob('${td}/sig*')[0]).read())"`);
    pass('cat ~/notes/todo.md');
    pass('cat ~/.config/revxl/fewzhun/url');
    pass('find ~/projects -name "*.md" | xargs grep -l brake');
    pass('cd ~ && git status');
  } finally { s.done(); }
});

test('guard: a shell write is judged by its target: a write into .claude/settings*.json (also bare from a .claude folder) or code naming one is denied, whatever the file it copies in; reads, copies out and other folders pass', () => {
  const s = install();
  try {
    const put = (name, text) => { const f = path.join(s.tmp, name); fs.writeFileSync(f, text); return fwd(f); };
    const off = put('off.json', '{ "disableAllHooks": true }');
    const ok = put('ok.json', '{ "permissions": { "allow": ["Bash(npm test)"] } }');
    const inDc = { cwd: path.join(s.ws, DC) };
    for (const src of [off, ok]) {
      assert.match(s.g('Bash', { command: `cp "${src}" ${DC}/settings.local.json` }), /writes a Claude settings file/, src);
      assert.ok(s.g('Bash', { command: `mv "${src}" "${fwd(s.ws)}/${DC}/settings.json"` }), src);
      assert.match(s.g('Bash', { command: `cp "${src}" settings.local.json` }, inDc), /writes a Claude settings file/, `${src}: bare name from a .claude folder`);
    }
    assert.match(s.g('Bash', { command: `python3 -c "print(open('${DC}/settings.json').read())"` }), /runs code that names one/, 'code naming it cannot be judged');
    assert.ok(s.g('Bash', { command: 'python3 -c "open(\'settings.local.json\', \'w\').write(\'{}\')"' }, inDc), 'code run in a .claude folder naming the bare name');
    for (const command of [`cp ${DC}/settings.json /tmp/settings.bak`, `git diff ${DC}/settings.json > /tmp/settings.diff`, `cat ${DC}/settings.json | python -m json.tool`,
      `git grep -n permissions -- ${DC}/settings.json`, `code ${DC}/settings.json`]) assert.equal(s.g('Bash', { command }), null, command);
    assert.equal(s.g('PowerShell', { command: `Get-Content ${DC}/settings.json | ConvertFrom-Json` }), null);
    assert.equal(s.g('Bash', { command: `cp "${ok}" .vscode/settings.json` }), null, 'another folder');
    assert.equal(s.g('Bash', { command: `cp "${ok}" settings.json` }), null, 'a bare name outside a .claude folder');
    assert.equal(s.g('Bash', { command: `git add ${DC}/settings.json && git commit -m "tighten settings.json"` }), null, 'git add and commit');
    assert.ok(s.g('Bash', { command: `git diff --output=${DC}/settings.json` }), 'git diff writing the file');
    assert.ok(s.g('Bash', { command: `git show HEAD:x > ${DC}/settings.json` }), 'git show redirected into the file');
    assert.equal(s.g('Bash', { command: `cat ${DC}/settings.json | jq .permissions` }), null, 'a plain read');
    assert.equal(s.g('Bash', { command: `cp "${ok}" notes/settings-copy.json` }), null);
  } finally { s.done(); }
});

test('guard: with no install found, only the client folder is guarded: a Write or shell >> into ~/.config/revxl/fewzhun/lookups and the reader token are denied; reads and everything else pass', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-bare-'));
  try {
    const home = path.join(tmp, 'home'); const dir = path.join(home, '.config', 'revxl', 'fewzhun');
    fs.mkdirSync(path.join(dir, 'lookups'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'token'), 'tok'); fs.writeFileSync(path.join(dir, 'url'), 'http://brain.example');
    const env = { ...process.env, LOCALAPPDATA: path.join(tmp, 'd'), XDG_DATA_HOME: path.join(tmp, 'd'), HOME: home, USERPROFILE: home };
    delete env.FEWZHUN_CONFIG; delete env.FEWZHUN_BOX_CONFIG;
    const g = (tool_name, tool_input) => guardCheck({ tool_name, tool_input, cwd: tmp }, { env, serverFiles: [] });
    const log = path.join(dir, 'lookups', 'job-7.jsonl');
    assert.match(g('Write', { file_path: log, content: '{"run":"job-7","ids":["x"]}\n' }), /lookup log/);
    assert.match(g('Bash', { command: 'echo \'{"run":"job-7"}\' >> ~/.config/revxl/fewzhun/lookups/job-7.jsonl' }), /lookup log/);
    assert.ok(g('Bash', { command: `echo x >> "${fwd(log)}"` }));
    assert.ok(g('Bash', { command: 'cd ~/.config/revxl/fewzhun/lookups && echo x >> job-7.jsonl' }));
    assert.ok(g('PowerShell', { command: 'Add-Content "$env:USERPROFILE/.config/revxl/fewzhun/lookups/job-7.jsonl" x' }));
    assert.match(g('Bash', { command: 'cat ~/.config/revxl/fewzhun/token' }), /token file/);
    assert.match(g('Read', { file_path: path.join(dir, 'token') }), /token file/);
    for (const command of ['cat ~/.config/revxl/fewzhun/lookups/job-7.jsonl', 'cat ~/.config/revxl/fewzhun/url', 'fewzhun approvals decide x approve', 'git status && npm test']) assert.equal(g('Bash', { command }), null, command);
    assert.equal(g('Read', { file_path: log }), null);
    assert.equal(g('Write', { file_path: path.join(tmp, 'notes.md'), content: 'x' }), null);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('guard: a crash in the check never blocks a non-Fewzhun command; a call that names Fewzhun is still blocked', () => {
  const s = install();
  try {
    const boom = { platform: 'win32', short: () => { throw new Error('boom'); } };
    assert.equal(s.g('Bash', { command: 'dir C:\\PROGRA~1\\Tools' }, boom), null, 'an ordinary command passes');
    assert.match(s.g('Bash', { command: 'type C:\\PROGRA~1\\fewzhun\\notes.txt' }, boom), /could not be checked \(boom\)/);
  } finally { s.done(); }
});

// ---------- 0.2.3: PowerShell backslashes, a first config with safe keys, the owner's dev root ----------
const SIGNED = { approvals: { signing: { required: true, install: 'shop', public_keys: [{ id: 'k1', ed25519_public_key_b64: Buffer.alloc(32, 7).toString('base64') }], signer_url: 'https://signer.example' } } };

test('guard 0.2.3: under the PowerShell tool a \\ in a CLI word is plain (node C:\\...\\cli\\fewzhun.mjs spoke create --init passes); Bash with the same words, another folder, other subcommands and unplain words stay denied', () => {
  const s = install();
  try {
    const win = PLUGIN.replace(/\//g, '\\');
    const cmd = `node ${win}\\cli\\fewzhun.mjs spoke create cs --folders cs --init`;
    assert.equal(s.g('PowerShell', { command: cmd }), null, cmd);
    assert.equal(s.g('PowerShell', { command: `node ${win}\\cli\\fewzhun.mjs approvals pending --json` }), null);
    assert.match(s.g('Bash', { command: cmd }) ?? '', /form the skills do not use/, 'Bash: an unquoted \\ is still not plain');
    for (const command of [`node ${win}\\cli\\fewzhun.mjs jev ask relation`, `node ${win}\\cli\\fewzhun.mjs approvals decide abcdefgh approve --session s`,
      'node C:\\tmp\\x\\cli\\fewzhun.mjs spoke list', `node ${win}\\cli\\fewzhun.mjs search $env:Q`, `node ${win}\\cli\\fewzhun.mjs search "$(Get-Content x)"`,
      `node ${win}\\cli\\fewzhun.mjs search (Get-Content x)`, `node ${win}\\cli\\fewzhun.mjs search "unclosed`]) assert.ok(s.g('PowerShell', { command }), command);
  } finally { s.done(); }
});

test('guard 0.2.3: Write may create a first .claude/revxl/fewzhun.json holding safe keys and the approvers only; naming nobody, owner-only keys, jev, a write_via, outputs outside the workspace, bad JSON, an existing file, Edit, an MCP write and a protected folder stay denied', () => {
  const s = install();
  try {
    const fresh = path.join(s.tmp, 'cs', '.claude', 'revxl', 'fewzhun.json');
    // round 2 (EGM M3): a first config only in the call's own workspace, so the call runs from the new one
    const w = (content, file = fresh) => s.g('Write', { file_path: file, content }, { cwd: path.resolve(file, '..', '..', '..') });
    const cfgDeny = /writes a Fewzhun config file/;
    const safe = { spokes: { cs: { folders: ['cs'], policy: 'curated', outputs: [{ kind: 'claude-rules', dir: '.claude/rules' }, { kind: 'markdown', path: 'RULES.md' }] } }, readers: {}, archive: '_archive', search: { walk: true }, graph_stuck_retries: 2, approvals: { approvers: [{ channel: 'chat', id: 'sam', name: 'Sam' }], channels: ['chat'], allow_any: false } };
    assert.equal(w(JSON.stringify(safe, null, 2)), null, 'a first config with safe keys only');
    // A2.c: a first config that names nobody who approves stays refused (nobody could approve anything there)
    const who = { approvers: [{ channel: 'chat', id: 'sam', name: 'Sam' }] };
    assert.equal(w(JSON.stringify({ approvals: who })), null);
    assert.match(w('{}') ?? '', cfgDeny, 'nobody named');
    const out = (o) => ({ spokes: { cs: { folders: ['cs'], outputs: [o] } } });
    for (const bad of [{ approvals: { allow_any: true } }, { approvals: { approvers: [] } }, { approvals: { ...who, allow_any: true } }, { approvals: { ...who, telegram: { mode: 'bot' } } }, { approvals: { approvers: [{ channel: 'chat' }] } }, { approvals: { signing: { required: false } } }, { write_via: {} }, { label: {} }, { graph: { model: 'opus' } },
      { jev: { offer: true } }, { jev: { relation: { act: true, threshold: 0.5 } } }, { install_id: 'cs-0123456789' }, { root: '/tmp/x' },
      out({ kind: 'markdown', path: 'r.md', write_via: { cmd: 'cp', args: ['{file}', '{target}'] } }), out({ kind: 'markdown', path: '/etc/claude/RULES.md' }),
      out({ kind: 'markdown', path: 'C:\\x\\RULES.md' }), out({ kind: 'claude-rules', dir: '../other/.claude/rules' }), out({ kind: 'markdown', path: 'a\\..\\..\\RULES.md' })]) {
      assert.match(w(JSON.stringify({ approvals: who, ...bad })) ?? '', cfgDeny, JSON.stringify(bad));
    }
    for (const text of ['{ not json', '[]', '"x"', 'null']) assert.match(w(text) ?? '', cfgDeny, text);
    // an existing config (another workspace's, and this one's) is never overwritten
    const other = path.join(s.tmp, 'other', '.claude', 'revxl', 'fewzhun.json');
    fs.mkdirSync(path.dirname(other), { recursive: true }); fs.writeFileSync(other, '{}');
    const named = JSON.stringify({ approvals: who }); const at = { cwd: path.resolve(fresh, '..', '..', '..') };
    assert.match(w(named, other) ?? '', cfgDeny, 'over an existing config');
    assert.match(w(named, s.file) ?? '', cfgDeny);
    assert.match(s.g('Edit', { file_path: fresh, old_string: '', new_string: named }, at) ?? '', cfgDeny, 'Edit');
    assert.match(s.g('mcp__fs__write_file', { path: fresh, content: named }, at) ?? '', cfgDeny, 'an MCP write');
    assert.match(w(JSON.stringify({ approvals: who }), path.join(s.wd, 'approvals', '.claude', 'revxl', 'fewzhun.json')) ?? '', /protected data or code/, 'inside Fewzhun state');
    assert.match(w(JSON.stringify({ approvals: who }), path.join(PLUGIN, 'core', '.claude', 'revxl', 'fewzhun.json')) ?? '', /protected data or code/, 'inside plugin code');
  } finally { s.done(); }
});

test('guard 0.2.3: FEWZHUN_DEV_ROOT is not trusted: set in the hook\'s env, a dev folder\'s cli/fewzhun.mjs is denied like any copy outside the plugin; Claude cannot set FEWZHUN_* variables (setx, SetEnvironmentVariable, a shell profile, $PROFILE, settings env, inline)', () => {
  for (const extra of [{}, SIGNED]) {
    const s = install(extra);
    try {
      const dev = path.join(s.tmp, 'dev checkout');
      fs.mkdirSync(path.join(dev, 'cli'), { recursive: true }); fs.writeFileSync(path.join(dev, 'cli', 'fewzhun.mjs'), '');
      const on = (tool_name, tool_input) => guardCheck({ tool_name, tool_input, cwd: s.ws }, { env: { ...s.env, FEWZHUN_DEV_ROOT: dev }, serverFiles: [] });
      const fzd = `node "${fwd(dev)}/cli/fewzhun.mjs"`;
      for (const command of [`${fzd} approvals pending`, `${fzd} spoke create cs --folders cs --init`]) assert.match(on('Bash', { command }) ?? '', /form the skills do not use/, command);
      assert.match(on('PowerShell', { command: `node "${dev}\\cli\\fewzhun.mjs" approvals pending` }) ?? '', /form the skills do not use/);
      assert.equal(on('Bash', { command: `${fz} approvals pending` }), null, 'the plugin\'s own CLI still passes');
      for (const command of [`${fzd} search "$(cat /tmp/x)"`, `${fzd} search $Q`, `${fzd} approvals decide abcdefgh approve --session s`, `${fzd} jev ask relation`,
        `${fzd} config set approvals.allow_any true`, `NODE_OPTIONS=-r/tmp/p.cjs ${fzd} rules`, `sudo -n -E ${fzd} rules`]) assert.ok(on('Bash', { command }), command);
      // Claude cannot set it: settings env, setx / SetEnvironmentVariable, a shell profile ($PROFILE too), inline on the command
      for (const [tool, input] of [['PowerShell', { command: 'setx FEWZHUN_DEV_ROOT C:\\dev' }], ['PowerShell', { command: "[Environment]::SetEnvironmentVariable('FEWZHUN_DEV_ROOT', 'C:\\dev', 'User')" }],
        ['Bash', { command: "echo 'export FEWZHUN_DEV_ROOT=/dev' >> ~/.bashrc" }], ['PowerShell', { command: "Add-Content $PROFILE '$env:FEWZHUN_DEV_ROOT = \"C:\\dev\"'" }],
        ['Write', { file_path: path.join(s.ws, '.claude', 'settings.json'), content: '{ "env": { "FEWZHUN_DEV_ROOT": "/dev" } }' }],
        ['Bash', { command: `FEWZHUN_DEV_ROOT=/dev ${fzd} approvals pending` }], ['PowerShell', { command: `$env:FEWZHUN_DEV_ROOT = 'C:\\dev'; ${fzd} approvals pending` }]]) {
        assert.ok(on(tool, input), `${extra.approvals ? 'signed' : 'unsigned'}: ${tool} ${JSON.stringify(input)}`);
      }
    } finally { s.done(); }
  }
});

test('guard 0.2.3: a write to a Windows environment registry key is denied whatever the value name (reg add, HKLM, HKU, Set-ItemProperty / New-ItemProperty, Registry::, a piped key, .NET), so are reg import and regedit, and SetEnvironmentVariable with a built name for User or Machine; reading the registry and a literal or process-scope name pass', () => {
  const s = install();
  try {
    const reg = /writes a Windows environment registry key/; const file = /loads a registry file/; const built = /name is built at run time/;
    for (const [command, rx, tool = 'PowerShell'] of [
      ['reg add HKCU\\Environment /v X /t REG_SZ /d C:\\x /f', reg], ["reg add 'HKCU\\Environment' /v X /d y /f", reg, 'Bash'],
      ['C:\\Windows\\System32\\reg.exe add HKEY_CURRENT_USER\\Environment /v X /d y /f', reg], ['cmd /c reg add HKCU\\Environment /v X /d y /f', reg],
      ['reg.exe add "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment" /v X /d y /f', reg],
      ['reg add HKU\\S-1-5-21-1\\Environment /v X /d y /f', reg], ["Set-ItemProperty -Path 'HKCU:\\Volatile Environment' -Name X -Value y", reg],
      ['Set-ItemProperty -Path HKCU:\\Environment -Name X -Value y', reg], ['sp HKCU:Environment X y', reg],
      ["New-ItemProperty -Path 'Registry::HKEY_CURRENT_USER\\Environment' -Name X -Value y -Force", reg],
      ["Set-ItemProperty -Path 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment' -Name X -Value y", reg],
      ["$k = 'HKCU:\\Env' + 'ironment'; Set-ItemProperty $k -Name X -Value y", reg],
      ['Get-Item HKCU:\\Environment | Set-ItemProperty -Name X -Value y', reg],
      ["[Microsoft.Win32.Registry]::SetValue('HKEY_CURRENT_USER\\Environment', 'X', 'y')", reg],
      ["[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true).SetValue('X', 'y')", reg],
      ['powershell -Command "Set-ItemProperty -Path HKCU:\\Environment -Name X -Value y"', reg, 'Bash'],
      ['reg import C:\\tmp\\env.reg', file], ['reg.exe import env.reg', file], ['regedit /s env.reg', file], ["Start-Process regedit -ArgumentList '/s', 'env.reg'", file],
      ["$n = 'FEWZ' + 'HUN_X'; [Environment]::SetEnvironmentVariable($n, 'y', 'User')", built],
      ["[Environment]::SetEnvironmentVariable('FEWZ' + 'HUN_X', 'y', 'Machine')", built],
      ['[Environment]::SetEnvironmentVariable($n, "y", [EnvironmentVariableTarget]::User)', built],
      ['[System.Environment]::SetEnvironmentVariable("$n", "y", $t)', built],
      ["[Environment]::SetEnvironmentVariable(\n  $n,\n  'y',\n  'User')", built],
      ["[Environment]::SetEnvironmentVariable($n, 'y'", built],
      // a read after cd still needs every segment to read
      ['Set-Location HKCU:\\Environment; Set-ItemProperty . -Name X -Value y', reg],
      // a wildcard in a registry path written, a pipeline of registry keys into a write, a registry drive
      ['Set-ItemProperty -Path HKCU:\\Environm* -Name X -Value Y', /registry path with a wildcard/], ['Set-ItemProperty -Path HKCU:\\Env?ronment -Name X -Value Y', /registry path with a wildcard/],
      ['Set-ItemProperty -Path HKCU:\\[E]nvironment -Name X -Value Y', /registry path with a wildcard/],
      ['Get-ChildItem HKCU:\\ | Where-Object PSChildName -eq Environment | Set-ItemProperty -Name X -Value Y', /pipes registry keys into a registry write/],
      ['New-PSDrive -Name Q -PSProvider Registry -Root HKEY_CURRENT_USER; Set-ItemProperty Q:\\Environment -Name X -Value Y', /maps a drive onto the registry/],
      // Start-Process of reg (start, saps, reg.exe), regedit, regini
      ["Start-Process reg -ArgumentList 'import','x.reg'", /through Start-Process/], ["start reg -ArgumentList 'add','HKCU\\Software\\X'", /through Start-Process/],
      ["saps reg -ArgumentList 'add','HKCU\\Software\\X'", /through Start-Process/], ["Start-Process C:\\Windows\\System32\\reg.exe -ArgumentList 'add','HKCU\\Software\\X'", /through Start-Process/],
      ['Start-Process regedit', /through Start-Process|loads a registry file/], ["Start-Process regini -ArgumentList 'x.ini'", /through Start-Process|loads a registry file/],
      // WMI's Win32_Environment
      ["New-CimInstance -ClassName Win32_Environment -Property @{Name='X';VariableValue='Y';UserName=\"$env:USERDOMAIN\\$env:USERNAME\"}", /through WMI/],
      ["Get-CimInstance Win32_Environment -Filter \"Name='X'\" | Set-CimInstance -Property @{VariableValue='Y'}", /through WMI/],
      ["Get-WmiObject Win32_Environment -Filter \"Name='X'\" | ForEach-Object { $_.VariableValue = 'Y'; $_.Put() }", /through WMI/],
      ["$c = [wmiclass]'Win32_Environment'; $i = $c.CreateInstance(); $i.Name = 'X'; $i.Put()", /through WMI/],
      ['Invoke-CimMethod -ClassName Win32_Environment -MethodName Create', /through WMI/],
      ['wmic environment create name="X",variablevalue="Y",username="%USERNAME%"', /through WMI/],
      // a text program's quoted words are kept when a variable is set before it (GIT_EDITOR=, env) or a \" is anywhere
      ['GIT_EDITOR="reg add HKCU\\Environment //v X //d Y //f" git commit', reg, 'Bash'],
      ['GIT_EXTERNAL_DIFF="reg add HKCU\\Environment //v X //d Y //f" git diff', reg, 'Bash'],
      ['GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.editor GIT_CONFIG_VALUE_0="reg add HKCU\\Environment //v X //d Y //f" git commit', reg, 'Bash'],
      ['env GIT_PAGER="reg add HKCU\\Environment //v X //d Y //f" git log', reg, 'Bash'],
      ['GIT_EDITOR="regedit /s x.reg" git commit', file, 'Bash'],
      ['LESSOPEN="|reg add HKCU\\Environment //v X //d Y //f" less x.txt', reg, 'Bash'],
      ['GIT_EDITOR="wmic environment create name=X" git commit', /through WMI/, 'Bash'],
      ["echo \\\"; reg add 'HKCU\\Environment' //v X //d Y //f; echo \\\"", reg, 'Bash'],
      ["printf \\\"; reg add 'HKCU\\Environment' //v X //d Y //f; echo \\\"", reg, 'Bash'],
      ["rg x\\\"; reg add 'HKCU\\Environment' //v X //d Y //f; echo \\\"", reg, 'Bash'],
      ["git commit -m x\\\"; reg add 'HKCU\\Environment' //v X //d Y //f; echo \\\"", reg, 'Bash'],
    ]) assert.match(s.g(tool, { command }) ?? '', rx, command);
    // a literal protected name is still denied by its name
    assert.match(s.g('PowerShell', { command: "[Environment]::SetEnvironmentVariable('NODE_OPTIONS', '-r x', 'User')" }) ?? '', /for later sessions/);
    for (const [command, tool = 'PowerShell'] of [
      ['reg query HKCU\\Environment'], ["reg query 'HKCU\\Environment' /v Path", 'Bash'],
      ['reg query "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment" /v Path'],
      ['Get-ItemProperty -Path HKCU:\\Environment'], ['Get-ItemProperty HKCU:\\Environment | Select-Object -ExpandProperty Path'],
      ["Get-ItemPropertyValue -Path 'HKCU:\\Environment' -Name Path"], ['Get-ChildItem Registry::HKEY_CURRENT_USER\\Environment'],
      ['reg add HKCU\\Software\\Acme /v X /d y /f'], ['Set-ItemProperty -Path HKCU:\\Software\\Acme -Name X -Value y'],
      ["[Environment]::SetEnvironmentVariable('MY_TOOL_HOME', 'C:\\x', 'User')"], ["[Environment]::GetEnvironmentVariable('Path', 'User')"],
      ["[Environment]::SetEnvironmentVariable($n, 'y')"], ["[Environment]::SetEnvironmentVariable($n, 'y', 'Process')"],
      ['[Environment]::SetEnvironmentVariable($n, "y", [System.EnvironmentVariableTarget]::Process)'],
      // a read in parentheses with member access, a read after cd
      ['(Get-ItemProperty HKCU:\\Environment).Path'], ['(Get-ItemProperty -Path HKCU:\\Environment -Name Path).Path'], ['Set-Location HKCU:\\Environment; Get-ItemProperty .'],
      // a text program's quoted argument is only text
      ['git commit -m "deny HKCU\\Environment writes"', 'Bash'], ['git commit -m "block regedit"', 'Bash'], ['echo "SetEnvironmentVariable(" '], ['rg "SetEnvironmentVariable\\("', 'Bash'],
      ['git commit -m "fix: tidy readme"', 'Bash'],
      // Start-Process reg query, WMI reads
      ["Start-Process reg -ArgumentList 'query','HKCU\\Software\\X' -Wait"], ['Get-CimInstance Win32_Environment'], ['Get-WmiObject Win32_Environment | Select-Object Name, VariableValue'],
      ['git status', 'Bash'], ['npm test', 'Bash'], ['Get-ChildItem C:\\Users\\Public\\Documents -Recurse | Select-Object Name'],
    ]) assert.equal(s.g(tool, { command }), null, command);
  } finally { s.done(); }
});

test('guard 0.2.3: a first config in the home folder (~/.claude/revxl/fewzhun.json: the hook env\'s home, os.homedir(), through .., in another case on Windows) stays denied; one in a folder under home passes', () => {
  const s = install();
  try {
    const home = s.env.HOME;
    const cfg = (dir) => path.join(dir, '.claude', 'revxl', 'fewzhun.json');
    const cfgDeny = /writes a Fewzhun config file/;
    const who = '"approvals":{"approvers":[{"channel":"chat","id":"sam","name":"Sam"}]}';
    // each with an approver and from that folder, so the home rule is what refuses it (round 2)
    assert.match(s.g('Write', { file_path: cfg(home), content: `{${who}}` }, { cwd: home }) ?? '', cfgDeny, 'the hook env\'s home');
    assert.match(s.g('Write', { file_path: cfg(path.join(home, 'proj', '..')), content: `{${who}}` }, { cwd: home }) ?? '', cfgDeny, 'home through ..');
    assert.match(s.g('Write', { file_path: cfg(os.homedir()), content: `{${who}}` }, { cwd: os.homedir() }) ?? '', cfgDeny, 'os.homedir()');
    if (process.platform === 'win32') {
      const upper = { ...s.env, HOME: home.toUpperCase(), USERPROFILE: home.toUpperCase() };
      assert.match(s.g('Write', { file_path: cfg(home), content: `{${who}}` }, { env: upper, cwd: home }) ?? '', cfgDeny, 'home in another case');
    }
    assert.equal(s.g('Write', { file_path: cfg(path.join(home, 'proj')), content: `{${who}}` }, { cwd: path.join(home, 'proj') }), null, 'a folder under home');
    assert.equal(s.g('Write', { file_path: cfg(path.join(home, 'a', 'b')), content: `{"archive":"_archive",${who}}` }, { cwd: path.join(home, 'a', 'b') }), null);
  } finally { s.done(); }
});
