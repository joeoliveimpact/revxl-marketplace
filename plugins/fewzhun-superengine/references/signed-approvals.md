# Signed approvals (servers)

On a server the agent often runs as root with a shell. Anything that runs as root can write any file on the box: an approvals log row, a Telegram tap, a sent-card record, a promote record. So on a server, an approval only counts when the box can VERIFY it and could not have MADE it. That is what signed approvals do.

## How it works

1. The box sends each draft as a card, with the note's full text, to the **signer**, a small service that runs OFF the box: the n8n workflow in `${CLAUDE_PLUGIN_ROOT}/signer/n8n-signer.workflow.json`, or the reference local signer on the owner's own computer (`signer/local-signer.mjs`). Setup for both: `${CLAUDE_PLUGIN_ROOT}/signer/README.md`.
2. The signer computes the note's version (sha) from that text itself, refuses a card whose sha or id does not match the text, and posts what it derives from the text (a note's private parts shown as `[private part hidden]`; every other card whole) to Telegram with ITS OWN bot. The bot token lives only in the signer, never on the box.
3. A person taps Approve or Reject. The signer checks the tapper's Telegram user id against ITS OWN approver list for that install, then signs a statement with the install's Ed25519 private key. The private key lives only in the signer.
4. The box pulls the signed statements (`fewzhun approvals pull`, and the 15-minute loop) and verifies each with the public key in its config. It keeps them in `approvals/signed.jsonl`, which is only a cache: every statement is verified again each time it is read, and a statement missing from it (a gap in the signer's `seq`) is read again from the signer.

The statement format is in `${CLAUDE_PLUGIN_ROOT}/references/shared-format.md` ("Signed approval statement").

## What counts when signing is required

Only these:
- A statement that verifies with a key in `approvals.signing.public_keys`, issued for this install (`approvals.signing.install`), for the note's id and its exact current version (sha), with the decision approve. The later statement for a version wins (the signer's `seq`), so a later reject revokes.
- A GitHub pull request merge, once the signer has read it from the GitHub API with its own token, checked the merger against its own GitHub approver list and signed it (`fewzhun approvals pull --pr <n>`). The box never counts a merge it read itself: one trust root.
- A vouched import, once the owner approved its one vouch card (every id and version on it) at the signer.
- A one-time guard permission (0.2.4, statement kind `guard_override`): when the guard blocks a settings change, a delete of Fewzhun's data or a command it cannot read, `fewzhun guard allow-once <sha>` sends the exact call to the signer as one card, headed "Allow one blocked command?" (the local signer: "Guard: allow one blocked call once"). After `fewzhun approvals pull`, a signed approve of that card lets exactly that call run once, within 10 minutes of the signed time; a signed reject, a replayed or altered statement, or one for a card this box never sent lets nothing run. `approvals pull` says how many minutes a permission has left, or that it ran out, and lists live ones the 15-minute loop already pulled (0.2.5). If the signer's reply to a card is lost, the owner's answer still counts, and asking again sends the same card, not a second one. It applies no setting and approves no note. It needs a signer that knows the kind (`signer/README.md`, "Updating a live signer"); an older signer answers 400 and the box says so. It works on a signed local install. On a server it works only when Claude runs as root there and both the server's installed `fewzhun` copy and the signer are updated: in a normal server session Claude is not root, the guard cannot read the install config, and no allow-once is offered.
- An active rule note that `promote` wrote from a signed draft: the promote record must carry that draft's text, the draft's version must have a signed approve, and the active note may differ from it only in `status`, `last_verified` and `tags`. The record is checked, never trusted.

To take out a rule that is in force, `fewzhun approvals retire <id> --channel telegram` sends its text in force now to the signer as a card, headed "Retire this rule?", with the buttons "Keep it" (an approve) and "Retire it" (a reject); the local signer heads it "Retire rule <id>? Reject retires this rule; Approve keeps it."; a signed Reject of that version retires it (the next `rules` run or the loop removes its file and lists it as `retired`), and Approve keeps it. A retired version is not in force anywhere: from that run on, a curated search and `read` hide it too (the run lists it in `<work folder>/status/retired.json`, readable by the search service). The note itself stays `status: active` until it is changed; an edited version is a new one and needs its own yes.

The guard on a server is the same accident brake as everywhere (`references/approvals.md`, "What approvals protect against", lists exactly the shapes it denies and its known limits). For the CLI: it runs only as `sudo -n fewzhun ...`, `fewzhun`, the `/usr/local/bin` wrappers or `node <plugin>/cli/fewzhun.mjs`, with the skills' subcommands. A command names it where `fewzhun` or a `cli/fewzhun.mjs` path is followed by a subcommand or a `$` word, or as a `bin/fewzhun` or `cli/fewzhun` program (the name or a path as mere text, `docker logs fewzhun`, does not; a plain variable set to the CLI path is judged as that path). Naming it is denied under any program but the text-only ones (`NON_RUNNING` in `hooks/guard.mjs`), and under those when `git -c` (an `!`alias, `core.pager`/`editor`/`sshCommand`/`fsmonitor`/`hooksPath`, `*.textconv`/`diff.external`/`sequence.editor`/`credential.helper`/`gpg.program`/`filter.*`), `man -P`/`MANPAGER=` or a pipe into `sh`/`bash`/`pwsh`/`node`/`python`/`perl`/`ruby`/`xargs` would run it. Also denied: a command naming it that holds `NODE_OPTIONS`/`NODE_PATH` text or sets `HOME`/`BASH_ENV`/`ENV`/`FEWZHUN_*`/`PATH`/`XDG_*`/`APPDATA`/`LOCALAPPDATA`/`USERPROFILE` anywhere (except PowerShell `$env:HOME`/`$env:USERPROFILE`, a known limit), and `sudo` with `-E` or `--preserve-env` running node, python or the CLI, with `env` or `VAR=value`, or with a shell string that builds the program at run time.

