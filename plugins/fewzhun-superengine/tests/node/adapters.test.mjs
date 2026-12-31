// adapters/ (telegram own bot + bridge, pane key, chat question box, GitHub PR merge) and the two
// hooks. Fakes everywhere: a fake Bot API transport, a fake `gh` / `git` runner; nothing touches the network.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { PLUGIN, approvalsInstall as install } from './helpers.mjs';
import { approvalPaths, latestDecision, legacyUnnamed, noteSha, openOwnerItem, openRequests, readLog, readRequest, record, verifyApprovals } from '../../core/approvals.mjs';
import { shadowFile } from '../../core/decide.mjs';
import * as telegram from '../../adapters/telegram.mjs';
import * as pane from '../../adapters/pane.mjs';
import * as chat from '../../adapters/chat.mjs';
import * as github from '../../adapters/github-pr.mjs';

const TOKEN = '123456:SECRETtokenSECRETtoken0000';
const USER = os.userInfo().username;
const noteText = (id, body = 'Check the wear indicator first.') => `---\nid: ${id}\ntitle: Brake squeal\nstatus: draft\n---\n${body}\n`;
const card = (id, text = noteText(id)) => ({ id, sha: noteSha(text), spoke: 'tips', title: 'Brake squeal', text });

for (const a of [telegram, pane, chat, github]) {
  test(`adapter ${a.name}: one interface (name, detect, send, collect, identify)`, () => {
    for (const k of ['detect', 'send', 'collect', 'identify']) assert.equal(typeof a[k], 'function', `${a.name}.${k}`);
    assert.deepEqual(a.identify({ approver_id: '7', approver_name: 'N' }), { channel: a.name, id: '7', name: 'N' });
  });
}

test('telegram own bot: the full note split over messages, buttons with a nonce on the last; taps checked by chat, message and tapper id; offset kept', async () => {
  const s = install({ approvers: [{ channel: 'telegram', id: '1001', name: 'Owner' }], telegram: { mode: 'bot', token_file: '', chat_id: -500 } });
  try {
    const tokenFile = path.join(s.home, 'tg-token');
    fs.writeFileSync(tokenFile, `${TOKEN}\n`);
    s.cfg.approvals.telegram.token_file = tokenFile;
    assert.equal(telegram.detect(s.cfg), true);
    const long = noteText('brake-tip', `${'Line of the note body.\n'.repeat(400)}THE END`);
    const sent = []; let nextId = 100; let updates = [];
    const transport = async (method, params) => {
      sent.push({ method, params });
      if (method === 'sendMessage') return { message_id: nextId++ };
      if (method === 'getUpdates') return updates.filter((u) => u.update_id >= params.offset);
      throw new Error('unexpected method');
    };
    const [out] = await telegram.send([card('brake-tip', long)], s.cfg, { ...s.opts, transport });
    const msgs = sent.filter((x) => x.method === 'sendMessage');
    assert.ok(msgs.length >= 3, 'split');
    assert.ok(msgs.every((m) => m.params.text.length <= 4096 && m.params.chat_id === -500));
    assert.ok(msgs.map((m) => m.params.text.replace(/^\(\d+\/\d+\)\n/, '')).join('').includes(long.trim()), 'every character of the note is sent');
    assert.ok(!msgs.slice(0, -1).some((m) => m.params.reply_markup), 'buttons only on the last part');
    const kb = msgs.at(-1).params.reply_markup.inline_keyboard[0];
    assert.deepEqual(kb.map((b) => b.callback_data), [`fz:${out.nonce}:a`, `fz:${out.nonce}:r`]);
    assert.equal(readRequest(s.cfg, out.nonce, s.opts).message_id, out.message_id);
    assert.deepEqual([...telegram.sentCards(s.cfg, s.opts).values()].map((x) => [x.nonce, x.message_id, x.via]), [[out.nonce, out.message_id, 'bot']], 'the sent-cards log keeps the card');
    assert.ok(!JSON.stringify(sent).includes(TOKEN), 'the token never reaches a message');
    const tap = (uid, from, data, msgId = out.message_id, chatId = -500) => ({ update_id: uid, callback_query: { id: `c${uid}`, from: { id: from, first_name: 'T' }, data, message: { message_id: msgId, chat: { id: chatId } } } });
    updates = [tap(10, 2002, `fz:${out.nonce}:a`), tap(11, 1001, `fz:${out.nonce}:a`, 1), tap(12, 1001, `fz:${out.nonce}:a`, out.message_id, -9),
      tap(13, 1001, 'fz:unknownnonce1:a'), tap(14, 1001, `fz:${out.nonce}:a`), { update_id: 15, message: { text: 'hi' } }];
    const got = await telegram.collect(s.cfg, { ...s.opts, transport });
    assert.deepEqual(got.map((d) => [d.approver_id, d.decision, d.receipt.update_id]), [['2002', 'approve', 10], ['1001', 'approve', 14]], 'wrong message, wrong chat and unknown nonce are left out');
    const stranger = record(s.cfg, got[0], s.opts);
    assert.equal(stranger.ok, false);
    assert.match(stranger.reason, /telegram user 2002 .* is not an approver/);
    const owner = record(s.cfg, got[1], s.opts);
    assert.equal(owner.ok, true, owner.reason);
    assert.deepEqual([owner.row.approver_id, owner.row.receipt.message_id, owner.row.sha], ['1001', out.message_id, noteSha(long)]);
    assert.equal(readRequest(s.cfg, out.nonce, s.opts), null);
    await telegram.collect(s.cfg, { ...s.opts, transport });
    assert.equal(sent.filter((x) => x.method === 'getUpdates').at(-1).params.offset, 16, 'the offset moves past every update seen');
    // The real transport: a failure never quotes the token.
    const f = mock.method(globalThis, 'fetch', async (url) => { throw new Error(`connect failed for ${url}`); });
    try {
      await assert.rejects(telegram.botTransport(TOKEN)('getUpdates', {}), (e) => !e.message.includes(TOKEN) && e.message.includes('<token>'));
    } finally { f.mock.restore(); }
    fs.writeFileSync(tokenFile, 'not a token');
    await assert.rejects(telegram.send([card('x-tip')], s.cfg, s.opts), (e) => /does not hold a bot token/.test(e.message) && !e.message.includes('not a token'));
  } finally { s.done(); }
});

