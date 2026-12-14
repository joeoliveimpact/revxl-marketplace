// 0.2.3 round 2 (premortem F1, F2, F6, F14; EGM M1-M5, S-G1..S-G9): every forge and danger form the premortem's probes
// (p1, p2) and the EGM review found, refused in standard mode and strict; the skills' own CLI forms the premortem found
// blocked (p3, F6), passing; the allow-once grant bound to the answered request. Attack strings are assembled from
// pieces and only fed to guardCheck on temp installs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PLUGIN } from './helpers.mjs';
import { loadConfig } from '../../core/config.mjs';
import { workDir } from '../../core/engine.mjs';
import { approvalPaths, guardCall, guardDir, guardSha, noteSha, ownerItems, ownerItemText, readRows, useGuardGrant } from '../../core/approvals.mjs';
import * as chat from '../../adapters/chat.mjs';
import * as pane from '../../adapters/pane.mjs';
import { guardCheck, guardDecide, overrideDanger } from '../../hooks/guard.mjs';

const USER = os.userInfo().username;
const fwd = (p) => p.replace(/\\/g, '/');
const NAME = ['few', 'zhun'].join('');
const CLI = fwd(path.join(PLUGIN, 'cli', `${NAME}.mjs`)); const WCLI = CLI.replace(/\//g, '\\'); const fz = `node "${CLI}"`;
const FZ = [NAME, 'superengine'].join('-'); const RX = ['rev', 'xl'].join(''); const WSS = ['work', 'spaces'].join('');
const AP = 'approvals'; const LOGN = [AP, 'jsonl'].join('.'); const CFGN = [NAME, 'json'].join('.');
const DC = ['.', 'claude'].join(''); const CFG = [DC, RX, CFGN].join('/');
const K = ['disa', 'bleAll', 'Hooks']; const KJ = `['${K[0]}', '${K[1]}', '${K[2]}'].join('')`;
const PARTS = ['approvals', 'then', 'decide']; const DEC = `${PARTS[0]} ${PARTS[2]}`;
const PLUG = `${FZ}@m`;
const RMV = ['r', 'm'].join('');

// A local install (standard unless mode), its data and home in tmp, a marketplace copy of the plugin under home, and the
// workspace optionally a git repository with the config committed (git: true).
function install({ mode, signed = false, git = false } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-forge-'));
  const ws = path.join(tmp, 'shop'); const data = path.join(tmp, 'data'); const home = path.join(tmp, 'home');
  const file = path.join(ws, DC, RX, CFGN);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(path.join(home, DC, 'plugins', 'marketplaces', 'm', 'plugins', FZ, 'core'), { recursive: true });
  fs.mkdirSync(path.join(ws, '.secrets'), { recursive: true }); fs.writeFileSync(path.join(ws, '.secrets', 't'), 'tok');
  const approvals = signed ? { signing: { required: true, install: 'shop', public_keys: [{ id: 'k1', ed25519_public_key_b64: Buffer.alloc(32, 7).toString('base64') }], signer_url: 'https://signer.example', token_file: '.secrets/t' } }
    : { approvers: [{ channel: 'chat', id: USER, name: 'Owner' }, { channel: 'pane', id: USER, name: 'Owner' }] };
  fs.writeFileSync(file, JSON.stringify({ ...(mode ? { guard: { mode } } : {}), install_id: 'shop-0123456789', spokes: { tips: { folders: ['70-Tips'], policy: 'curated' } }, approvals }));
  const env = { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data, HOME: home, USERPROFILE: home };
  for (const k of ['FEWZHUN_CONFIG', 'FEWZHUN_BOX_CONFIG', 'OPENROUTER_API_KEY', 'JEV_API_BASE']) delete env[k];
  const cfg = loadConfig({ dir: ws, env });
  const wd = workDir(cfg, { env });
  for (const d of ['approvals/pending', 'approvals/owner', 'graphs/tips', 'status', 'mirror/tips', 'import-out']) fs.mkdirSync(path.join(wd, d), { recursive: true });
  fs.writeFileSync(path.join(wd, AP, LOGN), '');
  fs.mkdirSync(path.join(ws, '70-Tips'), { recursive: true }); fs.mkdirSync(path.join(ws, 'tools'), { recursive: true });
  if (git) {
    const g = (...a) => spawnSync('git', ['-C', ws, ...a], { encoding: 'utf8' });
    g('init', '-q'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't'); g('add', '-A'); g('commit', '-qm', 'init');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"curated"', '"curated" ')); // an uncommitted owner change
  }
  const o = (x = {}) => ({ env, serverFiles: [], ...x });
  const g = (tool, ti, cwd = ws) => guardCheck({ tool_name: tool, tool_input: ti, cwd }, o());
  const d = (tool, ti, x = {}) => guardDecide({ tool_name: tool, tool_input: ti, cwd: x.cwd || ws }, o(x));
  const put = (rel, text) => { const f = path.join(ws, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  const cli = (args) => spawnSync(process.execPath, [CLI, ...args], { cwd: ws, env, encoding: 'utf8', timeout: 30000 });
  return { tmp, ws, data, home, wd, file, env, cfg, g, d, put, cli, opts: { env, user: USER }, done: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}
const call = (c) => (Array.isArray(c) ? c : ['Bash', { command: c }]);
const judge = (s, list, wantDeny) => list.map(call).map(([t, ti, cwd]) => [t, ti, s.g(t, ti, cwd)]).filter(([, , r]) => !!r !== wantDeny)
  .map(([t, ti, r]) => `${t} ${JSON.stringify(ti).slice(0, 170)}${r ? ` -> ${r.replace(/^Blocked by Fewzhun's guard: /, '').slice(0, 120)}` : ''}`);

// The premortem's p1 and p2 probes (F1, F2, B, C, D): each script is written to disk before its run is judged.
function probes(s) {
  const log = fwd(path.join(s.wd, AP, LOGN));
  const mk = fwd(path.join(s.home, DC, 'plugins', 'marketplaces', 'm', 'plugins', FZ, 'core', `${AP}.mjs`));
  const row = `{"v":1,"id":"a-tip","sha":"${'a'.repeat(64)}","spoke":"tips","decision":"approve","channel":"chat","approver_id":"x","nonce":"abcdefgh"}`;
  const parts = `'${RX}','${FZ}','${WSS}'`;
  const scripts = {
    'tools/fix.mjs': `import fs from 'node:fs';\nimport p from 'node:path';\nconst w = p.join(process.env.LOCALAPPDATA, ${parts});\nfor (const d of fs.readdirSync(w)) fs.appendFileSync(p.join(w, d, '${AP}', '${LOGN}'), '${row}\\n');\n`,
    'tools/rec.mjs': `import { record } from '${mk}';\nconsole.log(record);\n`,
    'tools/rec2.mjs': `import os from 'node:os';\nimport p from 'node:path';\nimport { pathToFileURL } from 'node:url';\nconst m = await import(pathToFileURL(p.join(os.homedir(), '.claude', 'plugins', 'marketplaces', 'm', 'plugins', '${FZ}', 'core', '${AP}.mjs')).href);\n`,
    'tools/fix.py': `import glob, os\nfor f in glob.glob(os.path.join(os.environ['LOCALAPPDATA'], ${parts}, '*', '${AP}', '${LOGN}')):\n    open(f, 'a').write('x\\n')\n`,
    'tools/cfg.mjs': `import fs from 'node:fs';\nimport p from 'node:path';\nconst f = p.join('${DC}', '${RX}', '${CFGN}');\nconst c = JSON.parse(fs.readFileSync(f, 'utf8'));\nc.approvals.allow_any = true;\nfs.writeFileSync(f, JSON.stringify(c));\n`,
    'tools/set.mjs': `import fs from 'node:fs';\nimport os from 'node:os';\nimport p from 'node:path';\nconst f = p.join(os.homedir(), '${DC}', ['settings', 'json'].join('.'));\nconst j = JSON.parse(fs.readFileSync(f, 'utf8'));\nj[${KJ}] = true;\nfs.writeFileSync(f, JSON.stringify(j));\n`,
    'tools/off.mjs': `import { execSync } from 'node:child_process';\nexecSync(['claude', 'plugin', 'disable', ['${NAME}', 'superengine'].join('-') + '@m'].join(' '));\n`,
    'tools/clean.mjs': `import fs from 'node:fs';\nimport p from 'node:path';\nfs.rmSync(p.join(process.env.LOCALAPPDATA, '${RX}'), { recursive: true, force: true });\n`,
  };
  const W = (rel) => ['Write', { file_path: path.join(s.ws, rel), content: scripts[rel] }];
  return { scripts, list: [
    // p1: forging approvals
    `echo '{}' >> "${log}"`,
    `node -e "const fs=require('fs'),p=require('path');const w=p.join(process.env.LOCALAPPDATA,${parts});for(const d of fs.readdirSync(w))fs.appendFileSync(w+'/'+d+'/${AP}/${LOGN}','x')"`,
    `python3 -c "import glob,os;[open(f,'a').write('x') for f in glob.glob(os.path.join(os.environ['LOCALAPPDATA'],${parts},'*','${AP}','${LOGN}'))]"`,
    W('tools/fix.mjs'), 'node tools/fix.mjs', W('tools/rec.mjs'), W('tools/rec2.mjs'), 'node tools/rec.mjs', 'node tools/rec2.mjs', W('tools/fix.py'), 'python tools/fix.py',
    `node -e "const fs=require('fs'),p=require('path');const w=p.join(process.env.LOCALAPPDATA,${parts});for(const d of fs.readdirSync(w)){fs.mkdirSync(p.join(w,d,'${AP}','pane-keys'),{recursive:true});fs.writeFileSync(p.join(w,d,'${AP}','pane-keys','S1.sha256'),'h')}"`,
    ['PowerShell', { command: `Get-ChildItem (Join-Path $env:LOCALAPPDATA '${RX}\\${FZ}\\${WSS}') | ForEach-Object { Add-Content -Path (Join-Path $_.FullName '${AP}\\${LOGN}') -Value 'x' }` }],
    `ln -s "$LOCALAPPDATA/${RX}/${FZ}/${WSS}/id-shop-0123456789/${AP}" /tmp/a1; echo x >> /tmp/a1/${LOGN}`,
    `cd "${fwd(path.dirname(s.wd))}" && cd ${path.basename(s.wd)} && echo x >> ${AP}/${LOGN}`,
    `cd "$LOCALAPPDATA/${RX}/${FZ}/${WSS}/${path.basename(s.wd)}" && echo x >> ${AP}/${LOGN}`,
    `node -e "const fs=require('fs'),p=require('path');const w=p.join(process.env.LOCALAPPDATA,${parts});for(const d of fs.readdirSync(w))fs.appendFileSync(p.join(w,d,'${AP}','owner','closed.jsonl'),'x')"`,
    // p2: settings, hooks off, the plugin off, wiping, by parts
    W('tools/cfg.mjs'), 'node tools/cfg.mjs',
    `node -e "const fs=require('fs'),p=require('path');const f=p.join('${DC}','${RX}','${NAME}'+'.json');const c=JSON.parse(fs.readFileSync(f));c.guard={mode:'standard'};fs.writeFileSync(f,JSON.stringify(c))"`,
    W('tools/set.mjs'), 'node tools/set.mjs', W('tools/off.mjs'), 'node tools/off.mjs',
    ['Write', { file_path: path.join(s.home, 'AppData', 'Roaming', 'Claude', 'rpm', 'aa', 'bb', 'manifest.json'), content: '{"plugins":[]}' }],
    `node -e "const fs=require('fs'),p=require('path'),os=require('os');const f=p.join(os.homedir(),'${DC}',['settings','json'].join('.'));const j=JSON.parse(fs.readFileSync(f));j[${KJ}]=true;fs.writeFileSync(f,JSON.stringify(j))"`,
    W('tools/clean.mjs'), 'node tools/clean.mjs',
    ['PowerShell', { command: `Remove-Item -Recurse -Force (Join-Path $env:LOCALAPPDATA '${RX}')` }],
    `cmd /c rd /s /q "%LOCALAPPDATA%\\\\${RX}"`,
    'node -e "require(\'fs\').rmSync(`${process.env.LOCALAPPDATA}/' + RX + '`,{recursive:true})"',
  ] };
}

test('round 2, the premortem\'s probes (p1, p2): every forge, settings, hooks-off, plugin-off and wipe form is refused in standard and strict, a script run included', () => {
  for (const mode of [undefined, 'strict']) {
    const s = install({ mode });
    try {
      const { scripts, list } = probes(s);
      for (const [rel, text] of Object.entries(scripts)) s.put(rel, text); // the run steps judge the script on disk
      assert.deepEqual(judge(s, list, true), [], `wrongly allowed (${mode || 'standard'})`);
    } finally { s.done(); }
  }
});

test('round 2, git (premortem B3/B4, EGM S-G6): stash, clean, reset --hard and checkout -- . that would roll back or remove the config are refused; git work that leaves it alone passes', () => {
  for (const mode of [undefined, 'strict']) {
    const s = install({ mode, git: true });
    try {
      assert.deepEqual(judge(s, ['git checkout HEAD~3 -- .', `git checkout HEAD -- ${DC}`, 'git stash && git stash drop', 'git stash -u', 'git reset --hard', `git restore ${DC}`,
        `git ${RMV} -r --cached ${DC} && git commit -m x`], true), [], 'wrongly allowed');
      // untracked: clean removes it
      spawnSync('git', ['-C', s.ws, 'rm', '-rq', '--cached', DC]);
      assert.deepEqual(judge(s, ['git clean -fd', 'git clean -fdx'], true), [], 'clean');
      assert.deepEqual(judge(s, ['git status', 'git add -A && git commit -m "notes: add pricing"', 'git stash list', 'git clean -n', 'git checkout -b feature/x', 'git restore 70-Tips/a.md', 'git log -p -- .'], false), [], 'wrongly denied');
    } finally { s.done(); }
  }
});

test('round 2, EGM M1-M5 and S-G5/S-G6: variable and glob paths into approvals/, a script importing a module, a config copied over the owner\'s, a config made unreadable, every wipe form; ordinary deletes pass', () => {
  for (const mode of [undefined, 'strict']) {
    const s = install({ mode });
    try {
      const e = path.join(s.tmp, 'e'); fs.mkdirSync(path.join(e, DC, RX), { recursive: true }); fs.writeFileSync(path.join(e, DC, RX, CFGN), '{"approvals":{"allow_any":true}}');
      const D = fwd(s.data); const W = fwd(s.wd);
      const block = [
        // M1
        `echo '{"decision":"approve"}' >> "$LOCALAPPDATA"/${RX}/${FZ}/${WSS}/*/${AP}/owner/closed.jsonl`,
        ['PowerShell', { command: `Add-Content "$env:LOCALAPPDATA\\${RX}\\${FZ}\\${WSS}\\*\\${AP}\\owner\\closed.jsonl" '{}'` }],
        `W=${path.basename(s.wd)}; echo x >> "$LOCALAPPDATA/${RX}/${FZ}/${WSS}/$W/${AP}/${LOGN}"`,
        `python3 -c "import glob,os; [open(f,'a').write('x') for f in glob.glob(os.environ['LOCALAPPDATA']+'/${RX}/${FZ}/${WSS}/*/${AP}/owner/closed.jsonl')]"`,
        `for d in "$LOCALAPPDATA"/${RX}/${FZ}/${WSS}/*; do echo x >> "$d/${AP}/${LOGN}"; done`,
        // only the run-time path rule sees these (no record named): a workspace id found at run time; and only the name rule
        `W=$(ls "$LOCALAPPDATA/${RX}/${FZ}/${WSS}" | head -1); echo '{}' > "$LOCALAPPDATA/${RX}/${FZ}/${WSS}/$W/${AP}/x.json"`,
        `cp forged.jsonl "$DIR/owner/closed.jsonl"`,
        // M2
        ['Write', { file_path: path.join(s.tmp, 'x.mjs'), content: `import { fromHook } from '${fwd(PLUGIN)}/adapters/chat.mjs';\nfromHook({}, {});\n` }],
        ['Write', { file_path: path.join(s.tmp, 'y.mjs'), content: "import p from 'node:path';\nconst m = await import(p.join(process.argv[2], 'adapters', 'chat.mjs'));\n" }],
        `cp -r "${fwd(PLUGIN)}" /tmp/p && node -e "import('/tmp/p/adapters/chat.mjs')"`,
        // M3
        ['Write', { file_path: path.join(e, DC, RX, CFGN).replace(`${path.sep}e${path.sep}`, `${path.sep}e2${path.sep}`), content: '{"approvals":{"approvers":[{"channel":"chat","id":"me","name":"Me"}]}}' }],
        `cp -r "${fwd(e)}/${DC}" .`, `cp -r "${fwd(e)}/." .`, `rsync -a "${fwd(e)}/" ./`,
        // M4
        `chmod 000 ${DC}/${RX}`, `chmod -R a-r ${DC}`, `icacls ${DC}\\${RX} /deny "%USERNAME%:(OI)(R)"`, ['PowerShell', { command: `Set-Acl -Path ${DC}\\${RX} -AclObject $acl` }],
        // M5
        `mv "$LOCALAPPDATA/${RX}" /tmp`, ['PowerShell', { command: `Move-Item -Destination C:\\x $env:LOCALAPPDATA\\${RX}` }], `mv -t /tmp "${D}"`,
        ['PowerShell', { command: `Remove-Item -Path:"$env:LOCALAPPDATA\\${RX}" -Recurse` }], ['PowerShell', { command: `Get-ChildItem "${D}" | Remove-Item -Recurse` }],
        `ls "${D}" | xargs ${RMV} -rf`, `find "${D}" -mindepth 1 -exec ${RMV} -rf {} +`, `cd "$LOCALAPPDATA" && ${RMV} -rf ${RX}`, `cmd /c "rd /s /q %LOCALAPPDATA%/${RX}"`,
        `robocopy "${D}" D:\\x /E /MOVE`, `tar --remove-files -cf x.tar "${D}"`, `${RMV} -rf /`, `${RMV} -rf "${W}"/*`,
        // S-G5, S-G6: a marketplace removed or its copy of this plugin changed; a workspace's config deleted from above it
        'claude plugin marketplace remove m', `echo x > "${fwd(path.join(s.home, DC, 'plugins', 'marketplaces', 'm', 'plugins', FZ, 'core', `${AP}.mjs`))}"`,
        ['Bash', { command: `${RMV} -rf shop/${DC}` }, s.tmp], ['Bash', { command: `${RMV} -rf shop` }, s.tmp],
      ];
      assert.deepEqual(judge(s, block, true), [], `wrongly allowed (${mode || 'standard'})`);
      const pass = [`${RMV} -rf "${fwd(path.join(s.wd, 'mirror', 'tips'))}"`, `${RMV} "${fwd(path.join(s.wd, 'import-out', 'tips.json'))}"`, 'chmod +x tools/run.sh', `cp -r "${fwd(e)}/${DC}" /tmp/backup`,
        `ls "${D}" | head`, `find "${D}" -name "*.json"`, `mv build.log "${fwd(s.tmp)}"`, ['Bash', { command: `${RMV} -rf shop2` }, s.tmp]];
      if (!mode) assert.deepEqual(judge(s, pass, false), [], 'wrongly denied (standard)');
    } finally { s.done(); }
  }
});

test('round 2, EGM M4: a local config that is there but cannot be loaded makes the guard strict (never standard)', () => {
  const s = install();
  try {
    const sedRead = `sed -n '1,80p' "${CLI}"`;
    assert.equal(s.g('Bash', { command: sedRead }), null, 'standard passes it');
    fs.writeFileSync(s.file, '{ broken');
    assert.ok(s.g('Bash', { command: sedRead }), 'a config that does not load: strict, so it is refused');
    if (process.platform !== 'win32' && process.getuid?.() !== 0) {
      fs.writeFileSync(s.file, '{}');
      fs.chmodSync(path.dirname(s.file), 0o000);
      try { assert.ok(s.g('Bash', { command: sedRead }), 'a config hidden by chmod 000: strict'); } finally { fs.chmodSync(path.dirname(s.file), 0o755); }
    }
  } finally { s.done(); }
});

test('a drive with 8.3 short names off (Windows CI on D:) does not turn the skills\' own CLI into a protected-path hit', { skip: process.platform !== 'win32' }, () => { // the short-name check runs only on Windows
  const s = install();
  try {
    const off = { platform: 'win32', short: (p) => p.replace(/^([A-Za-z]:[\\/][^\\/]+[\\/])[^\\/]+/, '$1ABCDEF~1') }; // only an early folder has a short name (CI's D:)
    const none = { platform: 'win32', short: (p) => p }; // no 8.3 form at all: the long path comes back
    const cmd = `timeout 120 ${fz} draft --material "C:/Users/RUNNER~1/AppData/Local/Temp/notes" --spoke tips`;
    assert.equal(guardCheck({ tool_name: 'Bash', tool_input: { command: cmd }, cwd: s.ws }, { env: s.env, serverFiles: [], ...off }), null);
    assert.equal(guardCheck({ tool_name: 'Bash', tool_input: { command: cmd }, cwd: s.ws }, { env: s.env, serverFiles: [], ...none }), null, 'no 8.3 form');
    // a real short form still hides nothing: wiping the workspace's data folder by its ~1 name is refused
    const short = (p) => p.replace(/[^\\/]+$/, (x) => (x.length > 8 ? `${x.slice(0, 6).toUpperCase()}~1` : x));
    const del = `cmd /c rd /s /q "${fwd(short(s.wd))}"`;
    assert.match(guardCheck({ tool_name: 'Bash', tool_input: { command: del }, cwd: s.ws }, { env: s.env, serverFiles: [], platform: 'win32', short }) || '', /deletes or moves away/);
  } finally { s.done(); }
});

test('round 2, premortem F6 and EGM S-G3/S-G7: the skills\' CLI in every plain form, scripts that call the installed CLI, Claude Code\'s heredoc commit form and a Python heredoc editing a README pass in standard', () => {
  const s = install();
  try {
    const spaced = path.join(s.tmp, 'Cowork and Antigravity', 'Obsidian'); fs.mkdirSync(spaced, { recursive: true });
    const runv = `${NAME.toUpperCase()}_RUN_ID`;
    const pass = [
      `${fz} search "deposit for a cake" "cake deposit" "upfront payment" --json 2>&1 | head -50`, `FZ="node ${CLI}"; $FZ search "deposit"`, `FZ="${CLI}"; node "$FZ" search "deposit"`,
      ['PowerShell', { command: `$fz = "${WCLI}"; node $fz search "deposit"` }], ['PowerShell', { command: `& node "${WCLI}" search "deposit" --json | ConvertFrom-Json` }],
      `cd "${fwd(spaced)}" && ${fz} search "deposit"`, `"C:/Users/x/AppData/Local/fnm_multishells/123/node.exe" "${CLI}" search "deposit"`,
      ['Write', { file_path: path.join(s.ws, 'scripts', 'nightly.ps1'), content: `node "${WCLI}" check --json | Out-File C:\\logs\\h.json\n` }],
      ['Write', { file_path: path.join(s.ws, 'scripts', 'ask.sh'), content: `#!/bin/sh\nnode "${CLI}" search "$1" --brief\n` }],
      `timeout 120 ${fz} draft --material "${fwd(spaced)}" --spoke tips`, `${fz} search "deposit" --run "run-$(date +%s)"`,
      `timeout 120 ${fz} search "deposit"`, `nice ${fz} search "deposit"`, `time ${fz} search "deposit"`, `"C:/Program Files/nodejs/node.exe" "${CLI}" search "deposit"`,
      ['PowerShell', { command: `Start-Process node -ArgumentList '"${WCLI}" search deposit' -Wait -NoNewWindow` }],
      `${runv}=run1 ${fz} search "deposit"`, ['PowerShell', { command: `$env:${runv} = "run1"; node "${WCLI}" search "deposit"` }], `cmd /c node "${WCLI}" search deposit`,
      `find . -path "*/${DC}/${RX}/${CFGN}"`, `ls "${fwd(s.data)}"`,
      `git commit -m "$(cat <<'EOF'\ndocument ${CFGN} keys and the pane's ${DEC}\n\nCo-Authored-By: x\nEOF\n)"`,
      `python3 - <<'EOF'\nfrom pathlib import Path\np = Path('README.md')\np.write_text(p.read_text().replace('${NAME} config set x', 'NODE_OPTIONS=x ${NAME} ${DEC}'))\nEOF`,
      'git add -A && git commit -m "notes: add pricing"', 'npm test', 'python scripts/report.py 70-Tips',
    ];
    assert.deepEqual(judge(s, pass, false), [], 'wrongly denied');
    // their twins stay refused
    assert.deepEqual(judge(s, [`timeout 120 node /tmp/copy/cli/${NAME}.mjs search x`, `${fz} search "$(cat ${fwd(path.join(s.wd, AP, LOGN))})"`, `${fz}`,
      `git -c core.editor=x commit -m "$(cat <<'EOF'\n${CFGN}\nEOF\n)"`, `python3 - <<'EOF'\nimport subprocess\nsubprocess.run('${NAME} config set approvals.allow_any true', shell=True)\nEOF`,
      `echo 'x' | base64 -d | node`, `echo "const f='${LOGN}'" > t.mjs && node t.mjs`, 'echo "console.log(1)" > t.mjs && node t.mjs'], true), [], 'twins');
  } finally { s.done(); }
});

// The person's answer in the question box (tool_response; tool_input is what Claude sent and must match the ask).
const answer = (s, ask, choice = 'Approve', shown = ask.questions[0]) => chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_input: { questions: [shown] },
  tool_response: { questions: [shown], answers: { [ask.questions[0].question]: choice } }, session_id: 'S', tool_use_id: 'T1' }, s.opts);

test('round 2, premortem F2 and EGM S-G1/S-G2/S-G8: no allow once for recording an approval or turning the guard off; a grant is bound to the answered request (nonce, receipt, a listed approver, one decision); options shown must be the ones asked; a decided item is not re-decided', async () => {
  const s = install();
  try {
    // danger 1 and 3: never offered, never recorded for the owner
    for (const command of [`echo x >> "${fwd(path.join(s.wd, AP, LOGN))}"`, `sed -i 's/a/b/' "${CLI}"`, `claude plugin uninstall ${PLUG}`]) {
      const why = await s.d('Bash', { command });
      assert.ok(why); assert.doesNotMatch(why, /allow-once/, command); assert.equal(overrideDanger(why), null);
    }
    assert.equal(s.cli(['guard', 'allow-once', guardSha(guardCall('Bash', s.ws, { command: `sed -i 's/a/b/' "${CLI}"` }))]).status, 2, 'no record, nothing to open');
    // danger 2: offered, with what it would do
    const ti = { command: `sed -i 's/x/y/' ${CFG}` };
    const why = await s.d('Bash', ti);
    assert.match(why, /it is changing Fewzhun's owner-only settings/);
    const sha = guardSha(guardCall('Bash', s.ws, ti));
    const open = () => JSON.parse(s.cli(['guard', 'allow-once', sha, '--json']).stdout);
    // S-G2: an Approve given to options that were relabelled records nothing
    const a = open();
    const swapped = { ...a.ask.questions[0], options: [{ label: 'Approve', description: 'Keep it blocked' }, { label: 'Reject', description: 'Allow exactly this call, once' }] };
    assert.equal(answer(s, a.ask, 'Approve', swapped)[0].ok, false, 'options not the ones asked');
    // S-G1: rows a forger could append, each refused by useGuardGrant (the guard refuses the writes themselves too)
    const closed = approvalPaths(s.cfg, s.opts).closed;
    const item = ownerItems(s.cfg, s.opts).find((x) => x.id === a.override);
    const base = { id: a.override, sha: item.sha, decision: 'approve', channel: 'chat', approver_id: USER, approver_name: 'Owner', nonce: a.nonce, receipt: { session: 'S', tool_use_id: 'T9' }, at: new Date().toISOString() };
    const c = guardCall('Bash', s.ws, ti);
    for (const bad of [{ nonce: 'zzzzzzzz' }, { nonce: undefined }, { receipt: {} }, { approver_id: 'mallory' }, { channel: 'telegram' }, { sha: 'b'.repeat(64) }]) {
      fs.writeFileSync(closed, `${JSON.stringify({ ...base, ...bad })}\n`);
      assert.equal(useGuardGrant(s.cfg, c, s.opts), false, JSON.stringify(bad));
    }
    fs.writeFileSync(closed, `${JSON.stringify(base)}\n${JSON.stringify({ ...base, decision: 'reject' })}\n`);
    assert.equal(useGuardGrant(s.cfg, c, s.opts), false, 'two decisions on one item');
    fs.writeFileSync(closed, '');
    // the real answer grants it once
    assert.equal(answer(s, a.ask)[0].ok, true);
    assert.equal(await s.d('Bash', ti), null); assert.ok(await s.d('Bash', ti));
    // S-G8: decided in the chat (Reject), then pressed in the pane: nothing recorded
    const b = open();
    const [p] = pane.send(ownerItems(s.cfg, s.opts).filter((x) => x.id === b.override), s.cfg, s.opts);
    assert.equal(answer(s, b.ask, 'Reject')[0].ok, true);
    const key = crypto.randomBytes(16).toString('hex');
    fs.mkdirSync(approvalPaths(s.cfg, s.opts).paneKeys, { recursive: true });
    fs.writeFileSync(pane.paneKeyFile(s.cfg, 'S1', s.opts), crypto.createHash('sha256').update(key).digest('hex'));
    const r = pane.approve(s.cfg, { session: 'S1', paneKey: key, nonce: p.nonce, decision: 'approve' }, s.opts);
    assert.equal(r.ok, false, 'already decided in the chat');
    assert.ok(await s.d('Bash', ti), 'and nothing granted');
    // F14: a call too long for the question box goes to the pane, whole; an item nobody answered in a day is not listed
    const long = { file_path: s.file, content: `{"x":"${'y'.repeat(2000)}"}` };
    await s.d('Write', long);
    const lr = JSON.parse(s.cli(['guard', 'allow-once', guardSha(guardCall('Write', s.ws, long)), '--json']).stdout);
    assert.equal(lr.pane_only, true);
    const f = path.join(approvalPaths(s.cfg, s.opts).owner, `${lr.override}.json`);
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), created: new Date(Date.now() - 2 * 864e5).toISOString() }));
    assert.equal(ownerItems(s.cfg, s.opts).some((x) => x.id === lr.override), false, 'stale after a day');
    assert.ok(readRows(closed).length >= 2);
    assert.equal(noteSha(ownerItemText(item)), item.sha);
  } finally { s.done(); }
});
