---
name: session-continue
description: Use at the very end of a working session when the user wants the NEXT session teed up, not just logged ... runs the full /session-closeout, then auto-builds a kickoff prompt from the files closeout just wrote and spawns it as a task chip the user clicks once to start fresh with inherited context. Trigger phrases include "/session-continue", "wrap up and set up tomorrow", "close out and queue the next session", "I'm done, get the next one ready", "hand this off to a fresh session", "continue this tomorrow", "start a new session with this context", and any wrap-up request that also asks for the next session to be prepared. If the user only wants state saved with no follow-on session, use /session-closeout instead.
---

# Session Continue ... close out, then tee up the next session

## Compaction guard ... re-invoke this skill if the session compacted

After a context compaction the skill body is re-injected **cut to roughly its first 5,000 tokens**, so later steps silently vanish. **If the session has compacted since you invoked this skill, invoke it again before relying on any step below.** A step that seems to be missing is the symptom, not a step that does not exist.

## What one run produces (the output contract)

One command, one run. When it is done, all four of these are true:

1. `workspace-superengine:session-closeout` has run in full, and this session's summary (`sessions/<date>-<id8>.md`) says `status: closed`.
2. The next session's opening message is saved at `sessions/kickoff-<date>-<id8>.md` (same date and id8 as the summary).
3. That message is on a task chip titled `START LOCALLY → <mission title>`.
4. The user got one or two lines saying what is on the chip.

**The chip click is the only human gate.** A question asked inside a step picks which path that step takes; it never ends the run. If you are about to say "ready for Step 2 whenever you are", that is the bug: the user typed one command so they would not have to drive the rest. Closing out and stopping is what session-closeout alone is for.

**Below layout 2** closeout still writes this session's summary but rebuilds no handoff, so the handoff check is skipped (Step 0).

**Zero hand-authoring.** Nobody writes a kickoff prompt by hand, and nobody re-explains yesterday to a fresh Claude. Every field comes from files on disk.

---

## Step 0: Before anything runs

0. **Foreign workspace?** Run `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/upgrade_layout.py" detect "<workspace>"`. `state: foreign`: say "This folder belongs to another plugin; workspace-superengine stays out of it." and stop, writing nothing.
1. **Read `.claude/workspace.yml`.**
   - `environment: cowork` → say *"This needs Claude Code (the Desktop Code tab or the CLI): Cowork can't read the session id that names this session's notes."* and stop.
   - `verbosity: beginner` → say this first, then go on. Otherwise stay quiet.
     > I'll do the normal wrap-up first, which saves a short record of today's session. Then I'll write the opening message for your next session and put it on a button. Tomorrow you click it once and the new Claude already knows where we left off.
2. **Layout gate.** `layout: 2` or higher → go on.
   - No `layout:` key, or a lower number → go on: closeout still writes this session's summary (a new file) and skips the handoff rebuild. Skip Step 1's handoff check, and in the read order mark `handoff.md` **OLD LAYOUT ... not built from the summaries**. Say once: *"Old file layout: /workspace-super-setup folds these notes in."*
   - No `.claude/workspace.yml` at all → *"This folder isn't set up as a workspace yet. Run `/workspace-super-setup` first."* Stop.
3. **This session's id.** Code: `echo $CLAUDE_CODE_SESSION_ID`. id8 is its first 8 characters. This session's summary is the one file matching `sessions/*-<id8>.md` or `sessions/archive/*-<id8>.md` (Glob); use the path found wherever this skill says `sessions/<date>-<id8>.md`. Found by id, never by date; never read another session's summary as this one's. No match: the app may have given this session a new id on resume, so look up its earlier ids by `${CLAUDE_PLUGIN_ROOT}/skills/session-closeout/references/desktop-record.md`, steps 1 to 3. **No id** → go to the "No session id" row in Step 4.

**Borderline request?** If the wrap-up could be a plain closeout or a closeout plus a queued session, ask first: *"Want the plain wrap-up (`/session-closeout`), or wrap up **and** queue tomorrow's session as a one-click chip (`/session-continue`)?"* An explicit `/session-continue` skips the question.

---

## Step 1: Run session-closeout, in full, unchanged

**First, check whether closeout already ran this session.** Read the frontmatter of this session's summary.