test('telegram bridge: a tap counts only with its card nonce and the message id of a card this install sent; others are refused and reported once (offset kept); unnamed taps are reported', async () => {
  const s = install({ approvers: [{ channel: 'telegram', id: '1001', name: 'Owner' }] });
  try {
    const taps = path.join(s.data, 'bridge', 'taps.jsonl');
    const outbox = path.join(s.data, 'bridge', 'outbox.jsonl');
    const sentFile = path.join(s.data, 'bridge', 'sent.jsonl');
    s.cfg.approvals.telegram = { mode: 'bridge', taps_file: taps, outbox_file: outbox };
    assert.equal(telegram.detect(s.cfg), false, 'a bridge needs its sent_file too');
    await assert.rejects(telegram.collect(s.cfg, s.opts), /sent_file is not set/);
    s.cfg.approvals.telegram.sent_file = sentFile;
    assert.equal(telegram.detect(s.cfg), false, 'the bot\'s folder is not on this computer (0.2.5 review)');
    fs.mkdirSync(path.dirname(taps), { recursive: true });
    assert.equal(telegram.detect(s.cfg), true);
    const c = card('brake-tip'); const d = card('tire-tip');
    const [o, p] = await telegram.send([c, d], s.cfg, s.opts);
    const posted = JSON.parse(fs.readFileSync(outbox, 'utf8').trim().split('\n')[0]);
    assert.deepEqual([posted.nonce, posted.approve, posted.sha], [o.nonce, `fz:${o.nonce}:a`, c.sha]);
    assert.ok(posted.text.includes('Check the wear indicator first.'));
    const jl = (rows) => rows.map((r) => `${JSON.stringify(r)}\n`).join('');
    // the bridge posted brake-tip as message 55 (and a row for a nonce never sent, ignored); tire-tip not yet
    fs.mkdirSync(path.dirname(sentFile), { recursive: true });
    fs.writeFileSync(sentFile, jl([{ nonce: o.nonce, message_id: 55, chat_id: -500 }, { nonce: 'neversentnonce1', message_id: 99 }]));
    const tap = (x, more = {}) => ({ id: x.id, sha: x.sha, spoke: 'tips', decision: 'approve', tapper_id: 1001, tapper_name: 'Owner', ...more });
    fs.writeFileSync(taps, jl([
      tap(c, { nonce: o.nonce, message_id: 55, chat_id: -500 }),
      tap(c, { message_id: 55 }),
      tap(c, { nonce: o.nonce }),
      tap(c, { nonce: o.nonce, message_id: 56 }),
      tap(d, { nonce: p.nonce, message_id: 57 }),
      tap(c, { nonce: 'neversentnonce1', message_id: 99 }),
      { id: 'other-tip', sha: c.sha, spoke: 'tips', decision: 'approve', message_id: 58 },
    ]));
    const got = await telegram.collect(s.cfg, s.opts);
    assert.deepEqual(got.map((x) => [x.id, x.approver_id, x.nonce, x.receipt.message_id]), [['brake-tip', '1001', o.nonce, 55]]);
    assert.deepEqual(got.problems.map((x) => [x.what, x.reason.replace(/^refused: /, '').split(' ').slice(0, 4).join(' ')]), [
      ['tap line 2 (brake-tip)', 'the tap has no'], ['tap line 3 (brake-tip)', 'the tap has no'], ['tap line 4 (brake-tip)', 'the message id does'],
      ['tap line 5 (tire-tip)', 'no card with that'], ['tap line 6 (brake-tip)', 'no card with that']]);
    const r = record(s.cfg, got[0], s.opts);
    assert.equal(r.ok, true, r.reason);
    assert.equal(r.row.nonce, o.nonce, 'the row keeps the nonce');
    const again = await telegram.collect(s.cfg, s.opts);
    assert.deepEqual([again.length, again.problems.length], [0, 0], 'taps already judged are not read again');
    fs.appendFileSync(sentFile, jl([{ nonce: p.nonce, message_id: 57 }]));
    fs.appendFileSync(taps, jl([tap(d, { nonce: p.nonce, message_id: 57 })]));
    const late = await telegram.collect(s.cfg, s.opts);
    assert.deepEqual(late.map((x) => [x.id, x.receipt.message_id]), [['tire-tip', 57]]);
    assert.equal(readLog(s.cfg, s.opts).length, 1);
    assert.deepEqual(legacyUnnamed(s.cfg, s.opts).map((x) => [x.id, x.line]), [['other-tip', 7]]);
  } finally { s.done(); }
});

