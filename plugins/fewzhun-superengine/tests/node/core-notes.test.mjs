// core/notes.mjs: parse, set/remove fields (line endings and order kept), render, show rule + drift
// test against the desktop rule, dates, the one decay formula, atomic writes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  FM_ORDER, STATUSES, parseNote, setField, removeField, renderFrontmatter, fmValue, isVisible, desktopVisible,
  notANote, normalize, parseDate, noteDate, fades, recency, RECENCY_FLOOR, UNDATED_RW, STALE_DAYS, writeFileAtomic,
} from '../../core/notes.mjs';

const LF = '---\nid: oil-change\ntype: tip\ntitle: Oil change\nstatus: active\ntags:\n  - oil\n  - engine\nowner: shop\n---\n# Oil change\nBody line.\n';
const CRLF = LF.replace(/\n/g, '\r\n');

test('parseNote: fields, block lists, JSON values, body line, BOM, no frontmatter', () => {
  const n = parseNote(LF);
  assert.deepEqual(n.fm, { id: 'oil-change', type: 'tip', title: 'Oil change', status: 'active', tags: ['oil', 'engine'], owner: 'shop' });
  assert.equal(n.body, '# Oil change\nBody line.\n');
  assert.equal(n.bodyLine, 11);
  assert.equal(n.eol, '\n');
  assert.equal(parseNote(CRLF).eol, '\r\n');
  assert.deepEqual(parseNote(CRLF).fm, n.fm);
  assert.deepEqual(parseNote(`\uFEFF${LF}`).fm, n.fm);
  assert.deepEqual(parseNote('---\naliases: []\nflag: true\nq: "a: b"\nl: [x, y]\n---\n').fm, { aliases: [], flag: true, q: 'a: b', l: ['x', 'y'] });
  const none = parseNote('just text\n');
  assert.equal(none.hasFrontmatter, false);
  assert.deepEqual(none.fm, {});
  assert.equal(none.body, 'just text\n');
});

test('setField keeps CRLF and every other byte; replaces a block list in place', () => {
  const out = setField(CRLF, 'status', 'superseded');
  assert.equal(out, CRLF.replace('status: active', 'status: superseded'));
  assert.ok(!/[^\r]\n/.test(out), 'no bare LF introduced');
  const tags = setField(CRLF, 'tags', ['oil', 'filter']);
  assert.equal(tags, CRLF.replace('tags:\r\n  - oil\r\n  - engine\r\n', 'tags: [oil, filter]\r\n'));
  const added = setField(CRLF, 'superseded_by', 'oil-change-2');
  assert.equal(added, CRLF.replace('  - engine\r\n', '  - engine\r\nsuperseded_by: oil-change-2\r\n'));
  assert.equal(setField(LF, 'status', 'draft'), LF.replace('status: active', 'status: draft'));
});

test('setField puts a new FM_ORDER field in order, other new fields last', () => {
  // sot_policy goes after status (its nearest earlier FM_ORDER field)
  const a = setField(LF, 'sot_policy', 'strict');
  assert.match(a, /status: active\nsot_policy: strict\ntags:/);
  // supersedes goes after tags' list lines (aliases is absent, tags is the nearest earlier)
  const b = setField(LF, 'supersedes', 'old-oil');
  assert.match(b, /  - engine\nsupersedes: old-oil\nowner: shop/);
  // id with no earlier FM_ORDER field goes before the first later one
  const c = setField('---\nowner: x\ntitle: T\n---\n', 'id', 't');
  assert.equal(c, '---\nowner: x\nid: t\ntitle: T\n---\n');
  // non-FM_ORDER fields are appended
  assert.equal(setField('---\nid: t\n---\nB\n', 'extra', 'v'), '---\nid: t\nextra: v\n---\nB\n');
  // no frontmatter: one is added, keeping the file's line ending and BOM
  assert.equal(setField('\uFEFFBody\r\n', 'status', 'draft'), '\uFEFF---\r\nstatus: draft\r\n---\r\nBody\r\n');
  // empty block
  assert.equal(setField('---\n---\nB', 'id', 'x'), '---\nid: x\n---\nB');
  assert.equal(FM_ORDER.join(','), 'id,type,title,status,sot_policy,source_date,tags,aliases,supersedes,superseded_by');
});

