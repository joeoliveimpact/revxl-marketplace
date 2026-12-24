// PreToolUse hook on every tool: hooks/guard.mjs decides. A denied call gets the reason; a passed one
// gets no output. Exit 0 always. No Fewzhun install found: silent. If the guard itself cannot run
// (its code fails to load) while a Fewzhun config exists, the call is denied (fail closed).
import fs from 'node:fs';
import path from 'node:path';

const deny = (why) => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: why } }));

// A Fewzhun config anywhere the guard looks, without loading any Fewzhun code.
function anyConfig(cwd) {
  const files = [process.env.FEWZHUN_CONFIG, process.env.FEWZHUN_BOX_CONFIG, '/etc/fewzhun/brain.json', '/etc/fewzhun-box/brain.json'].filter(Boolean);
  for (let d = path.resolve(cwd); ;) { files.push(path.join(d, '.claude', 'revxl', 'fewzhun.json')); const up = path.dirname(d); if (up === d) break; d = up; }
  return files.some((f) => fs.existsSync(f));
}

let input = null;
try {
  let raw = '';
  for await (const c of process.stdin) raw += c;
  input = JSON.parse(raw);
} catch { input = null; }
if (input?.tool_name) {
  try {
    const { guardDecide } = await import('./guard.mjs');
    const why = await guardDecide(input);
    if (why) {
      const { onServer, runnable } = await import('../core/runnable.mjs');
      deny(runnable(why, !onServer()));
    }
  } catch (e) {
    if (anyConfig(input.cwd || process.cwd())) deny(`Blocked by Fewzhun's guard: the guard could not run (${e?.message || e}), so the call was blocked to be safe. Reinstall the Fewzhun plugin, or ask the owner.`);
  }
}
process.exitCode = 0;
