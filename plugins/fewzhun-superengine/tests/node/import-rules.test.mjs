// What goes into a spoke built from an existing workspace (A2.h): the out-by-rule table (one test per
// row), older copies, distill, the unclear files and the Haiku sorter (a FEWZHUN_CLAUDE stub, no live
// call), the owner's flips, the three groups on the dry run and the build card, and the three holes:
// a scan-flagged note in a log spoke is asked one by one, frontmatter private: true is hidden from the
// mirror and search, and vouched notes stay out of search until the vouch is approved. Plus the out list:
// a note searchable now stays searchable unless the owner names it, and the undo puts the list back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN, approvalsInstall } from './helpers.mjs';
import { DISTILL_BYTES, OUT_RULES, copyMarks, distillWhy, groupsText, importBrain, olderCopies, outRule, sortFile, undoImport, unclearWhy } from '../../core/importer.mjs';
import { closedOwnerItems, openRequests, ownerItems, pending } from '../../core/approvals.mjs';
import { createSearch } from '../../core/search.mjs';
import { outListFile, readOutList, syncMirror } from '../../core/engine.mjs';
import { listNotes } from '../../core/notes.mjs';
import * as chat from '../../adapters/chat.mjs';

const FIXTURE = path.join(PLUGIN, 'tests', 'fixtures', 'import-rules');
const TODAY = '2026-12-01';
const rule = (below, rel) => outRule(below, rel)?.rule ?? null;

// A stand-in claude: "PICK:<x>" in the input picks x, "FAIL" fails, "GARBAGE" answers prose; in the
// fixture, brain/todo.md is out and brain/scratch.md fails. Every call is logged (path, and the whole input).
const STUB = `import fs from 'node:fs';
let input = ''; for await (const c of process.stdin) input += c;
fs.appendFileSync(new URL('./calls.log', import.meta.url), (/=== PATH ===\\r?\\n(.*)/.exec(input)?.[1] || '?') + '\\n');
fs.appendFileSync(new URL('./inputs.log', import.meta.url), input + '\\n');
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
out({ type: 'system', subtype: 'init', tools: [], mcp_servers: [], model: 'claude-haiku-test', apiKeySource: 'none' });
const fail = input.includes('FAIL') || input.includes('brain/scratch.md');
const pick = /PICK:(\\w+)/.exec(input)?.[1] || (input.includes('brain/todo.md') ? 'out' : 'in');
const result = input.includes('GARBAGE') ? 'I think it is in.' : JSON.stringify({ pick });
out({ type: 'result', is_error: fail, result, total_cost_usd: 0.0001, modelUsage: { 'claude-haiku-test': {} } });
`;
function setup() {
  const s = approvalsInstall({ approvers: [{ channel: 'chat', id: 'owner', name: 'Owner' }] },
    { spokes: { brain: { folders: ['brain'], policy: 'curated' }, journal: { folders: ['journal'], policy: 'log' } } });
  fs.cpSync(FIXTURE, s.ws, { recursive: true });
  fs.writeFileSync(path.join(s.home, 'fake-claude.mjs'), STUB);
  s.env.FEWZHUN_CLAUDE = path.join(s.home, 'fake-claude.mjs');
  s.calls = () => { try { return fs.readFileSync(path.join(s.home, 'calls.log'), 'utf8').split('\n').filter(Boolean); } catch { return []; } };
  s.inputs = () => { try { return fs.readFileSync(path.join(s.home, 'inputs.log'), 'utf8'); } catch { return ''; } };
  s.imp = (o = {}) => importBrain(s.cfg, { paths: ['brain'], spoke: 'brain', policy: 'curated', today: TODAY, cloudOnly: () => [], ...s.opts, ...o });
  s.log = (o = {}) => importBrain(s.cfg, { paths: ['journal'], spoke: 'journal', policy: 'log', today: TODAY, apply: true, cloudOnly: () => [], ...s.opts, ...o });
  // search over every file in both spokes (a fake engine returns them all); floor null: this is about what
  // search may SHOW, not relevance
  const engine = (spoke) => listNotes(s.ws, s.cfg.spokes[spoke].folders, { cloudOnly: () => [] }).map((p, i) => ({ path: p, score: 1 - i * 0.001 }));
  s.find = async () => (await createSearch({ ...s.cfg, search: { ...s.cfg.search, floor: null } }, { engine, env: s.env, today: TODAY }).search('brakes', { limit: 20 })).hits.map((h) => h.path).sort();
  return s;
}
const groups = (res) => Object.fromEntries(res.report.map((r) => [r.path, `${r.group}${r.rule ? ` (${r.rule})` : ''}`]));
const row = (res, p) => res.report.find((r) => r.path === p);
const approve = (s, item, answer = 'Approve') => {
  const [a] = chat.send([item], s.cfg, s.opts);
  return chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_response: { answers: { [a.ask.questions[0].question]: answer } } }, { ...s.opts, user: 'owner' })[0];
};

