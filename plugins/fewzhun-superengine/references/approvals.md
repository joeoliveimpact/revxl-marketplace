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

An approval counts only for that id **and** that sha. Edit the draft and it needs a new approval. A note that was moved in is trusted as its file stands: edited by hand, it counts at the next reindex with no new approval. Only rule files check the exact text (`references/promotion.md`).

A row is re-checked every time it is read, not only when it is written: its approver must still be on the list, a channel that sends a card (Telegram, chat, pane) must carry that card's nonce, and a Telegram row must match a card this install sent. Take someone off the list and their rows stop counting (what promote already moved in stays; "Who may approve" below).

On a server, turn on **signed approvals** (`references/signed-approvals.md`): then only statements signed off the box count (merges too, signed by the signer), and this log is only a cache.

## What approvals protect against, and what they cannot

Approvals stop Claude from approving its own drafts: a draft becomes an active note only when a named person answers through a channel (the question box, a Telegram tap, the pane, a merged pull request).

The guard is an accident brake, not a wall: a hook before every tool call in Claude Code sessions with the plugin on (root agents included). It judges a write by its target; plain reads pass (not of a token file, nor under the strict checks below), and so do git, npm, builds and other plugins' commands. Under `guard.mode: strict`, in one line, it denies: writes to Fewzhun's state, config files, generated rule files and plugin code; reading a token file Fewzhun names, or running the local signer or keygen; the CLI outside the skills' shapes (`approvals decide` always), or with variables that change what it loads; `sudo` that keeps or sets the environment, or hands a variable to a shell, `xargs` or `find -exec`; turning this plugin's hooks off; and a question sent with its answers already filled in. The exact lists live in `hooks/guard.mjs` (`CODE_DIRS` and `WRITE_DIRS`: the plugin's code folders; `READERS`: the programs that count as a plain read; `ALLOWED`: the CLI's subcommands), tested in `tests/node/guard.test.mjs`. Owner-only settings change only through an approved `fewzhun config propose` card (`config/CONFIG.md`).

The guard has two modes, set by the owner-only `guard.mode`. **standard** (the default) refuses four things: recording an approval, changing owner-only settings other than through `config propose`, disabling the guard, and wiping the brain. Code that a command runs, or a script that Claude writes, may not name Fewzhun's approval records, its config, its modules or its data folder. **strict** keeps 0.2.2's wider rules on top. When the guard blocks a settings change, a delete of Fewzhun's data, or a command form it cannot read, and the owner wants it, Claude runs `fewzhun guard allow-once <sha>` and asks the question it prints. The owner's Approve lets exactly that call run once, within 10 minutes. On a local install with signed approvals the same command sends the owner a card through the signer instead (a server: only when Claude runs as root there, and both the server's installed `fewzhun` copy and the signer are updated to 0.2.4; in a normal server session, where Claude is not root, the guard cannot read the install config and offers no allow-once); once the owner approves it there, `fewzhun approvals pull` brings the signed statement and the same call runs once, within 10 minutes of the approval (an approval the signer dated up to 60 seconds ahead of the box's clock counts at once; the 10 minutes still run from the signed time). Only that signed statement counts there: an unsigned, replayed or altered one is refused. A server without a signer has nobody to ask, so it is refused. Recording an approval and turning the guard off are never allowed once.

Under `guard.mode: strict`, an install without signed approvals keeps stricter checks: a command naming its work folder is denied even as a read, and so are scripts naming plugin modules and paths built from a variable next to `fewzhun` or `revxl`. A config that does not load blocks only calls touching Fewzhun's paths (the owner fixes it in their own editor). If the guard itself fails while a Fewzhun config exists, the call is blocked; only a hook that cannot start at all (no `node`, a timeout) lets the call through.

The rules generator is the second control. An active rule note is in force (in the generated rule files) only when its exact current text has a named approval, was written by `promote`, or came in through an import a named person vouched for. A rule set `status: active` by hand, or edited after it was approved, is left out and listed as "active but never approved - not in force" (`fewzhun rules` and `fewzhun check` exit 1).

