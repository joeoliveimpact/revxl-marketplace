---
name: session-start
description: Loads context at the start of a working session ... verifies the override constraints (migrating a legacy RULES.md into .claude/rules/overrides.md when found), checks the task tracker, reads the newest session summaries, sessions/lasting.md and handoff.md, and surfaces priorities for this session. Use when the user starts or resumes work. Trigger phrases include "let's start the session", "pick up where we left off", "what was I working on", "session start", "/session-start", and any opening message that suggests the user is resuming work without saying so explicitly (e.g. "morning", "back at it"). Replaces the legacy /session-pickup command.
---

# Session Start Procedure

Run at the start of every session. Don't start building until Phase 0 and Phase 4 are done.

## Compaction guard ... re-invoke this skill if the session compacted

After a context compaction the skill body is re-injected **cut to roughly its first 5,000 tokens**, so later phases silently vanish. **If the session has compacted since you invoked this skill, invoke it again before relying on any phase below.** A phase that seems to be missing is the symptom, not a phase that does not exist.

## What one run produces (the output contract)

- **One status brief** in the Phase 4 format, then end the turn and wait for direction.
- **It reads; it does not write**, with two narrow exceptions: Phase 0's one-time legacy `RULES.md` migration (Code only), and a fix the user approves when the drift check asks which side is right.
- **It never fails.** A missing file, an unreachable tracker or an old layout becomes one line in the brief, never an error that stops the run.

## On entry: settings, layout, and "not set up"

**Foreign workspace first.** Code: run `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/upgrade_layout.py" detect "<workspace>"`. Cowork: Glob the root for `firm.config.json` (Clawyer), or two of `coach-profile.md`, `pipelines.md`, `follow-up.md`, `client-roster.md`, `attention-needed.md`, `automation-inventory.md` (GoHighLevel). Foreign: say "This folder belongs to another plugin; workspace-superengine stays out of it." and stop. Nothing below runs there, the `RULES.md` migration included. On layout 2, any `fingerprint:` line from `detect` other than `.claude/workspace.yml` is a retired file that came back: one `Blockers` line, `<file> is back, but layout 2 retired it and nothing reads it.`

Read `.claude/workspace.yml` once:

- **`environment: code`** → use Bash freely (`test`, `git`, service probes). **`environment: cowork`** → no Bash: use Read, Glob, Grep for files, and treat service, git and MCP probes as advisory (show the command, do not run it).
- **File missing or unreadable** → cowork-safe behaviour, and say: *"Workspace config not found ... running in safe mode."*
- **`verbosity: beginner`** → say this first, then go on. Otherwise stay quiet.
  > Welcome back. I'll spend a minute reading your recent session notes, your open to-do list and your workspace goals so I know where we left off. Then I'll tell you what's ready to work on.
- **`layout: 2` or higher** → run the phases below as written.
- **No `layout:` key, or a lower number** → an old-layout workspace. Run Phase 0 and Phase 0.5 as written, then follow [references/old-layout.md](references/old-layout.md) for Phases 1 to 1.5 and the sources of Phases 2 and 3. It is read-only and adds one line offering the upgrade. Never fail on an old layout.

**"Not set up" means no `CLAUDE.md` AND no `.claude/workspace.yml`.** Then say the folder isn't set up as a workspace, suggest `/workspace-super-setup`, and stop. A missing `handoff.md`, summary or `Checkpoint.md` is never by itself "not set up".

**Borderline prompt?** If it could fit this skill or could just want a quick answer, ask first: *"Looks like you're starting fresh ... want me to run `/session-start` to pull priorities from your session notes and handoff? Or do you already know what you're working on?"* An explicit `/session-start` skips the question.

---

## Phase 0: Override constraints ... non-negotiable

**Always first.** The four override constraints (Intent Clarification, Least Complexity, Surgical Execution, Declarative Focus) govern every action this session. Check in this order:

