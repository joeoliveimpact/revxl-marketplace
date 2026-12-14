// core/search.mjs with a FAKE engine (a function returning hits; no model is downloaded): the
// per-spoke show rule, AGENTS/README never notes, the reader allow-list, cited lines, fading in a
// log spoke, deterministic ties, the widening window, read(). Plus one optional real-engine run
// (FEWZHUN_REAL_ENGINE=1) for Windows and WSL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkConfig } from '../../core/config.mjs';
import { createSearch, allowedSpokes, citeLines, tokens, DEFAULT_FLOOR, SPOKES_AT_ONCE, settleAll } from '../../core/search.mjs';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TODAY = '2026-12-01';

function workspace(spokes, readers) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-search-'));
  const cfg = checkConfig({ spokes, ...(readers ? { readers } : {}) }, { mode: 'local', workspace: ws });
  const put = (rel, fm, body = 'zebra crossing notes', { crlf = false } = {}) => {
    const f = path.join(ws, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    let t = fm ? `---\n${Object.entries(fm).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n${body}\n` : `${body}\n`;
    if (crlf) t = t.replace(/\n/g, '\r\n');
    fs.writeFileSync(f, t);
  };
  return { ws, cfg, put, done: () => fs.rmSync(ws, { recursive: true, force: true }) };
}
// Every .md under the spoke's folders, best score first in the order given (score = list position).
const fakeEngine = (lists, calls = []) => (spoke, q, o) => {
  calls.push({ spoke, q, ...o });
  const hits = (lists[spoke] || []).map((p, i) => (typeof p === 'string' ? { path: p, score: 1 - i * 0.01 } : p));
  return hits.slice(0, o.limit);
};
const paths = (r) => r.hits.map((h) => h.path);

test('curated spoke: only active notes; drafts, superseded, conflict, no status and superseded_by never return', async () => {
  const w = workspace({ rules: { folders: ['10-Rules'] } });
  try {
    const files = {
      'active.md': { status: 'active' }, 'draft.md': { status: 'draft' }, 'superseded.md': { status: 'superseded' },
      'conflict.md': { status: 'conflict' }, 'nostatus.md': { title: 'no status' }, 'moved.md': { status: 'active', superseded_by: 'active' },
      'loud.md': { status: ' ACTIVE ' }, 'plain.md': null,
    };
    for (const [f, fm] of Object.entries(files)) w.put(`10-Rules/${f}`, fm);
    w.put('10-Rules/AGENTS.md', { status: 'active' });
    w.put('10-Rules/sub/README.md', { status: 'active' });
    const lists = { rules: [...Object.keys(files).map((f) => `10-Rules/${f}`), '10-Rules/AGENTS.md', '10-Rules/sub/README.md'] };
    const { search } = createSearch(w.cfg, { engine: fakeEngine(lists), today: TODAY });
    const r = await search('zebra', { limit: 20 });
    assert.equal(r.ok, true);
    assert.deepEqual(paths(r).sort(), ['10-Rules/active.md', '10-Rules/loud.md']);
  } finally { w.done(); }
});

test('log spoke: hides only draft, conflict, superseded (and superseded_by); no status and other statuses show', async () => {
  const w = workspace({ journal: { folders: ['90-Daily'] } });
  try {
    assert.equal(w.cfg.spokes.journal.policy, 'log');
    const files = {
      'active.md': { status: 'active' }, 'draft.md': { status: 'draft' }, 'superseded.md': { status: 'superseded' },
      'conflict.md': { status: 'Conflict' }, 'nostatus.md': { title: 'x' }, 'moved.md': { superseded_by: 'b' }, 'current.md': { status: 'current' },
      'plain.md': null,
    };
    for (const [f, fm] of Object.entries(files)) w.put(`90-Daily/${f}`, fm);
    w.put('90-Daily/README.md', { title: 'readme' });
    const { search } = createSearch(w.cfg, { engine: fakeEngine({ journal: [...Object.keys(files).map((f) => `90-Daily/${f}`), '90-Daily/README.md'] }), today: TODAY });
    const r = await search('zebra', { limit: 20 });
    assert.deepEqual(paths(r).sort(), ['90-Daily/active.md', '90-Daily/current.md', '90-Daily/nostatus.md', '90-Daily/plain.md']);
  } finally { w.done(); }
});

