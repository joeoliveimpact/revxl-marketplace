// 0.2.5 review of 12.24.26, group C: an owner who was locked out, or whose yes or no was lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { approvalsInstall, cliWs } from './helpers.mjs';
import * as approvals from '../../core/approvals.mjs';
import { applyChange, proposeChange } from '../../core/spoke.mjs';
import * as chat from '../../adapters/chat.mjs';
import * as telegram from '../../adapters/telegram.mjs';

const ME = os.userInfo().username;
const HERE = { channel: 'chat', id: ME, name: 'Dana' };
const PANE = { channel: 'pane', id: ME, name: 'Dana' };
const PHONE = { channel: 'telegram', id: '1001', name: 'Dana' };
const OLD_PC = { channel: 'chat', id: `${ME}-oldpc`, name: 'Dana' };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const propose = (w, key, value) => w.cli(['config', 'propose', key, typeof value === 'string' ? value : JSON.stringify(value), '--json']);
const setApprovals = (w, a) => { const r = w.raw(); r.approvals = { ...r.approvals, ...a }; fs.writeFileSync(w.file, JSON.stringify(r)); };
const paneKeys = (w, name) => { const d = approvals.approvalPaths(w.cfg(), w.opts).paneKeys; fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, name), `${sha('K')}\n`); };
const commandIn = (t) => { const m = /config propose approvals\.approvers '((?:[^']|'\\'')*)'/.exec(t); assert.ok(m, t); return m[1].replaceAll("'\\''", "'").replace('THEIR NAME', 'Dana'); };
const items = (w) => approvals.ownerItems(w.cfg(), w.opts);
// Telegram by the bridge files of the client's own bot.
function bridged(approvers, extra = {}) {
  const w = cliWs({ approvers, ...extra }); const f = (n) => path.join(w.tmp, 'bot', n);
  fs.mkdirSync(path.join(w.tmp, 'bot'));
  setApprovals(w, { telegram: { mode: 'bridge', outbox_file: f('outbox.jsonl'), sent_file: f('sent.jsonl'), taps_file: f('taps.jsonl') } });
  w.outbox = () => { try { return fs.readFileSync(f('outbox.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
  w.tap = (card, decision = 'approve') => {
    fs.appendFileSync(f('sent.jsonl'), `${JSON.stringify({ nonce: card.nonce, message_id: 7, chat_id: '-1' })}\n`);
    fs.appendFileSync(f('taps.jsonl'), `${JSON.stringify({ id: card.id, sha: card.sha, spoke: card.spoke, decision, tapper_id: '1001', tapper_name: 'x', message_id: 7, chat_id: '-1', nonce: card.nonce })}\n`);
    return w.cli(['approvals', 'pull', '--channel', 'telegram', '--json']);
  };
  return w;
}

// ---------- C1 ----------
for (const channels of [['telegram'], ['github'], ['pane']]) {
  test(`C1: the owner is on the list for the chat, and approvals.channels (${channels}) leaves the chat out: one yes fixes it, also when the card is asked again later`, () => {
    const w = cliWs({ approvers: [HERE], channels });
    try {
      const r = propose(w, 'approvals.approvers', commandIn(w.cli(['check']).out));
      assert.deepEqual(items(w)[0].value, [HERE], 'nobody twice on the list');
      const start = w.start();
      assert.match(start, new RegExp(`approvals send --channel chat --id ${r.json.change}`), 'the next session asks the card that waits');
      const again = w.cli(['approvals', 'send', '--channel', 'chat', '--id', r.json.change, '--json']);
      assert.equal(again.code, 0, again.out + again.err);
      assert.match(w.answer(again.json[0].ask), /recorded: approve cfg-/);
      assert.deepEqual([w.raw().approvals.approvers, w.raw().approvals.channels], [[HERE], [...channels, 'chat']]);
      assert.match(w.answer(propose(w, 'guard.mode', 'strict').json.ask), /recorded: approve cfg-/);
    } finally { w.done(); }
  });
}
test('C1: with the chat left out, nothing but the card that adds this person can be asked there', () => {
  const w = cliWs({ approvers: [HERE], channels: ['telegram'] });
  try {
    w.draft('refund-rule');
    const r = w.cli(['approvals', 'send', '--channel', 'chat', '--id', 'refund-rule']);
    assert.deepEqual([r.code, /not in approvals\.channels/.test(r.err)], [2, true]);
  } finally { w.done(); }
});

// ---------- C2 ----------
test('C2: a Telegram bot that is not on this computer is not someone who can answer', () => {
  const w = bridged([PHONE]);
  try {
    const who = (o = {}) => approvals.whoAnswers(w.cfg(), { ...w.opts, ...o });
    assert.equal(who().elsewhere.length, 1);
    fs.renameSync(path.join(w.tmp, 'bot'), path.join(w.tmp, 'left-behind'));
    assert.deepEqual([who().elsewhere.length, who().open], [0, 'here']);
    fs.renameSync(path.join(w.tmp, 'left-behind'), path.join(w.tmp, 'bot'));
    const t = w.raw().approvals.telegram; delete t.outbox_file; setApprovals(w, { telegram: t });
    assert.equal(who().open, 'here', 'nowhere to put a card');
  } finally { w.done(); }
});
test('C2: Telegram refuses the card: said in plain words with no raw error, nothing is left open, and the person at this computer can then add themselves', async () => {
  const s = approvalsInstall({ approvers: [PHONE, OLD_PC], telegram: { mode: 'bot', token_file: 'x', chat_id: '-1' } });
  try {
    const tok = path.join(s.home, 'tok'); fs.writeFileSync(tok, `123456:${'A'.repeat(30)}\n`); s.cfg.approvals.telegram.token_file = tok;
    const who = () => approvals.whoAnswers(s.cfg, s.opts);
    assert.equal(who().elsewhere.length, 1);
    const item = approvals.openOwnerItem(s.cfg, { kind: 'config_change', key: 'guard.mode', value: 'strict', before: null, base_sha: 'a'.repeat(64) }, s.opts);
    // What Telegram, or something between here and it, answers: the real transport over a stand-in fetch.
    const real = globalThis.fetch; const answers = (status, body) => { globalThis.fetch = async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }); };
    const send = () => telegram.send([item], s.cfg, s.opts);
    try {
      globalThis.fetch = async () => { throw new Error('timeout'); };
      await assert.rejects(send()); assert.equal(who().elsewhere.length, 1, 'no network is not a refusal');
      answers(403, '<html>Blocked by your web filter</html>');
      await assert.rejects(send()); assert.equal(who().elsewhere.length, 1, 'nor is a page that is not from Telegram');
      answers(429, { ok: false, error_code: 429, description: 'Too Many Requests' });
      await assert.rejects(send()); assert.equal(who().elsewhere.length, 1);
      for (const [code, description] of [[401, 'Unauthorized'], [400, 'Bad Request: chat not found'], [403, 'Forbidden: bot was blocked by the user'],
        [400, 'Bad Request: group chat was upgraded to a supergroup chat'], [400, 'Bad Request: not enough rights to send text messages to the chat'], [400, 'Bad Request: have no rights to send a message']]) {
        answers(code, { ok: false, error_code: code, description });
        await assert.rejects(send()); assert.deepEqual([who().elsewhere.length, who().open], [0, 'here'], description);
        await telegram.recheck(s.cfg, s.opts); assert.equal(who().open, 'here', 'still refused when asked again');
        answers(200, { ok: true, result: true });
        await telegram.recheck(s.cfg, s.opts); assert.equal(who().elsewhere.length, 1, `${description}: works again, so the listed person is asked`);
      }
      answers(401, { ok: false, error_code: 401, description: 'Unauthorized' });
      await assert.rejects(send());
      const later = new Date(Date.now() + 5000); fs.utimesSync(tok, later, later);
      assert.equal(who().elsewhere.length, 1, 'a new token is tried again');
      await assert.rejects(send());
      const off = approvals.approvalPaths(s.cfg, s.opts).telegramOff; const old = new Date(Date.now() - 2 * 36e5); fs.utimesSync(off, old, old);
      assert.equal(who().elsewhere.length, 1, 'a refusal is not remembered for ever');
      fs.utimesSync(off, new Date(), new Date()); assert.equal(who().elsewhere.length, 0);
      const nonce = approvals.openRequest(s.cfg, { ...item, spoke: 'tips' }, 'telegram', { extra: { message_id: 5 } }, s.opts).nonce;
      const tap = (from) => answers(200, { ok: true, result: [{ update_id: 1, callback_query: { data: `fz:${nonce}:a`, from: { id: from }, message: { chat: { id: -1 }, message_id: 5 } } }] });
      tap(666); await telegram.collect(s.cfg, s.opts); assert.equal(who().elsewhere.length, 0, 'a stranger\'s tap changes nothing');
      tap(1001); assert.equal((await telegram.collect(s.cfg, s.opts)).length, 1);
      assert.equal(who().elsewhere.length, 1, 'a tap by the listed person shows Telegram works');
    } finally { globalThis.fetch = real; }
  } finally { s.done(); }
});
test('C2: config propose and approvals send say it when the card could not go to Telegram', () => {
  const w = cliWs({ approvers: [PHONE] });
  try {
    const tok = path.join(w.tmp, 'tok'); fs.writeFileSync(tok, 'not a token\n');
    setApprovals(w, { telegram: { mode: 'bot', token_file: tok, chat_id: '-1' } });
    w.draft('refund-rule');
    for (const r of [w.cli(['config', 'propose', 'guard.mode', 'strict']), w.cli(['approvals', 'send', '--channel', 'telegram', '--id', 'refund-rule'])]) {
      assert.equal(r.code, 1, r.out + r.err);
      assert.match(r.out, /could not be sent to Telegram.*does not hold a bot token/s);
      assert.doesNotMatch(r.out + r.err, /\bat .*\.mjs:\d+/);
    }
  } finally { w.done(); }
});

// ---------- C3 ----------
for (const file of ['used.txt', 'wsse-pane.sha256']) {
  test(`C3: an approver for the pane only (${file} on record) can't answer a setting there, so the card that adds them to the chat is offered`, () => {
    const w = cliWs({ approvers: [PANE] });
    try {
      paneKeys(w, file);
      const check = w.cli(['check']);
      assert.match(check.out, file === 'used.txt' ? /nobody at this computer can approve/ : /nobody at this computer can answer a setting change/);
      const r = propose(w, 'approvals.approvers', commandIn(check.out));
      assert.match(w.answer(r.json.ask), /recorded: approve cfg-/);
      assert.deepEqual(w.raw().approvals.approvers, [PANE, HERE]);
      assert.match(w.answer(propose(w, 'guard.mode', 'strict').json.ask), /recorded: approve cfg-/);
    } finally { w.done(); }
  });
}
test('C3: with an approver in Telegram too, the pane-only person\'s setting card goes to Telegram', () => {
  const w = bridged([PANE, PHONE]);
  try {
    paneKeys(w, 'wsse-pane.sha256');
    propose(w, 'guard.mode', 'strict');
    assert.equal(w.outbox().length, 1);
  } finally { w.done(); }
});

// ---------- C4 ----------
test('C4: when only Telegram can answer, a build goes there and its answer counts for every note on it', () => {
  const w = bridged([PHONE]);
  try {
    for (const t of ['One', 'Two']) assert.equal(w.cli(['draft', '--spoke', 'tips', '--type', 'tip', '--title', t], 'Check the wear indicator first.').code, 0);
    const b = w.cli(['draft', '--build', '--spoke', 'tips', '--json']);
    assert.equal(b.code, 0, b.out + b.err);
    const card = w.outbox().at(-1);
    assert.match(card.text, /Fewzhun initial build build-/);
    assert.equal(w.tap(card).json.decisions[0].ok, true);
    assert.equal(w.cli(['promote', '--apply', '--json']).json.report.filter((x) => x.kind === 'promoted').length, 2);
  } finally { w.done(); }
});
test('C4: approvals send --channel telegram takes a build that already waits (a harvest\'s) once, and a No in Telegram closes it', () => {
  const w = bridged([PHONE]);
  try {
    w.draft('one');
    const d = approvals.pending(w.cfg(), w.opts);
    approvals.openOwnerItem(w.cfg(), { kind: 'build', spoke: 'tips', plan: 'p', notes: d.map((x) => ({ id: x.id, sha: x.sha, spoke: 'tips' })), sample: [] }, w.opts);
    w.cli(['approvals', 'send', '--channel', 'telegram']); w.cli(['approvals', 'send', '--channel', 'telegram']);
    assert.equal(w.outbox().length, 1);
    assert.equal(w.tap(w.outbox()[0], 'reject').json.decisions[0].ok, true);
    assert.deepEqual([items(w).length, approvals.pending(w.cfg(), w.opts).length], [0, 1], 'the note waits to be asked alone');
  } finally { w.done(); }
});

// ---------- C5 ----------
test('C5: a yes to one setting still counts when another setting changed after it was asked', () => {
  const w = cliWs({ approvers: [HERE] });
  try {
    const a = propose(w, 'guard.mode', 'strict'); const b = propose(w, 'harvest.spoke', 'tips');
    assert.match(w.answer(a.json.ask), /recorded: approve/);
    assert.match(w.answer(b.json.ask), /recorded: approve/);
    assert.deepEqual([w.raw().guard.mode, w.raw().harvest.spoke], ['strict', 'tips']);
  } finally { w.done(); }
});
test('C5: when that very setting changed, or who may approve did, the yes applies nothing, the dead card is closed and the reason names the way on', () => {
  const w = cliWs({ approvers: [HERE] });
  try {
    const a = propose(w, 'guard.mode', 'strict');
    const raw = w.raw(); raw.guard = { mode: 'standard' }; fs.writeFileSync(w.file, JSON.stringify(raw));
    assert.match(w.answer(a.json.ask), /did not record.*config changed since.*propose it again/);
    assert.equal(w.raw().guard.mode, 'standard');
    assert.equal(items(w).length, 0, 'it is not asked again');
    const b = propose(w, 'approvals.approvers', [HERE, PHONE]);
    setApprovals(w, { allow_any: false, channels: ['chat'] });
    assert.match(w.answer(b.json.ask), /did not record.*config changed since/);
    const c = propose(w, 'guard.mode', 'strict');
    raw.guard = undefined; fs.writeFileSync(w.file, JSON.stringify(raw));
    const json = w.cli(['approvals', 'pending', '--json']);
    assert.equal(json.json.owner.length, 1, 'a program that lists the queue uses no notice up');
    assert.match(w.cli(['approvals', 'pending']).out, new RegExp(`closed: ${c.json.change}: .*config propose guard\\.mode`));
    assert.equal(items(w).length, 0);
  } finally { w.done(); }
});

// ---------- C6 ----------
test('C6: a big build is approved in one write, and a later No takes back what an approval that was cut off had already written', () => {
  const s = approvalsInstall({ approvers: [{ channel: 'chat', id: 'owner', name: 'Owner' }] });
  try {
    const N = 900;
    for (let i = 0; i < N; i++) s.put(`70-Tips/n${i}.md`, `---\nid: n${i}\ntype: tip\ntitle: N${i}\nstatus: draft\n---\nText ${i}.\n`);
    const o = { ...s.opts, user: 'owner' };
    const build = () => { const d = approvals.pending(s.cfg, o); return approvals.openOwnerItem(s.cfg, { kind: 'build', spoke: 'tips', plan: 'p', notes: d.map((x) => ({ id: x.id, sha: x.sha, spoke: 'tips' })), sample: [] }, o); };
    const say = (item, pick) => { const [a] = chat.send([item], s.cfg, o); return chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_response: { answers: { [a.ask.questions[0].question]: pick } } }, o)[0]; };
    const item = build(); const log = approvals.approvalPaths(s.cfg, o).log;
    let syncs = 0; const real = fs.fsyncSync; fs.fsyncSync = (fd) => { syncs++; return real(fd); };
    try { approvals.recordBuild(s.cfg, item, { id: 'owner', name: 'Owner' }, { nonce: 'n'.repeat(16) }, o); } finally { fs.fsyncSync = real; }
    assert.equal(syncs, 1, 'one write for all of them, not one each');
    // What 0.2.4 left when the hook was stopped half way: some rows, the build still open.
    const rows = fs.readFileSync(log, 'utf8').split('\n').slice(0, 300); fs.writeFileSync(log, `${rows.join('\n')}\n`);
    const approved = () => [...approvals.decisionIndex(s.cfg, o).values()].filter((r) => r.decision === 'approve').length;
    assert.equal(approved(), 300);
    assert.equal(say(approvals.ownerItems(s.cfg, o)[0], 'Reject').ok, true);
    assert.equal(approved(), 0);
    assert.equal(approvals.pending(s.cfg, o).length, N);
  } finally { s.done(); }
});

