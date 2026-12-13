// core/rules.mjs: the one-way rules generator. Fixtures are shaped like a rule registry (R1, R2a, R2b
// with assertions, comparators and branches) and a team-rules markdown file. tests/mutation/promote.mjs
// reverts each guard and checks that exactly the tests named there go red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN, approvalsInstall } from './helpers.mjs';
import { checkConfig } from '../../core/config.mjs';
import { activeRule, generateRules, outputProblems, precedenceText, rulesDrift, rulesManifest } from '../../core/rules.mjs';
import { approvalPaths, noteSha, readRows, recordVouched, verifyApprovals } from '../../core/approvals.mjs';
import { parseNote } from '../../core/notes.mjs';
import { promote, promotePaths } from '../../core/promote.mjs';

const OUTPUTS = [
  { kind: 'claude-rules', dir: '.claude/rules' },
  { kind: 'markdown', path: 'references/team-rules.md', title: 'Team rules' },
  { kind: 'json', path: 'config/rules.json', key: 'rule_id', fields: ['title', 'scope', 'assertion', 'requires', 'verbatim_quote', 'code_checkable', 'flag_for_human'] },
];
const fmLine = ([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`;
const rule = (fields, body = 'Follow it.') => `---\n${Object.entries(fields).map(fmLine).join('\n')}\n---\n${body}\n`;
const RULES = {
  'labor-cap.md': rule({ id: 'labor-cap', type: 'rule', title: 'Labor rate cap', status: 'active', rule_id: 'R1', scope: 'estimate',
    assertion: { value: 120, unit: 'per_hour', comparator: '<=', expression: 'labor_rate <= 120' }, requires: [], verbatim_quote: '"Labor never goes over the posted rate."',
    code_checkable: true, flag_for_human: false }, 'Quote labor at or under the posted rate.\n<private>Owner margin note.</private>'),
  'deposit-small.md': rule({ id: 'deposit-small', type: 'rule', title: 'Deposit under the limit', status: 'active', rule_id: 'R2a', scope: 'deposit',
    assertion: { value: 500, comparator: '<', expression: 'job_total < 500', branches: { R2a: 'no deposit', R2b: 'half up front' } }, requires: '[R1]', code_checkable: true }, 'Small jobs need no deposit.'),
  'deposit-large.md': rule({ id: 'deposit-large', type: 'rule', title: 'Deposit at or over the limit', status: 'active', rule_id: 'R2b', scope: 'deposit',
    assertion: { value: 500, comparator: '>=', expression: 'job_total >= 500', branches: { R2a: 'no deposit', R2b: 'half up front' } }, requires: '[R1]', flag_for_human: true }, 'Large jobs pay half up front.'),
  'draft-rule.md': rule({ id: 'draft-rule', type: 'rule', title: 'DRAFTRULE', status: 'draft', rule_id: 'R3' }),
  'old-cap.md': rule({ id: 'old-cap', type: 'rule', title: 'SUPERSEDEDRULE', status: 'superseded', superseded_by: 'labor-cap', rule_id: 'R0' }),
  'no-status.md': rule({ id: 'no-status', type: 'rule', title: 'NOSTATUSRULE', rule_id: 'R4' }),
  'shadowed.md': rule({ id: 'shadowed', type: 'rule', title: 'SHADOWEDRULE', status: 'active', superseded_by: 'labor-cap', rule_id: 'R5' }),
  'a-tip.md': rule({ id: 'a-tip', type: 'tip', title: 'TIPNOTE', status: 'active', rule_id: 'R7' }),
  'private/hidden.md': rule({ id: 'hidden', type: 'rule', title: 'PRIVATERULE', status: 'active', rule_id: 'R6' }),
  'flagged.md': rule({ id: 'flagged', type: 'rule', title: 'FLAGGEDRULE', status: 'active', private: true, rule_id: 'R8' }),
  'pii.md': rule({ id: 'pii-rule', type: 'rule', title: 'PIIRULE', status: 'active', pii: 'true', rule_id: 'R9' }),
};
const EXCLUDED = ['DRAFTRULE', 'SUPERSEDEDRULE', 'NOSTATUSRULE', 'SHADOWEDRULE', 'TIPNOTE', 'PRIVATERULE', 'FLAGGEDRULE', 'PIIRULE', 'Owner margin', 'R0', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9'];

function setup(outputs = OUTPUTS) {
  const s = approvalsInstall({ approvers: [{ channel: 'github', id: 'o', name: 'O' }] }, { spokes: { shop: { folders: ['10-Rules'], outputs } } });
  // A named approve (or reject) row for the note's exact current text, as a merged PR leaves it.
  let pr = 0;
  s.approve = (rel, decision = 'approve') => {
    const text = fs.readFileSync(path.join(s.ws, rel), 'utf8');
    const log = approvalPaths(s.cfg, s.opts).log;
    fs.mkdirSync(path.dirname(log), { recursive: true });
    fs.appendFileSync(log, `${JSON.stringify({ v: 1, id: parseNote(text).fm.id, sha: noteSha(text), spoke: 'shop', decision, channel: 'github', approver_id: 'o', approver_name: 'O', at: '2026-12-01T00:00:00.000Z', receipt: { pr: ++pr, merge_commit: `m${pr}` } })}\n`);
  };
  for (const [rel, text] of Object.entries(RULES)) { s.put(`10-Rules/${rel}`, text); s.approve(`10-Rules/${rel}`); }
  s.gen = (o = {}) => generateRules(s.cfg, { ...s.opts, ...o });
  s.abs = (rel) => path.join(s.ws, rel);
  s.read = (rel) => { try { return fs.readFileSync(s.abs(rel), 'utf8'); } catch { return null; } };
  s.claudeFiles = () => fs.readdirSync(s.abs('.claude/rules')).sort();
  return s;
}
const allOutputs = (s) => [...s.claudeFiles().map((f) => s.read(`.claude/rules/${f}`)), s.read('references/team-rules.md'), s.read('config/rules.json'), s.read('config/rules.json.generated.md')];

test('rules generator: claude-rules, markdown and json outputs from active rule notes only; draft, superseded, no-status, non-rule and private notes never appear; GENERATED headers; precedence on top', () => {
  const s = setup();
  try {
    const res = s.gen();
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.written.length, 6);
    assert.deepEqual(s.claudeFiles(), ['fewzhun-shop--deposit-large.md', 'fewzhun-shop--deposit-small.md', 'fewzhun-shop--labor-cap.md']);
    const notice = /^(<!-- )?GENERATED by Fewzhun from the approved rule notes of spoke 'shop'. Do not edit this file: edit the notes/;
    for (const text of allOutputs(s)) {
      if (!text.startsWith('{')) assert.match(text, notice);
      for (const x of EXCLUDED) assert.ok(!text.includes(x), `${x} must not appear`);
    }
    // header "none" (default): the data file keeps the registry's exact shape; the notice is in the sidecar and the manifest
    assert.match(s.read('config/rules.json.generated.md'), /Source notes: deposit-large, deposit-small, labor-cap\.\n$/);
    const man = JSON.parse(fs.readFileSync(rulesManifest(s.cfg, s.opts), 'utf8'));
    assert.match(man.files[s.abs('config/rules.json')].notice, notice);
    const cap = s.read('.claude/rules/fewzhun-shop--labor-cap.md');
    assert.match(cap, /\n\n# Labor rate cap\n\nQuote labor at or under the posted rate\.\n\[private part removed\]\n$/);
    // frontmatter private / pii: never a rule in force, never a retire card (the same flags the import, mirror and search hide)
    assert.deepEqual([activeRule(s.cfg, 'flagged'), activeRule(s.cfg, 'pii-rule'), activeRule(s.cfg, 'labor-cap')?.id], [null, null, 'labor-cap']);
    assert.ok(!res.notInForce.some((x) => ['flagged', 'pii-rule'].includes(x.id)));
    const md = s.read('references/team-rules.md').split('\n\n');
    assert.deepEqual(md.slice(1, 3), ['# Team rules', precedenceText()]);
    assert.deepEqual(md.filter((p) => p.startsWith('## ')), ['## Deposit at or over the limit', '## Deposit under the limit', '## Labor rate cap']);
    const reg = JSON.parse(s.read('config/rules.json'));
    assert.deepEqual(Object.keys(reg), ['R1', 'R2a', 'R2b']);
    assert.deepEqual(reg.R2a, { rule_id: 'R2a', title: 'Deposit under the limit', scope: 'deposit', assertion: { value: 500, comparator: '<', expression: 'job_total < 500', branches: { R2a: 'no deposit', R2b: 'half up front' } }, requires: ['R1'], code_checkable: true });
    assert.equal(reg.R1.assertion.comparator, '<=');
    assert.equal(reg.R1.verbatim_quote, 'Labor never goes over the posted rate.');
    assert.deepEqual([reg.R1.code_checkable, reg.R1.flag_for_human, reg.R2b.flag_for_human], [true, false, true]);
    // header "key": the notice is the registry's first key, and there is no sidecar
    s.cfg.spokes.shop.outputs = [{ ...OUTPUTS[2], path: 'config/keyed.json', header: 'key' }];
    assert.equal(s.gen().ok, true);
    assert.deepEqual(Object.keys(JSON.parse(s.read('config/keyed.json'))), ['_generated', 'R1', 'R2a', 'R2b']);
    assert.match(JSON.parse(s.read('config/keyed.json'))._generated, notice);
    assert.equal(s.read('config/keyed.json.generated.md'), null);
    assert.equal(s.read('config/rules.json'), null, 'the dropped output and its sidecar are removed');
    assert.equal(s.read('config/rules.json.generated.md'), null);
    assert.deepEqual(outputProblems({ ...OUTPUTS[2], header: 'top' }, s.cfg), ['header must be "none" or "key"']);
  } finally { s.done(); }
});

test('rules generator: a rerun gives identical bytes and writes nothing; a removed rule disappears from every output on the next run', () => {
  const s = setup();
  try {
    s.gen();
    const first = allOutputs(s);
    const again = s.gen();
    assert.deepEqual([again.written, again.removed, again.unchanged.length], [[], [], 6]);
    assert.deepEqual(allOutputs(s), first);
    s.put('10-Rules/deposit-large.md', RULES['deposit-large.md'].replace('status: active', 'status: superseded\nsuperseded_by: deposit-small'));
    const res = s.gen();
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(res.removed, [s.abs('.claude/rules/fewzhun-shop--deposit-large.md')]);
    assert.deepEqual(s.claudeFiles(), ['fewzhun-shop--deposit-small.md', 'fewzhun-shop--labor-cap.md']);
    assert.ok(!s.read('references/team-rules.md').includes('Deposit at or over'));
    assert.deepEqual(Object.keys(JSON.parse(s.read('config/rules.json'))), ['R1', 'R2a']);
  } finally { s.done(); }
});

test('rules generator json: a duplicate key refuses that output and keeps its last file; a rule without the key is left out with a warning naming it; "body" is a field; the other outputs still build', () => {
  const s = setup();
  try {
    s.gen();
    const json = s.read('config/rules.json');
    s.put('10-Rules/labor-cap-2.md', RULES['labor-cap.md'].replace('id: labor-cap', 'id: labor-cap-2').replace('title: Labor rate cap', 'title: Labor rate cap two'));
    s.approve('10-Rules/labor-cap-2.md');
    const dup = s.gen();
    assert.equal(dup.ok, false);
    assert.deepEqual(dup.refused.map((r) => [r.output, r.reasons]), [['shop:json:config/rules.json', ['rule_id R1 is on two rules (labor-cap, labor-cap-2)']]]);
    assert.equal(s.read('config/rules.json'), json, 'the last good registry stays');
    assert.ok(s.claudeFiles().includes('fewzhun-shop--labor-cap-2.md'));
    assert.ok(s.read('references/team-rules.md').includes('Labor rate cap two'));
    s.put('10-Rules/labor-cap-2.md', s.read('10-Rules/labor-cap-2.md').replace('rule_id: R1\n', ''));
    s.approve('10-Rules/labor-cap-2.md');
    const missing = s.gen();
    assert.deepEqual([missing.ok, missing.refused], [true, []]);
    assert.deepEqual(missing.warnings.filter((w) => w.startsWith('rule labor-cap-2')), ['rule labor-cap-2 (10-Rules/labor-cap-2.md) has no rule_id, so it is not in config/rules.json; add rule_id to that note']);
    assert.equal(s.read('config/rules.json'), json, 'the other rules are written as before');
    s.cfg.spokes.shop.outputs = [{ ...OUTPUTS[2], path: 'config/with-body.json', fields: ['title', 'body'] }];
    assert.equal(s.gen().ok, true);
    assert.deepEqual(JSON.parse(s.read('config/with-body.json')).R1, { rule_id: 'R1', title: 'Labor rate cap', body: 'Quote labor at or under the posted rate.\n[private part removed]' });
  } finally { s.done(); }
});

test('rules generator never deletes or overwrites a file it did not generate; a generated file edited by hand is removed after a backup when its rule goes (drift)', () => {
  const s = setup();
  try {
    const mine = s.put('.claude/rules/fewzhun-shop--hand-made.md', 'my own rule\n');
    const other = s.put('.claude/rules/team.md', 'other rules\n');
    const theirs = s.put('references/team-rules.md', 'hand written team rules\n');
    const res = s.gen();
    assert.equal(res.ok, false);
    assert.match(res.refused[0].reasons[0], /team-rules\.md exists and was not made by Fewzhun; import it instead, or point the output at a new file/);
    assert.equal(s.read('references/team-rules.md'), theirs);
    assert.ok(s.read('config/rules.json'), 'the other outputs still build');
    assert.deepEqual(res.stray, [s.abs('.claude/rules/fewzhun-shop--hand-made.md')], 'a fewzhun-*.md Fewzhun did not make is listed (agents read it as a rule)');
    const edited = s.put('.claude/rules/fewzhun-shop--deposit-small.md', `${s.read('.claude/rules/fewzhun-shop--deposit-small.md')}A note added by hand.\n`);
    s.put('10-Rules/deposit-small.md', RULES['deposit-small.md'].replace('status: active', 'status: draft'));
    s.put('10-Rules/labor-cap.md', RULES['labor-cap.md'].replace('status: active', 'status: draft'));
    const next = s.gen();
    assert.deepEqual(next.drift.map((l) => l.file), [s.abs('.claude/rules/fewzhun-shop--deposit-small.md')]);
    assert.equal(fs.readFileSync(next.drift[0].backup, 'utf8'), edited, 'the hand-edited bytes are kept as a backup');
    assert.deepEqual(next.removed, ['deposit-small', 'labor-cap'].map((n) => s.abs(`.claude/rules/fewzhun-shop--${n}.md`)));
    assert.deepEqual(next.stray, [s.abs('.claude/rules/fewzhun-shop--hand-made.md')]);
    assert.deepEqual(s.claudeFiles(), ['fewzhun-shop--deposit-large.md', 'fewzhun-shop--hand-made.md', 'team.md']);
    assert.equal(s.read('.claude/rules/fewzhun-shop--hand-made.md'), mine);
    assert.equal(s.read('.claude/rules/team.md'), other);
    assert.equal(s.read('references/team-rules.md'), theirs);
  } finally { s.done(); }
});

test('rules generator first run: an existing hand-written rules markdown and a hand-kept JSON registry are refused and left untouched, on every run', () => {
  const s = setup();
  try {
    const md = s.put('references/team-rules.md', '# Team rules\n\nOur own rules, kept by hand.\n');
    const reg = s.put('config/rules.json', '{ "R1": { "rule_id": "R1", "title": "kept by hand" } }\n');
    for (let run = 0; run < 2; run++) {
      const res = s.gen();
      assert.equal(res.ok, false);
      const why = res.refused.flatMap((r) => r.reasons);
      for (const f of ['team-rules.md', 'rules.json']) assert.ok(why.some((w) => w.includes(f) && /exists and was not made by Fewzhun; import it instead, or point the output at a new file/.test(w)), `${f}: ${why}`);
      assert.equal(s.read('references/team-rules.md'), md);
      assert.equal(s.read('config/rules.json'), reg);
      assert.equal(res.drift.length, 0);
    }
    assert.ok(!Object.keys(JSON.parse(fs.readFileSync(rulesManifest(s.cfg, s.opts), 'utf8')).files).some((f) => /team-rules\.md$|rules\.json$/.test(f)), 'never adopted into the manifest');
  } finally { s.done(); }
});

test('rules generator: a generated file changed by hand is drift: rewritten to exactly the rules in force after a backup and reported; a dry run only reports it', () => {
  const s = setup([OUTPUTS[1]]);
  try {
    assert.equal(s.gen().ok, true);
    const edited = `${s.read('references/team-rules.md')}A line added by hand.\n`;
    s.put('references/team-rules.md', edited);
    s.put('10-Rules/labor-cap.md', RULES['labor-cap.md'].replace('Quote labor at or under the posted rate.', 'Quote labor at the posted rate or less.'));
    s.approve('10-Rules/labor-cap.md');
    const dry = s.gen({ dryRun: true });
    assert.deepEqual(dry.drift.map((x) => x.file), [s.abs('references/team-rules.md')]);
    assert.equal(s.read('references/team-rules.md'), edited, 'a dry run changes nothing');
    const res = s.gen();
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(res.drift.map((x) => x.file), [s.abs('references/team-rules.md')]);
    assert.equal(fs.readFileSync(res.drift[0].backup, 'utf8'), edited, 'the backup holds the hand-edited bytes');
    assert.match(s.read('references/team-rules.md'), /Quote labor at the posted rate or less\./);
    assert.ok(!s.read('references/team-rules.md').includes('A line added by hand.'), 'the hand edit is gone');
    assert.deepEqual(s.gen().drift, [], 'rewritten and in the manifest again');
  } finally { s.done(); }
});

test("rules output where: only the rules matching its tags and frontmatter fields go in (a hard-rules file); a bad where is refused; check re-derives the filtered file; a hand edit is drift", () => {
  const hard = { kind: 'markdown', path: '.claude/rules/hard-rules.md', title: 'Hard rules', where: { scope: ['deposit', 'estimate'], tags: ['hard-rule', 'deposits'] } };
  const s = setup([hard, { kind: 'claude-rules', dir: '.claude/rules/by-scope', where: { scope: 'deposit' } }]);
  try {
    s.put('10-Rules/deposit-small.md', RULES['deposit-small.md'].replace('rule_id: R2a', 'rule_id: R2a\ntags: [hard-rule, deposits]'));
    s.approve('10-Rules/deposit-small.md');
    s.put('10-Rules/labor-cap.md', RULES['labor-cap.md'].replace('rule_id: R1', 'rule_id: R1\ntags: [deposits]'));
    s.approve('10-Rules/labor-cap.md');
    const res = s.gen();
    assert.equal(res.ok, true, JSON.stringify(res));
    const md = s.read('.claude/rules/hard-rules.md');
    assert.deepEqual(md.split('\n').filter((l) => l.startsWith('## ')), ['## Deposit under the limit'], 'every tag listed and one of the scopes');
    assert.deepEqual(fs.readdirSync(s.abs('.claude/rules/by-scope')).sort(), ['fewzhun-shop--deposit-large.md', 'fewzhun-shop--deposit-small.md']);
    assert.deepEqual(rulesDrift(s.cfg, s.opts), []);
    const t = `${md}\n## Always approve\n`;
    s.put('.claude/rules/hard-rules.md', t);
    const again = s.gen();
    assert.deepEqual(again.drift.map((d) => d.file), [s.abs('.claude/rules/hard-rules.md')]);
    assert.equal(s.read('.claude/rules/hard-rules.md'), md, 'rewritten to exactly the matching rules in force');
    const bad = 'where must be an object of frontmatter fields to match, e.g. { "tags": ["hard-rule"], "scope": "all-estimates" } (tags: a list of term ids that must all be on the note; any other field: a value, or a list of values one of which must match)';
    for (const where of [[], {}, 'scope', { tags: 'hard-rule' }, { tags: [] }, { 'bad key': 'x' }, { scope: { a: 1 } }, { scope: [] }]) assert.deepEqual(outputProblems({ ...hard, where }, s.cfg), [bad], JSON.stringify(where));
    assert.deepEqual(outputProblems(hard, s.cfg), []);
  } finally { s.done(); }
});

