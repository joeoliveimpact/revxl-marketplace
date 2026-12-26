// 0.2.5 review of 12.24.26, group A: people's details that reached a reference guide, or were lost from an internal spoke.
// Every person and number here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PLUGIN, approvalsInstall, cliWs } from './helpers.mjs';
import { checkConfig } from '../../core/config.mjs';
import { mask } from '../../core/scan.mjs';
import { noteRules } from '../../core/schema.mjs';
import { buildSplit, draftFromMaterials, namesInNote, openBuild, rememberPeople, writeDraft } from '../../core/draft.mjs';
import { importBrain } from '../../core/importer.mjs';
import { harvestLocal } from '../../core/harvest.mjs';
import { buildCard, cardText, ownerItems, pending } from '../../core/approvals.mjs';
import * as pane from '../../adapters/pane.mjs';

const TODAY = '2026-12-01';
const OWNER = { channel: 'chat', id: 'owner', name: 'Owner' };
const SPOKES = { inside: { folders: ['inside'], policy: 'curated', use: 'internal' }, guide: { folders: ['guide'], policy: 'curated', use: 'reference' },
  book: { folders: ['book'], policy: 'log', use: 'reference' }, plain: { folders: ['plain'], policy: 'curated' } };
const install = (spokes = SPOKES, extra = {}) => approvalsInstall({ approvers: [OWNER] }, { spokes, ...extra });
const draft = (s, spoke, d) => writeDraft(s.cfg, { type: 'fact', spoke, ...d }, { today: TODAY, ...s.opts });
const waiting = (s, spoke) => pending(s.cfg, { ...s.opts, staging: null }).filter((d) => d.spoke === spoke);
const text = (fm, body) => `---\n${Object.entries(fm).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n${body}\n`;
const reply = (o) => async () => ({ text: JSON.stringify(o), cost: 0 });

// ---------- A1 ----------
function server() {
  const s = approvalsInstall();
  s.cfg = checkConfig({ root: s.home, bind: '127.0.0.1', port: 1, readers: { workers: { spokes: ['guidance'] } }, spokes: { guidance: { folders: ['Guidance'], policy: 'curated', use: 'reference' }, log: { folders: ['Calls'], policy: 'curated', use: 'internal' } },
    harvest: { schema: { folders: { fact: 'Guidance', summary: 'Calls' } } } }, { mode: 'server' });
  s.staging = path.join(s.home, 'staging-test');
  s.go = (d) => writeDraft(s.cfg, { title: 'Refund asked', body: 'Dana Reyes asked for a refund.', ...d }, { today: TODAY, ...s.opts, staging: s.staging });
  return s;
}
test('A1: on a server a note for one spoke is refused when its type is filed in another spoke, and nothing is staged', async () => {
  const s = server();
  try {
    const r = await s.go({ spoke: 'log', type: 'fact' });
    assert.equal(r.ok, false);
    assert.match(r.refused, /type fact .*spoke guidance, not in log/);
    assert.equal(fs.existsSync(s.staging), false);
    assert.equal((await s.go({ spoke: 'log', type: 'summary' })).written, true, 'a type of its own still goes in');
    let asked = null;
    await draftFromMaterials(s.cfg, [{ name: 'call', text: 'x' }], { spoke: 'log', yes: true, today: TODAY, ...s.opts, staging: s.staging, claude: async (p) => { asked = p; return { text: '{"notes":[]}' }; } });
    assert.match(asked, /type is one of: summary\./, 'the model is offered only the types that stay in this spoke');
  } finally { s.done(); }
});

