// Fix round D-B: the content spoke format (stacked labels, _ in words, labelled sections, term cards
// from a v1 canon, the v1 import mapping, the question and digit exemptions, the distill profile, tags =
// term ids with tag_candidates) and Joe's bulk build ruling: ONE approval covers an initial build or an
// import (plan + sample shown), through the chat's question box locally and one signer card when signed;
// rules, conflicts and flagged notes are asked one by one; a note changed after the approval is not
// covered. Every note here is synthetic. tests/mutation/approvals.mjs reverts the build guards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { approvalsInstall } from './helpers.mjs';
import { canonTerms, labelLine, lineLabels, termProblems, termsIn } from '../../core/terms.mjs';
import { labelBody, saveTerms, stageCandidates } from '../../core/label.mjs';
import { checkNote, labelSections, refRx, typesOf } from '../../core/schema.mjs';
import { checkConfig } from '../../core/config.mjs';
import { buildSplit, draftFromMaterial, openBuild, writeDraft } from '../../core/draft.mjs';
import { importBrain } from '../../core/importer.mjs';
import { buildRequest, lintQuestions, readShadow, shadowFile } from '../../core/decide.mjs';
import { approvalPaths, latestDecision, noteSha, ownerItems, pending } from '../../core/approvals.mjs';
import { parseNote } from '../../core/notes.mjs';
import { promote } from '../../core/promote.mjs';
import { newKeyPair } from '../../signer/sign.mjs';
import { createSigner } from '../../signer/local-signer.mjs';
import { applySignedChanges } from '../../lib/loop.mjs';
import * as chat from '../../adapters/chat.mjs';
import * as telegram from '../../adapters/telegram.mjs';

const TODAY = '2026-12-01';
const TERMS = [
  { id: 'hook', term: 'hook' }, { id: 'hook_contrarian', term: 'hook contrarian', aliases: ['contrarian_hook'] },
  { id: 'share_rate', term: 'share rate', aliases: ['send rate'] }, { id: 'reels', term: 'reels' },
];
const content = (extra = {}) => ({ spokes: { cs: { folders: ['cs'], policy: 'curated', profile: 'content', ...extra } } });

// ---------- format ----------
test('stacked labels: [a][b] text is read as two labels and never doubled; a new label stacks with no space; a link is not a label', () => {
  assert.equal(labelLine('[hook][reels] Hooks win.', ['hook', 'reels']), '[hook][reels] Hooks win.');
  assert.equal(labelLine('[hook] Hooks win on reels.', ['hook', 'reels']), '[hook][reels] Hooks win on reels.');
  assert.equal(labelLine('[hook] [reels] spaced stack', ['reels']), '[hook] [reels] spaced stack', 'a spaced stack is read too');
  assert.equal(labelLine('- [hook][reels] x', ['share_rate']), '- [hook][reels][share_rate] x');
  assert.equal(labelLine('[x](https://github.com) link', ['hook']), '[hook] [x](https://github.com) link');
  assert.deepEqual(lineLabels('  - [hook][share_rate] text'), ['hook', 'share_rate']);
  assert.deepEqual(lineLabels('[x](https://github.com)'), []);
});

test('word boundary: _ and - are part of a word, so "hook" never matches inside hook_contrarian or hook-contrarian; an underscored alias matches only itself', () => {
  assert.deepEqual(termsIn('[hook_contrarian] Open against the grain.', TERMS), []);
  assert.deepEqual(termsIn('[hook-contrarian] Open against the grain; a hook-driven reels-first plan.', TERMS), []);
  assert.deepEqual(termsIn('A hook - then reels.', TERMS), ['hook', 'reels'], 'a spaced dash is not part of a word');
  assert.deepEqual(termsIn('A strong hook wins.', TERMS), ['hook']);
  assert.deepEqual(termsIn('Use the contrarian_hook here.', TERMS), ['hook_contrarian']);
  assert.deepEqual(termsIn('The send rate climbs.', TERMS), ['share_rate']);
});

