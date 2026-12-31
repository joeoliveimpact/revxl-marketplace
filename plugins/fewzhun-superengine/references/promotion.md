# Promotion: approved drafts into the notes repo, under the agent's own GitHub identity

The nightly harvest only stages drafts (`fewzhun draft` on the server stages them too). A named person approves each exact version through a Fewzhun channel (`fewzhun approvals send`, then `pull`; see `references/approvals.md`). Promote then turns each approved draft into an active note in the client's own git clone of the notes repo and commits it. **It never pushes and never touches a remote.** Pushing is the client's agent's own step, with its own GitHub access, after the owner's yes. The box itself has only a read-only deploy key and never writes to GitHub.

Every value in `<angle brackets>` is a placeholder.

## Who runs it

The client's own agent on the server, or the owner's agent. Promote reads the root-only staging folder, so it runs with admin rights (`sudo -n`).

## One-time setup of the agent's clone

1. The agent keeps its own clone of the notes repo on the server, for example `<agent home>/notes`. It is a different clone from the box's read-only copy in `<root>/vault`; never point promote at `<root>/vault`.
2. Give the clone the agent's own commit identity (set in the clone only, not globally):

   ```sh
   git -C <clone> config user.name "<agent name>"
   git -C <clone> config user.email "<agent email or GitHub noreply address>"
   ```

   Promote refuses a clone with no identity: `the repo has no git identity`.
3. The agent's push access is its own: an SSH key or a fine-grained GitHub token with write access to that one repo, stored where only the agent's user can read it. It is never the box's deploy key and never a reader token.
4. Put the clone's path in `harvest.promote.repo`: the 15-minute loop promotes there, and `--repo` can be left out. It is an owner setting: `sudo -n fewzhun config propose harvest.promote.repo '"<clone>"'`, applied once the owner approves it at the signer.

## Each time

The 15-minute loop (`fewzhun loop`) does steps 2 and 3 by itself once the clone is set. By hand:

```sh
# 1. bring the clone up to date first, so the new notes land on the latest main
git -C <clone> pull --ff-only

# 2. preview: lists what it would do, changes nothing
sudo -n fewzhun promote --repo <clone>

# 3. on the owner's yes: write the notes and commit them
sudo -n fewzhun promote --repo <clone> --apply

# 4. on the owner's separate yes: the agent pushes with its own access
git -C <clone> push
```

What promote does for each draft whose exact version a named person approved, not yet promoted:
- Leaves a private note (in a `private/` folder, or marked `private`, `pii` or `sensitive`: `true`) where it is, whatever was approved, and says so.
- Sets the fields from `harvest.promote.on_promote` (by default `status: active` and `last_verified: <today>`).
- Puts it in the folder its type maps to in `harvest.schema.folders` (a type with no folder is refused).
- Runs the note check, the threat scan and the secret-path gate. A hit blocks that note, with the line numbers. It is never redacted or forced in.
- Writes `<clone>/<folder>/<id>.md`. An existing file there is never overwritten; that note is reported as blocked.
- `--apply` commits exactly those files, with the clone's own identity and with git hooks off.
- A `supersedes: <id>` on the draft retires exactly that note in the same commit (`status: superseded`, `superseded_by`, moved to `_archive/`).
- Records each promoted note in `<root>/status/promoted.jsonl`, so a second run changes nothing. The row's `final_sha` is the version written; the rules generator counts a promoted rule as in force only while its text still has that version.

Exit codes: 0 nothing blocked, 1 something blocked or failed, 2 the input was refused, 3 needs setup.

## Drafts approved some other way

There is no way around the approval: `--ids` / `--by` are gone. A decision made outside a Fewzhun channel (a chat thread, a 0.1.0 `harvest decide` line) is not a named approval of the exact version. `fewzhun approvals legacy` lists the unnamed ones; send those drafts again (`fewzhun approvals send --channel <channel>`) so the person approves them by name.

## What never happens

- Promote never pushes, never adds or changes a remote, and never runs git hooks.
- It never edits the staging folder or the approvals log.
- The agent never pushes without the owner's yes, and never force-pushes.

## Approvals from the CLI

- `fewzhun approvals pending`: drafts with no named decision on their current version (a server's staged drafts too).
- `fewzhun approvals send --channel chat|telegram|pane|github [--id a,b]`: one card per draft. For `chat` it prints the card and the exact question-box input. With signing required it sends Telegram cards to the signer, and refuses `chat` and `pane`.
- `fewzhun approvals pull [--channel telegram|github] [--pr 12,13]`: records new taps or merged PRs. With signing it has the signer sign each `--pr` merge, pulls and verifies the signed statements (`signed: ...` lines) and applies signed setting changes. Taps already judged are not read again, and it exits 0 when nothing is new.
- `fewzhun approvals verify`: re-checks every decision. GitHub: the PR is read again from the GitHub API (merged by that listed login, at that commit, holding that version). Telegram: the decision's nonce and message id must match a card this install sent. Chat, pane and vouched rows have no record off this computer, so they are listed as unverifiable. Rows that do not count now are listed as `not in force`. Exit 1 when a receipt does not match or a row is not in force. With signing it also prints the key fingerprints. It and `check` always print `owner settings` (the owner-only config) and its sha256. The rules generator warns (never blocks) on rules whose approval failed or was never checked.
- `fewzhun approvals decide <nonce> approve|reject --session <id>`: one pane press, with the pane key on stdin. Only the pane runs it; the guard denies it to Claude.
- `fewzhun approvals add-pane --session <id> [--name <name>]`: the pane registers its key (the key's sha256 on stdin) through one owner card. Only the pane's own program runs it; the guard denies it to Claude, who asks the waiting card with `approvals send --channel chat --id <pane-...>`.
- `fewzhun approvals legacy`: the unnamed rows below.
- `fewzhun approvals retire <rule id> --channel chat|telegram`: a card carrying a rule's text in force now. Reject retires that version (the next `rules` run removes it and lists it as `retired`); Approve keeps it.

`fewzhun import --vouched <list> --vouched-by <name> --apply` writes the vouched notes active and puts them on ONE list a person approves like a note (question box locally, the signer with signing). Until then they are not in force; approved locally, each gets an `import:vouched` row with the voucher's name, but for a note edited since the list was made: the answer names it, and it stays out of search, as does each note of a list that got a No. Nothing asks for it by itself: with `status: draft` in it, it waits in `approvals pending` like any draft. No file is changed.
