# claude-workspace-superengine

> Workspace lifecycle for Claude. Scaffolds, picks up, and closes out — disciplined session continuity.

![demo placeholder](../../docs/demos/claude-workspace-superengine.gif)

---

## What this plugin does

If you've ever come back to a Claude conversation and asked _"wait, what was I doing?"_ — that's the problem this solves. By writing structured notes after every session and reading them at the start of every new one, Claude picks up exactly where you left off. No re-explaining. No lost context.

Built on top of the four `agent-optimizer` override constraints (Intent Clarification, Least Complexity, Surgical Execution, Declarative Focus). Every skill enforces these — so you get continuity AND consistent quality across sessions.

---

## Skills

### `workspace-super-setup`
**Triggers:** "set up my workspace", "scaffold this folder", "initialize a new project"

Creates eight canonical scaffold files in any folder so Claude knows where things live:
- `.claude/rules/overrides.md` — non-negotiable override constraints, loaded by the harness every session
- `CLAUDE.md` — system instructions
- `ARCHITECTURE.md` — workspace map
- `GOALS.md` — primary objectives
- `PLANNING.md` — active initiatives
- `sessions/` - one summary per session, written at closeout (it replaces the old `MEMORY.md` and `Checkpoint.md`)
- `handoff.md` — next-session priorities

Optionally chains into `anthropic-skills:setup-cowork` for plugin/connector setup.

### `session-start`
**Triggers:** "pick up where we left off", "what's the status?", "where are we?", session start

Verifies the override constraints (migrating a legacy RULES.md into .claude/rules/overrides.md when found), then reads handoff.md, the newest session summaries, `sessions/lasting.md` and the task tracker, runs any verifications flagged in handoff.md, and presents a status brief. Conditional infrastructure-health phase for workspaces with live services.

### `session-closeout`
**Triggers:** "let's wrap up", "closing out for the day", "session closeout", "save state", "I'm done for now"

Writes this session's own summary in `sessions/` (decisions, findings, fixes, changes, open items), then rebuilds handoff.md from every session's summary, so nothing open gets lost. A session with no changes still gets a short closed summary.

### `session-continue`
**Triggers:** "close out and queue tomorrow", "wrap up and start the next session", "continue this tomorrow"

Runs the full `session-closeout`, then reads back what closeout just wrote and builds the next session's kickoff prompt out of it. Spawns that prompt as a task chip you click when you're ready to start ... so the next session opens already knowing where the last one stopped.

### `revxl-vault-search`
**Triggers:** "check the vault for", "search the vault", "what does the vault say about", "test the vault connection", and any RevXL plugin that needs Joe's newest strategy material before it writes