test('labelBody: headings, the Relations and Coined ids blocks and code are never labelled; a content spoke labels only Claims, Numbers & benchmarks and Tactics / Steps; label.sections sets the list', () => {
  const body = ['## Hook', 'The hook is the first line.', '## Claims', 'A hook decides reach.', '[hook] Already one.', '## Tactics / Steps', '- Film the hook first.',
    '## Numbers & benchmarks', 'Share rate above 2 percent.', '## Examples', 'The hook in example one.', '## Relations', '- hook -> reels : uses', '## Coined ids', '- `hook` - the first line', ''].join('\n');
  const out = labelBody(body, TERMS, labelSections({ profile: 'content' })).body.split('\n');
  assert.deepEqual(out, ['## Hook', 'The hook is the first line.', '## Claims', '[hook] A hook decides reach.', '[hook] Already one.', '## Tactics / Steps', '- [hook] Film the hook first.',
    '## Numbers & benchmarks', '[share_rate] Share rate above 2 percent.', '## Examples', 'The hook in example one.', '## Relations', '- hook -> reels : uses', '## Coined ids', '- `hook` - the first line', '']);
  const all = labelBody(body, TERMS, null).body.split('\n');
  assert.equal(all[0], '## Hook', 'no spoke list: headings are still never labelled');
  assert.equal(all[1], '[hook] The hook is the first line.');
  assert.equal(all[12], '- hook -> reels : uses', 'Relations never');
  assert.equal(labelBody(body, TERMS, ['Examples']).body.split('\n')[10], '[hook] The hook in example one.', 'label.sections');
  assert.deepEqual(labelSections({ label: { sections: ['Examples'] } }), ['Examples']);
  assert.equal(labelSections({}), null);
});

test('term cards: optional definition and source; the v1 canon importer (term = id with _ as spaces, aliases = the folded ids whose target is in the canon, definitions); clashes are listed', () => {
  assert.deepEqual(termProblems({ terms: [{ id: 'a_b', term: 'a b', definition: 'what it is', source: 'notes/x.md' }] }), []);
  assert.match(termProblems({ terms: [{ id: 'a', term: 'a', definition: 3 }] }).join(), /definition must be text/);
  const canon = ['b_roll', 'share_rate', 'reels', 'Bad Id'];
  const merges = { drift_merges: { broll: 'b_roll' }, lexical_rollups: { share_rates: 'share_rate', gone_thing: 'not_in_canon' }, relation_folds: { reels: 'share_rate' } };
  const definitions = { b_roll: { definition: 'Cutaway footage.', source: 'sources/x.md' } };
  const r = canonTerms(canon, { merges, definitions, have: [{ id: 'reels', term: 'reels' }] });
  assert.deepEqual(r.terms, [{ id: 'b_roll', term: 'b roll', aliases: ['broll'], definition: 'Cutaway footage.', source: 'sources/x.md' }, { id: 'share_rate', term: 'share rate', aliases: ['share_rates'] }]);
  assert.deepEqual(r.skipped.map((x) => x.id), ['reels', 'Bad Id'], 'an alias that is itself a canon id, and a bad id');
  assert.deepEqual(termProblems({ terms: [{ id: 'reels', term: 'reels' }, ...r.terms] }), [], 'the result is a valid vocabulary');
  assert.deepEqual(canonTerms({ canon: ['x_y'] }).terms, [{ id: 'x_y', term: 'x y', aliases: [] }], 'the approved file shape { canon: [...] } too');
});

const v2note = (body, more = '') => `---\ntitle: T\nid: t-1\naliases: []\ntype: distill\nstatus: draft\nsot_policy: blended\napplies_to: all-agents\nsources: [youtube:abc123def@2026-01-01]\nsource_date: 2026-01-01\nlast_verified: 2026-01-02\nconfidence: 0.9\ntags: []\n${more}---\n${body}\n`;
test('note check: a question in the Hook section or a quoted line passes; elsewhere it blocks; a long digit run passes only in Numbers & benchmarks; separators always pass', () => {
  const ok = (body) => checkNote(v2note(body), 't-1', { refs: refRx(null) });
  assert.deepEqual(ok('## Hook\nAre your reels stuck below 500 views?\n## Claims\n[hook] A hook decides reach.'), []);
  assert.deepEqual(ok('## Examples\n"Would one person send this to another?\n> What would you post next?\n- **"Why now?** asks the viewer'), []);
  assert.deepEqual(ok('## Claims\nDoes it promise more?'), ['body:2: question copied into note']);
  assert.deepEqual(ok('## Numbers & benchmarks\n[reels] 1250000 views in a week.\n2,500,000 total.'), []);
  assert.deepEqual(ok('## Claims\nIt reached 1250000 views.'), ['body:2: 6+ digit number: ...1250000...']);
  assert.deepEqual(ok('## Claims\nIt reached 1,250,000 views.'), []);
});

