// 0.2.5 (EGM S5 to S7, S9, nits 4 and 5): what happens around a card at the signer. How long a one-time permission still
// lasts, a reply that got lost, an out-of-date signer, and shell characters in Telegram.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { execFile } from 'node:child_process';
import { PLUGIN, approvalsInstall } from './helpers.mjs';
import { loadConfig } from '../../core/config.mjs';
import { approvalPaths, guardCall, guardSha, openRequests, ownerItems } from '../../core/approvals.mjs';
import { guardDecide } from '../../hooks/guard.mjs';
import { applySignedChanges } from '../../lib/loop.mjs';
import { newKeyPair } from '../../signer/sign.mjs';
import { createSigner } from '../../signer/local-signer.mjs';
import * as telegram from '../../adapters/telegram.mjs';

const KEY = newKeyPair();
const TOKEN = 'reqTOKENreqTOKENreqTOKEN0000';
const NOTE = (id, status) => `---\ntitle: ${id}\nid: ${id}\naliases: []\ntype: tip\nstatus: ${status}\nsot_policy: strict\napplies_to: all-agents\nsources: [chat:s1@2026-11-30]\nsource_date: 2026-11-30\nlast_verified: 2026-11-30\nconfidence: high\ntags: []\n---\nUse the side door.\n`;
const CALL = { command: "sed -i 's/x/y/' .claude/revxl/fewzhun.json" };

// A signed local install and its signer. drop.next: the signer takes the next card, and its reply never arrives.
// refuse: every card is answered 400, as a signer does with a kind it does not know.
async function setup({ now, refuse = false } = {}) {
  const drop = { next: false };
  const signer = createSigner({ install: 'shop', privateKey: KEY.privateKeyB64, token: TOKEN, approver: { id: 'joe', name: 'Joe' }, channel: 'telegram', ...(now ? { now } : {}) });
  const server = http.createServer((req, res) => {
    if (refuse && req.url === '/card') { req.resume(); req.on('end', () => { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'a card needs kind, note_id, nonce and the full text' })); }); return; }
    if (drop.next && req.url === '/card') { drop.next = false; signer.handler(req, { writeHead() {}, end() { req.socket.destroy(); } }); return; }
    signer.handler(req, res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const s = approvalsInstall({});
  const tok = path.join(s.home, 'signer-token'); fs.writeFileSync(tok, `${TOKEN}\n`);
  s.file = path.join(s.ws, '.claude', 'revxl', 'fewzhun.json');
  fs.mkdirSync(path.dirname(s.file), { recursive: true });
  fs.writeFileSync(s.file, JSON.stringify({ install_id: 'cards-0123456789', spokes: { tips: { folders: ['70-Tips'] }, old: { folders: ['80-Old'], policy: 'curated' } }, approvals: { approvers: [{ channel: 'telegram', id: 'joe', name: 'Joe' }],
    signing: { required: true, install: 'shop', public_keys: [{ id: 'k1', ed25519_public_key_b64: KEY.publicKeyB64 }], signer_url: `http://127.0.0.1:${server.address().port}`, token_file: tok } } }));
  s.cfg = loadConfig({ dir: s.ws, env: s.env });
  s.signer = signer; s.drop = drop;
  s.cli = (args, input = '') => new Promise((res) => {
    const c = execFile(process.execPath, [path.join(PLUGIN, 'cli', 'fewzhun.mjs'), ...args], { cwd: s.ws, env: s.env, encoding: 'utf8', timeout: 60000 }, (e, out, err) => { let json = null; try { json = JSON.parse(out); } catch { /* text */ } res({ code: e ? e.code : 0, out, err, json }); });
    c.stdin.end(input);
  });
  s.guard = () => guardDecide({ tool_name: 'Bash', tool_input: CALL, cwd: s.ws }, { env: s.env, serverFiles: [] });
  s.sha = guardSha(guardCall('Bash', s.ws, CALL)).slice(0, 16);
  s.overrides = () => ownerItems(s.cfg, s.opts).filter((x) => x.kind === 'guard_override');
  s.close = () => { server.closeAllConnections(); server.close(); s.done(); };
  return s;
}
const theCard = (s) => { assert.equal(s.signer.cards.size, 1); return [...s.signer.cards.values()][0]; };

