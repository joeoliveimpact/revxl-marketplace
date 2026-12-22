// 0.2.1 client walk, bugs 6, 8 and 9 (0.2.2 plan tasks 6, 8, 9):
// - 6: an unrelated question found two notes above the relevance floor. The engine scores below are
//   the real pinned engine's, measured on the walk's two notes; the fix needs a shared word stem too.
// - 8: the label price shows only the final price (the plain one rounded to "$0").
// - 9: every skill's failure report names the version plugin.json ships.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkConfig } from '../../core/config.mjs';
import { createSearch, sharesStem, tokens } from '../../core/search.mjs';
import { inventory } from '../../core/label.mjs';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function brain() {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-walk6-'));
  const put = (id, title, body) => {
    fs.mkdirSync(path.join(ws, 'detailing-tips'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'detailing-tips', `${id}.md`), `---\nid: ${id}\ntype: rule\ntitle: ${title}\nstatus: active\n---\n${body}\n`);
  };
  put('never-wash-in-direct-sun', 'Never wash in direct sun', 'Never wash in direct sun; soap dries and spots.');
  put('rinse-wheels-first', 'Rinse wheels first', "Always rinse wheels first so brake dust doesn't splash onto clean paint.");
  const cfg = checkConfig({ spokes: { 'detailing-tips': { folders: ['detailing-tips'], policy: 'curated' } } }, { mode: 'local', workspace: ws });
  return { cfg, done: () => fs.rmSync(ws, { recursive: true, force: true }) };
}
// The real engine's answer to "what should I do before polishing" over the two notes (12.04.26), meaning scores
// shifted +0.03 in 0.2.3 so they sit above the 0.85 floor as they sat above 0.82 (these tests are about the stem rule).
const SUN = { path: 'detailing-tips/never-wash-in-direct-sun.md', score: 0.995, scores: { semantic: 0.8581, bm25: 0.000002, fuzzy_title: 1e-9 } };
const WHEELS = { path: 'detailing-tips/rinse-wheels-first.md', score: 0.848, scores: { semantic: 0.8847, bm25: 0.000001, fuzzy_title: null } };
const engine = () => [SUN, WHEELS];

test('bug 6: "what should I do before polishing" over the sun and wheels notes finds no match', async () => {
  const b = brain();
  try {
    const r = await createSearch(b.cfg, { engine }).search('what should I do before polishing');
    assert.deepEqual([r.ok, r.hits.length, r.text], [true, 0, 'Nothing in the brain matches that.']);
  } finally { b.done(); }
});

test('bug 6: a question that shares a word stem with a note above the floor still finds it; floor null turns the check off', async () => {
  const b = brain();
  try {
    const { search } = createSearch(b.cfg, { engine });
    assert.deepEqual((await search('when should I avoid washing')).hits.map((h) => h.id), ['never-wash-in-direct-sun'], 'washing ~ wash');
    assert.deepEqual((await search('brake dust on the paint')).hits.map((h) => h.id), ['rinse-wheels-first']);
    assert.deepEqual((await search(['before polishing', 'rinsing order'])).hits.map((h) => h.id), ['rinse-wheels-first'], 'any query of several counts');
    const off = createSearch({ ...b.cfg, search: { floor: null } }, { engine });
    assert.equal((await off.search('what should I do before polishing')).hits.length, 2);
  } finally { b.done(); }
});

test('bug 6: word stems: words share a base after one inflection is taken off (FEWZHUN-109)', () => {
  const yes = [['polishing', 'polish'], ['stop', 'stopping'], ['car', 'cars'], ['tires', 'tire'], ['braking', 'brake'],
    ['plan', 'plans'], ['plan', 'planned'], ['plan', 'planning'], ['study', 'studies'], ['try', 'tried'], ['rinse', 'rinsing'],
    ['use', 'using'], ['box', 'boxes'], ['wash', 'washes']];
  const no = [['reach', 're'], ['my', 'myths'], ['polishing', 'paint'], ['ai', 'aim'], ['plan', 'plants'], ['plan', 'plane'], ['seed', 'see']];
  for (const [q, t] of yes) { assert.ok(sharesStem([q], t), `${q} ~ ${t}`); assert.ok(sharesStem([t], q), `${t} ~ ${q}`); }
  for (const [q, t] of no) { assert.ok(!sharesStem([q], t), `${q} !~ ${t}`); assert.ok(!sharesStem([t], q), `${t} !~ ${q}`); }
});