The one way a RevXL plugin talks to the RevXL Vault (Joe's live content-strategy knowledge base at brain.engineforimpact.com) with the client's own key. Search, read, related, and a connection test that doubles as the doctor. Read-only, capped at 10 searches and 6 reads per run, every call logged to `~/.config/revxl/brain-calls.jsonl` (the ledger keeps its historical filename), and every failure degrades to the calling plugin's bundled references in plain English. Not brand-brain (your local voice profile) ... different names on purpose. A calling
plugin can steer the search by ending its question with `angles: <a>; <b>; <c>`;
those angles become the search variants instead of rewrites the skill invents.

### `session-cold-takeover` (Claude Code Desktop)
**Triggers:** "take over my old sessions", "archive my old sessions and carry the work forward", "cold takeover"

Reads idle sessions' transcripts from disk instead of messaging them, so no old session reloads its context.
Writes a report per workspace (what was done, what you decided, what is still open), then asks you once which
sessions to archive. Before archiving, it saves each one's own summary in its workspace's `sessions/` folder and
rebuilds handoff.md, so no idle session has to wake up just to close out. Archives children first, checks nothing
was archived by accident, and leaves one live top session in each workspace. Nothing is archived or written into a
workspace before your answer.

---

## Agents

### `session-curator` (Claude Code only)
**Triggers:** "checkpoint", "save progress", "save where we are but keep going", proactive when context > 50%, also manually delegatable. **Mid-session only** — end-of-session phrases route to `session-closeout` or `session-continue`.

Token-efficient session compression. Runs the full file walk in its own context window, returns a ~300-token verification table to the parent. Saves an estimated **~5K parent tokens per closeout** by keeping eight scaffold-file reads out of the parent context.

Two modes:
- **Mid-session checkpoint** — parent stays working, agent saves a recovery point
- **Full closeout** — agent walks all eight files and updates everything

Built-in override-constraint compliance self-check before returning.

### `takeover-reader` (Claude Code only)
Used only by `session-cold-takeover`. Reads one batch of transcript extracts and writes one summary file. The
`takeover-guard` hook blocks it from writing anywhere else.

---

## The brain-nudge hook

A two-state safety net for the Vault checks built into the RevXL content plugins.
State one: one of the 33 content-drafting skills runs (32 generators plus the email
story intake), and the hook notes which, for this session. State two: the next Write or Edit
arrives and no Vault call has been logged since that skill started, so the hook adds
one line of context asking for a `revxl-vault-search` call before the draft, or a
`Vault: skipped (...)` line saying why not (the plugins' own trigger points still
print `Brain:`; either satisfies the hook, which reads the ledger, not the line). A
failed Vault call still counts: the question is whether the
Vault was checked, not whether it answered.

It speaks once per generator run, never blocks a Write, never returns a permission
decision, and says nothing at all when anything goes wrong (no perl, no home
directory, an unreadable or unparseable ledger). The trigger points written into
each plugin are the mechanism; this is the belt to their suspenders.

State lives in `~/.config/revxl/brain-nudge/<session>.json`, read against
`~/.config/revxl/brain-calls.jsonl` ... the ledger `revxl-vault-search` already
writes on every call.

**Claude Cowork never loads plugin hooks**, so the nudge runs on Claude Desktop and
Claude Code only. Nothing is lost on Cowork beyond the reminder: each plugin's own
Vault trigger points are skill text, which Cowork does load.

**Update notice:** the same plugin's session-start hook compares the version of each
plugin you have installed with the version the marketplace clone on your machine
holds, and names any the clone has moved past, one line each, so an out of date
plugin says so instead of waiting to be noticed. It needs that clone present locally
and, like the nudge, says nothing at all when it cannot be sure.

---

## Quick install

### Claude Desktop
1. Customize → Skills → **+** next to "Personal plugins"
2. Paste: `joeoliveimpact/revxl-marketplace`
3. Click Sync → click **Install** on `claude-workspace-superengine`

### Claude Code
```
/plugin marketplace add joeoliveimpact/revxl-marketplace
/plugin install claude-workspace-superengine@revxl-marketplace
```

Full step-by-step in the [marketplace INSTALL guide](../../README.md#install).

---

## How to use it

Just talk to Claude naturally:

| Say this | What happens |
|----------|--------------|
| "set up my workspace" | workspace-super-setup scaffolds the 8 files |
| "what's the status?" | session-start reads handoff + briefs you |
| "close out the session" | session-closeout writes checkpoint + handoff |
| "checkpoint mid-session" | session-curator saves progress without ending |
| "take over my old sessions" | session-cold-takeover reads idle sessions from disk, then archives on your yes |

You don't need command names. The triggers match how people actually talk.

---

## Design principles

- **One source of truth per concern.** `.claude/rules/overrides.md` owns rules. ARCHITECTURE.md owns the map. handoff.md owns next-session priorities. No file blurs roles.
- **One record per session, a generated brief.** Each session writes its own summary in `sessions/` and never edits another's. handoff.md is built from all of them.
- **Never edit `.claude/rules/overrides.md`** unless explicitly asked. Constraints are deliberate, not curatorial.
- **Verifiable scaffolding.** Either all eight files exist, or none — no partial state.

---

## Dependencies

- **Recommended:** `agent-optimizer` skill (provides the canonical override-constraint content). If absent, workspace-super-setup writes an inline backup version.

---

## Compatibility

| Platform | Skills | Agents |
|----------|--------|--------|
| Claude Desktop | ✅ | n/a (Desktop doesn't run agents) |
| Claude Code (CLI / desktop / IDE) | ✅ | ✅ |

---

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

MIT — see [LICENSE](LICENSE).

## Part of

[revxl-marketplace](../../README.md) — REVXL's curated Claude superengine catalog.
