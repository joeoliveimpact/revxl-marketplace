// walk.mjs: the "related notes" step after search (PREREG-v5 section 5, frozen; merged by section 6 in
// core/search.mjs). OFF by default (config search.walk: true turns it on) and NOT measured yet.
// It reads a spoke's graphify graph.json as plain JSON; graphify itself is never run here (its query,
// path and explain write a stamp file next to the graph). Local: <workspace>/graphify-out/graph.json;
// server: <root>/graphs/<spoke>/graph.json (the nightly graph job).
//   seeds: every node whose source_file is a hit's path, whatever its file_type;
//   paths: doc -> concept -> doc, or doc -> concept -> concept -> doc (at most 3 edges); semantic edges
//     only (no `contains`, nothing touching a code node); a hyperedge is a transit node whose links are
//     its members; a transit node with more than 50 links is skipped;
//   score: the arrival count (distinct paths, summed over seeds); the hits' own files never count;
//   ties: shorter minimum depth, then the better rank of the hit it came from, then path; cap 10;
//   reached more than 35% of the graph's documents: [] 'saturated'; nothing: [] 'isolated'; no graph
//   (the file is missing or does not parse): [] 'no_graph', and search adds nothing (output unchanged).
// Results are vault-relative paths; the caller re-checks each through search's load() (spoke folders,
// show rule, private paths, retired versions). ponytail: no live-head step for a superseded note (load
// drops it; its superseded_by head is not followed), and the graph is parsed on every search.
// Node 20+, standard library only.
import fs from 'node:fs';
import path from 'node:path';

export const MAX_LINKS = 50;
export const CAP = 10;
export const SATURATION = 0.35;
export const graphFile = (cfg, spoke) => (cfg.mode === 'local' ? path.join(cfg.workspace, 'graphify-out', 'graph.json') : path.join(cfg.root, 'graphs', spoke, 'graph.json'));
// The parsed graph, or null when there is none (or it does not parse).
export function readGraph(file) {
  try { const g = JSON.parse(fs.readFileSync(file, 'utf8')); return g && Array.isArray(g.nodes) ? g : null; } catch { return null; }
}

const norm = (p) => String(p ?? '').replace(/\\/g, '/').replace(/^\.\//, '');
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// graph: a parsed graph.json (readGraph; null: no graph); hits: vault-relative paths, best first.
// -> { reason: 'ok' | 'isolated' | 'saturated' | 'no_graph', paths: [{ path, score, depth }] }.
export function walk(graph, hits) {
  if (!graph) return { reason: 'no_graph', paths: [] };
  const nodes = new Map(); // id -> { file (documents only), transit }
  for (const n of graph.nodes || []) {
    if (n?.id == null) continue;
    const transit = n.file_type === 'concept';
    nodes.set(String(n.id), { transit, code: n.file_type === 'code', file: !transit && n.source_file ? norm(n.source_file) : null });
  }
  const adj = new Map();
  const link = (a, b) => {
    if (a === b || !nodes.has(a) || !nodes.has(b) || nodes.get(a).code || nodes.get(b).code) return;
    for (const [x, y] of [[a, b], [b, a]]) { if (!adj.has(x)) adj.set(x, new Set()); adj.get(x).add(y); }
  };
  for (const l of graph.links || graph.edges || []) if (l && l.relation !== 'contains') link(String(l.source), String(l.target));
  (graph.hyperedges || []).forEach((h, i) => { const id = `\0hyper:${h?.id ?? i}`; nodes.set(id, { transit: true, file: null }); for (const m of h?.nodes || []) link(id, String(m)); });
  const byFile = new Map();
  for (const [id, n] of nodes) if (n.file) { if (!byFile.has(n.file)) byFile.set(n.file, []); byFile.get(n.file).push(id); }
  // A graph built over a staged copy keeps a folder in front of each path: found from the first hit that matches.
  let prefix = null;
  const seedFiles = new Set(); const got = new Map(); // file -> { score, depth, rank }
  const passes = (id) => nodes.get(id).transit && (adj.get(id)?.size ?? 0) <= MAX_LINKS;
  const arrive = (file, depth, rank) => {
    if (!file) return;
    const g = got.get(file) || { score: 0, depth, rank };
    got.set(file, { score: g.score + 1, depth: Math.min(g.depth, depth), rank: Math.min(g.rank, rank) });
  };
  hits.forEach((hit, rank) => {
    const rel = norm(hit);
    for (const [file, ids] of byFile) {
      if (file !== rel && !file.endsWith(`/${rel}`)) continue;
      prefix ??= file.slice(0, file.length - rel.length);
      seedFiles.add(file);
      for (const s of ids) for (const t1 of adj.get(s) || []) {
        if (!passes(t1)) continue;
        for (const x of adj.get(t1)) {
          if (!nodes.get(x).transit) arrive(nodes.get(x).file, 2, rank);
          else if (passes(x)) for (const d of adj.get(x)) if (!nodes.get(d).transit) arrive(nodes.get(d).file, 3, rank);
        }
      }
    }
  });
  for (const f of seedFiles) got.delete(f);
  if (!got.size) return { reason: 'isolated', paths: [] };
  if (got.size > SATURATION * byFile.size) return { reason: 'saturated', paths: [] };
  const paths = [...got].sort((a, b) => b[1].score - a[1].score || a[1].depth - b[1].depth || a[1].rank - b[1].rank || cmp(a[0], b[0])).slice(0, CAP)
    .filter(([f]) => !prefix || f.startsWith(prefix)).map(([f, g]) => ({ path: prefix ? f.slice(prefix.length) : f, score: g.score, depth: g.depth }));
  return { reason: 'ok', paths };
}
