// A stand-in for obsidian-hybrid-search 0.12.7's CLI, for tests (pattern: Fewzhun v1.1
// tests/fixtures/fake-engine.mjs). `reindex` writes the spoke's index file in place (same inode, like
// an incremental reindex); `search <q> ... --json --limit n` answers from searcher.js (the CLI's local
// search). Logs argv + env keys to FAKE_ENGINE_LOG.
// FAKE_ENGINE_FAIL=1 exits 1. The server's worker never runs this file; it loads the siblings.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (process.env.FAKE_ENGINE_LOG) {
  fs.appendFileSync(process.env.FAKE_ENGINE_LOG, `${JSON.stringify({ args, cwd: process.cwd(), envKeys: Object.keys(process.env),
    vault: process.env.OBSIDIAN_VAULT_PATH, ignore: process.env.OBSIDIAN_IGNORE_PATTERNS })}\n`);
}
if (process.env.FAKE_ENGINE_FAIL === '1') { process.stderr.write('boom'); process.exit(1); }
if (args[0] === 'search') {
  const { search } = await import('./searcher.js');
  const i = args.indexOf('--limit');
  const limit = i > 0 ? Number(args[i + 1]) : 10;
  // Several queries (search q1 q2 ...): each one's hits, first appearance wins (the real engine fuses by RRF).
  const qs = args.slice(1, args.findIndex((a, n) => n > 0 && a.startsWith('--')));
  const seen = new Set(); const hits = [];
  for (const q of qs) for (const h of await search(q, { limit })) if (!seen.has(h.path)) { seen.add(h.path); hits.push(h); }
  process.stdout.write(JSON.stringify(hits.slice(0, limit)));
  process.exit(0);
}
if (args[0] !== 'reindex') { process.stderr.write('unsupported'); process.exit(2); }
const vault = process.env.OBSIDIAN_VAULT_PATH || process.cwd();
const walk = (rel = '') => fs.readdirSync(path.join(vault, rel), { withFileTypes: true }).flatMap((e) => {
  if (e.name.startsWith('.')) return [];
  const r = rel ? `${rel}/${e.name}` : e.name;
  return e.isDirectory() ? walk(r) : e.name.endsWith('.md') ? [r] : [];
});
fs.writeFileSync(path.join(vault, '.obsidian-hybrid-search.db'), `${JSON.stringify(walk())}\n`);
process.stdout.write('ok\n');