test('config: profile content and label.sections are checked; a content spoke brings the distill and source types', () => {
  const c = checkConfig(content({ label: { sections: ['Claims'] } }), { mode: 'local', workspace: '.' });
  assert.deepEqual(c.types.slice(-2), ['distill', 'source']);
  assert.ok(!typesOf({}).includes('distill'), 'no content spoke, no content types');
  assert.throws(() => checkConfig(content({ profile: 'video' }), { mode: 'local', workspace: '.' }), /profile must be one of content/);
  assert.throws(() => checkConfig(content({ label: { sections: 'Claims' } }), { mode: 'local', workspace: '.' }), /label must be/);
});

test('draft: confidence takes a number from 0 to 1; tags are term ids only (the rest are tag_candidates); the body is labelled in the spoke sections; a content spoke takes distill or source only and gives the distill advice', async () => {
  const s = approvalsInstall({}, content());
  try {
    const base = { title: 'Hook craft', spoke: 'cs', type: 'distill', source: 'youtube:abc123def@2026-01-01', tags: ['hook', 'Mystery Tag'] };
    const body = '## Hook\nA hook story.\n## Claims\nA hook decides reach.\n[made_up_id] An inline label that is not a term.\n## Relations\n- hook -> reels : uses';
    const r = await writeDraft(s.cfg, { ...base, body, confidence: '0.85' }, { terms: TERMS, today: TODAY, ...s.opts });
    assert.equal(r.ok, true, JSON.stringify(r));
    const fm = parseNote(r.text).fm;
    assert.deepEqual([fm.confidence, fm.tags, fm.tag_candidates], ['0.85', ['hook', 'reels'], ['Mystery Tag', 'made_up_id']]);
    assert.match(r.text, /## Claims\n\[hook\] A hook decides reach\.\n\[made_up_id\] An inline/);
    assert.match(r.text, /## Hook\nA hook story\./, 'Hook is not a label section');
    assert.match(r.advice.join('\n'), /sections missing: Subject, Tactics, Steps, Numbers & benchmarks, Examples/);
    assert.match(r.advice.join('\n'), /not terms .*made_up_id/);
    assert.match((await writeDraft(s.cfg, { ...base, title: 'x2', body, confidence: 'very' }, { terms: TERMS, ...s.opts })).refused, /confidence must be/);
    assert.match((await writeDraft(s.cfg, { ...base, title: 'x3', body, type: 'summary' }, { terms: TERMS, ...s.opts })).refused, /holds content notes: type must be one of: distill, source/);
    // drafting from material: every number should survive (advice on the run, never a gate)
    const claude = async () => ({ text: JSON.stringify({ notes: [{ title: 'Numbers', type: 'distill', body: '## Numbers & benchmarks\n[reels] 1,200 views in 3 days.' }] }) });
    const m = await draftFromMaterial(s.cfg, 'They got 1,200 views in 3 days and 45 shares.', { spoke: 'cs', source: 'material:x@2026-12-01', yes: true, claude, terms: TERMS, today: TODAY, ...s.opts });
    assert.deepEqual(m.numbers_lost, ['45']);
    assert.match(m.advice.join('\n'), /numbers in the material that no draft keeps: 45/);
  } finally { s.done(); }
});

test('Jev: a type and spoke fixed by flags or the content profile send no note text; a model-drafted type is asked (draftType only); a content spoke adds distill and source to draftType and the questions lint clean', async () => {
  const s = approvalsInstall({}, { spokes: { ...content().spokes, tips: { folders: ['70-Tips'], policy: 'curated' } } });
  try {
    fs.mkdirSync(path.join(s.home, '.config', 'openrouter'), { recursive: true });
    fs.writeFileSync(path.join(s.home, '.config', 'openrouter', 'api_key'), 'sk-or-v1-test0000\n');
    const sent = [];
    const transport = async (url, key, body) => { const k = Object.keys(body.questions)[0]; sent.push([k, body.state.title]); return { status: 200, json: { answers: { [k]: { choice: k === 'draft_type' ? 'tip' : 'none', confidence: 0.9 } } } }; };
    const jev = { transport };
    const r = await writeDraft(s.cfg, { title: 'Pad pairs', spoke: 'tips', type: 'tip', body: 'Replace pads in pairs.' }, { terms: TERMS, today: TODAY, jev, ...s.opts });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual([sent, r.jev], [[], []], 'type and spoke given: nothing sent');
    const claude = async () => ({ text: JSON.stringify({ notes: [{ title: 'Rotor check', type: 'tip', body: 'Measure rotor thickness.' }] }) });
    await draftFromMaterial(s.cfg, 'Measure rotors.', { spoke: 'tips', source: 'material:x@2026-12-01', yes: true, claude, terms: TERMS, today: TODAY, jev, ...s.opts });
    assert.deepEqual(sent, [['draft_type', 'Rotor check']], 'the model picked the type: draftType only (the spoke is the flag)');
    const claudeCs = async () => ({ text: JSON.stringify({ notes: [{ title: 'Reels', type: 'distill', body: '## Claims\nReels reach new people.' }] }) });
    await draftFromMaterial(s.cfg, 'Reels reach.', { spoke: 'cs', source: 'material:y@2026-12-01', yes: true, claude: claudeCs, terms: TERMS, today: TODAY, jev, ...s.opts });
    assert.equal(sent.length, 1, 'a content spoke fixes the type (distill): nothing sent');
    assert.deepEqual(readShadow(shadowFile(s.cfg, s.opts)).map((x) => [x.question, x.normal]), [['draftType', 'tip']]);
    // the criteria: a content spoke adds distill and source; the default list stays as it was
    const crit = (cfg) => Object.keys(buildRequest('draftType', { title: 'a', body: 'b' }, cfg).questions.draft_type.criteria);
    assert.deepEqual(crit(s.cfg).slice(-3), ['distill', 'source', 'other']);
    const plain = checkConfig({ spokes: { tips: { folders: ['70-Tips'] } } }, { mode: 'local', workspace: '.' });
    assert.deepEqual(crit(plain), ['rule', 'fact', 'process', 'system', 'decision', 'lesson', 'daily', 'person', 'summary', 'note', 'tip', 'other']);
    assert.deepEqual([lintQuestions(s.cfg), lintQuestions(plain)], [[], []]);
  } finally { s.done(); }
});

// A made-up v1 content note (the fields a v1 content spoke's schema uses), not anyone's data.
const V1 = (vid, topic, { tags = '[hook, share_rate, Not A Term]', ratio = 'distill_ratio: 0.5\n', body = '## Hook\nWhy do reels stall?\n\n## Claims\n[hook][hook] A hook decides reach.\n' } = {}) => '---\n'
  + `id: yt-${vid}\ntopic: ${topic}\ntitle: "${topic} video"\nauthor: "creator"\nplatform: instagram\ncontent_type: youtube_long\nsource_date: 2026-03-04\n`
  + `video_url: "https://www.youtube.com/watch?v=${vid}"\ncaptured_at: 2026-09-04\nsot_policy: decay\nstatus: active\nsuperseded_by: null\nsource_count: 1\nconfidence: 0.90\n${ratio}`
  + `tags: ${tags}\nwiki_articles:\n  - "[[${topic} article]]"\n---\n\n${body}`;

test('import into a content spoke (v1 notes): id = the topic slug (old id in aliases), a youtube source ref, last_verified = captured_at, distill or source, wiki_articles -> related, tags = term ids (the rest tag_candidates); superseded_by: null is not superseded; a rerun changes nothing', async () => {
  const s = approvalsInstall({}, { ...content(), harvest: { known_hosts: ['github.com', 'youtube.com'] } });
  try {
    s.put('cs/a/AbC_12-xyZ.md', V1('AbC_12-xyZ', 'grow-reels-fast'));
    s.put('cs/a/short.md', V1('Short_0001', 'one-short-tip', { ratio: '', tags: '[reels]' }));
    const r = await importBrain(s.cfg, { paths: ['cs'], spoke: 'cs', policy: 'curated', terms: TERMS, today: TODAY, apply: true, ...s.opts });
    assert.equal(r.ok, true, r.refused);
    const fm = parseNote(fs.readFileSync(path.join(s.ws, 'cs/a/AbC_12-xyZ.md'), 'utf8')).fm;
    assert.deepEqual([fm.id, fm.aliases, fm.type, fm.status, fm.sources, fm.last_verified, fm.related, fm.wiki_articles],
      ['grow-reels-fast', ['yt-AbC_12-xyZ'], 'distill', 'draft', ['youtube:AbC_12-xyZ@2026-03-04'], '2026-09-04', ['[[grow-reels-fast article]]'], undefined]);
    assert.deepEqual([fm.tags, fm.tag_candidates, fm.applies_to, fm.confidence, fm.author], [['hook', 'share_rate'], ['Not A Term'], 'all-agents', '0.90', 'creator'], 'v1 fields are kept as written');
    assert.equal(parseNote(fs.readFileSync(path.join(s.ws, 'cs/a/short.md'), 'utf8')).fm.type, 'source', 'no distill_ratio: a raw source');
    assert.deepEqual(r.report.map((x) => x.would_block_at_promote), [[], []], 'the note check promote runs passes (the Hook question too)');
    const again = await importBrain(s.cfg, { paths: ['cs'], spoke: 'cs', policy: 'curated', terms: TERMS, today: TODAY, apply: true, ...s.opts });
    assert.equal(again.counts.adopt, 0, JSON.stringify(again.report));
    // the doubled label in the v1 body is never doubled again by labelling
    assert.deepEqual(labelBody(parseNote(fs.readFileSync(path.join(s.ws, 'cs/a/AbC_12-xyZ.md'), 'utf8')).body, TERMS, labelSections(s.cfg.spokes.cs)).body.split('\n').filter((l) => l.startsWith('[')), ['[hook][hook] A hook decides reach.']);
  } finally { s.done(); }
});

test('tag candidates: a word seen in 3 or more notes (MIN_FILES, like every term) is staged as a term card; two notes are not enough; it joins the vocabulary only with --apply', () => {
  const s = approvalsInstall({}, content());
  try {
    const n = (id, c) => `---\nid: ${id}\nstatus: active\ntags: []\ntag_candidates: [${c}]\n---\nBody.\n`;
    s.put('cs/one.md', n('one', 'thumbnail_test, rare_word, pair_word'));
    s.put('cs/two.md', n('two', 'Thumbnail_Test, pair_word'));
    s.put('cs/five.md', n('five', 'thumbnail_test'));
    s.put('cs/three.md', n('three', 'hook'));
    s.put('cs/four.md', n('four', 'hook'));
    const r = stageCandidates(s.cfg, 'cs', { vocabulary: TERMS, ...s.opts });
    assert.deepEqual(r.staged.map((t) => [t.id, t.term, t.files.length]), [['thumbnail_test', 'thumbnail test', 3]], 'known terms and words in fewer than 3 notes are not staged');
    const file = path.join(s.ws, 'terms.json');
    assert.deepEqual(saveTerms(s.cfg, 'cs', { vocabulary: { terms: TERMS }, file, ...s.opts }).added.map((t) => t.id), ['thumbnail_test']);
    assert.equal(fs.existsSync(file), false, 'nothing written without apply');
    saveTerms(s.cfg, 'cs', { vocabulary: { terms: TERMS }, file, apply: true, ...s.opts });
    assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).terms.some((t) => t.id === 'thumbnail_test'));
  } finally { s.done(); }
});