// ---------- C7, C8 ----------
test('C7: a No to the pane\'s buttons is not "I am not the owner": the next session still offers to add this computer', () => {
  const w = cliWs({ approvers: [OLD_PC] });
  try {
    const r = w.cli(['approvals', 'add-pane', '--session', 'wsse-pane', '--name', 'Dana', '--json'], sha('K'));
    assert.match(w.answer(r.json.ask, 'Reject'), /recorded: reject pane-/);
    assert.match(w.start(), /none of them can answer from this computer|nobody at this computer can approve/);
    const c = propose(w, 'approvals.approvers', commandIn(w.start()));
    assert.match(w.answer(c.json.ask, 'Reject'), /recorded: reject cfg-/);
    assert.doesNotMatch(w.start(), /config propose approvals/, 'a No to the owner question is remembered');
  } finally { w.done(); }
});
test('C8: the first-approver question and its card name every other person the yes also adds', () => {
  const w = cliWs({ approvers: [] });
  try {
    const r = propose(w, 'approvals.approvers', [HERE, { channel: 'telegram', id: '6666', name: 'Sam' }]);
    assert.match(r.json.show, /also lets these people approve here: “Sam” \(telegram, 6666\)\./);
    assert.match(r.json.ask.questions[0].question, /“Sam” \(telegram, 6666\)/);
    const own = propose(w, 'approvals.approvers', [HERE]);
    assert.doesNotMatch(own.json.show + own.json.ask.questions[0].question, /also lets/i);
  } finally { w.done(); }
  const n = cliWs({ approvers: [OLD_PC] });
  try {
    const r = propose(n, 'approvals.approvers', [OLD_PC, { channel: 'telegram', id: '6666', name: 'Maria' }]);
    assert.doesNotMatch(r.json.ask.questions[0].question, /Maria/, 'the login here is not given another person\'s name');
  } finally { n.done(); }
});
test('C5: the check for "still fits" reads the same words the owner approved, never more', () => {
  const w = cliWs({ approvers: [HERE] });
  try {
    const found = { file: w.file, mode: 'local', workspace: w.ws };
    const item = { ...proposeChange(found, 'harvest.spoke', 'tips'), id: 'cfg-000000000000' };
    const raw = w.raw(); raw.harvest = { cutoff: '2026-01-01' }; fs.writeFileSync(w.file, JSON.stringify(raw));
    applyChange(found, item);
    assert.deepEqual(w.raw().harvest, { cutoff: '2026-01-01', spoke: 'tips' });
    assert.throws(() => applyChange(found, item), /config changed since/, 'and once');
  } finally { w.done(); }
});

