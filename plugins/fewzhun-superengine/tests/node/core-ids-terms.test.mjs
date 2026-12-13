// core/ids.mjs + core/terms.mjs: stable ids (unique, never reused, kept on rename) and the controlled
// vocabulary (term cards, whole-token matching, canonical tags, idempotent inline labels).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { slug, uniqueId, idFromTitle, isValidId, renameNote, ID_MAX } from '../../core/ids.mjs';
import { readTerms, writeTerms, termProblems, termsIn, canonicalTags, labelLine, tagsFor, MAX_TAGS } from '../../core/terms.mjs';
import { parseNote } from '../../core/notes.mjs';

test('slug: ASCII, lowercase, hyphens, at most 60, never empty', () => {
  assert.equal(slug('Crème Brûlée: How-To!'), 'creme-brulee-how-to');
  assert.equal(slug('  --  '), 'note');
  const long = slug('word '.repeat(40));
  assert.ok(long.length <= ID_MAX && !long.endsWith('-'));
  assert.ok(isValidId(slug('Ünïcode & symbols ★ 2026')));
});

test('ids: unique with -2, -3; archived ids are never reused; suffix fits in 60', () => {
  const taken = new Set(['oil-change', 'oil-change-2']);
  assert.equal(idFromTitle('Oil change', new Set()), 'oil-change');
  assert.equal(idFromTitle('Oil change', taken), 'oil-change-3');
  // an id that only lives in _archive/ still counts as taken
  const archived = new Set(['tire-rotation']);
  assert.equal(idFromTitle('Tire rotation', archived), 'tire-rotation-2');
  const base = 'a'.repeat(60);
  const id = uniqueId(base, new Set([base]));
  assert.equal(id, `${'a'.repeat(58)}-2`);
  assert.ok(isValidId(id));
  assert.throws(() => uniqueId('Not Valid', new Set()), /not a valid id/);
  assert.equal(isValidId('a'.repeat(61)), false);
  assert.equal(isValidId('double--hyphen'), false);
});

test('rename keeps the id and moves the old title into aliases once; CRLF kept', () => {
  const src = '---\r\nid: oil-change\r\ntitle: Oil change\r\nstatus: active\r\naliases: [lube job]\r\n---\r\nBody\r\n';
  const out = renameNote(src, 'Engine oil change');
  const fm = parseNote(out).fm;
  assert.equal(fm.id, 'oil-change');
  assert.equal(fm.title, 'Engine oil change');
  assert.deepEqual(fm.aliases, ['lube job', 'Oil change']);
  assert.ok(!/[^\r]\n/.test(out));
  // renaming back does not add the alias twice
  const back = parseNote(renameNote(renameNote(out, 'Oil change'), 'Engine oil change')).fm;
  assert.deepEqual(back.aliases, ['lube job', 'Oil change', 'Engine oil change']);
  // no aliases field yet: one is added after title/status in FM_ORDER position
  const noAl = renameNote('---\nid: x\ntitle: Old\nstatus: draft\n---\n', 'New');
  assert.equal(noAl, '---\nid: x\ntitle: New\nstatus: draft\naliases: [Old]\n---\n');
  assert.equal(renameNote(src, 'Oil change'), src);
  assert.throws(() => renameNote('---\ntitle: T\n---\n', 'U'), /valid id/);
  assert.throws(() => renameNote(src, '  '), /empty/);
});

const TERMS = [
  { id: 'oil', term: 'oil', aliases: ['motor oil'], category: 'fluid' },
  { id: 'time_under_tension', term: 'time under tension', aliases: ['TUT'], category: 'method' },
  { id: 'cafe', term: 'café', aliases: [], category: 'place' },
];

test('termsIn: whole tokens only ("oil" never matches "boil"), aliases, Unicode, case', () => {
  assert.deepEqual(termsIn('Bring water to a boil.', TERMS), []);
  assert.deepEqual(termsIn('Toil and oily rags', TERMS), []);
  assert.deepEqual(termsIn('Check the oil level.', TERMS), ['oil']);
  assert.deepEqual(termsIn('MOTOR OIL spec', TERMS), ['oil']);
  assert.deepEqual(termsIn('Slow reps raise TUT.', TERMS), ['time_under_tension']);
  assert.deepEqual(termsIn('Time under tension, then oil.', TERMS), ['oil', 'time_under_tension']);
  assert.deepEqual(termsIn('Meet at the café', TERMS), ['cafe']);
  assert.deepEqual(termsIn('Meet at the cafés', TERMS), []);
  assert.deepEqual(termsIn('oil', TERMS), ['oil']);
});

test('canonicalTags: ids, terms and aliases map to the term id; unknown ones are reported', () => {
  assert.deepEqual(canonicalTags(['Oil', 'TUT', 'motor oil', 'cafe', 'nope'], TERMS), { tags: ['oil', 'time_under_tension', 'cafe'], unknown: ['nope'] });
});