| What you found | What to do |
|---|---|
| `status: closed` | Closeout already ran this session. Ask (below). The default is skipping to Step 2. |
| `status: in-progress` (a mid-session checkpoint), or no file | Closeout has not run. Invoke it now. |

The ask, because a real round of new work and a double run look the same from disk and only the user knows which this is:

> "Closeout already ran this session and wrote `sessions/<date>-<id8>.md`. Do you want me to skip straight to building the kickoff prompt from it, or has there been more work since that needs closing out again?"

**Whichever way they answer, continue through Step 3 in the same turn.** Skipping means going to Step 2 now. More work means running closeout, then Step 2.

**Call the Skill tool with `workspace-superengine:session-closeout`** and let it run its whole procedure. Three rails:

- **Make the call; do not describe it.** The only evidence closeout ran is what it wrote.
- **Use the namespaced form exactly.** This plugin ships no `commands/` folder, so a bare slash string names nothing verified.
- **Do not reimplement, skip or quick-mode any of it.** Closeout owns the summary, the handoff rebuild, the tracker sync and the commit. This skill's whole input is what closeout puts on disk.

**Then check the receipt.** Re-read this session's summary.

- **`status: closed`** → go on to the handoff check.
- **Anything else** → say it plainly: *"Closeout reported back, but this session's notes are not marked closed, so it did not finish. Anything I build now would be built on out-of-date notes."* Go to Step 4's "Closeout did not complete" row. Never proceed on the assumption that it worked.

**Handoff check.** Closeout marks the summary closed before it rebuilds `handoff.md`, so a run that died in between leaves a closed summary over an old handoff. Read `handoff.md`: it must contain `<!-- wsse:handoff:start -->`, its header's `from N summaries (sessions/ and sessions/archive/)` must equal your own count (count every `<YYYY-MM-DD>-<id8>.md` in `sessions/` and `sessions/archive/` (import files count, `kickoff-*`, legacy `session-summary-*`, `*-imported-*` and `lasting.md` do not); a hand-written one, whose first line inside the markers starts `Generated by hand`, does not match), and every open item in this summary that no `closes:` line closes must appear in it by id (`OI-<id8>-<n>`).

- **It does** → Step 2.
- **It does not** → rebuild the handoff only. Never re-run closeout for this. `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/build_handoff.py" "<workspace root>" --require-layout`. It rebuilds from every summary, so running it again is safe. Exit 0 → check once more; still off → treat it as stale, as below, and say so once. Never a second rebuild. Exit 2 → Step 4's "Closeout did not complete" row, quoting the script's one-line message. Any other exit (127: no Python; 3: the markers need fixing by hand, so tell the user; 4: handoff.md is locked or read-only) → go on to Step 2 with handoff.md marked stale, quoting its one stderr line: take the open items by the open rule, from every `<YYYY-MM-DD>-<id8>.md` in `sessions/` and `sessions/archive/`: every top-level `- ` line starting with an `OI-` item under `## Open items`, any checkbox, minus the ids named by a `- closes:` line under `## Open items`, and in the read order mark `handoff.md` **STALE ... read the summaries in `sessions/` and `sessions/archive/` instead**.

If the user aborts closeout, a write fails, or they say "skip the closeout, just make the chip", do not carry on as if it ran. Go to Step 4.

---

## Step 2: Build the kickoff prompt FROM THE FILES ON DISK

### 2a ... re-read, do not remember

Re-read with the Read tool, even though closeout just wrote these. Build no part of the prompt from what you remember of the conversation.

1. This session's summary, `sessions/<date>-<id8>.md`, whole file.
2. `handoff.md`, the generated part and anything the owner keeps outside the markers.
3. The transcript at the summary's `transcript:` path, **conversation layer only**: `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/extract-transcript.py" <path>`. Never read the raw `.jsonl`; most of it is tool output. A `none` or missing path, or an empty result: `${CLAUDE_PLUGIN_ROOT}/references/transcript-filtering.md`.

**The summary and handoff decide; the transcript explains why.** The transcript weights every reversed call and abandoned approach the same as the conclusions that survived, so a prompt built from it can bring back something this session deliberately killed. Take every field from the summary and handoff per the field map. Use the transcript only to add the reasoning behind them.

**Where they disagree, say so; do not pick a winner.** That check exists nowhere else:

> The summary says the phase manifest ships as designed, but the log shows we cut it later in the session. Which one should tomorrow's prompt carry?