// A fake GitHub API (a fetch-compatible transport): routes = { '<path and query>': body }; anything
// else is a 404. Every call must carry the read token.
const GH_TOKEN = 'github_pat_READONLYtoken0000';
function fakeGitHub(routes, calls = []) {
  return async (url, init) => {
    const u = new URL(url);
    calls.push(`${u.pathname}${u.search}`);
    assert.equal(u.origin, 'https://api.github.com');
    assert.equal(init.headers.authorization, `Bearer ${GH_TOKEN}`);
    const body = routes[`${u.pathname}${u.search}`];
    const status = body === undefined ? 404 : 200;
    return { status, json: async () => body, text: async () => body };
  };
}
const ghInstall = (approvers) => {
  const s = install({ approvers });
  const tokenFile = path.join(s.home, 'gh-token');
  fs.writeFileSync(tokenFile, `${GH_TOKEN}\n`);
  s.cfg.approvals.github = { repo: 'o/r', token_file: tokenFile };
  s.runner = (cmd, args) => (cmd === 'git' && args[0] === 'rev-parse' ? { code: 0, stdout: `${path.dirname(s.ws)}\n` } : { code: 1, stdout: '' });
  s.ghCfg = { ...s.cfg, vault: path.join(path.dirname(s.ws), 'vault') };
  return s;
};

test('approvals verify: a GitHub approval is re-read from GitHub over HTTPS (merged by that listed login at that commit, that version); a Telegram one must match a card this install sent; chat and pane are unverifiable', async () => {
  const s = ghInstall([{ channel: 'github', id: 'owner-login', name: 'Owner' }, { channel: 'telegram', id: '1001', name: 'Owner' }, { channel: 'chat', id: 'owner', name: 'Owner' }]);
  try {
    const v = noteText('brake-tip');
    const pr = { merged: true, merged_by: { login: 'owner-login' }, merge_commit_sha: 'abc123' };
    const fetch = fakeGitHub({ '/repos/o/r/pulls/12': pr, '/repos/o/r/pulls/12/files?per_page=100&page=1': [{ filename: 'vault/70-Tips/brake.md', status: 'added' }],
      '/repos/o/r/contents/vault/70-Tips/brake.md?ref=abc123': v });
    const cfg = s.ghCfg; const runner = s.runner;
    const got = await github.collect(cfg, { prs: [12], fetch, runner });
    assert.match(got[0].verified_at, /^\d{4}-\d\d-\d\dT/, 'when GitHub said so');
    const rec = record(s.cfg, got[0], s.opts);
    assert.equal(rec.ok, true, rec.reason);
    assert.equal(rec.row.verified_at, got[0].verified_at);
    s.cfg.approvals.telegram = { mode: 'bridge', taps_file: path.join(s.data, 't.jsonl'), outbox_file: path.join(s.data, 'o.jsonl'), sent_file: path.join(s.data, 's.jsonl') };
    const tc = card('tire-tip');
    const [o] = await telegram.send([tc], s.cfg, s.opts);
    fs.writeFileSync(s.cfg.approvals.telegram.sent_file, `${JSON.stringify({ nonce: o.nonce, message_id: 77 })}\n`);
    fs.writeFileSync(s.cfg.approvals.telegram.taps_file, `${JSON.stringify({ id: tc.id, sha: tc.sha, spoke: 'tips', decision: 'approve', tapper_id: 1001, nonce: o.nonce, message_id: 77 })}\n`);
    assert.equal(record(s.cfg, (await telegram.collect(s.cfg, s.opts))[0], s.opts).ok, true);
    const [q] = chat.send([card('pad-tip')], s.cfg, s.opts);
    const qq = q.ask.questions[0].question;
    assert.equal(chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_response: { answers: { [qq]: 'Approve' } } }, { ...s.opts, user: 'owner' })[0].ok, true);
    const checkers = { github: (c, row) => github.verify(cfg, row, { runner, fetch }), telegram: (c, row) => telegram.verify(c, row, s.opts) };
    let r = await verifyApprovals(s.cfg, checkers, s.opts);
    assert.deepEqual([r.verified.map((x) => x.channel).sort(), r.failed.length, r.unverifiable.map((x) => x.row.channel)], [['github', 'telegram'], 0, ['chat']]);
    pr.merged_by.login = 'someone-else';
    fs.writeFileSync(approvalPaths(s.cfg, s.opts).sent, `${JSON.stringify({ nonce: o.nonce, message_id: 78 })}\n`);
    r = await verifyApprovals(s.cfg, checkers, s.opts);
    assert.deepEqual(r.failed.map((x) => [x.row.channel, x.reason.split(' ').slice(0, 3).join(' ')]).sort(), [['github', 'PR 12 was'], ['telegram', 'the message id']]);
    assert.ok(fs.existsSync(approvalPaths(s.cfg, s.opts).verify), 'the result is kept for the rules generator');
  } finally { s.done(); }
});

