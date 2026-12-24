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
    // Nobody can answer an approval here (approvals whoAnswers): no approver at all (0.2.4, FEWZHUN-105), or none of them at
    // this computer (0.2.5, D11: a new computer with another user name). Asked once; after that a short line, and after a
    // no on a new computer nothing (check still says it). A card that can no longer be applied is closed, never asked (S2).
    try {
      const { approverCommand, closeOwnerItem, firstAsk, quietHint } = await import('../core/approvals.mjs');
      const { fileURLToPath } = await import('node:url');
      const cli = fileURLToPath(new URL('../cli/fewzhun.mjs', import.meta.url)).replace(/\\/g, '/');
      const a = firstAsk(cfg);
      if (a.open && !a.refused) {
        for (const it of a.stale) closeOwnerItem(cfg, { id: it.id, stale: true });
        // The name to show: the one on the closed card; on a new computer, the one name on the list; else asked for.
        const before = a.stale.map((it) => it.first?.name || [it.value].flat().find((x) => x?.channel === 'chat' && String(x.id) === a.user)?.name).find(Boolean);
        const on = [...new Set(a.listed.map((x) => x.name).filter(Boolean))];
        const name = before || (on.length === 1 ? on[0] : null);
        const made = approverCommand(a, cli, name || undefined);
        const cmd = `${made} in the Bash tool${made.includes('THEIR NAME') ? ', with their name in place of THEIR NAME' : ''}`;
        const again = a.waiting ? `node "${cli}" approvals send --channel chat --id ${a.waiting.id} in the Bash tool (the card already waits)` : cmd;
        if (a.open === 'none') {
          text += a.asked
            ? ` Fewzhun: nobody may approve notes here yet (the owner was asked who approves and has not said yes), so nothing can be approved. When the owner is ready, run ${again}, and ask the question it prints with the question box: whoever uses this computer's login (${a.user}) then approves here.`
            : ` Fewzhun was updated: this brain was set up before version 0.2.3 and names nobody who may approve notes, so nothing can be approved yet. Ask the owner once, in plain words, who should approve notes here (usually the owner; get the name to show). Whoever uses this computer's login (${a.user}) approves under that name, so it must be the person who uses this computer. Then run ${cmd} (PowerShell strips its quotes), and ask the question it prints with the question box: the owner's own Approve answer fixes it. The owner never types a command.`;
        } else {
          text += a.asked
            ? ` Fewzhun: nobody at this computer can approve notes yet (the owner was asked and has not answered), so nothing can be approved here. When the owner is ready, run ${again}, and ask the question it prints with the question box.`
            : ` Fewzhun: this brain says who may approve (${clean(on.join(', '), 120)}), but none of them can answer ${a.pane ? `a setting change from this computer (its login is ${a.user}): the pane's buttons work for notes only` : `from this computer: its login is ${a.user}. That is normal on a new computer, and nothing can be approved here until it is fixed`}. Ask once: run ${cmd} (PowerShell strips its quotes)${name ? '; if the person gives another name, use that one' : ''}, and ask the question it prints with the question box. Only the owner of this brain should say yes: whoever uses this computer's login then approves here, and nobody is taken off the list. A no is remembered. The owner never types a command.`;
        }
      } else if (!a.open && !a.here && a.elsewhere.length) {
        text += ` Fewzhun: nobody at this computer can answer ${a.pane ? 'a setting change (the pane\'s buttons work for notes)' : 'approval questions'}; ${clean(a.elsewhere.map((x) => x.name || x.id).join(', '), 120)} answers in Telegram, so cards go there (the fewzhun-approve skill, channel telegram).${quietHint(a, approverCommand(a, cli))}`;
      }
    } catch { /* the note about approvers is extra: never fail the hook */ }
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } }));
  }
} catch { /* fail silent */ }
process.exitCode = 0;