1. **`.claude/rules/overrides.md` exists** → Code: the harness already loaded it; do not re-read it, state one line (constraints active via rules file) and move on. Cowork: Read the file; harness rules loading is unverified there, so the Read IS the load. **If a root `RULES.md` ALSO exists**, it is stale: say so in one line. Code: retire it by the "retire a stale copy" path in [references/rules-migration.md](references/rules-migration.md), which never rewrites `overrides.md`. Cowork: nothing can be moved, so say the root copy is stale and leave it for the next Code session. Never leave both copies live, and never silently ignore it.
2. **Legacy: root `RULES.md` exists and `.claude/rules/overrides.md` does not** (Code only) → migrate it now, once, by the "migrate" path in [references/rules-migration.md](references/rules-migration.md). For THIS session, apply the constraints from the `RULES.md` you just read. Cowork: skip the migration (no reliable file moves); read whichever file exists and apply it.
3. **Neither file exists** → flag it now. Suggest `/workspace-super-setup` to scaffold the workspace, or `/agent-optimizer` to load the constraints into context directly.

---

## Phase 0.5: Tracker review ... the source of truth (conditional)

**Runs BEFORE the local files are read.** Where a tracker is configured, it is the record of record for what is open, done and in progress. Local files are written by whoever closed out last and go stale the moment work happens elsewhere; reading them first anchors the brief to the weaker source.

Runs **only if** `.claude/workspace.yml` has a `linear:` block with `status: configured` or `tracking: on` (the same test closeout and build_handoff use). Anything else, or no block → skip silently. The trigger is the per-workspace binding, NOT a bare MCP connection: the Linear MCP is shared across every workspace, so "is Linear connected?" is true everywhere and scopes nothing.

1. Read the `linear:` block: `team`, `project` (and their ids), and `scope` if present.
2. **Health check:** load the deferred tool whose name ends in `__list_issues` (the Linear MCP can register under a random id, so a search for "linear" finding nothing does not mean it is down) and call it on the configured team and project. Configured but not connected → one line (`Linear configured but MCP not connected ... issues not pulled`), the brief is built from local files alone, and the run goes on. **Never fail session-start over Linear.**
3. Pull open issues (non-completed states): by default filtered to the configured `project`; with `scope: team` (a block with a `team` and no `project`), filtered to the team and grouped by project. Summarize the total and the top few by priority and status.
4. Carry the summary into Phase 1's drift check and the Phase 4 brief.

**Look up projects and teams by ID, not by name**, where the config has one: a name lookup can silently return empty and read as "nothing open". **Cowork:** the Linear MCP works in Claude Desktop when connected; if not, treat it as advisory.

---

## Phase 1: Read the session record

Read with the Read tool (works in both environments). Treat a missing file (Glob finds nothing, or Read returns not-found) as missing, say so in the brief, and go on.

1. **The newest session summaries.** A summary is a file named `<YYYY-MM-DD>-<id8>.md` directly inside `sessions/`. Skip `sessions/archive/`, `kickoff-*`, legacy `session-summary-*` and `lasting.md`. Order them by the frontmatter `updated:` value, newest first.
   - **Read the 5 newest.** Do not substitute another number.
   - **Stop early at roughly 10,000 tokens** (estimate a file as its bytes divided by 4). If the next summary would cross the ceiling, stop before it.
   - **NEVER read zero.** If the newest summary alone is over the ceiling, read it anyway. Some history beats none.
   - **Say what you loaded whenever it came up short of 5:** *"Loaded the session notes of the 2 newest sessions (10k ceiling); 14 older ones were not read."* A quiet short read looks the same as a workspace with only 2 sessions, and nothing downstream can tell them apart.
   - No summaries yet (a newly set up or newly upgraded workspace) is normal: say "No session notes yet" and go on.
