// 0.2.5 (EGM S1 to S4, D11): who may approve when nobody listed can answer at this computer. An install that names nobody
// (a config from before 0.2.3), and one whose workspace moved to a computer with another user name. One card, answered by
// the person at this computer, adds them; it never takes anyone off, and nothing else opens that way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cliWs } from './helpers.mjs';
import * as approvals from '../../core/approvals.mjs'; // whole, so each test can also be run against 0.2.4, which lacks some of these
import { proposeChange } from '../../core/spoke.mjs';

const ME = os.userInfo().username;
const OLD_PC = { channel: 'chat', id: `${ME}-oldpc`, name: 'Dana' };
const HERE = (name = 'Dana') => ({ channel: 'chat', id: ME, name });
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const propose = (w, key, value) => w.cli(['config', 'propose', key, typeof value === 'string' ? value : JSON.stringify(value), '--json']);
const addPane = (w, key = 'K') => w.cli(['approvals', 'add-pane', '--session', 'wsse-pane', '--name', 'Dana', '--json'], sha(key));
// A later card, answered in the chat by the person at this computer: a setting, then a note.
function canApprove(w) {
  const r = propose(w, 'guard.mode', 'strict');
  assert.match(w.answer(r.json.ask), /recorded: approve cfg-/, 'a later setting card');
  assert.equal(w.raw().guard.mode, 'strict');
  w.draft('refund-rule');
  const s = w.cli(['approvals', 'send', '--channel', 'chat', '--id', 'refund-rule', '--json']);
  assert.match(w.answer(s.json[0].ask), /recorded: approve refund-rule .* by /, 'a note');
}
// The command a message gives, run as Claude would (the name filled in).
const runNamed = (w, text, name = 'Dana') => {
  const m = /config propose approvals\.approvers '((?:[^']|'\\'')*)'/.exec(text);
  assert.ok(m, `the message names the command: ${text}`);
  return propose(w, 'approvals.approvers', m[1].replaceAll("'\\''", "'").replace('THEIR NAME', name));
};
// Telegram through the client's own bot (the bridge files), so an answer there needs no network.
function withBridge(approvers) {
  const w = cliWs({ approvers });
  const f = (n) => path.join(w.tmp, n);
  const raw = w.raw();
  raw.approvals.telegram = { mode: 'bridge', outbox_file: f('outbox.jsonl'), sent_file: f('sent.jsonl'), taps_file: f('taps.jsonl') };
  fs.writeFileSync(w.file, JSON.stringify(raw));
  w.outbox = () => { try { return fs.readFileSync(f('outbox.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
  w.tap = (card, tapper, decision = 'approve') => {
    fs.appendFileSync(f('sent.jsonl'), `${JSON.stringify({ nonce: card.nonce, message_id: 7, chat_id: '-1' })}\n`);
    fs.appendFileSync(f('taps.jsonl'), `${JSON.stringify({ id: card.id, sha: card.sha, spoke: card.spoke, decision, tapper_id: tapper, tapper_name: 'x', message_id: 7, chat_id: '-1', nonce: card.nonce })}\n`);
    return w.cli(['approvals', 'pull', '--channel', 'telegram', '--json']);
  };
  return w;
}

// ---------- S1: after the owner's one yes, that person can answer the next card ----------
for (const [what, channels, value, chatOn] of [
  ['approvals.channels without chat', ['telegram'], [HERE()], true],
  ['a card naming only a Telegram person', undefined, [{ channel: 'telegram', id: '1001', name: 'Dana' }], false],
  ['both', ['telegram'], [{ channel: 'telegram', id: '1001', name: 'Dana' }], true],
]) {
  test(`S1: naming the first approver leaves that person able to answer the next card: ${what}`, () => {
    const w = cliWs({ approvers: [], ...(channels ? { channels } : {}) });
    try {
      const r = propose(w, 'approvals.approvers', value);
      assert.match(r.json.show, new RegExp(`Approving lets whoever uses this computer's login \\(${ME}\\) approve here, recorded as “Dana”\\.`), 'the card says whose clicks count (S3)');
      assert.equal(/turns on answering in the chat/.test(r.json.show), chatOn);
      assert.match(w.answer(r.json.ask), /recorded: approve cfg-.* by Dana/);
      const a = w.raw().approvals;
      assert.ok(a.approvers.some((x) => x.channel === 'chat' && x.id === ME));
      for (const v of value) assert.ok(a.approvers.some((x) => x.channel === v.channel && x.id === v.id), 'and whoever the card named');
      assert.deepEqual(a.channels, channels ? ['telegram', 'chat'] : undefined);
      canApprove(w);
    } finally { w.done(); }
  });
}
test('S1: the pane card, on an install that limits its channels to Telegram, leaves the person able to answer in the chat', () => {
  const w = cliWs({ approvers: [], channels: ['telegram'] });
  try {
    assert.match(w.answer(addPane(w).json.ask), /recorded: approve pane-/);
    assert.deepEqual(w.raw().approvals, { approvers: [HERE(), { channel: 'pane', id: ME, name: 'Dana' }], channels: ['telegram', 'chat', 'pane'] });
    canApprove(w);
  } finally { w.done(); }
});

// ---------- S2: session start never sends the owner to a card that cannot be applied ----------
test('S2: a waiting "who approves" card is offered only while it can be applied; after another change it is closed and a fresh one is proposed with the same name', () => {
  const w = cliWs(undefined);
  try {
    const r = runNamed(w, w.start(), 'Dana');
    assert.match(w.start(), new RegExp(`approvals send --channel chat --id ${r.json.change} `), 'unchanged config: the same card');
    assert.equal(w.cli(['config', 'set', 'jev.offer', 'false']).code, 0);
    const later = w.start();
    assert.ok(!later.includes(r.json.change), 'the dead card is not offered');
    assert.ok(approvals.closedOwnerItems(w.cfg(), w.opts).some((x) => x.id === r.json.change && x.stale), 'it is closed');
    assert.ok(!/THEIR NAME/.test(later) && /"name":"Dana"/.test(later), 'the name the owner gave is kept');
    const fresh = runNamed(w, later);
    assert.match(w.answer(fresh.json.ask), /recorded: approve cfg-/);
    assert.deepEqual(w.raw().approvals.approvers, [HERE()]);
    assert.match(w.answer(r.json.ask), /did not record/, 'the old question records nothing');
    canApprove(w);
  } finally { w.done(); }
});

// ---------- S3: whose clicks count ----------
test('S3: the card, its question, session start (first time and later) and check say that whoever uses this computer\'s login approves', () => {
  const w = cliWs(undefined);
  try {
    const says = new RegExp(`[Ww]hoever uses this computer's login[ ,(]+${ME}`);
    const check = () => w.cli(['check', '--json']).json.lines.find((l) => /nobody may approve/.test(l));
    assert.match(w.start(), says); assert.match(check(), says);
    const r = runNamed(w, w.start(), 'Sam');
    assert.match(r.json.show, says); assert.match(r.json.ask.questions[0].question, says); assert.match(w.start(), says);
  } finally { w.done(); }
});

// ---------- S4: the stuck states are said, and nothing advises what is refused ----------
test('S4: check and session start flag an install where nobody at this computer can answer; a refusal no longer advises "anyone may approve"', () => {
  const w = cliWs({ approvers: [OLD_PC] });
  try {
    const c = w.cli(['check', '--json']);
    const line = c.json.lines.find((l) => /nobody at this computer can approve/.test(l));
    assert.ok(line && c.code !== 0 && c.json.ok === false, c.out);
    assert.match(line, new RegExp(`Dana \\(chat, ${ME}-oldpc\\) may.*its login is ${ME}`));
    assert.match(w.start(), /none of them can answer from this computer/);
    const no = w.answer(propose(w, 'approvals.allow_any', 'true').json.ask);
    assert.match(no, /did not record an answer: chat user .* is not an approver/);
    assert.ok(!/allow_any/.test(no.split('did not record')[1]), no);
    assert.equal(w.raw().approvals.allow_any, undefined);
  } finally { w.done(); }
});
test('S4: with nobody named at all, the refusal does not advise allow_any either', () => {
  const w = cliWs(undefined);
  try {
    const no = w.answer(propose(w, 'approvals.allow_any', 'true').json.ask);
    assert.ok(/did not record/.test(no) && !/allow_any/.test(no), no);
  } finally { w.done(); }
});

// ---------- D11: a new computer with another user name ----------
test('D11: on a new computer the owner answers one card and can approve again; it adds this computer and keeps the old one', () => {
  const w = cliWs({ approvers: [OLD_PC] });
  try {
    w.draft('tip-a');
    const early = w.cli(['approvals', 'send', '--channel', 'chat', '--id', 'tip-a', '--json']).json[0];
    assert.match(w.answer(early.ask), /did not record an answer: .*Nobody can answer that at this computer yet/, 'a note is refused until then');
    const first = w.start();
    assert.match(first, /Ask once/);
    assert.ok(!/THEIR NAME/.test(first), 'one name on the list: it is filled in');
    const r = runNamed(w, first);
    assert.match(r.json.show, new RegExp(`Who may approve now: “Dana” \\(chat, ${ME}-oldpc\\)\\. None of them can answer from this computer\\.`));
    assert.match(r.json.show, /Nobody is taken off\. Only the owner of this brain should approve this\./);
    assert.match(r.json.ask.questions[0].question, /^Are you “Dana”, the owner of this brain\? /);
    assert.match(w.answer(r.json.ask), /recorded: approve cfg-.* by Dana/);
    assert.deepEqual(w.raw().approvals.approvers, [OLD_PC, HERE()]);
    canApprove(w);
    assert.ok(!/approve/.test(w.start().split('say so.')[1] ?? ''), 'session start says nothing more');
    assert.ok(!w.cli(['check', '--json']).json.lines.some((l) => /nobody/.test(l)));
  } finally { w.done(); }
});

test('D11: it adds, never replaces: a proposal that leaves the old name out, or slips someone else in, still makes the card that keeps everyone and adds only this user', () => {
  const w = cliWs({ approvers: [OLD_PC, { channel: 'github', id: 'dana-gh', name: 'Dana' }] });
  try {
    const r = propose(w, 'approvals.approvers', [HERE('Dana'), { channel: 'telegram', id: '6666', name: 'Someone' }]);
    assert.ok(!r.json.show.includes('6666'));
    w.answer(r.json.ask);
    assert.deepEqual(w.raw().approvals.approvers, [OLD_PC, { channel: 'github', id: 'dana-gh', name: 'Dana' }, HERE()]);
  } finally { w.done(); }
});

test('D11: a card made any other way that takes someone off, or adds someone else, is not one the person here may answer', () => {
  const w = cliWs({ approvers: [OLD_PC] });
  try {
    const found = { file: w.file, mode: 'local', workspace: w.ws };
    const first = { open: 'here', user: ME, name: 'Dana', now: ['Dana'] };
    const mk = (value, f = first) => approvals.openOwnerItem(w.cfg(), { ...proposeChange(found, 'approvals.approvers', value), ...(f ? { first: f } : {}) }, w.opts);
    const may = (it) => approvals.mayAnswerFirst(w.cfg(), it, w.opts);
    assert.equal(may(mk([OLD_PC, HERE()])), true);
    assert.equal(may(mk([HERE()])), false, 'takes the old name off');
    assert.equal(may(mk([OLD_PC, HERE(), { channel: 'telegram', id: '6666', name: 'X' }])), false, 'adds someone else');
    assert.equal(may(mk([OLD_PC, { channel: 'telegram', id: '6666', name: 'X' }])), false, 'does not add this user');
    assert.equal(may(mk([OLD_PC, HERE()], null)), false, 'its card does not say what it is');
    assert.equal(may(approvals.openOwnerItem(w.cfg(), { ...proposeChange(found, 'approvals.allow_any', true), first }, w.opts)), false, 'another setting');
  } finally { w.done(); }
});

test('D11: the pane\'s own card works on a new computer: one answer adds the pane and the person, and the pane approves a note', () => {
  const w = cliWs({ approvers: [OLD_PC] });
  try {
    w.draft('tip-a');
    const a = addPane(w);
    assert.equal(a.code, 0, a.out);
    assert.match(a.json.show, /None of them can answer from this computer\./);
    assert.match(a.json.ask.questions[0].question, /^Are you the owner of this brain\? /);
    assert.match(w.answer(a.json.ask), /recorded: approve pane-/);
    assert.deepEqual(w.raw().approvals.approvers, [OLD_PC, HERE(), { channel: 'pane', id: ME, name: 'Dana' }]);
    assert.equal(addPane(w).json.registered, true);
    const n = w.cli(['approvals', 'open', '--channel', 'pane', '--json']).json.items[0].nonce;
    assert.equal(w.cli(['approvals', 'decide', n, 'approve', '--session', 'wsse-pane', '--json'], 'K').code, 0);
    canApprove(w);
  } finally { w.done(); }
});

test('D11: a pane listed for this user, with no key on this computer, does not count as someone who can answer', () => {
  const w = cliWs({ approvers: [{ channel: 'pane', id: ME, name: 'Dana' }] });
  try {
    assert.equal(approvals.whoAnswers(w.cfg(), w.opts).open, 'here');
    assert.match(w.answer(addPane(w).json.ask), /recorded: approve pane-/);
    assert.equal(approvals.whoAnswers(w.cfg(), w.opts).open, null);
  } finally { w.done(); }
});

test('D11: it does not open while someone on the list can answer in Telegram: the card goes to them, and their yes adds this computer', () => {
  const TG = { channel: 'telegram', id: '1001', name: 'Dana' };
  const w = withBridge([OLD_PC, TG]);
  try {
    assert.match(w.start(), /Dana answers in Telegram/);
    assert.ok(w.cli(['check', '--json']).json.lines.some((l) => /nobody at this computer can answer; Dana \(telegram, 1001\) answers in Telegram/.test(l)));
    const pane = addPane(w);
    assert.deepEqual([pane.code, pane.json.ok], [1, false], 'the pane card stays refused here');
    const r = propose(w, 'approvals.approvers', [OLD_PC, TG, HERE()]);
    assert.equal(r.json.ask, undefined, 'no question for the person here');
    const [card] = w.outbox();
    assert.equal(card.id, r.json.change);
    assert.ok(card.text.includes(`"id":"${ME}"`), 'the whole change is on the card');
    const stranger = w.tap(card, '2002');
    assert.equal(stranger.json.decisions[0].ok, false, 'a tapper who is not on the list changes nothing');
    assert.equal(w.raw().approvals.approvers.length, 2);
    const yes = w.tap(card, '1001');
    assert.equal(yes.json.decisions.at(-1).ok, true, yes.out);
    assert.deepEqual(w.raw().approvals.approvers, [OLD_PC, TG, HERE()]);
    canApprove(w);
  } finally { w.done(); }
});

test('D11: Claude cannot open it: an environment variable does not change who is here, and only a person\'s own answer counts', () => {
  const w = cliWs({ approvers: [OLD_PC] });
  try {
    const fake = { USERNAME: `${ME}-oldpc`, USER: `${ME}-oldpc`, LOGNAME: `${ME}-oldpc`, LNAME: `${ME}-oldpc` };
    const c = w.cli(['check', '--json'], '', fake);
    assert.ok(c.json.lines.some((l) => l.includes(`its login is ${ME})`)), 'the login comes from the system');
    w.draft('tip-a');
    const note = w.cli(['approvals', 'send', '--channel', 'chat', '--id', 'tip-a', '--json'], '', fake).json[0];
    assert.match(w.answer(note.ask, 'Approve', fake), /did not record/, 'nor does it let an answer count as the old computer\'s user');
    const r = propose(w, 'approvals.approvers', [HERE()]);
    // an answer Claude filled in itself (in the tool input) is not a person's answer
    const out = w.answer({ ...r.json.ask, answers: { [r.json.ask.questions[0].question]: 'Approve' } }, '');
    assert.match(out, /did not record/);
    assert.deepEqual(w.raw().approvals.approvers, [OLD_PC]);
  } finally { w.done(); }
});

test('D11: a no is remembered: session start does not ask again, check keeps saying nobody here can approve, and nothing was changed', () => {
  const w = cliWs({ approvers: [OLD_PC] });
  try {
    const r = runNamed(w, w.start());
    const waiting = w.start();
    assert.ok(!/Ask once/.test(waiting) && waiting.includes(r.json.change), 'not answered yet: the same card, a short line');
    assert.match(w.answer(r.json.ask, 'Reject'), /recorded: reject cfg-/);
    assert.ok(!/approve/.test(w.start().split('say so.')[1] ?? ''), 'not asked again');
    const line = w.cli(['check', '--json']).json.lines.find((l) => /nobody at this computer can approve/.test(l));
    assert.match(line, /was asked and said no/);
    assert.deepEqual(w.raw().approvals.approvers, [OLD_PC]);
    // the owner can still come back to it: the command check gives makes a new card
    assert.match(w.answer(runNamed(w, line).json.ask), /recorded: approve cfg-/);
    canApprove(w);
  } finally { w.done(); }
});

test('D11: names with an apostrophe survive the command Claude runs in Bash', () => {
  const w = cliWs({ approvers: [{ ...OLD_PC, name: "Dana's Garage" }] });
  try {
    const r = runNamed(w, w.start());
    assert.match(w.answer(r.json.ask), /by Dana's Garage/);
    assert.deepEqual(w.raw().approvals.approvers.map((a) => a.name), ["Dana's Garage", "Dana's Garage"]);
  } finally { w.done(); }
});
