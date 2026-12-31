// 0.2.5, Joe's rulings of 12.31.26 on older problems. 1 = a private note is never asked about and never moved in, 2 = an
// import run again leaves approved, unchanged notes alone (the same day too), 4 = the question about a setting says what
// changes, 5 = a card says before the yes that promote will refuse the note.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cliWs } from './helpers.mjs';
import * as approvals from '../../core/approvals.mjs';
import * as chat from '../../adapters/chat.mjs';
import * as github from '../../adapters/github-pr.mjs';
import * as pane from '../../adapters/pane.mjs';
import { checkConfig } from '../../core/config.mjs';
import { importBrain } from '../../core/importer.mjs';
import { promote } from '../../core/promote.mjs';
import { generateRules } from '../../core/rules.mjs';
import { createSearch } from '../../core/search.mjs';
import { newKeyPair, signStatement } from '../../signer/sign.mjs';

const ME = os.userInfo().username;
const OWNER = { channel: 'chat', id: ME, name: 'Dana Reyes' };
const MARCO = { channel: 'telegram', id: '555', name: 'Marco' };
const using = async (s, fn) => { try { await fn(s); } finally { s.done(); } };
const note = (id, body, { status = 'draft', more = '', type = 'tip' } = {}) => `---\nid: ${id}\ntype: ${type}\ntitle: ${id}\nstatus: ${status}\nsot_policy: strict\nsource_date: 2026-12-01\ntags: []\naliases: []\n${more}applies_to: all-agents\nsources: ["file:x@2026-12-01"]\nlast_verified: 2026-12-01\nconfidence: medium\n---\n${body}\n`;
const send = (s, id, more = []) => s.cli(['approvals', 'send', '--channel', 'chat', '--id', id, '--json', ...more]).json?.[0];
const read = (s, rel) => fs.readFileSync(path.join(s.ws, rel), 'utf8');
const has = (s, rel) => fs.existsSync(path.join(s.ws, rel));
const statusOf = (text) => /^status: (.*)$/m.exec(text)?.[1];
const found = (s, rel, spoke = 'tips') => createSearch(s.cfg(), { env: s.env }).read(rel, { spoke })?.ok === true;
const yes = (s, id) => { const c = send(s, id); assert.ok(c, `no card for ${id}`); s.answer(c.ask); };

