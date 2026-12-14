// 0.2.3 task 1: drafting makes one note per subject. The 0.2.2 run's recorded model replies over the 3 bakery files
// (tests/fixtures/draft-granularity: 26 notes, "Rush order surcharge" from two files) are replayed offline: the run
// merges same-subject titles into one note, a draft on the subject of an active note replaces it (supersedes), and
// every point in points.json is still in a note. Only a live run proves the prompt itself cuts notes (the DoD's
// live Haiku run); this test guards the merge, duplicate and fact-check code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN, approvalsInstall } from './helpers.mjs';
import { buildSplit, draftFromMaterials, materialEstimate, mergeSameSubject, perFileWarning, sameSubject } from '../../core/draft.mjs';
import { checkConfig } from '../../core/config.mjs';
import { pending } from '../../core/approvals.mjs';
import { parseNote } from '../../core/notes.mjs';

const F = path.join(PLUGIN, 'tests', 'fixtures', 'draft-granularity');
const TODAY = '2026-12-12';
const REC = JSON.parse(fs.readFileSync(path.join(F, 'recorded-reply.json'), 'utf8')).replies;
const POINTS = JSON.parse(fs.readFileSync(path.join(F, 'points.json'), 'utf8')).points;
const materials = () => Object.keys(REC).map((name) => ({ name, text: fs.readFileSync(path.join(F, 'sources', name), 'utf8'), source: `material:${name.replace(/\.md$/, '').toLowerCase().replace(/ /g, '-')}@${TODAY}` }));
// The recorded reply for whichever source the prompt holds.
const replay = async (prompt) => ({ text: JSON.stringify(REC[Object.keys(REC).find((n) => prompt.includes(fs.readFileSync(path.join(F, 'sources', n), 'utf8').split('\n')[0]))]), cost: 0.001 });

test('sameSubject: every word of each title shares a stem with the other; numbers keep sizes apart', () => {
  assert.ok(sameSubject('Rush order surcharge', 'Rush orders surcharge'));
  assert.ok(sameSubject('Custom cake deposit', 'Deposit for custom cakes'), 'stop words do not count');
  assert.ok(!sameSubject('Custom cake deposit', 'Custom cake deposit refund policy'), 'a narrower subject is its own note');
  assert.ok(!sameSubject('Custom celebration cake price: 6 inch', 'Custom celebration cake price: 8 inch'));
  assert.ok(!sameSubject('', 'Anything'));
  const m = mergeSameSubject([{ title: 'Rush order surcharge', body: 'A', tags: ['x'], sources: ['s1'] }, { title: 'Hours', body: 'H' }, { title: 'rush order surcharge', body: 'B', tags: ['y'], sources: ['s2'] }]);
  assert.deepEqual(m.map((n) => [n.title, n.body, n.tags, n.sources, n.merged]), [['Rush order surcharge', 'A\n\nB', ['x', 'y'], ['s1', 's2'], 2], ['Hours', 'H', undefined, [], undefined]]);
});

