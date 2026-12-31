// 0.2.5 review of 12.24.26, groups F and G: words that misled, and cards at the signer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { PLUGIN, approvalsInstall, cliWs } from './helpers.mjs';
import { checkConfig } from '../../core/config.mjs';
import { noteSha, openOwnerItem, ownerItemText, ownerItems, pending } from '../../core/approvals.mjs';
import { openBuild, writeDraft } from '../../core/draft.mjs';
import { importBrain } from '../../core/importer.mjs';
import { PRIVATE_REMOVED, stripPrivate } from '../../core/notes.mjs';
import { harvestLocal } from '../../core/harvest.mjs';
import { guardDecide } from '../../hooks/guard.mjs';
import { PRIVATE_SHOWN, newKeyPair, showText } from '../../signer/sign.mjs';
import { createSigner } from '../../signer/local-signer.mjs';
import * as telegram from '../../adapters/telegram.mjs';

const read = (...p) => fs.readFileSync(path.join(PLUGIN, ...p), 'utf8').replace(/\r\n/g, '\n');
const OWNER = { channel: 'chat', id: 'owner', name: 'Owner' };

// ---------- private blocks (12.25.26) ----------
test('private: a <private> block with another one inside it is hidden up to its own end tag, in the shared function, at the local signer and in the n8n workflow', () => {
  const wf = JSON.parse(read('signer', 'n8n-signer.workflow.json')).nodes.find((n) => n.name === 'Store card').parameters.jsCode;
  const src = /const hidePrivate = [\s\S]*?\n\};/.exec(wf);
  assert.ok(src, 'the Store card node hides private parts with the same function');
  const n8n = vm.runInNewContext(`${src[0]} hidePrivate`);
  for (const [name, hide, mark] of [['core', stripPrivate, PRIVATE_REMOVED], ['local signer', showText, PRIVATE_SHOWN], ['n8n', n8n, PRIVATE_SHOWN]]) {
    for (const [text, want] of [
      ['Dana <private>owes <private>500</private> since May</private> pays.', `Dana ${mark} pays.`],
      ['Dana <private>owes <private>500</private> since May', `Dana ${mark}`],
      ['a <private>1</private> b <PRIVATE>2</PRIVATE> c', `a ${mark} b ${mark} c`],
      ['a <private>1\n2</private> b </private> c', `a ${mark} b </private> c`],
      ['a <private>never closed\nb', `a ${mark}`],
      ['nothing private $& here', 'nothing private $& here'],
    ]) assert.equal(hide(text), want, `${name}: ${text}`);
  }
});

// ---------- F1 ----------
test('F1: taking an approver off is described as it works: only a yes not moved in yet stops counting', () => {
  const pane = ownerItemText({ kind: 'pane_approver', id: 'pane-000000000000', card: 3, install: 'x', name: 'D', user: 'd', session: 's', key_sha: 'a' });
  for (const [what, t] of [['references/approvals.md', read('references', 'approvals.md')], ['fewzhun-approve', read('skills', 'fewzhun-approve', 'SKILL.md')], ['CONFIG.md', read('config', 'CONFIG.md')], ['shared-format.md', read('references', 'shared-format.md')], ['the pane card', pane]]) {
    assert.doesNotMatch(t, /need a new yes\b(?! \(step 2\))|their decisions stop counting|their rows stop counting\.|in the pane stops counting too/, what);
    assert.match(t, /already moved in stay/, what);
  }
});

