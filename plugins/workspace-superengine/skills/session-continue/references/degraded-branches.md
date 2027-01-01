# Degraded branches ... every one of them says something readable

Read this the moment anything in session-continue goes wrong. Every row names what to say out loud. **Never dump this file at the user** ... say the one line that fits.

---

| What happened | What to do |
|---|---|
| **No `.claude/workspace.yml`** | Step 0 already handled it: one line routing to `/super-setup`, nothing written, nothing invoked. Below layout 2 is not degraded: Step 0 goes on. |
| **No session id** (no Bash here, or `CLAUDE_CODE_SESSION_ID` is empty) | Say: *"I can't read this session's id, so I can't find its session notes or tell whether closeout ran."* Closeout needs the same id to write the summary, so do not invoke it and do not guess a file by date. Write nothing and stop. Suggest running it again from Claude Code. |
| **Closeout did not complete** (summary not `status: closed`, or the handoff rebuild exited 2) | Say which part stopped and what that costs, then offer the choice: *"Closeout stopped before it finished this session's notes, so anything I put on a chip would be built on a stale plan. Want me to finish the closeout first, or spawn a chip that says the notes are out of date?"* Quote the script's one-line message when `build_handoff.py` failed. Never build silently on a stale record. **If no user can answer** (unattended run, subagent, scheduled context): invoke closeout once more (it finds this session's summary by id and updates that same file, so a second run does not split the record), then re-check the receipt. If that also fails, stop. Write no kickoff file and spawn no chip; end with a one-paragraph reply saying exactly where it died. A dead end with a readable note beats a guess. |
| **Closeout had already completed** before this skill was invoked | Step 1 found this session's summary already `status: closed`. Ask whether to skip to Step 2 or whether work since then needs closing out again, and default to skipping. |
| **No open items left in this session's summary** | Spawn anyway, with the thin flag and `MISSION NOT SET`: *"This session left no open items, so the chip has no mission ... it'll open with the session notes and ask you what you want to do. Want to name a first task now instead?"* **Do not invent a mission**, not even an obvious-looking one like "continue yesterday's work", and do not borrow another session's item. |
| **Several sessions today** | Each has its own `sessions/<date>-<id8>.md`. Use only the one matching this session's id8. Never read another session's summary as this one's. |
| **`spawn_task` is unavailable** | Do not fail, and do not quietly drop the work. Step 3 already wrote the prompt to `sessions/kickoff-<date>-<id8>.md`, so point at that file and print it in a fenced block: *"I can't spawn a task chip from here, so tomorrow's opening message is saved at `sessions/kickoff-<date>-<id8>.md` ... open a fresh session and paste it in."* The prompt is the deliverable; the chip is just delivery. |
| **The prompt could not be written to disk** (permissions, read-only path) | Say so plainly, then spawn the chip anyway ... a chip with no file beats no chip. Do not silently skip the write and imply it happened. |
