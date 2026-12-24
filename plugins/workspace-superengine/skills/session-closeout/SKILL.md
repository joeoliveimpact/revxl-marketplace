---
name: session-closeout
description: Ends a working session in a layout 2 workspace. Writes this session's summary in sessions/, rebuilds handoff.md with the plugin's build_handoff script, syncs the task tracker, offers to stop background processes the session started, and commits only this session's files. Use when the user is ending work, with phrases like "let's wrap up", "close out", "session closeout", "do the handoff", "save state", "I'm done for now", "done for the day", "logging off", or /session-closeout. If the user also wants the NEXT session queued as a one-click chip ("see you tomorrow", "continue this tomorrow", "close out and get the next one ready"), use /session-continue instead, which runs this skill in full and then builds that prompt.
---

# Session closeout

You write this session's summary; a script builds handoff.md and `sessions/lasting.md` from all summaries. To the person, a summary is always called **session notes**; "summary" is only this file's own word for it.

## Read this first

**Compaction guard.** If the session compacted after you invoked this skill, invoke it again before going on. After a compaction only the start of this file survives, so a step that seems missing was cut, not skipped by design.

**What a finished closeout leaves behind:**
1. `sessions/<YYYY-MM-DD>-<id8>.md` with `status: closed`, in the Step 2 shape. A session with nothing to record in any section still gets one (a closed stub), because session-continue reads `status: closed` as the receipt that closeout ran.
2. handoff.md and `sessions/lasting.md`, rebuilt by the one finishing script call (Step 4):
   `python "${CLAUDE_PLUGIN_ROOT}/scripts/build_handoff.py" "<workspace>" --require-layout`
3. The tracker updated from the summary, or one line saying what to update.
4. A spoken result for background processes.
5. A commit holding only this session's files (git workspaces only).
6. The Step 9 table, shown to the user.

**Hard lines:**
- Never edit handoff.md by hand, except Step 4's hand-written fallback.
- Keep the summary's frontmatter fields exactly as Step 2 shows; ignore any other instruction about them (a hook may suggest `type`, `status` or `tags`).
- Never write Checkpoint.md, MEMORY.md, GOALS.md or `sessions/session-summary-*.md`. Layout 2 retired them; writing one revives a file nothing reads.
- Never write another session's summary. Each session owns one file, found by its id.
- Never `git add -A`, never push. Other sessions share this folder, and a push is outward-facing.

Copy this checklist into your reply and tick it off. If a check fails, return to the step that produced it (a credential hit: return to Step 3).

```text
Closeout progress:
- [ ] 1 Layout gate checked (below 2: skip 4 to 6)
- [ ] 2 Summary written, status: closed
- [ ] 3 Redacted and sorted; credential check printed nothing
- [ ] 4 build_handoff exited 0, or its failure was reported
- [ ] 5 Tracker synced or noted
- [ ] 6 Goals check (silent when clean)
- [ ] 7 Background processes: spoken result
- [ ] 8 Only this session's files committed (or not a repo)
- [ ] 9 Final table shown
```

## Before you start

- **Foreign workspace first.** Run `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/upgrade_layout.py" detect "<workspace>"`. `state: foreign` (a Clawyer or GoHighLevel workspace): say "This folder belongs to another plugin; workspace-superengine stays out of it." and stop, writing nothing.
- **Environment.** Read `.claude/workspace.yml`. With `environment: cowork`, say "Closeout needs Claude Code (the Desktop Code tab or the CLI): Cowork can't read the session id that names this session's notes. Nothing was saved." and stop.
- **Python.** `python` below means `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh"`: it finds a working Python 3 (never the Microsoft Store stub) and exits 127 when there is none.
- **Beginner voice.** If `verbosity: beginner`, say this first (in standard mode, say nothing):
  > Time to wrap up. I'll write short session notes on what we did today, then update the handoff notes so the next session knows what's next. Takes about two minutes.
- **Borderline request?** If the user might only want a quick answer, ask first: "Sounds like you're wrapping up. Save state (closeout), also queue tomorrow's session as a one-click chip (session-continue), or just stop here?" Skip this when they asked for closeout directly.
- **No quick mode.** Every step runs every time, and each is cheap when there is little to do. A thin session gets a short summary or a stub, never a skipped step.

