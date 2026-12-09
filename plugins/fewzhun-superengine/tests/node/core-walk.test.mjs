// core/walk.mjs (PREREG-v5 section 5) and its merge into search (section 6), on hand-made graphify
// graph.json files: no graphify run, no model. The walk is off by default (measured 12.07.26: it missed its bars and stays off).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkConfig } from '../../core/config.mjs';
import { createSearch } from '../../core/search.mjs';
import { readGraph, walk } from '../../core/walk.mjs';

const doc = (id, file = `notes/${id}.md`) => ({ id, file_type: 'document', source_file: file });
const concept = (id) => ({ id, file_type: 'concept', source_file: 'notes/whatever.md' });
const edge = (source, target, relation = 'references') => ({ source, target, relation });
const pad = (n, from = 100) => Array.from({ length: n }, (_, i) => doc(`p${from + i}`, `pad/p${from + i}.md`));

test('walk: doc -> concept -> doc and doc -> concept -> concept -> doc, scored by arrival count; a transit node with more than 50 links, contains edges and code nodes are skipped; a hyperedge is a transit node; hits never come back; ties by depth then path', () => {
  const hubbed = Array.from({ length: 50 }, (_, i) => doc(`x${i}`, `hub/x${i}.md`));
  const g = {
    nodes: [doc('d0'), doc('d1'), doc('d2'), doc('d3'), doc('d5'), doc('d6'), doc('d7'), { id: 'code1', file_type: 'code', source_file: 'src/a.js' }, doc('d8'),
      concept('c1'), concept('c2'), concept('c3'), concept('c4'), concept('c5'), concept('hub'), ...hubbed, ...pad(20)],
    links: [edge('d0', 'c1'), edge('c1', 'd1'), edge('c1', 'd2'), edge('d0', 'c2'), edge('c2', 'd1'), edge('c2', 'c3'), edge('c3', 'd3'),
      edge('d0', 'hub'), ...hubbed.map((x) => edge('hub', x.id)),
      edge('d0', 'c4', 'contains'), edge('c4', 'd6'), edge('d0', 'c5'), edge('c5', 'code1'), edge('code1', 'd8'), edge('c1', 'd7'), edge('d7', 'c1')],
    hyperedges: [{ id: 'h1', label: 'group', nodes: ['d0', 'd5'] }],
  };
  const r = walk(g, ['notes/d0.md', 'notes/d7.md']);
  assert.equal(r.reason, 'ok');
  assert.deepEqual(r.paths, [
    { path: 'notes/d1.md', score: 3, depth: 2 }, // c1 from d0 and from d7, and c2
    { path: 'notes/d2.md', score: 2, depth: 2 },
    { path: 'notes/d5.md', score: 1, depth: 2 },
    { path: 'notes/d3.md', score: 1, depth: 3 },
  ]);
  assert.deepEqual(walk(g, ['notes/d6.md']), { reason: 'isolated', paths: [] });
});

test('walk: more than 35% of the documents reached is saturated; at most 10 results; a staged copy\'s folder in front of each path is taken off', () => {
  const small = { nodes: [doc('a'), doc('b'), doc('c'), concept('k')], links: [edge('a', 'k'), edge('k', 'b'), edge('k', 'c')] };
  assert.deepEqual(walk(small, ['notes/a.md']), { reason: 'saturated', paths: [] });
  const many = Array.from({ length: 12 }, (_, i) => doc(`m${String(i).padStart(2, '0')}`));
  const big = { nodes: [doc('s'), concept('k'), ...many, ...pad(40)], links: [edge('s', 'k'), ...many.map((m) => edge('k', m.id))] };
  const r = walk(big, ['notes/s.md']);
  assert.deepEqual([r.reason, r.paths.length, r.paths[0].path, r.paths[9].path], ['ok', 10, 'notes/m00.md', 'notes/m09.md']);
  const staged = { nodes: [doc('s', '/srv/stage/tips/notes/s.md'), doc('t', '/srv/stage/tips/notes/t.md'), concept('k'), ...pad(10)], links: [edge('s', 'k'), edge('k', 't')] };
  assert.deepEqual(walk(staged, ['notes/s.md']).paths, [{ path: 'notes/t.md', score: 1, depth: 2 }]);
});