test('hits outside the spoke, the vault, or in dot folders are dropped; a whole-workspace spoke ("") works', async () => {
  const w = workspace({ tips: { folders: ['70-Tips'] }, all: { folders: [''] } });
  try {
    w.put('70-Tips/a.md', { status: 'active' });
    w.put('20-Facts/b.md', { status: 'active' });
    w.put('.claude/c.md', { status: 'active' });
    const evil = ['20-Facts/b.md', '../outside.md', path.join(w.ws, '70-Tips', 'a.md'), '.claude/c.md', '70-Tips/../20-Facts/b.md', '70-Tips/a.txt'];
    const { search } = createSearch(w.cfg, { engine: fakeEngine({ tips: ['70-Tips/a.md', ...evil], all: ['70-Tips\\a.md', '20-Facts/b.md', '.claude/c.md'] }), today: TODAY });
    assert.deepEqual(paths(await search('zebra', { spokes: ['tips'] })), ['70-Tips/a.md']);
    assert.deepEqual(paths(await search('zebra', { spokes: ['all'] })), ['70-Tips/a.md', '20-Facts/b.md']);
  } finally { w.done(); }
});

test('reader allow-list: readers map and spoke readers both grant; unknown readers and other spokes are refused', async () => {
  const w = workspace(
    { tips: { folders: ['70-Tips'] }, rules: { folders: ['10-Rules'] }, journal: { folders: ['90-Daily'], readers: ['ops'] } },
    { bot: { spokes: ['tips'] }, ops: { spokes: ['rules'] } },
  );
  try {
    w.put('70-Tips/t.md', { status: 'active' });
    w.put('10-Rules/r.md', { status: 'active' });
    w.put('90-Daily/d.md', {});
    const { search, read } = createSearch(w.cfg, { engine: fakeEngine({ tips: ['70-Tips/t.md'], rules: ['10-Rules/r.md'], journal: ['90-Daily/d.md'] }), today: TODAY });
    assert.deepEqual(allowedSpokes(w.cfg, 'bot'), ['tips']);
    assert.deepEqual(allowedSpokes(w.cfg, 'ops'), ['rules', 'journal']);
    assert.deepEqual(allowedSpokes(w.cfg, 'nobody'), []);
    assert.deepEqual(allowedSpokes(w.cfg), ['tips', 'rules', 'journal'], 'local mode with no reader: every spoke');
    assert.deepEqual(paths(await search('zebra', { reader: 'bot' })), ['70-Tips/t.md']);
    assert.deepEqual(paths(await search('zebra', { reader: 'ops' })).sort(), ['10-Rules/r.md', '90-Daily/d.md']);
    const denied = await search('zebra', { reader: 'bot', spokes: ['tips', 'rules'] });
    assert.deepEqual([denied.ok, denied.code, denied.error], [false, 'not_allowed', 'spoke not allowed: rules']);
    assert.equal((await search('zebra', { reader: 'nobody' })).code, 'not_allowed');
    assert.deepEqual(paths(await search('zebra')).sort(), ['10-Rules/r.md', '70-Tips/t.md', '90-Daily/d.md']);
    // read: same allow-list; missing and not allowed look the same
    assert.equal(read('10-Rules/r.md', { reader: 'ops' }).ok, true);
    assert.deepEqual(read('10-Rules/r.md', { reader: 'bot' }), { ok: false, error: 'no such note' });
    assert.deepEqual(read('10-Rules/none.md', { reader: 'ops' }), { ok: false, error: 'no such note' });
    // a server always needs a reader
    const server = { mode: 'server', spokes: w.cfg.spokes, readers: w.cfg.readers };
    assert.throws(() => allowedSpokes(server), /a reader is required on a server/);
    const s = createSearch(server, { engine: fakeEngine({}) });
    assert.equal((await s.search('zebra')).code, 'not_allowed');
    assert.equal(s.read('10-Rules/r.md').ok, false);
  } finally { w.done(); }
});

