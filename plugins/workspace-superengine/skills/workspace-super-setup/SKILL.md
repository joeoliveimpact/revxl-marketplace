---
name: workspace-super-setup
description: Use to set up a brand-new workspace, to upgrade an older workspace-superengine workspace to the current layout (one summary per session in sessions/, a generated handoff.md, goals in CLAUDE.md), or to undo that upgrade. Creates CLAUDE.md, handoff.md, sessions/, output/, .claude/workspace.yml and .claude/rules/overrides.md; the upgrade archives the old files with nothing deleted. Trigger phrases include "set up this workspace", "scaffold a new workspace", "I just opened an empty folder", "initialize a project here", "make this folder into a workspace", "upgrade this workspace", "undo the workspace upgrade", "super setup", "/workspace-super-setup". Leaves other plugins' workspaces (Clawyer, GoHighLevel) alone.
---

# workspace-super-setup: set up, upgrade or undo

Three jobs: write a new workspace from the templates in this plugin (no model invention), move an older workspace-superengine workspace to layout 2, or undo that move. The layout rules are `${CLAUDE_PLUGIN_ROOT}/docs/session-summary-format.md`.

## Terms used below

- `<workspace>`: the absolute path of the folder this session is open in. Every relative path below is relative to it. If it is inside a `.claude/worktrees/` folder, say "Please run this from your main workspace folder, not a working copy. Nothing changed." and stop.
- `python`: `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh"`. It finds a working Python 3 and exits 127 when there is none.
- `up`: the full command `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/upgrade_layout.py"`. Always type it in full; `up` is only shorthand on this page.
- Dates you write are UTC, `YYYY-MM-DD`. Paths, folders and ids a script prints are used as printed.
- **Plain words.** Never pass a script's output on as it is: say what it means in plain words, and do any re-run yourself. The owner never runs a command.

## Step 0: Detect what this folder is

1. **Undo asked?** If the owner asked to undo the workspace upgrade, skip the rest of Step 0 and follow [references/upgrade-undo.md](references/upgrade-undo.md) "Undo".
2. **Environment.** Run `echo workspace-env-probe` with Bash. If it fails, say: "Setting up or updating a workspace needs Claude Code (the Code tab in the Desktop app, or the terminal version). This chat can't do it. Nothing changed." Stop. If it works but `.claude/workspace.yml` says `environment: cowork`, ask once: "Your settings say this workspace runs in Cowork, but this is Claude Code. Switch the setting to Claude Code?" On a yes, set `environment: code`. Either way, continue.
3. **Unfinished upgrade.** Glob `sessions/archive/upgrade-*/progress.md`. If the last line of one is not `verified` or `undone`, say: "An earlier update of this workspace stopped part way. I can finish it, or put everything back the way it was. Which would you like?" Then follow [references/upgrade-undo.md](references/upgrade-undo.md) "Finish" or "Undo", and stop here.
4. **Detect.** Run `up detect "<workspace>"` and branch on its `state:` line:

   | state | What happens |
   |---|---|
   | `never-set-up` | Fresh setup: Step 1 onward. |
   | `old-layout` | Say: "This workspace uses an older way of keeping notes. I can update it: I'll show you a plan first, nothing is deleted, and you can undo it." On a yes, follow [references/upgrade.md](references/upgrade.md); its step 4 plan is the only yes that changes anything. On "not now": "Nothing changed." Stop. |
   | `foreign` | Say "This folder belongs to another tool (<the tool the `foreign:` line names>), so I'll leave it alone." No offer, no handoff rebuild, no later reminder. Stop. |
   | `layout-2` | The health check below. |

   **Exit 127 (no Python).** Glob the folder. `firm.config.json`, a `.clawyer/` folder, or any two of `coach-profile.md`, `pipelines.md`, `follow-up.md`, `client-roster.md`, `attention-needed.md`, `automation-inventory.md`: say the `foreign` line and stop. No `CLAUDE.md`, `handoff.md`, `.claude/workspace.yml`, `tasks/` or old notes file (`Checkpoint.md`, `MEMORY.md`, `GOALS.md`, `ARCHITECTURE.md`, `PLANNING.md`): fresh setup. Anything else: "Setting up or updating this workspace needs Python 3, a free program Claude uses to move files safely, and this computer doesn't have it. Nothing changed." Stop.

   **Any other non-zero exit:** say in plain words what went wrong and that nothing changed. Stop.

