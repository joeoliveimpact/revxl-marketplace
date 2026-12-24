# Finishing or undoing an upgrade

Open this from SKILL.md Step 0 (an unfinished upgrade, or the owner asked to undo) or from upgrade.md. Never show this file to the user. Terms are in SKILL.md "Terms used below". Each attempt has its own upgrade folder, `sessions/archive/upgrade-*/`, holding the script's backups (`before/`) and record (`manifest.json`), the plan, the import drafts and `progress.md`.

## Finish

Tell the owner in one line what is left, then continue the newest unfinished attempt after its last progress line (upgrade.md step 5):

| Last line | Continue with |
|---|---|
| `backed up` or `import written: ...` | Undo below, then offer the update again from upgrade.md step 1 (the drafts are gone with the session). |
| `edits made` | Step 5.5, apply, with that folder's `plan.json` (its exit rules hold). |
| `applied` | Step 5.6, then step 6. |
| `handoff built` | Step 6. |

## Undo

Works for an attempt that stopped part way and for a finished one.

1. Run `up undo "<workspace>"`. Newest upgrade first, it moves every archived file back, restores `.claude/workspace.yml`, and puts every backed-up file back; files the update created (the import summary, `sessions/lasting.md`) and any current copy go to that folder's `after-undo/`. It prints a `Reversed:` line per upgrade folder. Steps 2 and 3 run only after it exits 0.
   - Exit 3 naming a saved copy that changed or is missing from the archive ("Changed in the archive", "Missing from the archive"): stop. Say "<file> changed or went missing in the saved copies since the update, so I can't undo safely. Nothing was changed."
   - Exit 3 listing only old files that were made again after the update: name them in plain words and offer: "<file> was created again after the update. I can stop here, or set the newer copy aside in sessions/archive/ and undo again. Which?" Setting aside means moving it to `<that upgrade folder>/recreated/<same path>`; then run step 1 again.
   - Exit 4: run it once more. Exit 4 again: "Undo couldn't finish because a file is in use. Close other programs using this folder, then ask me again." Stop.
   - Exit 2: "The undo record is damaged, so I can't undo safely. Nothing changed." Stop.
2. For each `Reversed:` folder, move build_handoff.py's own import of the old handoff into it: the `written_by: import` summary whose Changes line names `sessions/archive/handoff-imported-*`, and that copy. A later update then imports nothing twice; build_handoff.py never reads subfolders.
3. Append `undone` to each of those folders' `progress.md` and say: "Done: your workspace is back to how it was before the update. The new session notes are kept in sessions/archive/."

## Limits

- Undo puts back every file the update moved or edited. The files it created are kept in `after-undo/`, and the upgrade folders stay in `sessions/archive/`.
- Edits made to a restored file after the update are kept in `after-undo/`, not merged.
- Only workspace-superengine's own files are ever moved; another tool's workspace is never upgraded.
