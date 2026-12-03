// core/promote.mjs: the approval check (before any edit), dry run, the commit (exactly those files,
// own identity, hooks off, no push), never-overwrite, the gates, supersede by explicit id only in the
// same commit, its refusals, and the no-git snapshot with undo. tests/mutation/promote.mjs reverts
// each guard and checks that exactly the tests named there go red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { approvalsInstall, tgRecord } from './helpers.mjs';
import { noteSha, pending, readRows, record } from '../../core/approvals.mjs';
import { normalize, parseNote, setField } from '../../core/notes.mjs';
import { promote, promotePaths, undoPromote } from '../../core/promote.mjs';
import { writeDraft } from '../../core/draft.mjs';
import { checkConfig } from '../../core/config.mjs';

const TODAY = '2026-12-01';
const SPOKES = { tips: { folders: ['70-Tips'] }, rules: { folders: ['10-Rules'] }, ops: { folders: ['40-Systems'] } };

// A note that passes the note check once promoted. extra = more frontmatter lines.
const note = (id, { type = 'tip', title = 'Brake squeal', status = 'draft', body = 'Check the wear indicator first.', extra = '' } = {}) => '---\n'
  + `title: ${title}\nid: ${id}\naliases: []\ntype: ${type}\nstatus: ${status}\nsot_policy: strict\napplies_to: all-agents\n`
  + `sources: [chat:s1@2026-11-30]\nsource_date: 2026-11-30\nlast_verified: 2026-11-30\nconfidence: high\ntags: []\n${extra}---\n${body}\n`;

