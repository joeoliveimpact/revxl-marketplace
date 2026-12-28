// loop.mjs: `fewzhun loop`, run by fewzhun-loop.timer every 15 minutes on a server. Closes the loop
// without a person typing anything:
//   1. pull: with signed approvals, the signer's statements (a fresh pull: a reset signer or a dropped
//      statement is read again), then any approved owner setting change is applied (applySignedChanges);
//   2. promote --apply into the agent's clone (harvest.promote.repo; a local workspace: itself). It
//      commits and never pushes: pushing stays the agent's step, with the owner's yes;
//   3. rules: the rule files, from the notes the box sees (a server: <root>/vault, which the sync
//      timer pulls once the agent pushed). A generated file changed by hand is rewritten to the rules
//      in force (a backup is kept) and is an alert (step drift): the loop runs with NODE_OPTIONS and
//      NODE_PATH cleared by its unit, so a forged file lives at most until the next run;
//   4. reindex: a server starts fewzhun-sync.service (pull, copy, reindex, as its own user); a local
//      workspace reindexes each spoke.
// A failed pull stops the run before promote and rules, so the last good rule files stay (stale). Any
// failure is an alert: the status file <work>/status/loop.json (fewzhun status and check show it), a
// failure report draft in <work>/reports/drafts/ in the failure-report helper's format (send it with
// scripts/report_to_joe.py send <file>), and one line to the signer when signing is set up. A failure
// with the same reason as the last run only updates the status file. Node 20+, standard library only.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig, reloadConfig } from '../core/config.mjs';
import { askEdited } from '../core/draft.mjs';
import { EDITED, OUTDATED, cardHides, closeOwnerItem, closedOwnerItems, inOrder, noteSha, ownerItemText, readOwnerItem, signedStatements, signingRequired } from '../core/approvals.mjs';
import { applyChange } from '../core/spoke.mjs';
import { promote } from '../core/promote.mjs';
import { generateRules } from '../core/rules.mjs';
import { engineReindex, workDir } from '../core/engine.mjs';
import { readTerms, termsPath } from '../core/terms.mjs';
import { writeFileAtomic } from '../core/notes.mjs';
import * as telegram from '../adapters/telegram.mjs';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Every signed config_change (and vouch) statement whose item is still open: approve applies the change
// (only to the config version it was proposed against), reject leaves it; either closes the item with
// the statement's epoch and seq, so a statement is applied once. -> [{ id, ok, decision?, key?, reason? }].
export function applySignedChanges(cfg, opts = {}) {
  const rows = closedOwnerItems(cfg, opts);
  const closed = new Set(rows.filter((r) => r.decision || !r.outdated).map((r) => r.id)); // closed as outdated only: a late approval still gets its answer below
  const latest = new Map();
  for (const s of inOrder(signedStatements(cfg, opts))) if (s.stmt.kind !== 'note') latest.set(s.stmt.note_id, s);
  const out = []; let valid = null; // after an applied setting: the statements that still verify (it can drop a key)
  for (const [id, { stmt }] of latest) {
    if (closed.has(id) || (valid && !valid.has(stmt.nonce))) continue;
    const item = readOwnerItem(cfg, id, opts);
    const row = { id, sha: stmt.note_sha, kind: stmt.kind, decision: stmt.decision, channel: stmt.channel, approver_id: stmt.approver_id, approver_name: stmt.approver_name, epoch: stmt.epoch, seq: stmt.seq };
    // A stored copy that is gone or edited: nothing is applied, and the item is closed with the reason, so it
    // fails this one run (the owner is told once) instead of every run after.
    const shut = (reason, extra = {}) => { closeOwnerItem(cfg, { ...row, applied: false, reason, ...extra }, opts); out.push({ id, ok: false, kind: stmt.kind, reason: `${reason}; closed, so it is not tried again` }); };
    if (!item || item.kind !== stmt.kind) { shut('no stored item with that id on this box'); continue; }
    if (cardHides(item, rows)) { shut(OUTDATED, { outdated: true }); continue; }
    if (noteSha(ownerItemText(item)) !== stmt.note_sha) { shut('the stored item is not the text that was signed; nothing was applied'); continue; }
    if (stmt.kind === 'config_change' && stmt.decision === 'approve') {
      try { applyChange({ file: cfg.file, mode: cfg.mode, workspace: cfg.workspace }, item); } catch (e) {
        closeOwnerItem(cfg, { ...row, applied: false, reason: e.message }, opts);
        out.push({ id, ok: false, kind: stmt.kind, reason: e.message }); continue;
      }
    }
    const edited = stmt.kind === 'vouch' && stmt.decision === 'approve' ? askEdited(cfg, item, opts) : {};
    closeOwnerItem(cfg, { ...row, applied: stmt.kind === 'config_change' && stmt.decision === 'approve', ...edited }, opts);
    out.push({ id, ok: true, decision: stmt.decision, key: item.key ?? null, kind: stmt.kind, ...edited });
    if (stmt.kind === 'config_change' && stmt.decision === 'approve') {
      try { cfg = reloadConfig(cfg); } catch { break; } // a config that does not load: whoever called says so
      valid = new Set(signedStatements(cfg, opts).map((s) => s.stmt.nonce));
    }
  }
  return out;
}

