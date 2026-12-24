# Sorting summary items with Jev (shadow mode)

Open this only from Step 3, and only when Jev is set up. Jev is optional: without it your own sort is the whole answer, and closeout says nothing about Jev.

**Jev is set up** when `~/.claude/skills/claude-x-jev/scripts/jev.py` exists AND one of these holds: `JEV_API_BASE` is set, `OPENROUTER_API_KEY` is set, or `~/.config/openrouter/api_key` exists. Check quietly. Never ask a client to set Jev up from here.

**Shadow mode.** The summary keeps your sort. Jev's pick is only logged beside it, so a person can later label real items and `jev.py tune` can measure a threshold. Jev's pick is never written into the summary in this release.

1. **Write the items file** outside the workspace, so it is never committed: `~/.claude/workspace-superengine/jev-shadow/<YYYY-MM-DD>-<id8>.items.json`. A JSON array, one object per summary bullet, skipping `- none` lines and the Tools used section:

   ```json
   [{"_id": "1", "text": "<the bullet, already redacted>", "session_title": "<the summary title>", "_claude": "<your section>"}]
   ```

   `_claude` is one of `decision`, `finding`, `fix`, `troubleshooting`, `change`, `open_item`, `other`. Fields starting with `_` are not sent to Jev, so your answer cannot leak into its question. Only redacted text goes in: this file is sent to an outside service.

2. **Run it** (a few seconds; give it at most 60):

   `python ~/.claude/skills/claude-x-jev/scripts/jev.py ask --preset "${CLAUDE_PLUGIN_ROOT}/skills/session-closeout/references/summary-sort.json" --input "<items file>" --out "<items file without .items.json>.out.jsonl"`

   Keep both files. With the preset they make every answer rerunnable.

3. **A failure is an error, never a label.** A non-zero exit, or any row with `_error`: say one line ("Jev's shadow sort didn't run: <the error line>. Your session notes are unaffected.") and go on. HTTP 402 means the shared OpenRouter balance is empty: say so and do not retry.

4. **Disagreements change nothing.** Where Jev's pick differs from `_claude`, leave the summary as written. The log is the record.