// ---------- S5 ----------
test('S5: approvals pull says how long an approved permission still lasts, and lists a live one an earlier pull already brought', async () => {
  const s = await setup();
  try {
    await s.guard();
    const sent = await s.cli(['guard', 'allow-once', s.sha]);
    assert.match(sent.out, /Ask the owner to say when they have tapped/);
    s.signer.decide(theCard(s).card_id, 'approve');
    // the server's 15-minute loop pulls first
    await telegram.collect(s.cfg, s.opts); applySignedChanges(s.cfg, s.opts);
    const pull = await s.cli(['approvals', 'pull']);
    assert.match(pull.out, /one-time guard permission guard-[0-9a-f]{12}: approved\. Run the blocked call again now, unchanged: .*\(about 10 minutes left\)/);
    const j = (await s.cli(['approvals', 'pull', '--json'])).json;
    assert.equal(j.permissions.length, 1);
    assert.ok(j.permissions[0].seconds_left > 500 && j.permissions[0].seconds_left <= 600);
    assert.equal(await s.guard(), null, 'and it is live');
    assert.equal((await s.cli(['approvals', 'pull'])).out.trim(), 'no new decisions', 'used: no longer listed');
  } finally { s.close(); }
});

test('S5: an approval pulled too late is reported as run out, with how to ask again, never as good to go', async () => {
  const s = await setup({ now: () => Date.now() - 11 * 60000 });
  try {
    await s.guard();
    await s.cli(['guard', 'allow-once', s.sha]);
    s.signer.decide(theCard(s).card_id, 'approve');
    const pull = await s.cli(['approvals', 'pull']);
    assert.match(pull.out, new RegExp(`approved, but too late to use: the owner approved it 11 minutes ago and it lasts 10 minutes.*guard allow-once ${s.sha} again`));
    assert.ok(!/Run the blocked call again now/.test(pull.out), pull.out);
    assert.deepEqual((await s.cli(['approvals', 'pull', '--json'])).json.permissions, []);
    assert.ok(await s.guard(), 'and the call is still blocked');
  } finally { s.close(); }
});

// ---------- S6 ----------
test('S6: the signer\'s reply is lost, the owner approves the card, and the approval counts', async () => {
  const s = await setup();
  try {
    await s.guard();
    s.drop.next = true;
    const r = await s.cli(['guard', 'allow-once', s.sha]);
    assert.equal(r.code, 1);
    assert.match(r.out, /not confirmed: .*may have reached the owner all the same.*Ask the owner whether the card is there/);
    s.signer.decide(theCard(s).card_id, 'approve');
    const pull = await s.cli(['approvals', 'pull']);
    assert.match(pull.out, /approved\. Run the blocked call again now/, pull.out);
    assert.equal(await s.guard(), null);
    assert.ok(await s.guard(), 'once');
  } finally { s.close(); }
});