test('cited lines: path + line numbers of the matching lines, LF and CRLF alike; no match = first body line', async () => {
  const w = workspace({ tips: { folders: ['70-Tips'] } });
  try {
    const body = 'first line\nthe zebra crossing\n\nanother Zebra here\nnothing';
    w.put('70-Tips/lf.md', { id: 'lf', status: 'active' }, body);
    w.put('70-Tips/crlf.md', { id: 'crlf', status: 'active' }, body, { crlf: true });
    const { search } = createSearch(w.cfg, { engine: fakeEngine({ tips: ['70-Tips/lf.md', '70-Tips/crlf.md'] }), today: TODAY });
    const r = await search('zebra');
    for (const h of r.hits) {
      assert.deepEqual(h.lines, [{ line: 6, text: 'the zebra crossing' }, { line: 8, text: 'another Zebra here' }], h.path);
    }
    assert.match(r.text, /\[lf\] lf \(tips: 70-Tips\/lf\.md\)\n {2}L6 the zebra crossing/);
    assert.deepEqual(citeLines('plain body\nsecond', tokens('nothing matches')), [{ line: 1, text: 'plain body' }]);
    assert.deepEqual(tokens('The Zebra, a zebra 2026!'), ['zebra', 'zebra']);
  } finally { w.done(); }
});

test('ordering: ties break by path whatever the engine order; spokes merge by rank then request order; same answer twice', async () => {
  const w = workspace({ a: { folders: ['A'], decay: 'never' }, b: { folders: ['B'], decay: 'never' } });
  try {
    for (const f of ['A/z.md', 'A/m.md', 'A/b.md', 'B/y.md', 'B/c.md']) w.put(f, { status: 'active' });
    const same = (ps) => ps.map((p) => ({ path: p, score: 0.5 }));
    const engine = fakeEngine({ a: same(['A/z.md', 'A/m.md', 'A/b.md']), b: same(['B/y.md', 'B/c.md']) });
    const { search } = createSearch(w.cfg, { engine, today: TODAY });
    const one = await search('zebra', { limit: 10 });
    assert.deepEqual(paths(one), ['A/b.md', 'B/c.md', 'A/m.md', 'B/y.md', 'A/z.md']);
    const two = await search('zebra', { limit: 10, spokes: ['b', 'a'] });
    assert.deepEqual(paths(two), ['B/c.md', 'A/b.md', 'B/y.md', 'A/m.md', 'A/z.md']);
    assert.deepEqual(await search('zebra', { limit: 10 }), one);
    assert.deepEqual(paths(await search('zebra', { limit: 2 })), ['A/b.md', 'B/c.md']);
  } finally { w.done(); }
});

test('fading: a log spoke with no decay setting fades old notes (x0.5 floor, undated x0.75); a curated one does not', async () => {
  const w = workspace({ journal: { folders: ['90-Daily'] }, rules: { folders: ['10-Rules'] } });
  try {
    w.put('90-Daily/old.md', { source_date: '2024-01-01' });
    w.put('90-Daily/new.md', { source_date: '2026-11-30' });
    w.put('90-Daily/undated.md', {});
    w.put('10-Rules/old.md', { status: 'active', source_date: '2020-01-01' });
    const lists = { journal: [{ path: '90-Daily/old.md', score: 1 }, { path: '90-Daily/undated.md', score: 0.9 }, { path: '90-Daily/new.md', score: 0.6 }], rules: [{ path: '10-Rules/old.md', score: 1 }] };
    const { search } = createSearch(w.cfg, { engine: fakeEngine(lists), today: TODAY });
    const j = await search('zebra', { spokes: ['journal'] });
    assert.deepEqual(paths(j), ['90-Daily/undated.md', '90-Daily/new.md', '90-Daily/old.md']);
    assert.deepEqual(j.hits.map((h) => h.weight), [0.75, j.hits[1].weight, 0.5]);
    assert.equal(j.hits[2].stale, true);
    assert.equal((await search('zebra', { spokes: ['rules'] })).hits[0].weight, 1);
  } finally { w.done(); }
});

