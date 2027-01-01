---
name: super-setup
description: Use to set up a brand-new workspace, to upgrade an older workspace-superengine workspace to the current layout (one summary per session in sessions/, a generated handoff.md, goals in CLAUDE.md), or to undo that upgrade. Creates CLAUDE.md, handoff.md, sessions/, output/, .claude/workspace.yml and .claude/rules/overrides.md; the upgrade archives the old files with nothing deleted. Trigger phrases include "set up this workspace", "scaffold a new workspace", "I just opened an empty folder", "initialize a project here", "make this folder into a workspace", "upgrade this workspace", "undo the workspace upgrade", "super setup", "/super-setup". Leaves other plugins' workspaces (Clawyer, GoHighLevel) alone.
allowed-tools:
  - Read(${CLAUDE_PLUGIN_ROOT}/**)
  - Read(/${CLAUDE_PLUGIN_ROOT}/**)
  - Bash(bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/facts.py" *)
  - Bash(bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/upgrade_layout.py" check *)
  - Bash(bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/upgrade_layout.py" plan * --out *)
---

# super-setup: set up, upgrade or undo

Three jobs: write a new workspace from the templates in this plugin (no model invention), move an older workspace-superengine workspace to layout 2, or undo that move. The layout rules are `${CLAUDE_PLUGIN_ROOT}/docs/session-summary-format.md`.

**One command per Bash call, typed exactly as written here.** This skill's header lets its own commands run without a question; a joined, piped or reworded one shows the person a page of code to approve. Ask with AskUserQuestion: a typed reply ends that, so after one invoke this skill again. Read, search and write files with the file tools, never the shell.

## Terms used below

- `<workspace>`: the absolute path of the folder this session is open in. Every relative path below is relative to it. If it is inside a `.claude/worktrees/` folder, say "Please run this from your main workspace folder, not a working copy. Nothing changed." and stop.
- `python`: `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh"`, typed in full, never put in a shell variable. It finds a working Python 3 and exits 127 when there is none.
- `up`: the full command `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/upgrade_layout.py"`. Always type it in full; `up` is only shorthand on this page.
- Dates you write are UTC, `YYYY-MM-DD`. Paths, folders and ids a script prints are used as printed.
- **Plain words.** Never pass a script's output on as it is: say what it means in plain words, and do any re-run yourself. The owner never runs a command.

## Step 0: Detect what this folder is

1. **Undo asked?** If the owner asked to undo the workspace upgrade, skip the rest of Step 0 and follow [references/upgrade-undo.md](references/upgrade-undo.md) "Undo".
2. **The facts.** Run `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/facts.py" "<workspace>"`. It writes nothing; use its lines instead of looking anything up again. If Bash itself is missing, say: "Setting up or updating a workspace needs Claude Code (the Code tab in the Desktop app, or the terminal version). This chat can't do it. Nothing changed." Stop. With `environment: cowork`, ask once with AskUserQuestion: "Your settings say this workspace runs in Cowork, but this is Claude Code. Switch the setting to Claude Code?" On a yes, set `environment: code`. Either way, continue.
3. **Unfinished upgrade.** Glob `sessions/archive/upgrade-*/progress.md`. If the last line of one is not `verified` or `undone`, say: "An earlier update of this workspace stopped part way. I can finish it, or put everything back the way it was. Which would you like?" (AskUserQuestion). Then follow [references/upgrade-undo.md](references/upgrade-undo.md) "Finish" or "Undo", and stop here.
4. **Branch** on the facts' `state:` line:

   | state | What happens |
   |---|---|
   | `never-set-up` | Fresh setup: Step 1 onward. |
   | `old-layout` | Ask with AskUserQuestion ("Yes, show me the plan", "Not now"): "This workspace uses an older way of keeping notes. I can update it: I'll show you a plan first, nothing is deleted, and you can undo it." On a yes, follow [references/upgrade.md](references/upgrade.md); its step 4 plan is the only yes that changes anything. On "not now": "Nothing changed." Stop. |
   | `foreign` | Say "This folder belongs to another tool (<the tool the `foreign:` line names>), so I'll leave it alone." No offer, no handoff rebuild, no later reminder. Stop. |
   | `layout-2` | The health check below. |

   **Exit 127 (no Python).** Glob the folder. `firm.config.json`, a `.clawyer/` folder, or any two of `coach-profile.md`, `pipelines.md`, `follow-up.md`, `client-roster.md`, `attention-needed.md`, `automation-inventory.md`: say the `foreign` line and stop. No `CLAUDE.md`, `handoff.md`, `.claude/workspace.yml`, `tasks/` or old notes file (`Checkpoint.md`, `MEMORY.md`, `GOALS.md`, `ARCHITECTURE.md`, `PLANNING.md`): fresh setup. Anything else: "Setting up or updating this workspace needs Python 3, a free program Claude uses to move files safely, and this computer doesn't have it. Nothing changed." Stop.

   **Any other non-zero exit:** say in plain words what went wrong and that nothing changed. Stop.

### Layout-2 health check

Read-only until the owner says yes. Check:
- The facts have a `retired:` line (an old notes file is back; an older session made it again): offer [references/upgrade.md](references/upgrade.md) for it.
- `handoff.md` lacks the line `<!-- wsse:handoff:start -->`: the handoff note was never built ([references/upgrade-undo.md](references/upgrade-undo.md) "The handoff note" builds it).
- `up check "<workspace>"` prints a `this workspace names an old file:` line; or `## Goals`, `## Workspace`, `CLAUDE.md` or `.claude/rules/overrides.md` is missing; or Step 12's check d fails.

All clean: "This workspace is already up to date; nothing to do." Stop, so a second run changes nothing. Otherwise name each gap in plain words and offer to fix only those, with one yes: a missing file from its template ([references/by-hand.md](references/by-hand.md) sections 1 and 2, that file only), goals through Step 10.5, an old file name or a missing heading with the Edit tool under upgrade.md step 3's rules. Only a `retired:` file goes through upgrade.md's plan and `up run`; without one there is no plan to make. If this workspace was upgraded, add: "You can also undo the update."

## Ask first when unsure

If the prompt is borderline (it could fit this skill or could just want a quick answer), ask before anything else: "Looks like this might be a new workspace. Want me to set up the core files, or are you set up already and just want to talk?" If the user invoked `/super-setup` directly, skip this.

Before a fresh setup, say once: "I'm about to set up your workspace files: a rules file (so Claude follows the same ground rules every session), a sessions folder that keeps short session notes, one file per session, and a handoff note built from those notes."

## Step 1: Gather context

Ask in one AskUserQuestion batch:
1. **Workspace name:** short, used in headers.
2. **Primary purpose:** one sentence; it goes under the title in `CLAUDE.md`.
3. **Goals:** up to 3 short ones, with a real way out. Word it close to this:

   > Last one, and "I don't know yet" is a completely fine answer: what are up to three things that would tell you this workspace did its job? If you'd rather answer once you've worked in here, just say "not yet" and I'll bring it up at the end of your first work session instead.

   Almost nobody can answer this at setup. **Do not push, do not re-ask, and never fill it in yourself:** a made-up goal is worse than a parked one.

Skip Q1 or Q2 when the folder name or earlier messages already answer it. Always ask Q3.

## Step 2: Write the files

Decide the goals first (Step 10.5): one `--goal` for each one that counts, none when they are parked. Then run this once, with the owner's own words between the double quotes (leave out any `"`, `$` or backtick) and `--mode standard` only if they asked for standard:

`bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/setup_files.py" "<workspace>" --name "<Q1>" --purpose "<Q2>" --goal "<goal>"`

Describe it to Bash as "Create the workspace's 9 starter files". First say: "Claude Code will now show a box asking to run one command. Choose Yes: it creates your files." They say no: "Okay, nothing was created." Stop. It writes the five templates and four empty folders, never overwrites a file, and runs Step 12's checks itself: `checks: passed` means Step 12 is done, unless it kept a `CLAUDE.md` or `workspace.yml` that was already here: then it says `goals: not settled`, and you do Step 10.5 and Step 12's check d yourself. A goal they gave that isn't in the kept file: ask before adding it. Exit 2: fix what it names and run it again. Exit 127 (no Python): [references/by-hand.md](references/by-hand.md).

**A CLAUDE.md already here.** `kept: CLAUDE.md` with `your CLAUDE.md lacks:` in the output. Copy it to `sessions/archive/setup-<date>/CLAUDE.md` first (add `-2`, `-3` if that exists; never overwrite a backup). Ask: "Your CLAUDE.md is missing <the sections>. Add them and change nothing else?" On a yes, add only the missing ones of `## Goals` (filled by Step 10.5) and `## Workspace` (from the template). On a no, leave it untouched; the report then says goals aren't written down yet.

## Step 10.5: Record the goals state (two paths, no third)

| Path | When |
|---|---|
| **ANSWERED** | At least one goal specific enough to check later: "50 qualified leads a month", "every client call has a written summary inside 24 hours". |
| **DEFERRED** | Anything else: skipped, "not yet", "you decide", a vague answer. **When in doubt, DEFERRED.** For a new workspace this is the normal outcome. |

setup_files.py writes both sides of this. When you write them yourself (an upgrade, or a CLAUDE.md that was already there):

**ANSWERED:** each goal is one line under `## Goals`, in the owner's words. In `.claude/workspace.yml`, under `goals:`, set `status: set` and `deferred_on: ""`, each on its own line.

**DEFERRED:** under `## Goals` put `- _Goals parked at setup on YYYY-MM-DD; the first session's closeout proposes them from real work._` (today's date), set `status: deferred` and `deferred_on: "YYYY-MM-DD"` the same way, and say: "Goals are parked until the end of your first work session. I'll suggest some then, based on what you actually work on."

The `goals:` block is what session-start and session-closeout branch on; the line under `## Goals` is what a person sees. Either one alone tells the next closeout that goals are owed.

## Step 12: Verify before reporting

Done already when setup_files.py printed `checks: passed` without `goals: not settled`, and you changed nothing after it. Otherwise run every check. On a failure, fix only what this run wrote, then run the checks again. Never report success while one fails.

- **a. Files:** all 9 exist: `CLAUDE.md`, `.claude/rules/overrides.md`, `.claude/rules/workspace-superengine.md`, `handoff.md`, `.claude/workspace.yml` and the 4 `.gitkeep` files.
- **b. Length:** a `CLAUDE.md` this run wrote is at most 150 lines.
- **c. Placeholders:** no file this run wrote or edited contains `{{`.
- **d. Goals:** exactly one shape holds: **set** (`goals.status: set`, at least one real goal under `## Goals`), **deferred** (`goals.status: deferred`, a real `deferred_on` date, the parked line under `## Goals`), or **declined** (`goals.status: declined`; the owner asked not to be prompted, so leave it). `unset` or no `goals:` block: go back to Step 10.5.

## Step 13: Report

Only after Step 12 passes, in plain words: "Your workspace is ready. I set up a rules file, a sessions folder where each work session leaves its session notes, and a handoff note that fills itself in. Goals: <the goals, or "parked until the end of your first work session">. Want me to start your first work session now?"

## Step 14: Where tasks are kept (say it, don't ask)

The Workspace pane asks this itself, once. After the report, say: "One more thing: open the Workspace pane (type /workspace). It asks where this workspace should keep its tasks: an app you already use, like Linear or Trello, or just your session notes." They answer here instead: invoke the `task-tracker` skill with `connect <app>`, or `disconnect` for the session notes.

---

## Ground rules (the four override constraints)

- **Intent Clarification:** if the workspace name or purpose is ambiguous, ask once.
- **Least Complexity:** 9 files is the whole scaffold. Modules (in `modules/`) add more; this skill does not install them.
- **Surgical Execution:** never overwrite an existing file; change only what the owner said yes to.
- **Declarative Focus:** done means Step 12 passes (fresh setup) or `up run` says `checks: passed` (upgrade).
