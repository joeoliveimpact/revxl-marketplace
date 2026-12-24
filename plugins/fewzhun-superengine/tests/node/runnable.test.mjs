// 0.2.5 (EGM S19): every message Claude gets on a local install names a command that runs there. `fewzhun` is on the PATH
// of a server only, so a bare `fewzhun <command>` in such a message fails this file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PLUGIN, cliWs } from './helpers.mjs';

const ME = os.userInfo().username;
const CMDS = 'search|read|spoke|config|setup|draft|approvals|promote|rules|loop|import|label|jev|engine|check|harvest|graph|guard|sync|status';
const bare = (t) => [...String(t).matchAll(new RegExp(`(?<![\\w./\\\\-])fewzhun (?:${CMDS})(?![\\w:-])[^\\n]{0,40}`, 'g'))].map((m) => m[0]);
const CLI = path.join(PLUGIN, 'cli', 'fewzhun.mjs').replace(/\\/g, '/');
const NOTE = (id) => `---\ntitle: ${id}\nid: ${id}\naliases: []\ntype: tip\nstatus: draft\nsot_policy: strict\napplies_to: all-agents\nsources: [chat:s1@2026-11-30]\nsource_date: 2026-11-30\nlast_verified: 2026-11-30\nconfidence: high\ntags: []\n---\nUse the side door.\n`;
const hook = (w, name, input) => { const out = execFileSync(process.execPath, [path.join(PLUGIN, 'hooks', name)], { cwd: w.ws, env: { ...w.env, CLAUDECODE: '1' }, encoding: 'utf8', input: JSON.stringify({ cwd: w.ws, ...input }) }); return out; };
const blocked = (w, command) => JSON.parse(hook(w, 'approvals-guard.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } })).hookSpecificOutput.permissionDecisionReason;

test('S19: no message of the command line on a local install names a bare fewzhun command, as text or as JSON', () => {
  const w = cliWs({ approvers: [{ channel: 'chat', id: ME, name: 'Dana' }], channels: ['chat'] });
  try {
    w.put('70-Tips/a.md', NOTE('a-tip'));
    w.put('70-Tips/no-id.md', '---\ntype: tip\ntitle: x\nstatus: draft\n---\nx\n');
    const runs = [
      ['check'], ['check', '--details'], ['approvals', 'pending'], ['approvals', 'send', '--channel', 'chat'], ['approvals', 'send', '--channel', 'telegram'], ['approvals', 'legacy'], ['approvals', 'verify'], ['approvals', 'nope'],
      ['approvals', 'decide', 'abcdefgh12', 'approve', '--session', 's'], ['approvals', 'retire', 'x', '--channel', 'chat'], ['config', 'set', 'guard.mode', 'strict'], ['config', 'propose', 'guard.mode', 'strict'], ['config', 'nope'],
      ['setup', '--init', '--approvals', '{}'], ['spoke', 'create', 'x', '--folders', 'x', '--init', '--approvals', '{}'], ['spoke', 'set', 'nope', '--description', 'x'], ['draft', '--build', '--spoke', 'tips'], ['draft', '--build', '--spoke', 'nope'],
      ['approvals', 'send', '--channel', 'chat', '--id', 'a-tip'], ['promote'], ['promote', '--ids', 'x'], ['rules'], ['loop'], ['engine', 'nope'], ['engine', 'reindex'], ['search', 'side door'], ['read', 'tips', 'nope.md'],
      ['graph', 'build', 'tips'], ['graph', 'query', 'x', 'tips'], ['graph', 'stats', 'tips'], ['harvest', 'local'], ['jev', 'status'], ['jev', 'decline'], ['label', 'run', '--spoke', 'tips'], ['label', 'inventory', '--spoke', 'tips'], ['guard', 'allow-once', 'abcdef123456'],
      ['import', 'nope', '--spoke', 'tips', '--policy', 'curated'], ['import', '70-Tips', '--spoke', 'tips', '--policy', 'curated'],
    ];
    for (const args of runs) {
      for (const a of [args, [...args, '--json']]) {
        const r = w.cli(a);
        assert.deepEqual(bare(r.out + r.err), [], `fewzhun ${a.join(' ')}:\n${r.out}${r.err}`);
        assert.ok(!/[\u0001\u0002]/.test(r.out + r.err), `${a.join(' ')}: no marks left in`);
      }
    }
    assert.ok(w.cli(['check']).out.includes(`node "${CLI}" engine install`), 'the command it does name runs here');
  } finally { w.done(); }
});

test('S19: with no config yet, the way to start names a command that runs', () => {
  const w = cliWs(undefined);
  try {
    fs.rmSync(w.file);
    const r = w.cli(['check']);
    assert.deepEqual(bare(r.err), []);
    assert.ok(r.err.includes(`node "${CLI}" setup --init`), r.err);
  } finally { w.done(); }
});

test('S19: the guard, the recorded answer, session start and the update note name a command that runs', () => {
  const w = cliWs(undefined);
  try {
    const why = blocked(w, "sed -i 's/x/y/' .claude/revxl/fewzhun.json");
    assert.deepEqual(bare(why), []);
    const cmd = new RegExp(`node "${CLI.replace(/[.\\/]/g, '\\$&')}" guard allow-once ([0-9a-f]{16})`).exec(why);
    assert.ok(cmd, why);
    assert.equal(w.cli(['guard', 'allow-once', cmd[1], '--json']).code, 0, 'and it runs');
    const no = w.answer(w.cli(['config', 'propose', 'guard.mode', 'strict', '--json']).json.ask);
    assert.match(no, /did not record/); assert.deepEqual(bare(no), []); assert.ok(no.includes(`node "${CLI}" check`), no);
    assert.deepEqual(bare(w.start()), []);
    // the one-time note after an update from 0.2.2
    const data = path.join(w.data, 'revxl', 'fewzhun-superengine');
    fs.writeFileSync(path.join(data, 'cli.json'), JSON.stringify({ cli: 'x', version: '0.2.2', written_at: 'x', terms: {} }));
    const note = JSON.parse(hook(w, 'cli-pointer.mjs', { hook_event_name: 'SessionStart' })).hookSpecificOutput.additionalContext;
    assert.match(note, /config propose/); assert.deepEqual(bare(note), []);
  } finally { w.done(); }
});

test('S19: what a person approves is never reworded: a blocked call that holds a fewzhun command is asked as it is, and the answer lets exactly that call run', () => {
  const w = cliWs({ approvers: [{ channel: 'chat', id: ME, name: 'Dana' }] });
  try {
    const command = 'cp notes.txt .claude/revxl/fewzhun.json; echo "then fewzhun check"';
    const sha = /allow-once ([0-9a-f]{16})/.exec(blocked(w, command))[1];
    const text = w.cli(['guard', 'allow-once', sha]).out;
    const ask = JSON.parse(text.slice(text.lastIndexOf('\n{"questions"')));
    assert.ok(text.includes('then fewzhun check') && ask.questions[0].question.includes('then fewzhun check'), text);
    assert.match(w.answer(ask), /recorded: approve guard-/);
    assert.equal(hook(w, 'approvals-guard.mjs', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }), '', 'the call runs');
    const s = w.cli(['approvals', 'pending', '--json']);
    assert.equal(s.code, 0);
  } finally { w.done(); }
});

test('S19: on a server, where fewzhun is on the PATH, messages keep the short name', () => {
  const w = cliWs(undefined);
  try {
    const root = path.join(w.tmp, 'root'); fs.mkdirSync(path.join(root, 'vault', 'Guidance'), { recursive: true });
    const cfg = path.join(w.tmp, 'brain.json');
    fs.writeFileSync(cfg, JSON.stringify({ root, bind: '127.0.0.1', port: 1, timezone: 'UTC', spokes: { guidance: { folders: ['Guidance'] } }, readers: { bot: { spokes: ['guidance'] } } }));
    const r = w.cli(['check'], '', { FEWZHUN_CONFIG: cfg });
    assert.match(r.out + r.err, /fewzhun engine install/);
    assert.ok(!(r.out + r.err).includes(CLI));
  } finally { w.done(); }
});
