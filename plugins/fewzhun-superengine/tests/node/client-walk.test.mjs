// The 0.2.1 client walk's exact cases (bugs 1, 3, 4, 5 and 7): a local brain with a detailing-tips spoke,
// run through the CLI and the answer hook the way the walk did. Every note here is synthetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PLUGIN, approvalsInstall } from './helpers.mjs';
import { loadConfig } from '../../core/config.mjs';
import { noteSha, ownerItems, readLog } from '../../core/approvals.mjs';
import { declineFiles } from '../../core/jev.mjs';
import * as chat from '../../adapters/chat.mjs';

const CLI = path.join(PLUGIN, 'cli', 'fewzhun.mjs');
const USER = os.userInfo().username;
const tip = (id, body, extra = '') => '---\n'
  + `title: ${id.replace(/-/g, ' ')}\nid: ${id}\naliases: []\ntype: tip\nstatus: draft\nsot_policy: strict\napplies_to: all-agents\nsources: [manual:${id}@2026-12-04]\nsource_date: 2026-12-04\nlast_verified: 2026-12-04\nconfidence: medium\ntags: []\n${extra}---\n${body}\n`;
const BUILD = [['rinse-wheels-first', 'Rinse the wheels and tires before the paint.'], ['never-wash-in-direct-sun', 'Wash in the shade so the soap does not dry on the paint.'],
  ['clay-bar-before-polish', 'Clay the paint after washing and before polishing.']];

function walkInstall() {
  const s = approvalsInstall();
  s.env = { ...s.env, HOME: s.home, USERPROFILE: s.home }; // a Jev decline lands in this test's home, never the real one
  fs.mkdirSync(path.join(s.ws, '.claude', 'revxl'), { recursive: true });
  fs.writeFileSync(path.join(s.ws, '.claude', 'revxl', 'fewzhun.json'), JSON.stringify({ install_id: 'walktest01', spokes: { 'detailing-tips': { folders: ['70-Tips'], policy: 'curated' } },
    approvals: { approvers: [{ channel: 'chat', id: USER, name: 'Shop Owner' }] } }));
  s.cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: s.ws, env: s.env, encoding: 'utf8', timeout: 60000 });
  s.load = () => loadConfig({ dir: s.ws, env: s.env });
  s.build = () => {
    for (const [id, body] of BUILD) s.put(`70-Tips/${id}.md`, tip(id, body));
    const r = s.cli('draft', '--build', '--spoke', 'detailing-tips');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return JSON.parse(r.stdout.trim().split('\n').at(-1)).questions[0].question;
  };
  return s;
}

test('walk bug 1: an answer given in a session outside the brain folder records in the install that asked; a bad nonce says why instead of nothing', () => {
  const s = walkInstall();
  const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-walk-elsewhere-'));
  try {
    const text = s.put('70-Tips/rinse-wheels-first.md', tip('rinse-wheels-first', BUILD[0][1]));
    const cfg = s.load();
    const [a] = chat.send([{ id: 'rinse-wheels-first', sha: noteSha(text), spoke: 'detailing-tips', title: 'rinse wheels first', text }], cfg, { env: s.env });
    const q = a.ask.questions[0];
    const hook = (question) => {
      const r = spawnSync(process.execPath, [path.join(PLUGIN, 'hooks', 'approval-answer.mjs')], { cwd: elsewhere, env: s.env, encoding: 'utf8', timeout: 20000,
        input: JSON.stringify({ hook_event_name: 'PostToolUse', session_id: 's', cwd: elsewhere, tool_name: 'AskUserQuestion', tool_input: { questions: [q] }, tool_response: { answers: { [question]: 'Approve' } } }) });
      assert.equal(r.status, 0);
      return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '';
    };
    assert.match(hook(q.question), /^Fewzhun recorded: approve rinse-wheels-first \(version [0-9a-f]{12}\) by Shop Owner\.$/);
    assert.deepEqual(readLog(cfg, { env: s.env }).map((r) => [r.id, r.decision, r.channel]), [['rinse-wheels-first', 'approve', 'chat']]);
    assert.match(hook(q.question.replace(/\[fz:[^\]]+\]/, '[fz:badnonce0000]')), /^Fewzhun did not record an answer: .+/);
  } finally { s.done(); fs.rmSync(elsewhere, { recursive: true, force: true }); }
});

test('walk bug 3: jev decline first says it turns Jev off for every plugin on this computer and records nothing; with --yes it records', () => {
  const s = walkInstall();
  try {
    let r = s.cli('jev', 'decline');
    assert.match(r.stdout, /This turns Jev off for every plugin on this computer\./);
    assert.equal(r.status, 1, 'nothing recorded yet');
    assert.ok(!declineFiles(s.home).some((f) => fs.existsSync(f)), 'no decline written before the owner agrees');
    r = s.cli('jev', 'decline', '--yes');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(fs.existsSync(declineFiles(s.home)[0]));
  } finally { s.done(); }
});