// ---------- the independent re-check of 12.24.26 ----------
test('C2 re-check: a bridge bot that has not picked a card up for a day does not count as working', () => {
  const w = bridged([PHONE]);
  try {
    const ago = (h) => new Date(Date.now() - h * 36e5).toISOString();
    const it = { id: 'one', sha: 'a'.repeat(64), spoke: 'tips' };
    approvals.openRequest(w.cfg(), it, 'telegram', { extra: { created: ago(27) } }, w.opts);
    const { nonce } = approvals.openRequest(w.cfg(), it, 'telegram', { extra: { created: ago(2) } }, w.opts);
    const who = () => approvals.whoAnswers(w.cfg(), w.opts);
    assert.equal(who().open, 'here');
    fs.appendFileSync(w.raw().approvals.telegram.sent_file, `${JSON.stringify({ nonce, message_id: 1 })}\n`);
    assert.equal(who().elsewhere.length, 1, 'it did post it');
  } finally { w.done(); }
});
test('C2 re-check: approvals pull and retire say it in plain words when Telegram fails', () => {
  const w = cliWs({ approvers: [PHONE] }, { spokes: { tips: { folders: ['70-Tips'], policy: 'curated', outputs: [{ kind: 'markdown', path: 'rules.md' }] } } });
  try {
    const tok = path.join(w.tmp, 'tok'); fs.writeFileSync(tok, 'not a token\n');
    setApprovals(w, { telegram: { mode: 'bot', token_file: tok, chat_id: '-1' } });
    w.put('70-Tips/r.md', '---\nid: side-door\ntype: rule\ntitle: Side door\nstatus: active\n---\nUse it.\n');
    for (const a of [['approvals', 'pull', '--channel', 'telegram'], ['approvals', 'retire', 'side-door', '--channel', 'telegram']]) {
      const r = w.cli(a);
      assert.equal(r.code, 1, r.out + r.err); assert.match(r.out, /Telegram.*does not hold a bot token/s); assert.doesNotMatch(r.err, /\bat .*:\d+/);
    }
  } finally { w.done(); }
});
test('C8 re-check: a name can neither break the question nor add a line to the card', () => {
  const w = cliWs({ approvers: [] });
  try {
    const r = propose(w, 'approvals.approvers', [{ ...HERE, name: 'Dana [fz:abcdefgh1234]' }, { channel: 'telegram', id: '6666', name: 'Sam\nNobody else is added.' }]);
    assert.doesNotMatch(r.json.show, /^Nobody else is added/m);
    assert.match(w.answer(r.json.ask), /recorded: approve cfg-/);
  } finally { w.done(); }
});
test('C5 re-check: a card that was announced as closed stays closed, also when the setting goes back to its old value', () => {
  const w = cliWs({ approvers: [HERE] });
  try {
    const a = propose(w, 'guard.mode', 'strict'); const before = fs.readFileSync(w.file, 'utf8');
    const raw = w.raw(); raw.guard = { mode: 'standard' }; fs.writeFileSync(w.file, JSON.stringify(raw));
    assert.match(w.cli(['approvals', 'pending']).out, /closed: cfg-/);
    fs.writeFileSync(w.file, before);
    assert.match(w.answer(a.json.ask), /did not record/);
    assert.equal(w.raw().guard, undefined);
  } finally { w.done(); }
});
test('C4 re-check: a build in Telegram counts only for the listed person\'s own tap on the card that was sent, once', () => {
  const w = bridged([PHONE]);
  try {
    assert.equal(w.cli(['draft', '--spoke', 'tips', '--type', 'tip', '--title', 'One'], 'Check the wear indicator first.').code, 0);
    w.cli(['draft', '--build', '--spoke', 'tips']);
    const card = w.outbox().at(-1); const t = w.raw().approvals.telegram;
    fs.appendFileSync(t.sent_file, `${JSON.stringify({ nonce: card.nonce, message_id: 7, chat_id: '-1' })}\n`);
    const base = { id: card.id, sha: card.sha, spoke: card.spoke, decision: 'approve', tapper_id: '1001', message_id: 7, chat_id: '-1', nonce: card.nonce };
    for (const bad of [{ tapper_id: '666' }, { message_id: 8 }, { nonce: 'x'.repeat(16) }, { sha: 'b'.repeat(64) }, { chat_id: '-2' }]) fs.appendFileSync(t.taps_file, `${JSON.stringify({ ...base, ...bad })}\n`);
    w.cli(['approvals', 'pull', '--channel', 'telegram']);
    assert.equal(approvals.decisionIndex(w.cfg(), w.opts).size, 0);
    for (let i = 0; i < 2; i++) { fs.appendFileSync(t.taps_file, `${JSON.stringify(base)}\n`); w.cli(['approvals', 'pull', '--channel', 'telegram']); }
    assert.equal(approvals.readLog(w.cfg(), w.opts).length, 1);
  } finally { w.done(); }
});