// ---------- the out-by-rule table: one test per row, each with notes that stay in ----------
test('rule table: exactly four rows, in this order; the output row goes to Needs your call', () => {
  assert.deepEqual(OUT_RULES.map((r) => [r.rule, r.group]), [['plumbing', 'out'], ['session log', 'out'], ['archive', 'out'], ['output', 'needs']]);
});
test('rule row plumbing: CLAUDE.md (any case), .claude/ rules, skills, agents and settings, scaffold files; a note about them stays in', () => {
  for (const rel of ['CLAUDE.md', 'team/claude.md', '.claude/rules/x.md', '.claude/skills/s/SKILL.md', '.claude/agents/a.md', '.claude/settings.md', 'GOALS.md', 'ARCHITECTURE.md', 'MEMORY.md', 'PLANNING.md', 'skills/x/SKILL.md']) assert.equal(rule(rel), 'plumbing', rel);
  for (const rel of ['claude-tips.md', 'goals for 2027.md', 'notes/architecture-of-the-shop.md', 'RULES.md', 'rules/labor.md']) assert.equal(rule(rel), null, rel);
});
test('rule row session log: handoff, Checkpoint, STATUS, findings only at the workspace root; session-summary-* and sessions/ anywhere; the same names in a folder stay in', () => {
  for (const rel of ['handoff.md', 'Checkpoint.md', 'STATUS.md', 'findings.md', 'session-summary-12.01.26.md', 'sessions/12.01.26.md', 'a/Sessions/x.md']) assert.equal(rule(rel), 'session log', rel);
  for (const rel of ['research/findings.md', 'ops/status.md', 'tasks/handoff.md', 'status-of-the-lift.md', 'findings-from-the-survey.md', 'session notes.md']) assert.equal(rule(rel), null, rel);
  assert.equal(rule('handoff.md', 'brain/handoff.md'), null, 'at the top of the named folder is not the workspace root');
});
test('rule row archive: _archive, _recycle-bin, archive/, old/ (any case, any depth); names that only contain the word stay in', () => {
  for (const rel of ['_archive/x.md', '_recycle-bin/x.md', 'Archive/x.md', 'old/x.md', 'a/old/b.md']) assert.equal(rule(rel), 'archive', rel);
  for (const rel of ['old-cars.md', 'archive-policy.md', 'folder/older/x.md']) assert.equal(rule(rel), null, rel);
});
test('rule row output: output/, build/, dist/, out/ folders go to Needs your call; names that only start with the word stay in', () => {
  for (const rel of ['output/x.md', 'output/research/x.md', 'brand/build/x.md', 'dist/x.md', 'sales/out/x.md']) assert.deepEqual([rule(rel), outRule(rel).group], ['output', 'needs'], rel);
  for (const rel of ['output-goals.md', 'outreach/x.md', 'builders/x.md']) assert.equal(rule(rel), null, rel);
});
test('older copies: old/copy/backup after a separator loses to its peer; versions alone decide; an unmarked file next to a version, or a dated series, is Needs your call', () => {
  assert.deepEqual([copyMarks('a/Pricing v2.md').v, copyMarks('a/Pricing v2.md').stem, copyMarks('a/Report - 10.30.26.md').date, copyMarks('a/Homepage copy.md').old], [2, 'a/pricing', '2026-10-30', false]);
  const m = olderCopies(['a/Pricing v1.md', 'a/Pricing v2.md', 'a/Notes - old.md', 'a/Notes.md', 'a/Report - 10.01.26.md', 'a/Report - 10.30.26.md', 'a/Report - Copy.md',
    'b/Pricing v1.md', 'b/Pricing.md', 'a/2026-01-05.md', 'a/2026-01-06.md', 'a/brakes.md', 'a/oldname.md', 'a/Homepage.md', 'a/Homepage copy.md',
    'c/Brand - Guide - 10.01.26.md', 'c/Brand - Guide - 11.15.26.md']);
  const series = (names) => ({ group: 'needs', reason: `one of a series with the same name (${names}): which belong in?` });
  assert.deepEqual(Object.fromEntries(m), {
    'a/Pricing v1.md': { group: 'out', reason: 'an older version of a/Pricing v2.md' },
    'a/Notes - old.md': { group: 'out', reason: 'marked as an old copy (of a/Notes.md)' },
    'a/Report - 10.01.26.md': series('a/Report - 10.01.26.md, a/Report - 10.30.26.md'), 'a/Report - 10.30.26.md': series('a/Report - 10.01.26.md, a/Report - 10.30.26.md'),
    'a/Report - Copy.md': { group: 'out', reason: 'marked as an old copy (of a/Report - 10.01.26.md, a/Report - 10.30.26.md)' },
    'b/Pricing v1.md': series('b/Pricing v1.md, b/Pricing.md'), 'b/Pricing.md': series('b/Pricing v1.md, b/Pricing.md'),
    'c/Brand - Guide - 10.01.26.md': series('c/Brand - Guide - 10.01.26.md, c/Brand - Guide - 11.15.26.md'), 'c/Brand - Guide - 11.15.26.md': series('c/Brand - Guide - 10.01.26.md, c/Brand - Guide - 11.15.26.md'),
  }, 'dates alone never make an older copy; "Homepage copy" is a name');
});
test('distill: a raw transcript by its file name (first or last word) or type, or a file over 50 KB; folder names and other words stay notes', () => {
  assert.equal(DISTILL_BYTES, 50 * 1024);
  for (const rel of ['calls/client call transcript.md', 'Transcript - Acme call - 12.01.26.md', 'a/transcripts.md']) assert.equal(distillWhy(rel, {}, 100), 'a raw transcript', rel);
  assert.equal(distillWhy('x.md', { type: 'transcript' }, 100), 'a raw transcript');
  for (const rel of ['Transcription vendors.md', 'How we handle transcript requests.md', 'Transcripts/acme notes.md']) assert.equal(distillWhy(rel, {}, 100), null, rel);
  assert.match(distillWhy('x.md', {}, DISTILL_BYTES + 1), /^over 50 KB/);
  assert.equal(distillWhy('x.md', {}, DISTILL_BYTES), null);
});
test('unclear (code cannot place it): a scratch-like name, no text besides headings, mostly a task list; a written note is clear', () => {
  assert.equal(unclearWhy('a/todo.md', 'Ring the supplier.'), 'a scratch-like file name');
  assert.equal(unclearWhy('a/Untitled 2.md', 'x y'), 'a scratch-like file name');
  assert.equal(unclearWhy('a/x.md', '# Only a heading\n'), 'no text besides headings');
  assert.equal(unclearWhy('a/x.md', '- [ ] a\n- [x] b\nnote\n'), 'mostly a task list');
  assert.equal(unclearWhy('a/x.md', 'Replace pads in pairs.\n'), null);
  assert.equal(unclearWhy('a/meeting notes.md', 'We agreed on 140 a pair.\n'), null);
});
test('sorter: one pick-one answer per file through the FEWZHUN_CLAUDE seam; a failed call or an answer off the list is needs_owner, never in', async () => {
  const s = setup();
  try {
    const ask = (text) => sortFile('a/x.md', text, { env: s.env });
    for (const p of ['in', 'out', 'distill', 'needs_owner']) assert.deepEqual(await ask(`PICK:${p}`), { pick: p });
    assert.equal((await ask('PICK:maybe')).pick, 'needs_owner');
    assert.equal((await ask('GARBAGE')).pick, 'needs_owner');
    const f = await ask('FAIL');
    assert.deepEqual([f.pick, /model run failed/.test(f.failed)], ['needs_owner', true]);
    const none = await sortFile('a/x.md', 'x', { env: { ...s.env, FEWZHUN_CLAUDE: path.join(s.home, 'missing.mjs') } });
    assert.equal(none.pick, 'needs_owner', 'no model at all is needs_owner too');
  } finally { s.done(); }
});

