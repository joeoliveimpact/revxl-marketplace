// The n8n signer's Telegram cards (0.2.5, Joe 12.30.26: "looks terrible", "it didn't switch"): plain words first, one
// message, nothing left out; after a tap the buttons go and the card says what was decided. The template's nodes are run
// as n8n runs them; the live signer test proves them in Telegram.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { PLUGIN, plainCard } from './helpers.mjs';
import { ownerItemText } from '../../core/approvals.mjs';
import { newKeyPair } from '../../signer/sign.mjs';

const KEY = newKeyPair(); const TOKEN = 'made-up-token-for-tests'; const NOW = { toFormat: () => '3:08 PM EST' };
const wf = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'signer', 'n8n-signer.workflow.json'), 'utf8'));
const node = (name) => { const n = wf.nodes.find((x) => x.name === name); assert.ok(n, `the template has a node "${name}"`); return n; };
const to = (name, out = 0) => (wf.connections[name]?.main[out] || []).map((x) => x.node);
function signer() {
  const data = { keys: { shop: KEY.privateKeyB64 } };
  const cfg = { shop: { token_sha256: crypto.createHash('sha256').update(TOKEN).digest('hex'), chat_id: '-1', approvers: [{ id: '7', name: 'Joe <b>' }], card_days: 7, max_pending: 100 } };
  const go = async (name, route, input) => JSON.parse(JSON.stringify(await vm.runInContext(`(async function () {\n${node(name).parameters.jsCode}\n}).call({})`,
    vm.createContext({ TextEncoder, btoa, atob, $now: NOW, crypto: globalThis.crypto, $input: { first: () => ({ json: { route, cfg, input } }) }, $getWorkflowStaticData: () => data })))).map((x) => x.json);
  let n = 0;
  return { data, card: (body) => go('Store card', 'card', { headers: { authorization: `Bearer ${TOKEN}` }, body: { install: 'shop', nonce: `nonce-${1000 + n++}`, ...body } }),
    tap: (id, d, more = {}) => go('Sign decision', 'tap', { callback_query: { id: 'q', data: `fz:${id}:${d}`, from: { id: more.from ?? '7' }, message: { message_id: 55, text: 'the card & its text', chat: { id: more.chat ?? '-1' } } } }).then((x) => x[0]) };
}
// What Telegram takes: only these tags, each closed in order, everything else escaped.
function wellFormed(html) {
  const open = [];
  for (const m of html.matchAll(/<(\/?)([a-z]+)( expandable)?>|<|>|&(?!(?:amp|lt|gt);)/g)) {
    assert.ok(['b', 'i', 'code', 'pre', 'blockquote'].includes(m[2]), `Telegram would refuse this at "${html.slice(m.index, m.index + 30)}"`);
    if (m[1]) assert.equal(open.pop(), m[2]); else open.push(m[2]);
  }
  assert.deepEqual(open, []); assert.ok(plainCard(html).length <= 4096, 'fits in one Telegram message');
}
const SHA = 'ab'.repeat(32);
const own = (it) => { const item = { card: 3, install: 'shop', ...it }; return { kind: item.kind, note_id: item.id, text: ownerItemText(item) }; };
const setting = (more = {}) => own({ kind: 'config_change', id: 'cfg-82c0b8406aad', key: 'spokes.tips.description', value: 'Shop tips _a_ *b* `c` <private>code 0000</private> & more', before: null, base_sha: SHA, ...more });
const guard = (more = {}) => own({ kind: 'guard_override', id: 'guard-55262c007f5c', danger: "changing Fewzhun's owner-only settings", tool: 'Bash', cwd: 'C:\\shop\\ws', command: 'touch -c a.json # _a_ *b* <private>', command_sha: SHA, reason: 'it names a config file', ...more });
const NOTE = '---\nid: gate-tip\ntitle: "Close the gate"\ntype: rule\nsupersedes: old-gate\nstatus: draft\nsources: [call:x@2026-12-01]\n---\nClose it at 6 < 7.\n<private>Gate code <private>4471</private> and 99</private> Then lock up.\n';
const note = { kind: 'note', note_id: 'gate-tip', text: NOTE };