// ---------- the second re-check of 12.24.26 ----------
test('C2 second re-check: a bridge bot that lost one card and posted later ones works: nobody can add themselves while the listed person answers', () => {
  const w = bridged([PHONE]);
  try {
    const ask = (id, hours) => approvals.openRequest(w.cfg(), { id, sha: 'a'.repeat(64), spoke: 'tips' }, 'telegram', { extra: { created: new Date(Date.now() - hours * 36e5).toISOString() } }, w.opts);
    const who = () => approvals.whoAnswers(w.cfg(), w.opts);
    ask('lost', 72); ask('lost-too', 40);
    assert.equal(who().open, 'here', 'two cards a day apart, neither posted');
    w.draft('refund-rule');
    w.cli(['approvals', 'send', '--channel', 'telegram', '--id', 'refund-rule']);
    assert.equal(w.tap(w.outbox().at(-1)).code, 0);
    assert.deepEqual([who().open, who().elsewhere.length], [null, 1]);
    const r = propose(w, 'approvals.approvers', [{ ...HERE, name: 'Clerk' }]);
    assert.equal(r.json?.ask, undefined, 'the card goes to the listed person, not to this computer');
    assert.deepEqual(w.raw().approvals.approvers, [PHONE]);
  } finally { w.done(); }
});
test('C2 second re-check: one card, or two sent together, that waited over a weekend with the laptop shut does not open it; one asked a day later and still not posted after an hour does', () => {
  const w = bridged([PHONE]);
  try {
    const ask = (id, hours) => approvals.openRequest(w.cfg(), { id, sha: 'a'.repeat(64), spoke: 'tips' }, 'telegram', { extra: { created: new Date(Date.now() - hours * 36e5).toISOString() } }, w.opts);
    const who = () => approvals.whoAnswers(w.cfg(), w.opts);
    ask('one', 64); ask('two', 63); assert.equal(who().elsewhere.length, 1, 'Monday morning');
    for (const said of [w.cli(['check']).out, w.start()]) assert.match(said, /has not posted a card it was given over a day ago.*config propose approvals\.approvers.*an hour/s, 'the owner hears what to do when the bot is gone');
    ask('three', 0.2); assert.equal(who().elsewhere.length, 1, 'asked just now: the bot gets an hour');
    const { nonce } = ask('four', 1.5); assert.equal(who().open, 'here');
    fs.appendFileSync(w.raw().approvals.telegram.sent_file, `${JSON.stringify({ nonce, message_id: 1 })}\n`);
    assert.equal(who().elsewhere.length, 1, 'it did post it');
    assert.doesNotMatch(w.cli(['check']).out, /has not posted/);
  } finally { w.done(); }
});
// The person at this computer answers the card that adds them, after Telegram refused: what the answer hook does.
async function refusedThenYes(atTheYes, minutes = 0, pick = 'Approve') {
  const w = cliWs({ approvers: [PHONE] }); const real = globalThis.fetch;
  const net = { refused: async () => new Response(JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }), { status: 403 }),
    works: async () => new Response(JSON.stringify({ ok: true, result: true })), offline: async () => { throw new Error('fetch failed'); }, filter: async () => new Response('<html>Blocked</html>', { status: 403 }) };
  try {
    const tok = path.join(w.tmp, 'tok'); fs.writeFileSync(tok, `123456:${'A'.repeat(30)}\n`);
    setApprovals(w, { telegram: { mode: 'bot', token_file: tok, chat_id: '-1' } });
    globalThis.fetch = net.refused;
    const item = approvals.openOwnerItem(w.cfg(), { kind: 'config_change', key: 'guard.mode', value: 'strict', before: null, base_sha: 'a'.repeat(64) }, w.opts);
    await assert.rejects(telegram.send([item], w.cfg(), w.opts));
    const first = approvals.firstApprovers(w.cfg(), [HERE], w.opts);
    const card = approvals.openOwnerItem(w.cfg(), { ...proposeChange({ file: w.file, mode: 'local', workspace: w.ws }, 'approvals.approvers', first.value), first: first.first }, w.opts);
    const { ask } = chat.send([card], w.cfg(), w.opts)[0];
    const at = new Date(Date.now() - minutes * 6e4); fs.utimesSync(approvals.approvalPaths(w.cfg(), w.opts).telegramOff, at, at);
    const yes = async (now) => { globalThis.fetch = net[now]; const opts = { ...w.opts, ...await telegram.recheck(w.cfg(), w.opts) };
      return chat.fromHook(w.cfg(), { tool_use_id: 't', tool_input: ask, tool_response: { answers: { [ask.questions[0].question]: pick } } }, opts)[0]; };
    const r = await yes(atTheYes); const added = w.raw().approvals.approvers.length === 2;
    return { ...r, added, later: added ? null : await yes('refused') };
  } finally { globalThis.fetch = real; w.done(); }
}
test('C2 second re-check: the yes counts only when Telegram itself refuses again; offline or behind a web filter it says so, and the same card can be answered later', async () => {
  for (const at of ['offline', 'filter']) {
    const r = await refusedThenYes(at);
    assert.deepEqual([r.ok, r.added], [false, false], at);
    assert.match(r.reason, /Telegram could not be asked.*online/s);
    assert.equal(r.later.ok, true, `${at}: answered again once Telegram answers`);
  }
  assert.equal((await refusedThenYes('offline', 0, 'Reject')).ok, true, 'a No adds nobody, so it is written down also when offline');
  assert.equal((await refusedThenYes('refused')).added, true);
  assert.equal((await refusedThenYes('works')).added, false);
});
test('C2 second re-check: a yes given more than an hour after the refusal counts when Telegram still refuses', async () => {
  assert.equal((await refusedThenYes('refused', 70)).added, true);
  assert.equal((await refusedThenYes('works', 70)).added, false);
});