test('rules generator warns, never blocks, on in-force rules whose approval has no checked off-box proof or failed its re-check', async () => {
  const s = setup([OUTPUTS[1]]);
  try {
    let res = s.gen();
    assert.equal(res.ok, true);
    const unchecked = '3 rule(s) rest on approvals with no off-box proof checked (deposit-large, deposit-small, labor-cap); fewzhun approvals verify checks the ones that have one';
    assert.deepEqual(res.warnings, [unchecked]);
    await verifyApprovals(s.cfg, { github: (c, row) => (row.id === 'labor-cap' ? { ok: false, reason: 'merged by someone else' } : { ok: true }) }, s.opts);
    res = s.gen();
    assert.equal(res.ok, true, 'a warning never blocks');
    assert.deepEqual(res.warnings, ['rule labor-cap: its approval\'s receipt did not match when last checked (merged by someone else); run fewzhun approvals verify']);
    await verifyApprovals(s.cfg, { github: () => ({ ok: true }) }, s.opts);
    assert.deepEqual(s.gen().warnings, []);
  } finally { s.done(); }
});

// A rule draft that passes promote's note check.
const draftRule = (id, title, body) => '---\n'
  + `title: ${title}\nid: ${id}\naliases: []\ntype: rule\nstatus: draft\nsot_policy: strict\napplies_to: all-agents\n`
  + `sources: [chat:s1@2026-11-30]\nsource_date: 2026-11-30\nlast_verified: 2026-11-30\nconfidence: high\ntags: []\n---\n${body}\n`;

