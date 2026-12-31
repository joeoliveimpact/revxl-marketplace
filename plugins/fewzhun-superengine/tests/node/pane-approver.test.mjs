// 0.2.5 (EGM S18, S3, nit 3): the card that lets the pane's buttons approve. What it says, two of them waiting at once,
// and a key file an older pane left behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cliWs } from './helpers.mjs';
import { approvalPaths } from '../../core/approvals.mjs';

const ME = os.userInfo().username;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const OWNER = { approvers: [{ channel: 'chat', id: ME, name: 'Dana Owner' }] };
const add = (w, key, more = ['--name', 'Sam']) => w.cli(['approvals', 'add-pane', '--session', 'wsse-pane', ...more, '--json'], sha(key));
const press = (w, key, id) => { const open = w.cli(['approvals', 'open', '--channel', 'pane', '--json']).json.items.find((x) => x.id === id); return w.cli(['approvals', 'decide', open.nonce, 'approve', '--session', 'wsse-pane', '--json'], key); };

test('the pane card says it does not run out, whose clicks count, and what Reject leaves as it was', () => {
  const w = cliWs(OWNER);
  try {
    const a = add(w, 'K').json;
    assert.match(a.show, /It does not run out: it holds until the owner approves a setting change that takes this person off as a pane approver\. Then a yes given in the pane that was not moved in yet stops counting; notes and rules already moved in stay until they are retired or replaced\./);
    assert.match(a.show, /as “Sam”, for whoever uses this computer's login\./);
    assert.match(a.show, /Rejecting adds nothing\. A pane that was approved here before keeps working\./);
    const q = a.ask.questions[0];
    assert.match(q.question, /for whoever uses this computer's login .*It does not run out\. \[fz:/);
    assert.deepEqual(q.options.map((o) => o.description), ["The pane's buttons record decisions as this person, until it is taken back", 'Nothing is added; a pane approved here before keeps working']);
  } finally { w.done(); }
});

test('Reject does what the card says: the pane approved before keeps working, the new key does not', () => {
  const w = cliWs(OWNER);
  try {
    w.draft('tip-a'); w.draft('tip-b');
    w.answer(add(w, 'K1').json.ask);
    assert.match(w.answer(add(w, 'K2').json.ask, 'Reject'), /recorded: reject pane-/);
    assert.equal(press(w, 'K2', 'tip-a').code, 1);
    assert.equal(press(w, 'K1', 'tip-a').code, 0);
  } finally { w.done(); }
});

for (const order of [['old', 'new'], ['new', 'old']]) {
  test(`two pane cards waiting at once, approved ${order.join(' then ')}: the newest key works`, () => {
    const w = cliWs(OWNER);
    try {
      w.draft('tip-a'); w.draft('tip-b');
      const cards = { old: add(w, 'OLD').json, new: add(w, 'NEW').json };
      assert.notEqual(cards.old.change, cards.new.change);
      for (const k of order) assert.match(w.answer(cards[k].ask), /recorded: approve pane-/, k);
      const r = press(w, 'NEW', 'tip-a');
      assert.equal(r.code, 0, r.out);
      assert.equal(press(w, 'OLD', 'tip-b').code, 1, 'the older key is replaced');
      assert.equal(add(w, 'NEW').json.registered, true);
    } finally { w.done(); }
  });
}

test('a single-use key file left over from 0.2.3 does not block an approved pane, and still works once for its own key', () => {
  const w = cliWs({ approvers: [...OWNER.approvers, { channel: 'pane', id: ME, name: 'Dana Owner' }] });
  try {
    w.draft('tip-a'); w.draft('tip-b'); w.draft('tip-c');
    w.answer(add(w, 'K').json.ask);
    const dir = approvalPaths(w.cfg(), w.opts).paneKeys;
    fs.writeFileSync(path.join(dir, 'wsse-pane.sha256'), sha('LEFTOVER'));
    const r = press(w, 'K', 'tip-a');
    assert.equal(r.code, 0, r.out);
    assert.equal(press(w, 'WRONG', 'tip-b').code, 1);
    assert.equal(press(w, 'LEFTOVER', 'tip-b').code, 0);
    assert.equal(press(w, 'LEFTOVER', 'tip-c').code, 1, 'once');
    assert.equal(press(w, 'K', 'tip-c').code, 0, 'the approved key goes on working');
  } finally { w.done(); }
});

test('a pane added without --name records the name the owner is listed under, not the computer login', () => {
  const w = cliWs(OWNER);
  try {
    assert.match(add(w, 'K', []).json.show, /^person: Dana Owner \(this computer's user /m);
  } finally { w.done(); }
});