// A curated spoke with six hybrid hits (a..f) and a graph that walks from a to w1 (shown), w2 (a draft)
// and w3 (under private/): only w1 may be added.
function setup(search) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-walk-'));
  const cfg = checkConfig({ spokes: { tips: { folders: ['70-Tips'], policy: 'curated' } }, ...(search ? { search } : {}) }, { mode: 'local', workspace: ws });
  const put = (rel, status) => { const f = path.join(ws, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `---\ntitle: ${path.basename(rel, '.md')}\nstatus: ${status}\n---\nzebra crossing notes\n`); };
  const hits = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => `70-Tips/${x}.md`);
  for (const h of hits) put(h, 'active');
  put('70-Tips/w1.md', 'active'); put('70-Tips/w2.md', 'draft'); put('70-Tips/private/w3.md', 'active');
  const graph = { nodes: [...hits.map((h) => doc(h, h)), doc('w1', '70-Tips/w1.md'), doc('w2', '70-Tips/w2.md'), doc('w3', '70-Tips/private/w3.md'), concept('k'), ...pad(20)],
    links: [edge('70-Tips/a.md', 'k'), edge('k', 'w1'), edge('k', 'w2'), edge('k', 'w3')] };
  const engine = (spoke, q, o) => hits.map((p, i) => ({ path: p, score: 1 - i * 0.01 })).slice(0, o.limit);
  const writeGraph = () => { fs.mkdirSync(path.join(ws, 'graphify-out'), { recursive: true }); fs.writeFileSync(path.join(ws, 'graphify-out', 'graph.json'), JSON.stringify(graph)); };
  return { ws, cfg, writeGraph, search: (q, o) => createSearch(cfg, { engine, today: '2026-12-01' }).search(q, o), done: () => fs.rmSync(ws, { recursive: true, force: true }) };
}

test('search + walk: off by default; on, search keeps places 1-4 and the walk fills 5-6 with notes re-checked through load (a draft and a private note never come in); no graph (the walk says no_graph) leaves the answer byte for byte as it was', async () => {
  const off = setup();
  const on = setup({ walk: true });
  try {
    const plain = await off.search('zebra', { limit: 6 });
    assert.deepEqual(plain.hits.map((h) => h.path), ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => `70-Tips/${x}.md`));
    assert.equal(JSON.stringify(await on.search('zebra', { limit: 6 })), JSON.stringify(plain), 'walk on, no graph: identical');
    assert.deepEqual(walk(readGraph(path.join(on.ws, 'graphify-out', 'graph.json')), ['70-Tips/a.md']), { reason: 'no_graph', paths: [] }, 'the walk itself says no_graph');
    off.writeGraph(); on.writeGraph();
    assert.equal(JSON.stringify(await off.search('zebra', { limit: 6 })), JSON.stringify(plain), 'a graph with the walk off: identical');
    const r = await on.search('zebra', { limit: 6 });
    assert.deepEqual(r.hits.map((h) => h.path), ['a', 'b', 'c', 'd', 'w1', 'e'].map((x) => `70-Tips/${x}.md`));
    assert.deepEqual([r.walk, r.hits[4].walk], [{ tips: 'ok' }, { score: 1, depth: 2 }]);
    assert.match(r.text, /\[w1\] w1 \(tips: 70-Tips\/w1\.md\)/);
    assert.equal(JSON.stringify((await on.search('zebra', { limit: 2 })).hits.map((h) => h.path)), JSON.stringify(['70-Tips/a.md', '70-Tips/b.md']), 'two places or fewer: no walk');
    assert.throws(() => checkConfig({ spokes: { tips: { folders: ['70-Tips'] } }, search: { walk: 'yes' } }, { mode: 'local', workspace: on.ws }), /search\.walk must be true or false/);
  } finally { off.done(); on.done(); }
});