test('the recorded 0.2.2 reply over the 3 bakery files: one note per subject, the duplicate merged and replacing the active note, every point kept', async () => {
  const s = approvalsInstall();
  try {
    // the owner already approved a rush-order note; the run's rush notes merge into one draft that replaces it
    s.put('70-Tips/rush-order-surcharge.md', '---\nid: rush-order-surcharge\ntype: fact\ntitle: Rush order surcharge\nstatus: active\n---\nRush orders cost more.\n');
    const r = await draftFromMaterials(s.cfg, materials(), { spoke: 'tips', yes: true, claude: replay, today: TODAY, ...s.opts });
    assert.deepEqual(r.failed, []);
    assert.equal(r.merged, 1, 'Rush order surcharge from Cake Pricing and Customer FAQ');
    const written = r.results.filter((x) => x.written);
    assert.equal(written.length, 25, `${r.results.filter((x) => !x.written).map((x) => x.refused || x.problems).join('; ')}`);
    const titles = written.map((x) => parseNote(x.text).fm.title);
    for (let i = 0; i < titles.length; i++) for (let j = i + 1; j < titles.length; j++) assert.ok(!sameSubject(titles[i], titles[j]), `${titles[i]} / ${titles[j]}`);
    const rush = written.filter((x) => /rush/i.test(parseNote(x.text).fm.title));
    assert.equal(rush.length, 1);
    const fm = parseNote(rush[0].text).fm;
    assert.equal(fm.supersedes, 'rush-order-surcharge', 'the same subject as an active note: it replaces that note (no new approval kind)');
    assert.deepEqual([...fm.sources].sort(), [`material:cake-pricing@${TODAY}`, `material:customer-faq@${TODAY}`]);
    assert.match(rush[0].text, /72[\s\S]*25%[\s\S]*schedule/, 'both files\' facts kept');
    assert.equal(titles.filter((t) => /celebration cake price/i.test(t)).length, 3, 'the 6, 8 and 10 inch prices stay three notes');
    const all = written.map((x) => x.text.toLowerCase());
    for (const p of POINTS) assert.ok(all.some((t) => p.must.every((w) => t.includes(w.toLowerCase()))), `point ${p.id} is in a note`);
    assert.deepEqual(r.numbers_lost, []);
    // the replacing draft is asked one by one (here first as an agent rule: the recorded reply typed it rule), never on the build
    const split = buildSplit(s.cfg, pending(s.cfg, s.opts).filter((d) => d.spoke === 'tips'));
    assert.ok(split.asked.some((a) => a.id === rush[0].id) && !split.build.some((d) => d.id === rush[0].id));
    const fact = buildSplit(s.cfg, [{ id: 'x', sha: 's', spoke: 'tips', text: rush[0].text.replace(/^type: rule$/m, 'type: fact') }]);
    assert.deepEqual(fact.asked, [{ id: 'x', why: 'it replaces rush-order-surcharge' }], 'the owner sees what it replaces');
    assert.equal(perFileWarning(pending(s.cfg, s.opts)), '', 'no file gave more than 12 notes');
  } finally { s.done(); }
});

test('A2.g: a folder\'s model calls run several at once (draft.parallel, default 4); writes follow the materials\' order whatever call ends first; a failed call is reported, never written', async () => {
  const s = approvalsInstall({}, { draft: { parallel: 3 } });
  try {
    let now = 0; let most = 0;
    const claude = async (prompt) => {
      now++; most = Math.max(most, now);
      const k = Number(/item (\d+)/.exec(prompt)[1]);
      await new Promise((r) => setTimeout(r, (7 - k) * 15)); // later items answer first
      now--;
      if (k === 2) throw new Error('rate limited');
      return { text: JSON.stringify({ notes: [{ title: `Subject ${['one', 'two', 'three', 'four', 'five', 'six', 'seven'][k]}`, type: 'fact', body: `Item ${k} fact.` }] }), cost: 0.01 };
    };
    const items = Array.from({ length: 7 }, (_, k) => ({ name: `f${k}.md`, text: `item ${k}`, source: `material:f${k}@${TODAY}` }));
    const r = await draftFromMaterials(s.cfg, items, { spoke: 'tips', yes: true, claude, today: TODAY, ...s.opts });
    assert.equal(most, 3, 'the owner setting draft.parallel caps the calls in flight');
    assert.deepEqual(r.failed, [{ name: 'f2.md', error: 'the model call failed (rate limited)' }]);
    assert.deepEqual(r.results.filter((x) => x.written).map((x) => x.id), ['subject-one', 'subject-two', 'subject-four', 'subject-five', 'subject-six', 'subject-seven'], 'in the materials\' order, nothing from f2');
    assert.equal(r.ok, false);
    assert.equal(Math.round(r.cost * 100), 6);
    // the default is 4 at once; parallel 1 runs them one by one
    now = 0; most = 0;
    const d = approvalsInstall();
    try {
      await draftFromMaterials(d.cfg, items.map((m) => ({ ...m, text: m.text.replace('item 2', 'item 3') })), { spoke: 'tips', yes: true, claude: async (p) => { now++; most = Math.max(most, now); await new Promise((r) => setTimeout(r, 20)); now--; return { text: '{"notes":[]}' }; }, ...d.opts });
      assert.equal(most, 4);
      now = 0; most = 0;
      await draftFromMaterials(d.cfg, items, { spoke: 'tips', yes: true, parallel: 1, claude: async () => { now++; most = Math.max(most, now); await new Promise((r) => setTimeout(r, 5)); now--; return { text: '{"notes":[]}' }; }, ...d.opts });
      assert.equal(most, 1);
      // estimate first: without yes nothing is called, and the estimate counts one call per material
      const est = await draftFromMaterials(d.cfg, items, { spoke: 'tips', claude: async () => { throw new Error('never'); }, ...d.opts });
      assert.deepEqual([est.estimate_only, est.estimate.calls, est.estimate.model], [true, 7, 'sonnet']);
    } finally { d.done(); }
  } finally { s.done(); }
});

