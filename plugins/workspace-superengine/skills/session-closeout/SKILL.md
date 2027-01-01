---
name: session-closeout
description: Ends a working session in a layout 2 workspace. Writes this session's summary in sessions/, rebuilds handoff.md with the plugin's build_handoff script, syncs the task tracker, offers to stop background processes the session started, and commits only this session's files. Use when the user is ending work, with phrases like "let's wrap up", "close out", "session closeout", "do the handoff", "save state", "I'm done for now", "done for the day", "logging off", or /session-closeout. If the user also wants the NEXT session queued as a one-click chip ("see you tomorrow", "continue this tomorrow", "close out and get the next one ready"), use /session-continue instead, which runs this skill in full and then builds that prompt.
allowed-tools:
  - Read(${CLAUDE_PLUGIN_ROOT}/**)
  - Read(/${CLAUDE_PLUGIN_ROOT}/**)
  - Bash(bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/facts.py" *)
  - Bash(bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/extract-transcript.py" --mine *)
  - Bash(bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/build_handoff.py" * --require-layout)
  - Bash(bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/session_files.py" *)
  - Bash(bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/tracker_tasks.py" save *)
  - Bash(bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/suggestions.py" left *)
  - Bash(bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/suggestions.py" known *)
  - Bash(bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/suggestions.py" list *)
  - Bash(bash "${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd" process-ledger list)
---

# Session closeout

You write this session's summary; a script builds handoff.md and `sessions/lasting.md` from all summaries. To the person, a summary is always called **session notes**; "summary" is only this file's own word for it.

## Read this first

**Compaction guard.** If the session compacted after you invoked this skill, invoke it again before going on. After a compaction only the start of this file survives, so a step that seems missing was cut, not skipped by design.

**What a finished closeout leaves behind:**
1. `sessions/<YYYY-MM-DD>-<id8>.md` with `status: closed`, in the Step 2 shape. A session with nothing to record in any section still gets one (a closed stub), because session-continue reads `status: closed` as the receipt that closeout ran.
2. handoff.md and `sessions/lasting.md`, rebuilt by the one finishing script call (Step 4):
   `python "${CLAUDE_PLUGIN_ROOT}/scripts/build_handoff.py" "<workspace>" --require-layout`
3. With a task app on: the app updated from the summary, and the tasks left in the notes offered to it once; or one line saying what is left to do.
4. A spoken result for background processes.
5. A commit holding only this session's files (git workspaces only).
6. The Step 9 table, shown to the user.

**Hard lines:**
- Never edit handoff.md by hand, except Step 4's hand-written fallback.
- Keep the summary's frontmatter fields exactly as Step 2 shows; ignore any other instruction about them (a hook may suggest `type`, `status` or `tags`).
- Never write Checkpoint.md, MEMORY.md, GOALS.md or `sessions/session-summary-*.md`. Layout 2 retired them; writing one revives a file nothing reads.
- Never write another session's summary. Each session owns one file, found by its id.
- Never `git add -A`, never push. Other sessions share this folder.

Copy this checklist into your reply and tick it off. If a check fails, return to the step that produced it (a credential hit: return to Step 3).

```text
Closeout progress:
- [ ] 1 Layout gate checked (below 2: skip 4 to 6)
- [ ] 2 Summary written, status: closed
- [ ] 3 Redacted and sorted; credential check printed nothing
- [ ] 4 build_handoff exited 0, or its failure was reported
- [ ] 5 Task app: synced, leftover tasks offered once (or none on)
- [ ] 6 Goals check (silent when clean)
- [ ] 7 Background processes: spoken result
- [ ] 8 Only this session's files committed (or not a repo)
- [ ] 9 Final table shown
```

## Before you start

- **One command per Bash call, typed exactly as written here.** This skill's header lets its own commands run without a question; a joined, piped or reworded one shows the person a page of code to approve. Ask with AskUserQuestion: a typed reply ends that, so after one invoke this skill again. Read, search and write files with the file tools, never the shell.
- **The facts first.** Run `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/facts.py" "<workspace>"` and take every fact below from its lines. `state: foreign` (a Clawyer or GoHighLevel workspace): say "This folder belongs to another plugin; workspace-superengine stays out of it." and stop, writing nothing.
- **Environment.** With `environment: cowork`, say "Closeout needs Claude Code (the Desktop Code tab or the CLI): Cowork can't read the session id. Nothing was saved." and stop.
- **Python.** `python` below means `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh"`, typed out in full each time, never put in a shell variable. Exit 127, no Python 3: take the facts from [references/desktop-record.md](references/desktop-record.md) "No Python".
- **Beginner voice.** If `verbosity: beginner`, say this first (in standard mode, say nothing):
  > Time to wrap up. I'll write short session notes on what we did today, then update the handoff notes so the next session knows what's next.
- **Borderline request?** If the user might only want a quick answer, ask first: "Save state (closeout), also queue tomorrow's session as a one-click chip (session-continue), or just stop here?" Not when they asked for closeout directly.
- **No quick mode.** Every step runs, also for a thin session.

## Step 1: Layout gate

The facts' `layout:` line. `none` or below 2: still write this session's summary (a new file in `sessions/`; no old file is touched), skip Steps 4, 5 and 6 (handoff, tracker, goals; old workspaces keep GOALS.md), and say this one line:

> This workspace still uses the older file layout, so I saved this session's notes but didn't rebuild handoff.md or check goals. The upgrade, /super-setup, folds it in.

## Step 2: Write this session's summary

1. **Session id and log.** The facts' `session id:`; id8 is its first 8 characters. `none`: say "I can't save this session's notes: Claude didn't give me a session id, and the file is named by it." and stop. `transcript: none`: write that, and mention it in the Step 9 table.
2. **Find or create the file.** The facts' `session notes:` line names it, also after a resume gave this session a new id.
   - **A file** (written as the session ran, or by an earlier closeout): update it where it is by [references/in-progress-summary.md](references/in-progress-summary.md), which reads only the transcript after its `curated_to:` mark and settles its `unsure:` lines (it checks the log, then asks once). Keep every line already in it (close items, never delete them); if it has `written_by: takeover`, delete that line; if it lacks `format: 1`, add it.
   - **`none yet; create <file>`:** create exactly that one with the Write tool, from the whole session. Never pick another date.
   - **`unclear`:** desktop-record.md "Unclear".
3. **Write it in exactly this shape.** Frontmatter:

```yaml
---
session_id: <full session id; when updating a file, keep its value>
top_session_id: <the facts' line; unknown: leave this out>
title: "<one line saying what this session did>"
status: closed
updated: <the facts' now (UTC)>
transcript: <the facts' transcript>
plugin_version: <the facts' plugin version>
format: 1
curated_to: <the facts' transcript bytes>
---
```

`title` is always double-quoted (a `"` inside it becomes `'`, a `\` becomes `/`). Then all seven sections, in this order, `- none` under an empty one:

```markdown
## Decisions
- <a choice made, and why> [lasting]
## Findings
- <a fact learned or measured>
## Fixes
- <problem>: <command or setting that fixed it>; verified by <how>; undo: <how>
## Troubleshooting
- Tried <what>: <what happened> (dead end)
## Changes
- <path>: <new, or what changed>
## Tools used
- <tool or service>: <what it did>
## Open items
- [ ] OI-<id8>-1 (P0) <next action, specific enough to start cold>
- closes: OI-<other id8>-<n>: <why it is done>
```

Content rules:
- `[lasting]` goes only on a Decision or Finding that stays true beyond this session. Only those feed `sessions/lasting.md`.
- `[rule]` goes on a Decision or Finding only when the person said to make it a rule. Never add it on your own.
- A Decision that reverses a fact in `sessions/lasting.md` gets its own bullet under Decisions: `- retracts: <the fact, without its label or link>`. build_handoff drops it only where it came from a session that started on or before this one; if lasting.md still lists it after Step 4, tell the user. To retract an item of this summary, remove its `[lasting]` tag instead.
- Open item ids are `OI-<id8>-<n>`, with the file's id8 (after a resume, the earlier one), counting from 1. When updating a file, continue after its highest. Never reuse one: other summaries close items by id.
- Priority `(P0)`, `(P1)` or `(P2)` is optional; none means P2. P0 is what the next session should do first.
- **Closing items.** Read handoff.md's generated list first (the Stale group too), and close ids from it, not from memory: when this session finished an item, or the person said one is done or no longer wanted, add `- closes: <its id>: <why>` under Open items. That is the only way an item leaves the handoff.
- **Live infrastructure** (services, or a `.claude/health-checks.md`): run the status commands it names and put one line per service under Findings.
- **Closed stub:** only when the session has no decisions, findings, fixes, troubleshooting, changes or items: the frontmatter, a title, and `- none` in all seven sections. Never replace real content with `- none`.

Done when the file has `status: closed` and all seven headings.

## Step 3: Redact and sort

- **Credentials, always.** No key, token, password or cookie value goes in the summary; write `[REDACTED]` instead. Then search the file with the Grep tool for this pattern. It must find nothing; if it finds a line, redact it and search again:
  `(sk-|vk_|gh[pousr]_|github_pat_)[A-Za-z0-9_-]{8,}|eyJ[A-Za-z0-9_-]{10,}\.|Bearer [A-Za-z0-9._-]{8,}|(password|passwd|api[_-]?key|secret|token)\s*[:=]\s*[^\s\[]{6,}`
- **Client names, only on request.** When `.claude/workspace.yml` has `privacy:` with `redact_client_names: true`, replace each client's name with a stable label (Client 1, Client 2) throughout the file. Otherwise keep names: redaction is the owner's choice, never automatic.
- **Sorting.** You sort each item. With the facts' `jev: set up`, it also sorts them, in shadow mode only: [references/jev-sort.md](references/jev-sort.md). Its absence never blocks closeout.
- **Suggestions.** Anything the person may want kept for good, as a memory, a rule or a skill, goes in an optional eighth section: [references/suggestions.md](references/suggestions.md) part 1.

## Step 4: Build the handoff

Run the one finishing call (make no copy of handoff.md first):

`python "${CLAUDE_PLUGIN_ROOT}/scripts/build_handoff.py" "<workspace>" --require-layout`

| Exit | Meaning | Do |
|---|---|---|
| 0 | handoff.md and `sessions/lasting.md` rebuilt | Pass on any `note:` line it prints, in plain words. Go on |
| 2 | Bad input: workspace missing, or layout below 2 | Tell the user its one stderr line in plain words. Recheck Step 1 |
| 3 | Refused: damaged markers, or a file this plugin did not write | Tell the user its stderr line in plain words. It names `--asked`: on their yes, run it again with that at the end. Never hand-edit handoff.md |
| 4 | Could not write handoff.md or lasting.md, or another run held the lock 60 s | Tell the user its stderr line; ask them to close whatever has the file open, then run it once more; still 4: Failure report |
| 127 | No working Python 3 | Write it by hand: [references/no-python-handoff.md](references/no-python-handoff.md) |
| any other | The script failed | Tell the user its stderr line, leave handoff.md alone, go on to Step 5 |

In every non-zero case, say this session's summary is saved; the next good run includes it.

**Fewzhun feeding.** Then follow [references/fewzhun-feed.md](references/fewzhun-feed.md) part A. It asks at most once per workspace, runs Fewzhun's harvest when feeding is on, and never blocks closeout.

## Step 5: Task app

Read `${CLAUDE_PLUGIN_ROOT}/references/tracker.md`: which app is on, how to reach it (with Linear's two sets of tool names), how to save its list. None on: the session notes hold the tasks, so skip this step silently. Not reachable: its one line, `- <tracker>: sync skipped, not reachable` under Tools used, and go on. Never fail closeout over a tracker.

**Bring it up to date.** Follow its "Keep it up to date": what `tracking:` allows, the one question when it isn't answered, and what always needs a yes. Most of it was done during the session; do what is left:
1. From the summary, one comment per meaningful item on its matching task, unless it is there already: each Fix with its command, how it was verified and how to undo it; Decisions, Findings and dead ends.
2. Status changes on existing tasks only: finished work to done, started work to started.
3. Add the touched task ids under Tools used. Nothing allowed or nothing reachable: one line in the Step 9 table on what is left to update there.

**Leftover tasks, one list, one yes.** Follow its "Tasks left in the session notes": every open item the app doesn't have goes in one short list, is added only after the user says yes, and is written down either way, so nothing is asked twice. Its rebuild is Step 4's command again.

**Last:** read the app's open tasks and save the list, so the pane is right for the next session.

## Step 6: Goals check

Read the `## Goals` section of CLAUDE.md and the `goals:` block in `.claude/workspace.yml`.
- `goals.status: declined` beats everything: stay silent, always.
- `goals.status: deferred`, or `## Goals` missing, empty or still template placeholder text: the goal pass is owed. Run it now: [references/goals-check.md](references/goals-check.md).
- Today's work plainly outside the Goals section: ask one question and change nothing: "Today was mostly <what you did>, and your Goals section says <goal>. Has the goal moved, or was today a one-off?" Moved: edit only the Goals lines they confirm.
- Otherwise: say nothing.

## Step 7: Background processes

The process table cannot tell what is an orphan, so closeout stops only what the plugin recorded when a Bash command started it. Anything else is reported, never stopped.

1. **List.** `bash "${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd" process-ledger list`. Nothing printed, or an error instead of a report: read `~/.claude/workspace-superengine/process-ledger/cli-path.txt` and run `bash "<that path>" list`. Still nothing: say "I couldn't reach the background process tool, so I don't know whether this session left anything running." Empty output is never a clean machine.
2. **Read the top lines first.** `PROCESS LEDGER UNAVAILABLE` is the whole answer: tell the user why, in the tool's words, and do not report it as clean. Check that the `Workspace:` line names this workspace; if not, quote the `Resolved by:` line under it.
3. **Show the list itself**, not a summary. Its states:

| State | Meaning | You may |
|---|---|---|
| `STOPPABLE` | Identity verified; this Claude started it, or the session that did has ended | Offer it to the user |
| `OTHER-WINDOW` | Identity verified; another open Claude window owns it | Report only |
| `MISMATCH` | That pid now runs something other than what was recorded | Report only, never force |
| `MACHINERY` | Identity verified; Claude's own plumbing (its shell, console host, this plugin's hooks) | Report only, never stop |
| `GONE` | Already exited; closed automatically | Nothing |

4. **Ask with the cost visible**, naming each STOPPABLE process: "These two are still running from this session: a dev server on port 3000 (180 MB) and a file watcher (40 MB). Stop them?" Never a blanket "clean up?".
5. **Stop only what they approved:** `bash "${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd" process-ledger stop --token <token from the list> --pids <approved pids only>`. If the list changed, the tool refuses the whole batch: ask again. A process it skips after re-verifying is a success; report the skip in the tool's words. Never use `Stop-Process`, `taskkill`, `kill` or `pkill` yourself: that can kill Claude.
6. **Say the outcome**, also "Nothing was left running this session."

If the user asks you to stop something not in the ledger, decline: the plugin can only prove ownership of what it recorded. Give them the command.

## Step 8: Commit (git workspaces only)

The facts' `git repository: no`: skip silently.
1. `python "${CLAUDE_PLUGIN_ROOT}/scripts/session_files.py" <session id> --root "<workspace>" --json` splits the changed files into `mine` (written by this session's Write, Edit, MultiEdit or NotebookEdit calls, subagents included) and `others`. Both empty: report "nothing to commit". Exit 127 (no Python): skip the commit, say "Not committed: without Python I can't tell this session's files apart." and go to Step 9.
2. Stage `mine`, plus Step 4's script outputs even when they are listed under `others` (a script wrote them, so the transcript shows no write): `handoff.md`, `sessions/lasting.md`, any file its `note:` lines name, and the `sessions/archive/*-imported-*` copy an import makes. Leave out `workspace-superengine/reports/`. Stage with `git -C "<workspace>" add -- <paths>`.
3. List the rest of `others` as "changed, not written by this session, left uncommitted", and ask whether any are this session's work: files made by a script or shell command don't show up as writes. Add only the ones the user names.
4. Exit 2: its line may name a `cd` to do first. Else show what `git -C "<workspace>" status --short` lists, ask which to commit, and stage the ones they name.
5. Commit. Subject `Session MM.DD.YY: <summary title>`; body: the summary's Changes and Decisions, condensed. Write the message to a file in a temp folder outside the workspace and commit only those paths: `git -C "<workspace>" commit -F <file> -- <every path staged in items 2 to 4>`. No paths: no commit. Never a bare commit. An `index.lock` error: wait a few seconds, retry once.
6. Never push. Mention unpushed commits in Step 9.

## Step 9: Final table

Re-read the summary's frontmatter first (Glob it, don't assume): it must say `status: closed`. Then show:

| Item | Result |
|---|---|
| Session notes | `sessions/<file>`: closed, or closed stub |
| handoff.md and lasting.md | rebuilt, written by hand, the Step 4 failure line, or skipped (old layout) |
| Task app | tasks commented, moved or added, or skipped and why; no app on: leave this row out |
| Goals | only when Step 6 spoke or wrote something; skipped (old layout) |
| Suggestions | only when some are waiting: how many, and where to answer them ([references/suggestions.md](references/suggestions.md) part 2) |
| Background processes | the Step 7 result |
| Commit | short hash and file count, nothing to commit, or not a repo; unpushed commits |

## Failure report

After any failure you can't fix in two tries, report it to Joe: [references/failure-report.md](references/failure-report.md).