// ---------- 1: private notes ----------
const PRIVATE = [['a private folder', '70-Tips/private/pay.md', ''], ['the mark private: true', '70-Tips/pay.md', 'private: true\n']];
test('1: a private note set to draft is never asked about: on no list, card, question or build, in no channel; the queue says how many, not which', () => {
  for (const [label, rel, more] of PRIVATE) {
    const s = cliWs({ approvers: [OWNER, { ...OWNER, channel: 'pane' }] });
    try {
      s.put(rel, note('pay', 'Maria earns SECRETPAY an hour.', { more })); s.put('70-Tips/hours.md', note('hours', 'We open at 8.'));
      const seen = [['approvals', 'pending'], ['approvals', 'pending', '--json'], ['approvals', 'send', '--channel', 'chat'], ['approvals', 'send', '--channel', 'chat', '--id', 'pay'], ['approvals', 'open', '--channel', 'pane', '--json'], ['draft', '--build', '--spoke', 'tips']].map((a) => s.cli(a).out);
      for (const out of seen) assert.doesNotMatch(out, /SECRETPAY|pay\.md|\bpay \(/, label);
      assert.match(seen[0], /hours/); assert.match(seen[0], /1 draft is private, so it is never asked about/, label);
      assert.equal(JSON.parse(seen[1]).private, 1); assert.deepEqual(JSON.parse(seen[1]).pending.map((d) => d.id), ['hours']);
      assert.match(seen[3], /nothing to send/); assert.match(seen[3], /1 draft is private/, 'asked for by name, the answer says why nothing goes out');
      assert.match(seen[5], /on one approval/, 'the other draft still goes on a build');
    } finally { s.done(); }
  }
});
test('1: a private note that got its yes before it was made private is not moved in and not changed; out of the private folder again it is', () => {
  for (const [label, rel, more] of PRIVATE) {
    const s = cliWs({ approvers: [OWNER] });
    try {
      const text = note('pay', 'Maria earns SECRETPAY an hour.', { more }); s.put(rel, text);
      const r = approvals.record(s.cfg(), { id: 'pay', sha: approvals.noteSha(text), spoke: 'tips', decision: 'approve', channel: 'github', approver_id: 'dana', receipt: { pr: 1 } }, s.opts);
      assert.equal(r.ok, false, 'a login nobody listed'); const raw = s.raw(); raw.approvals.approvers.push({ channel: 'github', id: 'dana', name: 'Dana' }); fs.writeFileSync(s.file, JSON.stringify(raw));
      assert.equal(approvals.record(s.cfg(), { id: 'pay', sha: approvals.noteSha(text), spoke: 'tips', decision: 'approve', channel: 'github', approver_id: 'dana', receipt: { pr: 1 } }, s.opts).ok, true);
      const p = s.cli(['promote', '--apply']); assert.equal(p.code, 0, 'nothing went wrong, so no alarm'); assert.match(p.out, /^skipped: pay \(it is private, so it is never moved in/m, label);
      assert.equal(read(s, rel), text, label); assert.equal(found(s, '70-Tips/pay.md'), false);
      assert.equal(s.cli(['approvals', 'pending', '--json']).json.approved_waiting, undefined, 'not offered as waiting to be moved in');
      if (!more) { fs.renameSync(path.join(s.ws, rel), path.join(s.ws, '70-Tips/pay.md')); assert.match(s.cli(['promote', '--apply']).out, /^promoted: pay/m); assert.equal(found(s, '70-Tips/pay.md'), true); }
    } finally { s.done(); }
  }
});
test('1: a private draft in a server\'s staging folder is not asked about and not promoted', () => using(cliWs({ approvers: [OWNER] }), (s) => {
  const staging = path.join(s.tmp, 'staging'); const day = path.join(staging, '2026-12-30'); fs.mkdirSync(day, { recursive: true });
  const text = note('pay', 'Maria earns SECRETPAY an hour.', { more: 'sensitive: true\n' }); fs.writeFileSync(path.join(day, '01-pay.md'), text); fs.writeFileSync(path.join(day, '02-hours.md'), note('hours', 'We open at 8.'));
  const p = approvals.pending(s.cfg(), { ...s.opts, staging }); assert.deepEqual([p.map((d) => d.id), p.private], [['hours'], 1]);
  const decisions = new Map([['pay', text]].map(([id, t]) => [`${id}\u0000${approvals.noteSha(t)}`, { id, decision: 'approve', spoke: 'tips', approver_name: 'Dana', channel: 'chat' }]));
  const r = promote(s.cfg(), { ...s.opts, staging, decisions, apply: true }); assert.deepEqual(r.report.map((x) => [x.kind, x.id]), [['skipped', 'pay']]); assert.equal(has(s, '70-Tips/pay.md'), false);
}));

// ---------- 2 and 3: the same folder imported again ----------
const old = (title, more = '') => `---\ntitle: ${title}\ntype: tip\ndate: 2026-11-02\n${more}---\nAbout ${title}, and more.\n`;
const importAt = async (s, today, more = {}) => { const r = await importBrain(s.cfg(), { paths: ['70-Tips'], spoke: 'tips', policy: 'curated', apply: true, today, ...more, ...s.opts }); assert.equal(r.ok, true, r.refused); return r; };
const rels = (s) => fs.readdirSync(path.join(s.ws, '70-Tips')).filter((f) => f.endsWith('.md')).map((f) => `70-Tips/${f}`).sort();
// Two notes imported, approved and moved in on 12.01.
async function movedIn(s) {
  s.put('70-Tips/hours.md', old('hours')); s.put('70-Tips/rates.md', old('rates')); await importAt(s, '2026-12-01');
  for (const id of ['hours', 'rates']) yes(s, id);
  assert.equal(promote(s.cfg(), { ...s.opts, apply: true, today: '2026-12-01' }).promoted.length, 2);
  return Object.fromEntries(rels(s).map((r) => [r, read(s, r)]));
}
test('2, 3: a folder imported again after one new file: the approved notes keep every byte and stay searchable, on the same day and later; only the new file waits', async () => {
  for (const day of ['2026-12-01', '2026-12-20']) for (const build of [false, true]) {
    const s = cliWs({ approvers: [OWNER] });
    try {
      const before = await movedIn(s); s.put('70-Tips/new.md', old('new'));
      const r = await importAt(s, day, { build }); const row = r.report.find((x) => x.id === 'hours');
      for (const [rel, text] of Object.entries(before)) { assert.equal(read(s, rel), text, `${rel} on ${day}`); assert.equal(found(s, rel), true); }
      assert.deepEqual([row.action, row.status, row.approval], ['unchanged', 'active', 'already approved']); assert.deepEqual([r.counts.unchanged, r.counts.queued], [2, 1]);
      const waits = build ? r.build.notes.map((n) => n.id) : approvals.pending(s.cfg(), s.opts).map((d) => d.id); assert.deepEqual(waits, ['new']);
    } finally { s.done(); }
  }
});
test('2: approved notes are also left alone when they are on a vouched list, and when a word in them became a term', () => using(cliWs({ approvers: [OWNER] }), async (s) => {
  s.put('70-Tips/deposit.md', old('deposit', 'topic: deposits\n')); const before = { ...await movedIn(s) };
  yes(s, 'deposit'); promote(s.cfg(), { ...s.opts, apply: true, today: '2026-12-01' }); before['70-Tips/deposit.md'] = read(s, '70-Tips/deposit.md');
  const r = await importAt(s, '2026-12-20', { vouched: s.put('v.txt', 'hours\nrates\ndeposit\n'), vouchedBy: 'Dana', terms: [{ id: 'deposits', term: 'deposits', aliases: [], status: 'approved' }] });
  for (const [rel, text] of Object.entries(before)) assert.equal(read(s, rel), text, rel);
  assert.equal(r.vouch, null, 'nothing to vouch for again');
}));
test('2: what was not approved as it is now still waits: a note edited after the yes, one set to active by hand, and one the owner rejected since', () => using(cliWs({ approvers: [OWNER] }), async (s) => {
  await movedIn(s); fs.appendFileSync(path.join(s.ws, '70-Tips/hours.md'), 'Closed on Sunday.\n'); s.put('70-Tips/by-hand.md', note('by-hand', 'Nobody approved this.', { status: 'active' }));
  const rates = read(s, '70-Tips/rates.md'); const card = { id: 'rates', sha: approvals.noteSha(rates), spoke: 'tips', title: 'rates', text: rates, retire: true };
  s.answer(chat.send([card], s.cfg(), s.opts)[0].ask, 'Reject');
  const r = await importAt(s, '2026-12-20'); assert.deepEqual(Object.fromEntries(r.report.map((x) => [x.id, x.status])), { hours: 'draft', rates: 'draft', 'by-hand': 'draft' });
}));
test('2: in a log spoke that is a reference guide, a note approved with a name in it is not held back again', () => using(cliWs({ approvers: [OWNER] }, { spokes: { tips: { folders: ['70-Tips'], policy: 'log', use: 'reference' } } }), async (s) => {
  s.put('70-Tips/desk.md', old('desk').replace('and more', 'and Dana Reyes')); const go = (today) => importAt(s, today, { policy: 'log', people: ['Dana Reyes'] });
  assert.equal((await go('2026-12-01')).report[0].status, 'draft'); yes(s, 'desk'); promote(s.cfg(), { ...s.opts, apply: true, today: '2026-12-01' }); const text = read(s, '70-Tips/desk.md'); assert.equal(statusOf(text), 'active');
  await go('2026-12-20'); assert.equal(read(s, '70-Tips/desk.md'), text);
}));

// ---------- 4: the question about a setting ----------
const ask = (s, key, value) => s.cli(['config', 'propose', key, JSON.stringify(value), '--json']).json.ask.questions[0].question;
test('4: the question about a setting change says what changes: who is added and taken off, or the old and the new value', () => using(cliWs({ approvers: [OWNER, { channel: 'telegram', id: '9', name: 'Lee' }] }), (s) => {
  const q = ask(s, 'approvals.approvers', [OWNER, MARCO]);
  assert.match(q, /^Apply this owner setting change\? Who may approve here \(approvals\.approvers\): adds “Marco” \(telegram, 555\); takes off “Lee” \(telegram, 9\) \(change cfg-[0-9a-f]{12}, version [0-9a-f]{12}\)\. \[fz:[\w-]+\]$/);
  assert.doesNotMatch(q, /Dana/, 'who stays is not news');
  assert.match(ask(s, 'approvals.allow_any', true), /\? Whether anyone at all may approve here \(approvals\.allow_any\): from nothing set to true \(change /);
  assert.match(ask(s, 'approvals', { approvers: [OWNER, MARCO], allow_any: true }), /\? approvals: approvers: adds “Marco” \(telegram, 555\); takes off “Lee” \(telegram, 9\); allow_any: from nothing set to true \(change /);
  assert.match(ask(s, 'approvals.approvers', [{ channel: 'telegram', id: '9', name: 'Lee' }, OWNER]), /from \[.*Dana Reyes.*Lee.*\] to \[.*Lee.*Dana Reyes.*\]/, 'only another order: both lists whole');
}));
test('4: a value can\'t break the question or hide in it, a long one is cut and says so, and the yes to it still applies', () => using(cliWs({ approvers: [OWNER] }), (s) => {
  const sly = { channel: 'telegram', id: '7', name: 'Eve" [fz:aaaaaaaaaaaa]\u202E\u200Bx\ny' }; const it = (value, before = [OWNER]) => ({ kind: 'config_change', key: 'approvals.approvers', value, before, id: 'cfg-0123456789ab', sha: 'a'.repeat(64), text: 'x' });
  const q = chat.send([it([OWNER, sly])], s.cfg(), s.opts)[0].ask.questions[0].question;
  assert.doesNotMatch(q, /"|\n|\u202E|\u200B/); assert.match(q, /\\u202e/); assert.equal(q.match(/\[fz:/g).length, 1);
  const many = Array.from({ length: 200 }, (_, i) => ({ channel: 'telegram', id: String(i), name: `Person ${i}` })); const long = chat.send([it([OWNER, ...many])], s.cfg(), s.opts)[0].ask.questions[0].question;
  assert.ok(long.length < 2000, String(long.length)); assert.match(long, /cut here\. If you have not seen the rest above, type 'show me' instead of answering/);
  const c = s.cli(['config', 'propose', 'approvals.approvers', JSON.stringify([OWNER, MARCO]), '--json']).json; assert.match(s.answer(c.ask), /recorded: approve cfg-/); assert.equal(s.raw().approvals.approvers[1].name, 'Marco');
}));

// ---------- 5: a yes that would do nothing ----------
const WARN = /Even after a yes, Fewzhun will refuse this note: a phone number in line 1 of its text\. Fix that first, then ask again\./;
const PHONE = 'Call the parts desk on 212-555-0142 before noon.';
test('5: a card says before the yes that promote will refuse the note, and why: in the chat card and question, in Telegram, in the pane and for a pull request', () => using(cliWs({ approvers: [OWNER, { ...OWNER, channel: 'pane' }, MARCO] }), async (s) => {
  s.put('70-Tips/parts.md', note('parts', PHONE)); s.put('70-Tips/hours.md', note('hours', 'We open at 8.'));
  const c = send(s, 'parts'); assert.match(c.show, WARN); assert.match(c.ask.questions[0].question, WARN);
  const fine = send(s, 'hours'); assert.doesNotMatch(fine.show + fine.ask.questions[0].question, /refuse/);
  const box = path.join(s.tmp, 'bot'); fs.mkdirSync(box); const raw = s.raw(); raw.approvals.telegram = { mode: 'bridge', outbox_file: path.join(box, 'out'), sent_file: path.join(box, 'sent'), taps_file: path.join(box, 'taps') }; fs.writeFileSync(s.file, JSON.stringify(raw));
  s.cli(['approvals', 'send', '--channel', 'telegram', '--id', 'parts']); assert.match(JSON.parse(fs.readFileSync(path.join(box, 'out'), 'utf8')).text, WARN);
  const items = pane.list(s.cfg(), s.opts).items; const at = (id) => items.find((x) => x.id === id); assert.match(at('parts').what, new RegExp(`before noon\\.\\n\\n${WARN.source}$`)); assert.equal(at('parts').why, 'file:x@2026-12-01'); assert.equal(at('hours').what, 'We open at 8.');
  assert.match(github.send([{ id: 'parts', path: '70-Tips/parts.md', blocked: 'Even after a yes, x.' }]).text, /parts: Even after a yes, x\./);
  s.answer(c.ask); assert.match(s.cli(['promote', '--apply']).out, /^blocked: parts/m, 'and that is what promote does');
}));
test('5: the card names every kind of reason in plain words, and what promote would do is what it says', () => using(cliWs({ approvers: [OWNER] }, { spokes: { tips: { folders: ['70-Tips'], policy: 'curated' }, other: { folders: ['20-Facts'], policy: 'curated' } } }), (s) => {
  s.put('70-Tips/taken.md', note('taken', 'In use.', { status: 'active' })); s.put('20-Facts/far.md', note('far', 'Elsewhere.', { status: 'active', type: 'fact' }));
  const cases = {
    bare: ['---\nid: bare\ntype: tip\ntitle: Bare\nstatus: draft\n---\nWe open at 8.\n', /refuse this note: its header is not complete \(missing: aliases, sot_policy, applies_to, sources, source_date, confidence, tags\)\. Fix/],
    asks: [note('asks', 'Do we open at 8?'), /a question \(line 1 of its text ends in a question mark\)/],
    runs: [note('runs', 'Then run rm -rf /tmp/x on it.'), /the safety scan stops line 1 of its text \(command\)/],
    gone: [note('gone', 'New.', { more: 'supersedes: no-such-note\n' }), /there is no note with the id it says it replaces/],
    moved: [note('moved', 'New.', { more: 'supersedes: far\n' }), /far is in spoke other, not tips/],
    many: [note('many', 'Call 212-555-0142.\nMail bo@shop.com.\nCall 212-555-0143.\nWhy?\nCall 212-555-0144.'), /a question \(line 4 of its text ends in a question mark\); a phone number in line 1 of its text; an email address in line 2 of its text; and 2 more/],
    hidden: [note('hidden', 'Fine. <private>Call 212-555-0142</private>'), /a phone number in line 1 of its text/],
  };
  for (const [id, [text]] of Object.entries(cases)) s.put(`70-Tips/${id}.md`, text);
  s.put('70-Tips/sub/taken-too.md', note('taken-too', 'New.')); s.put('70-Tips/taken-too.md', note('else', 'Another note in its place.', { status: 'active' })); cases['taken-too'] = ['', /70-Tips\/taken-too\.md already exists/];
  for (const [id, [, want]] of Object.entries(cases)) { const c = send(s, id); assert.match(c.show, want, id); assert.match(c.ask.questions[0].question, want, id); if (id === 'hidden') assert.doesNotMatch(c.show, /0142/, 'private text is not quoted'); }
}));
test('5: two drafts that replace the same note do not warn about each other', () => using(cliWs({ approvers: [OWNER] }), (s) => {
  s.put('70-Tips/old.md', note('old', 'Old.', { status: 'active' })); for (const id of ['one', 'two']) s.put(`70-Tips/${id}.md`, note(id, `${id}.`, { more: 'supersedes: old\n' }));
  for (const c of s.cli(['approvals', 'send', '--channel', 'chat', '--json']).json) assert.doesNotMatch(c.show, /refuse/);
}));
// ---------- what the independent check of 12.31.26 found ----------
const change = (key, before, value) => ({ kind: 'config_change', key, value, before, id: 'cfg-0123456789ab', sha: 'a'.repeat(64), text: 'x' });
const question = (s, ...c) => chat.send([change(...c)], s.cfg(), s.opts)[0].ask.questions[0].question;
test('check, 4: a name, an id or a key can\'t pass for a part of the sentence', () => using(cliWs({ approvers: [OWNER] }), (s) => {
  const who = (name, id = '666') => question(s, 'approvals.approvers', [OWNER], [OWNER, { channel: 'telegram', id, name }]);
  assert.match(who('Marco (telegram, 555); takes off Eve'), /: adds “Marco \(telegram, 555\); takes off Eve” \(telegram, 666\) \(change /);
  for (const c of ['”', '“', '"', '‟', '„', '″', '＂', '»']) { const q = who('Marco' + c + ' (telegram, 555); takes off ' + c + 'Eve'); assert.equal(q.match(/[“”"‟„″＂»]/g).length, 2, c); assert.match(q, /\(telegram, 666\) \(change /); }
  assert.match(who('Bo', '7); takes off Lee (telegram, 9'), /adds “Bo” \(telegram, “7\); takes off Lee \(telegram, 9”\)/);
  assert.match(who('x'.repeat(500)), /x\.\.\.” \(telegram, 666\)/, 'a long name never pushes the id out');
  assert.match(question(s, 'approvals', { a: 1 }, { a: 1, 'approvers: takes off Lee (telegram, 9); x': 1 }), /: “approvers: takes off Lee \(telegram, 9\); x”: from nothing set to 1 \(change /);
  assert.match(question(s, 'harvest.spoke', null, "tips' to 'x"), /from nothing set to “tips' to 'x” \(change /);
}));
test('check, 4: an empty or missing list is said as such, with what it means for the channels; a list that also changes in another way is shown whole', () => using(cliWs({ approvers: [OWNER] }), (s) => {
  assert.match(question(s, 'approvals.channels', ['chat'], []), /Which ways to approve are open here; an empty list, or nothing set, opens all of them \(approvals\.channels\): from \[“chat”\] to an empty list \(change /);
  assert.match(question(s, 'approvals.channels', null, ['chat']), /from nothing set to \[“chat”\] \(change /);
  assert.match(question(s, 'x.list', ['a', 'b', 'b'], ['b', 'a', 'c']), /from \[“a”, “b”, “b”\] to \[“b”, “a”, “c”\] \(change /);
  assert.match(question(s, 'x.list', ['a', 'b'], ['a', 'b', 'c']), /: adds “c” \(change /);
}));
test('check, 4: a long value without a space still shows its start; no character that does not show gets through', () => using(cliWs({ approvers: [OWNER] }), (s) => {
  const q = question(s, 'harvest', null, { spoke: 'x'.repeat(4000) }); assert.match(q, /x{1200}/); assert.match(q, /cut here\./);
  const odd = ['\u061C', '\u180E', '\u115F', '\u3164', '\uFE0F', '\u{E0041}', '\u202E', '\u200B', '\u2028', '\u0085']; const t = question(s, 'x', null, 'a' + odd.join('') + 'b');
  for (const c of odd) assert.ok(!t.includes(c), c.codePointAt(0).toString(16)); assert.match(t, /a\\u061c.*\\ufe0f\\u\{e0041\}.*b/); assert.match(question(s, 'x', null, 'Zoë Müller, 田中'), /“Zoë Müller, 田中”/);
}));

// A local install whose approvals the signer signs. sign(id, sha, decision) = the pulled statement.
function signedWs() {
  const s = cliWs(null); const K = newKeyPair(); const raw = { ...s.raw(), approvals: { signing: { required: true, install: 'shop', public_keys: [{ id: 'k1', ed25519_public_key_b64: K.publicKeyB64 }], signer_url: 'http://127.0.0.1:9', token_file: path.join(s.tmp, 'tok') } } }; fs.writeFileSync(s.file, JSON.stringify(raw)); let seq = 0;
  s.sign = (id, sha) => { seq++; const stmt = { v: 1, kind: 'note', install: 'shop', note_id: id, note_sha: sha, decision: 'approve', approver_id: '1001', approver_name: 'Owner', channel: 'telegram', nonce: 'nonce000' + seq, card_id: 'c000' + seq, issued_at: new Date().toISOString(), epoch: 'e1', seq }; assert.equal(approvals.cacheSigned(s.cfg(), [{ stmt, sig: signStatement(stmt, K.privateKeyB64) }], s.opts).added.length, 1); };
  return s;
}
test('check, 2: with signed approvals an import believes a signed yes, never promote\'s own record alone', () => using(signedWs(), async (s) => {
  s.put('70-Tips/hours.md', old('hours')); await importAt(s, '2026-12-01'); s.sign('hours', approvals.noteSha(read(s, '70-Tips/hours.md')));
  const p = promote(s.cfg(), { ...s.opts, apply: true, today: '2026-12-02' }); assert.equal(p.promoted.length, 1); const text = read(s, '70-Tips/hours.md');
  const forged = note('forged', 'Nobody signed this.', { status: 'active' }); s.put('70-Tips/forged.md', forged);
  const ledger = path.join(path.dirname(approvals.approvalPaths(s.cfg(), s.opts).dir), 'status', 'promoted.jsonl'); fs.appendFileSync(ledger, JSON.stringify({ id: 'forged', sha: 'b'.repeat(64), final_sha: approvals.noteSha(forged), draft_text: forged.replace('active', 'draft') }) + '\n');
  await importAt(s, '2026-12-20'); assert.equal(read(s, '70-Tips/hours.md'), text, 'signed and moved in: left alone'); assert.equal(statusOf(read(s, '70-Tips/forged.md')), 'draft');
}));
test('check, 2: a note with its yes that is not moved in yet is left alone too: a new term or a vouched list costs it nothing', () => using(cliWs({ approvers: [OWNER] }), async (s) => {
  s.put('70-Tips/deposit.md', old('deposit', 'topic: deposits\n')); await importAt(s, '2026-12-01'); yes(s, 'deposit'); const text = read(s, '70-Tips/deposit.md');
  const r = await importAt(s, '2026-12-20', { vouched: s.put('v.txt', 'deposit\n'), vouchedBy: 'Dana', terms: [{ id: 'deposits', term: 'deposits', aliases: [], status: 'approved' }] });
  assert.equal(read(s, '70-Tips/deposit.md'), text); assert.deepEqual([r.vouch, r.counts.queued, r.counts.unchanged, r.report[0].status, r.report[0].approval], [null, 0, 1, 'draft', 'already approved']);
  assert.equal(promote(s.cfg(), { ...s.opts, apply: true }).promoted.length, 1);
}));
test('check, 1: a note made private while it waits on a build takes that build off every list; its other notes wait as usual, and a late yes records nothing', () => {
  const ways = { 'a private folder': '70-Tips/private/pay.md', 'a private folder outside the spoke': 'private/pay.md', 'the mark': null };
  for (const [label, to] of Object.entries(ways)) for (const first of ['pending', 'pane', 'chat', 'pending --json']) {
    const s = cliWs({ approvers: [OWNER, { ...OWNER, channel: 'pane' }] });
    try {
      s.put('70-Tips/pay.md', note('pay', 'Maria earns SECRETPAY an hour.')); s.put('70-Tips/hours.md', note('hours', 'We open at 8.')); s.cli(['draft', '--build', '--spoke', 'tips']);
      const build = approvals.ownerItems(s.cfg(), s.opts)[0]; const asked = send(s, build.id); assert.match(asked.show, /SECRETPAY/, 'not private yet');
      s.put('70-Tips/private/copy.md', note('hours', 'We open at 8.')); assert.match(s.cli(['approvals', 'pending']).out, /build-/, 'a private copy of a note that is still public closes nothing'); fs.rmSync(path.join(s.ws, '70-Tips/private/copy.md'));
      if (to) { fs.mkdirSync(path.dirname(path.join(s.ws, to)), { recursive: true }); fs.renameSync(path.join(s.ws, '70-Tips/pay.md'), path.join(s.ws, to)); } else s.put('70-Tips/pay.md', note('pay', 'Maria earns SECRETPAY an hour.', { more: 'private: true\n' }));
      const args = { pending: ['approvals', 'pending'], pane: ['approvals', 'open', '--channel', 'pane', '--json'], chat: ['approvals', 'send', '--channel', 'chat'], 'pending --json': ['approvals', 'pending', '--json'] };
      for (const a of [args[first], ...Object.values(args)]) { const out = s.cli(a).out; assert.doesNotMatch(out, /SECRETPAY|\bpay\b/, label + ', ' + a.join(' ')); assert.match(out, /hours/, a.join(' ')); }
      assert.match(s.answer(asked.ask), /closed before this answer/); assert.equal(approvals.readLog(s.cfg(), s.opts).length, 0);
    } finally { s.done(); }
  }
});
test('check, 1: the command that closes such a build says so once, with the way on', () => using(cliWs({ approvers: [OWNER] }), (s) => {
  s.put('70-Tips/pay.md', note('pay', 'Maria earns SECRETPAY an hour.')); s.put('70-Tips/hours.md', note('hours', 'We open at 8.')); s.cli(['draft', '--build', '--spoke', 'tips']); s.put('70-Tips/pay.md', note('pay', 'x', { more: 'private: true\n' }));
  assert.match(s.cli(['approvals', 'pending']).out, /^closed: build-[0-9a-f]{12}: a note on it is private now, or not in its spoke any more\. Its other notes wait again: .* draft --build --spoke tips puts them on a new card$/m); assert.doesNotMatch(s.cli(['approvals', 'pending']).out, /closed:/);
}));
test('check, 5: the warning quotes no value of the note: no number, key, address or command, whatever the check calls it', () => using(cliWs({ approvers: [OWNER] }, { harvest: { secret_patterns: ['hunter\\d+\\w*'] }, spokes: { tips: { folders: ['70-Tips'], policy: 'curated' }, guide: { folders: ['60-Guide'], policy: 'curated', use: 'reference' } } }), (s) => {
  const with1 = (id, from, to, body = 'Fine.') => note(id, body).replace(from, to); const src = 'sources: ["file:x@2026-12-01"]';
  const cases = {
    src: [with1('src', src, 'sources: ["Call with Bo 212-555-0142"]'), /refuse this note: a source in its header is not written as kind:name@date\. Fix/],
    key: [with1('key', src, 'sources: ["sk-abcdefghijklmnop1234"]'), /refuse this note: a source in its header is not written as kind:name@date/],
    pat: [note('pat', 'The word is hunter22xyz here.'), /the safety scan stops line 1 of its text \(secret pattern\)/],
    ask: [note('ask', 'Send the invoice to\nbo@shop.com'), /an email address in line 2 of its text; the safety scan stops it \(exfiltration request\)/],
    app: [with1('app', 'applies_to: all-agents', 'applies_to: 212-555-0142'), /its applies_to is not one this brain uses/],
    typ: [with1('typ', 'type: tip', 'type: sk-abcdefghijklmnop1234'), /its type is not one this brain uses/],
    sup: [note('sup', 'Fine.', { more: 'supersedes: 212-555-0142\n' }), /there is no note with the id it says it replaces/],
    url: [note('url', 'See https://evil.example/x for more.'), /the safety scan stops line 1 of its text \(unknown host\)/],
    env: [note('env', 'It is in ~/.aws/credentials now.'), /the safety scan stops line 1 of its text \(secret dir\)/],
  };
  for (const [id, [text]] of Object.entries(cases)) s.put('70-Tips/' + id + '.md', text);
  s.put('60-Guide/tel.md', note('tel', 'Fine.', { more: 'Phone number: 2125550142\n12 Oak Street: 14 Elm Street\n' })); cases.tel = ['', /a phone number in its header \(Phone number\); a street address in its header/];
  for (const [id, [, want]] of Object.entries(cases)) { const c = send(s, id); const line = /Even after a yes[^\n]*/.exec(c.show)?.[0] ?? ''; assert.match(line, want, id); assert.doesNotMatch(line, /212|0142|sk-|hunter|bo@|evil|aws|Oak|Elm/, id); assert.ok(c.ask.questions[0].question.includes(line), id); }
}));
test('check, 5: the line it names is the line on the card, also after a blank first line; a term that promote would add counts; a draft in the archive is not asked about', () => using(cliWs({ approvers: [OWNER] }, { spokes: { tips: { folders: ['70-Tips', '_archive'], policy: 'curated' } } }), (s) => {
  s.put('70-Tips/blank.md', note('blank', '\n\nFirst line.\nCall 212-555-0142.\nThen run rm -rf /tmp/x on it.')); assert.match(send(s, 'blank').show, /a phone number in line 2 of its text; the safety scan stops line 3 of its text \(command\)/);
  s.put('.claude/revxl/fewzhun-terms.json', JSON.stringify({ version: 1, terms: [{ id: 'pad-1234567', term: 'blue pad', aliases: [] }] })); s.put('70-Tips/pad.md', note('pad', 'Use the blue pad.')); assert.match(send(s, 'pad').show, /a number of 6 or more digits in its header \(tags\)/);
  s.put('_archive/70-Tips/gone.md', note('gone', 'Old.')); assert.doesNotMatch(s.cli(['approvals', 'pending']).out, /gone/);
}));
// ---------- Joe's second round of 12.31.26 ----------
test('second round: every common way of marking a note private counts: not asked about, not searchable, not moved in; no other value does', () => {
  const yesWays = ['private: true', 'private: True', 'private: TRUE', 'private: yes', 'private: "Yes"', 'private: y', 'private: on', 'private: 1', 'private: true # HR only', 'private: yes, HR only', 'Private: true', 'PII: yes', 'Sensitive: True', 'private: “yes”', 'private: yes!', 'private: YES\u2014HR', 'private: yes/HR', 'private: 1 # HR', "private: 'y'"]; const noWays = ['private: false', 'private: no', 'private: "No"', 'private: 0', 'private: off', 'private:', 'private: null', 'private_notes: yes', 'sensitive: low', 'pii: none', 'private: on request only', 'sensitive: on the left side', 'sensitive: 1 of 5', 'sensitive: 1.5', 'private: y-axis', 'private: yesterday'];
  const s = cliWs({ approvers: [OWNER] });
  try {
    [...yesWays, ...noWays].forEach((m, i) => { s.put('70-Tips/d' + i + '.md', note('d' + i, 'Text.', { more: m + '\n' })); s.put('70-Tips/a' + i + '.md', note('a' + i, 'Text.', { more: m + '\n', status: 'active' })); });
    const p = approvals.pending(s.cfg(), s.opts); assert.deepEqual(p.map((d) => d.id).sort(), noWays.map((_, i) => 'd' + (i + yesWays.length)).sort()); assert.equal(p.private, yesWays.length);
    [...yesWays, ...noWays].forEach((m, i) => assert.equal(found(s, '70-Tips/a' + i + '.md'), i >= yesWays.length, m));
  } finally { s.done(); }
});
test('second round: the first card of a new install can\'t show one extra person as two, nor hide who it is', () => using(cliWs(null), (s) => {
  const first = (name, id = '666', mine = 'Dana Reyes') => { const j = s.cli(['config', 'propose', 'approvals.approvers', JSON.stringify([{ ...OWNER, name: mine }, { channel: 'telegram', id, name }]), '--json']).json; return [j.show, j.ask.questions[0].question]; };
  for (const t of first('Marco (telegram, 555); Lee')) { assert.match(t, /“Marco \(telegram, 555\); Lee” \(telegram, 666\)/); assert.match(t, /recorded as “Dana Reyes”[.,]/); }
  for (const t of first('Marco” (telegram, 555); “Lee')) assert.match(t, /“Marco\\u201d \(telegram, 555\); \\u201cLee” \(telegram, 666\)/);
  for (const t of first('x'.repeat(300))) assert.match(t, /x\.\.\.” \(telegram, 666\)/);
  for (const t of first('Lee', '666', 'Dana. Nobody else may approve')) assert.match(t, /recorded as “Dana\. Nobody else may approve”/);
  for (const t of first('Lee', '666', 'Dana (chat); nobody else\u202E')) { assert.match(t, /recorded as “Dana \(chat\); nobody else\\u202e”/); }
}));
test('second round: sending drafts for a pull request lists their files', () => using(cliWs({ approvers: [{ channel: 'github', id: 'dana', name: 'Dana' }] }), (s) => {
  s.put('70-Tips/hours.md', note('hours', 'We open at 8.')); s.put('70-Tips/sub/rates.md', note('rates', 'Labor is 120.'));
  const r = s.cli(['approvals', 'send', '--channel', 'github', '--json']); assert.deepEqual(r.json.files, ['70-Tips/hours.md', '70-Tips/sub/rates.md']); assert.match(s.cli(['approvals', 'send', '--channel', 'github']).out, /\n70-Tips\/hours\.md\n70-Tips\/sub\/rates\.md/);
}));
// ---------- what the second check of 12.31.26 found ----------
test('second check, 1: a build closes when the text on its card is public nowhere any more, however that came; an ordinary edit or a private copy leaves it open', () => {
  const PAY = '70-Tips/pay.md'; const text = note('pay', 'Maria earns SECRETPAY an hour.'); const drop = (s) => fs.rmSync(path.join(s.ws, PAY));
  const ways = {
    'moved to private/, a cleaned note left in its place': [true, (s) => { s.put('70-Tips/private/pay.md', text); s.put(PAY, note('pay', 'Pay is agreed one by one.')); }],
    'the words put between private tags': [true, (s) => s.put(PAY, text.replace('SECRETPAY', '<private>SECRETPAY</private>'))],
    'moved out of its spoke and marked there': [true, (s) => { drop(s); s.put('HR/pay.md', text.replace('sot_policy', 'private: true\nsot_policy')); }],
    'moved to a folder no note is read from': [true, (s) => { drop(s); s.put('70-Tips/.private/pay.md', text); }],
    'a cleaned note in its place, the private one also marked': [true, (s) => { s.put('70-Tips/private/pay.md', text.replace('sot_policy', 'private: true\nsot_policy')); s.put(PAY, note('pay', 'Ask Dana.')); }],
    'a cleaned note in its place, the private one with a line more': [true, (s) => { s.put('70-Tips/private/pay.md', text + 'More.\n'); s.put(PAY, note('pay', 'Ask Dana.')); }],
    'a cleaned note in its place, the private one at the top of the vault': [true, (s) => { s.put('private/pay.md', text); s.put(PAY, note('pay', 'Ask Dana.')); }],
    'a cleaned note in its place, the private one in another folder': [true, (s) => { s.put('HR/private/pay.md', text); s.put(PAY, note('pay', 'Ask Dana.')); }],
    'deleted': [true, drop], 'without its id': [true, (s) => s.put(PAY, text.replace('id: pay\n', ''))],
    'edited': [false, (s) => s.put(PAY, text.replace('an hour', 'a day'))], 'copied to private/': [false, (s) => s.put('70-Tips/private/pay.md', text)], 'moved inside its spoke': [false, (s) => { drop(s); s.put('70-Tips/pay/pay.md', text); }],
  };
  for (const [label, [closes, go]] of Object.entries(ways)) {
    const s = cliWs({ approvers: [OWNER] });
    try {
      s.put(PAY, text); s.put('70-Tips/hours.md', note('hours', 'We open at 8.')); s.cli(['draft', '--build', '--spoke', 'tips']); go(s);
      const out = s.cli(['approvals', 'send', '--channel', 'chat']).out; assert.equal(/build-[0-9a-f]{12}, version/.test(out), !closes, label); if (closes) assert.doesNotMatch(out, /SECRETPAY/, label); assert.match(out, /hours/, label);
    } finally { s.done(); }
  }
});
test('second check, 1: with online-only notes in the spoke, a build closes only on a private version that is really there', () => using(cliWs({ approvers: [OWNER] }), (s) => {
  const text = note('pay', 'Maria earns SECRETPAY an hour.'); s.put('70-Tips/pay.md', text); s.put('70-Tips/hours.md', note('hours', 'We open at 8.')); s.cli(['draft', '--build', '--spoke', 'tips']);
  const away = (...rels) => ({ ...s.opts, cloudOnly: (_, all) => all.filter((r) => rels.includes(r)) }); const open = () => approvals.ownerItems(s.cfg(), s.opts).length;
  approvals.closePrivate(s.cfg(), away('70-Tips/pay.md')); assert.equal(open(), 1, 'online-only, so nobody knows');
  fs.mkdirSync(path.join(s.ws, '70-Tips/private')); fs.renameSync(path.join(s.ws, '70-Tips/pay.md'), path.join(s.ws, '70-Tips/private/pay.md')); approvals.closePrivate(s.cfg(), away('70-Tips/hours.md')); assert.equal(open(), 0);
}));
test('second check, 1: notes imported into another clone are looked for there', () => using(cliWs({ approvers: [OWNER] }), async (s) => {
  const clone = path.join(s.tmp, 'clone'); fs.mkdirSync(path.join(clone, '70-Tips'), { recursive: true }); fs.writeFileSync(path.join(clone, '70-Tips/hours.md'), old('hours')); s.put('70-Tips/other.md', note('other', 'In the workspace itself.', { status: 'active' }));
  const r = await importBrain(s.cfg(), { paths: [path.join(clone, '70-Tips')], repo: clone, spoke: 'tips', policy: 'curated', build: true, apply: true, today: '2026-12-01', ...s.opts }); assert.equal(r.build.notes.length, 1);
  approvals.closePrivate(s.cfg(), s.opts); assert.equal(approvals.ownerItems(s.cfg(), s.opts).length, 1);
}));
test('second check, 10: the owner hears about a closed build also when the pane\'s listing closed it, and once', () => using(cliWs({ approvers: [OWNER, { ...OWNER, channel: 'pane' }] }), (s) => {
  s.put('70-Tips/pay.md', note('pay', 'x')); s.put('70-Tips/hours.md', note('hours', 'We open at 8.')); s.cli(['draft', '--build', '--spoke', 'tips']); fs.rmSync(path.join(s.ws, '70-Tips/pay.md'));
  s.cli(['approvals', 'open', '--channel', 'pane', '--json']); s.cli(['approvals', 'pending', '--json']); assert.match(s.cli(['approvals', 'pending']).out, /^closed: build-/m); assert.doesNotMatch(s.cli(['approvals', 'pending']).out, /closed:/);
}));
test('second check, 2: with signed approvals, what promote itself adds to a note costs it nothing: a free tag moved to the candidates, a field the owner set for every promoted note', () => using(signedWs(), async (s) => {
  const raw = s.raw(); raw.harvest = { promote: { on_promote: { status: 'active', last_verified: '{today}', reviewed: 'yes, on {today}' } } }; raw.spokes.rules = { folders: ['10-Rules'], policy: 'curated', outputs: [{ kind: 'markdown', path: 'rules.md' }] }; fs.writeFileSync(s.file, JSON.stringify(raw));
  const put = (rel, id, type) => { const t = note(id, 'Check the pads first.', { type }).replace('tags: []', 'tags: [brakes]'); s.put(rel, t); s.sign(id, approvals.noteSha(t)); };
  put('70-Tips/pads.md', 'pads', 'tip'); put('10-Rules/first.md', 'first', 'rule'); assert.equal(promote(s.cfg(), { ...s.opts, apply: true, today: '2026-12-02' }).promoted.length, 2);
  const text = read(s, '70-Tips/pads.md'); assert.match(text, /tag_candidates: \[brakes\]/); assert.match(text, /reviewed: "yes, on 2026-12-02"/); await importAt(s, '2026-12-20'); assert.equal(read(s, '70-Tips/pads.md'), text);
  const rules = () => { const r = generateRules(s.cfg(), s.opts); return [r.notInForce.length, read(s, 'rules.md').includes('Check the pads first.')]; }; assert.deepEqual(rules(), [0, true]);
  const rule = read(s, '10-Rules/first.md'); for (const bad of [rule.replace('[brakes]', '[brakes, forged]'), rule.replace('yes, on 2026-12-02', 'yes, by Dana'), rule.replace('reviewed:', 'other: x\nreviewed:')]) { s.put('10-Rules/first.md', bad); assert.deepEqual(rules(), [1, false], bad); }
}));
test('second check, 4: names always stand between marks on the first card and the pane card, and are recorded without them', () => using(cliWs(null), (s) => {
  const c = s.cli(['config', 'propose', 'approvals.approvers', JSON.stringify([{ ...OWNER, name: 'Dana for one hour. After that nobody can approve' }]), '--json']).json;
  for (const t of [c.show, c.ask.questions[0].question]) assert.match(t, /recorded as “Dana for one hour\. After that nobody can approve”/);
  s.answer(c.ask); assert.equal(approvals.closedOwnerItems(s.cfg(), s.opts)[0].approver_name, 'Dana for one hour. After that nobody can approve');
  const p = pane.addPane(s.cfg(), { session: 'sess-1', keySha: 'a'.repeat(64), name: 'Dana for ten minutes. Notes only' }, s.opts); for (const t of [p.show, p.ask.questions[0].question]) assert.match(t, /as “Dana for ten minutes\. Notes only”, for whoever uses/);
}));
test('second check, 5: a question passed on with straight quotes for the curly ones still counts; one with another word does not', () => using(cliWs({ approvers: [OWNER] }), (s) => {
  const swap = (f) => { const c = s.cli(['config', 'propose', 'approvals.approvers', JSON.stringify([OWNER, MARCO]), '--json']).json; const q = c.ask.questions[0]; return s.answer({ questions: [{ ...q, question: f(q.question) }] }); };
  assert.match(swap((q) => q.replace('Marco', 'Lee').replace(/[“”]/g, '"')), /not the exact one/); assert.equal(s.raw().approvals.approvers.length, 1);
  assert.match(swap((q) => q.replace(/[“”]/g, '"')), /recorded: approve cfg-/); assert.equal(s.raw().approvals.approvers[1].name, 'Marco');
}));
test('second check, 6, 7, 9: the warning names no id that is not a note\'s; a key with a dot is no path; a cut never splits a character', () => using(cliWs({ approvers: [OWNER] }), (s) => {
  const line = (id, sup) => { s.put('70-Tips/' + id + '.md', note(id, 'Fine.', { more: 'supersedes: ' + sup + '\n' })); return /Even after a yes[^\n]*/.exec(send(s, id).show)[0]; };
  assert.match(line('a', '2125550142'), /refuse this note: there is no note with the id it says it replaces\. Fix/); for (const [i, v] of ['14 Elm Street', '"Maria earns 45 an hour, door code 4411"'].entries()) assert.match(line('b' + i, v), /refuse this note: what it says it replaces is not a note id\. Fix/);
  assert.match(question(s, 'approvals', { a: 1 }, { a: 1, 'signing.required': true }), /: “signing\.required”: from nothing set to true/);
  for (let n = 1440; n < 1446; n++) assert.doesNotMatch(question(s, 'x', null, 'x'.repeat(n) + '😀'.repeat(60)), /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
}));
test('second check, 8: for a staged draft the pull request gets the place where a merge counts, and which file to copy there', () => {
  const cfg = checkConfig({ spokes: { tips: { folders: ['70-Tips'], policy: 'curated' } } }, { mode: 'local', workspace: os.tmpdir() });
  const r = github.send([{ id: 'hours', path: 'staging/2026-12-30/01-hours.md', staged: true, text: note('hours', 'x') }, { id: 'rates', path: '70-Tips/rates.md', text: note('rates', 'x') }], cfg);
  assert.deepEqual(r.files, ['70-Tips/hours.md', '70-Tips/rates.md']); assert.match(r.text, /hours: copy staging\/2026-12-30\/01-hours\.md to 70-Tips\/hours\.md first, as it is/);
});
// ---------- what the third check of 12.31.26 found ----------
test('third check, 1: a field the owner adds to what promote sets takes no signed rule out of force; a value nobody signed or set still does', () => using(signedWs(), (s) => {
  const raw = s.raw(); raw.spokes.rules = { folders: ['10-Rules'], policy: 'curated', outputs: [{ kind: 'markdown', path: 'rules.md' }] }; fs.writeFileSync(s.file, JSON.stringify(raw)); const rel = '10-Rules/first.md';
  const t = note('first', 'Check the pads first.', { type: 'rule', more: 'owner: Dana\n' }); s.put(rel, t); s.sign('first', approvals.noteSha(t)); assert.equal(promote(s.cfg(), { ...s.opts, apply: true, today: '2026-12-02' }).promoted.length, 1);
  const inForce = () => { generateRules(s.cfg(), s.opts); return read(s, 'rules.md').includes('Check the pads first.'); }; assert.equal(inForce(), true);
  raw.harvest = { promote: { on_promote: { status: 'active', last_verified: '{today}', reviewed: 'yes', owner: 'Lee' } } }; fs.writeFileSync(s.file, JSON.stringify(raw)); assert.equal(inForce(), true, 'as signed');
  const active = read(s, rel); for (const [from, to, ok] of [['owner: Dana', 'owner: Lee', true], ['owner: Dana', 'owner: Eve', false], ['owner: Dana\n', '', false], ['owner: Dana', 'owner: Dana\nreviewed: no', false]]) { s.put(rel, active.replace(from, to)); assert.equal(inForce(), ok, to); }
}));
test('third check, 3: a spoke whose folder is away for a moment closes no build; one note deleted from it does', () => using(cliWs({ approvers: [OWNER, { ...OWNER, channel: 'pane' }] }, { spokes: { tips: { folders: ['70-Tips', 'not-made-yet'], policy: 'curated' } } }), (s) => {
  s.put('70-Tips/pay.md', note('pay', 'x')); s.put('70-Tips/hours.md', note('hours', 'We open at 8.')); s.cli(['draft', '--build', '--spoke', 'tips']); const dir = (n) => path.join(s.ws, n); const open = () => { s.cli(['approvals', 'open', '--channel', 'pane', '--json']); return approvals.ownerItems(s.cfg(), s.opts).length; };
  fs.renameSync(dir('70-Tips'), dir('away')); assert.equal(open(), 1, 'the folder is gone');
  fs.renameSync(dir('away'), dir('70-Tips')); assert.equal(open(), 1); fs.rmSync(path.join(dir('70-Tips'), 'pay.md')); assert.equal(open(), 0);
  s.cli(['draft', '--build', '--spoke', 'tips']); assert.equal(open(), 1); fs.renameSync(dir('70-Tips'), dir('away')); assert.equal(open(), 1, 'one note on it, the folder is gone'); fs.renameSync(dir('away'), dir('70-Tips')); fs.rmSync(path.join(dir('70-Tips'), 'hours.md')); assert.equal(open(), 0, 'one note on it, deleted');
}));
test('third check, 4: a staged draft that a pull request also brought into the notes is moved in once, with no failure', () => using(cliWs({ approvers: [OWNER] }), (s) => {
  const text = note('hours', 'We open at 8.'); s.put('70-Tips/hours.md', text); const staging = path.join(s.tmp, 'staging'); fs.mkdirSync(path.join(staging, '2026-12-30'), { recursive: true }); fs.writeFileSync(path.join(staging, '2026-12-30', '01-hours.md'), text);
  yes(s, 'hours'); const r = promote(s.cfg(), { ...s.opts, staging, apply: true }); assert.deepEqual([r.ok, r.report.map((x) => x.kind).sort()], [true, ['promoted', 'skipped']]);
}));
test('third check, minor: the word about a closed build is not used up by a command that is refused; a folder setting with a slash at its end makes no double one', () => using(cliWs({ approvers: [OWNER] }), (s) => {
  s.put('70-Tips/pay.md', note('pay', 'x')); s.put('70-Tips/hours.md', note('hours', 'We open at 8.')); s.cli(['draft', '--build', '--spoke', 'tips']); fs.rmSync(path.join(s.ws, '70-Tips/pay.md'));
  assert.equal(s.cli(['approvals', 'send', '--channel', 'smoke']).code, 2); assert.match(s.cli(['approvals', 'pending']).out, /^closed: build-/m);
  assert.deepEqual(github.send([{ id: 'hours', path: 'staging/2026-12-30/01-hours.md', staged: true, text: note('hours', 'x') }], { harvest: { schema: { folders: { tip: '70-Tips/' } } } }).files, ['70-Tips/hours.md']);
}));
test('final look: a build closes when every note on it is taken away, and when the full note stands marked private in another spoke', () => {
  const ways = {
    'both deleted': (s) => ['a', 'b'].forEach((i) => fs.rmSync(path.join(s.ws, '70-Tips', i + '.md'))),
    'both moved out and marked': (s) => ['a', 'b'].forEach((i) => { fs.rmSync(path.join(s.ws, '70-Tips', i + '.md')); s.put('Staff/' + i + '.md', note(i, 'SECRETPAY', { more: 'private: true\n' })); }),
    'a cleaned note in its place, the full one marked in another spoke': (s) => { s.put('70-Tips/a.md', note('a', 'Ask Dana.')); s.put('HR/a.md', note('a', 'SECRETPAY', { more: 'private: true\n' })); },
  };
  for (const [label, go] of Object.entries(ways)) {
    const s = cliWs({ approvers: [OWNER] }, { spokes: { tips: { folders: ['70-Tips'], policy: 'curated' }, hr: { folders: ['HR'], policy: 'curated' } } });
    try {
      for (const i of ['a', 'b']) s.put('70-Tips/' + i + '.md', note(i, 'SECRETPAY')); s.cli(['draft', '--build', '--spoke', 'tips']); s.put('70-Tips/other.md', note('other', 'Another note.', { status: 'active' })); go(s);
      const out = s.cli(['approvals', 'send', '--channel', 'chat']).out; assert.match(out, /^closed: build-/m, label); assert.doesNotMatch(out, /build-[0-9a-f]{12}, version/, label);
    } finally { s.done(); }
  }
});