test('walk bug 4: approvals send --id <a note on a build> says which build it is in instead of []; --take-out takes it out and sends its own card; the old build question then records nothing', () => {
  const s = walkInstall();
  try {
    const buildQ = s.build();
    let r = s.cli('approvals', 'send', '--channel', 'chat', '--id', 'clay-bar-before-polish', '--json');
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.notDeepEqual(j, [], 'not an empty list');
    assert.deepEqual(j.in_build.map((x) => [x.id, /^build-[0-9a-f]{12}$/.test(x.build)]), [['clay-bar-before-polish', true]]);
    r = s.cli('approvals', 'send', '--channel', 'chat', '--id', 'clay-bar-before-polish');
    assert.match(r.stdout, /^clay-bar-before-polish: This note is in build-[0-9a-f]{12}\. Approve or reject the build, or take this note out to decide it alone/m);
    r = s.cli('approvals', 'send', '--channel', 'chat', '--id', 'clay-bar-before-polish', '--take-out');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /"question":"Approve this exact version of the note: clay bar before polish \(spoke detailing-tips, id clay-bar-before-polish/);
    const cfg = s.load();
    assert.deepEqual(ownerItems(cfg, { env: s.env }).map((it) => it.notes.map((n) => n.id).sort()), [['never-wash-in-direct-sun', 'rinse-wheels-first']], 'the build keeps the other two');
    const old = chat.fromHook(cfg, { tool_name: 'AskUserQuestion', tool_response: { answers: { [buildQ]: 'Approve' } } }, { env: s.env, user: USER })[0];
    assert.equal(old.ok, false);
    assert.match(old.reason, /no longer the version asked about/);
    assert.equal(readLog(cfg, { env: s.env }).length, 0, 'nothing approved');
  } finally { s.done(); }
});

test('walk bug 5: check counts the notes on a build: 5 notes waiting, 3 of them in 1 build', () => {
  const s = walkInstall();
  try {
    s.build();
    s.put('70-Tips/dry-with-microfiber.md', tip('dry-with-microfiber', 'Dry with a clean microfiber towel.'));
    s.put('70-Tips/two-bucket-wash.md', tip('two-bucket-wash', 'Use one bucket for soap and one for rinsing the mitt.'));
    const r = s.cli('check');
    assert.match(r.stdout, /^approvals: 5 notes waiting, 3 of them in 1 build$/m);
  } finally { s.done(); }
});

test('walk bug 7: the chat card shows the title, spoke, note text and what it replaces, frontmatter only with --details; check hides shas and JSON unless --details and says not signed is normal locally', () => {
  const s = walkInstall();
  try {
    s.put('70-Tips/hose-only-wash.md', '---\ntitle: hose only wash\nid: hose-only-wash\ntype: tip\nstatus: active\n---\nHose the car down.\n');
    s.put('70-Tips/two-bucket-wash.md', tip('two-bucket-wash', 'Use one bucket for soap and one for rinsing the mitt.', 'supersedes: hose-only-wash\n'));
    const card = (...extra) => { const r = s.cli('approvals', 'send', '--channel', 'chat', '--id', 'two-bucket-wash', ...extra); assert.equal(r.status, 0, r.stderr); return r.stdout.split('\n\nAsk with the question box')[0]; };
    const plain = card();
    for (const want of ['two bucket wash', 'spoke detailing-tips', 'Use one bucket for soap and one for rinsing the mitt.', 'Replaces: hose-only-wash']) assert.ok(plain.includes(want), `${want}\n${plain}`);
    for (const raw of ['sot_policy', 'applies_to', 'sources:', 'confidence', 'version ']) assert.ok(!plain.includes(raw), `${raw}\n${plain}`);
    const full = card('--details');
    for (const want of ['sot_policy: strict', 'applies_to: all-agents', 'confidence: medium', 'supersedes: hose-only-wash']) assert.ok(full.includes(want), want);
    let r = s.cli('check');
    assert.match(r.stdout, /^approvals: not signed \(normal for a local install\)$/m);
    assert.ok(!/owner settings|[0-9a-f]{64}/.test(r.stdout), r.stdout);
    r = s.cli('check', '--details');
    assert.match(r.stdout, /^owner settings sha256: [0-9a-f]{64}$/m);
    assert.match(r.stdout, /^owner settings: \{/m);
  } finally { s.done(); }
});
