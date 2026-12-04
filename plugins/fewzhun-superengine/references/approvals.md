# Approvals

One append-only log per install, `<work folder>/approvals/approvals.jsonl` (local: Fewzhun's folder in local app data; server: `<root>`). One row per decision:

| field | meaning |
|---|---|
| `id` | the note id |
| `sha` | sha256 of the note text, line endings LF, no BOM |
| `spoke` | the note's spoke |
| `decision` | `approve` or `reject` |
| `channel` | `telegram`, `pane`, `chat` or `github` |
| `approver_id`, `approver_name` | who decided; the name comes from the install's list |
| `at` | when it was recorded |
| `receipt` | Telegram message id, pane key fingerprint, chat nonce, or PR number + merge commit |
| `nonce` | the one-time nonce of the card that was answered, when there was one |

An approval counts only for that id **and** that sha. Edit the note and it needs a new approval.

A row is re-checked every time it is read, not only when it is written: its approver must still be on the list, a channel that sends a card (Telegram, chat, pane) must carry that card's nonce, and a Telegram row must match a card this install sent. Take someone off the list and their rows stop counting.

On a server, turn on **signed approvals** (`references/signed-approvals.md`): then only statements signed off the box count (merges too, signed by the signer), and this log is only a cache.

## What approvals protect against, and what they cannot

Approvals stop Claude from approving its own drafts: a draft becomes an active note only when a named person answers through a channel (the question box, a Telegram tap, the pane, a merged pull request).

The guard is an accident brake, not a wall: a hook before every tool call in Claude Code sessions with the plugin on (root agents included). It judges a write by its target; plain reads pass (not of a token file, nor under the strict checks below), and so do git, npm, builds and other plugins' commands. It denies exactly these shapes (`hooks/guard.mjs`, tested in `tests/node/guard.test.mjs`):

- **Fewzhun's files:** writes to its state (approvals folder, rules manifest, promoted log, lookup logs, Jev shadow log, Telegram bridge files), generated rule files, config files and code (`core/`, `adapters/`, `hooks/`, `cli/`, `lib/`, `signer/`); a shell command naming one passes only as a plain read. With no install found, only `~/.config/revxl/fewzhun/lookups/` (writes) and the reader token `~/.config/revxl/fewzhun/token` are guarded. Owner-only settings change only through an approved `fewzhun config propose` card (`config/CONFIG.md`).
- **Secrets:** reading a token file Fewzhun names, by any tool (also via `~`, `$HOME`, globs or `xargs`); running the local signer or keygen.
- **The CLI:** it runs only as `fewzhun`, `fewzhun-box`, `/usr/local/bin` wrappers or `node <plugin>/cli/fewzhun.mjs`, `sudo -n` at most, with the skills' subcommands. A command names it where `fewzhun` starts the command, a quoted string or a `;`/`&&`/`|` part (past `VAR=`/`sudo -n`/`exec`), where a subcommand or `$` word follows, or as a `bin/fewzhun`/`cli/fewzhun` path; a plain argument (`pytest -k fewzhun`) does not. Naming it is denied under any program but the text-only ones (`NON_RUNNING` in `hooks/guard.mjs`: `cat`/`grep`/`rg`/`echo`/`printf`/`git`/`gh`/`which`/`man`/`cd`/`find`), and under those when made to run it: `git -c` setting an `!`alias, `core.pager`/`editor`/`sshCommand`/`fsmonitor`/`hooksPath`, `*.textconv`/`diff.external`/`sequence.editor`/`credential.helper`/`gpg.program`/`filter.*`; `man -P`/`--pager`/`MANPAGER=`; a pipe into `sh`/`bash`/`zsh`/`pwsh`/`cmd`/`node`/`python`/`perl`/`ruby`/`xargs`. Denied with it too: `NODE_OPTIONS`/`NODE_PATH` text, or setting `HOME`/`BASH_ENV`/`ENV`/`FEWZHUN_*`/`PATH`/`XDG_*`/`APPDATA`/`LOCALAPPDATA`/`USERPROFILE` anywhere in it (`VAR=`/`export`/`set`; PowerShell `$env:HOME`/`$env:USERPROFILE` is a limit); such a variable written into a shell profile or `setx`. `approvals decide` is always denied; the CLI refuses owner-only `config set`.
- **sudo:** `-E`, `--preserve-env`, `env` or `VAR=value` with any program; a shell `-c` string holding `$VAR`, `$(...)` or `NODE_OPTIONS`; `xargs` or `find -exec` carrying the CLI, a variable or the input.
- **Hooks off:** a Write or Edit of `.claude/settings*.json` that sets `disableAllHooks` or `allowManagedHooksOnly`, turns this plugin off, drops its hooks or changes an `env` key; any write to `managed-settings.json` or a `managed-settings.d` file (any folder); a shell write whose target is a `.claude/settings*.json` file (`>`, `tee`, `mv` or `rm` and the like on any path it names, the `cp`/`ln`/`install`/`rsync`/`scp`/`Copy-Item` destination, `dd of=`, `sed -i`, `perl -i`, `Set-Content`, `Out-File`, `Add-Content`, `Move-Item`, `Remove-Item`, `git checkout`/`restore`/`apply`/`rm`/`mv`/`reset`), or code (`python -c`, `node -e`, a script) naming one with `.claude`; shell or script text holding `disableAllHooks`, `allowManagedHooksOnly`, this plugin's `enabledPlugins` key or `plugin disable fewzhun-superengine`. Reading one passes, also through a pipe or into another file.
- A question sent with its answers already filled in.

An install without signed approvals keeps stricter checks: a command naming its work folder is denied even as a read, and so are scripts naming plugin modules and paths built from a variable next to `fewzhun` or `revxl`. A config that does not load blocks only calls touching Fewzhun's paths (the owner fixes it in their own editor). If the guard cannot run (a timeout, no `node`), the call goes through.

The rules generator is the second control. An active rule note is in force (in the generated rule files) only when its exact current text has a named approval, was written by `promote`, or came in through an import a named person vouched for. A rule set `status: active` by hand, or edited after it was approved, is left out and listed as "active but never approved - not in force" (`fewzhun rules` and `fewzhun check` exit 1).

**Known limits:** any hook in a settings file runs code; shell startup files it does not list (`.bash_aliases`, `.envrc`) and functions or aliases in any; globs, brace expansion and paths or program names built at run time (`.cl*`, `${d}aude`, `$(printf few)zhun`, `$PROFILE`); a script written, then run; a whole `.claude` folder copied, or a patch applied; a preload that clears its own traces before the CLI checks, or also deletes its manifest entry; a glob, or a script listing a token folder (`node -e` with `readdirSync`), that reaches a token file nothing in the command names; any program of the same user (or root) outside Claude's tools. On a server the trust path is the signed approvals and the clean loop (`references/signed-approvals.md`); `fewzhun approvals verify` re-checks approvals against an outside record (below).

**On a server, use signed approvals** (`references/signed-approvals.md`): the box can verify an approval but cannot make one, and the clean loop rewrites every generated rule file every 15 minutes. That, not the guard, is the trust path.

## Who may approve

```json
"approvals": {
  "approvers": [{ "channel": "telegram", "id": "123456789", "name": "Sam" }],
  "allow_any": false,
  "channels": []
}
```

- Ids: Telegram user id, the GitHub login, or the computer's user name for `chat` and `pane` (local only).
- `allow_any: true` lets anyone the channel reaches approve. They are still recorded by id.
- Anyone else is refused, with the reason.
- An empty `channels` list allows every channel.

## From the CLI

The `fewzhun approvals` commands (pending, send, pull, verify, decide, legacy, retire) and the vouched import: `references/promotion.md` ("Approvals from the CLI").

## Unnamed rows

A row with no approver id never counts. Examples are a 0.1.0 harvest tap saved as `by: telegram`, or a bridge tap without `tapper_id`. `legacyUnnamed` lists each one with its file and line. Re-approve them by name.

## Telegram

- **Own bot:** `{ "mode": "bot", "token_file": "<a file only the owner can read>", "chat_id": -100123 }`. Fewzhun reads the token file and never logs the token.
  - Setting it up (Claude runs these; the token is never in chat): `mkdir -p ~/.config/revxl/fewzhun && touch ~/.config/revxl/fewzhun/telegram-bot-token && chmod 600 ~/.config/revxl/fewzhun/telegram-bot-token`, then open it in the owner's editor (Windows `notepad`, macOS `open -t`, Linux `xdg-open`); they paste only the token from BotFather, save and close. Never read the file. `token_file` is its absolute path (`node -e "console.log(require('os').homedir())"` gives the home folder).
  - `chat_id`: they send the bot any message, then print only chat ids, never the token: `node -e "const t=require('fs').readFileSync(process.argv[1],'utf8').trim();fetch('https://api.telegram.org/bot'+t+'/getUpdates').then(r=>r.json()).then(j=>console.log(!j.ok?'Telegram did not accept that token':[...new Set((j.result||[]).map(u=>(u.message||{}).chat).filter(Boolean).map(c=>c.id+' '+(c.title||c.first_name||'')))].join('\n')||'no messages yet')).catch(()=>console.log('could not reach Telegram'))" "<token file>"`
- **Bridge:** `{ "mode": "bridge", "outbox_file": "...", "sent_file": "...", "taps_file": "..." }`. It works with a bot the client already runs.
  - Fewzhun appends one card per line to `outbox_file`: `{ nonce, id, sha, spoke, title, text, approve, reject }`.
  - `approve` and `reject` hold the button data.
  - The bot posts each card, writes `{ nonce, message_id, chat_id }` to `sent_file` for it, and writes one line per tap to `taps_file`.
- Both modes keep each card's message id in this install's own sent-cards log (`approvals/state/telegram-sent.jsonl`). A tap counts only when its nonce and message id match a card in that log.
- Both modes remove `<private>` text from the card before it leaves. The version (`sha`) is still the whole note's.
- The bridge reads `taps_file` from a saved offset. A new taps file (another path, a file replaced by another, or one shorter than what was read) is read from its top.
- Neither mode is safe against root on the box: anything running as root can write a tap. With signing required, Telegram goes only through the signer.

| tap field | required |
|---|---|
| `id`, `sha`, `spoke` | yes, copied from the card |
| `decision` | yes, `approve` or `reject` |
| `tapper_id` | yes: the Telegram user id of the person who tapped |
| `nonce` | yes: the card's nonce; it must still be open, and its request is closed |
| `message_id` | yes: the message the card was posted as (the receipt); it must match `sent_file` |
| `tapper_name`, `chat_id` | no |

A tap without `nonce` or `message_id`, or with a message id that does not match the sent card, is refused and reported once by `approvals pull`.

## In chat

Claude shows the card, then asks in the question box. The question ends with `[fz:<nonce>]`. The plugin's PostToolUse hook records the person's answer, `Approve` or `Reject`, read only from the question box's response, never from what Claude sent. The question must be exactly the one this install asked (kept with the open request); a reworded question with a real nonce records nothing. The question box is not available to subagents, so in-chat approval needs the main session. The approver is this computer's signed-in user, so chat is local only: off on a server and whenever signing is required.

## Pane, GitHub

- **Pane:** a fresh key per press, used once. See `adapters/pane.mjs`.
- **GitHub:** a merged PR approves the notes it adds or changes, exactly as merged. Config `approvals.github`: `{ "repo": "<owner>/<name>", "token_file": "<a file holding a read-only token>" }`. The PR, its files and each note at the merge commit are read straight from the GitHub API over HTTPS, never through a `gh` binary. The approver is its `merged_by` login and must be listed; the row keeps `verified_at`. With signing, `approvals pull --pr <n>` has the signer read and sign the merge (its own token and list).
