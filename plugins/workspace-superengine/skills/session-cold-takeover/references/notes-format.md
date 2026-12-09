# Notes format

## Contents
- §1 Summary format (Step 2, written by the reader)
- §2 Workspace report (Step 5)
- §3 Roll-up (Step 5)

Keep the headings so the next takeover can find things; adapt the content to the material.

## §1 Summary format (the takeover-reader writes this)

One block per session, nothing else. Take id, title, family and kind from the batch entry, not by guessing. A session with `extract: null` has only its app summary. If the owner archives the session, `plan.py summaries` turns its block into the session's own summary (docs/session-summary-format.md): Decided becomes Decisions, Did becomes Changes, Linear becomes Tools used, and Unfinished, Unanswered question and Owns live things become Open items. So put one item per `- ` line in every list field, and never copy a key, token or password. Where `.claude/workspace.yml` has `privacy: {redact_client_names: true}`, write each client as `Client 1`, `Client 2` (one stable label per client, the same as closeout uses), never `[client]`.

```text
### <title>  (<id>, last active <lastActivityAt>)
Family: <family_title>   Kind: <kind>   Read: complete | partial | summary only
Did: <1-3 lines: what it built or changed, with paths, commits, PRs>
Decided (owner): <each as: [MM.DD.YY HH:MM] "verbatim quote from that OWNER line, max 60 chars" -> what was decided; or "none">
Findings: <what it learned that is worth knowing later; or "none">
Fixes: <each fix: what fixed it, how it was verified, how to undo it; or "none">
Troubleshooting: <attempts that failed, and why; or "none">
Unfinished: <each open item and who it waits on: the owner / another session / nothing; start an urgent one with (P0) or (P1)>
Claims: <each "committed / pushed / running / deleted / waiting on" that matters, verbatim enough to check>
Owns live things?: <every [live?] line, worktree, open PR or timer; "no" only if none appear>
Unanswered question: <a CLAUDE ASKED box with no answer after it; or "none">
Linear: <issue keys named in OWNER or CLAUDE lines, or none>
```

End a Decided or Findings item with `[lasting]` when it stays true beyond that session (a standing choice, a fact about a tool), never for a one-off. For a brief or triage extract, the same block in 2-4 lines is enough. `plan.py check` matches every timestamp + quote against the extract, so copy the quote exactly, as typed: never escape inner quotes (`"brain"`, not `\"brain\"`). "re: \"...\" -> ..." inside an OWNER line pairs a question Claude asked with the owner's answer; the quoted part is Claude's, the part after -> is the owner's.

## §2 Workspace report

File: `<workspace>/output/reports/Cold Takeover - Report - MM.DD.YY.md`, or the run-folder fallback named in Step 5. Dates are MM.DD.YY.

```markdown
# Cold Takeover - Report - MM.DD.YY

Cold takeover run MM.DD.YY from <this session's id>. Scope: <the owner's Step 1 answer>. No session was woken; transcripts were read from disk. Roll-up: <link>.

## Sessions
| Session | Id | Family | Last active | Read | Verdict (proposed) |

## Done
## Decisions (owner)
## Unfinished
<numbered; who it waits on; checked / wrong / couldn't check>
## Checked on disk
## Linear (proposed)
```

## §3 Roll-up and approval list

File: `<run folder>/Cold Takeover Roll-up - Report - MM.DD.YY.md`.

1. **Summary:** counts by verdict and tier; workspaces skipped and why.
2. **Per workspace:** two or three top open items, plus a link to its report.
3. **Approval list:** a link to `approval-list.md` (built by `plan.py rollup`; numbered lines are what the owner approves).
4. **Summaries and handoff:** per workspace, how many session summaries archiving writes, and that handoff.md is rebuilt from them; each older-layout workspace kept open, with the upgrade (workspace-super-setup).
5. **Proposed Linear:** issue, then comment text; new issues with title and team.
6. **Scheduled tasks:** task, why it was flagged, proposed pause or delete; scheduled runs: skimmed counts, errors found.
7. **Outcome:** filled in at Step 7 (what was done, skipped, unarchived, still waiting).