test('a full engine window eaten by hidden notes is asked again 4x wider; bad queries and failed spokes are reported', async () => {
  const w = workspace({ rules: { folders: ['10-Rules'] }, tips: { folders: ['70-Tips'] } });
  try {
    for (let i = 0; i < 30; i++) w.put(`10-Rules/d${String(i).padStart(2, '0')}.md`, { status: 'draft' });
    w.put('10-Rules/ok.md', { status: 'active' });
    const list = [...Array.from({ length: 30 }, (_, i) => `10-Rules/d${String(i).padStart(2, '0')}.md`), '10-Rules/ok.md'];
    const calls = [];
    const failing = (spoke, q, o) => { if (spoke === 'tips') throw new Error('engine down'); return fakeEngine({ rules: list }, calls)(spoke, q, o); };
    const { search } = createSearch(w.cfg, { engine: failing, today: TODAY });
    const r = await search('zebra', { spokes: ['rules'], limit: 1 });
    assert.deepEqual(paths(r), ['10-Rules/ok.md']);
    assert.deepEqual(calls.map((c) => c.limit), [24, 96]);
    const both = await search('zebra');
    assert.deepEqual([both.ok, both.failed], [true, { tips: 'engine down' }]);
    const none = await search('zebra', { spokes: ['tips'] });
    assert.equal(none.ok, false);
    for (const q of ['', '   ', '-rf', 'x'.repeat(501)]) assert.equal((await search(q)).code, 'bad_query', JSON.stringify(q.slice(0, 5)));
  } finally { w.done(); }
});

test('relevance floor: a hit whose meaning score is below search.floor is dropped (default 0.85; null = none); keyword-only hits stay; each query is its own engine call', async () => {
  const w = workspace({ tips: { folders: ['70-Tips'] } });
  try {
    for (const n of ['near', 'far', 'words']) w.put(`70-Tips/${n}.md`, { id: n, title: n, status: 'active' }, `${n} brake pads squeal when stopping`);
    const hits = [{ path: '70-Tips/near.md', score: 1, scores: { semantic: 0.9 } }, { path: '70-Tips/far.md', score: 0.9, scores: { semantic: 0.7 } }, { path: '70-Tips/words.md', score: 0.8, scores: { semantic: null, bm25: 0.9 } }];
    const calls = [];
    const engine = (spoke, q, o) => { calls.push(q); return hits.slice(0, o.limit); };
    assert.equal(DEFAULT_FLOOR, 0.85);
    let r = await createSearch(w.cfg, { engine, today: TODAY }).search('brake noise');
    assert.deepEqual(paths(r), ['70-Tips/near.md', '70-Tips/words.md']);
    r = await createSearch({ ...w.cfg, search: { floor: 0.95 } }, { engine, today: TODAY }).search('brake noise');
    assert.deepEqual(paths(r), ['70-Tips/words.md']);
    r = await createSearch({ ...w.cfg, search: { floor: null } }, { engine, today: TODAY }).search('brake noise');
    assert.deepEqual(paths(r), ['70-Tips/near.md', '70-Tips/far.md', '70-Tips/words.md']);
    r = await createSearch({ ...w.cfg, search: { floor: 0.99 } }, { engine: () => hits.slice(0, 2), today: TODAY }).search('pizza recipe');
    assert.deepEqual([r.ok, r.hits.length, r.text], [true, 0, 'Nothing in the brain matches that.']);
    calls.length = 0;
    r = await createSearch(w.cfg, { engine, today: TODAY }).search(['brake noise', 'squeal when stopping', 'brake noise']);
    assert.deepEqual(calls, ['brake noise', 'squeal when stopping'], 'one engine call per distinct query');
    assert.ok(r.hits[0].lines[0].text.includes('squeal'), 'cited lines use every query\'s words');
    assert.equal((await createSearch(w.cfg, { engine }).search(['ok', '-x'])).code, 'bad_query');
    assert.equal((await createSearch(w.cfg, { engine }).search(['a1', 'a2', 'a3', 'a4', 'a5', 'a6'])).code, 'bad_query');
  } finally { w.done(); }
});

