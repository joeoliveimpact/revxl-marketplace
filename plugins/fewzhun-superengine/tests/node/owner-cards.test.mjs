// 0.2.5 (EGM M3, plan P1): no owner card can hide text from the person who approves it. A signer hides what sits
// inside <private> tags, which is right for a note and wrong for a blocked command, a setting change, a build plan, a
// vouched list or a pane approver: the hidden part still took effect. Cards made now carry no "<" from a value, a
// signer hides private parts on note cards only, the pane lists owner items whole, and an open card from an older
// version that holds the tag is closed. An approval already given on an older card still counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { PLUGIN, approvalsInstall, plainCard } from './helpers.mjs';
import { loadConfig } from '../../core/config.mjs';
import * as approvals from '../../core/approvals.mjs'; // closeOutdated is new in 0.2.5: read from here, so the rest also runs against 0.2.4
import { approvalPaths, cacheSigned, closedOwnerItems, decisionIndex, noteSha, openOwnerItem, openRequest, ownerItemText, ownerItems, readOwnerItem } from '../../core/approvals.mjs';
import { proposeChange } from '../../core/spoke.mjs';
import { applySignedChanges } from '../../lib/loop.mjs';
import { bindCard, newKeyPair, signStatement } from '../../signer/sign.mjs';
import { createSigner } from '../../signer/local-signer.mjs';
import * as telegram from '../../adapters/telegram.mjs';
import * as pane from '../../adapters/pane.mjs';
import * as chat from '../../adapters/chat.mjs';

const KEY = newKeyPair();
const TOKEN = 'reqTOKENreqTOKENreqTOKEN0000';
const HIDDEN = '[private part hidden]';
// What every signer up to 0.2.4 does to every card, whatever its kind. A client's signer may still be that old.
const oldSigner = (t) => t.replace(/<private>[\s\S]*?(<\/private>|$)/gi, HIDDEN);