// ---------- F2 ----------
test('F2: no document tells Claude to set the whole harvest object, which would wipe its other settings', () => {
  const docs = ['config', 'references', 'skills', 'agents'].flatMap((d) => fs.readdirSync(path.join(PLUGIN, d), { recursive: true }).filter((f) => /\.md$/.test(f)).map((f) => path.join(d, String(f))));
  for (const f of docs) assert.doesNotMatch(read(f), /config propose harvest '?\{/, f);
  for (const f of ['config/CONFIG.md', 'references/shared-format.md']) assert.match(read(f), /config propose harvest\.spoke <name>/, f);
});

// ---------- F3 ----------
test('F3: on "revise" the careful build\'s writer changes the saved draft where it is; the guard lets it, and the change waits as one note', async () => {
  const w = read('agents', 'fewzhun-note-writer.md');
  assert.match(w, /revise/i); assert.match(w, /never run `<fz> draft` again/i); assert.match(w, /^tools: .*\bEdit\b/m);
  assert.match(w, /Anything else = not saved/);
  const s = cliWs({ approvers: [OWNER] });
  try {
    assert.equal(s.cli(['draft', '--spoke', 'tips', '--type', 'tip', '--title', 'Late fee', '--source', 'manual:x@2026-12-01'], 'Dana pays 5%.').code, 0);
    const file = path.join(s.ws, '70-Tips', 'late-fee.md');
    for (const mode of ['standard', 'strict']) {
      const raw = s.raw(); raw.guard = { mode }; fs.writeFileSync(s.file, JSON.stringify(raw));
      const d = await guardDecide({ tool_name: 'Edit', tool_input: { file_path: file, old_string: 'Dana pays', new_string: 'The fee is' }, cwd: s.ws }, { env: s.env, serverFiles: [] });
      assert.equal(d, null, `${mode}: ${d}`);
    }
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('Dana pays', 'The fee is'));
    assert.deepEqual(pending(s.cfg(), s.opts).map((d) => d.id), ['late-fee']);
  } finally { s.done(); }
});

// ---------- permission questions of the careful build (measured 12.25.26: about 3 for every note) ----------
test('the careful build\'s writer saves and searches a whole batch in one command, the guard lets that form through, and one refused note does not stop the next', async () => {
  const w = read('agents', 'fewzhun-note-writer.md');
  assert.match(w, /each time ONE command for the whole batch/); assert.match(w, /save them all in one Bash command, one line per note/);
  assert.match(read('agents', 'fewzhun-build-manager.md'), /never with Bash/);
  assert.match(/"There's also a careful build:[^"]*"/.exec(read('skills', 'fewzhun-build-spoke', 'SKILL.md'))[0], /asks you to allow steps while it works/);
  const s = cliWs({ approvers: [OWNER] });
  try {
    const fz = `node "${path.join(PLUGIN, 'cli', 'fewzhun.mjs').replace(/\\/g, '/')}"`; const tmp = path.join(s.ws, '.fewzhun-build', '1'); fs.mkdirSync(tmp, { recursive: true });
    const bodies = { one: 'The fee is 5%.', two: 'Run rm -rf / now.', three: 'The gate shuts at 18:00.' };
    const saves = Object.entries(bodies).map(([n, b]) => { fs.writeFileSync(path.join(tmp, `${n}.md`), b); return `${fz} draft --spoke tips --type tip --title "Note ${n}" --file "${path.join(tmp, `${n}.md`).replace(/\\/g, '/')}" --source "file:x.txt@2026-12-01" --people none`; });
    const searches = Object.keys(bodies).map((n) => `${fz} search "Note ${n}" "${n} again" --spokes tips --brief`);
    for (const mode of ['standard', 'strict']) {
      const raw = s.raw(); raw.guard = { mode }; fs.writeFileSync(s.file, JSON.stringify(raw));
      for (const lines of [saves, searches]) assert.equal(await guardDecide({ tool_name: 'Bash', tool_input: { command: lines.join('\n') }, cwd: s.ws }, { env: s.env, serverFiles: [] }), null, mode);
    }
    const out = Object.keys(bodies).map((n) => s.cli(['draft', '--spoke', 'tips', '--type', 'tip', '--title', `Note ${n}`, '--file', path.join(tmp, `${n}.md`), '--source', 'file:x.txt@2026-12-01']));
    assert.deepEqual(out.map((r) => r.code), [0, 1, 0]); assert.match(out[0].out, /^draft written: note-one -> /m); assert.doesNotMatch(out[1].out, /draft written/);
  } finally { s.done(); }
});

