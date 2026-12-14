// server/page-cache.mjs: the brain server's cache of graph pages (and of the graph.json a reader gets). Building one
// reads and parses every note of the spoke, so a repeat request with nothing changed is served from here instead.
// The key holds everything the answer is built from: the spoke set and the reader (its name and spoke list), each
// spoke's note listing (path, mtime, size: an edit, a new note and a delete all change it), each spoke's import out
// list, retired.json (a retire), the approval state read() checks vouched notes against (the log, signed statements,
// sent cards, the signer's files, and owner/: its items and closed.jsonl), the config's sha, and the mtimes of
// graph.json and of the page's own files. Node 20+, standard library only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { listNotes } from '../core/notes.mjs';
import { retiredFile } from '../core/search.mjs';
import { graphFile } from '../core/walk.mjs';
import { outListFile } from '../core/engine.mjs';
import { approvalPaths } from '../core/approvals.mjs';

const stamp = (f) => { try { const s = fs.statSync(f); return `${s.mtimeMs}:${s.size}`; } catch { return '-'; } };
const dirStamp = (d) => { try { return fs.readdirSync(d).sort().map((n) => `${n}=${stamp(path.join(d, n))}`).join(','); } catch { return '-'; } };

// who: { name, spokes }; files: the page's own files (the vendored library, app.js, page.html). -> hex sha256
export function pageKey(cfg, spokes, who, files = []) {
  const h = crypto.createHash('sha256');
  const part = (s) => h.update(`${s}\0`);
  const set = [...spokes].map(String).sort();
  part(JSON.stringify([set, who.name, [...who.spokes].map(String).sort()]));
  for (const s of set) {
    part(`graph ${stamp(graphFile(cfg, s))}`);
    part(`out ${stamp(outListFile(cfg, s))}`);
    // Every file listed, shown or not (read() decides that from the file and the state below); the cloud-only check is a PC's.
    for (const rel of listNotes(cfg.vault, cfg.spokes[s].folders, { cloudOnly: () => [] })) part(`${rel} ${stamp(path.join(cfg.vault, rel))}`);
  }
  part(`retired ${stamp(retiredFile(cfg))}`);
  const ap = approvalPaths(cfg);
  for (const k of ['log', 'signed', 'sent', 'verify', 'signer']) part(`${k} ${stamp(ap[k])}`);
  part(`owner ${dirStamp(ap.owner)}`);
  try { part(`config ${crypto.createHash('sha256').update(fs.readFileSync(cfg.file)).digest('hex')}`); } catch { part('config -'); }
  for (const f of files) part(`${f} ${stamp(f)}`);
  return h.digest('hex');
}

// At most max entries and maxBytes in all; the oldest is dropped first. set(k, v, bytes); get(k) -> v or undefined.
export function pageCache({ max = 32, maxBytes = 256 * 1024 * 1024 } = {}) {
  const m = new Map();
  let bytes = 0;
  return {
    get: (k) => m.get(k)?.v,
    set(k, v, size) {
      if (m.has(k)) { bytes -= m.get(k).size; m.delete(k); }
      m.set(k, { v, size });
      bytes += size;
      for (const [old, e] of m) {
        if (m.size <= max && bytes <= maxBytes) break;
        m.delete(old); bytes -= e.size;
      }
    },
    get size() { return m.size; },
  };
}