test('premortem F8: running a folder again skips the files whose drafts still wait (no call, not priced) and holds a note on a waiting draft\'s subject', async () => {
  const s = approvalsInstall();
  try {
    const items = [{ name: 'a.md', text: 'a', source: `material:a@${TODAY}` }, { name: 'b.md', text: 'b', source: `material:b@${TODAY}` }];
    const asked = [];
    const claude = async (prompt) => {
      const k = /=== MATERIAL ===\n(\w)/.exec(prompt)[1];
      asked.push(k);
      if (k === 'b' && asked.filter((x) => x === 'b').length === 1) throw new Error('rate limited');
      return { text: JSON.stringify({ notes: k === 'a' ? [{ title: 'Brake pad price', type: 'fact', body: 'Pads cost 40.' }] : [{ title: 'Brake pads price', type: 'fact', body: 'Pads cost 40.' }, { title: 'Rotor price', type: 'fact', body: 'Rotors cost 90.' }] }) };
    };
    const one = await draftFromMaterials(s.cfg, items, { spoke: 'tips', yes: true, claude, today: TODAY, ...s.opts });
    assert.deepEqual([one.failed.map((f) => f.name), one.results.filter((x) => x.written).map((x) => x.id)], [['b.md'], ['brake-pad-price']]);
    // the next day, again over the folder: a.md is skipped (its draft waits), b.md is asked; its pad note is held
    const later = '2026-12-13';
    const again = items.map((m) => ({ ...m, source: m.source.replace(TODAY, later) }));
    const est = await draftFromMaterials(s.cfg, again, { spoke: 'tips', claude, ...s.opts });
    assert.deepEqual([est.estimate.calls, est.skipped], [1, [{ name: 'a.md', waiting: ['brake-pad-price'] }]], 'only b.md is priced');
    const two = await draftFromMaterials(s.cfg, again, { spoke: 'tips', yes: true, claude, today: later, ...s.opts });
    assert.deepEqual(asked, ['a', 'b', 'b'], 'a.md is not paid for twice');
    assert.deepEqual(two.held, [{ title: 'Brake pads price', like: 'brake-pad-price' }]);
    assert.deepEqual(two.results.filter((x) => x.written).map((x) => x.id), ['rotor-price'], 'no brake-pad-price-2');
    assert.ok(two.ok);
  } finally { s.done(); }
});