test('telegram cards: <private> text is removed before sending (own bot and bridge); the version stays the whole note\'s', async () => {
  const s = install({ approvers: [{ channel: 'telegram', id: '1001', name: 'Owner' }], telegram: { mode: 'bot', token_file: '', chat_id: -500 } });
  try {
    const text = noteText('gate-tip', 'Use the side door.\n<private>The side code is kept elsewhere.</private>\nKnock twice.');
    const c = { ...card('gate-tip', text), title: 'Gate <private>owner only</private>' };
    const sent = [];
    await telegram.send([c], s.cfg, { ...s.opts, transport: async (method, params) => { sent.push(params); return { message_id: 1 }; } });
    const posted = sent.map((p) => p.text).join('\n');
    assert.ok(!posted.includes('side code') && !posted.includes('owner only'), 'no private text reaches Telegram');
    assert.ok(posted.includes('Use the side door.') && posted.includes('Knock twice.') && posted.includes('[private part removed]'));
    const outbox = path.join(s.data, 'bridge', 'outbox.jsonl');
    s.cfg.approvals.telegram = { mode: 'bridge', taps_file: path.join(s.data, 'bridge', 'taps.jsonl'), outbox_file: outbox };
    const [o] = await telegram.send([c], s.cfg, s.opts);
    const row = fs.readFileSync(outbox, 'utf8');
    assert.ok(!row.includes('side code') && !row.includes('owner only') && row.includes('[private part removed]'));
    assert.equal(JSON.parse(row).sha, noteSha(text));
    assert.equal(readRequest(s.cfg, o.nonce, s.opts).sha, noteSha(text), 'the approval binds to the whole note');
  } finally { s.done(); }
});

test('pane: a key works once, for its own session; a wrong, missing or reused key is refused; the receipt is a key fingerprint', () => {
  const s = install({ approvers: [{ channel: 'pane', id: 'owner', name: 'Owner' }] });
  try {
    assert.equal(pane.detect(s.cfg, s.env, s.opts), false);
    const [o] = pane.send([card('brake-tip')], s.cfg, s.opts);
    const issue = (session, key) => { const f = pane.paneKeyFile(s.cfg, session, s.opts); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, crypto.createHash('sha256').update(key).digest('hex')); };
    issue('sess-1', 'K1');
    assert.equal(pane.detect(s.cfg, s.env, s.opts), true);
    const press = (key, session = 'sess-1') => pane.approve(s.cfg, { session, paneKey: key, nonce: o.nonce, decision: 'approve' }, { ...s.opts, user: 'owner' });
    assert.match(press('WRONG').reason, /does not match/);
    assert.match(press('K1', 'sess-2').reason, /no pane key is on record/);
    assert.match(press('K1', '../x').reason, /not valid/);
    const ok = press('K1');
    assert.equal(ok.ok, true, ok.reason);
    assert.equal(ok.row.receipt.session, 'sess-1');
    assert.match(ok.row.receipt.key_fp, /^[0-9a-f]{16}$/);
    issue('sess-1', 'K1');
    assert.match(press('K1').reason, /already used once/);
    assert.ok(!fs.readFileSync(path.join(approvalPaths(s.cfg, s.opts).paneKeys, 'used.txt'), 'utf8').includes('K1'), 'the key itself is never written');
  } finally { s.done(); }
});

// FEWZHUN-93: the pane's listing (approvals open --channel pane) and presses on notes and builds.
const paneKey = (s, session, key) => { const f = pane.paneKeyFile(s.cfg, session, s.opts); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, crypto.createHash('sha256').update(key).digest('hex')); };
const draftNote = (id, body, extra = '') => `---\nid: ${id}\ntype: tip\ntitle: ${id} title\nstatus: draft\nsot_policy: strict\nsource_date: 2026-12-08\ntags: []\naliases: []\napplies_to: all-agents\nsources: [wsse:9f3c2a1b@2026-12-08]\nconfidence: medium\n${extra}---\n${body}\n`;

