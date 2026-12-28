// PostToolUse hook on AskUserQuestion: records a person's Approve / Reject answer to a Fewzhun
// question (one that carries a [fz:<nonce>] tag) in the approvals log. The install is the one whose open
// request has that nonce (every workspace under this user's data folder is looked in), else the
// session's folder, so an answer given from another folder still records. A Fewzhun question that
// records nothing always says why (Fewzhun did not record an answer: <reason>); anything else: no
// output. Exit 0. FEWZHUN_HOOK_DEBUG=1 appends the raw hook input to <temp>/fewzhun-hook-debug.jsonl.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

async function answer(input) {
  const { loadConfig } = await import('../core/config.mjs');
  const { workDir } = await import('../core/engine.mjs');
  const { EDITED, requestWorkspace } = await import('../core/approvals.mjs');
  const { TAG_RX, answersFrom, fromHook } = await import('../adapters/chat.mjs');
  const tagged = answersFrom(input).filter((a) => TAG_RX.test(a.question));
  if (!tagged.length) return ['Fewzhun did not record an answer: the reply holds no answer to a Fewzhun question'];
  const nonce = TAG_RX.exec(tagged[0].question)[1];
  const found = requestWorkspace(nonce);
  let cfg = null; let why = null;
  if (found) {
    try { const c = loadConfig({ dir: found.workspace }); if (path.resolve(workDir(c)) === path.resolve(found.dir)) cfg = c; else why = `the workspace that asked (${found.workspace}) is a different install now`; } catch (e) { why = e.message; }
  }
  if (!cfg) {
    try { cfg = loadConfig({ dir: input.cwd || process.cwd() }); } catch (e) {
      throw new Error(why || `no open question with the tag [fz:${nonce}] in any Fewzhun workspace on this computer (it was already decided, or never sent), and this folder has no Fewzhun config (${e.message})`);
    }
  }
  // An answer that would add the person at this computer because Telegram refused: Telegram is asked once more first.
  const { recheck } = await import('../adapters/telegram.mjs');
  const asked = await recheck(cfg);
  return fromHook(cfg, input, asked).map((r) => (r.ok ? `Fewzhun recorded: ${r.row.decision} ${r.row.id} (version ${r.row.sha.slice(0, 12)}) by ${r.row.approver_name}${r.duplicate ? ' (already recorded)' : ''}.${r.row.changed ? ` But ${EDITED(r.row.changed)}.` : ''}` : `Fewzhun did not record an answer: ${r.reason}`));
}

async function main() {
  let raw = '';
  for await (const c of process.stdin) raw += c;
  const input = JSON.parse(raw);
  if (process.env.FEWZHUN_HOOK_DEBUG === '1') fs.appendFileSync(path.join(os.tmpdir(), 'fewzhun-hook-debug.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), input })}\n`);
  if (input?.tool_name !== 'AskUserQuestion' || !/\[fz:/.test(raw)) return;
  let lines;
  try { lines = await answer(input); } catch (e) { lines = [`Fewzhun did not record an answer: ${e.message}`]; }
  const { runnable } = await import('../core/runnable.mjs'); // the question box answers on local installs only
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: runnable(lines.join('\n')) } }));
}

main().catch(() => {}).finally(() => { process.exitCode = 0; });