// ---------- the fixture workspace ----------
const EXPECTED = {
  'brain/CLAUDE.md': 'out (plumbing)', 'brain/GOALS.md': 'out (plumbing)', 'brain/handoff.md': 'in',
  'brain/session-summary-12.01.26.md': 'out (session log)', 'brain/sessions/12.01.26.md': 'out (session log)',
  'brain/_archive/pricing-2025.md': 'out (archive)', 'brain/old/brakes.md': 'out (archive)', 'brain/output/weekly-report.md': 'needs (output)',
  'brain/offers/Pricing v1.md': 'out (older copy)', 'brain/offers/Pricing v2.md': 'in',
  'brain/reports/Brakes - Report - 10.01.26.md': 'needs (older copy)', 'brain/reports/Brakes - Report - 10.30.26.md': 'needs (older copy)',
  'brain/calls/client call transcript.md': 'out (distill)', 'brain/margins.md': 'out',
  'brain/how-to/labor-rate.md': 'in', 'brain/how-to/brake-pads.md': 'in', 'brain/research/tire-pressure.md': 'in',
  'brain/todo.md': 'needs (unclear)', 'brain/scratch.md': 'needs (unclear)',
};

test('fixture dry run: every file lands in its rule\'s group with a reason; the unclear ones wait (no model call without the go) and the sorter\'s price is shown; nothing changes', async () => {
  const s = setup();
  try {
    const before = fs.readFileSync(path.join(s.ws, 'brain', 'CLAUDE.md'), 'utf8');
    const res = await s.imp();
    assert.deepEqual(groups(res), EXPECTED);
    assert.ok(res.report.every((r) => r.reason || r.why_in), 'every file has a reason');
    const t = row(res, 'brain/calls/client call transcript.md');
    assert.deepEqual([t.action, /draft --material/.test(t.reason)], ['distill', true]);
    assert.equal(row(res, 'brain/offers/Pricing v1.md').reason, 'an older version of brain/offers/Pricing v2.md');
    assert.match(row(res, 'brain/margins.md').reason, /^private/);
    assert.deepEqual([res.counts.in, res.counts.out, res.counts.needs, res.counts.distill], [5, 9, 5, 1]);
    assert.deepEqual([res.sort_estimate.files, res.sort_estimate.model, res.sort_estimate.usd > 0], [2, 'haiku', true]);
    assert.deepEqual(s.calls(), [], 'no model call without sort');
    assert.equal(fs.readFileSync(path.join(s.ws, 'brain', 'CLAUDE.md'), 'utf8'), before);
    assert.equal(fs.existsSync(outListFile(s.cfg, 'brain', s.opts)), false, 'a dry run writes no out list');
  } finally { s.done(); }
});