test('tags: only notes whose frontmatter tags hold every listed term id (list or comma form); a tag that is not a term id is refused', async () => {
  const w = workspace({ tips: { folders: ['70-Tips'], policy: 'log' } });
  try {
    w.put('70-Tips/a.md', { tags: '[brakes, noise]' }); w.put('70-Tips/b.md', { tags: '[brakes]' }); w.put('70-Tips/c.md', { tags: 'noise, brakes' }); w.put('70-Tips/d.md', null);
    const { search } = createSearch(w.cfg, { engine: fakeEngine({ tips: ['a', 'b', 'c', 'd'].map((x) => `70-Tips/${x}.md`) }), today: TODAY });
    assert.deepEqual(paths(await search('zebra', { tags: ['brakes', 'noise'] })), ['70-Tips/a.md', '70-Tips/c.md']);
    assert.deepEqual(paths(await search('zebra', { tags: ['brakes'] })), ['70-Tips/a.md', '70-Tips/b.md', '70-Tips/c.md']);
    assert.deepEqual(paths(await search('zebra')), ['a', 'b', 'c', 'd'].map((x) => `70-Tips/${x}.md`), 'no tags: every note');
    for (const bad of [['Brakes'], ['brake noise'], ['']]) assert.equal((await search('zebra', { tags: bad })).code, 'bad_query', JSON.stringify(bad));
  } finally { w.done(); }
});

test('read: a shown note by path with its spoke; hidden, AGENTS.md, traversal and unknown spoke get "no such note"', () => {
  const w = workspace({ tips: { folders: ['70-Tips'] } });
  try {
    w.put('70-Tips/a.md', { id: 'tip-a', title: 'Tip A', status: 'active', source_date: '2026-01-02' }, 'body');
    w.put('70-Tips/draft.md', { status: 'draft' });
    w.put('70-Tips/AGENTS.md', { status: 'active' });
    const { read } = createSearch(w.cfg, { engine: fakeEngine({}) });
    const n = read('70-Tips/a.md');
    assert.deepEqual({ ...n, text: undefined }, { ok: true, spoke: 'tips', id: 'tip-a', path: '70-Tips/a.md', title: 'Tip A', type: null, status: 'active', date: '2026-01-02', text: undefined });
    assert.equal(read('70-Tips\\a.md').ok, true);
    for (const p of ['70-Tips/draft.md', '70-Tips/AGENTS.md', '../x.md', '70-Tips/../70-Tips/a.md', '']) assert.equal(read(p).ok, false, p);
    assert.equal(read('70-Tips/a.md', { spoke: 'nope' }).ok, false);
  } finally { w.done(); }
});

test('private: a note under a private/ folder never returns; <private> text never reaches cited lines or read()', async () => {
  const w = workspace({ tips: { folders: ['70-Tips'] } });
  try {
    w.put('70-Tips/open.md', { status: 'active' }, 'zebra crossing <private>zebra secret code 4411</private> after\nzebra tail <private>runs to the end zebra 9922');
    w.put('70-Tips/Private/hidden.md', { status: 'active' });
    w.put('70-Tips/a/private/deep.md', { status: 'active' });
    const { search, read } = createSearch(w.cfg, { engine: fakeEngine({ tips: ['70-Tips/open.md', '70-Tips/Private/hidden.md', '70-Tips/a/private/deep.md'] }), today: TODAY });
    const r = await search('zebra secret code', { limit: 10 });
    assert.deepEqual(paths(r), ['70-Tips/open.md']);
    const shown = JSON.stringify(r.hits) + r.text;
    assert.ok(!/4411|9922|secret code/.test(shown), shown);
    assert.ok(shown.includes('[private part removed]'));
    const one = read('70-Tips/open.md');
    assert.equal(one.ok, true);
    assert.ok(!/4411|9922/.test(one.text));
    assert.equal(read('70-Tips/Private/hidden.md').ok, false);
  } finally { w.done(); }
});

