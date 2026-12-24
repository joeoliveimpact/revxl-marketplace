// SessionStart hook (WSSE contract item 5, FEWZHUN-95): every session, set up here or not, writes
// <dataDir()>/cli.json = { cli: this install's absolute cli/fewzhun.mjs, version: plugin.json's, written_at:
// ISO UTC, terms: { <workspace>: <that install's resolved vocabulary file> } }, so another plugin
// (workspace-superengine) can find Fewzhun's command line, which contract items it has, and each local
// install's terms file (0.2.3, A3 Q20: config terms_file can move it). The terms map is kept across
// sessions; this session's workspace, when it has a local config, is added or updated. Written to a
// temporary file and renamed over the old one, so a reader never sees half a file.
// 0.2.4 (FEWZHUN-110): this hook is also the one place that sees the version an update came from (the old
// cli.json; 0.2.0 and 0.2.1 wrote none, so installs with no cli.json beside them came from there). Coming from 0.2.2 or before, it lists the local installs that were there (guard-notice.json); the first session
// in each such install without signed approvals and not set to strict prints one plain notice that the guard moved
// from the 0.2.2 rules to standard mode, and takes it off the list. A fresh install is never on the list.
// Otherwise quiet. Fail-silent: exit 0, never blocks the session.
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
  let from = null;
  try { const prev = JSON.parse(fs.readFileSync(file, 'utf8')); from = prev.version; const old = prev.terms; if (old && typeof old === 'object' && !Array.isArray(old)) terms = old; } catch { /* none, or broken: start over */ }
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
  try {
    const noticeFile = path.join(dir, 'guard-notice.json');
    if ((from === null || /^0\.2\.[0-2]$/.test(String(from))) && !fs.existsSync(noticeFile)) {
      let installs = [];
      try { installs = fs.readdirSync(path.join(dir, 'workspaces')); } catch { /* no local install yet */ }
      if (installs.length) fs.writeFileSync(noticeFile, `${JSON.stringify({ from, installs })}\n`);
    }
    const notice = JSON.parse(fs.readFileSync(noticeFile, 'utf8'));
    const { loadConfig } = await import('../core/config.mjs');
    const { workDir } = await import('../core/engine.mjs');
    const cfg = loadConfig({ dir: cwd });
    const name = cfg.mode === 'local' ? path.basename(workDir(cfg)) : null;
    if (name && notice.installs.includes(name)) {
      const left = notice.installs.filter((x) => x !== name);
      fs.writeFileSync(noticeFile, `${JSON.stringify({ ...notice, installs: left })}\n`); // kept even when empty (premortem fix 9): a deleted file would be made again, and the notice shown again, if an older session rewrote cli.json
      if (cfg.approvals?.signing?.required !== true && cfg.guard?.mode !== 'strict') {
        const text = 'Fewzhun was updated, and its safety guard now works in a lighter way. It still stops the four things that matter: recording an approval for you, changing owner-only settings, turning the guard off, and deleting Fewzhun\'s data. It no longer stops ordinary work the way the older, stricter guard did. If you would rather keep the stricter guard, ask Claude to switch it back; you will get a card to approve. This note shows only once.';
        // 0.2.4 premortem fix 10: with nobody named to approve (a config from before 0.2.3) the guard.mode card would be refused.
        const { whoAnswers } = await import('../core/approvals.mjs');
        const open = whoAnswers(cfg).open;
        const how = open
          ? `If the owner asks to switch back: ${open === 'none' ? 'nobody is named to approve here yet' : 'nobody at this computer can approve yet'}, so first ask the owner who approves and propose the setting approvals.approvers with fewzhun config propose (the other session-start note gives the exact command). Only after the owner has approved that card, propose the setting guard.mode strict the same way and let the owner approve it.`
          : 'If the owner asks to switch back: propose the setting guard.mode strict with fewzhun config propose, and let the owner approve the card.';
        const { runnable } = await import('../core/runnable.mjs');
        process.stdout.write(JSON.stringify({ systemMessage: text, hookSpecificOutput: { hookEventName: 'SessionStart',
          additionalContext: `Tell the owner this once, in plain words: ${text} (${runnable(how)})` } }));
      }
    }
  } catch { /* no notice waiting, no local install here, or a config that does not load: nothing to say */ }
} catch { /* fail silent */ }
process.exitCode = 0;