test('pane listing: one live nonce per item version (twice, and send then list, give the same); an edited draft gets a new one and the old stops working; card fields; no Jev row', () => {
  const s = install({ approvers: [{ channel: 'pane', id: 'owner', name: 'Owner' }] });
  try {
    s.put('70-Tips/brake-tip.md', draftNote('brake-tip', 'Check the wear indicator first.'));
    const o = { ...s.opts, user: 'owner' };
    const a = pane.list(s.cfg, o); const b = pane.list(s.cfg, o);
    assert.equal(a.items.length, 1);
    const it = a.items[0];
    assert.deepEqual([it.kind, it.id, it.spoke, it.title, it.what, it.why, it.replaces], ['note', 'brake-tip', 'tips', 'brake-tip title', 'Check the wear indicator first.', 'wsse:9f3c2a1b@2026-12-08', null]);
    assert.match(it.nonce, /^[A-Za-z0-9_-]{8,64}$/);
    assert.equal(b.items[0].nonce, it.nonce, 'listing again keeps the nonce');
    assert.equal(pane.send([{ id: 'brake-tip', sha: it.sha, spoke: 'tips', text: '' }], s.cfg, o)[0].nonce, it.nonce, 'send reuses it too');
    assert.equal(openRequests(s.cfg, s.opts).filter((r) => r.channel === 'pane').length, 1, 'no duplicates');
    assert.deepEqual([a.pane_can_approve, a.pane_keys_dir, a.approved_suggestions], [true, approvalPaths(s.cfg, s.opts).paneKeys, []]);
    assert.ok(new RegExp(a.session_rule).test('sess-1') && !new RegExp(a.session_rule).test('../x'));
    assert.equal(pane.list(s.cfg, { ...s.opts, user: 'stranger' }).pane_can_approve, false);
    s.put('70-Tips/brake-tip.md', draftNote('brake-tip', 'Check the wear indicator first, then the rotor.'));
    const c = pane.list(s.cfg, o).items[0];
    assert.notEqual(c.nonce, it.nonce, 'a new version, a new nonce');
    assert.equal(readRequest(s.cfg, it.nonce, s.opts), null, 'the old nonce is closed');
    paneKey(s, 'sess-1', 'K1');
    assert.match(pane.approve(s.cfg, { session: 'sess-1', paneKey: 'K1', nonce: it.nonce, decision: 'approve' }, o).reason, /no open pane request/);
    assert.ok(!fs.existsSync(shadowFile(s.cfg, s.opts)), 'listing makes no Jev call');
  } finally { s.done(); }
});