// ---------- A2 ----------
test('A2: a note that would go active in a reference guide without a card for it is held back when it names a listed person or holds a contact', async () => {
  const s = install();
  try {
    s.put('book/a.md', text({ title: 'Call one' }, 'Dana Reyes wants the 6 inch cake.'));
    s.put('book/b.md', text({ title: 'Call two' }, 'Call back on 914-555-0142.'));
    s.put('book/c.md', text({ title: 'Call three', email: 'dana@example.com' }, 'Wants a cake.'));
    s.put('book/d.md', text({ title: 'Oven' }, 'The oven runs hot.'));
    const r = await importBrain(s.cfg, { paths: ['book'], spoke: 'book', policy: 'log', apply: true, people: ['Dana Reyes'], today: TODAY, ...s.opts });
    const by = Object.fromEntries(r.report.map((x) => [x.path, x]));
    assert.deepEqual(['a', 'b', 'c', 'd'].map((k) => by[`book/${k}.md`].status), ['draft', 'draft', 'draft', 'active']);
    assert.match(by['book/a.md'].asked, /Dana Reyes/);
    assert.match(by['book/b.md'].asked, /phone/);
    assert.match(by['book/c.md'].asked, /email/);
    s.put('guide/v.md', text({ title: 'Vouched', id: 'v-1' }, 'Dana Reyes likes it hot.'));
    s.put('list.txt', 'v-1\n');
    const v = await importBrain(s.cfg, { paths: ['guide'], spoke: 'guide', policy: 'curated', vouched: path.join(s.ws, 'list.txt'), vouchedBy: 'Joe', apply: true, build: true, people: ['Dana Reyes'], today: TODAY, ...s.opts });
    assert.equal(v.report[0].status, 'draft', JSON.stringify(v));
    assert.match(v.report[0].asked, /Dana Reyes/);
    assert.equal(v.vouch, null);
  } finally { s.done(); }
});
test('A2: with nobody saying who the notes name, such an import into a reference guide changes nothing and says what to add; an internal spoke is as before', async () => {
  const s = install();
  try {
    s.put('book/a.md', text({ title: 'Call one' }, 'Dana Reyes wants the 6 inch cake.'));
    const before = fs.readFileSync(path.join(s.ws, 'book/a.md'), 'utf8');
    const go = (o = {}) => importBrain(s.cfg, { paths: ['book'], spoke: 'book', policy: 'log', today: TODAY, ...s.opts, ...o });
    assert.equal((await go()).ok, true, 'the dry run still shows the plan');
    const r = await go({ apply: true });
    assert.equal(r.ok, false);
    assert.match(r.refused, /reference guide.*--people/);
    assert.equal(fs.readFileSync(path.join(s.ws, 'book/a.md'), 'utf8'), before);
    assert.equal((await go({ apply: true, people: [] })).report[0].status, 'active', '--people none is an answer');
  } finally { s.done(); }
});

// ---------- A3 ----------
test('A3: the harvest does not run into a reference guide: session lines hold names, and it says so', async () => {
  const s = install(SPOKES, { harvest: { spoke: 'guide' } });
  try {
    s.put('.claude/workspace.yml', 'layout: 2\n');
    s.put('sessions/2026-11-20-aaaaaaaa.md', '---\nformat: 1\nsession_id: a\nstatus: closed\n---\n## Findings\n- Dana Reyes wants invoices on the 1st. [lasting]\n');
    const r = await harvestLocal(s.cfg, { today: TODAY, ...s.opts, scorer: { add() {}, reindex() {}, search: () => [], text: () => '' }, claude: reply({ same: false }) });
    assert.equal(r.ok, false);
    assert.match(r.reason, /guide is a reference guide/);
    assert.equal(fs.existsSync(path.join(s.ws, 'guide')), false);
  } finally { s.done(); }
});

// ---------- A4 ----------
test('A4: an internal spoke and a reference guide never share a folder: the same one, one inside the other or the whole workspace is refused', () => {
  const cfg = (a, b, use = 'internal') => checkConfig({ spokes: { calls: { folders: [a], use }, guide: { folders: [b], use: 'reference' } } }, { mode: 'local', workspace: '.' });
  for (const [a, b] of [['Shared/Calls', 'Shared'], ['Shared', 'Shared/Guide'], ['Shared', 'shared/'], ['', 'Guide'], ['.\\Shared\\Calls', 'Shared']]) assert.throws(() => cfg(a, b), /spoke calls .*internal.*guide.*reference/, `${a} | ${b}`);
  cfg('Shared-Calls', 'Shared'); cfg('Calls', 'Guide'); cfg('Shared/Calls', 'Shared', 'reference');
});