### Layout-2 health check

Read-only until the owner says yes. Check:
- `up detect` prints a `retired:` line (an old notes file is back; an older session made it again): offer [references/upgrade.md](references/upgrade.md) for it.
- `handoff.md` lacks the line `<!-- wsse:handoff:start -->`: the handoff note was never built (upgrade.md step 5.6 builds it).
- upgrade.md step 6's checks find an old file name in an instruction file, or a missing `## Goals` or `## Workspace`, or a missing `CLAUDE.md` or `.claude/rules/overrides.md`, or Step 12's check d fails.

All clean: "This workspace is already up to date; nothing to do." Stop, so a second run changes nothing. Otherwise name each gap in plain words and offer to fix only those, with one yes: a missing file from its template (Steps 1 to 10, never overwriting), goals through Step 10.5, the rest through upgrade.md. If this workspace was upgraded, add: "You can also undo the update."

## Ask first when unsure

If the prompt is borderline (it could fit this skill or could just want a quick answer), ask before anything else: "Looks like this might be a new workspace. Want me to set up the core files, or are you set up already and just want to talk?" If the user invoked `/workspace-super-setup` directly, skip this.

Before a fresh setup, say once: "I'm about to set up your workspace files: a rules file (so Claude follows the same ground rules every session), a sessions folder that keeps short session notes, one file per session, and a handoff note built from those notes."

## Step 1: Gather context

Ask in one AskUserQuestion batch:
1. **Workspace name:** short, used in headers.
2. **Primary purpose:** one sentence; it goes under the title in `CLAUDE.md`.
3. **Goals:** up to 3 short ones, with a real way out. Word it close to this:

   > Last one, and "I don't know yet" is a completely fine answer: what are up to three things that would tell you this workspace did its job? If you'd rather answer once you've worked in here, just say "not yet" and I'll bring it up at the end of your first work session instead.

   Almost nobody can answer this at setup. **Do not push, do not re-ask, and never fill it in yourself:** a made-up goal is worse than a parked one.

Skip Q1 or Q2 when the folder name or earlier messages already answer it. Always ask Q3.

## Step 2: Compute substitutions

- `{{WORKSPACE_NAME}}`: Q1. `{{PURPOSE}}`: Q2. `{{DATE}}`: today.
- `{{PLUGIN_VERSION}}`: `version` in `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`.
- `{{GOAL_1}}` to `{{GOAL_3}}` belong to Step 10.5; Steps 3-10 leave them.

## Steps 3-10: Copy the 5 template files

For each template under `${CLAUDE_PLUGIN_ROOT}/skills/workspace-super-setup/templates/`, read it, substitute every placeholder except `{{GOAL_n}}`, and Write it to its destination. Never overwrite: skip a file that already exists.