2. **`sessions/lasting.md`**: the decisions and findings that stay true beyond one session, generated from every summary's `[lasting]` items, newest first. Read from the top and stop at roughly 3,000 tokens (bytes divided by 4); if you stop early, say how many lines were not read.
3. **`handoff.md`**: the generated list of every open item (a "Do first" block of every open P0, then top session first, side sessions under their own headings, each with its age, items open over 30 days in a Stale group at the bottom, then one tracker line), plus anything the owner keeps outside the generated markers. **Check it is current:** its header says `from N summaries (sessions/ and sessions/archive/)`; count every `<YYYY-MM-DD>-<id8>.md` in `sessions/` and `sessions/archive/` (import files count, `kickoff-*`, legacy `session-summary-*`, `*-imported-*` and `lasting.md` do not). A different number, no generated part, or a hand-written one (its first line inside the markers starts `Generated by hand`) means it is stale: say so in `Blockers` and take the open items by the open rule, from every `<YYYY-MM-DD>-<id8>.md` in `sessions/` and `sessions/archive/` (not only the ones read above): every top-level `- ` line starting with an `OI-` item under `## Open items`, any checkbox, minus the ids named by a `- closes:` line under `## Open items`.
4. **`CLAUDE.md`'s `## Goals` and `## Workspace` sections.** Code: CLAUDE.md is already loaded, so use those sections from context. Cowork: Read it.

**Last session's transcript, only when you need it.** Each summary's frontmatter has a `transcript:` path. Never read that `.jsonl` raw; it is mostly tool output. Run `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/extract-transcript.py" <path>`, which prints only the conversation. Worth it only when the summaries and the handoff disagree, or a decision needs its reasoning back: session-start is a briefing, not a reconstruction. No Bash, no path, or an empty result: `${CLAUDE_PLUGIN_ROOT}/references/transcript-filtering.md`.

### Drift check (only when Phase 0.5 ran)

Compare the tracker with the open items. The open items are `handoff.md`'s generated list, or the summaries' items when item 3 found it stale. Look for an issue marked Done that is still an open item, an open P0 with no matching issue, or tracker work this week that no summary mentions.

**Surface it; do not silently resolve it in either direction.** Show both versions and ask which is right. The tracker is the default authority for *reporting* state, but the local side may be the correct one: work that got done and never filed, or a step the process dropped. Then fix the stale side. A tracker fix goes through the tracker. A local fix goes into THIS session's own summary at closeout (a `closes:` line or a new open item), never into another session's summary. Work done in another workspace still counts: a tracker spans workspaces and these files do not, so an unexplained gap usually means exactly that.