test('setField quotes values that YAML could misread; refuses bad keys and values', () => {
  assert.equal(fmValue('Rule: keep it'), '"Rule: keep it"');
  assert.equal(fmValue('true'), '"true"');
  assert.equal(fmValue('2026-01-05'), '2026-01-05');
  assert.equal(fmValue(['a', 'b c']), '[a, b c]');
  assert.equal(fmValue(['a', 'x, y']), '["a","x, y"]');
  assert.equal(fmValue(0.7), '0.7');
  assert.throws(() => setField(LF, 'bad key', 'x'), /bad frontmatter key/);
  assert.throws(() => setField(LF, 'k', null), /value must be/);
  const round = parseNote(setField(LF, 'title', 'Rule: "quoted", ok')).fm.title;
  assert.equal(round, 'Rule: "quoted", ok');
});

test('removeField removes the key and its list lines; absent key is a no-op', () => {
  assert.equal(removeField(CRLF, 'tags'), CRLF.replace('tags:\r\n  - oil\r\n  - engine\r\n', ''));
  assert.equal(removeField(LF, 'nope'), LF);
  assert.equal(removeField('no fm', 'id'), 'no fm');
});

test('renderFrontmatter: FM_ORDER first, then the rest; explicit status required', () => {
  const out = renderFrontmatter({ owner: 'x', status: 'draft', title: 'T', id: 't', tags: ['a'] });
  assert.equal(out, '---\nid: t\ntitle: T\nstatus: draft\ntags: [a]\nowner: x\n---\n');
  assert.throws(() => renderFrontmatter({ id: 't', title: 'T' }), /explicit status/);
  assert.throws(() => renderFrontmatter({ id: 't', status: 'current' }), /explicit status/);
  assert.deepEqual(STATUSES, ['active', 'draft', 'conflict', 'superseded']);
});

// ---- show rule drift test ----
// The desktop plugin's rule (fewzhun-brain-superengine, scripts/lib/search.mjs), copied for re-checking:
//   search.mjs:12  export const HIDDEN_STATUS = new Set(['superseded', 'draft', 'conflict']);
//   search.mjs:38  export const isHidden = (fm) => HIDDEN_STATUS.has(String(fm.status || '').toLowerCase()) || !!fm.superseded_by;
const CASES = {
  'status active': { status: 'active' },
  'no status': {},
  'status draft': { status: 'draft' },
  'status superseded': { status: 'superseded' },
  'has superseded_by': { status: 'active', superseded_by: 'newer-note' },
};
// Expected truth table, written out: [desktop, log, curated]
const TABLE = {
  'status active': [true, true, true],
  'no status': [true, true, false],
  'status draft': [false, false, false],
  'status superseded': [false, false, false],
  'has superseded_by': [false, false, false],
};

test('show rule drift: log equals desktop on all five cases; curated differs only on no status', () => {
  for (const [name, fm] of Object.entries(CASES)) {
    const [desk, log, cur] = TABLE[name];
    assert.equal(desktopVisible(fm), desk, `desktop ${name}`);
    assert.equal(isVisible(fm, 'log'), log, `log ${name}`);
    assert.equal(isVisible(fm, 'curated'), cur, `curated ${name}`);
    assert.equal(isVisible(fm, 'log'), desktopVisible(fm), `log matches desktop: ${name}`);
  }
  const differ = Object.keys(CASES).filter((n) => isVisible(CASES[n], 'curated') !== desktopVisible(CASES[n]));
  assert.deepEqual(differ, ['no status']);
});

test('show rule: conflict hidden in both; case and spaces ignored; empty superseded_by is unset; bad policy throws', () => {
  for (const p of ['curated', 'log']) assert.equal(isVisible({ status: 'conflict' }, p), false);
  assert.equal(isVisible({ status: ' Active ' }, 'curated'), true);
  assert.equal(isVisible({ status: 'DRAFT' }, 'log'), false);
  assert.equal(isVisible({ status: 'current' }, 'curated'), false);
  assert.equal(isVisible({ status: 'current' }, 'log'), true);
  for (const v of ['', 'null', '~', []]) assert.equal(isVisible({ status: 'active', superseded_by: v }, 'curated'), true);
  assert.throws(() => isVisible({}, 'open'), /unknown spoke policy/);
});

test('notANote and normalize', () => {
  assert.ok(notANote('AGENTS.md') && notANote('a/b/readme.md'));
  assert.ok(!notANote('a/agents-notes.md'));
  assert.equal(normalize('\uFEFFa\r\nb'), 'a\nb');
});