test('fixture with the sorter: only the unclear files are asked, their text masked; a failed call stays Needs your call; an apply without --yes keeps the answers the dry run got', async () => {
  const s = setup();
  try {
    const res = await s.imp({ sort: true });
    assert.deepEqual(s.calls().sort(), ['brain/scratch.md', 'brain/todo.md'], 'only the two unclear files reach the model');
    assert.ok(!/owner@example\.com|hunter2hunter2/.test(s.inputs()), 'an email or a password in a file never reaches the model');
    assert.match(s.inputs(), /\[EMAIL\]/);
    const g = groups(res);
    assert.deepEqual([g['brain/todo.md'], g['brain/scratch.md']], ['out (sorter: out)', 'needs (sorter: needs_owner)']);
    assert.match(row(res, 'brain/scratch.md').reason, /the sorter failed/);
    assert.equal(res.sort_estimate, undefined);
    const applied = await s.imp({ apply: true });
    const only = (x) => Object.fromEntries(x.report.map((r) => [r.path, r.group]));
    assert.deepEqual(only(applied), only(res), 'the apply without --yes groups exactly as the dry run with --yes');
    assert.equal(groups(applied)['brain/todo.md'], 'out (sorter: out)', 'the sorter\'s answer is reused');
    assert.equal(s.calls().length, 2, 'no model call without sort');
    assert.equal(applied.sort_estimate.files, 1, 'only the failed one is still unsorted');
  } finally { s.done(); }
});

