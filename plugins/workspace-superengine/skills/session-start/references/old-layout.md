# Old-layout workspaces (no `layout: 2`) ... read-only

Read this when `.claude/workspace.yml` has no `layout:` key or a number below 2. The workspace still has the old files (Checkpoint.md, ARCHITECTURE.md, PLANNING.md, GOALS.md, MEMORY.md). Session-start keeps working there, **read-only**: it reads those files and writes none of them. **Never dump this file at the user.**

Phase 0, Phase 0.5, Phase 3.5 and the Phase 4 format run as written in SKILL.md. This file replaces Phase 1, Phase 1.5 and the sources of Phases 2 and 3.

**Add one line to the brief's `Blockers`:**

> This workspace uses the old file layout. Run `/workspace-super-setup` to upgrade it: one yes, nothing lost.

Count the `<YYYY-MM-DD>-<id8>.md` files in `sessions/` (closeout writes them even on the old layout). When there are any, add to that line: *"Notes from N sessions are waiting for the upgrade."*

**Never fail on an old layout.** A missing old file is named in the brief and the run goes on.

---

## Phase 1 (old layout): read the handoff docs

Read each with the Read tool, if present: `handoff.md`, `ARCHITECTURE.md`, `PLANNING.md` (optional), `Checkpoint.md` (the window below), and `MEMORY.md` (only if today's work touches an indexed topic). A missing file gets one line in the brief.

### The Checkpoint read guard ... 5 entries, never zero

- **Split entries on the `## ` heading and on nothing else.** Real files carry two date formats, often in one file (`## 2026-08-25` and `## 08.31.26`), and a date regex that knows only one silently welds the entries it misses onto the one above.
- **Read the 5 newest entries.** Do not substitute another number.
- **Stop early at roughly 10,000 tokens.** If the next entry would cross the ceiling, stop before it.
- **NEVER read zero entries.** If the newest entry alone is larger than the ceiling, read it anyway.
- **Say what you loaded whenever it came up short of 5:** *"Loaded the 2 newest Checkpoint entries (10k ceiling); 41 older entries are in the file and were not read."* A quiet short read looks the same as a short file.

The newest Checkpoint entry may carry a `**Session log:**` path; read it only through `extract-transcript.py`, as SKILL.md describes.

### Drift check (only when Phase 0.5 ran)

With a task app on, SKILL.md's rule wins here too: the brief's open tasks and "Ready to work on" come from the app, never from `handoff.md`. Compare the app with what the Checkpoint entries say was done. Where they disagree, **surface it, do not resolve it**: show both versions and ask which is right. Fix the tracker side through the tracker if the user says it is stale. The old local files are not edited from here; if they are stale, say so and point at the upgrade.

After reading, tell the user: what the last session did (one sentence from the top Checkpoint entry), what blockers `handoff.md` flagged, and today's planned work (the app's first tasks, else `handoff.md` P0).

## Phase 1.5 (old layout): goals

Silent unless one condition is true; one line at most, in `Blockers`; never ask the goal question here. `goals.status: declined` in workspace.yml means silent, always.

1. `goals.status: deferred`, or `GOALS.md` carries a `GOALS DEFERRED` banner → *"Goals are still parked from setup. I'll walk you through them at your next session-closeout, using what you actually work on today."*
2. `GOALS.md`'s `## Primary purpose` is empty or still reads `{{PURPOSE}}`, or `## Success criteria` holds only the shipped placeholder rows (ending in a literal `…`) → *"`GOALS.md` never got filled in. Worth five minutes at closeout ... I'll propose some based on what you work on."*

First true wins. A workspace with no `goals:` block is judged on `GOALS.md` alone; do not add the block.

## Phases 2 and 3 (old layout): sources

- **Phase 2:** the verification items are the lines under `handoff.md`'s `## Verify before building`.
- **Phase 3:** the health checks are the ones documented in `ARCHITECTURE.md` or `.claude/health-checks.md`.

## Phase 4 (old layout): brief

`Last session:` comes from the top Checkpoint entry. `Ready to work on:` comes from the task app when one is on, else from `handoff.md`'s P0 list. The upgrade line rides in `Blockers`.
