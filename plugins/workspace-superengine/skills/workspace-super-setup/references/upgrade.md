# The upgrade: an older workspace to layout 2

## Contents

- Old file names and instruction files
- 1. Other sessions and other copies
- 2. Import (drafts on disk)
- 3. Instruction edits (draft)
- 4. The plan and the one yes
- 5. Apply
- 6. Verify and report

Open this from SKILL.md Step 0 (after the owner's yes to the update offer) or from its layout-2 health check. Never show this file to the user. `<workspace>`, `python`, `up`, UTC dates and the plain-words rule are defined in SKILL.md "Terms used below". Finishing and undoing are in [upgrade-undo.md](upgrade-undo.md). Use the paths, folder and import id the script prints; any date you write yourself is UTC.

**One plan, one yes.** Steps 1 to 4 only read and draft. Their files (the plan and the import drafts) go in a temp folder outside the workspace, `<tmp>` below: the system temp folder plus a new subfolder. Nothing in the workspace changes before the yes in step 4. Once step 5 has written anything, a stop or a "no" means undo (upgrade-undo.md "Undo"), never "nothing changed".

Track this list yourself; do not show it:

```text
- [ ] 1 Other sessions and other copies checked
- [ ] 2 Import drafted, counts add up
- [ ] 3 Instruction edits drafted
- [ ] 4 Plan shown, one yes
- [ ] 5 Re-planned, backed up, written, applied, handoff built
- [ ] 6 Verified and reported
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

**Instruction files** (steps 3 and 6): every `CLAUDE.md` in the workspace, `CLAUDE.local.md`, `.claude/CLAUDE.md`, `.claude/rules/*.md` (overrides and installed module copies), `.claude/commands/*.md`, `.claude/skills/**/SKILL.md`, `.claude/agents/*.md`, hook commands in `.claude/settings*.json`, and a legacy root `RULES.md`. Never anything under `sessions/archive/`, and never a line about Claude Code's own auto-memory (`~/.claude/projects/...`).

## 1. Other sessions and other copies

- **Sessions.** Run `python "${CLAUDE_PLUGIN_ROOT}/skills/session-cold-takeover/scripts/inventory.py" --self "$CLAUDE_CODE_SESSION_ID" --under "<workspace>"`. Its first line counts the open sessions in this folder; its `busy (active <15 min, leave alone)` line names the ones working now. Any other open session goes in the plan: "<n> other sessions are open in this folder (<names>). Please close or archive them first: a session that started before the update can bring the old files back." If the command fails or finds no session store, ask the owner to close any other session open in this folder.
- **Other copies that write old files.** Grep, case-insensitively, for the old file names: `~/.claude/skills/**/SKILL.md`, `~/.claude/CLAUDE.md`, `~/.claude/rules/*.md`, the workspace's `.claude/skills`, `.claude/agents` and `.claude/commands`, and installed plugin copies under `~/.claude/plugins/cache/` and `~/.claude/plugins/marketplaces/` (skip `.trash`). List every hit in the plan by file and line; the owner decides. Never edit anything outside the workspace.
- **Older installed versions.** Read `version` in every `workspace-superengine/**/.claude-plugin/plugin.json` under those two plugin folders. Any below 0.17.0 goes in the plan: "An older copy of workspace-superengine (<version>) is still installed. Sessions that use it can make the old files again. Update it before or soon after this."

## 2. Import (drafts on disk)

First run `up plan "<workspace>" --out "<tmp>/plan.json"` (nothing in the workspace is written). It prints the upgrade folder, the import summary's path and its id (`up` + `YYMMDD`); the draft uses them, and step 4 shows this plan. Non-zero: exit 3 naming today's import id means the workspace was already updated today: say "This workspace was already updated today. To redo it, I'd undo that update first. Want me to?" Any other non-zero: say in plain words what it means and that nothing changed; stop.

Sources, each that exists: `handoff.md`, `Checkpoint.md`, `MEMORY.md`, `memory/`, `.claude/memory/`, `tasks/STATUS.md`, `tasks/findings.md`, `PLANNING.md`, `GOALS.md`, `ARCHITECTURE.md`, and old `session-summary-*.md` files in `sessions/` and the root.

**Privacy first.** If the client-work module is installed (`.claude/rules/client-work.md` exists) and `.claude/workspace.yml` has no `privacy:` block, ask: "This workspace has client work in it. Should client names in these records be replaced with Client 1, Client 2?" A yes is planned as `privacy: {redact_client_names: true}` and applied in the drafts.

**One draft per source**, written to `<tmp>/import-drafts/<source name>.md` before the next source is read, so a large file never has to fit in one read. Count the source's entries the way the script does: every heading and every top-level list line. The draft holds:

- `kept:` lines, each one entry's fact in the owner's wording;
- `skipped:` lines, each with its reason (superseded by a later entry, a one-off session log, already a task in handoff.md, a folder map, a duplicate). One skip line may cover a range, with its count.
- **The count check:** kept + skipped = the source's entries. If it fails, redo that source. Never pass on a failed count.

Then build the import summary from the drafts:

- **Lasting facts:** what stays true beyond one session: decisions still in force, how things work here, settings, who does what. Choices under `## Decisions`, learned facts under `## Findings`, each as `- <fact> (from sessions/archive/<file>) [lasting]` for a file that moves, or the file's own path for one that stays. At most 40 `[lasting]` lines; the rest go in as plain Findings without the tag. A fact that itself names an old file says it is archived: "(now sessions/archive/PLANNING.md)".
- **Fold leftovers:** whatever step 3 does not put into CLAUDE.md from `GOALS.md` and `ARCHITECTURE.md` (non-goals, trade-offs, goals beyond 6, notes that are not folder maps) goes under `## Findings` as `[lasting]` lines "(from sessions/archive/GOALS.md)" or "(from sessions/archive/ARCHITECTURE.md)", within the 40.
- **Tasks, once:** first find the old `handoff.md`'s items by the import rule in session-summary-format.md ("The marker rule", step 2), which build_handoff.py imports itself in step 5. Skip any `STATUS.md` or `PLANNING.md` task whose text matches one of them, and count the skips. The rest go under `## Open items` as `- [ ] OI-<id>-<n> (<P0 or P1>) <text>`: a heading naming P0 or P1 gives that priority, a `Blockers` heading gives P0, anything else gets none (it reads as P2); `PLANNING.md`'s Next and Later items get none.
- **Old to-dos about old files:** old `handoff.md` items that only ask to edit or create an old file (the old template's "edit GOALS.md", "add a row to PLANNING.md") are listed for the plan; step 5 closes them.
- Never copy a credential; write `[REDACTED]`.

**The file** is the import summary path the plan printed, `<id>` its id. Frontmatter, in order: `format: 1`, `session_id: <id>`, `top_session_id: <id>`, `title: "Upgrade import: lasting facts and tasks"`, `status: closed`, `updated:` (UTC now), `transcript: none`, `plugin_version:` (from plugin.json), `written_by: import`. Sections, in order: `## Decisions`, `## Findings`, `## Fixes`, `## Troubleshooting`, `## Changes`, `## Tools used`, `## Open items`; `- none` where empty; under Changes one line per source with its kept and skipped counts. Draft it as `<tmp>/import-summary.md`.

## 3. Instruction edits (draft)

Draft each change as a before and after line; write nothing yet.

- **Missing `CLAUDE.md` or `.claude/rules/overrides.md`:** draft it from its template (SKILL.md Steps 2-10). Ask SKILL.md Step 1's Q1 and Q2 first (and Q3 when goals are needed); never invent them. The name may come from the folder name or CLAUDE.md's first heading.
- **Goals:**
  - `goals.status: declined`: leave the section and the status as they are.
  - CLAUDE.md already has `## Goals`: keep it. If the status is missing or `unset`, plan `set` when the section holds a real goal line, otherwise `deferred` with today's date in `deferred_on`.
  - Otherwise, from `GOALS.md`: the purpose and success criteria in the owner's words, 3 to 6 lines; plan `goals: {status: set, deferred_on: ""}`. More than 6: ask which to keep; the rest go to the import (step 2).
  - A `GOALS DEFERRED` banner, no `GOALS.md`, or no real goal in it: the line `- _Goals parked at the upgrade on YYYY-MM-DD; the next closeout proposes them from real work._` and `goals: {status: deferred, deferred_on: "<today>"}`.
- **`## Workspace`, always:** CLAUDE.md leaves the upgrade with this heading. From `ARCHITECTURE.md` take only what Claude can't work out by reading the folder: outside systems, where things run, health checks, and exact check commands under `### Verify before building`. Folder maps and file tables stay out. If nothing qualifies, the heading gets one line: `- The old workspace map is archived at sessions/archive/ARCHITECTURE.md.` An existing `## Workspace` heading (exactly that, nothing after it) is kept.
- **`## Records check`, always:** add the template's section if CLAUDE.md lacks it. If the section is there without it, add the template's line: "Before saying what happened in an earlier session, start the records-check agent (Haiku), tell the person you're checking the records, and answer when it reports."
- **Repoint** every old file name in the instruction files, using the table above. Change the name and only the words that stop being true. Delete any line that is only `@<old file>`, and add no replacement import. A hook in `.claude/settings*.json` that names an old file is shown as its own plan line; edit it only on that yes.

## 4. The plan and the one yes

Show the owner the plan from step 2, in plain words:

1. The other-sessions, other-copies and older-version warnings, if any.
2. "These old files move into sessions/archive/, kept and checked byte for byte, not deleted: <names>."
3. "I'll carry over <n> long-term notes and <m> unfinished tasks into one record (<k> tasks are already in your handoff note, so I won't copy them twice)." Then the draft's path (`<tmp>/import-summary.md`) and its first 10 lines as a sample.
4. Every drafted CLAUDE.md and instruction change, before and after, and the privacy setting if asked.
5. The old to-dos that only point at old files, which will be closed with a reason.
6. "Your handoff note is rebuilt from your session records; its open items are kept and the old note is saved in sessions/archive/."
7. "Nothing is deleted. Undo puts every moved or edited file back; a few new record files stay."

Ask: "Go ahead with this update?" On a no: "Nothing changed." Stop.

## 5. Apply (after the yes, in this order)

Append each step's line to `<upfolder>/progress.md` as soon as the step is done.

1. **Re-plan before any write.** Run `up plan "<workspace>" --out "<tmp>/plan.json"` again. If its moves differ from what the owner saw, show the difference and ask again; a no is still "Nothing changed." If the import path or id changed (the date moved on), use the new ones in the draft. The `Upgrade folder:` it prints is `<upfolder>` from here on.
2. **Back up.** Run `up backup "<workspace>"` followed by every file step 3 will edit or create, `handoff.md`, `.claude/workspace.yml`, the import summary's path and `sessions/lasting.md`. It copies each existing file into `<upfolder>/before/`, records the missing ones as new, records hashes, and never overwrites an earlier backup. Non-zero: say in plain words that the backup failed and nothing was changed; stop. Then move `<tmp>/plan.json` and `<tmp>/import-drafts/` into `<upfolder>/`. Progress: `backed up`.
3. Write the import summary to `sessions/`. Progress: `import written: sessions/<file>`.
4. Make the step 3 edits and the planned `goals:` and `privacy:` changes. Progress: `edits made`.
5. **Apply.** Rerun step 1's session check; a new busy session: say so and ask whether to go on (a no means undo). Run `up apply "<workspace>" --plan "<upfolder>/plan.json"`.
   - Exit 0: progress `applied`.
   - Exit 5 (CLAUDE.md lacks `## Goals` or `## Workspace`): add that heading under step 3's rules and run the same apply again. No new plan, no new question.
   - Exit 3 (a file changed since the plan): make a new plan as in step 5.1, show what changed and ask again; a no means undo.
   - Exit 1 or 2: undo, and say "The update couldn't finish, so I put everything back. Nothing was lost."
   - Exit 4: run it once more (apply finishes what a stopped run left). Then exit 1, 2 or 4: undo, and say "The update couldn't finish, so I put everything back. Nothing was lost."
6. **Handoff.** Run `python "${CLAUDE_PLUGIN_ROOT}/scripts/build_handoff.py" "<workspace>" --require-layout`. Then, for each listed old to-do about an old file, add `- closes: <its id in the new handoff.md>: the old file is archived; its content now lives in CLAUDE.md or the session records` to the import summary's Open items and run it once more. Progress: `handoff built`.
   - Exit 3: "Your old handoff note has damaged markers, so I couldn't rebuild it. Everything else is updated." Offer undo.
   - Exit 4: wait a minute and run it once more; if it fails again, say the note couldn't be saved right now and offer to try later.

## 6. Verify and report

- **Old names.** Grep the instruction files, case-insensitively, for the bare old file names (table above), ignoring any match inside a `sessions/archive/` path. Expect 0. A hit: return to step 3 for that line (it is inside the yes). The same hit twice: show it and let the owner keep it.
- **Records.** Grep the generated part of `handoff.md` and `sessions/lasting.md` the same way. Report the hits; don't loop on them.
- **Checks.** SKILL.md Step 12 checks a (CLAUDE.md and overrides.md exist), c and d, and CLAUDE.md has `## Goals`, `## Workspace` and `## Records check`. A failure: name it in plain words and return to step 3 for it.
- Progress: `verified`.
- **Report:** "Done. <n> old files are saved in sessions/archive/, <m> notes and <k> tasks were carried over, and your handoff note has <j> open items. Nothing was deleted; say "undo the workspace upgrade" any time to put it back." Add the warnings from step 1 again if any stood.
- **Git.** If the workspace is a git repository, offer: "Want me to save this update in git?" On a yes, commit only the paths in `<upfolder>/manifest.json`, the edited instruction files, the new `sessions/` files and `<upfolder>/`.
- **Fewzhun**, once: if the `fewzhun-setup` skill is available and no `.claude/revxl/fewzhun.json` exists in this folder or above (check with Glob, never Bash: Fewzhun's guard blocks shell commands that name its files), offer: "Fewzhun is installed but not set up here. Want to set it up now? These records feed it." The import always feeds `sessions/lasting.md`.
- **Fewzhun drafts**, once, when Fewzhun is set up here: follow `${CLAUDE_PLUGIN_ROOT}/skills/session-closeout/references/fewzhun-feed.md` sections 1 to 3, then part B. It offers to draft the import's lasting facts in Fewzhun on one approval (`draft`, then `draft --build`), and is silent when Fewzhun's harvest already takes them. Without Fewzhun, nothing more.
