// What goes into a spoke built from an existing workspace (A2.h): the out-by-rule table (one test per
// row), older copies, distill, the unclear files and the Haiku sorter (a FEWZHUN_CLAUDE stub, no live
// call), the owner's flips, the three groups on the dry run and the build card, and the three holes:
// a scan-flagged note in a log spoke is asked one by one, frontmatter private: true is hidden from the
// mirror and search, and vouched notes stay out of search until the vouch is approved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN, approvalsInstall } from './helpers.mjs';
import { DISTILL_BYTES, OUT_RULES, copyMarks, distillWhy, importBrain, olderCopies, outRule, sortFile, unclearWhy } from '../../core/importer.mjs';
import { pending } from '../../core/approvals.mjs';
import { createSearch } from '../../core/search.mjs';
import { syncMirror } from '../../core/engine.mjs';
import { listNotes } from '../../core/notes.mjs';
import * as chat from '../../adapters/chat.mjs';

const FIXTURE = path.join(PLUGIN, 'tests', 'fixtures', 'import-rules');
const TODAY = '2026-12-01';
const rule = (rel) => outRule(rel)?.rule ?? null;

// A stand-in claude: "PICK:<x>" in the input picks x, "FAIL" fails, "GARBAGE" answers prose; in the
// fixture, brain/todo.md is out and brain/scratch.md fails. Every call is logged.
const STUB = `import fs from 'node:fs';
let input = ''; for await (const c of process.stdin) input += c;
fs.appendFileSync(new URL('./calls.log', import.meta.url), (/=== PATH ===\\r?\\n(.*)/.exec(input)?.[1] || '?') + '\\n');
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
  s.imp = (o = {}) => importBrain(s.cfg, { paths: ['brain'], spoke: 'brain', policy: 'curated', today: TODAY, cloudOnly: () => [], ...s.opts, ...o });
  return s;
}
const groups = (res) => Object.fromEntries(res.report.map((r) => [r.path, `${r.group}${r.rule ? ` (${r.rule})` : ''}`]));

// ---------- the out-by-rule table: one test per row, each with notes that stay in ----------
test('rule table: exactly four rows, in this order', () => {
  assert.deepEqual(OUT_RULES.map((r) => r.rule), ['plumbing', 'session log', 'archive', 'output']);
});
test('rule row plumbing: CLAUDE.md (any case), .claude/ rules, skills, agents and settings, scaffold files; a note about them stays in', () => {
  for (const rel of ['CLAUDE.md', 'team/claude.md', '.claude/rules/x.md', '.claude/skills/s/SKILL.md', '.claude/agents/a.md', '.claude/settings.md', 'GOALS.md', 'ARCHITECTURE.md', 'MEMORY.md', 'PLANNING.md', 'skills/x/SKILL.md']) assert.equal(rule(rel), 'plumbing', rel);
  for (const rel of ['claude-tips.md', 'goals for 2027.md', 'notes/architecture-of-the-shop.md', 'RULES.md', 'rules/labor.md']) assert.equal(rule(rel), null, rel);
});
test('rule row session log: handoff, Checkpoint, STATUS, findings, session-summary-*, sessions/; similar names stay in', () => {
  for (const rel of ['handoff.md', 'Checkpoint.md', 'STATUS.md', 'tasks/findings.md', 'session-summary-12.01.26.md', 'sessions/12.01.26.md', 'a/Sessions/x.md']) assert.equal(rule(rel), 'session log', rel);
  for (const rel of ['status-of-the-lift.md', 'findings-from-the-survey.md', 'session notes.md', 'handoffs/how-we-hand-off.md']) assert.equal(rule(rel), null, rel);
});
test('rule row archive: _archive, _recycle-bin, archive/, old/ (any case, any depth); names that only contain the word stay in', () => {
  for (const rel of ['_archive/x.md', '_recycle-bin/x.md', 'Archive/x.md', 'old/x.md', 'a/old/b.md']) assert.equal(rule(rel), 'archive', rel);
  for (const rel of ['old-cars.md', 'archive-policy.md', 'folder/older/x.md']) assert.equal(rule(rel), null, rel);
});
test('rule row output: output/, build/, dist/, out/ folders; names that only start with the word stay in', () => {
  for (const rel of ['output/x.md', 'build/x.md', 'dist/x.md', 'a/out/x.md']) assert.equal(rule(rel), 'output', rel);
  for (const rel of ['output-goals.md', 'outreach/x.md', 'builders/x.md']) assert.equal(rule(rel), null, rel);
});
test('older copies: the same name in the same folder with v1/v2, old, copy or a date; the newest goes in, a lone marked file stays in', () => {
  assert.deepEqual([copyMarks('a/Pricing v2.md').v, copyMarks('a/Pricing v2.md').stem, copyMarks('a/Report - 10.30.26.md').date], [2, 'a/pricing', '2026-10-30']);
  const m = olderCopies(['a/Pricing v1.md', 'a/Pricing v2.md', 'a/Notes - old.md', 'a/Notes.md', 'a/Report - 10.01.26.md', 'a/Report - 10.30.26.md', 'a/Report - Copy.md',
    'b/Pricing v1.md', 'a/2026-01-05.md', 'a/2026-01-06.md', 'a/brakes.md', 'a/oldname.md']);
  assert.deepEqual(Object.fromEntries(m), { 'a/Pricing v1.md': 'a/Pricing v2.md', 'a/Notes - old.md': 'a/Notes.md', 'a/Report - 10.01.26.md': 'a/Report - 10.30.26.md', 'a/Report - Copy.md': 'a/Report - 10.30.26.md' });
});
test('distill: a raw transcript (name or type) or a file over 50 KB; under the limit stays a note', () => {
  assert.equal(DISTILL_BYTES, 50 * 1024);
  assert.equal(distillWhy('calls/client call transcript.md', {}, 100), 'a raw transcript');
  assert.equal(distillWhy('x.md', { type: 'transcript' }, 100), 'a raw transcript');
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
  'brain/CLAUDE.md': 'out (plumbing)', 'brain/GOALS.md': 'out (plumbing)',
  'brain/handoff.md': 'out (session log)', 'brain/session-summary-12.01.26.md': 'out (session log)', 'brain/sessions/12.01.26.md': 'out (session log)',
  'brain/_archive/pricing-2025.md': 'out (archive)', 'brain/old/brakes.md': 'out (archive)', 'brain/output/weekly-report.md': 'out (output)',
  'brain/offers/Pricing v1.md': 'out (older copy)', 'brain/offers/Pricing v2.md': 'in',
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
    const t = res.report.find((r) => r.path === 'brain/calls/client call transcript.md');
    assert.deepEqual([t.action, /draft --material/.test(t.reason)], ['distill', true]);
    assert.equal(res.report.find((r) => r.path === 'brain/offers/Pricing v1.md').reason, 'an older copy of brain/offers/Pricing v2.md');
    assert.match(res.report.find((r) => r.path === 'brain/margins.md').reason, /^private/);
    assert.deepEqual([res.counts.in, res.counts.out, res.counts.needs, res.counts.distill], [4, 11, 2, 1]);
    assert.deepEqual([res.sort_estimate.files, res.sort_estimate.model, res.sort_estimate.usd > 0], [2, 'haiku', true]);
    assert.deepEqual(s.calls(), [], 'no model call without sort');
    assert.equal(fs.readFileSync(path.join(s.ws, 'brain', 'CLAUDE.md'), 'utf8'), before);
  } finally { s.done(); }
});

test('fixture with the sorter: only the unclear files are asked; a failed call stays Needs your call; a second run reuses the answers', async () => {
  const s = setup();
  try {
    const res = await s.imp({ sort: true });
    assert.deepEqual(s.calls().sort(), ['brain/scratch.md', 'brain/todo.md'], 'only the two unclear files reach the model');
    const g = groups(res);
    assert.deepEqual([g['brain/todo.md'], g['brain/scratch.md']], ['out (sorter: out)', 'needs (sorter: needs_owner)']);
    assert.match(res.report.find((r) => r.path === 'brain/scratch.md').reason, /the sorter failed/);
    assert.equal(res.sort_estimate, undefined);
    await s.imp({ sort: true });
    assert.deepEqual(s.calls().filter((c) => c === 'brain/todo.md').length, 1, 'the answer for todo.md is reused; the failed one is asked again');
  } finally { s.done(); }
});

test('fixture flips: one file or a whole group, before the build; a file named beats its group; private never flips', async () => {
  const s = setup();
  try {
    let g = groups(await s.imp({ flipIn: ['needs', 'brain/offers/Pricing v1.md'], flipOut: 'brain/research/tire-pressure.md' }));
    assert.deepEqual([g['brain/todo.md'], g['brain/scratch.md'], g['brain/offers/Pricing v1.md'], g['brain/research/tire-pressure.md']], ['in', 'in', 'in', 'out (owner)']);
    const res = await s.imp({ flipIn: ['out'], flipOut: ['brain/CLAUDE.md'] });
    g = groups(res);
    assert.deepEqual([g['brain/GOALS.md'], g['brain/calls/client call transcript.md'], g['brain/CLAUDE.md'], g['brain/margins.md'], g['brain/todo.md']], ['in', 'in', 'out (plumbing)', 'out', 'needs (unclear)']);
    assert.match(res.report.find((r) => r.path === 'brain/GOALS.md').why_in, /^taken in by the owner \(was: workspace plumbing/);
  } finally { s.done(); }
});

test('fixture apply: the build card lists In / Out (by rule) / Needs your call with counts (plan line) and every file with its reason (sample); search shows no out, private, scan-flagged or unapproved note', async () => {
  const s = setup();
  try {
    // search over every file in both spokes (a fake engine returns them all)
    const engine = (spoke) => listNotes(s.ws, s.cfg.spokes[spoke].folders, { cloudOnly: () => [] }).map((p, i) => ({ path: p, score: 1 - i * 0.001 }));
    // floor null: this test is about what search may SHOW, not relevance (every hit must otherwise share a word).
    const find = async () => (await createSearch({ ...s.cfg, search: { ...s.cfg.search, floor: null } }, { engine, env: s.env, today: TODAY }).search('brakes', { limit: 20 })).hits.map((h) => h.path).sort();
    const before = await find();
    const m0 = syncMirror(s.cfg, 'journal', { ...s.opts, cloudOnly: () => [] });
    assert.deepEqual([m0.private, fs.existsSync(path.join(m0.dir, 'journal', 'owner-pay.md'))], [1, false], 'private: true never reaches the mirror, imported or not');
    assert.ok(['brain/_archive/pricing-2025.md', 'journal/handoff.md'].every((p) => before.includes(p)), 'before the import: an active archive note and the handoff in a log spoke show');
    const res = await s.imp({ apply: true, build: true, vouched: path.join(s.ws, 'vouched.txt'), vouchedBy: 'Sam' });
    assert.equal(res.ok, true, JSON.stringify(res.refused));
    assert.equal(res.out_list.files, 13, 'Out (by rule) and Needs your call are on the out list');
    const text = res.build.text;
    assert.match(text, /^plan: import of 1 path\(s\) into spoke brain \(curated\): .*; In 4, Out \(by rule\) 11, Needs your call 2 \(each file and its reason in the last sample\)$/m);
    assert.match(text, /^=== In \/ Out \(by rule\) \/ Needs your call ===$/m);
    for (const line of ['Needs your call (2):', '- brain/todo.md: unclear (a scratch-like file name); the sorter has not read it', 'Out (by rule) (11):',
      '- brain/CLAUDE.md: workspace plumbing (agent instructions, settings or scaffold), not knowledge', '- brain/offers/Pricing v1.md: an older copy of brain/offers/Pricing v2.md', 'In (4):', '- brain/offers/Pricing v2.md: a knowledge note']) {
      assert.ok(text.split('\n').includes(line), line);
    }
    assert.ok(!res.build.notes.some((n) => n.id === 'labor-rate'), 'the vouched note is on the vouch list, not the build');
    assert.match(fs.readFileSync(path.join(s.ws, 'brain', 'CLAUDE.md'), 'utf8'), /^# Agent instructions/, 'an out file is never touched');
    // the log spoke: the scan-flagged note is a draft, asked one by one; the plain note is active
    const log = await importBrain(s.cfg, { paths: ['journal'], spoke: 'journal', policy: 'log', today: TODAY, apply: true, cloudOnly: () => [], ...s.opts });
    const flagged = log.report.find((r) => r.path === 'journal/cache-reset.md');
    assert.deepEqual([flagged.status, /^scan: /.test(flagged.asked)], ['draft', true]);
    assert.equal(log.report.find((r) => r.path === 'journal/shop-hours.md').status, 'active');
    assert.ok(pending(s.cfg, { ...s.opts, staging: null, cloudOnly: () => [] }).some((d) => d.id === flagged.id), 'it waits for its own approval');
    assert.equal(log.report.find((r) => r.path === 'journal/handoff.md').rule, 'session log');
    assert.deepEqual(await find(), ['journal/shop-hours.md'], 'no out (curated or log), private, scan-flagged, queued or unapproved vouched note');
    // the mirror holds neither the private note nor the out file (both on the out list now)
    let m = syncMirror(s.cfg, 'journal', { ...s.opts, cloudOnly: () => [] });
    assert.deepEqual([[...listNotes(m.dir, [''], { cloudOnly: () => [] })], m.private, m.left_out], [['journal/shop-hours.md'], 0, 2]);
    // the owner takes the out file in: it leaves the out list and shows (a log spoke's note is active)
    const flip = await importBrain(s.cfg, { paths: ['journal'], spoke: 'journal', policy: 'log', today: TODAY, apply: true, flipIn: ['journal/handoff.md'], cloudOnly: () => [], ...s.opts });
    assert.deepEqual([flip.report.find((r) => r.path === 'journal/handoff.md').group, flip.out_list.files], ['in', 1]);
    assert.deepEqual(await find(), ['journal/handoff.md', 'journal/shop-hours.md']);
    m = syncMirror(s.cfg, 'journal', { ...s.opts, cloudOnly: () => [] });
    assert.deepEqual([[...listNotes(m.dir, [''], { cloudOnly: () => [] })], m.left_out], [['journal/handoff.md', 'journal/shop-hours.md'], 1]);
    // once a person approves the vouch, the vouched note shows
    const [a] = chat.send([res.vouch], s.cfg, s.opts);
    assert.equal(chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_response: { answers: { [a.ask.questions[0].question]: 'Approve' } } }, { ...s.opts, user: 'owner' })[0].ok, true);
    assert.deepEqual(await find(), ['brain/how-to/labor-rate.md', 'journal/handoff.md', 'journal/shop-hours.md']);
  } finally { s.done(); }
});

test('a rejected vouch keeps the vouched note out of search', async () => {
  const s = setup();
  try {
    const res = await s.imp({ apply: true, vouched: path.join(s.ws, 'vouched.txt'), vouchedBy: 'Sam' });
    const [a] = chat.send([res.vouch], s.cfg, s.opts);
    assert.equal(chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_response: { answers: { [a.ask.questions[0].question]: 'Reject' } } }, { ...s.opts, user: 'owner' })[0].ok, true);
    const engine = () => [{ path: 'brain/how-to/labor-rate.md', score: 1 }];
    assert.deepEqual((await createSearch(s.cfg, { engine, env: s.env, today: TODAY }).search('labor', { spokes: ['brain'] })).hits, []);
  } finally { s.done(); }
});