| Source (in plugin) | Destination (in workspace) |
|---|---|
| `templates/rules/overrides.md` | `.claude/rules/overrides.md` |
| `templates/rules/workspace-superengine.md` | `.claude/rules/workspace-superengine.md` (word for word; the start hook keeps it current) |
| `templates/CLAUDE.md` | `CLAUDE.md` |
| `templates/handoff.md` | `handoff.md` (markers only; the first session's closeout fills it) |
| `templates/workspace.yml` | `.claude/workspace.yml` |

**A CLAUDE.md already here.** Copy it to `sessions/archive/setup-<date>/CLAUDE.md` first (add `-2`, `-3` if that exists; never overwrite a backup). Ask: "Your CLAUDE.md is missing <the sections>. Add them and change nothing else?" On a yes, add only the missing ones of `## Goals` (filled by Step 10.5) and `## Workspace` (from the template). On a no, leave it untouched; the report then says goals aren't written down yet.

## Step 10.5: Record the goals state (two paths, no third)

| Path | When |
|---|---|
| **ANSWERED** | At least one goal specific enough to check later: "50 qualified leads a month", "every client call has a written summary inside 24 hours". |
| **DEFERRED** | Anything else: skipped, "not yet", "you decide", a vague answer. **When in doubt, DEFERRED.** For a new workspace this is the normal outcome. |

**ANSWERED:** each `{{GOAL_n}}` line under `## Goals` becomes one goal in the owner's words; delete the unused ones. In `.claude/workspace.yml` set `goals: {status: set, deferred_on: ""}`.

**DEFERRED:** replace the `{{GOAL_n}}` lines with `- _Goals parked at setup on YYYY-MM-DD; the first session's closeout proposes them from real work._` (today's date), set `goals: {status: deferred, deferred_on: "YYYY-MM-DD"}`, and say: "Goals are parked until the end of your first work session. I'll suggest some then, based on what you actually work on."

The `goals:` block is what session-start and session-closeout branch on; the line under `## Goals` is what a person sees. Either one alone tells the next closeout that goals are owed.

## Step 11: Create the 4 placeholder folders

Empty `.gitkeep` files: `output/drafts/.gitkeep`, `output/final/.gitkeep`, `.claude/rules/.gitkeep`, `sessions/.gitkeep`.

## Step 12: Verify before reporting

Run every check. On a failure, fix only what this run wrote, then run the checks again. Never report success while one fails.

- **a. Files:** all 9 exist: `CLAUDE.md`, `.claude/rules/overrides.md`, `.claude/rules/workspace-superengine.md`, `handoff.md`, `.claude/workspace.yml` and the 4 `.gitkeep` files.
- **b. Length:** a `CLAUDE.md` this run wrote is at most 150 lines.
- **c. Placeholders:** no file this run wrote or edited contains `{{`.
- **d. Goals:** exactly one shape holds: **set** (`goals.status: set`, at least one real goal under `## Goals`), **deferred** (`goals.status: deferred`, a real `deferred_on` date, the parked line under `## Goals`), or **declined** (`goals.status: declined`; the owner asked not to be prompted, so leave it). `unset` or no `goals:` block: go back to Step 10.5.

## Step 13: Report

Only after Step 12 passes, in plain words: "Your workspace is ready. I set up a rules file, a sessions folder where each work session leaves its session notes, and a handoff note that fills itself in. Goals: <the goals, or "parked until the end of your first work session">. Want me to start your first work session now?"

## Step 14: Linear tracking (conditional)

A no-op unless both hold: the Linear MCP is connected (a `list_teams` probe succeeds) **and** the `linear-kickoff` skill is available. Otherwise skip silently. If both hold, offer: "Want me to connect this workspace to Linear, so your tasks there stay in step with your session notes?" On a yes, invoke `linear-kickoff` in **tracking-only mode** and tell it: "This workspace keeps tracker state only in `.claude/workspace.yml` under `linear:`. Its CLAUDE.md has no `## Linear Tracking` section, so skip the CLAUDE.md step."

---

## Ground rules (the four override constraints)

- **Intent Clarification:** if the workspace name or purpose is ambiguous, ask once.
- **Least Complexity:** 9 files is the whole scaffold. Modules (in `modules/`) add more; this skill does not install them.
- **Surgical Execution:** never overwrite an existing file; change only what the owner said yes to.
- **Declarative Focus:** done means Step 12 passes (fresh setup) or upgrade.md step 6 passes (upgrade).