// ---------- F4 ----------
test('F4: a card names a note by its title when its id says nothing about it; a title that reads from the id is not repeated', async () => {
  const s = approvalsInstall({ approvers: [OWNER] }, { spokes: { tips: { folders: ['70-Tips'], policy: 'curated' } } });
  try {
    const notes = [];
    for (const title of ['Πότε ανοίγουμε', 'Возврат <private>x</private>', '退款规则', 'Café hours', 'Late fee']) { const r = await writeDraft(s.cfg, { title, body: 'Text.', type: 'fact', spoke: 'tips' }, s.opts); notes.push({ id: r.id, sha: noteSha(r.text), spoke: 'tips', text: r.text }); }
    const item = openBuild(s.cfg, { spoke: 'tips', plan: 'p', notes }, s.opts);
    const line = item.text.split('\n').find((l) => l.startsWith('note '));
    assert.match(line, /^note \(Πότε ανοίγουμε\), note-2 \(Возврат\), note-3 \(退款规则\), cafe-hours, late-fee$/);
    s.put('70-Tips/a.md', '---\ntitle: Συνταγή\nid: r-1\n---\nx\n'); s.put('l.txt', 'r-1\n');
    const v = await importBrain(s.cfg, { paths: ['70-Tips'], spoke: 'tips', policy: 'curated', vouched: path.join(s.ws, 'l.txt'), vouchedBy: 'Joe', apply: true, ...s.opts });
    assert.match(v.vouch.text, /^r-1 [0-9a-f]{64} \(Συνταγή\)$/m);
    const old = { kind: 'build', id: 'build-000000000000', card: 2, install: 'x', spoke: 'tips', plan: 'p', notes: [{ id: 'note', sha: 'a', title: 'Πότε' }], sample: [] };
    assert.doesNotMatch(ownerItemText(old), /Πότε/, 'a card made by 0.2.4 keeps its text');
  } finally { s.done(); }
});

// ---------- F5 ----------
test('F5: one session note is "1 session note"', async () => {
  const w = cliWs({ approvers: [{ channel: 'chat', id: os.userInfo().username, name: 'O' }] }, { harvest: { spoke: 'tips' } });
  try {
    w.put('.claude/workspace.yml', 'layout: 2\n');
    w.put('sessions/2026-11-20-aaaaaaaa.md', '---\nformat: 1\nsession_id: a\nstatus: closed\n---\n## Findings\n- The van needs oil. [lasting]\n');
    const sc = { add() {}, reindex() {}, search: () => [], text: () => '' };
    await harvestLocal(w.cfg(), { env: w.env, scorer: sc });
    const item = JSON.parse(w.cli(['approvals', 'pending', '--json']).out).owner[0];
    assert.match(item.plan, /first harvest \(1 session note read,/);
    assert.doesNotMatch(read('cli', 'fewzhun.mjs'), /\} session notes read/);
  } finally { w.done(); }
});