**Then check every file the read order will cite**: each path under `## Changes` (skip lines that say the file was deleted) and the summary itself. Use `wc -c`.

- **Missing**: no file at that path.
- **Stub**: under 200 bytes, or fewer than 3 non-empty lines. The threshold is written down so it cannot drift: a file a session is told to read for context is a paragraph at minimum.
- **Real**: anything else.

Never repeat a description of a file as true when the file does not back it up. Keep the description and mark it against what is on disk (Read order row below).

**Disk, not memory:** the user can audit a file, never a memory. If a field is not in the files, it does not go in the prompt. Caught supplying a detail from memory? Stop, say so, and offer to add it to this session's summary first, then rebuild the prompt.

### 2b ... the field map

"Still open" means: an `OI-` item in this summary's `## Open items` (checkbox ignored), with no `closes:` line naming its id in any summary, and listed in `handoff.md` unless that is marked stale or old layout. One closed as `moved to <app> as <id>` is still open, in the task app. **A missing source never produces an invented value; it produces a named gap in the prompt itself.**

| Field | Source | If the source is missing or empty |
|---|---|---|
| **Mission** | This session's first still-open item, highest priority first (P0, then P1, then P2 or no priority; file order within a priority), verbatim without the checkbox and id (moved to the task app: with its id there). Plus the summary's `title:` for one line of context. | `MISSION NOT SET ... this session left no open items.` Set the thin flag. Do not borrow another session's item; the read order names the list. |
| **Deliverable** | The outcome named inside the mission item: the file, artifact, decision or state it produces. Quote a path if it names one. | `Deliverable not stated. Agree what "done" looks like before building.` Set the thin flag. Do not guess the artifact. |
| **Read order** | The summary path; the transcript path if it exists; `handoff.md`; then each `## Changes` entry in order with its note. Every entry carries the 2a disk check: a missing file gets `**MISSING from disk.**` right after its description, a stub gets `**UNVERIFIED ... the file on disk is <N> bytes, a stub, not what this describes. Check before building on it.**` In the entry itself, never only in a footnote. | `## Changes` says `- none` → `This session changed no files.` A real answer; no thin flag. |
| **Step-0 batch** | This session's other still-open items that are phrased as a decision or contain **confirm** or **resolve**, verbatim. | `No open decisions. Go straight to the mission.` A real answer; no thin flag. If the mission is also not set, write `No open decisions were recorded either.` |
| **Settled last session** | The summary's `## Decisions`, verbatim, `[lasting]` tags kept. | `- none` → `No decisions were recorded.` No thin flag. |
| **Hard rails** | The "Verify before building" lines in CLAUDE.md's `## Workspace` section, plus any `## Verify before building` section in `handoff.md` outside the generated markers (an imported old handoff keeps its prose below the end marker), **verbatim**. | `No pre-build checks were recorded.` No thin flag: many workspaces have none, so its absence is normal. |
| **Skills** | `/session-start` always first. Then one skill when the mission names its mode: "plan" → `/workspace-plan`; "verify" → `/workspace-verify`; "clean up" → `/workspace-cleanup`; "brainstorm" → `/workspace-brainstorm`. Anything else, "build" included: no second skill. | `/session-start` alone. Normal; no thin flag. Do not invent a second skill. |

**Verbatim means verbatim** for rails and decisions: same words, same commands, same order. Rewording a safety rule is its own hazard.

**One exception: rules are verbatim, state is re-derived.** A commit hash, a pinned version, or a claim that a binary or service EXISTS is never copied into the prompt as fact. Emit the command that re-derives it (`build from the current tip ... re-derive it: git -C <repo> log --oneline -1`) or hand the check forward (`confirm the installed version before relying on it: graphify --version`). If you probed it, say so and how. The measured incidents behind this: `${CLAUDE_PLUGIN_ROOT}/references/state-not-fact.md`.

### 2c ... route detection, stated and never guessed

The chip's click is where the user picks **local**, **worktree** or **cloud**, and the UI default is **Start with worktree**. Run both checks and write one `Route:` line with what you found. **Run both even when the first already rules something out**; if both fire, both reasons go in the line.

