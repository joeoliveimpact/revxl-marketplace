# Finishing or undoing an upgrade

Open this from SKILL.md Step 0 (an unfinished upgrade, or the owner asked to undo) or from upgrade.md. Never show this file to the user. Terms are in SKILL.md "Terms used below". Each attempt has its own upgrade folder, `sessions/archive/upgrade-*/`, holding the script's backups (`before/`) and record (`manifest.json`), the plan, the import drafts and `progress.md`.

## Finish

Tell the owner in one line what is left, then continue the newest unfinished attempt after its last progress line. `<folder>` is that attempt's upgrade folder. Add each new line to its `progress.md` as soon as the step is done.

| Last line | Continue with |
|---|---|
| `started`, `backed up` or `import written: ...` | Undo below, this attempt only, then offer the update again from upgrade.md step 1 (the drafts are gone with the session). |
| `edits made` | `up apply "<workspace>" --plan "<folder>/plan.json"`. Exit 0: add `applied`, go on with the next row. Exit 4: run it once more. Anything else: Undo below, this attempt only, and say "The update couldn't finish, so I put everything back. Nothing was lost." |
| `applied` | The handoff note, below, then the next row. |
| `handoff built` | `up check "<workspace>"`: fix each `this workspace names an old file:` line under upgrade.md step 3's rules. SKILL.md Step 12 checks a (CLAUDE.md and overrides.md exist), c and d hold, and CLAUDE.md has `## Goals` and `## Workspace`. Add `verified`, then upgrade.md step 6. |

**The handoff note.** Run `python "${CLAUDE_PLUGIN_ROOT}/scripts/build_handoff.py" "<workspace>" --require-layout --asked` (this is inside the update's yes). Exit 0: when `<folder>/close.txt` exists, add `- closes: <its id in the new handoff.md>: the old file is archived; its content now lives in CLAUDE.md or the session records` to the import summary's Open items for each of its to-dos that no `closes:` line there names yet, and run it once more. Then add `handoff built`.
- Exit 3: "Your old handoff note has damaged markers, so I couldn't rebuild it. Everything else is updated." Offer undo.
- Exit 4: wait a minute and run it once more; if it fails again, say the note couldn't be saved right now and offer to try later.

## Undo

Works for an attempt that stopped part way and for a finished one.

**This attempt only** (one that stopped part way): add `--only "<folder>"` to the command, so a finished update before it stays. The owner asked to undo the workspace upgrade: no `--only`.

1. Run `up undo "<workspace>"`. Newest upgrade first, it moves every archived file back, restores `.claude/workspace.yml`, and puts every backed-up file back; files the update created (the import summary, `sessions/lasting.md`) and any current copy go to that folder's `after-undo/`. It prints a `Reversed:` line per upgrade folder. Steps 2 and 3 run only after it exits 0.
   - Exit 3 naming a saved copy that changed or is missing from the archive ("Changed in the archive", "Missing from the archive"): stop. Say "<file> changed or went missing in the saved copies since the update, so I can't undo safely. Nothing was changed."
   - Exit 3 listing only old files that were made again after the update: name them in plain words and offer: "<file> was created again after the update. I can stop here, or set the newer copy aside in sessions/archive/ and undo again. Which?" Setting aside means moving it to `<that upgrade folder>/recreated/<same path>`; then run step 1 again.
   - Exit 4: run it once more. Exit 4 again: "Undo couldn't finish because a file is in use. Close other programs using this folder, then ask me again." Stop.
   - Exit 2: "The undo record is damaged, so I can't undo safely. Nothing changed." Stop.
2. For each `Reversed:` folder, move build_handoff.py's own import of the old handoff into it: the `written_by: import` summary whose Changes line names `sessions/archive/handoff-imported-*`, and that copy. A later update then imports nothing twice; build_handoff.py never reads subfolders.
3. The script has added `undone` to each of those folders' `progress.md`. Say: "Done: your workspace is back to how it was before the update. The new session notes are kept in sessions/archive/."

## Limits

- Undo puts back every file the update moved or edited. The files it created are kept in `after-undo/`, and the upgrade folders stay in `sessions/archive/`.
- Edits made to a restored file after the update are kept in `after-undo/`, not merged.
- Only workspace-superengine's own files are ever moved; another tool's workspace is never upgraded.