test('pane press: a note and a build approve from the pane (channel pane, documented output); a decided item\'s nonce records nothing; config_change and vouch get no nonce; an unlisted user is refused', () => {
  const s = install({ approvers: [{ channel: 'pane', id: 'owner', name: 'Owner' }] });
  try {
    const o = { ...s.opts, user: 'owner' };
    const nt = s.put('70-Tips/brake-tip.md', draftNote('brake-tip', 'Check the wear indicator first.'));
    const bt = s.put('70-Tips/tire-tip.md', draftNote('tire-tip', 'Rotate tires every 8000 km.'));
    const build = openOwnerItem(s.cfg, { kind: 'build', spoke: 'tips', plan: 'session lessons', notes: [{ id: 'tire-tip', sha: noteSha(bt), spoke: 'tips' }], sample: [] }, s.opts);
    openOwnerItem(s.cfg, { kind: 'config_change', key: 'search.floor', value: 0.8, before: 0.82, base_sha: 'a'.repeat(64) }, s.opts);
    openOwnerItem(s.cfg, { kind: 'vouch', by: 'Owner', list_sha: 'b'.repeat(64), notes: [] }, s.opts);
    const items = pane.list(s.cfg, o).items;
    const by = (k) => items.find((x) => x.kind === k);
    assert.deepEqual(items.map((x) => x.kind).sort(), ['build', 'config_change', 'note', 'vouch'], 'a note on a build is listed once, as the build');
    assert.equal(by('config_change').nonce, null); assert.equal(by('vouch').nonce, null);
    assert.deepEqual([by('build').id, by('build').notes, by('build').why, by('build').spoke], [build.id, 1, 'session lessons', 'tips']);
    assert.ok(by('build').what.includes('tire-tip') && by('config_change').title.includes('search.floor'));
    paneKey(s, 'sess-x', 'KX');
    assert.match(pane.approve(s.cfg, { session: 'sess-x', paneKey: 'KX', nonce: by('build').nonce, decision: 'approve' }, { ...s.opts, user: 'stranger' }).reason, /not an approver/);
    paneKey(s, 'sess-1', 'K1');
    const n = pane.approve(s.cfg, { session: 'sess-1', paneKey: 'K1', nonce: by('note').nonce, decision: 'approve' }, o);
    assert.deepEqual([n.ok, n.kind, n.id, n.decision, n.row.channel], [true, 'note', 'brake-tip', 'approve', 'pane'], n.reason);
    paneKey(s, 'sess-2', 'K2');
    const b = pane.approve(s.cfg, { session: 'sess-2', paneKey: 'K2', nonce: by('build').nonce, decision: 'approve' }, o);
    assert.deepEqual([b.ok, b.kind, b.id, b.decision, b.notes], [true, 'build', build.id, 'approve', 1], b.reason);
    const rows = readLog(s.cfg, s.opts);
    assert.deepEqual(rows.map((r) => [r.id, r.channel, r.sha]), [['brake-tip', 'pane', noteSha(nt)], ['tire-tip', 'pane', noteSha(bt)]]);
    assert.ok(latestDecision('tire-tip', noteSha(bt), s.cfg, s.opts), 'the build row counts');
    const after = pane.list(s.cfg, o).items.map((x) => x.kind).sort();
    assert.deepEqual(after, ['config_change', 'vouch'], 'decided items leave the listing');
    paneKey(s, 'sess-3', 'K3');
    assert.match(pane.approve(s.cfg, { session: 'sess-3', paneKey: 'K3', nonce: by('build').nonce, decision: 'reject' }, o).reason, /no open pane request/);
    // A note decided elsewhere after it was listed: its pane nonce records nothing.
    const ct = s.put('70-Tips/chain-tip.md', draftNote('chain-tip', 'Lube the chain weekly.'));
    const nonce = pane.list(s.cfg, o).items.find((x) => x.id === 'chain-tip').nonce;
    s.cfg.approvals.approvers.push({ channel: 'chat', id: 'owner', name: 'Owner' });
    const [q] = chat.send([{ ...card('chain-tip', ct), sha: noteSha(ct) }], s.cfg, s.opts);
    assert.equal(chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_response: { answers: { [q.ask.questions[0].question]: 'Reject' } } }, o)[0].ok, true);
    paneKey(s, 'sess-4', 'K4');
    assert.match(pane.approve(s.cfg, { session: 'sess-4', paneKey: 'K4', nonce, decision: 'approve' }, o).reason, /already decided/);
  } finally { s.done(); }
});

test('chat: the question carries the nonce; the person\'s answer records it (structured and text forms); other answers record nothing', () => {
  const s = install({ approvers: [{ channel: 'chat', id: 'owner', name: 'Owner' }] });
  try {
    const [a, b] = chat.send([card('brake-tip'), card('tire-tip')], s.cfg, s.opts);
    const q = a.ask.questions[0];
    assert.ok(q.question.includes(`[fz:${a.nonce}]`) && q.header.length <= 12);
    assert.deepEqual(q.options.map((x) => x.label), ['Approve', 'Reject']);
    assert.ok(a.show.includes('Check the wear indicator first.'));
    const opts = { ...s.opts, user: 'owner' };
    const structured = { tool_name: 'AskUserQuestion', session_id: 's1', tool_use_id: 'tu1', tool_input: { questions: [q] }, tool_response: { questions: [q], answers: { [q.question]: 'Approve' } } };
    const r1 = chat.fromHook(s.cfg, structured, opts);
    assert.equal(r1[0].ok, true, r1[0].reason);
    assert.deepEqual([r1[0].row.channel, r1[0].row.approver_id, r1[0].row.receipt.tool_use_id], ['chat', 'owner', 'tu1']);
    assert.equal(chat.fromHook(s.cfg, structured, opts)[0].ok, false, 'the nonce is spent');
    const qb = b.ask.questions[0].question;
    assert.match(chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_response: { answers: { [qb]: 'Maybe later' } } }, opts)[0].reason, /neither Approve nor Reject/);
    assert.deepEqual(chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_input: { questions: [b.ask.questions[0]], answers: { [qb]: 'Approve' } }, tool_response: 'no answer' }, opts), [], 'answers Claude put in the input are never read');
    const text = { tool_name: 'AskUserQuestion', tool_response: `User has answered your questions: "${qb}"="Reject". You can now continue.` };
    assert.equal(chat.fromHook(s.cfg, text, opts)[0].row.decision, 'reject');
    assert.deepEqual(chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_response: { answers: { 'Plain question?': 'Approve' } } }, opts), [], 'no tag, nothing');
    assert.equal(readLog(s.cfg, s.opts).length, 2);
  } finally { s.done(); }
});

