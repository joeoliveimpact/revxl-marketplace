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
import { importBrain } from '../../core/importer.mjs';
import { promote } from '../../core/promote.mjs';
import { createSearch } from '../../core/search.mjs';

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
  assert.match(q, /^Apply this owner setting change\? Who may approve here \(approvals\.approvers\): adds Marco \(telegram, 555\); takes off Lee \(telegram, 9\) \(change cfg-[0-9a-f]{12}, version [0-9a-f]{12}\)\. \[fz:[\w-]+\]$/);
  assert.doesNotMatch(q, /Dana/, 'who stays is not news');
  assert.match(ask(s, 'approvals.allow_any', true), /\? Whether anyone at all may approve here \(approvals\.allow_any\): from nothing set to true \(change /);
  assert.match(ask(s, 'approvals', { approvers: [OWNER, MARCO], allow_any: true }), /\? approvals: approvers: adds Marco \(telegram, 555\); takes off Lee \(telegram, 9\); allow_any: from nothing set to true \(change /);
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
    runs: [note('runs', 'Then run rm -rf /tmp/x on it.'), /the safety scan stops line 15 of the file \(command\)/],
    gone: [note('gone', 'New.', { more: 'supersedes: no-such-note\n' }), /no note with id no-such-note to supersede/],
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