test('EGM S-I10 / S-I11: the reply cannot pick what a draft replaces or set its id; a content spoke never merges or replaces across sources', async () => {
  const s = approvalsInstall({}, { spokes: { tips: { folders: ['70-Tips'] }, cs: { folders: ['cs'], policy: 'curated', profile: 'content' } } });
  try {
    s.put('70-Tips/keep-me.md', '---\nid: keep-me\ntype: fact\ntitle: Keep me\nstatus: active\n---\nKeep.\n');
    const forged = async () => ({ text: JSON.stringify({ notes: [{ title: 'New pad note', type: 'fact', body: 'Pads.', supersedes: 'keep-me', id: 'chosen-id', fields: { status: 'active' } }] }) });
    const r = await draftFromMaterials(s.cfg, [{ name: 'x', text: 'x', source: `material:x@${TODAY}` }], { spoke: 'tips', yes: true, claude: forged, today: TODAY, ...s.opts });
    const fm = parseNote(r.results[0].text).fm;
    assert.deepEqual([r.results[0].id, fm.supersedes, fm.status], ['new-pad-note', undefined, 'draft']);
    const distill = (title) => async () => ({ text: JSON.stringify({ notes: [{ title, type: 'distill', body: '## Claims\nHooks win.' }] }) });
    s.put('cs/hook-tactics.md', `---\nid: hook-tactics\ntype: distill\ntitle: Hook tactics\nstatus: active\nsources: ["material:video-one@${TODAY}"]\n---\n## Claims\nOne.\n`);
    const other = await draftFromMaterials(s.cfg, [{ name: 'v2', text: 'two', source: `material:video-two@${TODAY}` }, { name: 'v3', text: 'three', source: `material:video-three@${TODAY}` }],
      { spoke: 'cs', yes: true, claude: distill('Hook tactics'), today: TODAY, ...s.opts });
    assert.deepEqual([other.merged, other.results.filter((x) => x.written).length], [0, 2], 'two videos, two notes');
    assert.ok(other.results.every((x) => parseNote(x.text).fm.supersedes === undefined), 'another video never replaces video one\'s note');
  } finally { s.done(); }
});

test('premortem F10: a 100-source estimate covers what the 12.09.26 runs were charged (Sonnet high $8.13, Haiku $0.44) without padding far past it', () => {
  const texts = Array.from({ length: 100 }, () => 'x'.repeat(18100)); // the 100 A1 sources, about 1.81 million characters
  const cfg = (model) => checkConfig({ spokes: { cs: { folders: ['cs'] } }, draft: { model } }, { mode: 'local', workspace: F });
  for (const [model, actual] of [['sonnet', 8.13], ['haiku', 0.44]]) {
    const est = materialEstimate(cfg(model), texts);
    assert.ok(est.calibrated_usd >= actual && est.calibrated_usd <= actual * 1.2, `${model}: $${est.calibrated_usd} for $${actual}`);
  }
});

test('every fact checked against the source (advice), more than 12 notes from one file warns on the run and the build card, a failed call writes nothing', async () => {
  const s = approvalsInstall();
  try {
    const words = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet', 'kilo', 'lima', 'mike'];
    const notes = words.map((w) => ({ title: `Price ${w}`, type: 'fact', body: `The ${w} item costs $5.` }));
    notes[0].body = 'The alpha item costs $9.';
    const claude = async (prompt) => {
      if (prompt.includes('down')) throw new Error('model down');
      return { text: JSON.stringify({ notes }) };
    };
    const r = await draftFromMaterials(s.cfg, [{ name: 'big.md', text: 'Every point costs $5.', source: `material:big@${TODAY}` }, { name: 'down.md', text: 'down', source: `material:down@${TODAY}` }],
      { spoke: 'tips', yes: true, claude, today: TODAY, ...s.opts });
    assert.deepEqual(r.failed, [{ name: 'down.md', error: 'the model call failed (model down)' }]);
    assert.equal(r.ok, false, 'a failed call fails the run');
    assert.equal(r.results.filter((x) => x.written).length, 13, 'the other file\'s notes are written; nothing from the failed one');
    assert.deepEqual(r.numbers_added, ['9']);
    assert.match(r.advice.join('\n'), /numbers in a draft that the material does not hold \(check them against the source\): 9/);
    assert.match(r.advice.join('\n'), /more than 12 notes from one file \(big\.md: 13\)/);
    assert.match(perFileWarning(pending(s.cfg, s.opts)), /^Warning: more than 12 notes from one file \(material:big@2026-12-12: 13\); check that no subject was split\.$/);
    // the prompt asks for one note per subject (non-content spoke) and keeps the no-questions rule
    let seen = '';
    await draftFromMaterials(s.cfg, [{ name: 'x', text: 'y', source: 'material:x@2026-12-12' }], { spoke: 'tips', yes: true, claude: async (p) => { seen = p; return { text: '{"notes":[]}' }; }, ...s.opts });
    assert.match(seen, /One note per subject: merge every point about the same subject into one note/);
    assert.match(seen, /Keep every fact, number and condition the material gives, as written; add nothing it does not say/);
    assert.match(seen, /No questions/);
  } finally { s.done(); }
});
