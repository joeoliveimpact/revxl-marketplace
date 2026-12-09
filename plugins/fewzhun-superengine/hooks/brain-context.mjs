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
    const text = `This workspace has a Fewzhun brain${spokes ? ` (spokes: ${spokes})` : ''}. For any question about this business (prices, procedures, policies, customers, suppliers), use the fewzhun-use skill to search the approved notes and cite them before answering; never answer such questions from general knowledge or by opening note files (drafts there are not approved). If no approved note matches, say so.`;
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } }));
  }
} catch { /* fail silent */ }
process.exitCode = 0;
