# Jev, or the rubric — the route an unnamed ask takes

A named play, and a search ask that names a platform to look on, are settled in SKILL.md and never get here.
Any other ask follows the suggest hook's note, whose
last line is `jev: on` (with an ask file) or `jev: off`. Jev runs as
`node "${CLAUDE_PLUGIN_ROOT}/hooks/jev.mjs" <mode> "<ask file>"`.

1. **`jev: off`** — the no-key path, no Jev call: the rubric, the router and the menu order in
   [references/elicitation.md](elicitation.md).
2. **`jev: on`, or no note** — Write `{"ask": "<their words>"}` to the ask file (no note:
   `~/.claude/revxl/jev-ask.json`) with the Write tool, then run mode `intake`. By its `next`:
   - `not_research` → leave the flow.
   - `missing` → one `AskUserQuestion` for it, then at most one re-intake with the answer
     added; then go on with what there is (still `missing` counts as `none_fit`). On a search or "what
     are people saying" ask, an answer naming a platform goes back to SKILL.md's rule: its own search, no menu.
   - `package` → add its `"row"` to the file with the Write tool, run mode `worth`.
   - `none_fit` → mode `cuts`, then `GET /v1/utility/plan` and `GET /v1/utility/estimate`
     using the two plain curls and failure rule in [references/elicitation.md](elicitation.md).
     Dispatch `agents/research-router.md` with the `survivors`, the absolute paths of both
     saved replies (neither on failure), and the absolute `${CLAUDE_PLUGIN_ROOT}/…` paths for
     its usual files. Add its `options[]` to the file as `"options"` with the Write tool, run
     mode `worth`. When displaying an option, match its id to the original router option and
     print any estimate-difference note verbatim beside its price, including in the fallback menu.
   For search asks, before showing options ask once: **Does recency matter here, or is this general research?**
   Use the four choices and routine rule in [Depth & freshness](elicitation.md).
3. **The menu** is the go popup in SKILL.md: worth's first three `options` not `free`, in its order
   (the recommendation with its `levelText` as the reason, the strongest, one more), then
   **None of these — just the free path**, with the reason if `free` is recommended. Each: one
   sentence from its `label`, a `quote.low`–`ceiling` cr range, and "may stop to confirm
   along the way" when `mayStop`. Only `free` options: no menu, run the free path. The pick is
   the go. Goal and End product are not asked on this path.
4. **A failure** (non-zero exit): at intake, the no-key path; after it, the row's options from
   `references/packages.json` (for `none_fit`, the router's), strongest first, asking nothing
   new. Exit 3 says nothing; 4, 5 or 6 say one plain line, once per conversation: *"OpenRouter
   key rejected / out of credit / Jev unavailable — using the standard picker"*.