// ---------- A5 ----------
test('A5: in a reference guide a contact in any field is blocked: a tag that is no term, a source, or a field an import kept', async () => {
  const s = install();
  try {
    for (const d of [{ tags: ['alex@example.com'] }, { source: 'manual:alex@example.com@2026-12-24' }, { fields: { phone: '914-555-0142' } }, { fields: { phone: '9145550142' } }, { fields: { 'e-mail': 'dana@example.com' } }]) {
      const r = await draft(s, 'guide', { title: 'Clean title', body: 'A clean body.', people: [], ...d });
      assert.equal(r.written, false, JSON.stringify(d));
      assert.match(r.problems.join(' '), /email|phone/, JSON.stringify(d));
    }
    assert.equal((await draft(s, 'inside', { title: 'In', body: 'x y', tags: ['alex@example.com'], source: 'manual:alex@example.com@2026-12-24' })).written, true, 'an internal spoke keeps them');
    assert.equal((await draft(s, 'guide', { title: 'Plain', body: 'A clean body.', people: [], source: 'material:0a1b2c3d4e5f@2026-12-24', fields: { related: ['[[2026-12-01-12345678]]'] } })).written, true, 'codes and dates are no phone number');
  } finally { s.done(); }
});
test('A5: a listed name in the id, the file name or another field is found, and the advice says a new title is needed', async () => {
  const fm = (o) => text({ title: 'Refund', id: 'refund', type: 'fact', status: 'draft', ...o }, 'It was paid back.');
  assert.deepEqual(namesInNote(fm({ id: 'dana-reyes-refund' }), ['Dana Reyes']), ['Dana Reyes']);
  assert.deepEqual(namesInNote(fm({ client: 'Dana Reyes' }), ['Dana Reyes']), ['Dana Reyes']);
  assert.deepEqual(namesInNote(fm({ id: 'refund-for-dana' }), ['Dana Reyes']), ['Dana']);
  assert.deepEqual(namesInNote(fm({ id: 'how-orders-will-ship' }), ['Will Reyes']), [], 'an everyday word in an id is no name');
  const s = install();
  try {
    const r = await draft(s, 'guide', { title: 'Dana Reyes refund', body: 'Paid back.', people: ['Dana Reyes'] });
    assert.match(r.advice.join(' '), /Dana Reyes.*new title/);
  } finally { s.done(); }
});

