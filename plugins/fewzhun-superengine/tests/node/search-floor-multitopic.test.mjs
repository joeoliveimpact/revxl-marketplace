// A question about several things: the engine's meaning score is one cosine for the whole question, so it
// pulls every note below the floor, keyword matches included (12.08.26 WSSE: gamma found nothing for
// "moss watering, starter feeding, chain lube"). Scores: the real pinned engine's over the gamma fixture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkConfig } from '../../core/config.mjs';
import { createSearch } from '../../core/search.mjs';

const NOTES = {
  'gamma-01': ['Bicycle chain lubrication', 'Lube the bicycle chain every two hundred kilometres.'],
  'gamma-04': ['Fixing a puncture on the road', 'Carry a spare tube, two levers and a mini pump.'],
  'gamma-05': ['Derailleur indexing', 'Turn the barrel adjuster until the chain shifts cleanly across every cog.'],
  'gamma-06': ['Cleaning a bicycle drivetrain', 'Degrease the drivetrain once a month: chain, cassette and chainrings, then rinse and lube the chain.'],
  'gamma-07': ['Headset play check', 'Hold the front brake and rock the bicycle.'],
  'gamma-09': ['Winter bicycle storage', 'Store the bicycle indoors in winter, tyres inflated, chain lubed.'],
};
function gamma() {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-multitopic-'));
  fs.mkdirSync(path.join(ws, 'gamma'));
  for (const [id, [title, body]] of Object.entries(NOTES)) {
    fs.writeFileSync(path.join(ws, 'gamma', `${id}.md`), `---\nid: ${id}\ntitle: ${title}\nstatus: active\nsource_date: 2026-11-01\ntags: [bicycle, fixture]\n---\n${body}\n`);
  }
  const cfg = checkConfig({ spokes: { gamma: { folders: ['gamma'], policy: 'log' } } }, { mode: 'local', workspace: ws });
  return { cfg, done: () => fs.rmSync(ws, { recursive: true, force: true }) };
}
const hit = (id, score, semantic, bm25) => ({ path: `gamma/${id}.md`, score, scores: { semantic, bm25 } });
const ids = (r) => r.hits.map((h) => h.id);

test('multi-topic question: a note holding two of its words is kept below the floor; one word or none is not', async () => {
  const g = gamma();
  try {
    const engine = () => [hit('gamma-01', 0.9954, 0.8102, 0.6024), hit('gamma-06', 0.9841, 0.8165, 0.5733), hit('gamma-05', 0.9554, 0.7945, 0.2761),
      hit('gamma-09', 0.9540, 0.7730, 0.5354), hit('gamma-04', 0.4005, 0.7906, null)];
    const r = await createSearch(g.cfg, { engine, today: '2026-12-08' }).search('moss watering, starter feeding, chain lube');
    assert.deepEqual(ids(r), ['gamma-01', 'gamma-06', 'gamma-09'], 'chain + lube/lubed; gamma-05 has only chain, gamma-04 none');
  } finally { g.done(); }
});

test('one shared word below the floor is still dropped, however often it appears ("bicycle chain": the headset note)', async () => {
  const g = gamma();
  try {
    const engine = () => [hit('gamma-01', 1, 0.8750, 0.5961), hit('gamma-07', 0.9447, 0.7981, 0.2663), hit('gamma-05', 0.8128, 0.7899, 0.2761)];
    const r = await createSearch(g.cfg, { engine, today: '2026-12-08' }).search('bicycle chain');
    assert.deepEqual(ids(r), ['gamma-01', 'gamma-05'], 'gamma-05: bicycle (tag) + chain; gamma-07: bicycle only');
  } finally { g.done(); }
});
