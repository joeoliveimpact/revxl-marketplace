# This session's Desktop record: earlier ids and top_session_id

`scripts/facts.py` reads all of this and prints it (`earlier ids`, `top session id`, `session notes`). Open this only without Python, or when it says `unclear`. Never show this file to the user.

## Unclear

More than one file has this session's id8, or the one that has it is another session's. Read the frontmatter of each match in `sessions/` and `sessions/archive/`. The file whose `session_id:` is this session's id or one of its `earlier ids` is this session's; in both folders, take the one in `sessions/`. None: say "Another session's notes already have this session's short name, so I can't save these safely." and stop. Skip the rest of this page.

## No Python

`facts.py` can't run, so find its lines by hand, one plain command per call. Claude Code may ask the person about each: say once "This computer has no Python, so Claude asks you about a few look-ups. They only read."

| Fact | How |
|---|---|
| `state`, settings, `layout`, `workspace.yml` | Read `.claude/workspace.yml`. `firm.config.json`, or two of `coach-profile.md`, `pipelines.md`, `follow-up.md`, `client-roster.md`, `attention-needed.md`, `automation-inventory.md`, in the folder (Glob): `foreign` |
| `session id` | `echo $CLAUDE_CODE_SESSION_ID` |
| `transcript` | `ls ~/.claude/projects/*/<session id>.jsonl`, written with forward slashes in your system's form (Windows: `C:/...`, not `/c/...`). Nothing: `none` |
| `transcript bytes` | `wc -c "<transcript>"` |
| `earlier ids`, `top session id` | Sections 1, 2 and 4 below |
| `session notes` | Glob `sessions/*-<id8>.md` and `sessions/archive/*-<id8>.md`, then section 3. None: create `sessions/<date>-<id8>.md`, with the date this session began in UTC (`grep -m1 -o '"timestamp":"[0-9-]*' "<transcript>"`; no transcript: `date -u +%F`), never simply today's: a session that crosses midnight keeps its first file |
| `now (UTC)` | `date -u +%Y-%m-%dT%H:%M:%SZ` |
| `plugin version` | `version` in `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json` |
| `git repository` | `git rev-parse --git-dir`: an error means no |
| `workspace pane`, `jev`, `fewzhun` | Take them as not there |

Claude Code Desktop keeps one small record per session at `<app data>/Claude/claude-code-sessions/<account>/<org>/local_<id>.json`. It is the same file session-cold-takeover's `scripts/inventory.py` reads for every session; this is that read for one session. Records can be over 1 MB, so pull out the fields with grep. Never Read the whole file.

## 1. Find the record and pull its fields (one Bash call)

Each Bash call starts a fresh shell, so run this as one call:

```bash
grep -l "\"cliSessionId\":\"$CLAUDE_CODE_SESSION_ID\"" "${APPDATA:-$HOME/Library/Application Support}/Claude/claude-code-sessions"/*/*/local_*.json 2>/dev/null | while IFS= read -r f; do echo "== $(date -r "$f" +%F_%T) $f"; grep -oE '"(cliSessionId|priorCliSessionIds|spawnedFrom|lineageDetached|displayParentSessionId|dispatchParentId)":(\[[^]]*\]|\{[^}]*\}|"[^"]*"|true|false|null)' "$f"; done
```

- **Prints nothing** (the CLI, Linux, or no Desktop app): there is no record. Use no earlier ids; it is a top session (step 4). That is normal, not an error.
- **More than one `==` block:** an old account or org folder can keep a stale copy. Use the block with the newest date: the live record is the one the app is writing now.
- A field missing from the block is absent. An error such as `No such file` means a path is wrong: fix it and rerun; never read it as absent.

## 2. What the fields mean

| Field | Meaning |
|---|---|
| `priorCliSessionIds` | This session's earlier ids, oldest first. The app gives a session a new id when it is resumed. |
| `spawnedFrom` with `"sideSession":true`, or a `displayParentSessionId` or `dispatchParentId` | Another session started this one as a side session. A `spawnedFrom` without `"sideSession":true` (a session started from a continue chip) is a top session. |
| `lineageDetached: true` | A side session cut loose from its parent. Treat it as a top session. |

## 3. Earlier ids: find the summary

Only when neither `sessions/` nor `sessions/archive/` has a file for this id8. For each earlier id, newest first (right to left), Glob `sessions/*-<its first 8 characters>.md` and `sessions/archive/*-<its first 8 characters>.md`. The first match is this session's summary from before the resume: update it where it is.

- Keep its file name, its `session_id` and its open item ids, because other summaries close items by those ids. New items use **the file's** id8 too and continue after its highest number.
- `transcript:` becomes this session's newest log.

No match for any earlier id: create the file as "No Python" says.

**The curator's parent:** when the record lists `priorCliSessionIds`, pass them to session-curator as its earlier ids. It has no Bash and can't read the record itself.

## 4. top_session_id

Always write the line, except in the last case below.

- **Top session:** no record (the CLI), no side-session field from the table above, or `lineageDetached` is `true`. Write `top_session_id` equal to the file's `session_id` (for a file found by an earlier id, that earlier id).
- **Side session:** the parent's record is `local_<id>.json` for the `local_` id in `spawnedFrom.sessionId`, else `displayParentSessionId`, else `dispatchParentId`, in the same folder as this record. Run step 1's inner `grep -oE` on that file, writing its full path into the command. If that record is a side session too, repeat until you reach one without (or with `lineageDetached: true`). That record is the top session: write its `cliSessionId` (the top of the family, not the direct parent).
- **Side session whose parent record is missing:** leave the line out. Old files without the line also read as side sessions.