test('word stems: related word forms match again, plan still does not find plants (0.2.4 premortem 3)', () => {
  const yes = [['deliver', 'delivery'], ['delivered', 'delivery'], ['cancel', 'cancellation'], ['cancelling', 'cancellation'],
    ['refund', 'refundable'], ['clean', 'cleaner'], ['cleaning', 'cleaner'], ['reserve', 'reservation'], ['appoint', 'appointment'],
    ['baker', 'bakery'], ['agree', 'agreed'], ['guarantee', 'guaranteed'], ['allergy', 'allergic'], ['polish', 'polisher'], ['quick', 'quickly']];
  const no = [['plan', 'plants'], ['plan', 'plane'], ['plan', 'planet'], ['plans', 'plants'], ['planning', 'plants'], ['seed', 'see'],
    ['ai', 'aim'], ['cake', 'cakewalk'], ['under', 'undo'], ['price', 'prince'], ['wash', 'washer']];
  for (const [q, t] of yes) { assert.ok(sharesStem([q], t), `${q} ~ ${t}`); assert.ok(sharesStem([t], q), `${t} ~ ${q}`); }
  for (const [q, t] of no) { assert.ok(!sharesStem([q], t), `${q} !~ ${t}`); assert.ok(!sharesStem([t], q), `${t} !~ ${q}`); }
});

test('floor set: every on-topic question, asked alone, shares a word stem with its note (0.2.4 premortem 3)', () => {
  const f = JSON.parse(fs.readFileSync(path.join(PLUGIN, 'tests', 'fixtures', 'floor-set.json'), 'utf8'));
  for (const t of f.on_topic) for (const q of t.q) assert.ok(sharesStem(tokens(q), f.notes[t.note].join(' ')), `"${q}" shares no word stem with ${t.note}`);
});

test('bug 8: the label price shows only the final price', () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-walk8-data-'));
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-walk8-ws-'));
  try {
    fs.mkdirSync(path.join(ws, '70-Tips'));
    fs.writeFileSync(path.join(ws, '70-Tips', 'a.md'), '---\nstatus: active\n---\nBrake pads wear.\n');
    const cfg = checkConfig({ spokes: { tips: { folders: ['70-Tips'] } } }, { mode: 'local', workspace: ws });
    const inv = inventory(cfg, 'tips', { env: { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data }, home: data });
    assert.match(inv.text, /Estimated cost about \$[\d.]+\. /);
    assert.doesNotMatch(inv.text, /plain estimate|padded/);
  } finally { fs.rmSync(data, { recursive: true, force: true }); fs.rmSync(ws, { recursive: true, force: true }); }
});

test('bug 9: every skill\'s --plugin-version, and the failure-report template\'s, equals plugin.json\'s version', () => {
  const { version } = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8'));
  const skills = fs.readdirSync(path.join(PLUGIN, 'skills'));
  assert.equal(skills.length, 6);
  for (const s of [...skills.map((x) => path.join('skills', x, 'SKILL.md')), path.join('references', 'failure-report.md')]) {
    const found = [...fs.readFileSync(path.join(PLUGIN, s), 'utf8').matchAll(/--plugin-version (\S+)/g)].map((m) => m[1]);
    assert.ok(found.length, `${s}: no --plugin-version`);
    for (const v of found) assert.equal(v, version, `${s}: --plugin-version ${v} != plugin.json ${version}`);
  }
});