// ---------- the one build approval ----------
const OWNER = { channel: 'chat', id: 'owner', name: 'Owner' };
const draftNote = (id, { type = 'tip', body = 'Rotate the tires every 8000 km.', extra = '' } = {}) => '---\n'
  + `title: ${id}\nid: ${id}\naliases: []\ntype: ${type}\nstatus: draft\nsot_policy: blended\napplies_to: all-agents\nsources: [manual:${id}@2026-11-30]\nsource_date: 2026-11-30\nlast_verified: 2026-11-30\nconfidence: medium\ntags: []\n${extra}---\n${body}\n`;
function buildInstall() {
  const s = approvalsInstall({ approvers: [OWNER] }, { spokes: { tips: { folders: ['70-Tips', '10-Rules'], policy: 'curated' } } });
  s.put('70-Tips/a.md', draftNote('a-tip'));
  s.put('70-Tips/b.md', draftNote('b-tip', { body: 'Check the pads <private>supplier price 40</private> at every service.' }));
  s.put('70-Tips/c.md', draftNote('c-tip'));
  s.put('10-Rules/r.md', draftNote('r-rule', { type: 'rule', body: 'Never quote over the posted rate.' }));
  s.put('70-Tips/risky.md', draftNote('risky', { body: 'Run `sudo rm -rf /tmp/x` first.' }));
  s.put('70-Tips/q.md', draftNote('q-tip', { body: 'Which pads fit?' }));
  s.put('70-Tips/old.md', '---\ntitle: old\nid: old-tip\ntype: tip\nstatus: active\n---\nOld way.\n');
  s.put('70-Tips/new.md', draftNote('new-tip', { extra: 'supersedes: old-tip\n' }));
  s.answer = (item, answer = 'Approve') => {
    const [a] = chat.send([item], s.cfg, s.opts);
    return { a, r: chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_response: { answers: { [a.ask.questions[0].question]: answer } } }, { ...s.opts, user: 'owner' })[0] };
  };
  return s;
}
const splitOf = (s, flags) => buildSplit(s.cfg, pending(s.cfg, { ...s.opts, staging: null }), flags);

