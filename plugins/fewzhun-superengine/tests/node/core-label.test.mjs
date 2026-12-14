// core/label.mjs + core/claude.mjs: the estimate comes first and nothing is paid without yes; resume
// never pays twice for an unchanged file (mock runner, calls counted); masking before the model;
// terms in >= 2 files staged; proposals staged only; applyLabels idempotent with an undo snapshot;
// undo restores exact bytes (CRLF and LF). The claude runner's safety rules, with a fake CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkConfig } from '../../core/config.mjs';
import { inventory, candidates, stageTerms, proposeLabels, applyLabels, undoLabels, labelDir, saveTerms, MAX_TERMS } from '../../core/label.mjs';
import { readTerms } from '../../core/terms.mjs';
import { undoImport } from '../../core/importer.mjs';
import { createHash } from 'node:crypto';
const sha = (b) => createHash('sha256').update(b).digest('hex');
import { claudeRun, claudeEnv } from '../../core/claude.mjs';

function setup(label = {}) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-label-data-'));
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-label-ws-'));
  const o = { env: { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data }, home: data };
  const cfg = { ...checkConfig({ spokes: { tips: { folders: ['70-Tips'] } } }, { mode: 'local', workspace: ws }), label };
  const put = (rel, text) => { const f = path.join(ws, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  const bytes = (rel) => fs.readFileSync(path.join(ws, rel));
  return { data, ws, o, cfg, put, bytes, done: () => { fs.rmSync(data, { recursive: true, force: true }); fs.rmSync(ws, { recursive: true, force: true }); } };
}

// A stand-in model: every file it is shown mentions "brake pads"; "lonely" only for c.md.
function mockClaude() {
  const calls = [];
  const fn = async (prompt, opts) => {
    calls.push({ prompt, opts });
    const files = [...prompt.matchAll(/^=== FILE: (.+) ===$/gm)].map((m) => m[1]);
    const terms = [{ term: 'brake pads', aliases: ['pads'], category: 'Parts', files }];
    if (files.includes('70-Tips/c.md')) terms.push({ term: 'lonely', category: 'Misc', files: ['70-Tips/c.md'] }, { term: 'Brake Pad', category: 'Parts', files: ['70-Tips/c.md'] });
    return { text: JSON.stringify({ terms, relations: [] }), cost: 0.001, models: ['haiku'] };
  };
  return { fn, calls };
}

test('label batches: estimate first, no spend without yes, resume never pays twice for an unchanged file', async () => {
  const s = setup({ chunk_chars: 120 });
  try {
    s.put('70-Tips/a.md', `---\nstatus: active\n---\nBrake pads wear. Call me at someone@example.com.\n${'a'.repeat(40)}\n`);
    s.put('70-Tips/b.md', `---\nstatus: draft\n---\nBrake pads squeal.\n${'b'.repeat(40)}\n`);
    s.put('70-Tips/c.md', `---\nstatus: active\n---\nLonely brake pad note.\n${'c'.repeat(40)}\n`);
    s.put('70-Tips/p.md', '---\nprivate: true\n---\nnever sent\n');
    const m = mockClaude();
    const inv = inventory(s.cfg, 'tips', s.o);
    assert.equal(inv.estimate.files, 3);
    assert.equal(inv.skipped, 1);
    assert.match(inv.text, /^3 files in \d+ batches with the haiku model\. Estimated cost about \$/);
    const batches = inv.estimate.batches;
    assert.ok(batches >= 2, `small chunks give several batches (${batches})`);
    const est = await candidates(s.cfg, 'tips', { claude: m.fn, ...s.o });
    assert.deepEqual([est.estimate_only, m.calls.length], [true, 0], 'no yes: nothing runs');
    const first = await candidates(s.cfg, 'tips', { yes: true, maxBatches: 1, claude: m.fn, ...s.o });
    assert.deepEqual([first.ran, first.stopped, m.calls.length], [1, 'batch limit', 1]);
    assert.ok(!m.calls[0].prompt.includes('someone@example.com'), 'contact details are masked before the model');
    assert.ok(!m.calls.some((c) => c.prompt.includes('never sent')), 'a private note is never sent');
    assert.equal(m.calls[0].opts.model, 'haiku');
    const rest = await candidates(s.cfg, 'tips', { yes: true, claude: m.fn, ...s.o });
    assert.equal(m.calls.length, batches, 'each batch paid once');
    assert.equal(rest.done, batches);
    await candidates(s.cfg, 'tips', { yes: true, claude: m.fn, ...s.o });
    assert.equal(m.calls.length, batches, 'a rerun pays for nothing');
    // a fresh inventory: everything already read, nothing to pay
    const again = inventory(s.cfg, 'tips', s.o);
    assert.deepEqual([again.estimate.files, again.estimate.batches, again.estimate.already_read], [0, 0, 3]);
    // one file changes: only it is read again
    s.put('70-Tips/c.md', `---\nstatus: active\n---\nLonely brake pad note, edited.\n${'c'.repeat(40)}\n`);
    const changed = inventory(s.cfg, 'tips', s.o);
    assert.deepEqual([changed.estimate.files, changed.estimate.already_read], [1, 2]);
    const before = m.calls.length;
    await candidates(s.cfg, 'tips', { yes: true, claude: m.fn, ...s.o });
    const paid = m.calls.slice(before).flatMap((c) => [...c.prompt.matchAll(/^=== FILE: (.+) ===$/gm)].map((x) => x[1]));
    assert.deepEqual([...new Set(paid)], ['70-Tips/c.md']);
    // a failed call is not saved and is retried next run (the only repeat)
    s.put('70-Tips/a.md', '---\nstatus: active\n---\nBrake pads, again.\n');
    inventory(s.cfg, 'tips', s.o);
    const n = m.calls.length;
    const failing = async () => { throw new Error('model down'); };
    assert.equal((await candidates(s.cfg, 'tips', { yes: true, claude: failing, ...s.o })).failed, 1);
    await candidates(s.cfg, 'tips', { yes: true, claude: m.fn, ...s.o });
    assert.equal(m.calls.length, n + 1);
    // terms: in >= 2 files after spelling folds, staged for approval; known terms are not staged again
    const st = stageTerms(s.cfg, 'tips', { vocabulary: [{ id: 'pads-old', term: 'something else' }], ...s.o });
    const staged = JSON.parse(fs.readFileSync(st.file, 'utf8'));
    // a spelling variant counts its files with its group, so it is staged too, with a merge question
    assert.deepEqual(staged.terms.map((t) => [t.id, t.term, t.files]), [['brake-pads', 'brake pads', ['70-Tips/a.md', '70-Tips/b.md', '70-Tips/c.md']], ['brake-pad', 'Brake Pad', ['70-Tips/c.md']]]);
    assert.ok(!staged.terms.some((t) => t.term === 'lonely'), 'a one-file term is left out');
    assert.deepEqual(staged.merges.map((x) => [x.a, x.b, x.recommended.answer]), [['brake pads', 'Brake Pad', 'merge']]);
    assert.equal(stageTerms(s.cfg, 'tips', { vocabulary: [{ id: 'brake-pads', term: 'brake pads' }], ...s.o }).known, 1);
    assert.ok(labelDir(s.cfg, 'tips', s.o).startsWith(s.data), 'batch state lives in local data, not the workspace');
  } finally { s.done(); }
});

test('staged terms go into the vocabulary only on the owner\'s yes (--apply); a merge becomes aliases only where the owner named it (0.2.3 A2.b); a rerun adds nothing', () => {
  const s = setup();
  try {
    const file = path.join(s.ws, 'terms.json');
    assert.equal(saveTerms(s.cfg, 'tips', { file, apply: true, ...s.o }).ok, false, 'nothing staged yet');
    fs.mkdirSync(labelDir(s.cfg, 'tips', s.o), { recursive: true });
    fs.writeFileSync(path.join(labelDir(s.cfg, 'tips', s.o), 'terms-staged.json'), JSON.stringify({ v: 1, spoke: 'tips', terms: [
      { id: 'brake-pads', term: 'brake pads', aliases: ['pads'], category: 'Parts', files: ['a', 'b'] }, { id: 'brake-pad', term: 'Brake Pad', aliases: [], category: 'Parts', files: ['c'] },
      { id: 'rotor', term: 'rotor', aliases: [], category: 'Parts', files: ['a', 'c'] }, { id: 'old-one', term: 'caliper', aliases: [], files: ['a', 'b'] }],
    merges: [{ a: 'brake pads', b: 'Brake Pad', relation: 'spelling', recommended: { answer: 'merge' } }, { a: 'rotor', b: 'brake pads', relation: 'part_of', recommended: { answer: 'keep-separate' } }] }));
    const vocabulary = { terms: [{ id: 'caliper', term: 'caliper' }] };
    // the model's "merge" suggestion alone merges nothing: both terms stay, the question stays open
    const unnamed = saveTerms(s.cfg, 'tips', { vocabulary, file, ...s.o });
    assert.deepEqual(unnamed.added.map((t) => [t.id, t.aliases]), [['brake-pads', ['pads']], ['brake-pad', []], ['rotor', []]]);
    assert.deepEqual(unnamed.questions.map((m) => [m.a, m.b]), [['brake pads', 'Brake Pad'], ['rotor', 'brake pads']]);
    // naming a part_of pair merges nothing either: only same_as, alias_of and spelling merge
    assert.deepEqual(saveTerms(s.cfg, 'tips', { vocabulary, file, merge: ['brake pads'], ...s.o }).added.map((t) => t.id), ['brake-pads', 'brake-pad', 'rotor']);
    const dry = saveTerms(s.cfg, 'tips', { vocabulary, file, merge: ['brake pad'], ...s.o });
    assert.deepEqual(dry.added.map((t) => [t.id, t.aliases]), [['brake-pads', ['pads', 'Brake Pad']], ['rotor', []]]);
    assert.ok(!fs.existsSync(file), 'without --apply nothing is written');
    saveTerms(s.cfg, 'tips', { vocabulary, file, apply: true, merge: ['Brake Pad'], ...s.o });
    const saved = readTerms(file);
    assert.deepEqual(saved.terms.map((t) => t.id), ['caliper', 'brake-pads', 'rotor']);
    assert.deepEqual(saveTerms(s.cfg, 'tips', { vocabulary: saved, file, apply: true, ...s.o }).added, [], 'a rerun adds nothing');
  } finally { s.done(); }
});

test('label caps (0.2.3 A2.b): a term needs 3 files; synonym_of neither folds files nor suggests a merge; the prompt asks for at most 150 terms; label.effort is passed through (A2.f)', async () => {
  const s = setup({ effort: 'low' });
  try {
    for (const f of ['a', 'b', 'c']) s.put(`70-Tips/${f}.md`, `---\nstatus: active\n---\nnote ${f}\n`);
    assert.match(inventory(s.cfg, 'tips', s.o).text, /with the haiku model at low effort\./);
    const prompts = []; const seen = [];
    const claude = async (prompt, o) => {
      prompts.push(prompt); seen.push(o);
      const t = (term, files) => ({ term, category: 'Parts', files: files.map((x) => `70-Tips/${x}.md`) });
      return { text: JSON.stringify({ terms: [t('rotor', ['a', 'b', 'c']), t('caliper', ['a', 'b']), t('disc', ['c']), t('pads', ['a', 'b']), t('brake pads', ['c'])],
        relations: [{ from: 'caliper', rel: 'synonym_of', to: 'disc' }, { from: 'brake pads', rel: 'alias_of', to: 'pads' }] }) };
    };
    await candidates(s.cfg, 'tips', { yes: true, claude, ...s.o });
    assert.match(prompts[0], /at most 150 terms/);
    assert.deepEqual([seen[0].model, seen[0].effort], ['haiku', 'low']);
    const staged = JSON.parse(fs.readFileSync(stageTerms(s.cfg, 'tips', s.o).file, 'utf8'));
    assert.deepEqual(staged.terms.map((t) => t.term).sort(), ['brake pads', 'pads', 'rotor'], 'caliper (2 files) is left out even with its synonym; pads + its alias reach 3 files');
    assert.deepEqual(staged.merges.map((m) => [m.relation, m.recommended.answer]), [['alias_of', 'merge']]);
  } finally { s.done(); }
});

test('EGM S-I7: a spoke stages at most MAX_TERMS new terms, those in the most files first; S-I6: a merge question on terms already in the vocabulary is no longer asked', async () => {
  const s = setup();
  try {
    const files = Array.from({ length: 6 }, (_, i) => `70-Tips/n${i}.md`);
    for (const f of files) s.put(f, '---\nstatus: active\n---\nnote\n');
    inventory(s.cfg, 'tips', s.o);
    // 160 terms in 3 files, and 'wide' in all 6
    const terms = [{ term: 'wide', category: 'X', files }, ...Array.from({ length: 160 }, (_, i) => ({ term: `term ${String(i).padStart(3, '0')}`, category: 'X', files: files.slice(0, 3) }))];
    await candidates(s.cfg, 'tips', { yes: true, claude: async () => ({ text: JSON.stringify({ terms, relations: [] }) }), ...s.o });
    const st = stageTerms(s.cfg, 'tips', s.o);
    const staged = JSON.parse(fs.readFileSync(st.file, 'utf8'));
    assert.equal(MAX_TERMS, 150);
    assert.deepEqual([staged.terms.length, st.over_cap, staged.terms[0].term], [150, 11, 'wide']);
    assert.match(st.text, /11 more were left out: a spoke stages at most 150 new terms/);
  } finally { s.done(); }
  const t = setup();
  try {
    fs.mkdirSync(labelDir(t.cfg, 'tips', t.o), { recursive: true });
    fs.writeFileSync(path.join(labelDir(t.cfg, 'tips', t.o), 'terms-staged.json'), JSON.stringify({ v: 1, spoke: 'tips', terms: [
      { id: 'brake-pads', term: 'brake pads', aliases: [], files: [] }, { id: 'brake-pad', term: 'Brake Pad', aliases: [], files: [] }],
    merges: [{ a: 'brake pads', b: 'Brake Pad', relation: 'spelling', recommended: { answer: 'merge' } }] }));
    assert.equal(saveTerms(t.cfg, 'tips', { vocabulary: { terms: [] }, file: path.join(t.ws, 'x.json'), ...t.o }).questions.length, 1, 'asked while neither is in the vocabulary');
    const after = { terms: [{ id: 'brake-pads', term: 'brake pads' }, { id: 'brake-pad', term: 'Brake Pad' }] };
    assert.deepEqual(saveTerms(t.cfg, 'tips', { vocabulary: after, file: path.join(t.ws, 'x.json'), ...t.o }).questions, [], 'both already in: no question --merge could not answer');
  } finally { t.done(); }
});

test('proposals are staged only; applyLabels writes after an undo snapshot, is idempotent; undo restores exact bytes', () => {
  const s = setup();
  try {
    const terms = [{ id: 'brake-pads', term: 'brake pads', aliases: ['pads'] }, { id: 'tire', term: 'tire' }];
    const crlf = '---\r\nid: crlf\r\ntitle: Pads\r\nstatus: active\r\ntags: [misc]\r\n---\r\n# Brake pads\r\n- check the pads\r\n```\r\npads in code stay\r\n```\r\nnothing here\r\n';
    const lf = '---\nid: lf\nstatus: active\n---\nRotate the tire.\n[tire] Already labelled tire line.\n';
    s.put('70-Tips/crlf.md', crlf);
    s.put('70-Tips/lf.md', lf);
    s.put('70-Tips/none.md', '---\nstatus: active\n---\nno terms at all\n');
    const batch = proposeLabels(s.cfg, 'tips', { terms, links: { '70-Tips/lf.md': ['crlf'] }, ...s.o });
    assert.equal(s.bytes('70-Tips/crlf.md').toString(), crlf, 'staged only: no note changed');
    assert.equal(s.bytes('70-Tips/lf.md').toString(), lf);
    assert.ok(fs.existsSync(batch.file) && batch.file.startsWith(s.data));
    assert.deepEqual(batch.items.map((i) => i.path), ['70-Tips/crlf.md', '70-Tips/lf.md']);
    const c = batch.items[0];
    assert.equal(c.after, '---\r\nid: crlf\r\ntitle: Pads\r\nstatus: active\r\ntags: [brake-pads]\r\ntag_candidates: [misc]\r\n---\r\n# Brake pads\r\n- [brake-pads] check the pads\r\n```\r\npads in code stay\r\n```\r\nnothing here\r\n', 'headings are never labelled; a tag that is not a term moves to tag_candidates');
    assert.deepEqual(c.changes, { tags: ['brake-pads'], labelled_lines: 1, links: [] });
    assert.equal(batch.items[1].after, '---\nid: lf\nstatus: active\ntags: [tire]\nrelated: ["[[crlf]]"]\n---\n[tire] Rotate the tire.\n[tire] Already labelled tire line.\n');
    const snap = path.join(s.data, 'snap');
    assert.deepEqual(applyLabels(batch, { snapshotDir: snap }), { applied: 2, already: 0, snapshotDir: snap });
    assert.equal(s.bytes('70-Tips/crlf.md').toString(), c.after);
    assert.deepEqual(applyLabels(batch.file, { snapshotDir: snap }), { applied: 0, already: 2, snapshotDir: snap }, 'idempotent');
    assert.deepEqual(proposeLabels(s.cfg, 'tips', { terms, links: { '70-Tips/lf.md': ['crlf'] }, ...s.o }).items, [], 'labelled once: nothing new to propose');
    assert.deepEqual(undoLabels(snap), { restored: 2, already: 0 });
    assert.ok(s.bytes('70-Tips/crlf.md').equals(Buffer.from(crlf)), 'CRLF bytes restored exactly');
    assert.ok(s.bytes('70-Tips/lf.md').equals(Buffer.from(lf)), 'LF bytes restored exactly');
    assert.deepEqual(undoLabels(snap), { restored: 0, already: 2 });
    // apply again from the same batch, then an edit after the batch: undo refuses unless forced
    applyLabels(batch, { snapshotDir: snap });
    s.put('70-Tips/lf.md', 'edited by a person\n');
    assert.throws(() => undoLabels(snap), /changed after the batch was applied, so nothing was restored: 70-Tips\/lf\.md/);
    assert.equal(s.bytes('70-Tips/crlf.md').toString(), c.after, 'nothing restored on refusal');
    undoLabels(snap, { force: true });
    assert.ok(s.bytes('70-Tips/lf.md').equals(Buffer.from(lf)));
  } finally { s.done(); }
});

test('applyLabels refuses the whole batch when any file changed since the proposal; nothing is written', () => {
  const s = setup();
  try {
    const terms = [{ id: 'tire', term: 'tire' }];
    s.put('70-Tips/a.md', 'a tire note\n');
    s.put('70-Tips/b.md', 'b tire note\n');
    const batch = proposeLabels(s.cfg, 'tips', { terms, ...s.o });
    s.put('70-Tips/b.md', 'b changed by hand\n');
    const snap = path.join(s.data, 'snap');
    assert.throws(() => applyLabels(batch, { snapshotDir: snap }), /changed since the proposal, so nothing was applied: 70-Tips\/b\.md/);
    assert.equal(s.bytes('70-Tips/a.md').toString(), 'a tire note\n');
    assert.ok(!fs.existsSync(snap), 'no snapshot either');
    assert.throws(() => applyLabels(batch, {}), /needs snapshotDir/);
    assert.throws(() => applyLabels({ ...batch, items: [{ ...batch.items[0], path: '../x.md' }] }, { snapshotDir: snap }), /not a path inside the vault/);
  } finally { s.done(); }
});

// ---------- the claude runner, with a fake CLI ----------
// The fake records what it got (argv, env keys, cwd contents, stdin) next to itself, then acts by stdin.
const FAKE_CLI = `import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
let input = '';
for await (const c of process.stdin) input += c;
fs.writeFileSync(path.join(here, 'seen.json'), JSON.stringify({ args: process.argv.slice(2), env: Object.keys(process.env), cwd: process.cwd(), files: fs.readdirSync(process.cwd()), system: fs.readFileSync('system.txt', 'utf8'), input }));
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const mode = input.trim();
if (mode === 'hang') { await new Promise((r) => setTimeout(r, 60000)); }
out({ type: 'system', subtype: 'init', tools: mode === 'tools' ? ['Bash'] : [], mcp_servers: [], model: 'claude-haiku-test', apiKeySource: mode === 'apikey' ? 'ANTHROPIC_API_KEY' : 'none' });
if (mode === 'tooluse') out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash' }] } });
out({ type: 'result', is_error: false, result: '{"terms":[]}', total_cost_usd: 0.002, modelUsage: { [mode === 'othermodel' ? 'claude-opus-test' : 'claude-haiku-test']: {} } });
`;

test('claude runner: no tools, no MCP, no settings, empty folder, no API key in env; init and model checked; timeout kills', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-fake-claude-'));
  try {
    const bin = path.join(dir, 'fake-claude.mjs');
    fs.writeFileSync(bin, FAKE_CLI);
    const env = { ...process.env, ANTHROPIC_API_KEY: 'sk-ant-never', OPENAI_API_KEY: 'sk-never', SOME_SECRET: 'x' };
    const ok = await claudeRun('files go here', { bin, env, model: 'haiku' });
    assert.deepEqual(ok, { text: '{"terms":[]}', cost: 0.002, models: ['claude-haiku-test'] });
    const seen = JSON.parse(fs.readFileSync(path.join(dir, 'seen.json'), 'utf8'));
    assert.deepEqual(seen.args, ['-p', '--model', 'haiku', '--tools', '', '--strict-mcp-config', '--mcp-config', 'mcp.json', '--setting-sources', '',
      '--disable-slash-commands', '--no-session-persistence', '--output-format', 'stream-json', '--verbose', '--system-prompt-file', 'system.txt']);
    assert.equal(seen.input, 'files go here', 'the input goes on stdin');
    assert.deepEqual(seen.files.sort(), ['mcp.json', 'system.txt'], 'an otherwise empty working folder');
    assert.match(seen.system, /You have no tools/);
    assert.ok(!fs.existsSync(seen.cwd), 'the folder is removed afterwards');
    for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'SOME_SECRET']) assert.ok(!seen.env.includes(k), k);
    assert.ok(Object.keys(claudeEnv({ Path: 'x', ANTHROPIC_API_KEY: 'y' })).includes('Path'));
    await assert.rejects(claudeRun('tools', { bin, env }), /init refused: tools=\["Bash"\]/);
    await assert.rejects(claudeRun('apikey', { bin, env }), /apiKeySource=ANTHROPIC_API_KEY/);
    await assert.rejects(claudeRun('tooluse', { bin, env }), /model attempted a tool call/);
    await assert.rejects(claudeRun('othermodel', { bin, env }), /a model other than haiku was used/);
    await assert.rejects(claudeRun('x', { bin, env, model: 'haiku; rm -rf' }), /not a model name/);
    const t0 = Date.now();
    await assert.rejects(claudeRun('hang', { bin, env, timeoutMs: 800 }), /killed after 800 ms/);
    assert.ok(Date.now() - t0 < 20000);
    await assert.rejects(claudeRun('x', { bin: path.join(dir, 'missing-claude-binary'), env }), /could not start|no init event/);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('claude runner on a Desktop-only PC: no claude on PATH, CLAUDE_CODE_EXECPATH names Desktop\'s own, and that one runs (0.2.3 task 0)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-desktop-claude-'));
  try {
    const bin = path.join(dir, 'desktop-claude.mjs');
    fs.writeFileSync(bin, FAKE_CLI);
    const empty = path.join(dir, 'empty-path');
    fs.mkdirSync(empty);
    const { FEWZHUN_CLAUDE, ...base } = process.env; // eslint-disable-line no-unused-vars
    const env = { ...Object.fromEntries(Object.entries(base).filter(([k]) => k.toUpperCase() !== 'PATH')), PATH: empty, CLAUDE_CODE_EXECPATH: bin };
    assert.deepEqual(await claudeRun('desktop', { env, model: 'haiku' }), { text: '{"terms":[]}', cost: 0.002, models: ['claude-haiku-test'] });
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'seen.json'), 'utf8')).input, 'desktop', 'the Desktop stub ran');
    // Twin: the named Desktop copy is gone, so nothing is found and the bare name fails to start.
    await assert.rejects(claudeRun('x', { env: { ...env, CLAUDE_CODE_EXECPATH: path.join(dir, 'gone.exe') } }), /could not start|no init event/);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('a hand-made label batch or undo snapshot that names another folder than the notes is refused, so it cannot write outside the vault', () => {
  const s = setup();
  try {
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-label-other-'));
    try {
      fs.writeFileSync(path.join(other, 'approvals.jsonl'), 'x\n');
      const before = sha(fs.readFileSync(path.join(other, 'approvals.jsonl')));
      const batch = { id: 'b1', vault: other, items: [{ path: 'approvals.jsonl', before, after: '{"forged":1}\n', after_sha: sha(Buffer.from('{"forged":1}\n')) }] };
      assert.throws(() => applyLabels(batch, { snapshotDir: path.join(other, 'snap'), root: s.cfg.vault }), /not this install's notes/);
      assert.equal(fs.readFileSync(path.join(other, 'approvals.jsonl'), 'utf8'), 'x\n');
      fs.mkdirSync(path.join(other, 'snap2'), { recursive: true });
      fs.writeFileSync(path.join(other, 'snap2', 'manifest.json'), JSON.stringify({ v: 1, vault: other, repo: other, files: [{ path: 'approvals.jsonl', before: null, after: before }] }));
      assert.throws(() => undoLabels(path.join(other, 'snap2'), { force: true, root: s.cfg.vault }), /not this install's notes/);
      assert.throws(() => undoImport(path.join(other, 'snap2'), { force: true, roots: [s.cfg.vault] }), /not this install's notes/);
      assert.equal(fs.readFileSync(path.join(other, 'approvals.jsonl'), 'utf8'), 'x\n');
    } finally { fs.rmSync(other, { recursive: true, force: true }); }
  } finally { s.done(); }
});
