// SessionStart hook (WSSE contract item 5, FEWZHUN-95): every session, set up here or not, writes
// <dataDir()>/cli.json = { cli: this install's absolute cli/fewzhun.mjs, version: plugin.json's, written_at:
// ISO UTC, terms: { <workspace>: <that install's resolved vocabulary file> } }, so another plugin
// (workspace-superengine) can find Fewzhun's command line, which contract items it has, and each local
// install's terms file (0.2.3, A3 Q20: config terms_file can move it). The terms map is kept across
// sessions; this session's workspace, when it has a local config, is added or updated. Written to a
// temporary file and renamed over the old one, so a reader never sees half a file.
// Quiet and fail-silent: no output, exit 0, never blocks the session.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

try {
  let raw = '';
  try { for await (const c of process.stdin) raw += c; } catch { /* no input */ }
  let cwd = process.cwd();
  try { cwd = JSON.parse(raw)?.cwd || cwd; } catch { /* not JSON */ }
  const { dataDir } = await import('../core/engine.mjs');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const { version } = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'cli.json');
  let terms = {};
  try { const old = JSON.parse(fs.readFileSync(file, 'utf8')).terms; if (old && typeof old === 'object' && !Array.isArray(old)) terms = old; } catch { /* none, or broken: start over */ }
  try {
    const { findConfig } = await import('../core/config.mjs');
    const { termsPath } = await import('../core/terms.mjs');
    const found = findConfig({ dir: cwd });
    if (found?.mode === 'local') {
      const cfg = JSON.parse(fs.readFileSync(found.file, 'utf8').replace(/^﻿/, ''));
      terms[path.resolve(found.workspace)] = termsPath({ terms_file: cfg.terms_file, mode: 'local', workspace: found.workspace });
    }
  } catch { /* a config that does not read: its entry stays as it was */ }
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ cli: path.join(root, 'cli', 'fewzhun.mjs'), version, written_at: new Date().toISOString(), terms })}\n`);
  fs.renameSync(tmp, file);
} catch { /* fail silent */ }
process.exitCode = 0;
