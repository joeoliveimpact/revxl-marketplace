#!/usr/bin/env node
// core-sha.mjs: the sha256 of core/, published in references/shared-format.md (the format contract) so a
// change to core/ always shows there. Every file under
// core/, sorted by its posix path relative to core/; for each: the path, a NUL, the content with CRLF
// turned into LF, a NUL. So a checkout on any OS (CRLF or LF) gives the same value.
//   node scripts/core-sha.mjs            print it
//   node scripts/core-sha.mjs --write    put it in references/shared-format.md (the "core sha256:" line)
//   node scripts/core-sha.mjs --check    exit 1 when shared-format.md holds another value
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DOC = path.join(PLUGIN, 'references', 'shared-format.md');
export const LINE_RX = /^core sha256: `([0-9a-f]{64})`$/m;

export function coreFiles(dir = path.join(PLUGIN, 'core')) {
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r); else if (e.isFile()) out.push(r);
    }
  };
  walk('');
  return out.sort();
}

export function coreSha(dir = path.join(PLUGIN, 'core')) {
  const h = crypto.createHash('sha256');
  for (const rel of coreFiles(dir)) h.update(`${rel}\0`).update(fs.readFileSync(path.join(dir, rel), 'utf8').replace(/\r\n/g, '\n')).update('\0');
  return h.digest('hex');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sha = coreSha();
  const mode = process.argv[2];
  if (!mode) console.log(sha);
  else if (mode === '--check' || mode === '--write') {
    const doc = fs.readFileSync(DOC, 'utf8');
    const have = LINE_RX.exec(doc)?.[1];
    if (!have) { console.error(`${DOC} has no "core sha256: \`<hex>\`" line`); process.exitCode = 1; }
    else if (mode === '--check') { console.log(have === sha ? `current: ${sha}` : `out of date: the doc says ${have}, core/ is ${sha} (run with --write)`); process.exitCode = have === sha ? 0 : 1; }
    else { fs.writeFileSync(DOC, doc.replace(LINE_RX, `core sha256: \`${sha}\``)); console.log(`written: ${sha}`); }
  } else { console.error('usage: node scripts/core-sha.mjs [--write|--check]'); process.exitCode = 2; }
}