test('chat: <private> text never reaches the chat (card and question); the version stays the whole note\'s', () => {
  const s = install({ approvers: [{ channel: 'chat', id: 'owner', name: 'Owner' }] });
  try {
    const text = noteText('pad-tip', 'Replace pads in pairs.\n<private>Supplier login is on the shop PC.</private>\nTorque the bolts.');
    const c = { ...card('pad-tip', text), title: 'Brake pads <private>cost 40</private>' };
    const [a] = chat.send([c], s.cfg, s.opts);
    const shown = `${a.show}\n${a.ask.questions[0].question}`;
    assert.ok(!/Supplier login|cost 40/.test(shown), shown);
    assert.ok(a.show.includes('Replace pads in pairs.') && a.show.includes('Torque the bolts.') && a.show.includes('[private part removed]'));
    assert.equal(readRequest(s.cfg, a.nonce, s.opts).sha, noteSha(text), 'the request binds to the whole note');
  } finally { s.done(); }
});

// Runs a hook script with a JSON input on stdin. -> { code, stdout }.
function hook(script, input, env) {
  const r = spawnSync(process.execPath, [path.join(PLUGIN, 'hooks', script)], { input: typeof input === 'string' ? input : JSON.stringify(input), env, encoding: 'utf8', timeout: 20000 });
  return { code: r.status, stdout: r.stdout };
}
function hookInstall(approvals) {
  const s = install(approvals);
  const file = path.join(s.ws, '.claude', 'revxl', 'fewzhun.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ spokes: { tips: { folders: ['70-Tips'] } }, approvals }));
  return s;
}

test('hook approval-answer: records the answer to a tagged question and says so; anything else is silent', () => {
  const s = hookInstall({ approvers: [{ channel: 'chat', id: USER, name: 'Owner' }] });
  try {
    const [a] = chat.send([card('brake-tip')], s.cfg, s.opts);
    const q = a.ask.questions[0];
    const r = hook('approval-answer.mjs', { hook_event_name: 'PostToolUse', cwd: s.ws, tool_name: 'AskUserQuestion', tool_input: { questions: [q] }, tool_response: { questions: [q], answers: { [q.question]: 'Approve' } } }, s.env);
    assert.equal(r.code, 0);
    const out = JSON.parse(r.stdout);
    assert.equal(out.hookSpecificOutput.hookEventName, 'PostToolUse');
    assert.match(out.hookSpecificOutput.additionalContext, /Fewzhun recorded: approve brake-tip/);
    assert.equal(readLog(s.cfg, s.opts)[0].approver_id, USER);
    for (const input of ['not json', '', { tool_name: 'Bash', cwd: s.ws }, { tool_name: 'AskUserQuestion', cwd: s.ws, tool_response: { answers: { 'Q?': 'Approve' } } }]) {
      assert.deepEqual(hook('approval-answer.mjs', input, s.env), { code: 0, stdout: '' }, JSON.stringify(input));
    }
  } finally { s.done(); }
});

test('hook approvals-guard: a Bash, PowerShell, Write, Edit, MultiEdit, NotebookEdit or MCP call touching the approvals folder is denied; others pass silently; a broken config denies only Fewzhun paths', () => {
  const s = hookInstall({ approvers: [] });
  try {
    const dir = approvalPaths(s.cfg, s.opts).dir;
    fs.mkdirSync(dir, { recursive: true });
    const deny = (input) => {
      const r = hook('approvals-guard.mjs', { hook_event_name: 'PreToolUse', cwd: s.ws, ...input }, s.env);
      assert.equal(r.code, 0);
      return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
    };
    const d = deny({ tool_name: 'Bash', tool_input: { command: `echo '{}' >> "${path.join(dir, 'approvals.jsonl')}"` } });
    assert.deepEqual([d.hookEventName, d.permissionDecision], ['PreToolUse', 'deny']);
    assert.match(d.permissionDecisionReason, /Blocked by Fewzhun's guard: it names Fewzhun's protected data or code/);
    assert.equal(deny({ tool_name: 'Write', tool_input: { file_path: path.join(dir, 'pending', 'x.json'), content: '{}' } }).permissionDecision, 'deny');
    assert.equal(deny({ tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'approvals.jsonl') } }).permissionDecision, 'deny');
    assert.equal(deny({ tool_name: 'NotebookEdit', tool_input: { notebook_path: path.join(dir, 'pane-keys', 's.sha256') } }).permissionDecision, 'deny');
    assert.equal(deny({ tool_name: 'PowerShell', tool_input: { command: `Add-Content -Path '${path.join(dir, 'approvals.jsonl')}' -Value '{}'` } }).permissionDecision, 'deny');
    assert.equal(deny({ tool_name: 'MultiEdit', tool_input: { file_path: path.join(dir, 'approvals.jsonl'), edits: [{ old_string: 'a', new_string: 'b' }] } }).permissionDecision, 'deny');
    assert.equal(deny({ tool_name: 'mcp__files__write_file', tool_input: { path: path.join(dir, 'approvals.jsonl'), content: '{}' } }).permissionDecision, 'deny');
    assert.equal(deny({ tool_name: 'Write', tool_input: { file_path: path.join(s.ws, '70-Tips', 'a.md') } }), null);
    assert.equal(deny({ tool_name: 'Bash', tool_input: { command: 'ls -la' } }), null);
    assert.equal(deny({ tool_name: 'Read', tool_input: { file_path: path.join(dir, 'approvals.jsonl') } }), null);
    assert.deepEqual(hook('approvals-guard.mjs', 'garbage', s.env), { code: 0, stdout: '' });
    const hooks = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')).hooks;
    assert.equal(hooks.PreToolUse[0].matcher, '*', 'every tool reaches the guard; it lets read-only tools pass');
    assert.equal(hooks.PostToolUse[0].matcher, 'AskUserQuestion');
    fs.writeFileSync(path.join(s.ws, '.claude', 'revxl', 'fewzhun.json'), '{ broken');
    assert.equal(deny({ tool_name: 'Bash', tool_input: { command: 'ls -la' } }), null, 'a config typo does not stop ordinary work');
    assert.match(deny({ tool_name: 'Write', tool_input: { file_path: path.join(s.ws, '.claude', 'revxl', 'fewzhun.json'), content: '{}' } }).permissionDecisionReason, /does not load/);
    assert.equal(deny({ tool_name: 'Write', tool_input: { file_path: path.join(dir, 'approvals.jsonl'), content: '{}' } }).permissionDecision, 'deny');
  } finally { s.done(); }
});

