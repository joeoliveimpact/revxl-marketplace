# The upgrade: an older workspace to layout 2

## Contents

- Old file names and instruction files
- 1. Other sessions and other copies
- 2. Import (drafts on disk)
- 3. Instruction edits (draft)
- 4. The plan and the one yes
- 5. Run it (after the yes)
- 6. Report

Open this from SKILL.md Step 0 (after the owner's yes to the update offer) or from its layout-2 health check. Never show this file to the user. `<workspace>`, `python`, `up`, UTC dates and the plain-words rule are defined in SKILL.md "Terms used below". Finishing and undoing are in [upgrade-undo.md](upgrade-undo.md). Use the paths, folder and import id the script prints; any date you write yourself is UTC.

**One plan, one yes.** Steps 1 to 4 only read and draft. Their files go in `<tmp>`: a new folder `wsse-upgrade` in this session's scratchpad folder (none: the system temp folder), never in the workspace. The Write tool makes the folders itself. Nothing in the workspace changes before the yes in step 4, and then one command, `up run`, makes every change, so the owner is asked for permission once. Never make those changes one by one instead.

```text
<tmp>/plan.json          the plan, written by up plan
<tmp>/import-drafts/     one file per old notes file (step 2)
<tmp>/files/             every file that will be new or changed, whole, at its path in the workspace;
                         write `.claude` as `dot-claude` (files/dot-claude/workspace.yml), or Claude Code asks about each one
<tmp>/close.txt          old to-dos to close, one per line (step 2; leave it out when there are none)
```

Track this list yourself; do not show it:

```text
- [ ] 1 Other sessions and other copies checked
- [ ] 2 Import drafted, counts add up
- [ ] 3 Instruction edits drafted
- [ ] 4 Plan shown, one yes
- [ ] 5 up run: checks passed
- [ ] 6 Reported
```

If a check fails, return to the step it names; never push on past a failed count.

**Old file names** (match case-insensitively, as bare names) and what replaces them:

| Old file | Replacement |
|---|---|
| `Checkpoint.md` | the newest summaries in `sessions/` |
| `MEMORY.md` (the workspace's, not Claude Code's own auto-memory) | `sessions/lasting.md` |
| `GOALS.md` | CLAUDE.md `## Goals` |
| `ARCHITECTURE.md` | CLAUDE.md `## Workspace` |
| `PLANNING.md`, `STATUS.md` | the open items in `handoff.md` |
| `findings.md` | the Findings section of the session's summary |

**Instruction files** (step 3; `up check` and `up run` search the same ones): every `CLAUDE.md` in the workspace, `CLAUDE.local.md`, `.claude/CLAUDE.md`, `.claude/rules/*.md` (overrides and installed module copies), `.claude/commands/*.md`, `.claude/skills/**/SKILL.md`, `.claude/agents/*.md`, hook commands in `.claude/settings*.json`, and a legacy root `RULES.md`. Never anything under `sessions/archive/`, and never a line about Claude Code's own auto-memory (`~/.claude/projects/...`).

## 1. Other sessions and other copies

Run `up check "<workspace>"` once. It only reads, and can take half a minute. Don't search for any of this yourself. Its lines:

- **`open sessions:`** and the lines under it: how many are open in this folder, and which are `busy` (at work now). Any open session goes in the plan: "<n> other sessions are open in this folder (<names>). Please close or archive them first: a session that started before the update can bring the old files back." `can't tell`: ask the owner to close any other session open in this folder.
- **`older version:`** goes in the plan: "An older copy of workspace-superengine (<version>) is still installed. Sessions that use it can make the old files again. Update it before or soon after this."
- **`names an old file:`** a skill or rule outside the workspace. List in the plan, by file, the ones that would write or read this workspace's old files; the owner decides. Don't open those files, and never edit anything outside the workspace.
- **`this workspace names an old file:`** the lines step 3 repoints.
- **`note:`** a search was cut short: say in the plan that very large folders were only searched in part.

It fails: go on, and ask the owner to close other sessions.

## 2. Import (drafts on disk)

First run `up plan "<workspace>" --out "<tmp>/plan.json"` (nothing in the workspace is written; the file must be called `plan.json`). It prints the upgrade folder, the import summary's path and its id (`up` + `YYMMDD`); the draft uses them, and step 4 shows this plan. Non-zero: exit 3 naming today's import id means the workspace was already updated today: say "This workspace was already updated today. To redo it, I'd undo that update first. Want me to?" Any other non-zero: say in plain words what it means and that nothing changed; stop.

Sources, each that exists: `handoff.md`, `Checkpoint.md`, `MEMORY.md`, `memory/`, `.claude/memory/`, `tasks/STATUS.md`, `tasks/findings.md`, `PLANNING.md`, `GOALS.md`, `ARCHITECTURE.md`, and old `session-summary-*.md` files in `sessions/` and the root.

**Privacy first.** If the client-work module is installed (`.claude/rules/client-work.md` exists) and `.claude/workspace.yml` has no `privacy:` block, ask: "This workspace has client work in it. Should client names in these session notes be replaced with Client 1, Client 2?" A yes is planned as `privacy: {redact_client_names: true}` and applied in the drafts.

**One draft per source**, written to `<tmp>/import-drafts/<source name>.md` before the next source is read, so a large file never has to fit in one read. Count the source's entries the way the script does: every heading and every top-level list line. The draft holds:

- `kept:` lines, each one entry's fact in the owner's wording;
- `skipped:` lines, each with its reason (superseded by a later entry, a one-off session log, already a task in handoff.md, a folder map, a duplicate). One skip line may cover a range, with its count.
- **The count check:** kept + skipped = the source's entries. If it fails, redo that source. Never pass on a failed count.

Then build the import summary from the drafts:

- **Lasting facts:** what stays true beyond one session: decisions still in force, how things work here, settings, who does what. Choices under `## Decisions`, learned facts under `## Findings`, each as `- <fact> (from sessions/archive/<file>) [lasting]` for a file that moves, or the file's own path for one that stays. At most 40 `[lasting]` lines; the rest go in as plain Findings without the tag. A fact that itself names an old file says it is archived: "(now sessions/archive/PLANNING.md)".
- **Fold leftovers:** whatever step 3 does not put into CLAUDE.md from `GOALS.md` and `ARCHITECTURE.md` (non-goals, trade-offs, goals beyond 6, notes that are not folder maps) goes under `## Findings` as `[lasting]` lines "(from sessions/archive/GOALS.md)" or "(from sessions/archive/ARCHITECTURE.md)", within the 40.
- **Tasks, once:** first find the old `handoff.md`'s items by the import rule in session-summary-format.md ("The marker rule", step 2), which `up run` imports itself. Skip any `STATUS.md` or `PLANNING.md` task whose text matches one of them, and count the skips. The rest go under `## Open items` as `- [ ] OI-<id>-<n> (<P0 or P1>) <text>`: a heading naming P0 or P1 gives that priority, a `Blockers` heading gives P0, anything else gets none (it reads as P2); `PLANNING.md`'s Next and Later items get none.
- **Old to-dos about old files:** old `handoff.md` items that only ask to edit or create an old file (the old template's "edit GOALS.md", "add a row to PLANNING.md") are listed for the plan and go in `<tmp>/close.txt`, one per line, in the item's own words without the checkbox (its first line is enough); `up run` closes them.
- Never copy a credential; write `[REDACTED]`.

**The file** is the import summary path the plan printed, `<id>` its id. Frontmatter, in order: `format: 1`, `session_id: <id>`, `top_session_id: <id>`, `title: "Upgrade import: lasting facts and tasks"`, `status: closed`, `updated:` (UTC now), `transcript: none`, `plugin_version:` (from plugin.json), `written_by: import`. Sections, in order: `## Decisions`, `## Findings`, `## Fixes`, `## Troubleshooting`, `## Changes`, `## Tools used`, `## Open items`; `- none` where empty; under Changes one line per source with its kept and skipped counts. Write it to `<tmp>/files/` at that path: `<tmp>/files/sessions/<file name>`.

## 3. Instruction edits (draft)

For each file that changes, Write the whole new file to `<tmp>/files/<its path in the workspace>` (`.claude/...` goes to `<tmp>/files/dot-claude/...`): the current text with only these changes in it. Keep each change as a before and after line for the plan. `up run` takes only the import summary, CLAUDE.md files, `RULES.md`, `.claude/workspace.yml`, `.claude/settings*.json` and the `.md` files under `.claude/rules`, `commands`, `agents` and `skills`.

- **Missing `CLAUDE.md` or `.claude/rules/overrides.md`:** draft it into `<tmp>/files/` from its template, filled in as by-hand.md sections 1 and 2 say; never run setup_files.py here, it writes into the workspace. Ask SKILL.md Step 1's Q1 and Q2 first (and Q3 when goals are needed); never invent them. The name may come from the folder name or CLAUDE.md's first heading.
- **Goals:**
  - `goals.status: declined`: leave the section and the status as they are.
  - CLAUDE.md already has `## Goals`: keep it. If the status is missing or `unset`, plan `set` when the section holds a real goal line, otherwise `deferred` with today's date in `deferred_on`.
  - Otherwise, from `GOALS.md`: the purpose and success criteria in the owner's words, 3 to 6 lines; plan `goals: {status: set, deferred_on: ""}`. More than 6: ask which to keep; the rest go to the import (step 2).
  - A `GOALS DEFERRED` banner, no `GOALS.md`, or no real goal in it: the line `- _Goals parked at the upgrade on YYYY-MM-DD; the next closeout proposes them from real work._` and `goals: {status: deferred, deferred_on: "<today>"}`.
- **`## Workspace`, always:** CLAUDE.md leaves the upgrade with this heading. From `ARCHITECTURE.md` take only what Claude can't work out by reading the folder: outside systems, where things run, health checks, and exact check commands under `### Verify before building`. Folder maps and file tables stay out. If nothing qualifies, the heading gets one line: `- The old workspace map is archived at sessions/archive/ARCHITECTURE.md.` An existing `## Workspace` heading (exactly that, nothing after it) is kept.
- **`.claude/workspace.yml`:** the whole file with the planned `goals:` and `privacy:` changes. This page writes them short; in the file, each key gets its own indented line (`goals:`, then `  status: set`, then `  deferred_on: ""`), never `{...}` on one line. Leave `layout:` alone; `up run` sets it.
- **`.claude/rules/workspace-superengine.md`** is the plugin's own file. The start hook writes it and keeps it current, so it is no part of the plan.
- **Repoint** every old file name in the instruction files, using the table above. Step 1's `this workspace names an old file:` lines are the list; past the 40 it shows, Grep the rest. Change the name and only the words that stop being true. Delete any line that is only `@<old file>`, and add no replacement import. A hook in `.claude/settings*.json` that names an old file is shown as its own plan line; edit it only on that yes.

**Check the drafts.** Run `up check "<workspace>" --from "<tmp>"`. It changes nothing. `not ready:` lines: fix the draft and run it again; an old file name the owner wants to keep may stay. `left out:` lines are in the file now and not in your draft: put each one back, unless leaving it out is part of the plan; those go in the plan, word for word. Go on at `drafts: ready`, or when only names the owner keeps are left. Exit 2 or 3: as in step 5's table.

## 4. The plan and the one yes

Show the owner the plan from step 2, in plain words:

1. The other-sessions, other-copies and older-version warnings, if any.
2. "These old files move into sessions/archive/, kept and checked byte for byte, not deleted: <names>."
3. "I'll carry over <n> long-term notes and <m> unfinished tasks into one session notes file (<k> tasks are already in your handoff note, so I won't copy them twice)." Then the draft's path and its first 10 lines as a sample.
4. Every drafted CLAUDE.md and instruction change, before and after, every `left out:` line that stays out, and the privacy setting if asked.
5. The old to-dos that only point at old files, which will be closed with a reason.
6. "Your handoff note is rebuilt from your session notes; its open items are kept and the old note is saved in sessions/archive/."
7. "Nothing is deleted. Undo puts every moved or edited file back; a few new session notes files stay."

Then ask with AskUserQuestion: "Go ahead with this update?" Options: "Yes, update it" and "Not now". On a no: "Nothing changed." Stop. On a yes, say: "Claude Code will now show a box asking to run one command. Choose Yes: that is this update."

## 5. Run it (after the yes)

Drafting took more than a few minutes: run `up check` once more, and when a session is `busy` now that wasn't in the plan, say so and ask whether to go on. Then run `up run "<workspace>" --from "<tmp>"`, with `--dropped-shown` at the end when `left out:` lines were in the plan, and `--keep-names` when the owner keeps an old file name, described to Bash as "Update this workspace as shown in the plan". Claude Code asks the owner first, because it changes files. It plans again and compares, checks the drafts, backs up every file it touches into the upgrade folder the plan printed (`<upfolder>`), writes the files, moves the old ones, sets `layout: 2`, builds the handoff note, closes the old to-dos and checks the result. Each step's line lands in `<upfolder>/progress.md`.

| What it says | Do |
|---|---|
| Exit 0, `checks: passed` | Step 6 |
| Exit 0, `checks failed:` and a list | Everything is updated; fix each line with the Edit tool under step 3's rules (it is inside the yes). Then add the line `verified` to `<upfolder>/progress.md` and go to step 6 |
| `old to-dos closed: <n> of <m>`, n smaller | For each one missed, add its `closes:` line as in upgrade-undo.md "The handoff note", then go on |
| Exit 0, `note: ... handoff.md could not be built` | [upgrade-undo.md](upgrade-undo.md) "Finish", from the row `applied` |
| Exit 2 | Nothing changed. Fix every draft it names under step 3's rules and run it again. The owner wants to keep an old file name it lists: add `--keep-names`. The lines it says are left out were all in the plan: add `--dropped-shown` |
| Exit 3 | Nothing changed. An earlier update stopped part way: upgrade-undo.md first. Otherwise the workspace changed since the plan. Run step 2's `up plan` again, redo the drafts of what changed, show the difference and ask again; a no is "Nothing changed." |
| Exit 4 | `everything was put back`: say "The update couldn't finish, so I put everything back. Nothing was lost." `couldn't be put back by itself`: upgrade-undo.md "Undo", this attempt only |
| Any other | No new line in `<upfolder>/progress.md`: nothing changed, say so. Otherwise upgrade-undo.md "Undo", this attempt only |

The date moved on since the plan (exit 3): the import summary's name and id change with it; use the new ones in the draft. The owner says no to Claude Code's own question: "Nothing changed." Stop.

## 6. Report

- **Report:** "Done. <n> old files are saved in sessions/archive/, <m> notes and <k> tasks were carried over, and your handoff note has <j> open items. Nothing was deleted; say "undo the workspace upgrade" any time to put it back." Count them from `handoff.md`, your drafts and what the command printed. Add the warnings from step 1 again if any stood. An old file name in `handoff.md` or `sessions/lasting.md` is only a record: mention it, change nothing.
- **Git.** The facts say `git repository: yes`: offer "Want me to save this update in git?" On a yes, commit only the paths in `<upfolder>/manifest.json`, the edited instruction files, the new `sessions/` files and `<upfolder>/`.
- **Fewzhun**, once: if the `fewzhun-setup` skill is available and the facts say `fewzhun: not set up here`, offer: "Fewzhun is installed but not set up here. Want to set it up now? These session notes feed it." The import always feeds `sessions/lasting.md`.
- **Fewzhun drafts**, once, when Fewzhun is set up here: follow `${CLAUDE_PLUGIN_ROOT}/skills/session-closeout/references/fewzhun-feed.md` sections 1 to 3, then part B. It offers to draft the import's lasting facts in Fewzhun on one approval (`draft`, then `draft --build`), and is silent when Fewzhun's harvest already takes them. Without Fewzhun, nothing more.
