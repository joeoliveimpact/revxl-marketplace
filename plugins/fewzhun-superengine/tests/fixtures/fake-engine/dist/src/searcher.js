// Fake searcher.js (from the frozen brain-search selftest): a note matches when its text contains the
// query; its score is the note's `fake_score:` value (0.5 if none). The "model" loads once per process.
// Magic queries: crashme exits the worker, noisy writes stray stdout the server must ignore.
import fs from 'node:fs';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let loaded = false;
export async function search(q, { limit = 10, queries } = {}) {
  if (!loaded) { await sleep(100); loaded = true; }
  if (Array.isArray(queries) && queries.length > 1) { // the engine's multi-query search: each query's hits, first seen wins
    const seen = new Set(); const all = [];
    for (const x of queries) for (const h of await search(x, { limit })) if (!seen.has(h.path)) { seen.add(h.path); all.push(h); }
    return all.slice(0, limit);
  }
  if (q === 'crashme') process.exit(3);
  if (q === 'noisy') process.stdout.write('null\n[1]\n"x"\n42\nnot json\n');
  const vault = process.env.OBSIDIAN_VAULT_PATH;
  const walk = (rel = '') => fs.readdirSync(path.join(vault, rel), { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith('.')) return [];
    const r = rel ? `${rel}/${e.name}` : e.name;
    return e.isDirectory() ? walk(r) : e.name.endsWith('.md') ? [r] : [];
  });
  const hits = [];
  for (const rel of walk()) {
    let t;
    try { t = fs.readFileSync(path.join(vault, rel), 'utf8'); } catch { continue; }
    if (!t.toLowerCase().includes(String(q).toLowerCase())) continue;
    const s = /fake_score: ([0-9.]+)/.exec(t);
    const sem = /fake_semantic: ([0-9.]+)/.exec(t); // the meaning score, as the real engine's scores.semantic
    hits.push({ path: rel, title: path.basename(rel, '.md'), score: s ? Number(s[1]) : 0.5, snippet: '', ...(sem ? { scores: { semantic: Number(sem[1]) } } : {}) });
  }
  hits.sort((x, y) => y.score - x.score);
  return hits.slice(0, limit);
}