**Known limits:** any hook in a settings file runs code; shell startup files it does not list (`.bash_aliases`, `.envrc`) and functions or aliases in any; globs, brace expansion and paths or program names built at run time (`.cl*`, `${d}aude`, `$(printf few)zhun`, `$PROFILE`); a script written, then run; a whole `.claude` folder copied, or a patch applied; a preload that clears its own traces before the CLI checks, or also deletes its manifest entry; a glob, or a script listing a token folder (`node -e` with `readdirSync`), that reaches a token file nothing in the command names; any program of the same user (or root) outside Claude's tools. On a server the trust path is the signed approvals and the clean loop (`references/signed-approvals.md`); `fewzhun approvals verify` re-checks approvals against an outside record (below). The limits found in 0.2.2 (the `echo`/`printf` allowance, `|&` and `>(...)`, a program built while the command runs, `py` inside the plugin's folder): `CHANGELOG.md`, 0.2.2 "Known limits"; what still passes in 0.2.3: its "Known limits".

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
- Taking an approver off the list takes back only what was not moved in yet: such a yes of theirs stops counting, and the note waits again. Notes and rules already moved in stay (promote's own record keeps them in force) until the owner retires or replaces them: to undo someone's rules, retire each one.
- An approver on `chat` or `pane` is known by the computer's user name, so whoever uses that login approves under that name.
- When nobody on the list can answer (none is named, or the workspace moved to a computer with another user name and nobody answers in Telegram; an approver for the pane only counts as nobody here, because the pane can't answer a setting), the person at this computer may answer ONE card: the one that adds them for the chat (local installs without signed approvals). It takes nobody off, because an approval stops counting when its approver leaves the list. Session start asks once, `fewzhun check` keeps saying it, and a no is remembered on that computer. A copy of the workspace on a helper's computer gets the same question; only the owner should say yes. The login comes from the system, never from an environment variable.
- When nobody at this computer can answer and someone on the list can in Telegram, setting changes, builds and vouched lists go to them there (`approvals send --channel telegram` for one that already waits; `approvals pull --channel telegram` applies the answer). Telegram counts only while it works from here: a bridge whose folders are not on this computer, or that is silent (two cards asked for a day or more apart were not posted, the later one for over an hour, and nothing was posted since; from the first day on, `fewzhun check` and session start say what to do when the bot is gone), or a bot Telegram itself refused within the hour, does not. Telegram is asked again before the card that adds the person at this computer is made or answered; when it can't be asked (offline, or a web filter), a yes adds nobody, and the same question can be asked again later.
- A setting change applies as long as that setting still has the old value the card shows; other settings may have changed since. A change to `approvals` needs the config file exactly as it was. A card that no longer fits is closed, and has to be proposed again.
- A build that ends in a No takes back every approval written for it, also what an earlier yes had recorded before it was cut off.
- An empty `channels` list allows every channel.

## What a card says first

- A note that promote would refuse even after a yes says so on its card and in its question, with the reason (`promote.mjs` `refusals`, the same checks promote runs). A signer's card holds only the note, so there the command says it for the agent to pass on.
  The sentence quotes no value of the note, only what was found and where.
- The question about a setting change says what changes: who is added or taken off, or the old and the new value. Names and texts stand between “ and ”, which they can't hold themselves. A long one is cut and says so.
- A private note is never on a card. When the text of a note on an open build is public nowhere any more (made private, moved out of its spoke, deleted, or its words put in a private part), the next `approvals` command closes that build and says so; its other notes wait again. An ordinary edit closes nothing, unless the note has a private part.

## From the CLI

The `fewzhun approvals` commands (pending, send, open, pull, verify, decide, add-pane, legacy, retire), `fewzhun guard allow-once` and the vouched import: `references/promotion.md` ("Approvals from the CLI").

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

- **Pane:** the key the owner approved for that pane (`approvals add-pane`, 0.2.4; checked on every press), or a fresh single-use key file as before. Every press also needs the item's one-time nonce. See `adapters/pane.mjs`.
- **GitHub:** a merged PR approves the notes it adds or changes, exactly as merged. Config `approvals.github`: `{ "repo": "<owner>/<name>", "token_file": "<a file holding a read-only token>" }`. The PR, its files and each note at the merge commit are read straight from the GitHub API over HTTPS, never through a `gh` binary. The approver is its `merged_by` login and must be listed; the row keeps `verified_at`. With signing, `approvals pull --pr <n>` has the signer read and sign the merge (its own token and list).
