# Failure report

Open this from session-closeout after any failure you can't fix in two tries: writing the summary, build_handoff, the Fewzhun feeding offer, the tracker sync or the commit. Never show this file to the user. `python` means `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh"`, as in SKILL.md.

Tell the user what went wrong in plain words, and whether anything was changed. Then offer: "Want me to send Joe a short report so he can fix it? You'll see exactly what's in it first."

1. With the Write tool, put the details in `workspace-superengine/reports/report-body.md`: what was asked, the step that failed, the command shape, and the error output. Never a key, and never the user's own content (their notes, contacts, messages, file text).
   No Python (run-py exits 127): stop here. Add the failure as one line under `## Troubleshooting` in this session's summary, and tell the user the details are in `workspace-superengine/reports/report-body.md` for them to send to Joe.
2. Draft it. Put the summary, step and error line in single quotes, drop any apostrophe from them, and use no script names. `<version>` is the `version` in `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" draft --plugin workspace-superengine --plugin-version <version> --skill session-closeout --step '<step>' --error-line '<the error line>' --summary '<headline>' --body-file workspace-superengine/reports/report-body.md`

3. Show the user the exact preview it prints (between the PREVIEW lines) and ask: "Send this to Joe, or skip?"
4. Send, using the path after `DRAFT:`: `python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" send "<draft path>"`. `SENT` means Joe has it. `SAVED LOCALLY: <path>` means it couldn't be sent; tell the user where the file is so they can email it to Joe. Skip instead: `python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" skip "<draft path>"`.
