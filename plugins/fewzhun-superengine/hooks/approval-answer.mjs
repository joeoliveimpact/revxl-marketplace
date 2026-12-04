// PostToolUse hook on AskUserQuestion: records a person's Approve / Reject answer to a Fewzhun
// question (one that carries a [fz:<nonce>] tag) in the approvals log. Anything unexpected: no
// output, exit 0. FEWZHUN_HOOK_DEBUG=1 appends the raw hook input to <temp>/fewzhun-hook-debug.jsonl.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

async function main() {
  let raw = '';
  for await (const c of process.stdin) raw += c;
  const input = JSON.parse(raw);
  if (process.env.FEWZHUN_HOOK_DEBUG === '1') fs.appendFileSync(path.join(os.tmpdir(), 'fewzhun-hook-debug.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), input })}\n`);
  if (input?.tool_name !== 'AskUserQuestion' || !/\[fz:/.test(raw)) return;
  const { loadConfig } = await import('../core/config.mjs');
  const { fromHook } = await import('../adapters/chat.mjs');
  const res = fromHook(loadConfig({ dir: input.cwd || process.cwd() }), input);
  if (!res.length) return;
  const lines = res.map((r) => (r.ok ? `Fewzhun recorded: ${r.row.decision} ${r.row.id} (version ${r.row.sha.slice(0, 12)}) by ${r.row.approver_name}${r.duplicate ? ' (already recorded)' : ''}.` : `Fewzhun did not record an answer: ${r.reason}`));
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: lines.join('\n') } }));
}

main().catch(() => {}).finally(() => { process.exitCode = 0; });