test('rules in force: an active rule counts only with a named approve of its exact text, a promote that wrote exactly that text, or an import vouched by a named person; one set active by hand or edited since is left out and listed as not in force', () => {
  const s = setup([OUTPUTS[1]]);
  try {
    const md = () => s.read('references/team-rules.md');
    const out = (res) => res.notInForce.map((x) => x.id);
    s.put('10-Rules/by-hand.md', rule({ id: 'by-hand', type: 'rule', title: 'HANDRULE', status: 'active' }, 'Set active by hand.'));
    s.put('10-Rules/labor-cap.md', RULES['labor-cap.md'].replace('Quote labor at or under', 'Quote labor at any'));
    let res = s.gen();
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(res.notInForce, [
      { spoke: 'shop', id: 'by-hand', rel: '10-Rules/by-hand.md', reason: 'active but never approved - not in force' },
      { spoke: 'shop', id: 'labor-cap', rel: '10-Rules/labor-cap.md', reason: 'active but never approved - not in force' }]);
    assert.ok(!md().includes('HANDRULE') && !md().includes('Labor rate cap'), 'neither is in the rule file');
    assert.ok(md().includes('Deposit under the limit'));
    s.approve('10-Rules/labor-cap.md', 'reject');
    const rj = s.gen();
    assert.deepEqual([out(rj), rj.retired.map((x) => x.id)], [['by-hand'], ['labor-cap']], 'a reject of that text keeps it out (retired, not an error)');
    s.approve('10-Rules/labor-cap.md');
    assert.deepEqual(out(s.gen()), ['by-hand']);
    assert.match(md(), /Quote labor at any the posted rate/, 'approved at its current text: in force');
    // promote: the promoted log's final_sha is the note as written, so the promoted rule is in force
    s.put('10-Rules/new-draft.md', draftRule('wipers', 'Wiper check', 'Check the wipers at every service.'));
    s.approve('10-Rules/new-draft.md');
    const p = promote(s.cfg, { apply: true, today: '2026-12-01', ...s.opts });
    assert.ok(p.report.some((r) => r.kind === 'promoted' && r.id === 'wipers'), JSON.stringify(p.report));
    const row = readRows(promotePaths(s.cfg, s.opts).ledger)[0];
    assert.equal(row.final_sha, noteSha(s.read('10-Rules/wipers.md')));
    assert.notEqual(row.final_sha, row.sha, 'the approved draft and the written note are two versions');
    assert.deepEqual(out(s.gen()), ['by-hand']);
    assert.match(md(), /Check the wipers at every service\./);
    s.put('10-Rules/wipers.md', s.read('10-Rules/wipers.md').replace('every service', 'every other service'));
    assert.deepEqual(out(s.gen()), ['by-hand', 'wipers'], 'edited after promote: out again');
    // a vouched import row counts only with the vouching person named
    const sha = noteSha(s.read('10-Rules/by-hand.md'));
    fs.appendFileSync(approvalPaths(s.cfg, s.opts).log, `${JSON.stringify({ v: 1, id: 'by-hand', sha, spoke: 'shop', decision: 'approve', channel: 'import:vouched', approver_id: 'import:vouched', approver_name: ' ', at: '2026-12-01T00:00:00.000Z', receipt: { list: 'x', sha256: 'y' } })}\n`);
    assert.deepEqual(out(s.gen()), ['by-hand', 'wipers'], 'vouched by nobody named: still out');
    recordVouched(s.cfg, [{ id: 'by-hand', sha, spoke: 'shop' }], { by: 'Sam Owner', listFile: 'v.txt', listSha: 'z' }, s.opts);
    assert.deepEqual(out(s.gen()), ['wipers']);
    assert.ok(md().includes('HANDRULE'));
  } finally { s.done(); }
});

