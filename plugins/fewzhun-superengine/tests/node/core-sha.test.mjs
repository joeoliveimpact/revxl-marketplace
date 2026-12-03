// references/shared-format.md publishes the sha256 of core/ (scripts/core-sha.mjs). It must be current,
// the same on a CRLF or LF checkout, and core/ must stay one self-contained folder:
// standard library only, nothing imported from outside it, ASCII.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PLUGIN } from './helpers.mjs';
import { DOC, LINE_RX, coreFiles, coreSha } from '../../scripts/core-sha.mjs';

const CORE = path.join(PLUGIN, 'core');

test('shared-format.md holds the current sha256 of core/ (run node scripts/core-sha.mjs --write after a core change); CRLF and LF checkouts hash the same', () => {
  assert.equal(LINE_RX.exec(fs.readFileSync(DOC, 'utf8'))?.[1], coreSha(), 'out of date: run node scripts/core-sha.mjs --write');
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-core-copy-'));
  try {
    for (const rel of coreFiles()) {
      const t = fs.readFileSync(path.join(CORE, rel), 'utf8').replace(/\r\n/g, '\n');
      fs.mkdirSync(path.dirname(path.join(copy, rel)), { recursive: true });
      fs.writeFileSync(path.join(copy, rel), t.replace(/\n/g, '\r\n'));
    }
    assert.equal(coreSha(copy), coreSha());
    fs.appendFileSync(path.join(copy, coreFiles()[0]), '// changed\n');
    assert.notEqual(coreSha(copy), coreSha(), 'any change moves the hash');
  } finally { fs.rmSync(copy, { recursive: true, force: true }); }
});

test('core/ is self-contained: standard library and core files only, ASCII text', () => {
  for (const rel of coreFiles()) {
    const text = fs.readFileSync(path.join(CORE, rel), 'utf8');
    assert.ok(!/[^\x00-\x7F]/.test(text), `${rel} has a non-ASCII character`);
    for (const m of text.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*)['"]([^'"]+)['"]/g)) {
      const spec = m[1];
      assert.ok(spec.startsWith('node:') || (spec.startsWith('./') && !spec.includes('..')), `${rel} imports ${spec}`);
    }
  }
});
