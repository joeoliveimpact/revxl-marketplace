# Suggestions: memory, rule or skill

Open this from Step 3 (part 1) and Step 9 (part 2) of session-closeout. Never show this file to the user. `python` means `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh"`, as in SKILL.md. Below layout 2, or in Cowork: skip both parts.

A suggestion asks "should this be a memory, a rule or a skill?". The note keeper writes them as the session runs; closeout adds what the last stretch holds. Nothing is added to CLAUDE.md and no skill is built without the person's yes.

## 1. Write them into this session's notes

First run `python "${CLAUDE_PLUGIN_ROOT}/scripts/suggestions.py" known "<workspace>"`: every suggestion so far, with what became of it. Then, in this session's file:

- **Suggestions:** something the person may want kept for good. An eighth section, `## Suggestions`, after Open items; add it only when there is one. `n` counts from 1 in this file.
  - `- SG-<id8>-<n> rule (said): <one line, written as an instruction>`: they said how work should always go ("always", "never", "from now on", "every time").
  - `- SG-<id8>-<n> memory (said): <one line, a fact that makes sense on its own>`: they asked for something to be remembered.
  - `(seen)` in place of `(said)`: a correction or a fact that would hold next time too (units, order, tone, names, how a thing is done), without them asking for it to be kept. Write it the first time you see it, worded for any job of that kind: code shows it only once a second session has it too.
  - `- SG-<id8>-<n> skill (seen): <short name>: <the steps, in order>`: a job of three or more steps was finished that looks like it comes back (a weekly report, a client letter, a content batch).
  - **Where it belongs:** add `, everywhere` (`rule (said, everywhere): ...`) only when it would hold just the same in any other folder on their computer: how they like things written, how Claude should talk to them, a format they always want, or they said so ("in every project"). Leave it out when it is about the work itself (how something is made, measured, priced, scheduled or filed), when it names a client, a project, a file or a tool, when they said "here", and when you can't tell: one that is wrongly everywhere changes all their other work.
  - One the `known` list lists already comes up again: `- again: <its id>` and no new suggestion. Its Decisions or Findings line still gets the mark below.
  - Not a suggestion: a choice for this one task, a one-off job, an idea of Claude's they didn't confirm, anything you'd mark `unsure:`. No keys; no client names when the workspace hides them.
  - Every Decisions or Findings line that says the same thing as a suggestion, new, listed or answered long ago, ends with `(suggested)`, after any tag. Fewzhun then leaves it alone, so nobody is asked twice.

Most sessions have none. That is normal: a weak suggestion costs the person's trust in the next one.

## 2. Tell the person

After Step 4, run `python "${CLAUDE_PLUGIN_ROOT}/scripts/suggestions.py" list "<workspace>" --json`. `items` empty: say nothing.

- **The pane is there** (`~/.claude/workspace-superengine/mod/sessions/<session id>.json` exists): one line, for example "2 suggestions are waiting in the Workspace pane, under Approve."
- **No pane** (the terminal): ask about the first 3 in one AskUserQuestion box, one question each, the item's `line` word for word: `Keep this as a <kind>? "<line>"`. Options: "This workspace", "Everywhere" (leave it out when the item's `everywhere` is false) and "No"; the one the item's `place` names comes first, with "(Recommended)". For each answer run
  `python "${CLAUDE_PLUGIN_ROOT}/scripts/suggestions.py" settle "<workspace>" <id> <yes|no> --session "$CLAUDE_CODE_SESSION_ID" --sha <the item's sha> --where <workspace|everywhere>`
  (`--where` only with yes; add `--kind <memory|rule|skill>` when they want it kept as another kind). A yes on a skill: then follow the `build-suggested-skill` skill with that id. No answer: leave it; it comes back at the next closeout.

Every command prints JSON. `ok: false`: say its `reason`. `long: true`: add "That CLAUDE.md is getting long (over 200 lines); want me to suggest what to trim?"

## "Undo that"

`python "${CLAUDE_PLUGIN_ROOT}/scripts/suggestions.py" undo "<workspace>" <id> --session "$CLAUDE_CODE_SESSION_ID"` takes the line back out, and the suggestion waits again. For a skill, also ask, then move its folder to `sessions/archive/removed-skills/`. Not wanted at all: settle it with `no` too, or it comes back at the next closeout.
