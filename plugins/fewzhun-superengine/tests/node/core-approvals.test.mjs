// core/approvals.mjs: the approver check, sha binding, unnamed legacy rows, nonce requests, the
// lock, pending drafts, and the approval card with Jev's shadow suggestion. tests/mutation/approvals.mjs
// reverts each guard and checks that exactly the tests named there go red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { approvalsInstall as install, tgRecord } from './helpers.mjs';
import { createSearch } from '../../core/search.mjs';
import { readShadow, shadowFile } from '../../core/decide.mjs';
import {
  UNNAMED, approvalPaths, buildCard, cardText, checkApprover, latestDecision, legacyUnnamed, newNonce, noteSha, openRequest, pending, readLog, readRequest, record,
} from '../../core/approvals.mjs';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const SHA = 'a'.repeat(64);
const SHA2 = 'b'.repeat(64);

const TG = { channel: 'telegram', id: '1001', name: 'Owner' };
const dec = (over = {}) => ({ id: 'brake-tip', sha: SHA, spoke: 'tips', decision: 'approve', channel: 'telegram', approver_id: '1001', receipt: { message_id: 7 }, ...over });

test('approver check: a listed id records under its listed name; an unlisted id is refused with a clear reason and writes nothing', () => {
  const s = install({ approvers: [TG] });
  try {
    const ok = record(s.cfg, dec({ approver_name: 'Someone Else' }), s.opts);
    assert.equal(ok.ok, true, ok.reason);
    assert.equal(ok.row.approver_id, '1001');
    assert.equal(ok.row.approver_name, 'Owner', 'the name comes from the install list, not the channel');
    const no = record(s.cfg, dec({ approver_id: '2002', approver_name: 'Stranger', receipt: { message_id: 8 } }), s.opts);
    assert.equal(no.ok, false);
    assert.match(no.reason, /telegram user 2002 \(Stranger\) is not an approver for this install/);
    assert.match(no.reason, /approvals\.approvers/);
    const wrongChannel = record(s.cfg, dec({ channel: 'github', approver_id: '1001', receipt: { pr: 3 } }), s.opts);
    assert.equal(wrongChannel.ok, false, 'listed on telegram is not listed on github');
    assert.equal(readLog(s.cfg, s.opts).length, 1);
  } finally { s.done(); }
});

test('allow_any: any id on the channel records, still by its id; a decision with no id is refused even then', () => {
  const s = install({ allow_any: true });
  try {
    const r = record(s.cfg, dec({ approver_id: 4242, approver_name: 'Crew' }), s.opts);
    assert.equal(r.ok, true, r.reason);
    assert.deepEqual([r.row.approver_id, r.row.approver_name], ['4242', 'Crew']);
    for (const id of [undefined, null, '', '  ']) {
      const no = record(s.cfg, dec({ approver_id: id, receipt: { message_id: 99 } }), s.opts);
      assert.equal(no.ok, false);
      assert.match(no.reason, new RegExp(UNNAMED));
    }
    const gh = install({ approvers: [{ channel: 'github', id: 'Owner-Login', name: 'O' }] });
    const only = install({ approvers: [TG], channels: ['github'] });
    try {
      assert.equal(checkApprover(gh.cfg, 'github', 'owner-login').ok, true, 'GitHub logins ignore case');
      assert.equal(checkApprover(only.cfg, 'telegram', '1001').ok, false, 'a channel left out of approvals.channels is refused');
    } finally { gh.done(); only.done(); }
  } finally { s.done(); }
});

