// SessionStart hook: on a local install with Fewzhun's own graphify, at most once a week, start
// `fewzhun graph update` (core/graphify-update.mjs: a newer graphify, tested on sample notes before it is used)
// DETACHED in the background and return at once. It does nothing when Fewzhun is not set up here, on a server
// (its timer does it), when graphify is not installed, when the last check is under 7 days old, or while
// another session's update holds the lock, or when no claude command line is found (core/walk.mjs findClaude). Quiet and fail-silent: no output, exit 0, never blocks the session.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

try {
  let raw = '';
  for await (const c of process.stdin) raw += c;
  let input = {};
  try { input = JSON.parse(raw); } catch { /* no input: the session folder */ }
  const cwd = input?.cwd || process.cwd();
  const { GRAPHIFY_VERSION, loadConfig } = await import('../core/config.mjs');
  const cfg = loadConfig({ dir: cwd });
  if (cfg.mode === 'local') {
    const { activeGraphify, findClaude, graphifyHome } = await import('../core/walk.mjs');
    const { updateDue } = await import('../core/graphify-update.mjs');
    const home = graphifyHome();
    // No claude command line: no update (its test makes model calls through it).
    if ((process.env.FEWZHUN_CLAUDE || findClaude()) && fs.existsSync(activeGraphify(cfg.graph?.graphify_version || GRAPHIFY_VERSION, { home }).graphify) && updateDue(home)) {
      const cli = fileURLToPath(new URL('../cli/fewzhun.mjs', import.meta.url));
      spawn(process.execPath, [cli, 'graph', 'update'], { cwd, detached: true, stdio: 'ignore', windowsHide: true }).unref();
    }
  }
} catch { /* fail silent */ }
process.exitCode = 0;
