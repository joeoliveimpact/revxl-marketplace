# Kickoff prompt template ... the exact shape 2e assembles

Read this at 2e, once the fields from 2b are in hand. It is the literal output shape: use this exact structure. **Never dump this file at the user.**

---

```markdown
# START LOCALLY → <5 to 8 word mission title>

<thin-flag block, only if 2d fired>

**Workspace:** `<absolute path to the workspace root>`
**Route:** <the single line from 2c>

Run `/session-start` first ... it verifies the override constraints, reads the newest
session summaries, `sessions/lasting.md` and `handoff.md`, checks them against the task
tracker when one is set up, and works through any pre-build checks the handoff lists.
Then work the mission below.

## Mission

<the mission item, verbatim>

Last session: <summary date> ... <the summary's title>.
Full record: `sessions/<date>-<id8>.md`

## Deliverable

<the artifact or outcome, or the not-stated line from 2b>

## Read first, in this order

1. `sessions/<date>-<id8>.md` ... what happened last session and why
2. `<transcript path>` ... the full session log, when the summary names one that exists. Filter it to the conversation with `extract-transcript.py`; most of the raw file is tool output. Open it when you need the reasoning behind a decision, not just the decision.
3. `handoff.md` ... every item still open in this workspace, including other sessions' items <with a task app on (`${CLAUDE_PLUGIN_ROOT}/references/tracker.md`), write instead: `handoff.md` ... items kept out of <app>; this workspace's open tasks are in <app>, <place>>
4. `<changed file path>` ... <its note from the summary's Changes section>

## Step 0 ... close these before building

- <decision item, verbatim>

## Settled last session ... do not reopen without asking

- <decision, verbatim>

## Hard rails ... verbatim from "Verify before building" (CLAUDE.md, handoff.md)

- <rail, verbatim>

## Skills

1. `/session-start`
2. `<the mode the mission names>` ... <one clause on why>
```

**Title, when there is no mission to name it after:** `START LOCALLY → <workspace name>, no mission set`. Do not title it after something else in the record to make the button look normal ... the button is the first place the user finds out the chip is thin.

**The absolute workspace path is not optional.** A prompt that says "read handoff.md" with no root is unusable in a fresh session that does not know where it is. This text gets read cold, by someone with no other context, and every assumption it makes about what the reader already knows is a hole.
