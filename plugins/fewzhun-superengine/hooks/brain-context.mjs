// SessionStart hook: when the session's folder (or a folder above it) holds a local Fewzhun install, tells
// Claude the workspace has a brain and that questions about the business go through the fewzhun-use skill.
// The skill's description alone did not make Claude search ("how much is a dozen cupcakes?" got a made-up
// price with no tool call). Spoke names and descriptions only, never note text. Servers: nothing (their
// agents are wired through rules). Quiet and fail-silent: no config, a broken one or any error prints
// nothing; exit 0; no network, no model.
const clean = (s, n) => {
  const t = String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 3)}...` : t;
};

try {
  let raw = '';
  for await (const c of process.stdin) raw += c;
  let input = {};
  try { input = JSON.parse(raw); } catch { /* no input: the session folder */ }
  const { loadConfig } = await import('../core/config.mjs');
  const cfg = loadConfig({ dir: input?.cwd || process.cwd() });
  if (cfg.mode === 'local') {
    const spokes = clean(Object.entries(cfg.spokes).map(([s, v]) => (v.description ? `${s} - ${clean(v.description, 120)}` : s)).join('; '), 220);
    let text = `This workspace has a Fewzhun brain${spokes ? ` (spokes: ${spokes})` : ''}. For any question about this business (prices, procedures, policies, customers, suppliers), use the fewzhun-use skill to search the approved notes and cite them before answering; never answer such questions from general knowledge or by opening note files (drafts there are not approved). If no approved note matches, say so.`;
    // 0.2.4 (FEWZHUN-105): an install from before 0.2.3 with nobody who may approve. Asked once; after that a short warning.
    try {
      const { noApprover, firstApproverAsked, firstApproverItem, ownerItems } = await import('../core/approvals.mjs');
      if (noApprover(cfg)) {
        const { fileURLToPath } = await import('node:url');
        const os = await import('node:os');
        const cli = fileURLToPath(new URL('../cli/fewzhun.mjs', import.meta.url)).replace(/\\/g, '/');
        const cmd = `node "${cli}" config propose approvals.approvers '${JSON.stringify([{ channel: 'chat', id: os.userInfo().username, name: 'THEIR NAME' }])}'`;
        const asked = firstApproverAsked(cfg);
        const waiting = asked ? ownerItems(cfg).find(firstApproverItem) : null; // asked again, never a second card
        text += asked
          ? ` Fewzhun: nobody may approve notes here yet (the owner was asked who approves and has not said yes), so nothing can be approved. When the owner is ready, run ${waiting ? `node "${cli}" approvals send --channel chat --id ${waiting.id} in the Bash tool (the card already waits)` : `${cmd} in the Bash tool, with their name in place of THEIR NAME`}, and ask the question it prints with the question box.`
          : ` Fewzhun was updated: this brain was set up before version 0.2.3 and names nobody who may approve notes, so nothing can be approved yet. Ask the owner once, in plain words, who should approve notes here (usually the owner; get the name to show). Then run ${cmd} in the Bash tool (PowerShell strips its quotes), with that name in place of THEIR NAME, and ask the question it prints with the question box: the owner's own Approve answer fixes it. The owner never types a command.`;
      }
    } catch { /* the note about approvers is extra: never fail the hook */ }
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } }));
  }
} catch { /* fail silent */ }
process.exitCode = 0;