**The loop is the trust path, not the guard.** The guard sees only Claude's own tool calls. `fewzhun-loop.service` runs every 15 minutes with `NODE_OPTIONS` and `NODE_PATH` cleared by its unit, pulls the signed statements fresh and rewrites every generated rule file to exactly the rules in force: a file changed by hand, or written by a run that something tampered with, is put back (a copy is kept in `<root>/rules/backups/<time>/`) and the owner gets an alert through the signer. So a forged rule line lives at most until the next loop, and `fewzhun check` flags it in between. A signed local install has no loop; its session-start hook (`hooks/session-rules.mjs`: quiet, 10-second limit, never blocks) does the same rewrite once rules have run there.

**Known limits of the guard** (it matches text; the same user or root is out of its reach): any settings hook runs code; shell startup files it does not list (`.bash_aliases`, `.envrc`); globs, brace expansion and paths built at run time (a profile named by `$PROFILE` too); a script written, then run; a preload that clears its own traces before the CLI checks; any process of the same user outside Claude's tools (full list: `references/approvals.md`). On a server the trust path is the signed approvals plus the clean loop above, never the guard.

Everything else is "not in force": unsigned log rows from any channel, own-bot and bridge taps, chat and pane decisions, vouched imports, and statements that do not verify. `fewzhun approvals verify` lists them and exits 1. `fewzhun rules` and `fewzhun check` list active rules that are not in force and exit 1.

Off when signing is required: the chat question box and the Desktop pane (`approvals send` refuses them). `record` refuses every channel. The Telegram channel talks only to `signer_url`; its own-bot and bridge modes are for local installs without signing, and they are NOT safe against root on the box.

## Settings (owner-only)

```json
"approvals": {
  "approvers": [{ "channel": "github", "id": "<login>", "name": "<name>" }],
  "signing": { "required": true, "install": "<install name>", "signer_url": "https://<n8n host>/webhook/fewzhun",
               "token_file": "/etc/fewzhun/signer-token", "public_keys": [{ "id": "k1", "ed25519_public_key_b64": "<from keygen>" }] },
  "github": { "repo": "<owner>/<name>", "token_file": "/etc/fewzhun/github-read-token" }
}
```

- `required`: on a server it defaults to true as soon as a public key is listed; on a local install it defaults to false.
- `install`: the name the signer signs for. One signer can serve many installs; each has its own key, token, chat and approvers.
- `token_file`: the per-install request token. It lets the box ask for cards and read statements; it cannot sign anything.
- `public_keys`: more than one is allowed (a key change: add the new one, move the signer, then drop the old one).
- `github.token_file`: a read-only fine-grained token (Pull requests: read, Contents: read) for that one repo.

Every `approvals` key is owner-only. The first values come in the install config (`install.sh --config`); later changes only through `fewzhun config propose`, a card the owner approves at the signer (`config/CONFIG.md`, "Who may change what"). With signing required the box does not use `approvals.github` or its own GitHub approvers: the signer has its own (`signer/README.md`).

## What the installer's team does, per box

1. On their own computer (never the box): `node signer/keygen.mjs --install <name>`. It prints the public key, a request token and the private key, and writes no file.
2. Sets up the signer with the private key, the token, the Telegram chat and the approver list (`signer/README.md`).
3. On the box, puts the request token in a root-only file: `sudo mkdir -p /etc/fewzhun` (the installer comes later and sets its rights), then `sudo sh -c 'umask 077; cat > /etc/fewzhun/signer-token'`, then pastes the token, presses Enter and Ctrl-D. (A GitHub read token goes in its own file the same way.)
4. Puts `approvals.signing` in the box's install config before `install.sh --config ... --apply` (a box already installed: `fewzhun config propose`, approved at the signer).
5. Checks it: `sudo fewzhun approvals verify` prints the key fingerprint; it must match the one keygen printed.

Claude then sends a test card (`sudo -n fewzhun approvals send --channel telegram --id <id>`), the owner taps, and `sudo -n fewzhun approvals pull` shows `signed: approve <id> ...`.

## Limits

- Root on the box can still change the box's config (the public keys, `required`) or the plugin code. Signatures make that visible, not impossible: an approval only the box vouches for no longer looks like one, and the owner can compare the key fingerprint `approvals verify` and `check` print with the one keygen printed.
- The spoke is not part of the signed statement. `promote` takes it from where the draft sits, and the target still has to be inside that spoke's folders.
- Notes approved before signing was turned on are not in force until they are approved again through the signer (or merged through a pull request and signed by it).
- The last good rule files are kept only while the box cannot read its trust inputs: the signer does not answer, or its statements no longer verify with the listed keys (a key dropped). Then `fewzhun rules` and the loop pull first, write nothing (stale) and alert. Whenever the rules are generated, every output is rewritten to exactly the rules in force now, so a line that got in any other way (a forged statement that "verified" inside a tampered process) goes at the next run. Each manifest entry records the note versions and statement signatures its file was built from; `fewzhun check` re-derives every rule file from them and flags one that does not match.
- `fewzhun` refuses to run with a Node preload (`NODE_OPTIONS` holding `--require`, `--import`, `--loader` or `-r`, a set `NODE_PATH`, or such a flag on `node` itself): code loaded first could make a forged statement verify. A preload that clears its own traces first passes that refusal; it cannot be seen from inside the CLI. The systemd units clear `NODE_OPTIONS` and `NODE_PATH`, so the next loop rewrites whatever such a run forged.