// A local workspace with the three spokes; git: a repo with its own identity and a seed commit.
function setup({ git = true, identity = true, archive } = {}) {
  const s = approvalsInstall({ approvers: [{ channel: 'telegram', id: '1001', name: 'Owner' }] }, { spokes: SPOKES, ...(archive ? { archive } : {}) });
  const emptyGlobal = path.join(s.home, 'empty.gitconfig');
  fs.writeFileSync(emptyGlobal, '');
  Object.assign(s.env, { GIT_CONFIG_GLOBAL: emptyGlobal, GIT_CONFIG_NOSYSTEM: '1', HOME: s.home });
  for (const k of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL', 'EMAIL']) delete s.env[k];
  s.git = (...args) => execFileSync('git', ['-C', s.ws, ...args], { env: s.env, encoding: 'utf8' }).trim();
  s.read = (rel) => { try { return fs.readFileSync(path.join(s.ws, rel), 'utf8'); } catch { return null; } };
  let mid = 0;
  s.approve = (rel, spoke = 'tips', decision = 'approve') => {
    const text = s.read(rel);
    const r = tgRecord(s.cfg, { id: parseNote(text).fm.id, sha: noteSha(text), spoke, decision, channel: 'telegram', approver_id: '1001', receipt: { message_id: ++mid } }, s.opts);
    assert.equal(r.ok, true, r.reason);
  };
  s.run = (o = {}) => promote(s.cfg, { today: TODAY, ...s.opts, ...o });
  if (git) {
    s.git('-c', 'init.defaultBranch=main', 'init', '-q');
    if (identity) { s.git('config', 'user.name', 'Notes Agent'); s.git('config', 'user.email', 'agent@example.invalid'); }
    s.git('config', 'commit.gpgsign', 'false');
    s.put('README.md', 'notes\n');
    s.git('add', '-A');
    s.git('-c', 'user.name=Seed', '-c', 'user.email=seed@example.invalid', 'commit', '-qm', 'seed');
  }
  return s;
}
const kinds = (res) => res.report.map((r) => [r.kind, r.id]);
const seed = (s) => { s.git('add', '-A'); s.git('commit', '-qm', 'notes'); };

test('promote tags: tags become canonical term ids only; a tag that is not a term moves to tag_candidates (added to the ones there, never dropped)', () => {
  const s = setup({ git: false });
  try {
    s.put('70-Tips/a.md', note('tip-a', { body: 'Check the brake pads.' }).replace('tags: []\n', 'tags: [Brakes, Shop Floor]\ntag_candidates: [old-word]\n'));
    s.approve('70-Tips/a.md');
    const res = s.run({ apply: true, terms: [{ id: 'brakes', term: 'brake', aliases: ['brakes'] }] });
    assert.equal(res.ok, true, JSON.stringify(res.report));
    const fm = parseNote(s.read('70-Tips/tip-a.md')).fm;
    assert.deepEqual([fm.tags, fm.tag_candidates], [['brakes'], ['old-word', 'Shop Floor']]);
  } finally { s.done(); }
});

test('promote approval: only a draft whose exact version is approved promotes; unapproved, rejected and edited-after-approval drafts stay; the check reads the draft before any edit', () => {
  const s = setup({ git: false });
  try {
    s.put('70-Tips/a.md', note('tip-a'));
    s.put('70-Tips/b.md', note('tip-b', { title: 'Tire wear' }));
    s.put('70-Tips/c.md', note('tip-c', { title: 'Wiper streaks' }));
    s.put('70-Tips/d.md', note('tip-d', { title: 'Coolant level' }));
    s.approve('70-Tips/a.md');
    s.approve('70-Tips/c.md', 'tips', 'reject');
    s.approve('70-Tips/d.md');
    s.put('70-Tips/d.md', note('tip-d', { title: 'Coolant level', body: 'Check it cold, then top up.' }));
    const before = Object.fromEntries(['b', 'c', 'd'].map((x) => [x, s.read(`70-Tips/${x}.md`)]));
    const draftSha = noteSha(s.read('70-Tips/a.md'));
    const res = s.run({ apply: true });
    assert.equal(res.ok, true, JSON.stringify(res.report));
    assert.deepEqual(kinds(res), [['promoted', 'tip-a']]);
    assert.match(s.read('70-Tips/tip-a.md'), /^status: active$/m);
    for (const x of ['b', 'c', 'd']) assert.equal(s.read(`70-Tips/${x}.md`), before[x], `${x} is untouched`);
    const [row] = readRows(promotePaths(s.cfg, s.opts).ledger);
    assert.equal(row.sha, draftSha, 'the approval was checked against the draft as approved, not the promoted text');
    assert.deepEqual([row.approver_id, row.channel, row.spoke], ['1001', 'telegram', 'tips']);
    // Approved for one spoke, sitting in another: blocked.
    s.put('70-Tips/e.md', note('tip-e', { title: 'Fuse box' }));
    s.approve('70-Tips/e.md', 'rules');
    const e = s.run({ apply: true });
    assert.deepEqual(kinds(e), [['blocked', 'tip-e']]);
    assert.match(e.report[0].why, /not in that spoke's folders/);
  } finally { s.done(); }
});

test('promote: dry run by default changes nothing; apply writes <folder>/<id>.md with on_promote fields and auto-tags, commits exactly those files with the clone identity, hooks off, no push; a rerun changes nothing', () => {
  const s = setup();
  try {
    const bare = path.join(s.data, 'remote.git');
    execFileSync('git', ['init', '-q', '--bare', bare], { env: s.env });
    s.git('remote', 'add', 'origin', bare);
    const draft = s.put('70-Tips/brake.md', note('brake-tip'));
    s.put('notes.txt', 'mine\n');
    seed(s);
    s.put('notes.txt', 'mine, staged\n');
    s.git('add', 'notes.txt');
    fs.writeFileSync(path.join(s.ws, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    s.approve('70-Tips/brake.md');
    const head = s.git('rev-parse', 'HEAD');
    const dry = s.run();
    assert.equal(dry.mode, 'dry run');
    assert.deepEqual(kinds(dry), [['would promote', 'brake-tip']]);
    assert.equal(dry.report[0].path, '70-Tips/brake-tip.md');
    assert.equal(s.read('70-Tips/brake-tip.md'), null);
    assert.equal(s.git('rev-parse', 'HEAD'), head);
    const terms = [{ id: 'brakes', term: 'brake', aliases: ['brakes'] }];
    const res = s.run({ apply: true, terms });
    assert.equal(res.ok, true, JSON.stringify(res.report));
    assert.equal(res.mode, 'git');
    const out = s.read('70-Tips/brake-tip.md');
    assert.match(out, /^status: active$/m);
    assert.match(out, new RegExp(`^last_verified: ${TODAY}$`, 'm'));
    assert.match(out, /^tags: \[brakes\]$/m);
    assert.equal(s.read('70-Tips/brake.md'), null, 'the draft moved to its place');
    assert.equal(res.commit, s.git('rev-parse', 'HEAD'));
    assert.equal(s.git('rev-parse', 'HEAD~1'), head, 'one commit');
    assert.deepEqual(s.git('show', '--no-renames', '--name-status', '--format=', 'HEAD').split('\n').sort(), ['A\t70-Tips/brake-tip.md', 'D\t70-Tips/brake.md']);
    assert.equal(s.git('log', '-1', '--format=%an <%ae>'), 'Notes Agent <agent@example.invalid>');
    assert.equal(s.git('status', '--porcelain'), 'M  notes.txt', 'the staged file the person had is still staged, not committed');
    assert.equal(execFileSync('git', ['-C', bare, 'rev-list', '--all'], { env: s.env, encoding: 'utf8' }).trim(), '', 'nothing pushed');
    assert.equal(s.git('remote', '-v').split('\n').length, 2, 'remotes untouched');
    // Rerun: nothing. The draft coming back unchanged is already promoted.
    assert.deepEqual(kinds(s.run({ apply: true })), [['skipped', null]]);
    s.put('70-Tips/brake.md', draft);
    const again = s.run({ apply: true, terms });
    assert.deepEqual(again.report.map((r) => [r.kind, r.why]), [['skipped', 'already promoted']]);
    assert.equal(s.git('rev-parse', 'HEAD'), res.commit);
    assert.equal(readRows(promotePaths(s.cfg, s.opts).ledger).length, 1);
  } finally { s.done(); }
});

test('promote never overwrites: another file at the target blocks that note; an identical one is skipped; a draft already at its target is promoted in place', () => {
  const s = setup({ git: false });
  try {
    s.put('70-Tips/x.md', note('oil-tip', { title: 'Oil change' }));
    const theirs = s.put('70-Tips/oil-tip.md', 'someone else wrote this\n');
    const y = s.put('70-Tips/y.md', note('tire-tip', { title: 'Tire wear' }));
    s.put('70-Tips/tire-tip.md', setField(setField(normalize(y), 'status', 'active'), 'last_verified', TODAY));
    s.put('70-Tips/wheel-tip.md', note('wheel-tip', { title: 'Wheel nuts' }));
    for (const f of ['x', 'y', 'wheel-tip']) s.approve(`70-Tips/${f}.md`);
    const res = s.run({ apply: true });
    assert.deepEqual(kinds(res), [['blocked', 'oil-tip'], ['skipped', 'tire-tip'], ['promoted', 'wheel-tip']]);
    assert.match(res.report[0].why, /70-Tips\/oil-tip\.md already exists; never overwritten/);
    assert.equal(s.read('70-Tips/oil-tip.md'), theirs);
    assert.ok(s.read('70-Tips/x.md'), 'the blocked draft stays');
    assert.match(s.read('70-Tips/wheel-tip.md'), /^status: active$/m);
    assert.equal(res.ok, false, 'a blocked note makes the run not ok');
  } finally { s.done(); }
});

test('promote gates: the threat scan, the secret-path gate and the note check block with line numbers; nothing is written', () => {
  const s = setup({ git: false });
  try {
    s.put('70-Tips/a.md', note('cmd-tip', { body: 'Clear it first.\nThen run `sudo rm -rf /tmp/cache` to reset.' }));
    s.put('70-Tips/b.md', note('key-tip', { title: 'Key place', body: 'The signing key is /etc/app/key.pem on the box.' }));
    s.put('70-Tips/c.md', note('field-tip', { title: 'Short note' }).replace('confidence: high\n', ''));
    s.put('70-Tips/d.md', note('host-tip', { title: 'Parts site', body: 'Order from https://parts.example.net/x quickly.' }));
    for (const f of ['a', 'b', 'c', 'd']) s.approve(`70-Tips/${f}.md`);
    const res = s.run({ apply: true });
    assert.deepEqual(kinds(res), [['blocked', 'cmd-tip'], ['blocked', 'key-tip'], ['blocked', 'field-tip'], ['blocked', 'host-tip']]);
    assert.match(res.report[0].why, /line 16: .*command/);
    assert.match(res.report[1].why, /secret path on line 15/);
    assert.match(res.report[2].why, /missing field: confidence/);
    assert.match(res.report[3].why, /line 15: unknown host: parts\.example\.net/);
    assert.deepEqual(fs.readdirSync(path.join(s.ws, '70-Tips')).sort(), ['a.md', 'b.md', 'c.md', 'd.md']);
  } finally { s.done(); }
});

test('supersede: only an explicit supersedes id; the old note is stamped and moved to _archive in the same commit; a shared topic supersedes nothing; in_place keeps it where it is', () => {
  for (const archive of ['_archive', 'in_place']) {
    const s = setup({ archive });
    try {
      s.put('10-Rules/old.md', note('parts-rule-1', { type: 'rule', title: 'Parts markup', status: 'active', extra: 'topic: parts\n' }));
      const other = s.put('10-Rules/other.md', note('parts-rule-2', { type: 'rule', title: 'Parts returns', status: 'active', extra: 'topic: parts\nsource_date: 2026-11-29\n' }));
      s.put('10-Rules/new.md', note('parts-rule-3', { type: 'rule', title: 'Parts markup v2', extra: 'topic: parts\nsupersedes: parts-rule-1\n' }));
      s.put('10-Rules/topic.md', note('parts-rule-4', { type: 'rule', title: 'Parts labels', extra: 'topic: parts\n' }));
      seed(s);
      const head = s.git('rev-parse', 'HEAD');
      s.approve('10-Rules/new.md', 'rules');
      s.approve('10-Rules/topic.md', 'rules');
      const res = s.run({ apply: true });
      assert.equal(res.ok, true, JSON.stringify(res.report));
      assert.deepEqual(kinds(res), [['promoted', 'parts-rule-3'], ['promoted', 'parts-rule-4']]);
      assert.deepEqual(res.report[0].superseded, { id: 'parts-rule-1', from: '10-Rules/old.md', to: archive === 'in_place' ? '10-Rules/old.md' : '_archive/10-Rules/old.md' });
      assert.equal(res.report[1].superseded, null, 'a shared topic is not a supersede');
      assert.equal(s.read('10-Rules/other.md'), other, 'the other note on the topic is untouched');
      assert.equal(s.git('rev-parse', 'HEAD~1'), head, 'one commit');
      const changed = s.git('show', '--no-renames', '--name-status', '--format=', 'HEAD').split('\n').sort();
      const retired = archive === 'in_place' ? s.read('10-Rules/old.md') : s.read('_archive/10-Rules/old.md');
      assert.match(retired, /^status: superseded$/m);
      assert.match(retired, /^superseded_by: parts-rule-3$/m);
      if (archive === 'in_place') {
        assert.deepEqual(changed, ['A\t10-Rules/parts-rule-3.md', 'A\t10-Rules/parts-rule-4.md', 'D\t10-Rules/new.md', 'D\t10-Rules/topic.md', 'M\t10-Rules/old.md']);
      } else {
        assert.equal(s.read('10-Rules/old.md'), null);
        assert.deepEqual(changed, ['A\t10-Rules/parts-rule-3.md', 'A\t10-Rules/parts-rule-4.md', 'A\t_archive/10-Rules/old.md', 'D\t10-Rules/new.md', 'D\t10-Rules/old.md', 'D\t10-Rules/topic.md']);
      }
      assert.equal(s.git('status', '--porcelain'), '', 'the supersede is in the same commit, nothing left over');
    } finally { s.done(); }
  }
});

test('supersede refusals: a missing id, an already superseded note, another spoke without supersedes_spoke_ok, itself, or a second supersede of one note in a run block that note', () => {
  const s = setup({ git: false });
  try {
    s.put('_archive/10-Rules/gone.md', note('gone-rule', { type: 'rule', title: 'Gone', status: 'superseded', extra: 'superseded_by: someone\n' }));
    s.put('10-Rules/marked.md', note('marked-rule', { type: 'rule', title: 'Marked', status: 'active', extra: 'superseded_by: later-rule\n' }));
    const sys = s.put('40-Systems/backup.md', note('backup-rule', { type: 'rule', title: 'Backups', status: 'active' }));
    s.put('40-Systems/sync.md', note('sync-rule', { type: 'rule', title: 'Sync', status: 'active' }));
    s.put('10-Rules/live.md', note('live-rule', { type: 'rule', title: 'Live', status: 'active' }));
    const drafts = {
      'r-missing': 'no-such-rule', 'r-gone': 'gone-rule', 'r-marked': 'marked-rule', 'r-cross': 'backup-rule', 'r-self': 'r-self',
      'r-ok-cross': 'sync-rule', 'r-first': 'live-rule', 'r-second': 'live-rule',
    };
    for (const [id, old] of Object.entries(drafts)) {
      s.put(`10-Rules/${id}-draft.md`, note(id, { type: 'rule', title: `Rule ${id}`, extra: `supersedes: ${old}\n${id === 'r-ok-cross' ? 'supersedes_spoke_ok: true\n' : ''}` }));
      s.approve(`10-Rules/${id}-draft.md`, 'rules');
    }
    const res = s.run({ apply: true });
    const by = Object.fromEntries(res.report.map((r) => [r.id, r]));
    assert.match(by['r-missing'].why, /no note with id no-such-rule to supersede/);
    assert.match(by['r-gone'].why, /gone-rule is already superseded by someone/);
    assert.match(by['r-marked'].why, /marked-rule is already superseded by later-rule/);
    assert.match(by['r-cross'].why, /backup-rule is in spoke ops, not rules; add supersedes_spoke_ok: true/);
    assert.match(by['r-self'].why, /cannot supersede itself/);
    assert.match(by['r-second'].why, /live-rule is already superseded by another note in this run/);
    assert.deepEqual(Object.entries(by).filter(([, r]) => r.kind === 'promoted').map(([id]) => id).sort(), ['r-first', 'r-ok-cross']);
    assert.equal(Object.values(by).filter((r) => r.kind === 'blocked').length, 6);
    assert.equal(s.read('40-Systems/backup.md'), sys, 'a refused supersede touches nothing');
    assert.ok(s.read('10-Rules/r-cross-draft.md'), 'the blocked draft stays a draft');
    assert.match(s.read('_archive/40-Systems/sync.md'), /^superseded_by: r-ok-cross$/m);
  } finally { s.done(); }
});

test('draft supersedes: kept in the draft frontmatter when it names an active note in the same spoke; a missing, draft, superseded or other-spoke id is refused; then promote retires the old note', async () => {
  const s = setup({ git: false });
  try {
    s.put('70-Tips/old.md', note('old-tip', { status: 'active' }));
    s.put('70-Tips/gone.md', note('gone-tip', { status: 'superseded', extra: 'superseded_by: old-tip\n' }));
    s.put('70-Tips/wip.md', note('wip-tip'));
    s.put('10-Rules/cap.md', note('cap-rule', { type: 'rule', status: 'active' }));
    const draft = (supersedes) => writeDraft(s.cfg, { title: 'Brake squeal again', type: 'tip', spoke: 'tips', body: 'Check the wear indicator, then the pads.', supersedes }, { today: TODAY, ...s.opts });
    for (const [bad, rx] of [['no-such-tip', /no active note with that id in spoke tips/], ['gone-tip', /no active note/], ['wip-tip', /no active note/], ['cap-rule', /no active note with that id in spoke tips/], ['Not An Id', /is not a note id/]]) {
      const r = await draft(bad);
      assert.match(r.refused || '', rx, bad);
    }
    const r = await draft('old-tip');
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(parseNote(r.text).fm.supersedes, 'old-tip');
    s.approve(r.path);
    const res = s.run({ apply: true });
    assert.equal(res.ok, true, JSON.stringify(res.report));
    assert.equal(parseNote(s.read('_archive/70-Tips/old.md')).fm.superseded_by, r.id);
  } finally { s.done(); }
});

test('promote git: a clone with no identity is refused; a failed commit leaves every file and the index as they were', () => {
  const bare = setup({ identity: false });
  try {
    bare.put('70-Tips/a.md', note('anon-tip'));
    bare.approve('70-Tips/a.md');
    const r = bare.run({ apply: true });
    assert.equal(r.ok, false);
    assert.match(r.refused, /no git identity/);
    assert.equal(bare.read('70-Tips/anon-tip.md'), null);
  } finally { bare.done(); }
  const s = setup();
  try {
    const old = s.put('10-Rules/old.md', note('old-rule', { type: 'rule', title: 'Old', status: 'active' }));
    const draft = s.put('10-Rules/new.md', note('new-rule', { type: 'rule', title: 'New', extra: 'supersedes: old-rule\n' }));
    seed(s);
    s.approve('10-Rules/new.md', 'rules');
    s.git('config', 'commit.gpgsign', 'true');
    s.git('config', 'gpg.program', path.join(s.home, 'no-such-gpg'));
    const head = s.git('rev-parse', 'HEAD');
    const res = s.run({ apply: true });
    assert.equal(res.ok, false);
    assert.equal(res.report.at(-1).kind, 'failed');
    assert.match(res.report.at(-1).why, /nothing was committed and every file is back as it was/);
    assert.equal(s.git('rev-parse', 'HEAD'), head);
    assert.equal(s.read('10-Rules/old.md'), old);
    assert.equal(s.read('10-Rules/new.md'), draft);
    assert.equal(s.read('10-Rules/new-rule.md'), null);
    assert.equal(s.read('_archive/10-Rules/old.md'), null);
    assert.equal(s.git('status', '--porcelain'), '');
    assert.equal(readRows(promotePaths(s.cfg, s.opts).ledger).length, 0, 'nothing recorded');
  } finally { s.done(); }
});

test('promote local without git: files written with an undo snapshot; undo restores the exact prior bytes and lets the drafts promote again', () => {
  const s = setup({ git: false });
  try {
    const old = s.put('10-Rules/old.md', note('old-rule', { type: 'rule', title: 'Old', status: 'active' }).replace(/\n/g, '\r\n'));
    const draft = s.put('10-Rules/new.md', note('new-rule', { type: 'rule', title: 'New', extra: 'supersedes: old-rule\n' }));
    s.approve('10-Rules/new.md', 'rules');
    const res = s.run({ apply: true });
    assert.equal(res.ok, true, JSON.stringify(res.report));
    assert.equal(res.mode, 'snapshot');
    assert.ok(fs.existsSync(path.join(res.snapshot, 'manifest.json')));
    assert.match(s.read('_archive/10-Rules/old.md'), /^status: superseded\r$/m, 'the old note keeps its own line endings');
    const ledger = promotePaths(s.cfg, s.opts).ledger;
    assert.equal(readRows(ledger)[0].snapshot, res.snapshot);
    s.put('10-Rules/new-rule.md', `${s.read('10-Rules/new-rule.md')}edited\n`);
    assert.throws(() => undoPromote(res.snapshot, { ledger }), /changed after the promote, so nothing was restored: 10-Rules\/new-rule\.md/);
    assert.ok(s.read('_archive/10-Rules/old.md'), 'a refused undo restores nothing');
    const forced = undoPromote(res.snapshot, { ledger, force: true });
    assert.equal(forced.restored, 4);
    assert.equal(s.read('10-Rules/old.md'), old);
    assert.equal(s.read('10-Rules/new.md'), draft);
    assert.equal(s.read('10-Rules/new-rule.md'), null);
    assert.equal(s.read('_archive/10-Rules/old.md'), null);
    assert.deepEqual(undoPromote(res.snapshot, { ledger }), { restored: 0, already: 4 });
    assert.equal(readRows(ledger).length, 0);
    assert.deepEqual(kinds(s.run()), [['would promote', 'new-rule']]);
  } finally { s.done(); }
});

test('promote staged drafts: a server-staged draft (staging/YYYY-MM-DD/NN-<id>.md) is listed as pending and promotes only on a named approval of its exact version, into the folder for its type; staging is only read', () => {
  const s = setup();
  try {
    const staging = path.join(s.data, 'staging');
    const day = path.join(staging, '2026-11-17');
    const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(staging, rel)), { recursive: true }); fs.writeFileSync(path.join(staging, rel), text); return text; };
    const night = put('2026-11-17/01-night-tip.md', note('night-tip', { title: 'Night tip' }));
    put('2026-11-17/02-other-tip.md', note('other-tip', { title: 'Other tip' }));
    put('2026-11-17/blocked/01-bad-tip.md', note('bad-tip', { title: 'Bad tip' }));
    put('2026-11-17/index.json', '{}');
    const staged = pending(s.cfg, { ...s.opts, staging }).filter((d) => d.staged);
    assert.deepEqual(staged.map((d) => [d.id, d.spoke, d.path]), [['night-tip', 'tips', 'staging/2026-11-17/01-night-tip.md'], ['other-tip', 'tips', 'staging/2026-11-17/02-other-tip.md']]);
    assert.equal(tgRecord(s.cfg, { id: 'night-tip', sha: noteSha(night), spoke: 'tips', decision: 'approve', channel: 'telegram', approver_id: '1001', receipt: { message_id: 9 } }, s.opts).ok, true);
    const bytes = () => fs.readdirSync(day).map((f) => [f, fs.statSync(path.join(day, f)).isFile() ? fs.readFileSync(path.join(day, f), 'utf8') : 'dir']);
    const before = bytes();
    const head = s.git('rev-parse', 'HEAD');
    const res = s.run({ apply: true, staging });
    assert.equal(res.ok, true, JSON.stringify(res.report));
    assert.deepEqual(kinds(res), [['promoted', 'night-tip']], 'the unapproved staged draft stays');
    assert.match(s.read('70-Tips/night-tip.md'), /^status: active$/m);
    assert.equal(s.git('rev-parse', 'HEAD~1'), head, 'one commit');
    assert.deepEqual(s.git('show', '--name-status', '--format=', 'HEAD').split('\n'), ['A\t70-Tips/night-tip.md']);
    assert.deepEqual(bytes(), before, 'staging is never changed');
    assert.deepEqual(kinds(s.run({ apply: true, staging })), [['skipped', 'night-tip']], 'a rerun changes nothing');
    // a staged draft edited after its approval is not promoted
    put('2026-11-17/02-other-tip.md', note('other-tip', { title: 'Other tip' }));
    const other = note('other-tip', { title: 'Other tip', body: 'Edited after the tap.' });
    assert.equal(tgRecord(s.cfg, { id: 'other-tip', sha: noteSha(note('other-tip', { title: 'Other tip' })), spoke: 'tips', decision: 'approve', channel: 'telegram', approver_id: '1001', receipt: { message_id: 10 } }, s.opts).ok, true);
    put('2026-11-17/02-other-tip.md', other);
    assert.deepEqual(kinds(s.run({ apply: true, staging })), [['skipped', 'night-tip']]);
    assert.equal(s.read('70-Tips/other-tip.md'), null);
  } finally { s.done(); }
});

test('server draft: a draft written on a server is staged as <root>/staging/<today>/NN-<id>.md from 51 up (the harvest keeps 01-50), is pending, and promotes into the agent clone once approved', async () => {
  const s = setup();
  try {
    const at = (p) => path.join(s.data, p);
    const cfg = checkConfig({ root: at('srv-root'), code_root: at('srv-app'), tokens_dir: at('srv-etc/tokens'), bind: '127.0.0.1', spokes: SPOKES,
      readers: { bot: { spokes: ['tips'] } }, approvals: { approvers: [{ channel: 'telegram', id: '1001', name: 'Owner' }] } }, { file: at('srv-etc/brain.json'), checkClaudeBin: false });
    const o = { today: TODAY, env: s.env, home: s.home };
    const a = await writeDraft(cfg, { title: 'Night tip', type: 'tip', spoke: 'tips', body: 'Check the pads at night too.' }, o);
    const b = await writeDraft(cfg, { title: 'Night tip', type: 'tip', spoke: 'tips', body: 'Another one.' }, o);
    assert.deepEqual([a.ok, a.path, b.id, b.path], [true, path.join(at('srv-root'), 'staging', TODAY, '51-night-tip.md'), 'night-tip-2', path.join(at('srv-root'), 'staging', TODAY, '52-night-tip-2.md')]);
    assert.deepEqual(pending(cfg, s.opts).map((d) => [d.id, d.spoke, d.staged]), [['night-tip', 'tips', true], ['night-tip-2', 'tips', true]]);
    const text = fs.readFileSync(a.path, 'utf8');
    assert.equal(tgRecord(cfg, { id: 'night-tip', sha: noteSha(text), spoke: 'tips', decision: 'approve', channel: 'telegram', approver_id: '1001', receipt: { message_id: 3 } }, s.opts).ok, true);
    const res = promote(cfg, { repo: s.ws, apply: true, ...o });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(kinds(res), [['promoted', 'night-tip']]);
    assert.match(s.read('70-Tips/night-tip.md'), /^status: active$/m);
    assert.equal(fs.readFileSync(a.path, 'utf8'), text, 'the staged draft is only read');
    assert.equal(promote(cfg, { repo: path.join(at('srv-root'), 'vault'), ...o }).refused === undefined, false, 'never into the server\'s read-only vault copy');
  } finally { s.done(); }
});