1. **Is the workspace root a git repo?** `git -C "<workspace root>" rev-parse --git-dir`. Not a repo → `Route: this workspace is not a git repo, so "Start with worktree" will not work. Choose **Start locally**.`
2. **Does the mission need something only this machine has?** Scan the Mission, Deliverable and Hard rails for absolute local paths (a drive letter, `~/...`, or a path rooted at `/`), SSH, a Tailscale hostname or tailnet IP, `localhost`, a locally installed CLI, a local `.env` or credential file, or a local MCP server. Found → `Route: cloud will not work for this one ... <the specific thing>. Choose **Start locally**.` Name the thing. What the scan found is a string in prose, not a thing on this machine: probe what you cheaply can (`which <cli>`, `test -f <path>`, or Glob) and say what you found, or phrase it as a pointer: `the record names ghl-cli, which would make this local-only. Not probed ... confirm it before building.`
3. **Both clean** → `Route: local or worktree both work. Worktree keeps this branch isolated.`

A check that could not run is said in place: `Route: I could not confirm whether this folder is a git repo, so I can't tell you whether worktree will work. Start locally if you're unsure.`

### 2d ... the thin flag, and why it is loud

A thin prompt still reads fine and sends the next session somewhere nobody chose, so thinness is announced twice: to the user now and inside the prompt.

The flag is set when any field hit a branch above marked "set the thin flag", or when **half or more** of the cited files came back missing or stub. Then put this block directly under the prompt's title:

```
> **HEADS UP ... THIS PROMPT IS THIN.**
> Missing from the record: <named fields, comma separated>.
> Not backed by disk: <cited files that came back stub or missing, comma separated>.
> These were never written down, not considered and dropped. Do not infer them and
> do not start building on a guess ... ask first.
```

**Print each of the two middle lines only when it has content.** An empty line teaches the reader to skim the block. Fields the map calls real answers are never named as gaps.

And say one line to the user before spawning, for example: *"Chip is ready, but it's thin ... this session left no open items, so tomorrow's session has no mission. Want to name one now, or start thin?"*

### 2e ... assemble

Assemble the fields into the exact shape in [references/kickoff-prompt-template.md](references/kickoff-prompt-template.md), the output contract for the prompt. It also holds the title rule and why the absolute workspace path is required.

---

## Step 3: Write the prompt to disk, then spawn the chip

**Write it first**: `sessions/kickoff-<date>-<id8>.md`, with the same date and id8 as the summary. A rerun in the same session overwrites this session's own kickoff file and never touches another session's. A chip is not durable (unclicked, dismissed, lost with the session), and disk is auditable while a chip is not.

Then spawn it with `spawn_task`, title prefixed **`START LOCALLY → `**:

```
title:  START LOCALLY → Finish the process-ledger consent token
prompt: <the assembled text from 2e>
```

Keep the prefix even when 2c found worktree would work: the user may read only the button, and one consistent title beats one that changes shape. The click is the only human gate; reaching it is the finish line.

Then tell the user in one or two lines:

> Tomorrow's session is queued: "Finish the process-ledger consent token". Click it when you're ready ... pick **Start locally**, which lives behind the small dropdown arrow on the chip, not on the main button. This workspace isn't a git repo, so worktree won't work. The prompt is also saved at `sessions/kickoff-<date>-<id8>.md` if you want to read or edit it first.

---

## Step 4: The degraded branches

Something will be missing sooner or later: no session id, closeout aborted, the handoff not rebuilt, no open items, `spawn_task` unavailable, the prompt not writable. Every one has a written branch that says something readable: [references/degraded-branches.md](references/degraded-branches.md). **Never invent a degraded path that is not in that file.**

---

## Verification before you report done

1. Does `sessions/kickoff-<date>-<id8>.md` exist? Check it; do not assume.
2. Was every field built from files re-read off disk, not from this conversation?
3. Does the prompt carry the **absolute** workspace path?
4. Are the decisions and hard rails **verbatim**, with hashes, versions and existence claims re-derived?
5. Does every missing field appear as a named gap rather than as nothing?
6. If any gap exists, is the thin-flag block at the top of the prompt AND was it said to the user?
7. Does the `Route:` line state a finding from a check that actually ran?
8. Read the prompt once as if you had never seen this workspace. **Could you act on it?** A step that needs today's memory: cut it or source it from a file. If any check fails, return to the step that built that part.

## Non-goals and recorded rationale

Settled questions not to re-open, chiefly why the chip's click is kept rather than replaced by a headless `claude -p`: `docs/kickoff-prompt-rationale.md`.