test('S6 and nit 4: asking again after a lost reply is the same card and the same item, and its approval counts; after a signer that was down, one item, not one more per try', async () => {
  const s = await setup();
  try {
    await s.guard();
    s.drop.next = true;
    await s.cli(['guard', 'allow-once', s.sha]);
    const first = theCard(s);
    const again = await s.cli(['guard', 'allow-once', s.sha, '--json']);
    assert.equal(again.code, 0, again.out);
    assert.equal(again.json.sent[0].card_id, first.card_id, 'the signer answers with the card it has');
    assert.equal(theCard(s).nonce, first.nonce);
    assert.equal(s.overrides().length, 1);
    s.signer.decide(first.card_id, 'approve');
    await s.cli(['approvals', 'pull']);
    assert.equal(await s.guard(), null);
  } finally { s.close(); }
  const d = await setup();
  try {
    await d.guard();
    const gone = http.createServer(); await new Promise((r) => gone.listen(0, '127.0.0.1', r)); const { port } = gone.address(); await new Promise((r) => gone.close(r)); // nobody listens there now
    const raw = JSON.parse(fs.readFileSync(d.file, 'utf8'));
    fs.writeFileSync(d.file, JSON.stringify({ ...raw, approvals: { ...raw.approvals, signing: { ...raw.approvals.signing, signer_url: `http://127.0.0.1:${port}` } } }));
    for (let i = 0; i < 3; i++) { const r = await d.cli(['guard', 'allow-once', d.sha]); assert.match(r.out, /not sent yet \(.*not answering/); }
    assert.equal(d.overrides().length, 1);
    assert.equal(openRequests(d.cfg, d.opts).length, 0, 'nothing arrived, so nothing waits for an answer');
  } finally { d.close(); }
});

test('S6: a note whose card lost its reply is not posted twice', async () => {
  const s = await setup();
  try {
    s.put('70-Tips/a.md', '---\nid: a-tip\ntype: tip\ntitle: A\nstatus: draft\n---\nUse the side door.\n');
    s.drop.next = true;
    await s.cli(['approvals', 'send', '--channel', 'telegram']);
    const r = await s.cli(['approvals', 'send', '--channel', 'telegram']);
    assert.equal(r.code, 0, r.out);
    theCard(s);
    assert.match((await s.cli(['approvals', 'send', '--channel', 'telegram'])).out, /already open/);
  } finally { s.close(); }
});

// ---------- S9 ----------
test('S9: an out-of-date signer gives the same clear message for every kind of owner card, and no advice to try again', async () => {
  const s = await setup({ refuse: true });
  try {
    await s.guard();
    s.put('70-Tips/a.md', NOTE('a-tip', 'draft'));
    s.put('80-Old/b.md', NOTE('b-tip', 'active'));
    s.put('vouched.txt', 'b-tip\n');
    const runs = {
      'a one-time guard permission': await s.cli(['guard', 'allow-once', s.sha]),
      'an owner setting change': await s.cli(['config', 'propose', 'guard.mode', 'strict']),
      'a build': await s.cli(['draft', '--build', '--spoke', 'tips']),
      'a vouched import': await s.cli(['import', '80-Old', '--spoke', 'old', '--policy', 'curated', '--vouched', 'vouched.txt', '--vouched-by', 'Joe', '--one-by-one', '--apply']),
    };
    for (const [kind, r] of Object.entries(runs)) {
      const said = r.out + r.err;
      assert.equal(r.code, 1, `${kind}: ${said}`);
      assert.ok(said.includes(`the signer for this install has not been updated yet and does not know this kind of card (${kind})`), `${kind}: ${said}`);
      assert.match(said, /sending it again will not help/);
      assert.match(said, /ask whoever set up Fewzhun here to update the signer/);
      assert.ok(!/sends it later|again once the signer answers|not sent yet/.test(said), `${kind} advises a retry: ${said}`);
    }
    const bulk = await s.cli(['approvals', 'send', '--channel', 'telegram']);
    assert.match(bulk.out, /has not been updated yet and does not know this kind of card/);
    let left = []; try { left = fs.readdirSync(approvalPaths(s.cfg, s.opts).requests); } catch { /* none */ }
    assert.deepEqual(left, [], 'no request waits for a card nobody has');
  } finally { s.close(); }
});

// ---------- S7 ----------
// n8n's Telegram node sends text as Markdown unless it is told otherwise: one unpaired _ * or ` makes Telegram refuse the
// message, and paired ones vanish. As HTML only & < > need escaping. This reads the template and runs its expressions; the
// live signer test proves it in Telegram.
test('S7: the n8n template sends the text of a long card and the alert as HTML with & < > escaped, so shell characters arrive as written', () => {
  const wf = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'signer', 'n8n-signer.workflow.json'), 'utf8'));
  const text = 'rm *.md *.txt; echo `date` __init__ [a](b) ~x~ <private> a && b > c "q" \u003c';
  const decode = (h) => { assert.ok(!/<|>/.test(h) && !/&(?!amp;|lt;|gt;)/.test(h), `Telegram would refuse or format this: ${h}`); return h.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'); };
  const nodes = wf.nodes.filter((n) => n.type === 'n8n-nodes-base.telegram' && n.parameters.resource !== 'callback');
  assert.deepEqual(nodes.map((n) => n.name).sort(), ['Mark card', 'Send alert', 'Send buttons', 'Send card text']);
  for (const n of nodes) {
    assert.equal(n.parameters.additionalFields.parse_mode, 'HTML', n.name);
    if (['Mark card', 'Send buttons'].includes(n.name)) continue; // made as HTML in the Code nodes: signer-look.test.mjs
    const expr = /^=\{\{([\s\S]*)\}\}$/.exec(n.parameters.text)[1];
    assert.equal(decode(vm.runInNewContext(expr, { $json: { text } })), text, n.name);
  }
});

test('nit 5: check says which version runs here', async () => {
  const s = await setup();
  try {
    const { version } = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8'));
    assert.ok((await s.cli(['check', '--json'])).json.lines.includes(`version: Fewzhun ${version}`));
  } finally { s.close(); }
});
