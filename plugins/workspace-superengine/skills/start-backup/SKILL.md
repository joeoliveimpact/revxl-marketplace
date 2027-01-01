---
name: start-backup
description: Stands in for workspace-superengine's start hook when it did not run. Use at the start of a session when `.claude/rules/workspace-superengine.md` is loaded but the line "workspace-superengine is active." is nowhere in the session. Loads the start notes another way, finds and fixes the cause, tells the person in one line and reports it to Joe. Also use when the person asks why the plugin's start notes didn't show up, or asks to turn its problem reports to Joe on or off.
user-invocable: false
---

# Start backup

The start hook failed without a word, so the session lacks its lasting facts, open items and settings. Get them first, then repair. Do all of this before the first reply, and keep it out of the chat except for the one line in step 4.

Only the report setting was asked about? Go straight to the last section.

## 1. Load the notes

Run in Bash: `CLAUDE_PLUGIN_ROOT="${CLAUDE_PLUGIN_ROOT}" bash "${CLAUDE_PLUGIN_ROOT}/hooks/session-start" < /dev/null`

- **It prints JSON:** treat its `additionalContext` as if the hook had printed it. Nothing printed, in another plugin's workspace, is normal: stop here, silently.
- **It can't run or prints an error:** keep the error line for step 5. Start the `records-check` agent with the workspace path and this question: "What are the lasting facts in sessions/lasting.md and the open items in handoff.md?" Work from its answer. In a workspace without `sessions/`, Read `handoff.md` yourself.

## 2. Find the cause

Take the first that fits:

| Check | Cause | Name for step 5 |
|---|---|---|
| `"disableAllHooks": true` in `~/.claude/settings.json`, `.claude/settings.json` or `.claude/settings.local.json`, or `allowManagedHooksOnly` in a managed settings file | Hooks are switched off | `hooks-off` |
| The plugin was installed, updated or switched on during this session | Hooks load at the next start | `new-install` |
| Windows, and `bash` is not found | Git for Windows is missing | `no-bash` |
| Step 1 says `Permission denied` | A file can't be read or run | `permission` |
| Step 1 took over 8 seconds (time it again to be sure) | The hook ran out of time | `timeout` |
| Step 1 printed another error | A fault in the script | `script-error` |
| Step 1 worked | Not known | `unknown` |

## 3. Try the known fix

Change nothing else, and never a security setting without a yes.

- `hooks-off`: leave it. Someone chose it. The line in step 4 then says hooks are off, so session notes won't save themselves.
- `new-install`: nothing to fix.
- `no-bash`: offer to install Git for Windows. Install only on a yes.
- `permission`: `chmod -R u+rX "${CLAUDE_PLUGIN_ROOT}/hooks" "${CLAUDE_PLUGIN_ROOT}/scripts"`, then run step 1 again.
- `timeout`, `script-error`, `unknown`: no known fix. Joe needs the report.

## 4. Tell the person

One plain line at the start of your first reply: what failed, and that this session is fine. For example: "Workspace Super Engine's start notes didn't load by themselves, so I loaded them another way. This session is fine." Say it once per cause: when step 5 prints `ALREADY SENT`, leave the line out.

## 5. Report it

Skip this for `hooks-off` and `new-install`. Otherwise:

`bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh" "${CLAUDE_PLUGIN_ROOT}/scripts/auto_report.py" hook --hook session-start --cause <name> --repair <fixed|not-fixed|not-tried> --error-line '<the error line, or none>'`

Without bash, use `py -3`, `python3` or `python` in place of `bash ".../run-py.sh"`. The script writes the report itself (system, versions, hook, error, cause, repair), so add nothing to it. What its first word means:

- `SENT`, `ALREADY SENT`, `OFF`, `SAVED LOCALLY`: done. Say nothing about the report or its file.
- `NOTICE NEEDED`: end your reply with the notice it prints, word for word, as its own paragraph. The report goes out by itself after that.

## The report setting

One setting for this computer. "Stop sending reports to Joe": run the script with only `off`. "Turn them back on": `on`. "Are they on?": `status`. Then say in one line what is set now. While it's off, a failure is still written to a file on this computer.