test('labelLine: prefixes [term-id] after markers, idempotent, never doubles a label', () => {
  assert.equal(labelLine('Check the oil.', ['oil']), '[oil] Check the oil.');
  assert.equal(labelLine('[oil] Check the oil.', ['oil']), '[oil] Check the oil.');
  assert.equal(labelLine('[oil] Check the oil.', ['oil', 'cafe']), '[oil][cafe] Check the oil.');
  const once = labelLine('  - Slow reps.', ['time_under_tension', 'time_under_tension']);
  assert.equal(once, '  - [time_under_tension] Slow reps.');
  assert.equal(labelLine(once, ['time_under_tension']), once);
  assert.equal(labelLine('## Oil', ['oil']), '## [oil] Oil');
  assert.equal(labelLine('> 1. Step\r', ['oil']), '> 1. [oil] Step\r');
  assert.equal(labelLine('- [ ] buy oil', ['oil']), '- [ ] [oil] buy oil');
  assert.equal(labelLine('[x](https://github.com) link', ['oil']), '[oil] [x](https://github.com) link');
  assert.equal(labelLine('', ['oil']), '');
  assert.equal(labelLine('   ', ['oil']), '   ');
  assert.equal(labelLine('text', []), 'text');
  assert.throws(() => labelLine('text', ['Bad Id']), /not a term id/);
});

test('terms file: missing = empty, atomic write round-trips, broken file is an error never emptied', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-terms-'));
  try {
    const f = path.join(dir, 'terms.json');
    assert.deepEqual(readTerms(f), { version: 1, terms: [] });
    writeTerms(f, { terms: TERMS });
    assert.deepEqual(readTerms(f), { version: 1, terms: TERMS });
    assert.deepEqual(fs.readdirSync(dir), ['terms.json']);
    fs.writeFileSync(f, '{ broken');
    assert.throws(() => readTerms(f), /not valid JSON/);
    assert.equal(fs.readFileSync(f, 'utf8'), '{ broken');
    assert.throws(() => writeTerms(f, { terms: [{ id: 'oil', term: 'oil' }, { id: 'oil', term: 'lube' }] }), /duplicate id/);
    assert.equal(fs.readFileSync(f, 'utf8'), '{ broken');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('termProblems: bad ids, missing term, a word naming two terms', () => {
  assert.deepEqual(termProblems({ terms: TERMS }), []);
  assert.deepEqual(termProblems([]), ['terms file must be an object with a "terms" list']);
  const p = termProblems({ terms: [{ id: 'Oil', term: '' }, { id: 'a', term: 'x', aliases: 'y' }, { id: 'b', term: 'X' }] });
  assert.equal(p.length, 4);
  assert.match(p.join('\n'), /id must be/);
  assert.match(p.join('\n'), /term is missing/);
  assert.match(p.join('\n'), /aliases must be a list/);
  assert.match(p.join('\n'), /'x' already names term 'a'/);
});

test('tagsFor: existing tags canonicalized + whole-token terms from title and body; unknown tags left out', () => {
  const terms = [
    { id: 'oil-change', term: 'oil change', aliases: ['lube job'] },
    { id: 'oil', term: 'oil' },
    { id: 'brake', term: 'brake', aliases: ['brakes'] },
    { id: 'tire', term: 'tire' },
  ];
  const note = parseNote('---\ntitle: Brakes first\ntags: [Lube Job, misc]\n---\nBoil the water. Rotate the tires later.\n');
  // "Lube Job" -> oil-change (existing, first); "Brakes" in the title -> brake; "boil" and "tires"
  // are not whole tokens of "oil" or "tire"; "misc" is not a term id
  assert.deepEqual(tagsFor(note, terms), ['oil-change', 'brake']);
  assert.deepEqual(tagsFor(parseNote('---\ntags: "brake, tire"\n---\nAn oil leak.\n'), terms), ['brake', 'tire', 'oil']);
  assert.deepEqual(tagsFor(parseNote('no frontmatter, no terms here'), terms), []);
  // the title and body never run together into one token
  assert.deepEqual(tagsFor({ fm: { title: 'brake' }, body: 'tire' }, terms), ['brake', 'tire']);
  assert.deepEqual(tagsFor({ fm: { title: 'bra' }, body: 'ke' }, terms), []);
});

test('tagsFor cap (0.2.3 A2.b): a note matching 20 terms gets at most 8 tags, existing tags first, then the terms found most often', () => {
  const terms = Array.from({ length: 20 }, (_, i) => ({ id: `t${i}`, term: `word${i}` }));
  const body = terms.map((t) => t.term).join(' ') + ' word19 word19 word19 word18 word18 word17';
  const tags = tagsFor({ fm: { title: '', tags: ['t3'] }, body }, terms);
  assert.equal(MAX_TAGS, 8);
  assert.deepEqual(tags, ['t3', 't19', 't18', 't17', 't0', 't1', 't2', 't4'], 'existing t3 first; t19 (4x), t18 (3x), t17 (2x); then vocabulary order');
  // twin: under the cap nothing is cut; a person's own tags past the cap are kept, and none is added
  assert.deepEqual(tagsFor({ fm: {}, body: 'word1 word2' }, terms), ['t1', 't2']);
  const many = terms.slice(0, 10).map((t) => t.id);
  assert.deepEqual(tagsFor({ fm: { tags: many }, body }, terms), many);
});
