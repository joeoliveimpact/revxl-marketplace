// SessionStart hook (WSSE contract item 5, FEWZHUN-95): every session, set up here or not, writes
// <dataDir()>/cli.json = { cli: this install's absolute cli/fewzhun.mjs, version: plugin.json's, written_at:
// ISO UTC }, so another plugin (workspace-superengine) can find Fewzhun's command line and which contract items
// it has. Written to a temporary file and renamed over the old one, so a reader never sees half a file.
// Quiet and fail-silent: no output, exit 0, never blocks the session.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

try {
  const { dataDir } = await import('../core/engine.mjs');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const { version } = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'cli.json');
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ cli: path.join(root, 'cli', 'fewzhun.mjs'), version, written_at: new Date().toISOString() })}\n`);
  fs.renameSync(tmp, file);
} catch { /* fail silent */ }
process.exitCode = 0;