const version = () => { try { return JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8')).version || '0.2.0'; } catch { return '0.2.0'; } };
// The default reindex: a server hands it to the sync unit (its own user and sandbox); local: each spoke.
function defaultReindex(cfg, opts) {
  if (cfg.mode === 'server') {
    const r = spawnSync('systemctl', ['start', 'fewzhun-sync.service'], { encoding: 'utf8', timeout: 35 * 60000, env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin' } });
    if (r.error || r.status !== 0) throw new Error(`systemctl start fewzhun-sync.service failed (${r.error?.code || `exit ${r.status}`}${r.stderr ? `: ${String(r.stderr).trim().slice(0, 200)}` : ''}); see journalctl -u fewzhun-sync`);
    return 'fewzhun-sync.service ran';
  }
  const bad = [];
  for (const s of Object.keys(cfg.spokes)) { try { engineReindex(cfg, s, opts); } catch (e) { bad.push(`${s}: ${e.message}`); } }
  if (bad.length) throw new Error(bad.join('; '));
  return `${Object.keys(cfg.spokes).length} spoke(s) reindexed`;
}

// opts: { env, reindex(cfg) (tests), fetch (the signer transport, tests), now }. -> { ok, reason, steps: [{ step, ok, text }], changes }.
export async function runLoop(cfg, { reindex = defaultReindex, ...opts } = {}) {
  const steps = []; let changes = [];
  const step = (name, ok, text) => { steps.push({ step: name, ok, text }); return ok; };
  const work = workDir(cfg, opts);
  const statusFile = path.join(work, 'status', 'loop.json');
  let prev = {};
  try { prev = JSON.parse(fs.readFileSync(statusFile, 'utf8')); } catch { /* first run */ }
  run: {
    if (signingRequired(cfg)) {
      let got;
      try { got = await telegram.collect(cfg, opts); } catch (e) { got = { problems: [{ what: 'the signer', reason: e.message }], signed: { added: [] } }; }
      if (!step('pull', !got.problems.length, got.problems.length ? `stale, the rule files were left as they were: ${got.problems.map((p) => `${p.what}: ${p.reason}`).join('; ')}` : `${got.signed.added.length} new statement(s)`)) break run;
      changes = applySignedChanges(cfg, opts);
      const bad = changes.filter((c) => !c.ok);
      if (changes.length) step('settings', !bad.length, changes.map((c) => (c.ok ? `${c.id} ${c.decision}${c.changed ? ` (${EDITED(c, 'telegram')})` : ''}` : `${c.id} not applied: ${c.reason}`)).join('; '));
      if (changes.some((c) => c.ok && c.kind === 'config_change' && c.decision === 'approve')) {
        try { cfg = loadConfig({ env: { ...(opts.env || process.env), FEWZHUN_CONFIG: cfg.file } }); } catch (e) { step('settings', false, `the config does not load after the change: ${e.message}`); break run; }
      }
    }
    let terms = [];
    try { terms = readTerms(termsPath(cfg)).terms; } catch { /* auto-tags need the vocabulary; promote runs without */ }
    const p = promote(cfg, { apply: true, terms, ...opts });
    const promoted = (p.report || []).filter((x) => x.kind === 'promoted').length;
    const blocked = (p.report || []).filter((x) => ['blocked', 'failed'].includes(x.kind));
    step('promote', !p.refused && p.ok, p.refused || (blocked.length ? blocked.map((x) => `${x.kind} ${x.id ?? ''}: ${x.why}`).join('; ') : `${promoted} promoted${p.commit ? ` (commit ${p.commit.slice(0, 12)}, not pushed: the agent pushes)` : ''}`));
    const r = generateRules(cfg, opts);
    step('rules', r.ok, r.ok ? `${r.written.length} written, ${r.removed.length} removed, ${r.unchanged.length} unchanged${r.notInForce.length ? `; ${r.notInForce.length} active rule(s) not in force` : ''}`
      : [...r.refused.map((x) => `refused ${x.output}: ${x.reasons.join('; ')}`), ...r.failed.map((x) => `failed ${x.file}: ${x.reason}`)].join('; '));
    // A generated rule file someone changed (a hand edit, or a forged line): rewritten above, and an alert.
    if (r.drift.length) step('drift', false, `${r.drift.length} generated rule file(s) had been changed by hand and were rewritten to the rules in force: ${r.drift.map((d) => `${d.file} (backup ${d.backup})`).join('; ')}`);
    try { step('reindex', true, reindex(cfg, opts)); } catch (e) { step('reindex', false, e.message); }
  }
  const failed = steps.filter((s) => !s.ok);
  const reason = failed.map((s) => `${s.step}: ${s.text}`).join(' | ').slice(0, 1500);
  const ts = new Date().toISOString();
  writeFileAtomic(statusFile, `${JSON.stringify({ job: 'loop', ok: !failed.length, ts, ...(failed.length ? { reason } : {}), steps }, null, 2)}\n`);
  if (failed.length && !(prev.ok === false && prev.reason === reason)) {
    const draft ={ plugin: 'fewzhun-superengine', plugin_version: version(), summary: `fewzhun loop failed: ${failed.map((s) => s.step).join(', ')}`.slice(0, 200),
      body: `The 15-minute loop failed at ${ts}.\n\n${failed.map((s) => `- ${s.step}: ${s.text}`).join('\n')}\n`, skill: 'loop', step: failed[0].step, error_line: String(failed[0].text).slice(0, 300), created_at: ts.replace(/\.\d+Z$/, 'Z') };
    writeFileAtomic(path.join(work, 'reports', 'drafts', `${ts.replace(/[-:.]/g, '')}-fewzhun-loop-failed.json`), `${JSON.stringify(draft, null, 2)}\n`);
    if (signingRequired(cfg) && cfg.approvals.signing.signer_url) await telegram.alert(cfg, `Fewzhun loop FAILED on ${cfg.approvals.signing.install}: ${reason}`.slice(0, 2000), opts);
  }
  return { ok: !failed.length, reason, steps, changes };
}