test('fixture flips: one file or a whole group; a file named beats its group; private never flips; a name that matches no file is refused', async () => {
  const s = setup();
  try {
    let g = groups(await s.imp({ flipIn: ['needs', 'brain/offers/Pricing v1.md'], flipOut: 'brain/research/tire-pressure.md' }));
    assert.deepEqual([g['brain/todo.md'], g['brain/scratch.md'], g['brain/offers/Pricing v1.md'], g['brain/research/tire-pressure.md']], ['in', 'in', 'in', 'out (owner)']);
    const res = await s.imp({ flipIn: ['out'], flipOut: ['brain/CLAUDE.md'] });
    g = groups(res);
    assert.deepEqual([g['brain/GOALS.md'], g['brain/calls/client call transcript.md'], g['brain/CLAUDE.md'], g['brain/margins.md'], g['brain/todo.md']], ['in', 'in', 'out (plumbing)', 'out', 'needs (unclear)']);
    assert.match(row(res, 'brain/GOALS.md').why_in, /^taken in by the owner \(was: workspace plumbing/);
    for (const bad of [['brain/nope.md'], ['todo.md']]) assert.match((await s.imp({ flipIn: bad })).refused, /--in\/--out name no file of this import/, bad[0]);
    assert.match((await s.imp({ flipOut: ['brain\\typo.md'] })).refused, /brain\/typo\.md/);
  } finally { s.done(); }
});

test('fixture apply: the card lists the three groups with counts and reasons, private files as a count only; a searchable note stays searchable unless named ("was searchable, will be hidden"); search shows no out, private, scan-flagged or unapproved note', async () => {
  const s = setup();
  try {
    const before = await s.find();
    assert.ok(['brain/_archive/pricing-2025.md', 'journal/sessions/12.02.26.md'].every((p) => before.includes(p)), 'before the import: an active archive note and a log spoke\'s session note show');
    const m0 = syncMirror(s.cfg, 'journal', { ...s.opts, cloudOnly: () => [] });
    assert.deepEqual([m0.private, fs.existsSync(path.join(m0.dir, 'journal', 'owner-pay.md'))], [1, false], 'private: true never reaches the mirror, imported or not');
    // the dry run: the live archive note would stay searchable
    const dry = await s.imp();
    assert.equal(row(dry, 'brain/_archive/pricing-2025.md').search, 'searchable now: stays searchable unless you name it with --out');
    assert.ok(groupsText(dry.report).split('\n').includes('- brain/_archive/pricing-2025.md: in an archive or recycle-bin folder [searchable now: stays searchable unless you name it with --out]'));
    // the apply, the owner naming it
    const res = await s.imp({ apply: true, build: true, vouched: path.join(s.ws, 'vouched.txt'), vouchedBy: 'Sam', flipOut: ['brain/_archive/pricing-2025.md'] });
    assert.equal(res.ok, true, JSON.stringify(res.refused));
    assert.equal(res.out_list.files, 14, 'Out (by rule) and Needs your call, the named live note included');
    const text = res.build.text;
    assert.match(text, /^plan: import of 1 path\(s\) into spoke brain \(curated\): .*; In 5, Out \(by rule\) 9, Needs your call 5 \(each file and its reason in the last sample\)$/m);
    assert.match(text, /^=== In \/ Out \(by rule\) \/ Needs your call ===$/m);
    for (const line of ['Needs your call (5):', '- brain/todo.md: unclear (a scratch-like file name); the sorter has not read it', 'Out (by rule) (9):',
      '- brain/CLAUDE.md: workspace plumbing (agent instructions, settings or scaffold), not knowledge', '- brain/offers/Pricing v1.md: an older version of brain/offers/Pricing v2.md',
      '- brain/_archive/pricing-2025.md: in an archive or recycle-bin folder [was searchable, will be hidden]', '- 1 private file(s), left as they are (not named here)',
      'In (5):', '- brain/offers/Pricing v2.md: a knowledge note']) {
      assert.ok(text.split('\n').includes(line), line);
    }
    assert.ok(!text.includes('margins'), 'no private file name on the card');
    assert.ok(!res.build.notes.some((n) => n.id === 'labor-rate'), 'the vouched note is on the vouch list, not the build');
    assert.match(fs.readFileSync(path.join(s.ws, 'brain', 'CLAUDE.md'), 'utf8'), /^# Agent instructions/, 'an out file is never touched');
    // the log spoke: the scan-flagged note is a draft, asked one by one; the plain note is active; the session
    // note is out by rule but searchable now, so it stays searchable
    const log = await s.log();
    const flagged = row(log, 'journal/cache-reset.md');
    assert.deepEqual([flagged.status, /^scan: /.test(flagged.asked)], ['draft', true]);
    assert.equal(row(log, 'journal/shop-hours.md').status, 'active');
    assert.deepEqual([row(log, 'journal/sessions/12.02.26.md').rule, row(log, 'journal/sessions/12.02.26.md').search], ['session log', 'searchable now: stays searchable unless you name it with --out']);
    assert.ok(pending(s.cfg, { ...s.opts, staging: null, cloudOnly: () => [] }).some((d) => d.id === flagged.id), 'it waits for its own approval');
    assert.deepEqual(await s.find(), ['journal/sessions/12.02.26.md', 'journal/shop-hours.md'], 'no named out, private (curated or log), scan-flagged, queued or unapproved vouched note');
    // the mirror holds neither the private note nor the named out file
    const m = syncMirror(s.cfg, 'brain', { ...s.opts, cloudOnly: () => [] });
    assert.ok(!fs.existsSync(path.join(m.dir, 'brain', '_archive', 'pricing-2025.md')) && m.left_out > 0);
    // once a person approves the vouch, the vouched note shows
    assert.equal(approve(s, res.vouch).ok, true);
    assert.deepEqual(await s.find(), ['brain/how-to/labor-rate.md', 'journal/sessions/12.02.26.md', 'journal/shop-hours.md']);
  } finally { s.done(); }
});

test('log spoke out list: a named out file is hidden, taken back in with --in it shows, and the undo of that import puts the out list back', async () => {
  const s = setup();
  try {
    const SESSION = 'journal/sessions/12.02.26.md';
    await s.log();
    assert.ok((await s.find()).includes(SESSION), 'searchable now, not named: stays');
    const named = await s.log({ flipOut: [SESSION] });
    assert.deepEqual([row(named, SESSION).search, Object.hasOwn(readOutList(s.cfg, 'journal', s.opts), SESSION)], ['was searchable, will be hidden', true]);
    assert.ok(!(await s.find()).includes(SESSION), 'named: hidden');
    const back = await s.log({ flipIn: [SESSION] });
    assert.deepEqual([row(back, SESSION).group, Object.hasOwn(readOutList(s.cfg, 'journal', s.opts), SESSION)], ['in', false]);
    assert.ok((await s.find()).includes(SESSION), 'taken in: shows');
    const u = undoImport(back.snapshot);
    assert.equal(u.out_list, 'restored');
    assert.ok(Object.hasOwn(readOutList(s.cfg, 'journal', s.opts), SESSION), 'the undo put the out list back');
    assert.ok(!(await s.find()).includes(SESSION), 'hidden again, as before that import');
    assert.equal(undoImport(back.snapshot).out_list, undefined, 'a second undo changes nothing');
    // the undo of the import that named it: the list as it was before (no entry)
    undoImport(named.snapshot);
    assert.ok((await s.find()).includes(SESSION));
  } finally { s.done(); }
});

test('import --undo withdraws the build and vouch it opened (and the question already asked), recorded as withdrawn; nothing phantom waits', async () => {
  const s = setup();
  try {
    const res = await s.imp({ apply: true, build: true, vouched: path.join(s.ws, 'vouched.txt'), vouchedBy: 'Sam' });
    chat.send([res.build], s.cfg, s.opts);
    assert.deepEqual(ownerItems(s.cfg, s.opts).map((it) => it.id).sort(), [res.build.id, res.vouch.id].sort());
    assert.ok(openRequests(s.cfg, s.opts).some((q) => q.id === res.build.id));
    const u = undoImport(res.snapshot, { cfg: s.cfg, ...s.opts });
    assert.deepEqual(u.withdrawn.sort(), [res.build.id, res.vouch.id].sort());
    assert.deepEqual(ownerItems(s.cfg, s.opts), [], 'no build or vouch waits any more');
    assert.ok(!openRequests(s.cfg, s.opts).some((q) => q.id === res.build.id), 'its question is closed too');
    const rows = closedOwnerItems(s.cfg, s.opts).filter((r) => r.id === res.build.id);
    assert.deepEqual([rows.length, rows[0].withdrawn, rows[0].decision], [1, 'import undone', undefined], 'withdrawn, never approved or rejected');
    assert.deepEqual(pending(s.cfg, { ...s.opts, staging: null, cloudOnly: () => [] }).filter((d) => d.path.startsWith('brain/')), [], 'no draft is left waiting');
    // an approval already answered stays as it was: only open items are withdrawn
    const again = await s.imp({ apply: true, vouched: path.join(s.ws, 'vouched.txt'), vouchedBy: 'Sam' });
    assert.equal(approve(s, again.vouch).ok, true);
    assert.deepEqual(undoImport(again.snapshot, { cfg: s.cfg, ...s.opts }).withdrawn, []);
  } finally { s.done(); }
});

test('the sorter is never offered for a file the owner already flipped', async () => {
  const s = setup();
  try {
    assert.equal((await s.imp()).sort_estimate.files, 2);
    assert.equal((await s.imp({ flipIn: ['brain/todo.md'] })).sort_estimate.files, 1, 'only scratch.md is still unclear');
    assert.equal((await s.imp({ apply: true, flipIn: ['needs'] })).sort_estimate, undefined, 'both flipped: no sorter offer');
  } finally { s.done(); }
});

test('a vouched note with a scan flag is asked one by one, not vouched', async () => {
  const s = setup();
  try {
    s.put('brain/how-to/labor-rate.md', '---\nid: labor-rate\ntitle: Labor rate\nstatus: active\n---\nRun `sudo rm -rf /tmp/cache` before quoting.\n');
    const res = await s.imp({ apply: true, vouched: path.join(s.ws, 'vouched.txt'), vouchedBy: 'Sam' });
    const r = row(res, 'brain/how-to/labor-rate.md');
    assert.deepEqual([r.status, /^scan: /.test(r.asked), res.vouch], ['draft', true, null]);
  } finally { s.done(); }
});

test('a rejected vouch keeps the vouched note out of search', async () => {
  const s = setup();
  try {
    const res = await s.imp({ apply: true, vouched: path.join(s.ws, 'vouched.txt'), vouchedBy: 'Sam' });
    assert.equal(approve(s, res.vouch, 'Reject').ok, true);
    const engine = () => [{ path: 'brain/how-to/labor-rate.md', score: 1 }];
    assert.deepEqual((await createSearch(s.cfg, { engine, env: s.env, today: TODAY }).search('labor', { spokes: ['brain'] })).hits, []);
  } finally { s.done(); }
});