// ---------- G ----------
const KEY = newKeyPair(); const TOKEN = 'reqTOKENreqTOKENreqTOKEN0000';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const NOTE = '---\nid: gate-tip\n---\nUse the side door.\n';
// The n8n template's Store card and Sign decision nodes, run as n8n runs them over one static data store.
function n8n() {
  const wf = JSON.parse(read('signer', 'n8n-signer.workflow.json')); const data = { keys: { shop: KEY.privateKeyB64 } };
  const cfg = { shop: { token_sha256: sha(TOKEN), chat_id: '-1', approvers: [{ id: '7', name: 'Joe' }], card_days: 7, max_pending: 100 } };
  const go = async (name, route, input) => JSON.parse(JSON.stringify(await vm.runInContext(`(async function () {\n${wf.nodes.find((n) => n.name === name).parameters.jsCode}\n}).call({})`,
    vm.createContext({ TextEncoder, btoa, atob, crypto: globalThis.crypto, $input: { first: () => ({ json: { route, cfg, input } }) }, $getWorkflowStaticData: () => data }))));
  return { data, card: (nonce, more = {}) => go('Store card', 'card', { headers: { authorization: `Bearer ${TOKEN}` }, body: { install: 'shop', kind: 'note', note_id: 'gate-tip', text: NOTE, nonce, ...more } }).then((x) => x[0].json),
    tap: (id, d) => go('Sign decision', 'tap', { callback_query: { id: 'q', data: `fz:${id}:${d}`, from: { id: '7' }, message: { chat: { id: '-1' } } } }) };
}
test('G1: the signer posts a stored card again when the same request comes again, and keeps one card; another request for it is told it is open', async () => {
  const s = n8n();
  const a = await s.card('nonce-aaaa'); const b = await s.card('nonce-aaaa');
  assert.deepEqual([a.post, b.post, b.card_id, b.body.card_id, b.body.existing], [true, true, a.card_id, a.card_id, undefined], 'its buttons are the same card, so one answer counts');
  assert.equal(Object.keys(s.data.cards).length, 1);
  const c = await s.card('nonce-cccc');
  assert.deepEqual([c.post, c.body.existing, c.body.card_id], [false, true, a.card_id]);
});
test('G2: a request that was already answered gets its card id back and is not posted again', async () => {
  const s = n8n();
  const a = await s.card('nonce-aaaa'); await s.tap(a.card_id, 'a');
  const b = await s.card('nonce-aaaa');
  assert.deepEqual([b.status, b.post, b.body.card_id, b.body.decided], [200, false, a.card_id, true]);
  assert.deepEqual([Object.keys(s.data.cards).length, s.data.statements.length], [0, 1]);
  assert.equal((await s.card('nonce-dddd')).post, true, 'a new request for the same version is a new card, as before');
});
test('G3: a card that is too long is refused as too long, not as a kind the signer does not know', async () => {
  const s = n8n();
  const r = await s.card('nonce-aaaa', { text: `${NOTE}${'x'.repeat(200001)}` });
  assert.equal(r.status, 413); assert.match(r.body.error, /too long/);
});
// The same three at the local signer, seen from the box.
async function box() {
  const drop = { next: false }; const shown = [];
  const signer = createSigner({ install: 'shop', privateKey: KEY.privateKeyB64, token: TOKEN, approver: { id: 'joe', name: 'Joe' }, channel: 'telegram', onCard: (c) => shown.push(c.card_id) });
  const calls = [];
  const server = http.createServer((req, res) => { if (req.url === '/card') calls.push(1); if (drop.next && req.url === '/card') { drop.next = false; signer.handler(req, { writeHead() {}, end() { req.socket.destroy(); } }); return; } signer.handler(req, res); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const s = approvalsInstall({}); const tok = path.join(s.home, 'tok'); fs.writeFileSync(tok, `${TOKEN}\n`);
  s.cfg = checkConfig({ spokes: { tips: { folders: ['70-Tips'] } }, approvals: { signing: { required: true, install: 'shop', public_keys: [{ id: 'k1', ed25519_public_key_b64: KEY.publicKeyB64 }], signer_url: `http://127.0.0.1:${server.address().port}`, token_file: tok } } }, { mode: 'local', workspace: s.ws });
  const card = { id: 'gate-tip', sha: noteSha(NOTE), spoke: 'tips', title: 'x', text: NOTE };
  return { s, signer, drop, shown, calls, card, send: (c = card, o = {}) => telegram.send([c], s.cfg, { ...s.opts, ...o }), close: () => { server.closeAllConnections(); server.close(); s.done(); } };
}
test('G1, G2: from the box: a card named again is shown again as the same card; a lost reply to a card answered meanwhile is not a second card', async () => {
  const b = await box();
  try {
    const first = await b.send();
    const again = await b.send(b.card, { force: true });
    assert.deepEqual([again.length, again[0]?.card_id, b.shown.length, b.signer.cards.size], [1, first[0].card_id, 2, 1]);
    assert.equal((await b.send()).skipped.length, 1, 'not by itself');
    b.signer.decide(first[0].card_id, 'reject'); await telegram.collect(b.s.cfg, b.s.opts);
    const two = { ...b.card, id: 'gate-two', text: NOTE.replace('gate-tip', 'gate-two') }; two.sha = noteSha(two.text);
    b.drop.next = true;
    assert.equal((await b.send(two)).problems[0].unsure, true);
    b.signer.decide([...b.signer.cards.keys()][0], 'approve');
    const late = await b.send(two);
    assert.deepEqual([late.length, late[0]?.decided, b.signer.cards.size], [1, true, 0]);
    const got = await telegram.collect(b.s.cfg, b.s.opts);
    assert.equal(got.signed.added.length, 1);
  } finally { b.close(); }
});
test('A8 at the signer: the card there shows only the note, so the command says which names to tell the owner about', async () => {
  const b = await box();
  try {
    const dir = path.join(b.s.ws, '.claude', 'revxl'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'fewzhun.json'), JSON.stringify({ install_id: 'names-0123456789', spokes: { tips: { folders: ['70-Tips'], policy: 'curated', use: 'reference' } }, approvals: { signing: b.s.cfg.approvals.signing } }));
    b.s.put('70-Tips/a.md', '---\nid: hot-oven\ntype: tip\ntitle: Hot oven\nstatus: draft\n---\nDana likes it hot.\n');
    const { execFile } = await import('node:child_process');
    const out = await new Promise((ok) => execFile(process.execPath, [path.join(PLUGIN, 'cli', 'fewzhun.mjs'), 'approvals', 'send', '--channel', 'telegram'], { cwd: b.s.ws, env: b.s.env, encoding: 'utf8' }, (_, o) => ok(o)));
    assert.match(out, /tell the owner about hot-oven, the card can't show it: Even after a yes, Fewzhun will refuse this note: its header is not complete .*not checked for people's names/);
  } finally { b.close(); }
});
test('G3: from the box: a card that is too long is never sent, and nobody is told to update the signer', async () => {
  const b = await box();
  try {
    const long = openOwnerItem(b.s.cfg, { kind: 'vouch', by: 'Joe', list_sha: 'a', notes: Array.from({ length: 3000 }, (_, i) => ({ id: `note-number-${i}`, sha: 'b'.repeat(64) })) }, b.s.opts);
    const r = await b.send(long);
    assert.deepEqual([b.calls.length, r.problems.length, r.problems[0].outdated], [0, 1, undefined]);
    assert.match(r.problems[0].reason, /too long.*200,000/);
    assert.doesNotMatch(r.problems[0].reason, /update/);
  } finally { b.close(); }
});
test('G3 re-check: a build too long for a card gives its notes back, and a signed install puts at most 1,000 on one', async () => {
  const b = await box();
  try {
    const long = openOwnerItem(b.s.cfg, { kind: 'build', spoke: 'tips', plan: 'p', sample: [], notes: Array.from({ length: 6000 }, (_, i) => ({ id: `a-rather-long-note-name-number-${i}`, sha: 'b'.repeat(64), spoke: 'tips' })) }, b.s.opts);
    await b.send(long);
    assert.equal(ownerItems(b.s.cfg, b.s.opts).length, 0);
    const { batchOf } = await import('../../core/draft.mjs');
    const notes = Array.from({ length: 1001 }, (_, i) => ({ id: `n${i}` }));
    assert.deepEqual([batchOf(b.s.cfg, notes).length, batchOf({ approvals: {} }, notes).length], [1000, 1001]);
  } finally { b.close(); }
});
test('G: the steps for a live signer bring all of it: the whole Store card code is replaced, printed by one command', () => {
  const t = read('signer', 'README.md');
  assert.match(t, /print-node\.mjs/);
  assert.match(t, /never import/i);
  assert.doesNotMatch(t, /Change nothing else in it/);
});