test('sha binding: an approval counts only for the exact version; an edited draft is pending again; CRLF and BOM are the same version', () => {
  const s = install({ approvers: [TG] });
  try {
    const v1 = s.put('70-Tips/brake.md', '---\nid: brake-tip\ntitle: Brake squeal\nstatus: draft\n---\nCheck the wear indicator first.\n');
    assert.equal(noteSha(v1), noteSha(`﻿${v1.replace(/\n/g, '\r\n')}`));
    assert.deepEqual(pending(s.cfg, s.opts).map((p) => p.id), ['brake-tip']);
    assert.equal(tgRecord(s.cfg, dec({ sha: noteSha(v1) }), s.opts).ok, true);
    assert.equal(latestDecision('brake-tip', noteSha(v1), s.cfg, s.opts)?.decision, 'approve');
    assert.deepEqual(pending(s.cfg, s.opts).map((p) => p.id), []);
    const v2 = s.put('70-Tips/brake.md', v1.replace('first', 'first, then the rotor'));
    assert.equal(latestDecision('brake-tip', noteSha(v2), s.cfg, s.opts), null, 'the approval was for the old version');
    assert.deepEqual(pending(s.cfg, s.opts).map((p) => [p.id, p.sha]), [['brake-tip', noteSha(v2)]]);
    assert.equal(latestDecision('other-id', noteSha(v1), s.cfg, s.opts), null, 'same text under another id is not approved');
  } finally { s.done(); }
});

test('unnamed rows never count: a log row without an approver id leaves the draft pending and decides nothing', () => {
  const s = install({ approvers: [TG] });
  try {
    const v1 = s.put('70-Tips/brake.md', '---\nid: brake-tip\nstatus: draft\n---\nbody\n');
    const p = approvalPaths(s.cfg, s.opts);
    fs.mkdirSync(p.dir, { recursive: true });
    fs.writeFileSync(p.log, `${JSON.stringify({ id: 'brake-tip', sha: noteSha(v1), spoke: 'tips', decision: 'approve', channel: 'telegram', by: 'telegram', at: '2026-09-18T10:00:00Z' })}\n`);
    assert.equal(latestDecision('brake-tip', noteSha(v1), s.cfg, s.opts), null);
    assert.deepEqual(pending(s.cfg, s.opts).map((x) => x.id), ['brake-tip']);
  } finally { s.done(); }
});

test('re-check: a row counts only while its approver is still listed, it carries its card nonce, and a Telegram row matches a card this install sent', () => {
  const s = install({ approvers: [TG, { channel: 'pane', id: 'owner', name: 'Owner' }] });
  try {
    const v1 = s.put('70-Tips/brake.md', '---\nid: brake-tip\nstatus: draft\n---\nbody\n');
    const sha = noteSha(v1);
    const log = approvalPaths(s.cfg, s.opts).log;
    const row = (over) => fs.appendFileSync(log, `${JSON.stringify({ v: 1, id: 'brake-tip', sha, spoke: 'tips', decision: 'approve', channel: 'telegram', approver_id: '1001', approver_name: 'Owner', at: '2026-12-01T00:00:00.000Z', receipt: { message_id: 7 }, ...over })}\n`);
    fs.mkdirSync(path.dirname(log), { recursive: true });
    row({});
    row({ nonce: 'forgednonce1' });
    row({ channel: 'pane', approver_id: 'owner', receipt: { session: 's', key_fp: 'x' } });
    assert.equal(latestDecision('brake-tip', sha, s.cfg, s.opts), null, 'no nonce, a nonce never sent, a pane row without a nonce: none counts');
    assert.deepEqual(pending(s.cfg, s.opts).map((p) => p.id), ['brake-tip']);
    assert.equal(tgRecord(s.cfg, dec({ sha }), s.opts).ok, true);
    assert.equal(latestDecision('brake-tip', sha, s.cfg, s.opts)?.approver_id, '1001');
    const off = { ...s.cfg, approvals: { ...s.cfg.approvals, approvers: [] } };
    assert.equal(latestDecision('brake-tip', sha, off, s.opts), null, 'taken off the list: the row stops counting');
  } finally { s.done(); }
});

