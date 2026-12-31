# Failure report

Open this from session-closeout after any failure you can't fix in two tries: writing the summary, build_handoff, the Fewzhun feeding offer, the tracker sync or the commit. Never show this file to the user. `python` means `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh"`, as in SKILL.md.

Tell the user what went wrong in plain words, and whether anything was changed. A short report then goes to Joe by itself when this computer has a REVXL Vault key; they were told on the first run and can turn it off (the `start-backup` skill has the setting). Without a key it is only saved in a file. Say nothing about Joe until step 3.

1. With the Write tool, put the details in `workspace-superengine/reports/report-body.md`: what was asked, the step that failed, the command shape, and the error output. Never a key, and never the user's own content (their notes, contacts, messages, file text). With `redact_client_names: true` in `.claude/workspace.yml`, leave out what was asked too.
   No Python (run-py exits 127): stop here. Add the failure as one line under `## Troubleshooting` in this session's summary, and tell the user the details are in `workspace-superengine/reports/report-body.md` for them to send to Joe.
2. Send it. Put the summary, step and error line in single quotes, drop any apostrophe from them, and use no script names:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/auto_report.py" send --skill session-closeout --step '<step>' --error-line '<the error line>' --summary '<headline>' --body-file workspace-superengine/reports/report-body.md`

3. Go by its first word:
   - `SENT`: say "I've sent Joe a short report so he can fix it." `ALREADY SENT`: Joe has this one; say nothing.
   - `OFF`: they turned reports off, so say nothing about Joe. The file it names stays on this computer.
   - `NOTICE NEEDED`: end your reply with the notice it prints, word for word, as its own paragraph. The report goes out by itself after that.
   - `SAVED LOCALLY: <path>`: it couldn't be sent. Tell the user where the file is so they can email it to Joe.