function install({ signed = true, url = 'http://127.0.0.1:9', approvals = {} } = {}) {
  const s = approvalsInstall({});
  const tok = path.join(s.home, 'signer-token'); fs.writeFileSync(tok, `${TOKEN}\n`);
  const raw = { install_id: 'cards-0123456789', spokes: { tips: { folders: ['70-Tips'] } }, approvals: { approvers: [{ channel: 'telegram', id: '1001', name: 'Owner' }], ...approvals,
    ...(signed ? { signing: { required: true, install: 'shop', public_keys: [{ id: 'k1', ed25519_public_key_b64: KEY.publicKeyB64 }], signer_url: url, token_file: tok } } : {}) } };
  s.file = path.join(s.ws, '.claude', 'revxl', 'fewzhun.json');
  fs.mkdirSync(path.dirname(s.file), { recursive: true }); fs.writeFileSync(s.file, JSON.stringify(raw));
  s.load = () => { s.cfg = loadConfig({ dir: s.ws, env: s.env }); return s.cfg; };
  s.found = () => ({ file: s.file, mode: 'local', workspace: s.ws });
  s.raw = () => JSON.parse(fs.readFileSync(s.file, 'utf8'));
  // An owner item as an older version stored it (no card marker, or the one it wrote).
  s.stored = (it) => { const dir = approvalPaths(s.cfg, s.opts).owner; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${it.id}.json`), `${JSON.stringify({ install: 'shop', created: new Date().toISOString(), ...it })}\n`); return readOwnerItem(s.cfg, it.id, s.opts); };
  let seq = 0;
  s.statement = (it, over = {}) => { const stmt = { v: 1, kind: it.kind, install: 'shop', note_id: it.id, note_sha: noteSha(ownerItemText(it)), decision: 'approve', approver_id: '1001', approver_name: 'Owner', channel: 'telegram',
    nonce: 'nonce0001', card_id: 'c0001', issued_at: new Date().toISOString(), epoch: 'e1', seq: ++seq, ...over }; return { stmt, sig: signStatement(stmt, KEY.privateKeyB64) }; };
  s.load();
  return s;
}
async function startSigner() {
  const signer = createSigner({ install: 'shop', privateKey: KEY.privateKeyB64, token: TOKEN, approver: { id: 'joe', name: 'Joe' } });
  const server = http.createServer(signer.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { signer, url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}
// The n8n template's Store card node, run as n8n runs it. -> the text the person reads.
async function n8nView(card) {
  const wf = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'signer', 'n8n-signer.workflow.json'), 'utf8'));
  const code = wf.nodes.find((n) => n.name === 'Store card').parameters.jsCode;
  const inst = { token_sha256: crypto.createHash('sha256').update(TOKEN).digest('hex'), chat_id: '-500' };
  const json = { route: 'card', cfg: { shop: inst }, input: { headers: { authorization: `Bearer ${TOKEN}` }, body: { install: 'shop', nonce: 'nonce0001', ...card } } };
  const ctx = vm.createContext({ TextEncoder, btoa, atob, crypto: globalThis.crypto, $input: { first: () => ({ json }) }, $getWorkflowStaticData: () => ({ keys: { shop: KEY.privateKeyB64 } }) });
  const out = await vm.runInContext(`(async function () {\n${code}\n}).call({})`, ctx);
  assert.equal(out[0].json.status, 200, JSON.stringify(out[0].json));
  return out.map((x) => x.json.text).join('') + plainCard(out[0].json.last);
}

const N = [{ id: 'brake-pads', sha: 'a'.repeat(64), spoke: 'tips' }];
// One item of every kind, the tag in each value a person could be shown; `must` = what may not be hidden.
const ITEMS = {
  guard_override: { it: { kind: 'guard_override', tool: 'Bash', cwd: '/srv/<private>shop', command: 'echo "<private>" ; rm notes/x.md', command_sha: 'b'.repeat(64), danger: 'writing <private> files', reason: 'it <private> removes a note' },
    must: ['rm notes/x.md', 'shop', 'files', 'removes a note', 'Approving lets exactly this call run once'] },
  config_change: { it: { kind: 'config_change', key: 'approvals', value: { approvers: [{ channel: 'telegram', id: '1001', name: 'Joe <private>' }], signing: { required: false }, allow_any: true }, before: { note: '<private>old' }, base_sha: 'd'.repeat(64) },
    must: ['"allow_any":true', '"required":false', 'old', 'config file before the change'] },
  build: { it: { kind: 'build', spoke: 'tips', plan: 'first build <private> and 40 more notes', notes: N, sample: [{ id: 'brake-pads', text: 'Pads squeal. <priv<b>ate>' }, { id: 'In / Out', text: 'In (1):\n- <private>x.md: kept' }] },
    must: ['and 40 more notes', 'manifest sha256', 'x.md: kept', 'Pads squeal.'] },
  vouch: { it: { kind: 'vouch', by: 'Joe <private>', list_sha: 'e'.repeat(64), notes: N }, must: ['list file sha256', `brake-pads ${'a'.repeat(64)}`] },
  pane_approver: { it: { kind: 'pane_approver', user: 'joe', name: 'Joe <PRIVATE>', session: 'wsse-pane', key_sha: 'f'.repeat(64) }, must: ["this computer's user joe", 'pane session: wsse-pane', `pane key sha256: ${'f'.repeat(64)}`] },
};

test('owner cards: no kind can hide text, on a signer of any age, in the n8n workflow, in the pane or in the chat', async () => {
  const s = install({ signed: false });
  try {
    for (const [kind, { it, must }] of Object.entries(ITEMS)) {
      const item = openOwnerItem(s.cfg, it, s.opts);
      assert.equal(noteSha(ownerItemText(readOwnerItem(s.cfg, item.id, s.opts))), item.sha, `${kind}: read back, the same text`);
      const views = { 'an old signer': oldSigner(item.text) };
      if (kind !== 'pane_approver') { // the signer has no pane card
        const b = bindCard({ kind, note_id: item.id, nonce: 'nonce0001', text: item.text });
        assert.ok(b.ok, `${kind}: ${b.error}`);
        views['the local signer'] = b.view;
        views['the n8n workflow'] = await n8nView({ kind, note_id: item.id, note_sha: item.sha, text: item.text });
      }
      views['the pane'] = pane.list(s.cfg, s.opts).items.find((x) => x.id === item.id).what;
      views['the chat'] = chat.send([item], s.cfg, s.opts)[0].show;
      for (const [where, view] of Object.entries(views)) {
        assert.ok(!view.includes(HIDDEN), `${kind} at ${where} hides text:\n${view}`);
        for (const m of must) assert.ok(view.includes(m), `${kind} at ${where} does not show "${m}":\n${view}`);
      }
    }
  } finally { s.done(); }
});

test('a signer from 0.2.5 shows an owner card whole even when the box sends the tag as it is (a box still on 0.2.4); a note card still hides its private parts', async () => {
  const text = 'Fewzhun owner setting change cfg-0123456789ab\nnew value: "Joe <private>, and anyone may approve"\n';
  const own = { kind: 'config_change', note_id: 'cfg-0123456789ab', nonce: 'nonce0001', text };
  for (const view of [bindCard(own).view, await n8nView(own)]) assert.ok(view.includes('<private>, and anyone may approve') && !view.includes(HIDDEN), view);
  const n = { kind: 'note', note_id: 'a-tip', nonce: 'nonce0001', text: '---\nid: a-tip\n---\nUse the side door. <private>Code 1234.</private>\n' };
  for (const view of [bindCard(n).view, await n8nView(n)]) assert.ok(view.includes(`Use the side door. ${HIDDEN}`) && !view.includes('1234'), view);
});

test('P1, end to end: a proposed change that switches signed approvals off after the tag is on the card the owner reads', async () => {
  const sg = await startSigner();
  const s = install({ url: sg.url });
  try {
    const a = s.raw().approvals;
    const item = openOwnerItem(s.cfg, proposeChange(s.found(), 'approvals', { ...a, approvers: [{ channel: 'telegram', id: '1001', name: 'Joe <private>' }], signing: { ...a.signing, required: false }, allow_any: true }), s.opts);
    const [sent] = await telegram.send([item], s.cfg, s.opts);
    const { view } = sg.signer.cards.get(sent.card_id);
    assert.ok(view.includes('"required":false') && view.includes('"allow_any":true') && !view.includes(HIDDEN), view);
    // and an approval of that text still applies exactly what was shown
    sg.signer.decide(sent.card_id, 'approve');
    await telegram.collect(s.cfg, s.opts);
    assert.deepEqual(applySignedChanges(s.cfg, s.opts).map((c) => [c.id, c.ok]), [[item.id, true]]);
    assert.equal(s.raw().approvals.approvers[0].name, 'Joe <private>', 'the value itself is applied as proposed, only the card escapes it');
  } finally { sg.close(); s.done(); }
});

// The texts 0.2.4 rendered (git tag fewzhun-superengine--v0.2.4), so an approval signed over them still verifies.
const G024 = { kind: 'guard_override', id: 'guard-0123456789ab', install: 'shop', tool: 'Bash', cwd: '/srv/shop', command: 'cat < in.txt', command_sha: 'b'.repeat(64), danger: 'writing a file', reason: 'it writes' };
const P024 = { kind: 'pane_approver', id: 'pane-0123456789ab', install: 'shop', user: 'joe', name: 'Joe', session: 'wsse-pane', key_sha: 'f'.repeat(64) };
test('card text version 3: items made now carry card: 3; a guard and a pane item stored by 0.2.4 keep their 0.2.4 text byte for byte', () => {
  const s = install({ signed: false });
  try {
    for (const { it } of Object.values(ITEMS)) assert.equal(readOwnerItem(s.cfg, openOwnerItem(s.cfg, it, s.opts).id, s.opts).card, 3, it.kind);
  } finally { s.done(); }
  assert.equal(noteSha(ownerItemText(G024)), '14e0eecda7931a3ba0b41a18f84e53432ad5da0877663ba1412043a5a17f686c');
  assert.equal(noteSha(ownerItemText(P024)), '53ed3f2f89480528405d8702ad48c812dcf601d0ac9f2e6b7971c53a00214103');
});

test('an older open card that holds the tag is closed: not listed, not answered, not applied, and the owner is told to have it proposed again; one without the tag stays open', () => {
  const s = install();
  try {
    const change = proposeChange(s.found(), 'approvals.approvers', [{ channel: 'telegram', id: '1001', name: 'Joe <private>' }, { channel: 'telegram', id: '6666', name: 'Someone' }]);
    const bad = s.stored({ ...change, id: 'cfg-aaaaaaaaaaaa' });
    const badBuild = s.stored({ kind: 'build', card: 2, id: 'build-aaaaaaaaaaaa', spoke: 'tips', plan: 'first build <private> and 40 more', notes: N, sample: [] });
    const fine = s.stored({ ...proposeChange(s.found(), 'graph.model', 'sonnet'), id: 'cfg-bbbbbbbbbbbb' });
    assert.deepEqual(ownerItems(s.cfg, s.opts).map((x) => x.id), ['cfg-bbbbbbbbbbbb'], 'only the card that hides nothing is open');
    assert.deepEqual([approvals.closeOutdated(s.cfg, s.opts), approvals.closeOutdated(s.cfg, s.opts)], [['build-aaaaaaaaaaaa', 'cfg-aaaaaaaaaaaa'], []], 'the command line says it once');
    // the owner taps Approve on the old cards anyway
    assert.equal(cacheSigned(s.cfg, [s.statement(bad), s.statement(badBuild), s.statement(fine)], s.opts).refused.length, 0);
    assert.equal(decisionIndex(s.cfg, s.opts).size, 0, 'the old build counts nothing');
    const res = applySignedChanges(s.cfg, s.opts);
    assert.deepEqual(res.map((c) => [c.id, c.ok]).sort(), [['build-aaaaaaaaaaaa', false], ['cfg-aaaaaaaaaaaa', false], ['cfg-bbbbbbbbbbbb', true]]);
    assert.match(res.find((c) => c.id === 'cfg-aaaaaaaaaaaa').reason, /could hide part of its text.*propose it again/);
    assert.equal(s.raw().approvals.approvers.length, 1, 'the hidden second approver was not added');
    assert.equal(decisionIndex(s.cfg, s.opts).size, 0, 'and it still counts nothing afterwards');
    assert.deepEqual(applySignedChanges(s.cfg, s.opts), [], 'told once');
  } finally { s.done(); }
});

test('an older open card that holds the tag cannot be answered in the chat either', () => {
  const user = 'owner';
  const s = install({ signed: false, approvals: { approvers: [{ channel: 'chat', id: user, name: 'Owner' }] } });
  try {
    const bad = s.stored({ ...proposeChange(s.found(), 'spokes.tips.description', 'x <private> y'), id: 'cfg-cccccccccccc' });
    const [a] = chat.send([{ ...bad, text: ownerItemText(bad), sha: noteSha(ownerItemText(bad)) }], s.cfg, s.opts);
    const q = a.ask.questions[0];
    const [r] = chat.fromHook(s.cfg, { tool_input: a.ask, tool_response: { answers: { [q.question]: 'Approve' } }, tool_use_id: 't1' }, { ...s.opts, user });
    assert.equal(r.ok, false);
    assert.match(r.reason, /propose it again/);
    assert.equal(s.raw().spokes.tips.description, undefined, 'nothing was applied');
  } finally { s.done(); }
});

test('an approval already given on an older card still counts after the update, tag or not', () => {
  const s = install();
  try {
    const b = s.stored({ kind: 'build', card: 2, id: 'build-dddddddddddd', spoke: 'tips', plan: 'first build <private> and more', notes: N, sample: [] });
    cacheSigned(s.cfg, [s.statement(b)], s.opts);
    // 0.2.4's pull closed it with the decision, as this row
    fs.appendFileSync(approvalPaths(s.cfg, s.opts).closed, `${JSON.stringify({ id: b.id, sha: noteSha(ownerItemText(b)), kind: 'build', decision: 'approve', applied: false, at: new Date().toISOString() })}\n`);
    assert.equal(decisionIndex(s.cfg, s.opts).get(`${N[0].id}\u0000${N[0].sha}`)?.decision, 'approve');
    assert.equal(closedOwnerItems(s.cfg, s.opts).length, 1);
  } finally { s.done(); }
});