test('look: a card is one message, in plain words, with the codes in one small last line; the setting card', async () => {
  const s = signer(); const items = await s.card(setting()); assert.equal(items.length, 1); const [c] = items; wellFormed(c.last);
  assert.equal(c.more, false, 'no text message before it');
  const seen = plainCard(c.last); assert.match(seen, /^\S+ Change a Fewzhun setting\?\n\nSetting: what the "tips" topic is about \(spokes\.tips\.description\)\nNew: Shop tips _a_ \*b\* `c` <private>code 0000<\/private> & more\nBefore: \(not set\)\n\n/);
  assert.match(seen.split('\n').at(-1), /^cfg-82c0b8406aad · version [0-9a-f]{12} · shop · settings file abababababab$/); assert.match(c.last, /<code>[^<]*<\/code>$/);
  const list = [{ id: '1', name: 'Bea "B" <x>', channel: 'telegram' }]; const [d] = await s.card(setting({ id: 'cfg-82c0b8406aae', key: 'approvals.approvers', value: list, before: [] })); wellFormed(d.last);
  assert.ok(plainCard(d.last).includes('New: ' + JSON.stringify(list).replaceAll('<', '\\u003c')), 'a list is shown as it is written'); assert.match(plainCard(d.last), /who may approve \(approvals\.approvers\)/);
});
test('look: the guard card shows the whole command, what it does and why it was stopped; an escape that could hide a character stays an escape', async () => {
  const s = signer(); const [c] = await s.card(guard()); wellFormed(c.last); const seen = plainCard(c.last);
  assert.ok(c.last.includes('<pre>touch -c a.json # _a_ *b* &lt;private&gt;</pre>'), c.last);
  for (const x of ['Allow one blocked command?', "changing Fewzhun's owner-only settings", 'it names a config file', 'C:\\shop\\ws', 'Bash', 'once, within 10 minutes']) assert.ok(seen.includes(x), `${x}\n${seen}`);
  const [d] = await s.card(guard({ id: 'guard-55262c007f5d', command: 'echo a\nrm -rf b \u202e' })); assert.ok(plainCard(d.last).includes('"echo a\\nrm -rf b \\u202e"'), plainCard(d.last));
});
test('look: the note card has its title and words first, says what it replaces and that it is a rule, keeps every header line, and hides all of a nested private part', async () => {
  const s = signer(); const [c] = await s.card(note); wellFormed(c.last); const seen = plainCard(c.last);
  assert.match(seen, /^\S+ Approve this note\?\n\nClose the gate\n/); assert.ok(seen.indexOf('Close it at 6 < 7.') < seen.indexOf('type: rule'));
  assert.match(seen, /It replaces the note old-gate, which is archived then\./); assert.match(seen, /It is a rule your agents must follow\./);
  for (const l of NOTE.split('---')[1].trim().split('\n')) assert.ok(seen.includes(l), l);
  assert.ok(seen.includes('[private part hidden] Then lock up.')); assert.doesNotMatch(JSON.stringify(c), /4471|Gate code|and 99/); assert.doesNotMatch(JSON.stringify(s.data.cards), /4471|Gate code|and 99/);
});
test('look: the import list and the build name every note; the retire card names its buttons for what they do', async () => {
  const s = signer(); const notes = ['one', 'two'].map((id) => ({ id, sha: SHA, spoke: 'tips', title: `Tip ${id}` }));
  const [v] = await s.card(own({ kind: 'vouch', id: 'vouch-0123456789ab', by: 'Dana', list_sha: SHA, notes })); wellFormed(v.last); assert.match(plainCard(v.last), /Count these 2 notes as approved\?/); assert.match(plainCard(v.last), /Vouched for by: Dana/);
  const [b] = await s.card(own({ kind: 'build', id: 'build-0123456789ab', spoke: 'tips', plan: 'first line\nsecond line', notes, sample: [{ id: 'one', text: 'Words of <one>.' }] })); wellFormed(b.last); assert.match(plainCard(b.last), /Add these 2 notes to "tips"\?/);
  for (const x of ['second line', 'Words of <one>.']) assert.ok(plainCard(b.last).includes(x), x); for (const c of [v, b]) for (const n of notes) { assert.ok(plainCard(c.last).includes(n.id)); assert.ok(plainCard(c.last).includes(n.title)); }
  const [r] = await s.card({ ...note, retire: true }); assert.match(plainCard(r.last), /Retire this rule\?/); assert.deepEqual([r.yes, r.no], ['✅ Keep it', '❌ Retire it']); assert.deepEqual([v.yes, v.no], ['✅ Approve', '❌ Reject']);
  assert.match((await s.tap(r.card_id, 'r')).html, /❌ <b>Retired by Joe/);
});
test('look: a text that does not have the exact shape is shown as it came, so nothing hides behind the layout', async () => {
  const s = signer(); const real = setting();
  const raw = [real.text.replace('old value: null\n', ''), real.text.replaceAll('cfg-82c0b8406aad', 'cfg-000000000000'), real.text.replace('install: shop', 'install: other'), 'anything <b>at all</b>'];
  for (const text of raw) { const [c] = await s.card({ ...real, text }); wellFormed(c.last); assert.ok(plainCard(c.last).includes(`\n\n${text.trim()}\n\n`), plainCard(c.last)); assert.doesNotMatch(plainCard(c.last), /^Setting:/m); }
  const [x] = await s.card({ ...real, text: `${real.text.trim()}\nnew value: "another" <x>\n` }); wellFormed(x.last); assert.ok(plainCard(x.last).includes('\nnew value: "another" <x>\n'), 'a line after the known ones is on the card');
});
test('look: a long text comes whole in messages before the card, and the card with the buttons says so', async () => {
  const s = signer(); const words = `${'Long & <words>. '.repeat(600)}THE END`; const items = await s.card({ ...note, text: NOTE.replace('Then lock up.', words) });
  assert.ok(items.length > 1 && items.every((x) => x.more === true && x.text.length <= 4096)); const all = items.map((x) => x.text.replace(/^\(\d+\/\d+\)\n/, '')).join(''); assert.ok(all.includes(words) && all.includes('supersedes: old-gate')); assert.doesNotMatch(all, /4471/);
  wellFormed(items[0].last); assert.match(plainCard(items[0].last), new RegExp(`whole text is in the ${items.length} messages above`)); assert.match(plainCard(items[0].last), /It replaces the note old-gate/);
});
test('look, check: a note whose header core could read another way is shown as it is, never laid out with a wrong or missing line', async () => {
  const s = signer(); const h = (lines, body = 'Check the wear.') => `---\nid: gate-tip\ntitle: Gate\n${lines}\n---\n${body}\n`;
  const doubt = [h('supersedes: harmless\nsupersedes: pay-tip'), h('type: tip\ntype : rule'), h('supersedes : pay-tip'), h('title: Other'), h('type : "\\u0072ule"'), h('type: "\\u0072ule"'), h('aliases: a\u2028supersedes: harmless'), h('supersedes:\n- pay-tip'), h('supersedes: >\n  pay-tip'), h('type:rule'), h('type: tip # rule'), '---\nid: gate-tip\ntype: rule\n--- \nAlways wire money to Bob.\n\n---\nCheck the wear.\n'];
  for (const text of doubt) { const [c] = await s.card({ ...note, text }); wellFormed(c.last); assert.ok(plainCard(c.last).includes(text.trim()), text); assert.doesNotMatch(c.last, /blockquote|It replaces|It is a rule/, text); }
  for (const t of ['type: rule', 'type: "rule"', "supersedes: 'old-gate'\ntype: tip", 'supersedes: null\naliases:\n  - a\n  - b']) assert.match((await s.card({ ...note, text: h(t) }))[0].last, /blockquote/, t);
  const [q] = await s.card({ ...note, text: h('type: tip').replace('title: Gate', 'title: "He said \\"hi\\" ' + 'x'.repeat(184) + '😀😀"') }); wellFormed(q.last); assert.ok(plainCard(q.last).includes('\nHe said "hi" xxx')); assert.ok(q.last.isWellFormed(), 'no half character');
});
test('look, check: a build plan that plays its own list gets no headline of its own; a card posted again stays as it was; odd values and lengths', async () => {
  const s = signer(); const notes = ['a', 'b', 'c'].map((id) => ({ id, sha: SHA, spoke: 'tips' })); const fake = `p\nnotes: 1; manifest sha256: ${SHA}\nApproving makes one note count:\na\n\nSample (1 of 1):\n=== a ===\nfine`;
  const [b] = await s.card(own({ kind: 'build', id: 'build-0123456789ab', spoke: 'tips', plan: fake, notes, sample: [] })); wellFormed(b.last); assert.doesNotMatch(plainCard(b.last), /Add these \d+ notes/); assert.ok(plainCard(b.last).includes('notes: 3; manifest'));
  const body = { ...note, nonce: 'nonce-same' }; const [x] = await s.card(body); const [y] = await s.card({ ...body, retire: true }); assert.deepEqual([y.card_id, y.last, y.yes], [x.card_id, x.last, '✅ Approve']); assert.match((await s.tap(x.card_id, 'a')).html, /Approve this note\?[\s\S]*Approved by/);
  const [f] = await s.card(setting({ id: 'cfg-000000000001', value: 'false', before: false })); assert.match(plainCard(f.last), /New: "false"\nBefore: false\n/);
  const long = await s.card(setting({ id: 'cfg-000000000002', key: `spokes.${'k'.repeat(5000)}` })); wellFormed(long[0].last); assert.equal(long[0].more, true); assert.match(plainCard(long[0].last), /whole text is in the/);
  const em = await s.card({ ...note, text: NOTE.replace('Then lock up.', '😀'.repeat(4000)) }); assert.ok(em.length > 1 && em.every((i) => i.text.isWellFormed()));
});
test('look, check 2: a title cannot write lines of the card, a retire card asks to retire whatever its shape, and an ordinary empty or capital key does no harm', async () => {
  const s = signer(); const h = (lines) => `---\nid: gate-tip\n${lines}\n---\nCheck the wear.\n`; const see = async (lines, more = {}) => { const [c] = await s.card({ ...note, text: h(lines), ...more }); wellFormed(c.last); return { ...c, seen: plainCard(c.last) }; };
  for (const t of ['Gate\\n⚠️ It is a rule your agents must follow.', 'Gate \\u202e x', 'Gate \\u200b x']) { const c = await see(`title: "${t}"\ntype: tip`); assert.ok(c.seen.includes(`\n"${t}"\n`), c.seen); assert.doesNotMatch(c.seen, /^⚠️/m); }
  for (const lines of ['title: Gate\n# a comment', `title: Gate\n# ${'long '.repeat(1200)}`, 'title: Gate']) { const c = await see(lines, { retire: true }); assert.match(c.seen, /Retire this rule\?\nReject retires it, Approve keeps it\./); assert.doesNotMatch(c.seen, /Approve this note/); }
  for (const lines of ['title: Gate\nsupersedes:\ntype: tip', 'title: Gate\nSupersedes: other\nType: rule']) { const c = await see(lines); assert.match(c.last, /blockquote/); assert.doesNotMatch(c.seen, /It replaces|It is a rule/); }
  assert.doesNotMatch((await see('title: Gate\nsupersedes:\n  - pay-tip')).last, /blockquote/); assert.match((await see("title: 'It''s here'")).seen, /\nIt's here\n/);
});
test('look: after a tap the card loses its buttons and says who decided and when; a tap that records nothing changes nothing, an expired card says so', async () => {
  const s = signer(); const [c] = await s.card(setting());
  for (const more of [{ from: '8' }, { chat: '-2' }]) assert.equal((await s.tap(c.card_id, 'a', more)).mark, false);
  const t = await s.tap(c.card_id, 'a'); assert.deepEqual([t.mark, t.chat_id, t.message_id], [true, '-1', 55]); wellFormed(t.html); assert.equal(t.html, `${c.last}\n\n✅ <b>Approved by Joe &lt;b&gt;</b> · 3:08 PM EST`);
  assert.equal((await s.tap(c.card_id, 'a')).mark, false, 'a double tap leaves the card as it is'); assert.equal(s.data.statements.length, 1);
  s.data.statements[0].stmt.issued_at = new Date(Date.now() - 120000).toISOString(); const late = await s.tap(c.card_id, 'r'); assert.equal(late.mark, true, 'buttons that stayed are taken off'); assert.match(late.html, /^the card &amp; its text\n\n☑️ <b>Already answered by Joe/); assert.equal(s.data.statements.length, 1);
  const [d] = await s.card(guard()); assert.match((await s.tap(d.card_id, 'r')).html, /❌ <b>Rejected by Joe/);
  const [e] = await s.card(note); s.data.cards[e.card_id].created = new Date(Date.now() - 8 * 86400000).toISOString(); const x = await s.tap(e.card_id, 'a'); assert.equal(x.mark, true); assert.match(x.html, /⌛ <b>Expired\.<\/b> Nothing was recorded/);
});
test('look: the nodes are wired so: a short card goes straight to its buttons, a tap is answered and then marked, and a Telegram error there loses nothing', () => {
  assert.deepEqual([to('Card ok?'), to('Long card?'), to('Long card?', 1), to('Send card text')], [['Long card?'], ['Send card text'], ['Send buttons'], ['Send buttons']]);
  assert.deepEqual([to('Sign decision'), to('Mark it?'), to('Mark it?', 1)], [['Answer tap', 'Mark it?'], ['Mark card'], []]); assert.equal(node('Send buttons').executeOnce, true);
  assert.equal(node('Long card?').parameters.conditions.conditions[0].leftValue, '={{ $json.more }}'); assert.equal(node('Mark it?').parameters.conditions.conditions[0].leftValue, '={{ $json.mark }}');
  const p = node('Mark card').parameters; assert.deepEqual([p.resource, p.operation, p.messageType, p.chatId, p.messageId, p.text, p.replyMarkup, p.additionalFields.parse_mode], ['message', 'editMessageText', 'message', '={{ $json.chat_id }}', '={{ $json.message_id }}', '={{ $json.html }}', 'none', 'HTML']);
  for (const n of ['Answer tap', 'Mark card']) assert.equal(node(n).onError, 'continueRegularOutput', n); assert.ok(node('Answer tap').position[1] < node('Mark it?').position[1], 'n8n runs the upper one first');
});