test('build approval (local): ONE question box covers the build (plan + sample, private parts hidden); rules, replacements and flagged notes are asked one by one; Approve counts each listed version and promote publishes them; a note edited after the approval is not covered', async () => {
  const s = buildInstall();
  try {
    const split = splitOf(s, new Map([['c-tip', 'Jev reads it as type rule, not tip']]));
    assert.deepEqual(split.build.map((d) => d.id).sort(), ['a-tip', 'b-tip']);
    assert.deepEqual(Object.fromEntries(split.asked.map((a) => [a.id, a.why.split(':')[0]])), { 'c-tip': 'Jev', 'r-rule': 'an agent rule', risky: 'scan', 'q-tip': 'note check', 'new-tip': 'it replaces old-tip' });
    const item = openBuild(s.cfg, { spoke: 'tips', plan: 'initial build of spoke tips', notes: split.build }, s.opts);
    assert.match(item.text, /^Fewzhun initial build build-[0-9a-f]{12}\ninstall: .+\nspoke: tips\nplan: initial build of spoke tips\nnotes: 2; manifest sha256: [0-9a-f]{64}\n/);
    assert.ok(!item.text.includes('supplier price'), 'the sample never carries private parts');
    assert.deepEqual(pending(s.cfg, { ...s.opts, staging: null }).map((d) => d.id).sort(), ['c-tip', 'new-tip', 'q-tip', 'r-rule', 'risky'], 'the build notes wait on the one approval, the rest one by one');
    const { a, r } = s.answer(item);
    assert.equal(a.ask.questions[0].header, 'Build');
    assert.match(a.ask.questions[0].question, /^Approve these 2 note\(s\) in spoke tips with this one approval/);
    assert.equal(r.ok, true, r.reason);
    for (const d of split.build) assert.equal(latestDecision(d.id, d.sha, s.cfg, s.opts)?.decision, 'approve', d.id);
    assert.equal(latestDecision('r-rule', noteSha(fs.readFileSync(path.join(s.ws, '10-Rules/r.md'), 'utf8')), s.cfg, s.opts), null, 'a rule is never on the build');
    assert.deepEqual(ownerItems(s.cfg, s.opts), [], 'the item is closed');
    // a note changed after the approval is a new version: not covered, pending again
    s.put('70-Tips/a.md', draftNote('a-tip', { body: 'Rotate the tires every 9000 km.' }));
    assert.deepEqual(pending(s.cfg, { ...s.opts, staging: null }).map((d) => d.id).filter((x) => x.endsWith('-tip')).sort(), ['a-tip', 'c-tip', 'new-tip', 'q-tip']);
    const p = promote(s.cfg, { apply: true, today: TODAY, staging: null, ...s.opts });
    assert.deepEqual(p.report.filter((x) => x.kind === 'promoted').map((x) => x.id), ['b-tip'], 'only the approved, unchanged version promotes');
  } finally { s.done(); }
});