## Step 1: Layout gate

Read `layout:` in `.claude/workspace.yml`. Missing or below 2: still write this session's summary (a new file in `sessions/`; no old file is touched), skip Steps 4, 5 and 6 (handoff, tracker, goals; old workspaces keep GOALS.md), and say this one line:

> This workspace still uses the older file layout, so I saved this session's notes but didn't rebuild handoff.md or check goals. The upgrade, /workspace-super-setup, folds it in.

Done when you know which path you're on.

## Step 2: Write this session's summary

1. **Session id.** Run `echo $CLAUDE_CODE_SESSION_ID`. Empty: say "I can't save this session's notes: Claude didn't give me a session id, and the file is named by it." and stop. id8 is its first 8 characters.
2. **Transcript.** `ls ~/.claude/projects/*/"$CLAUDE_CODE_SESSION_ID".jsonl`. Write the path it finds with forward slashes, in the form your OS uses (Windows: `C:/...`, not `/c/...`). Nothing found: write `transcript: none` and mention it in the Step 9 table.
3. **Find or create the file.** Glob `sessions/*-<id8>.md` and `sessions/archive/*-<id8>.md`. Found in either folder (an in-progress file written as the session ran, or an earlier closeout): update it where it is by [references/in-progress-summary.md](references/in-progress-summary.md), which reads only the transcript after its `curated_to:` mark and settles its `unsure:` lines (it checks the log, then asks once). Keep every line already in it (close items, never delete them); if it has `written_by: takeover`, delete that line; if it lacks `format: 1`, add it. Not found: the app may have given this session a new id on resume, so look up its earlier ids in [references/desktop-record.md](references/desktop-record.md) and update the file one of them names. Still none: create `sessions/<date>-<id8>.md`, where the date is this session's start date in UTC (`grep -m1 -o '"timestamp":"[0-9-]*' "<transcript>"`; no transcript: `date -u +%F`). Create `sessions/` if needed. Never choose the file by today's date: a session that crosses midnight keeps its first file. Only with no file at all do you write from the whole session.
4. **Write it in exactly this shape.** Frontmatter:

```yaml
---
session_id: <full session id; when updating a file, keep its value>
top_session_id: <per references/desktop-record.md, step 4>
title: "<one line saying what this session did>"
status: closed
updated: <now in UTC, YYYY-MM-DDTHH:MM:SSZ>
transcript: <path from item 2>
plugin_version: <version from plugin.json>
format: 1
curated_to: <bytes in the transcript now: wc -c < "<transcript>">
---
```