// ---------- A6 ----------
test('A6: names listed in lower case or with a curly apostrophe are looked for, and everyday words still are not', () => {
  const note = (body) => text({ title: 'Refund', id: 'refund' }, body);
  assert.deepEqual(namesInNote(note('Dana gets a refund.'), ['dana']), ['Dana']);
  assert.deepEqual(namesInNote(note('We told dana to wait.'), ['dana reyes']), ['Dana']);
  assert.deepEqual(namesInNote(note("Ask O'Brien first."), ['O’Brien']), ["O'Brien"]);
  assert.deepEqual(namesInNote(note('The delivery van will wait.'), ['Kim van Dorn', 'will']), []);
});
test('A6: phone numbers from other countries: with a country code they are blocked and masked in every spoke but an internal one; written the local way, in a reference guide', async () => {
  const s = install();
  try {
    const go = async (spoke, n) => (await draft(s, spoke, { title: 'The plumber', body: `The plumber answers on ${n} until six.`, people: [] })).ok;
    for (const n of ['+44 20 7946 0958', '+91 98765 43210', '+49 (0)30 1234 5678', '+33 1 23 45 67 89', '+4915123456789']) {
      assert.deepEqual([await go('guide', n), await go('plain', n), await go('inside', n)], [false, false, true], n);
      assert.equal(mask(`x ${n} y`), 'x [PHONE] y', n);
      assert.equal(mask(`x ${n} y`, { contacts: true }), `x ${n} y`, n);
    }
    for (const n of ['07700 900123', '030 1234 5678', '06 12 34 56 78', '0412 345 678', '612 34 56 78']) {
      assert.equal(await go('guide', n), false, n);
      assert.equal(mask(`x ${n} y`, { personal: true }), 'x [PHONE] y', n);
    }
    for (const n of ['01-12-2026 09.30', '2021 2022 2023 2024', '+10 to +20 degrees', '1 700 000 cakes', '0.5 to 0.75 of 100']) assert.equal(await go('guide', n), true, n);
  } finally { s.done(); }
});
test('A6: the card says it looked only at its own notes, and turning a spoke into a reference guide names the notes already there that hold a contact', async () => {
  const w = cliWs({ approvers: [OWNER] });
  try {
    w.put('70-Tips/old.md', text({ id: 'old', title: 'Old', status: 'active', type: 'tip' }, 'Dana Reyes, 914-555-0142.'));
    w.put('70-Tips/fine.md', text({ id: 'fine', title: 'Fine', status: 'active', type: 'tip' }, 'The oven runs hot.'));
    const r = w.cli(['spoke', 'set', 'tips', '--use', 'reference']);
    assert.match(r.out, /2 note\(s\) already in it were not checked for people's names/);
    assert.match(r.out, /1 of them hold(s)? a phone number, an email or an address: old/);
    assert.doesNotMatch(w.cli(['spoke', 'set', 'tips', '--description', 'x']).out, /already in it/, 'said when it becomes one, not on every change');
  } finally { w.done(); }
  const s = install();
  try {
    await draft(s, 'guide', { title: 'Hours', body: 'Open at nine.', people: ['Dana Reyes'] });
    const b = buildSplit(s.cfg, waiting(s, 'guide')).build;
    assert.match(openBuild(s.cfg, { spoke: 'guide', plan: 'p', notes: b }, s.opts).plan, /no name of anyone in the source material was found in these notes\. Notes already in the spoke were not looked at\./);
  } finally { s.done(); }
});

// ---------- A7 ----------
test('A7: many note writers at once lose no list of names and none of them crashes', async () => {
  const s = install();
  try {
    const N = 16;
    const js = path.join(s.home, 'writer.mjs');
    fs.writeFileSync(js, `import { rememberPeople } from ${JSON.stringify(pathToFileURL(path.join(PLUGIN, 'core', 'draft.mjs')).href)};
const cfg = JSON.parse(process.argv[2]); const i = process.argv[3]; const at = Number(process.argv[4]);
while (Date.now() < at) { /* all at once */ }
for (let k = 0; k < 5; k++) rememberPeople(cfg, 'guide', { ['n' + i + '-' + k]: ['P' + i] }, { env: process.env, home: ${JSON.stringify(s.home)} });`);
    const at = Date.now() + 2500;
    const codes = await Promise.all(Array.from({ length: N }, (_, i) => new Promise((ok) => { let err = ''; const c = spawn(process.execPath, [js, JSON.stringify(s.cfg), String(i), String(at)], { env: s.env, windowsHide: true }); c.stderr.on('data', (d) => { err += d; }); c.on('exit', (code) => ok(code ? err.slice(0, 300) : 0)); })));
    assert.deepEqual(codes.filter(Boolean), []);
    const { workDir } = await import('../../core/engine.mjs');
    const kept = JSON.parse(fs.readFileSync(path.join(workDir(s.cfg, s.opts), 'people', 'guide.json'), 'utf8'));
    assert.equal(Object.keys(kept).length, N * 5);
  } finally { s.done(); }
});

// ---------- A8 ----------
test('A8: a note of a reference guide asked on its own shows the names still in it, or that nobody listed them: in the chat, the pane and Telegram text', async () => {
  const s = install();
  try {
    await draft(s, 'guide', { title: 'Hot oven', body: 'Dana likes it hot.', people: ['Dana Reyes'], type: 'rule' });
    await draft(s, 'guide', { title: 'Cold oven', body: 'Keep it shut.', type: 'rule' });
    await draft(s, 'inside', { title: 'Inside', body: 'Dana likes it hot.', type: 'rule' });
    const card = async (id) => cardText({ ...(await buildCard(s.cfg, pending(s.cfg, { ...s.opts, staging: null }).find((d) => d.id === id), { jev: s.opts })), plain: true });
    assert.match(await card('hot-oven'), /reference guide.*names? (is|are) still in it: Dana/);
    assert.match(await card('cold-oven'), /not checked for people's names/);
    assert.doesNotMatch(await card('inside'), /reference guide|people's names/);
    const why = Object.fromEntries(pane.list(s.cfg, { ...s.opts, staging: null, user: 'owner' }).items.map((x) => [x.id, x.why]));
    assert.match(why['hot-oven'], /still in it: Dana/);
    assert.equal(ownerItems(s.cfg, s.opts).length, 0);
  } finally { s.done(); }
});

// ---------- A9 ----------
test('A9: an internal spoke keeps a foreign mobile number written as one run, and an email with a long number in it', async () => {
  const s = install();
  try {
    for (const n of ['+4915123456789', '+5511912345678']) {
      assert.equal(mask(`Mobile ${n}.`, { contacts: true }), `Mobile ${n}.`);
      assert.equal((await draft(s, 'inside', { title: 'Mobile', body: `Mobile ${n}.` })).written, true, n);
    }
    assert.equal((await draft(s, 'inside', { title: 'Mail', body: 'Write to joe19851204@example.com.' })).written, true);
    assert.equal(mask('4915123456789', { contacts: true }), '[CARD]', 'without the + it is still a card number');
  } finally { s.done(); }
});

// ---------- the independent re-check of 12.24.26 ----------
test('A6 re-check: the other ways a number is written are blocked and masked in a reference guide', async () => {
  const s = install();
  try {
    for (const n of ['(914)555-0142', '+44\u00a020\u00a07946\u00a00958', '+44\u201020\u20107946\u20100958', '0044 20 7946 0958', '(020) 7946 0958', '612 345 678', '98765 43210', '0151 23456789', '+34 612 345 678']) {
      const r = await draft(s, 'guide', { title: 'The plumber', body: `The plumber answers on ${n} until six.`, people: [] });
      assert.equal(r.ok, false, n);
      assert.equal(mask(`x ${n} y`, noteRules(s.cfg.spokes.guide)), 'x [PHONE] y', n);
    }
    assert.equal((await draft(s, 'plain', { title: 'P', body: 'Call (914)555-0142.' })).ok, false, 'the US form in every spoke but an internal one');
  } finally { s.done(); }
});
test('A6 re-check: numbers that are no phone numbers pass', async () => {
  const s = install();
  try {
    for (const n of ['+10 000 000', '+12.500.000 views', '+20 2026-12-24', '+02 2026-12-01 10:30', '+51.5074 -0.1278', '01 02 03 04 05', '01.02.03.04.05', 'SKU 0123 456 789', 'part no. 612 345 678', '09.30 10.30 11.30', '$1,250,000', '2026-12-24 09:30']) {
      for (const spoke of ['guide', 'plain']) { const r = await draft(s, spoke, { title: 'Sizes', body: `It says ${n} here.`, people: [] }); assert.equal(r.ok, true, `${spoke}: ${n}: ${r.problems}`); }
    }
    for (const src of ['material:notes@12.24.26', 'tool:graphify@0.9.2']) assert.equal((await draft(s, 'guide', { title: 'Tool', body: 'x y', source: src, people: [] })).ok, true, src);
  } finally { s.done(); }
});
test('A9 re-check: an internal spoke takes a mobile number in any of these forms', async () => {
  const s = install();
  try {
    for (const n of ['+44 7700 900123', '07700 900123', '+49 151 23456789', '0151 23456789', '0044 7700 900123']) assert.equal((await draft(s, 'inside', { title: 'Mobile', body: `Dana: ${n}.` })).ok, true, n);
    assert.equal((await draft(s, 'inside', { title: 'Account', body: 'Account 60123456.' })).ok, false, 'a long number that is no phone number is still blocked');
  } finally { s.done(); }
});
test('A6 re-check: a list in capitals or with one small letter, accents, nested fields and ids are found; everyday words in an id are not', () => {
  const note = (body, fm = {}) => text({ title: 'Refund', id: 'refund', ...fm }, body);
  assert.deepEqual(namesInNote(note('We promised it to Dana.'), ['DANA REYES']), ['Dana']);
  assert.deepEqual(namesInNote(note('We promised it to Dana.'), ['dana Reyes']), ['Dana']);
  assert.deepEqual(namesInNote(note('Will gets it.'), ['WILL REYES']), ['Will']);
  assert.deepEqual(namesInNote(note('Ask Jose first.'), ['José Pérez']), ['José']);
  assert.deepEqual(namesInNote('---\ntitle: Refund\nid: refund\ncontact:\n  name: Dana Reyes\n---\nx\n', ['Dana Reyes']), ['Dana Reyes']);
  assert.deepEqual(namesInNote(note('x', { id: 'jose-o-brien-refund' }), ["José O'Brien"]), ["José O'Brien"]);
  assert.deepEqual(namesInNote(note('Send it on Mondays.', { title: 'How to bill clients', id: 'how-to-bill-clients' }), ['Bill Reyes']), []);
});
test('A7 re-check: two writers of one title keep both lists; an import keeps its list for every note that waits, however it is asked', async () => {
  const s = install();
  try {
    rememberPeople(s.cfg, 'guide', { hours: ['Dana Reyes'] }, s.opts); rememberPeople(s.cfg, 'guide', { hours: ['Omar Haddad'] }, s.opts);
    s.put('guide/hours.md', text({ id: 'hours', title: 'Hours', status: 'draft', type: 'fact' }, 'Dana opens at nine, Omar closes.'));
    const card = async (id) => cardText({ ...(await buildCard(s.cfg, pending(s.cfg, { ...s.opts, staging: null }).find((d) => d.id === id), { jev: s.opts })), plain: true });
    assert.match(await card('hours'), /still in it: (Dana, Omar|Omar, Dana)\./);
    s.put('book/a.md', text({ title: 'Call one', id: 'call-one' }, 'Dana Reyes wants a cake.'));
    await importBrain(s.cfg, { paths: ['book'], spoke: 'book', policy: 'log', apply: true, people: ['Dana Reyes'], today: TODAY, ...s.opts });
    assert.match(await card('call-one'), /still in it: Dana Reyes/);
    s.put('guide/b.md', text({ title: 'Tread', id: 'tread' }, 'Omar measures it.'));
    await importBrain(s.cfg, { paths: ['guide'], spoke: 'guide', policy: 'curated', apply: true, build: false, people: ['Omar Haddad'], today: TODAY, ...s.opts });
    assert.match(await card('tread'), /still in it: Omar/);
    const again = await importBrain(s.cfg, { paths: ['book'], spoke: 'book', policy: 'log', apply: true, today: TODAY, ...s.opts });
    assert.equal(again.ok, true, 'nothing new goes in, so nothing is asked');
  } finally { s.done(); }
});
test('A7 re-check: processes that replace one file at the same moment all succeed', async () => {
  const s = install();
  try {
    const js = path.join(s.home, 'w.mjs'); const file = path.join(s.home, 'one.json');
    fs.writeFileSync(js, `import { writeFileAtomic } from ${JSON.stringify(pathToFileURL(path.join(PLUGIN, 'core', 'notes.mjs')).href)};
const at = Number(process.argv[2]); while (Date.now() < at) { /* all at once */ }
for (let k = 0; k < 20; k++) writeFileAtomic(${JSON.stringify(file)}, String(k));`);
    const at = Date.now() + 1500;
    const codes = await Promise.all(Array.from({ length: 8 }, () => new Promise((ok) => { const c = spawn(process.execPath, [js, String(at)], { windowsHide: true }); c.on('exit', ok); })));
    assert.deepEqual(codes.filter(Boolean), []);
  } finally { s.done(); }
});
test('A4 re-check: other spellings of one folder are the same folder', () => {
  const cfg = (a) => checkConfig({ spokes: { calls: { folders: [a], use: 'internal' }, guide: { folders: ['Shared/é'], use: 'reference' } } }, { mode: 'local', workspace: '.' });
  for (const a of ['Shared//é/x', 'Shared/./é', 'Shared./é ', 'Shared/e\u0301']) assert.throws(() => cfg(a), /shares a folder/, a);
});
test('A3, A5 re-check: a spoke nobody was asked about does not file notes in a reference guide\'s folder', async () => {
  const s = install({ all: { folders: [''], policy: 'curated' }, guide: { folders: ['20-Facts'], policy: 'curated', use: 'reference' } }, { harvest: { spoke: 'all' } });
  try {
    const r = await draft(s, 'all', { title: 'Late', body: 'Dana pays late.' });
    assert.match(r.refused, /reference guide guide/);
    assert.equal((await draft(s, 'all', { title: 'Late', body: 'Dana pays late.', type: 'lesson' })).written, true);
    let asked = null;
    await draftFromMaterials(s.cfg, [{ name: 'x', text: 'x' }], { spoke: 'all', yes: true, today: TODAY, ...s.opts, claude: async (p) => { asked = p; return { text: '{"notes":[]}' }; } });
    assert.doesNotMatch(/type is one of: ([^.]*)/.exec(asked)[1], /\bfact\b/);
  } finally { s.done(); }
});
test('A6 re-check: config set of a spoke\'s use says the same about the notes already there as spoke set', () => {
  const w = cliWs({ approvers: [OWNER] });
  try {
    w.put('70-Tips/old.md', text({ id: 'old', title: 'Old', status: 'active', type: 'tip' }, 'Dana Reyes, 914-555-0142.'));
    assert.match(w.cli(['config', 'set', 'spokes.tips.use', 'reference']).out, /1 note\(s\) already in it were not checked/);
  } finally { w.done(); }
});

// ---------- the second re-check of 12.24.26 ----------
test('A6 second re-check: "no.", "nr." or "order" before a phone number does not make it a code', async () => {
  const s = install();
  try {
    for (const n of ['Phone no. 020 7946 0958', 'Mobile no. 98765 43210', 'Contact no: 0412 345 678', 'Tel nr. 612 34 56 78', 'To order: 020 7946 0958', '01 02 34 56 78', '+299 123 456', '+48 600 123 456', '+7 912 345 67 89', '98765 43210 98765 43211',
      '+7 912 345-67-89', '+34 612 345-678', '+34 612 345 - 678', '+33 612 345/678', '+55 119 876-54321', '+61 412 345 (678)', '+8 800 555 35 35', '+39 06.12.1987', 'Parking lot: 020 7946 0958', 'It rings a lot. 0412 345 678', 'Codes: 612 345 678', 'For the next batch: 0412 345 678', '610 230 450']) {
      const r = await draft(s, 'guide', { title: 'The plumber', body: `${n} is the plumber.`, people: [] });
      assert.equal(r.ok, false, n);
      assert.match(mask(n, noteRules(s.cfg.spokes.guide)), /\[PHONE\]/, n);
    }
  } finally { s.done(); }
});
test('A6 second re-check: codes, zip codes, sizes, counting rows and dates pass', async () => {
  const s = install();
  try {
    for (const n of ['ZIP codes 90210 94105', 'Case 007 2026-12-24', 'Case 007 24.12.2026', '08 09 10 11 12', 'Sizes 800 600 400', 'Batch 0123 456 789', '001 002 003 004', '+20 24.12.2026', '+20 12/24/2026', '+12 345 678', '+5 10 15 20 25', 'Order no. 612 345 678', 'Part number 0123 456 789']) {
      for (const spoke of ['guide', 'plain']) { const r = await draft(s, spoke, { title: 'Sizes', body: `It says ${n} here.`, people: [] }); assert.equal(r.ok, true, `${spoke}: ${n}: ${r.problems}`); }
    }
  } finally { s.done(); }
});
test('A6 second re-check: a name in another alphabet is found in the text, never guessed from an id that says nothing', () => {
  const note = (id, body) => text({ id, title: 'Как печь' }, body);
  for (const id of ['note', 'note-2']) assert.deepEqual(namesInNote(note(id, 'Печь горячая.'), ['Иван Петров', '田中']), [], id);
  assert.deepEqual(namesInNote(note('note', 'Спросите Иван Петров.'), ['Иван Петров']), ['Иван Петров']);
  assert.deepEqual(namesInNote(note('dana-reyes-refund', 'x'), ['Dana Reyes']), ['Dana Reyes'], 'a Latin name in an id still is');
});
test('A5 second re-check: a spoke that is not there, or whose every note would land in a reference guide, is refused before anything is paid for', async () => {
  const s = install({ sub: { folders: ['guide/sub'], policy: 'curated' }, guide: { folders: ['guide'], policy: 'curated', use: 'reference' } });
  try {
    let calls = 0; const claude = async () => { calls++; return { text: '{"notes":[]}' }; };
    for (const [spoke, why] of [['nope', /no spoke called "nope"/], ['sub', /reference guide guide/]]) for (const yes of [false, true]) {
      const r = await draftFromMaterials(s.cfg, [{ name: 'x', text: 'x' }], { spoke, yes, claude, today: TODAY, ...s.opts });
      assert.equal(r.ok, false); assert.match(r.refused ?? '', why, `${spoke} ${yes}`);
    }
    assert.equal(calls, 0);
  } finally { s.done(); }
  const w = cliWs({ approvers: [OWNER] });
  try {
    const m = w.put('m.txt', 'The oven runs hot.');
    const r = w.cli(['draft', '--spoke', 'nope', '--material', m, '--yes']);
    assert.match(r.out + r.err, /no spoke called "nope"/); assert.doesNotMatch(r.err, /\bat .*:\d+/);
  } finally { w.done(); }
});