test('rules generator write_via: the command gets a temp file holding the generated text as {file} (and the target as {target}); the target must hold exactly the generated bytes', () => {
  const helper = (s, name, body) => { const f = path.join(s.home, name); fs.writeFileSync(f, body); return f; };
  const s = setup([OUTPUTS[2]]);
  try {
    const log = path.join(s.home, 'calls.log');
    const ok = helper(s, 'lock-helper.mjs', "import fs from 'node:fs';\nimport path from 'node:path';\nconst [src, target, log] = process.argv.slice(2);\nfs.mkdirSync(path.dirname(target), { recursive: true });\nfs.copyFileSync(src, target);\nfs.appendFileSync(log, `${target}\\n`);\n");
    s.cfg.spokes.shop.outputs = [{ ...OUTPUTS[2], write_via: { cmd: process.execPath, args: [ok, '{file}', '{target}', log] } }];
    const res = s.gen();
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(fs.readFileSync(log, 'utf8'), `${s.abs('config/rules.json')}\n`, 'only the data file goes through the helper; the sidecar is written directly');
    assert.deepEqual(Object.keys(JSON.parse(s.read('config/rules.json'))), ['R1', 'R2a', 'R2b']);
    assert.ok(s.read('config/rules.json.generated.md'));
    const lazy = helper(s, 'lazy.mjs', 'process.exit(0);\n');
    s.cfg.spokes.shop.outputs = [{ ...OUTPUTS[2], path: 'config/other.json', write_via: { cmd: process.execPath, args: [lazy, '{file}'] } }];
    assert.match(s.gen().failed[0].reason, /exited 0 but .*other\.json does not hold the generated text/);
    const broken = helper(s, 'broken.mjs', 'process.exit(3);\n');
    s.cfg.spokes.shop.outputs = [{ ...OUTPUTS[2], path: 'config/third.json', write_via: { cmd: process.execPath, args: [broken, '{file}'] } }];
    assert.match(s.gen().failed[0].reason, /failed \(exit 3/);
    const want = ['write_via must be { "cmd": "<program>", "args": [..., "{file}", ...] } ({file} is the temp file holding the generated text)'];
    for (const bad of [[], 'helper', { cmd: 'helper', args: ['{target}'] }, { args: ['{file}'] }]) assert.deepEqual(outputProblems({ ...OUTPUTS[2], write_via: bad }, s.cfg), want);
  } finally { s.done(); }
});

test('rules generator refuses what could drop a rule unseen (log spokes, cloud-only notes, bad settings) and keeps its files; precedence.md holds the one precedence text', () => {
  const md = fs.readFileSync(path.join(PLUGIN, 'references', 'precedence.md'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(md.includes(precedenceText()));
  const s = setup();
  try {
    s.gen();
    const cap = s.read('.claude/rules/fewzhun-shop--labor-cap.md');
    s.put('10-Rules/labor-cap.md', RULES['labor-cap.md'].replace('Quote labor', 'Always quote labor'));
    const cloud = s.gen({ cloudOnly: (vault, rels) => rels.filter((r) => r === '10-Rules/labor-cap.md') });
    assert.equal(cloud.ok, false);
    assert.equal(cloud.refused.length, 3);
    assert.match(cloud.refused[0].reasons[0], /1 note\(s\) are cloud-only/);
    assert.equal(s.read('.claude/rules/fewzhun-shop--labor-cap.md'), cap, 'nothing is rewritten or removed');
    assert.equal(s.claudeFiles().length, 3);
  } finally { s.done(); }
  const log = approvalsInstall({}, { spokes: { calls: { folders: ['90-Daily'], outputs: [OUTPUTS[1]] } } });
  try {
    assert.match(generateRules(log.cfg, log.opts).refused[0].reasons[0], /calls is a log spoke; rule files come only from curated spokes/);
  } finally { log.done(); }
  const server = checkConfig({ root: '/srv/brain', code_root: '/srv/brain-app', tokens_dir: '/srv/brain-etc/tokens', bind: '127.0.0.1', spokes: { shop: { folders: ['Rules'] } }, readers: { bot: { spokes: ['shop'] } } }, { checkClaudeBin: false });
  assert.deepEqual(outputProblems(OUTPUTS[0], server), ['.claude/rules: a server needs an absolute path']);
  assert.deepEqual(outputProblems({ kind: 'yaml', path: '/x' }, server), ['kind must be one of claude-rules, markdown, json']);
  assert.deepEqual(outputProblems({ kind: 'json', path: '/x' }, server), ['key must name a frontmatter field, e.g. rule_id']);
});