// Optional: the real pinned engine end to end. Installs obsidian-hybrid-search 0.12.7 with npm from
// the plugin's lockfile and downloads its local embedding model on first use (about 520 MB on disk in all).
// FEWZHUN_REAL_ENGINE_DATA = a folder to keep the install in between runs (default: a temp folder).
test('real engine: install, mirror outside the workspace, reindex, hybrid search (FEWZHUN_REAL_ENGINE=1)',
  { skip: process.env.FEWZHUN_REAL_ENGINE !== '1' && 'set FEWZHUN_REAL_ENGINE=1 to run', timeout: 1800000 }, async () => {
    const { installEngine, engineReindex, mirrorDir, DB_FILE } = await import('../../core/engine.mjs');
    const data = process.env.FEWZHUN_REAL_ENGINE_DATA || fs.mkdtempSync(path.join(os.tmpdir(), 'fz-real-data-'));
    const env = { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data };
    const w = workspace({ tips: { folders: ['70-Tips'] } });
    try {
      w.put('70-Tips/brake-squeal.md', { id: 'brake-squeal', title: 'Brake squeal', status: 'active' }, 'When the brake pads squeal on stopping, check the wear indicator first.');
      w.put('70-Tips/tire-pressure.md', { id: 'tire-pressure', title: 'Tire pressure', status: 'active' }, 'Set tire pressure cold, from the door sticker.');
      w.put('70-Tips/draft.md', { id: 'draft', title: 'Brake squeal draft', status: 'draft' }, 'Brake pads squeal: unchecked draft.');
      installEngine(w.cfg, { lockDir: path.join(PLUGIN, 'engine'), env });
      engineReindex(w.cfg, 'tips', { env });
      const mirror = mirrorDir(w.cfg, 'tips', { env });
      assert.ok(fs.existsSync(path.join(mirror, DB_FILE)), 'the index sits in the mirror');
      assert.ok(!fs.existsSync(path.join(w.ws, DB_FILE)) && !fs.existsSync(path.join(w.ws, '70-Tips', DB_FILE)), 'never in the workspace');
      assert.ok(!fs.existsSync(path.join(mirror, '70-Tips', 'draft.md')), 'the draft is not mirrored');
      const { search } = createSearch(w.cfg, { env });
      const words = await search('brake pads squeal', { limit: 3 });
      assert.equal(words.ok, true, JSON.stringify(words.failed));
      assert.equal(words.hits[0].path, '70-Tips/brake-squeal.md');
      assert.ok(!paths(words).includes('70-Tips/draft.md'));
      const meaning = await search('noise when I stop the car', { limit: 1 });
      assert.equal(meaning.hits[0]?.path, '70-Tips/brake-squeal.md', 'found by meaning');
      assert.deepEqual(paths(await search('brake pads squeal', { limit: 3 })), paths(words), 'same ranking twice');
      console.log(JSON.stringify({ platform: process.platform, words: words.hits.map((h) => [h.path, h.score]), meaning: meaning.hits.map((h) => [h.path, h.score]) }));
    } finally {
      w.done();
      if (!process.env.FEWZHUN_REAL_ENGINE_DATA) fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  });

test('rephrasings: each is asked on its own and merged per note (best meaning score, best engine score); order does not change the answer, also on a wider retry', async () => {
  const w = workspace({ tips: { folders: ['70-Tips'], policy: 'log' } });
  try {
    for (const n of ['pads', 'rotor', 'cable']) w.put(`70-Tips/${n}.md`, { id: n, title: n, status: 'active' }, `${n} brake squeal when stopping`);
    // The meaning score of each note depends on which rephrasing found it; the engine's own RRF kept only the last one.
    const per = { 'brake noise': [['pads', 0.9, 0.95], ['rotor', 0.7, 0.4]], 'squeal when stopping': [['rotor', 0.88, 0.5], ['cable', 0.6, 0.3]], 'pads wear': [['cable', 0.85, 0.2]] };
    const calls = [];
    const engine = (spoke, q, o) => { calls.push([q, o.limit]); return (per[q] || []).map(([n, sem, score]) => ({ path: `70-Tips/${n}.md`, score, scores: { semantic: sem } })).slice(0, o.limit); };
    const s = createSearch(w.cfg, { engine, today: TODAY });
    const a = await s.search(['brake noise', 'squeal when stopping', 'pads wear']);
    const b = await s.search(['pads wear', 'squeal when stopping', 'brake noise']);
    assert.deepEqual(paths(a), ['70-Tips/pads.md', '70-Tips/rotor.md', '70-Tips/cable.md']);
    assert.deepEqual(paths(b), paths(a));
    assert.deepEqual(a.hits.map((h) => h.score), b.hits.map((h) => h.score));
    // A full window that the filters eat: every rephrasing is asked again, 4x wider, and merged the same way.
    const many = Array.from({ length: 30 }, (_, i) => `70-Tips/x${String(i).padStart(2, '0')}.md`);
    for (const p of many) w.put(p, { status: 'draft' }, 'brake squeal');
    const full = (spoke, q, o) => { calls.push([q, o.limit]); return [...many.map((p) => ({ path: p, score: 1, scores: { semantic: 0.99 } })), ...(per[q] || []).map(([n, sem, score]) => ({ path: `70-Tips/${n}.md`, score, scores: { semantic: sem } }))].slice(0, o.limit); };
    calls.length = 0;
    const c = await createSearch(w.cfg, { engine: full, today: TODAY }).search(['squeal when stopping', 'brake noise'], { limit: 2 });
    const d = await createSearch(w.cfg, { engine: full, today: TODAY }).search(['brake noise', 'squeal when stopping'], { limit: 2 });
    assert.deepEqual(calls.slice(0, 4), [['squeal when stopping', 24], ['brake noise', 24], ['squeal when stopping', 96], ['brake noise', 96]]);
    assert.deepEqual(paths(c), paths(d));
    assert.equal((await s.search(['a1', 'a2', 'a3', 'a4'])).code, 'bad_query', 'at most 3 queries');
  } finally { w.done(); }
});

test('a word in no note finds nothing, keyword-only and fuzzy title hits included (FEWZHUN-102)', async () => {
  const w = workspace({ tips: { folders: ['70-Tips'], policy: 'log' } });
  try {
    w.put('70-Tips/pads.md', { id: 'pads', title: 'Brake pads', status: 'active' }, 'Brake pads squeal when worn.');
    const engine = () => [{ path: '70-Tips/pads.md', score: 0.33, scores: { semantic: null, fuzzy: 0.4 } }];
    const r = await createSearch(w.cfg, { engine, today: TODAY }).search('zzqxv7plorb');
    assert.deepEqual([r.ok, r.hits.length], [true, 0]);
    assert.equal((await createSearch(w.cfg, { engine, today: TODAY }).search('brake')).hits.length, 1, 'a keyword hit that shares a word stays');
  } finally { w.done(); }
});

test('a question of numbers only (an order number, a price) keeps a keyword hit holding that number as a whole word (EGM S-S5)', async () => {
  const w = workspace({ tips: { folders: ['70-Tips'], policy: 'log' } });
  try {
    w.put('70-Tips/order.md', { id: 'order', title: 'Order 20431', status: 'active' }, 'Order 20431 shipped late.');
    w.put('70-Tips/other.md', { id: 'other', title: 'Order 204310', status: 'active' }, 'A different order, 204310.');
    const engine = () => [{ path: '70-Tips/order.md', score: 0.5, scores: { semantic: null } }, { path: '70-Tips/other.md', score: 0.4, scores: { semantic: null } }];
    const r = await createSearch(w.cfg, { engine, today: TODAY }).search('20431');
    assert.deepEqual(r.hits.map((h) => h.id), ['order'], 'the whole number only, never a longer one');
    assert.equal((await createSearch(w.cfg, { engine, today: TODAY }).search('99999')).hits.length, 0, 'a number in no note finds nothing');
    const sem = () => [{ path: '70-Tips/order.md', score: 0.5, scores: { semantic: 0.5 } }];
    assert.equal((await createSearch(w.cfg, { engine: sem, today: TODAY }).search('20431')).hits.length, 0, 'a meaning-score hit still needs the floor rules');
  } finally { w.done(); }
});

test('a local search asks at most SPOKES_AT_ONCE spokes at a time, results in order, a failure kept as rejected (premortem F12)', async () => {
  assert.equal(SPOKES_AT_ONCE, 2);
  let now = 0; let most = 0;
  const r = await settleAll([1, 2, 3, 4, 5], async (x) => { now++; most = Math.max(most, now); await new Promise((ok) => setTimeout(ok, 20 - x * 3)); now--; if (x === 3) throw new Error('down'); return x * 10; }, SPOKES_AT_ONCE);
  assert.equal(most, 2);
  assert.deepEqual(r.map((x) => (x.status === 'fulfilled' ? x.value : x.reason.message)), [10, 20, 'down', 40, 50]);
});