test('build approval (local): Reject records no approval and leaves every note to be asked one by one; an import with build on opens the one build approval', async () => {
  const s = buildInstall();
  try {
    const split = splitOf(s);
    const item = openBuild(s.cfg, { spoke: 'tips', plan: 'p', notes: split.build }, s.opts);
    assert.equal(s.answer(item, 'Reject').r.ok, true);
    assert.equal(fs.existsSync(approvalPaths(s.cfg, s.opts).log), false, 'nothing approved');
    assert.ok(['a-tip', 'b-tip', 'c-tip'].every((id) => pending(s.cfg, { ...s.opts, staging: null }).some((d) => d.id === id)));
    s.put('brain/x.md', '# Pad wear\n\nMeasure the pads.\n');
    s.put('brain/y.md', '# Tire wear\n\nMeasure the tread.\n');
    s.cfg.spokes.tips.folders.push('brain');
    const r = await importBrain(s.cfg, { paths: ['brain'], spoke: 'tips', policy: 'curated', today: TODAY, apply: true, build: true, ...s.opts });
    assert.deepEqual(r.build.notes.map((n) => n.id).sort(), ['pad-wear', 'tire-wear']);
    assert.equal(r.counts.build, 2);
    const dry = await importBrain(s.cfg, { paths: ['brain'], spoke: 'tips', policy: 'curated', today: TODAY, build: true, ...s.opts });
    assert.equal(dry.build, undefined, 'a dry run opens nothing');
  } finally { s.done(); }
});