test('dates: ISO and MM.DD.YY, invalid days refused, source_date first', () => {
  assert.equal(parseDate('2026-11-17T10:00:00Z'), '2026-11-17');
  assert.equal(parseDate('12.01.26'), '2026-12-01');
  assert.equal(parseDate('2026-02-30'), null);
  assert.equal(parseDate(''), null);
  assert.equal(noteDate({ date: '2025-01-01', source_date: '2024-06-01' }), '2024-06-01');
  assert.equal(noteDate({ source_date: 'soon', date: '2025-01-01' }), '2025-01-01');
  assert.equal(noteDate({}), null);
});

test('decay: hub_rerank numbers; strict and decay "never" never fade; spoke decay field kept', () => {
  const today = '2026-12-01';
  assert.equal(RECENCY_FLOOR, 0.5);
  assert.equal(UNDATED_RW, 0.5);
  assert.equal(STALE_DAYS, 548);
  // fades: strict never; spoke "never" never; spoke true always; false/unset only for sot_policy decay
  assert.equal(fades({ sot_policy: 'strict' }, true), false);
  assert.equal(fades({ sot_policy: 'decay' }, 'never'), false);
  assert.equal(fades({}, true), true);
  assert.equal(fades({ sot_policy: 'blended' }, false), false);
  assert.equal(fades({ sot_policy: 'decay' }, false), true);
  assert.equal(fades({ sot_policy: 'decay' }, undefined), true);
  // no spoke decay setting: the spoke's policy decides (log fades, curated does not)
  assert.equal(fades({}, undefined, 'log'), true);
  assert.equal(fades({ sot_policy: 'blended' }, undefined, 'log'), true);
  assert.equal(fades({}, undefined, 'curated'), false);
  assert.equal(fades({ sot_policy: 'decay' }, undefined, 'curated'), true, 'sot_policy decay fades even in a curated spoke');
  assert.equal(fades({ sot_policy: 'strict' }, undefined, 'log'), false, 'strict never fades, even in a log spoke');
  // an explicit spoke decay overrides the policy default
  assert.equal(fades({}, false, 'log'), false);
  assert.equal(fades({}, 'never', 'log'), false);
  assert.equal(fades({}, true, 'curated'), true);
  assert.equal(recency({}, { spokePolicy: 'log', today }).weight, 0.75, 'undated in a log spoke: x0.75');
  assert.equal(recency({ source_date: '2024-01-01' }, { spokePolicy: 'log', today }).weight, 0.5);
  assert.equal(recency({ source_date: '2024-01-01' }, { spokePolicy: 'curated', today }).weight, 1);
  // dated: 0.5 + 0.5 * max(0, 1 - age/365)
  const half = recency({ source_date: '2026-06-03' }, { spokeDecay: true, today }); // 181 days
  assert.equal(half.age_days, 181);
  assert.ok(Math.abs(half.weight - (0.5 + 0.5 * (1 - 181 / 365))) < 1e-12);
  assert.equal(recency({ source_date: '2024-01-01' }, { spokeDecay: true, today }).weight, 0.5);
  assert.equal(recency({ source_date: '2024-01-01' }, { spokeDecay: true, today }).stale, true);
  assert.equal(recency({ source_date: '2025-12-01' }, { spokeDecay: true, today }).stale, false);
  assert.equal(recency({ source_date: '2027-01-01' }, { spokeDecay: true, today }).weight, 1);
  // undated: x0.75 when it fades; 1 when it does not
  assert.equal(recency({}, { spokeDecay: true, today }).weight, 0.75);
  assert.equal(recency({}, { spokeDecay: 'never', today }).weight, 1);
  // strict and "never" keep weight 1 however old
  assert.equal(recency({ source_date: '2020-01-01', sot_policy: 'strict' }, { spokeDecay: true, today }).weight, 1);
  assert.equal(recency({ source_date: '2020-01-01' }, { spokeDecay: 'never', today }).weight, 1);
});

test('writeFileAtomic writes, replaces, refuses a symlink target', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-core-'));
  try {
    const f = path.join(dir, 'sub', 'a.txt');
    writeFileAtomic(f, 'one');
    writeFileAtomic(f, 'two');
    assert.equal(fs.readFileSync(f, 'utf8'), 'two');
    assert.deepEqual(fs.readdirSync(path.dirname(f)), ['a.txt']);
    const victim = path.join(dir, 'victim');
    fs.writeFileSync(victim, 'unchanged');
    const link = path.join(dir, 'link');
    try { fs.symlinkSync(victim, link); } catch { return; } // Windows without the symlink privilege
    assert.throws(() => writeFileAtomic(link, 'bad'), /refusing symlink/);
    assert.equal(fs.readFileSync(victim, 'utf8'), 'unchanged');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