test('legacy unnamed: 0.1.0 harvest rows (by: telegram) and bridge taps without a tapper id are reported, with file and line', () => {
  const s = install({ approvers: [TG], telegram: { mode: 'bridge', taps_file: '' } });
  const root = tmp('fz-appr-root-');
  try {
    const st = path.join(root, 'staging');
    fs.mkdirSync(st, { recursive: true });
    fs.writeFileSync(path.join(st, 'approvals.jsonl'), [
      { date: '2026-09-18', n: 1, id: 'call-back-rule', decision: 'approve', by: 'telegram', at: '2026-09-18T09:00:00' },
      { date: '2026-09-18', n: 2, id: 'old-price', decision: 'reject', by: 'telegram', at: '2026-09-18T09:01:00' },
    ].map((r) => JSON.stringify(r)).join('\n') + '\nnot json\n');
    fs.writeFileSync(path.join(st, 'taps.jsonl'), `${JSON.stringify({ date: '2026-09-19', n: 1, decision: 'approve', by: 'telegram' })}\n`);
    const taps = path.join(root, 'bridge-taps.jsonl');
    fs.writeFileSync(taps, [{ id: 'a-tip', sha: SHA, decision: 'approve', message_id: 5 }, { id: 'b-tip', sha: SHA, decision: 'approve', message_id: 6, tapper_id: 1001 }].map((r) => JSON.stringify(r)).join('\n') + '\n');
    const cfg = { ...s.cfg, mode: 'server', root, harvest: {}, approvals: { ...s.cfg.approvals, telegram: { mode: 'bridge', taps_file: taps } } };
    const got = legacyUnnamed(cfg, s.opts);
    assert.deepEqual(got.map((r) => [path.basename(r.source), r.line, r.id, r.decision, r.by]), [
      ['approvals.jsonl', 1, 'call-back-rule', 'approve', 'telegram'],
      ['approvals.jsonl', 2, 'old-price', 'reject', 'telegram'],
      ['taps.jsonl', 1, null, 'approve', 'telegram'],
      ['bridge-taps.jsonl', 1, 'a-tip', 'approve', null],
    ]);
    assert.ok(got.every((r) => r.reason === UNNAMED));
    assert.equal(latestDecision('call-back-rule', SHA, cfg, s.opts), null, 'reported, never counted');
  } finally { s.done(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('nonce: a decision must match its open request (note, version, channel); a used or unknown nonce is refused; chat needs one', () => {
  const s = install({ approvers: [TG, { channel: 'chat', id: 'owner', name: 'Owner' }] });
  try {
    const card = { id: 'brake-tip', sha: SHA, spoke: 'tips', title: 'Brake' };
    const n = openRequest(s.cfg, card, 'telegram', {}, s.opts).nonce;
    assert.equal(readRequest(s.cfg, n, s.opts).sha, SHA);
    assert.match(record(s.cfg, dec({ nonce: n, sha: SHA2 }), s.opts).reason, /does not match/);
    assert.match(record(s.cfg, dec({ nonce: n, id: 'other-tip' }), s.opts).reason, /does not match/);
    assert.match(record(s.cfg, dec({ nonce: n, channel: 'chat', approver_id: 'owner', receipt: { nonce: n } }), s.opts).reason, /does not match/);
    assert.match(record(s.cfg, dec({ nonce: newNonce() }), s.opts).reason, /no open request/);
    assert.equal(record(s.cfg, dec({ nonce: n }), s.opts).ok, true);
    assert.equal(readRequest(s.cfg, n, s.opts), null, 'closed by the decision');
    assert.match(record(s.cfg, dec({ nonce: n, decision: 'reject', receipt: { message_id: 8 } }), s.opts).reason, /no open request/);
    assert.match(record(s.cfg, dec({ channel: 'chat', approver_id: 'owner', receipt: { x: 1 } }), s.opts).reason, /needs the nonce/);
    assert.equal(readLog(s.cfg, s.opts).length, 1);
  } finally { s.done(); }
});

test('record: the same receipt twice is one row; bad decision, id, sha, spoke or a missing receipt are refused', () => {
  const s = install({ approvers: [TG] });
  try {
    assert.equal(record(s.cfg, dec(), s.opts).ok, true);
    const again = record(s.cfg, dec(), s.opts);
    assert.equal(again.duplicate, true);
    assert.equal(readLog(s.cfg, s.opts).length, 1);
    for (const [bad, rx] of [[{ decision: 'maybe' }, /approve or reject/], [{ id: 'Bad Id' }, /not a note id/], [{ sha: 'abc' }, /version/],
      [{ spoke: 'nope' }, /no spoke/], [{ receipt: null }, /no receipt/], [{ receipt: {} }, /no receipt/], [{ channel: 'fax' }, /not an approval channel/]]) {
      const r = record(s.cfg, dec(bad), s.opts);
      assert.equal(r.ok, false, JSON.stringify(bad));
      assert.match(r.reason, rx);
    }
  } finally { s.done(); }
});

test('lock: records from 6 processes at once all land as whole lines', async () => {
  const s = install({ allow_any: true });
  try {
    const url = pathToFileURL(path.join(PLUGIN, 'core', 'approvals.mjs')).href;
    const cfgUrl = pathToFileURL(path.join(PLUGIN, 'core', 'config.mjs')).href;
    const script = `const { record } = await import(${JSON.stringify(url)}); const { checkConfig } = await import(${JSON.stringify(cfgUrl)});
const cfg = checkConfig(${JSON.stringify({ spokes: { tips: { folders: ['70-Tips'] } }, approvals: { allow_any: true } })}, { mode: 'local', workspace: ${JSON.stringify(s.ws)} });
for (let i = 0; i < 15; i++) { const r = record(cfg, { id: 'tip-' + process.argv[1], sha: '${SHA}', spoke: 'tips', decision: 'approve', channel: 'telegram', approver_id: 'p' + process.argv[1], receipt: { i } }); if (!r.ok) throw new Error(r.reason); }`;
    await Promise.all([1, 2, 3, 4, 5, 6].map((k) => new Promise((res, rej) => {
      const c = spawn(process.execPath, ['--input-type=module', '-e', script, String(k)], { env: s.env, stdio: ['ignore', 'ignore', 'pipe'] });
      let err = ''; c.stderr.on('data', (d) => { err += d; });
      c.on('exit', (code) => (code === 0 ? res() : rej(new Error(err))));
    })));
    const text = fs.readFileSync(approvalPaths(s.cfg, s.opts).log, 'utf8');
    const rows = text.trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(rows.length, 90);
    assert.equal(new Set(rows.map((r) => `${r.id}/${r.receipt.i}`)).size, 90);
  } finally { s.done(); }
});

test('pending: drafts only, first spoke wins, a draft without an id is listed apart', () => {
  const s = install({ approvers: [TG] });
  try {
    s.put('70-Tips/a.md', '---\nid: a-tip\nstatus: draft\n---\nA\n');
    s.put('70-Tips/b.md', '---\nid: b-tip\nstatus: active\n---\nB\n');
    s.put('70-Tips/c.md', '---\ntitle: no id\nstatus: draft\n---\nC\n');
    const p = pending(s.cfg, s.opts);
    assert.deepEqual(p.map((x) => [x.id, x.spoke, x.path]), [['a-tip', 'tips', '70-Tips/a.md']]);
    assert.deepEqual(p.noId, ['70-Tips/c.md']);
  } finally { s.done(); }
});

test('card: the closest shown note via search, Jev relation + contradicts as a suggestion only, and the decision logged next to them', async () => {
  const s = install({ approvers: [TG] });
  try {
    fs.mkdirSync(path.join(s.home, '.config', 'openrouter'), { recursive: true });
    fs.writeFileSync(path.join(s.home, '.config', 'openrouter', 'api_key'), 'sk-or-v1-test0000SECRETVALUE0000\n');
    s.put('70-Tips/old.md', '---\nid: brake-old\ntitle: Brake squeal (old)\nstatus: active\n---\nCheck pads.\n');
    const text = s.put('70-Tips/new.md', '---\nid: brake-new\ntitle: Brake squeal\nstatus: draft\n---\nCheck the wear indicator, then pads.\n');
    const engine = () => [{ path: '70-Tips/new.md', score: 1 }, { path: '70-Tips/old.md', score: 0.9 }];
    const searcher = createSearch(s.cfg, { engine, today: '2026-12-01' });
    const calls = [];
    const transport = async (url, key, body) => {
      calls.push(Object.keys(body.questions)[0]);
      const k = Object.keys(body.questions)[0];
      return { status: 200, json: { answers: { [k]: k === 'relation' ? { choice: 'update', confidence: 0.82 } : { noul: 0.71 } } } };
    };
    const jev = { transport, env: s.env, home: s.home };
    const card = await buildCard(s.cfg, { id: 'brake-new', spoke: 'tips', path: '70-Tips/new.md', text }, { searcher, jev });
    assert.deepEqual(calls, ['relation', 'contradicts']);
    assert.deepEqual(card.closest, { id: 'brake-old', title: 'Brake squeal (old)', path: '70-Tips/old.md' });
    assert.equal(card.sha, noteSha(text));
    assert.match(card.suggestion, /^Suggestion only, nothing acts on it: Jev reads this as update of "Brake squeal \(old\)" \(0\.82\); contradicts it: yes \(0\.71\)\. A person confirms any supersedes\.$/);
    assert.ok(cardText(card).includes('Check the wear indicator, then pads.'), 'the full note is on the card');
    assert.ok(!fs.readFileSync(path.join(s.ws, '70-Tips/old.md'), 'utf8').includes('superseded'), 'nothing acted on the suggestion');
    const n = openRequest(s.cfg, card, 'telegram', {}, s.opts).nonce;
    assert.equal(record(s.cfg, dec({ id: 'brake-new', sha: card.sha, nonce: n }), { ...s.opts, ...jev }).ok, true);
    const rows = readShadow(shadowFile(s.cfg, jev));
    assert.deepEqual(rows.map((r) => [r.question, r.normal]), [['relation', 'approve'], ['contradicts', 'approve']]);
    const plain = await buildCard(s.cfg, { id: 'brake-new', spoke: 'tips', text }, {});
    assert.equal(plain.suggestion, null, 'no searcher: no suggestion');
  } finally { s.done(); }
});

test('workspace move: approvals are kept by the config install_id, not the folder path; a config without one keeps the path key', async () => {
  const { checkConfig } = await import('../../core/config.mjs');
  const { workDir } = await import('../../core/engine.mjs');
  const s = install({ approvers: [TG] }, { install_id: 'ws0123456789abcd' });
  const moved = tmp('fz-moved-ws-');
  try {
    assert.equal(tgRecord(s.cfg, dec(), s.opts).ok, true);
    const raw = (more) => ({ spokes: { tips: { folders: ['70-Tips'] } }, approvals: { approvers: [TG] }, ...more });
    const after = checkConfig(raw({ install_id: 'ws0123456789abcd' }), { mode: 'local', workspace: moved });
    assert.equal(workDir(after, s.opts), workDir(s.cfg, s.opts), 'the same working folder after the move');
    assert.equal(latestDecision('brake-tip', SHA, after, s.opts)?.decision, 'approve', 'the approval survives the move');
    const noId = checkConfig(raw({}), { mode: 'local', workspace: moved });
    assert.notEqual(workDir(noId, s.opts), workDir(s.cfg, s.opts));
    assert.throws(() => checkConfig(raw({ install_id: '../x' }), { mode: 'local', workspace: moved }), /install_id must be/);
  } finally { s.done(); fs.rmSync(moved, { recursive: true, force: true }); }
});
