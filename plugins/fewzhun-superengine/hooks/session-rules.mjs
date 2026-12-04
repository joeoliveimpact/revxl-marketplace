// SessionStart hook: a signed LOCAL install has no 15-minute loop, so at session start this does the
// loop's rules step: every generated rule file is rewritten to exactly the rules in force (a file changed
// by hand is put back, with a backup in <work>/rules/backups/). Only once rules have run here (a manifest
// exists). Unsigned installs and servers (their loop does it): nothing. Quiet and fail-silent: no output,
// exit 0, never blocks the session.
import fs from 'node:fs';

try {
  let raw = '';
  for await (const c of process.stdin) raw += c;
  let input = {};
  try { input = JSON.parse(raw); } catch { /* no input: the session folder */ }
  const { loadConfig } = await import('../core/config.mjs');
  const { signingRequired } = await import('../core/approvals.mjs');
  const cfg = loadConfig({ dir: input?.cwd || process.cwd() });
  if (cfg.mode === 'local' && signingRequired(cfg)) {
    const { generateRules, rulesManifest } = await import('../core/rules.mjs');
    if (fs.existsSync(rulesManifest(cfg))) generateRules(cfg);
  }
} catch { /* fail silent */ }
process.exitCode = 0;