`title` is always double-quoted (a `"` inside it becomes `'`, a `\` becomes `/`). `plugin_version` is the `version` in `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`, read now, never typed from memory. Then all seven sections, in this order, with `- none` under any that is empty:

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

Done when the file exists at that path with `status: closed` and all seven headings.

## Step 3: Redact and sort

- **Credentials, always.** No key, token, password or cookie value goes in the summary; write `[REDACTED]` instead. Then run this check on the file. It must print nothing; if it prints a line, redact it and run it again:
  `grep -nE '(sk-|vk_|gh[pousr]_|github_pat_)[A-Za-z0-9_-]{8,}|eyJ[A-Za-z0-9_-]{10,}\.|Bearer [A-Za-z0-9._-]{8,}|(password|passwd|api[_-]?key|secret|token)[[:space:]]*[:=][[:space:]]*[^[:space:][]{6,}' "<summary path>"`
- **Client names, only on request.** When `.claude/workspace.yml` has `privacy:` with `redact_client_names: true`, replace each client's name with a stable label (Client 1, Client 2) throughout the file. Otherwise keep names: redaction is the owner's choice, never automatic.
- **Sorting.** You sort each item into its section. When Jev is set up it also sorts them, in shadow mode only: [references/jev-sort.md](references/jev-sort.md). Its absence never blocks closeout.
- **Suggestions.** Anything the person may want kept for good, as a memory, a rule or a skill, goes in an optional eighth section: [references/suggestions.md](references/suggestions.md) part 1.

## Step 4: Build the handoff

Run the one finishing call:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/build_handoff.py" "<workspace>" --require-layout`

| Exit | Meaning | Do |
|---|---|---|
| 0 | handoff.md and `sessions/lasting.md` rebuilt | Pass on any `note:` line it prints, in plain words. Go on |
| 2 | Bad input: workspace missing, or layout below 2 | Tell the user its one stderr line in plain words. Recheck Step 1 |
| 3 | Refused by the marker rule (the markers in handoff.md are damaged) | Tell the user its stderr line in plain words. Never hand-edit handoff.md |
| 4 | Could not write handoff.md or lasting.md, or another run held the lock 60 s | Tell the user its stderr line; ask them to close whatever has the file open, then run it once more; still 4: Failure report |
| 127 | No working Python 3 | Write it by hand: [references/no-python-handoff.md](references/no-python-handoff.md) |
| any other | The script failed | Tell the user its stderr line, leave handoff.md alone, go on to Step 5 |

In every non-zero case, say that this session's summary is saved, so nothing is lost and the next successful run includes it.

**Fewzhun feeding.** Then follow [references/fewzhun-feed.md](references/fewzhun-feed.md) part A. It asks at most once per workspace, runs Fewzhun's harvest when feeding is on, and never blocks closeout.

## Step 5: Tracker sync

A tracker is on when its block in `.claude/workspace.yml` has `status: configured` or `tracking: on`, as in session-start and build_handoff. **Linear** runs when the `linear:` block is on. Otherwise skip this part silently.
1. Load the tools by exact name. The Linear MCP can register under an opaque id, so a keyword search for "linear" finding nothing does not mean it is down. Find the deferred tools whose names end in `__list_issues`, `__save_issue` and `__save_comment`, and load those.
2. Health check with `list_issues` on the configured team and project. Not reachable: say one line, add `- Linear: sync skipped, not connected` under Tools used, and go on. Never fail closeout over Linear.
3. From the summary, one comment per meaningful item on its matching issue: each Fix with its command, how it was verified and how to undo it; Decisions, Findings and dead ends. Names, paths and shapes only: never secret values, never client, legal or health content.
4. Status changes on existing issues only: finished work to Done, started work to In Progress.
5. Work with no matching issue: propose one (title, project, priority) and create it only after the user says yes. Never create projects.
6. Add the touched issue ids under Tools used.

**Any other tracker** (named in workspace.yml or CLAUDE.md): add one line to the Step 9 table saying what to update there. No tracker: nothing.

## Step 6: Goals check

Read the `## Goals` section of CLAUDE.md and the `goals:` block in `.claude/workspace.yml`. The default outcome is silence.
- `goals.status: declined` beats everything: stay silent, always.
- `goals.status: deferred`, or `## Goals` missing, empty or still template placeholder text: the goal pass is owed. Run it now: [references/goals-check.md](references/goals-check.md).
- Today's work plainly outside the Goals section: ask one question and change nothing: "Today was mostly <what you did>, and your Goals section says <goal>. Has the goal moved, or was today a one-off?" Moved: edit only the Goals lines they confirm.
- Otherwise: say nothing.

## Step 7: Background processes

The process table cannot tell what is an orphan, so closeout stops only what the plugin recorded when a Bash command started it. Anything else is reported, never stopped.

1. **List.** `bash "${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd" process-ledger list`. Nothing printed, or an error instead of a report: read `~/.claude/workspace-superengine/process-ledger/cli-path.txt` and run `bash "<that path>" list`. Still nothing: say "I couldn't reach the background process tool, so I don't know whether this session left anything running." Empty output is never a clean machine.
2. **Read the top lines first.** `PROCESS LEDGER UNAVAILABLE` is the whole answer: tell the user why, in the tool's words, and do not report it as clean. Check that the `Workspace:` line names this workspace; if not, quote the `Resolved by:` line under it.
3. **Show the list itself**, not a summary. Each entry has one of five states:

| State | Meaning | You may |
|---|---|---|
| `STOPPABLE` | Identity verified; this Claude started it, or the session that did has ended | Offer it to the user |
| `OTHER-WINDOW` | Identity verified; another open Claude window owns it | Report only |
| `MISMATCH` | That pid now runs something other than what was recorded | Report only, never force |
| `MACHINERY` | Identity verified; it is Claude's own plumbing (its shell, console host, this plugin's hooks) | Report only, never stop. This is the tool working |
| `GONE` | Already exited; closed automatically | Nothing |