test('build approval (signed): one signer card for the whole build, bound to the manifest of every id and version; only the signed statement counts; an edited stored build counts nothing; the item closes once', async () => {
  const KEY = newKeyPair(); const TOKEN = 'reqTOKENreqTOKENreqTOKEN0000';
  const s = buildInstall();
  const signer = createSigner({ install: 'shop', privateKey: KEY.privateKeyB64, token: TOKEN, approver: { id: 'joe', name: 'Joe' } });
  const server = http.createServer(signer.handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    s.cfg.approvals.approvers = [{ channel: 'telegram', id: '1001', name: 'Owner' }];
    s.cfg.approvals.signing = { required: true, install: 'shop', public_keys: [{ id: 'k1', ed25519_public_key_b64: KEY.publicKeyB64 }], signer_url: `http://127.0.0.1:${server.address().port}`, token_file: path.join(s.home, 'tok'), card_days: 7 };
    fs.writeFileSync(s.cfg.approvals.signing.token_file, `${TOKEN}\n`);
    const split = splitOf(s);
    const item = openBuild(s.cfg, { spoke: 'tips', plan: 'initial build', notes: split.build }, s.opts);
    assert.throws(() => chat.send([item], s.cfg, s.opts), /local only/);
    const [sent] = await telegram.send([item], s.cfg, s.opts);
    assert.equal(signer.cards.size, 1, 'one card for the whole build');
    assert.match([...signer.cards.values()][0].view, /^Initial build or import \(one approval\): build-/);
    for (const d of split.build) assert.equal(latestDecision(d.id, d.sha, s.cfg, s.opts), null, 'nothing counts before the signer signs');
    signer.decide(sent.card_id, 'approve');
    await telegram.collect(s.cfg, s.opts);
    for (const d of split.build) assert.equal(latestDecision(d.id, d.sha, s.cfg, s.opts)?.build, item.id, d.id);
    assert.equal(applySignedChanges(s.cfg, s.opts)[0].kind, 'build');
    assert.deepEqual(applySignedChanges(s.cfg, s.opts), [], 'closed once');
    const f = path.join(approvalPaths(s.cfg, s.opts).owner, `${item.id}.json`);
    const other = noteSha(draftNote('a-tip', { body: 'Something else.' }));
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(split.build.find((d) => d.id === 'a-tip').sha, other));
    assert.equal(latestDecision('a-tip', other, s.cfg, s.opts), null, 'a version swapped into the stored build is not what was signed');
    assert.equal(latestDecision('b-tip', split.build.find((d) => d.id === 'b-tip').sha, s.cfg, s.opts), null, 'the edited build counts nothing at all');
  } finally { server.closeAllConnections(); server.close(); s.done(); }
});