test('github PR: a merge approves the notes it adds or changes as merged, by the merged_by login, read from the GitHub API over HTTPS (never a gh binary); no repo or token means not available', async () => {
  const s = ghInstall([{ channel: 'github', id: 'owner-login', name: 'Owner' }]);
  try {
    const v = noteText('brake-tip');
    const calls = [];
    const files = [{ filename: 'vault/70-Tips/brake.md', status: 'modified' }, { filename: 'vault/70-Tips/img.png', status: 'added' }, { filename: 'vault/90-Other/x.md', status: 'added' },
      { filename: 'vault/70-Tips/gone.md', status: 'modified' }, { filename: 'vault/70-Tips/old.md', status: 'removed' }];
    const fetch = fakeGitHub({ '/repos/o/r/pulls/12': { merged: true, merged_by: { login: 'Owner-Login' }, merge_commit_sha: 'abc123' }, '/repos/o/r/pulls/12/files?per_page=100&page=1': files,
      '/repos/o/r/contents/vault/70-Tips/brake.md?ref=abc123': v, '/repos/o/r/pulls/13': { merged: false, merged_by: null, merge_commit_sha: null }, '/repos/o/r/pulls/13/files?per_page=100&page=1': [] }, calls);
    const cfg = s.ghCfg;
    assert.equal(github.detect(cfg), true);
    assert.equal(github.detect({ ...cfg, approvals: { ...cfg.approvals, github: { repo: 'o/r', token_file: path.join(s.home, 'missing') } } }), false);
    // a fake gh on PATH is never asked: the runner only answers git rev-parse
    const ghBin = []; const runner = (cmd, args, o) => { if (cmd === 'gh') ghBin.push(args); return s.runner(cmd, args, o); };
    const got = await github.collect(cfg, { prs: [12, 13, 14, '1; rm -rf /'], fetch, runner });
    assert.deepEqual(got.map((d) => [d.id, d.sha, d.approver_id, d.receipt]), [['brake-tip', noteSha(v), 'Owner-Login', { repo: 'o/r', pr: 12, merge_commit: 'abc123' }]]);
    assert.deepEqual(got.problems.map((p) => [String(p.pr), p.reason.split(':')[0]]), [['12', 'vault/70-Tips/gone.md'], ['13', 'not merged'], ['14', 'no PR 14 in o/r'], ['1; rm -rf /', 'not a PR number']]);
    assert.ok(calls.includes('/repos/o/r/pulls/12') && !calls.some((c) => c.includes('old.md')), 'removed files are not read');
    assert.deepEqual(ghBin, []);
    const r = record(s.cfg, got[0], s.opts);
    assert.equal(r.ok, true, r.reason);
    assert.equal(r.row.approver_name, 'Owner');
    assert.equal((await github.verify(cfg, r.row, { fetch, runner })).ok, true);
    const noList = { ...cfg, approvals: { ...cfg.approvals, approvers: [], allow_any: true } };
    assert.match((await github.verify(noList, r.row, { fetch, runner })).reason, /is not an approver/, 'the merger must be a listed login, even with allow_any');
    // the token never reaches an error
    const down = async () => { throw new Error(`connect failed with ${GH_TOKEN}`); };
    const gone = await github.collect(cfg, { prs: [12], fetch: down, runner });
    assert.ok(gone.problems[0].reason.includes('<token>') && !JSON.stringify(gone.problems).includes(GH_TOKEN));
  } finally { s.done(); }
});