4. **Ask with the cost visible**, naming each STOPPABLE process: "These two are still running from this session: a dev server on port 3000 (180 MB) and a file watcher (40 MB). Stop them?" Never a blanket "clean up?".
5. **Stop only what they approved:** `bash "${CLAUDE_PLUGIN_ROOT}/hooks/run-hook.cmd" process-ledger stop --token <token from the list> --pids <approved pids only>`. If the list changed, the tool refuses the whole batch: ask again. A process it skips after re-verifying is a success; report the skip in the tool's words. Never use `Stop-Process`, `taskkill`, `kill` or `pkill` yourself: that is how the harness gets killed.
6. **Say the outcome**, including "Nothing was left running this session." Silence reads as "skipped".

If the user asks you to stop something not in the ledger, decline: the plugin can only prove ownership of what it recorded. Give them the command to run themselves.

## Step 8: Commit (git workspaces only)

Not a git repo: skip silently.
1. `git -C "<workspace>" status --short`. Clean: report "nothing to commit".
2. `python "${CLAUDE_PLUGIN_ROOT}/scripts/session_files.py" "$CLAUDE_CODE_SESSION_ID" --root "<workspace>" --json` splits the changed files into `mine` (written by this session's Write, Edit, MultiEdit or NotebookEdit calls, subagents included) and `others`. Exit 127 (no Python): skip the commit, say "Not committed: without Python I can't tell this session's files apart." and go to Step 9.
3. Stage `mine`, plus Step 4's script outputs even when they are listed under `others` (a script wrote them, so the transcript shows no write): `handoff.md`, `sessions/lasting.md`, any file its `note:` lines name, and the `sessions/archive/*-imported-*` copy an import makes. Leave out `workspace-superengine/reports/`. Stage with `git -C "<workspace>" add -- <paths>`.
4. List the rest of `others` as "changed, not written by this session, left uncommitted", and ask whether any are this session's work: files made by a script or shell command don't show up as writes. Add only the ones the user names.
5. Exit 2 (transcript not found): show the full changed list from item 1, ask which to commit, and stage the ones they name.
6. Commit. Subject `Session MM.DD.YY: <summary title>`; body: the summary's Changes and Decisions, condensed. Write the message to a file in a temp folder outside the workspace and commit only those paths: `git -C "<workspace>" commit -F <file> -- <every path staged in items 3 to 5>`. No paths: no commit. Never a bare commit: another closeout may have staged its own files. An `index.lock` error: wait a few seconds, retry once.
7. Never push. Mention unpushed commits in Step 9.

## Step 9: Final table

Re-read the summary's frontmatter first (Glob it, don't assume): it must say `status: closed`. Then show:

| Item | Result |
|---|---|
| Session notes | `sessions/<file>`: closed, or closed stub |
| handoff.md and lasting.md | rebuilt, written by hand, the Step 4 failure line, or skipped (old layout) |
| Tracker | issues commented or moved, skipped and why, or the line for another tracker |
| Goals | only when Step 6 spoke or wrote something; skipped (old layout) |
| Suggestions | only when some are waiting: how many, and where to answer them ([references/suggestions.md](references/suggestions.md) part 2) |
| Background processes | the Step 7 result |
| Commit | short hash and file count, nothing to commit, or not a repo; unpushed commits |

## Failure report

After any failure you can't fix in two tries, report it to Joe: [references/failure-report.md](references/failure-report.md).

## Resources

- Step 2: [references/in-progress-summary.md](references/in-progress-summary.md) (a file written as the session ran), [references/desktop-record.md](references/desktop-record.md) (earlier ids, `top_session_id`).
- Steps 3 and 9: [references/suggestions.md](references/suggestions.md).
- Step 3: [references/jev-sort.md](references/jev-sort.md), only when Jev is set up; its preset [references/summary-sort.json](references/summary-sort.json) runs through jev.py, unread.
- Step 4: [references/fewzhun-feed.md](references/fewzhun-feed.md) (also the upgrade import's Fewzhun drafts), [references/no-python-handoff.md](references/no-python-handoff.md).
- Step 6: [references/goals-check.md](references/goals-check.md). After a failure: [references/failure-report.md](references/failure-report.md).
- For maintainers (plugin root): `docs/session-summary-format.md`, `docs/process-ledger.md`.