test('content spoke: imported v1 notes on one build approval promote where they are (distill has no type folder)', async () => {
  const s = approvalsInstall({ approvers: [OWNER] }, { ...content(), harvest: { known_hosts: ['github.com', 'youtube.com'] } });
  try {
    s.put('cs/a/vid_one_0001.md', V1('vid_one_0001', 'first-topic'));
    s.put('cs/a/vid_two_0002.md', V1('vid_two_0002', 'second-topic', { body: '## Claims\n[reels] Reels reach new people.\n' }));
    const r = await importBrain(s.cfg, { paths: ['cs'], spoke: 'cs', policy: 'curated', terms: TERMS, today: TODAY, apply: true, build: true, ...s.opts });
    assert.deepEqual(r.build.notes.map((n) => n.id).sort(), ['first-topic', 'second-topic']);
    assert.equal((await importBrain(s.cfg, { paths: ['cs'], spoke: 'cs', policy: 'curated', terms: TERMS, today: TODAY, apply: true, build: true, ...s.opts })).build, null, 'notes already on an open build are not put on a second one');
    const [a] = chat.send([r.build], s.cfg, s.opts);
    assert.equal(chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_response: { answers: { [a.ask.questions[0].question]: 'Approve' } } }, { ...s.opts, user: 'owner' })[0].ok, true);
    const p = promote(s.cfg, { apply: true, today: TODAY, staging: null, terms: TERMS, ...s.opts });
    assert.deepEqual(p.report.filter((x) => x.kind === 'promoted').map((x) => x.path).sort(), ['cs/a/vid_one_0001.md', 'cs/a/vid_two_0002.md']);
    assert.equal(parseNote(fs.readFileSync(path.join(s.ws, 'cs/a/vid_one_0001.md'), 'utf8')).fm.status, 'active');
  } finally { s.done(); }
});

test('cli: draft --build puts the drafts waiting in a spoke on one approval and prints the one question; rules are listed as asked one by one', async () => {
  const { execFileSync } = await import('node:child_process');
  const { PLUGIN } = await import('./helpers.mjs');
  const s = approvalsInstall();
  try {
    fs.mkdirSync(path.join(s.ws, '.claude', 'revxl'), { recursive: true });
    fs.writeFileSync(path.join(s.ws, '.claude', 'revxl', 'fewzhun.json'), JSON.stringify({ install_id: 'clibuild01', spokes: { tips: { folders: ['70-Tips', '10-Rules'], policy: 'curated' } }, approvals: { approvers: [OWNER] } }));
    s.put('70-Tips/a.md', draftNote('a-tip'));
    s.put('70-Tips/b.md', draftNote('b-tip'));
    s.put('10-Rules/r.md', draftNote('r-rule', { type: 'rule', body: 'Never quote over the posted rate.' }));
    const out = execFileSync(process.execPath, [path.join(PLUGIN, 'cli', 'fewzhun.mjs'), 'draft', '--build', '--spoke', 'tips'], { cwd: s.ws, env: s.env, encoding: 'utf8' });
    assert.match(out, /^asked one by one: r-rule \(an agent rule\)$/m);
    assert.match(out, /^build: 2 draft\(s\) on one approval \(build-[0-9a-f]{12}\); they count once the owner approves it/m);
    assert.match(out, /"header":"Build"/);
    const again = execFileSync(process.execPath, [path.join(PLUGIN, 'cli', 'fewzhun.mjs'), 'draft', '--build', '--spoke', 'tips'], { cwd: s.ws, env: s.env, encoding: 'utf8' });
    assert.match(again, /no drafts for a build approval/, 'drafts already on an open build are not put on a second one');
  } finally { s.done(); }
});
