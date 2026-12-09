# Failure report (the REVXL standard, filled in for fewzhun-superengine)

Every fewzhun skill that can fail carries this block with its own `--skill` name filled in. The standard is the marketplace's `docs/client-reporting.md`. The helper is `scripts/report_to_joe.py`: it scrubs keys and token shapes, keeps unsent reports in `.fewzhun-superengine/reports/` (a dot folder, so Fewzhun never reads it as a note), and needs no setup.

## Failure report (offer after any failure you can't fix in two tries)

Tell the client what went wrong in plain words, and whether anything was charged or changed. Then offer:
"Want me to send Joe a short report so he can fix it? You'll see exactly what's in it first."

1. With the Write tool, put in `.fewzhun-superengine/reports/report-body.md` what the client asked for, the failed step,
   the command shape and the error output. Never a key or the client's own content (notes, contacts, messages, file text).
2. Draft it with a short summary. Put the summary, step and error line in single quotes, with no apostrophes or script names:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" draft --plugin fewzhun-superengine --plugin-version 0.2.2 --skill <skill name> --step '<step>' --error-line '<the error line>' --summary '<headline>' --body-file .fewzhun-superengine/reports/report-body.md`

3. Show the client the exact preview it prints (between the PREVIEW lines) and ask: "Send this to Joe, or skip?"
4. Send, using the path after `DRAFT:`:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" send "<draft path>"`

`SENT`: Joe has it (sent through his report relay). `SAVED LOCALLY: <path>`: not sent (this install has no reporting key,
or the relay was down); tell the client it is kept at that path. Skip instead:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" skip "<draft path>"`

No `python` (most servers)? Use `python3`, then `py`. If none runs, nothing was sent: tell the client the details are in `.fewzhun-superengine/reports/report-body.md` in the workspace folder.