After reading, tell the user: what the last session did (the newest summary's `title:`), how many items are open and which are P0, and what looks like today's work.

---

## Phase 1.5: Goal check (silent unless something is actually wrong)

**The default outcome is total silence.** No "goals look fine", no reassurance line, no row in the brief. A check that speaks every session gets tuned out, and then nobody reads it on the one session where it mattered.

Read `CLAUDE.md`'s `## Goals` section and the `goals:` block in `.claude/workspace.yml`, if it has one. Check in order; **first true wins; never more than one line**, and that line goes in the brief's `Blockers`:

- **`goals.status: declined` → silent, no matter what else you see.** The user asked to be left alone about goals, and that beats any other marker.
- **Condition 1: goals were parked at setup** (`goals.status: deferred`) → *"Goals are still parked from setup. I'll walk you through them at your next session-closeout, using what you actually work on today."*
- **Condition 2: goals are missing, blank or still placeholder** (no `## Goals` section, an empty one, or one still holding template placeholder text such as `{{...}}`) → *"Your workspace has no real goals written down yet. Worth five minutes at closeout ... I'll propose some based on what you work on."*

**Informational only: never ask the goal question here.** Asking before any work has happened today is the exact bug deferred goals exist to fix. Session-start never edits goals. If the user themselves asks to set or revisit goals, that is session-closeout's "Goals" step (its `references/goals-check.md`, "Reopen after a decline"); you still never raise it first. A workspace with no `goals:` block is judged on the `## Goals` section alone; do not add the block. Whether today's work contradicts the goals is checked at closeout, when there is work to compare.

---

## Phase 2: Verify anything the handoff flagged

The verification items are the "Verify before building" lines in CLAUDE.md's `## Workspace` section, plus any `## Verify before building` section the owner keeps in `handoff.md` outside the generated markers. None → skip Phase 2.

- **Code:** run each verify command with Bash and record the actual result.
- **Cowork:** show each command as a quoted block, ask the user to run it and paste the result, and mark it "user-verified" or "unverified". Do not silently skip.

**A failed item goes in the brief's `Blockers`** as `<command>: <result>`; do not start building until the user has seen it. In Cowork, "failed" includes "user declined to verify".

---

## Phase 3: Workspace-specific health

**Code:** run the checks documented in `CLAUDE.md`'s `## Workspace` section or `.claude/health-checks.md` (for example `systemctl status`, `docker ps`, curl probes against MCP server URLs, API key smoke tests).

**Cowork:** advisory only. Read `.claude/health-checks.md` if it exists and show its checks as a checklist without running them. For MCP servers, list them and note: "Cowork cannot probe these directly ... confirm in Claude Desktop's MCP panel."

Pure-document workspaces skip Phase 3 in both environments.

---

## Phase 3.5: Sweep background processes left by earlier sessions (Code only)

Closeout stops what its own session started, but it never runs when a session crashes, is killed or is closed by shutting the window. This phase catches what those sessions left behind.

**Cowork:** cannot run (no Bash). If the user asks, say plainly that background process checks only work in Claude Code. Never report it as clean.

**Code:**

1. Run `bash "${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd" process-ledger list`. **Nothing printed, or an error instead of a report** → fall back to the path stored in `~/.claude/workspace-superengine/process-ledger/cli-path.txt`. If neither works, say the check could not run. **Silence is not "nothing found".**
2. Output starting with `PROCESS LEDGER UNAVAILABLE` → one line in `Blockers`, in the tool's own words. Check the `Workspace:` line names this workspace before trusting anything under it; quote the `Resolved by:` line when it looks wrong.
3. Nothing recorded → say nothing. That is the normal case.
4. Entries listed → one line in `Blockers`, then stop: *"2 background processes from earlier sessions are still running (about 220 MB). Say the word and I will show you the list."* Never stop anything here on your own initiative. If the user asks, follow session-closeout's "Background processes" step exactly: same list, same explicit consent, same consent token, and a skipped process stays alive.

The sweep reports five states (`STOPPABLE`, `OTHER-WINDOW`, `MISMATCH`, `MACHINERY`, `GONE`); session-closeout's "Background processes" step describes them. Only `STOPPABLE` is ever something the user could act on. `MISMATCH` (the pid now runs something else, usually a reused number on Windows) is reported and never acted on. `MACHINERY` is Claude's own plumbing, refused on purpose; it is not a finding, so keep it out of `Blockers`.

---

## Phase 4: Present the status brief

```
SESSION START ... {date}

Linear: {N open ... top: ID title (priority, status); or "MCP not connected ... brief built from local files only"}

Last session: {the newest summary's title} ({its date}, {id8})
Open items: {N open across M sessions; P0: K}
Verification: {all passed / X failed / none listed}

Blockers:
  1. {blocker ... action needed}

Drift: {none / "Linear shows X, the session notes say Y ... which is right?"}

Stale: {N open items are over 30 days old: <ids>. Still wanted, or close them at closeout?}

Ready to work on:
  1. {first P0 open item from handoff.md}
  2. {second}

Where do you want to start?
```

- Omit the `Linear:` line when the workspace has no `linear:` block; no "not configured" noise.
- Omit the `Drift:` line when there is nothing to report.
- Omit the `Stale:` line when handoff.md's Stale group is empty. It is the only time session-start asks about stale items; a "close them" answer becomes `closes:` lines in this session's summary at closeout.
- Goals never get a line of their own. When Phase 1.5 fired, its one line rides inside `Blockers`; otherwise nothing about goals appears anywhere.

End your turn. Wait for direction before starting work.

---

## When to skip phases

- **Pure-document workspace** (no servers, no MCP) → skip Phase 3.
- **Continuing a session in the same window** (no break) → skip session-start and just continue.
- **Brand-new folder** → run `/workspace-super-setup` instead.

## Common failure patterns to check

If today's work touches any of these, verify before building:

- **Stale references:** grep `.claude/rules/overrides.md`, `handoff.md` and the newest summary for path strings, and confirm each path exists (Glob in Cowork, `test -f` in Code).
- **Drift between the record and reality:** "service X is running" claims that do not match the actual state.
- **Context bloat:** large folders advertised in system prompts (skills/, memory/ inside agent workspaces).
- **Credential expiry:** API keys and tokens that may have rotated.
