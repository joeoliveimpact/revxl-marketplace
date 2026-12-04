---
name: fewzhun-setup
description: >
  Sets up Fewzhun, the client's notes brain, on this computer or on a Linux server, and changes
  that setup later. Use for "set up fewzhun", "set up the brain", "install the brain", "set up my
  second brain here", "set up the brain on this server", "how do I approve notes", "change who can
  approve", "connect telegram for approvals", "add a reader", "give my bot access to the brain",
  "new token for", "revoke a token", "set up Jev for fewzhun". Detects local workspace or headless
  server, installs the offline search engine, creates the first spoke, and offers only the approval
  channels the client already uses. For clients and their Claude workers. NOT for adding notes to a
  spoke (fewzhun-build-spoke), approving drafts (fewzhun-approve) or health checks (fewzhun-check).
---

# fewzhun-setup: set up the brain, locally or on a server

## Output contract (every run, in this order)

1. What Claude found, one plain line each: local workspace or server, Node, an earlier Fewzhun setup, the Desktop app, a Telegram bot, a signed-in GitHub, Jev.
2. Each question Claude still needs answered, one at a time, only for what it could not detect.
3. What will be created or changed, as a short plain list, then "Go ahead?" and a clear yes before anything is written.
4. The approval channels set up, who may approve on each, and what the owner still has to do (a click path, never a command).
5. The `fewzhun check` result in plain words, and one last line: "The brain is ready", or what still stops it.
6. On any failure you can't fix in two tries: what went wrong in plain words, then the failure report offer below.

## Re-invoke guard (read before step 1)

- If the conversation was compacted since this skill loaded, invoke this skill again before going on.
- Re-running is safe. An existing setup is changed, never started over: never delete `.claude/revxl/fewzhun.json`, the server's `brain.json`, the approvals folder, a token or the search index.
- Never write to the approvals log or edit the config file yourself (the guard denies it). Settings change only through `<fz> config set` (safe keys) and `<fz> spoke create|set`. Owner-only settings (`approvals`, a `write_via`, a Jev `act`/`threshold`, server settings) are written once by `<fz> setup --init`, from the person's own answers; after that only through `<fz> config propose <key> '<json>'`, approved like a note (step 5). Never set `allow_any: true` unless the owner asks for "anyone" in those words.
- Never print, echo or `cat` a token, key or bot token. Never put one on a command line, and never ask the client to paste one into the chat.
- Never run the search engine's own `status` command or a forced reindex.

## Ground rules

- **Nobody types a command.** Claude runs everything in the Bash tool. An owner-only setting is proposed and the owner approves it like a note. When the owner must do something by hand, give a click path.
- Plain English first, then the term once: "spoke (one group of notes, like your repair tips)", "approval channel (where you say yes to a note)".
- `<fz>` = `node "${CLAUDE_PLUGIN_ROOT}/bin/fewzhun.mjs"`, run from the workspace folder. Add `--json` when you need to read a field. Exit codes: 0 ok, 1 something blocked, 2 input refused, 3 needs setup.

## 1. Local or server?

Run one at a time: `node --version`, `uname -s 2>/dev/null || echo Windows`, `echo "${CLAUDE_CODE_ENTRYPOINT:-}"`, `<fz> check`.

- `<fz> check` names a config: an earlier setup. Say which mode it is in, show its spokes (`<fz> spoke list`), ask what the owner wants changed, and go to that step only.
- Read `uname -s` this way: `Windows`, or a name starting `MINGW`, `MSYS` or `CYGWIN` (Git Bash, for example `MINGW64_NT-10.0-26100`), is Windows; `Darwin` is macOS; `Linux` is Linux.
- Windows or macOS, or the entrypoint is `claude-desktop`: **local** (this workspace on this computer).
- Linux: an existing `/etc/fewzhun/brain.json` or `/etc/fewzhun-box/brain.json` means **server**. Otherwise ask once: "Should the brain serve only this workspace (local), or run on this server for your bot and Claude workers around the clock (server)?" Suggest server when there is no screen (`echo "${DISPLAY:-}${WAYLAND_DISPLAY:-}"` prints nothing) and `sudo -n true` works.
- **Server:** follow `${CLAUDE_PLUGIN_ROOT}/references/server-install.md` from its section 1, and use steps 4, 5 and 5b below for its `approvals` settings. Then step 7.

Local needs Node 20 or newer. None, or older: owner task "Fewzhun runs on Node.js, a free program. Open nodejs.org, download the LTS installer, run it, then restart Claude and say set up fewzhun again." Stop.

## 2. Local: the config and the first spoke

The config is `<workspace>/.claude/revxl/fewzhun.json` (one file that lists the spokes and who may approve). On a new setup, ask steps 4 and 5 (channels, who may approve) first: Claude writes who may approve only this once. Then, from the workspace folder:

`<fz> setup --init --approvals '<the approvals JSON from step 5>'`

It refuses if a config already exists. Then ask, one at a time:

1. "What is the first group of notes about?" (for example repair tips, a county's area rules, nutrition).
2. The spoke name: propose a short lowercase name from the answer (`repair-tips`).
3. The folder: propose one named after the spoke. If the client already keeps notes on this in a folder, use it, and offer the fewzhun-import skill afterwards.
4. The kind, in plain words: "Knowledge where only notes you approved should count (curated, the usual choice), or a running log where everything counts unless marked draft or replaced (log)?"

Then: `<fz> spoke create <name> --folders "<folder>" --policy <curated|log> --description "<one line on what it holds>"`

Use `--folders .` only when the owner wants the whole workspace in one spoke.

## 3. Local: the search engine

Tell the client first: "Search runs on this computer. Installing it takes about 520 MB of disk once; after that it works offline and needs no API key and no account."

On a yes, with `run_in_background` (it can take several minutes): `<fz> engine install`, then `<fz> engine reindex`. `installed` or `already installed` and one `reindexed` line per spoke = done. Exit 3 names what is missing; say it plainly.

## 4. Approval channels: offer only what the client already uses

Detect, never guess:

| Check (one at a time) | Found means | Offer |
|---|---|---|
| The entrypoint is `claude-desktop` (step 1) | The Claude Code Desktop app | **In chat** (`chat`): Claude shows the note and asks in the question box. Add: "Approve buttons in the Desktop side panel come later with the workspace-superengine plugin; until then you approve here." |
| `env \| cut -d= -f1 \| grep -i telegram` (names only) and, on a server, `docker ps --format '{{.Names}}'` | A Telegram bot token or a running bot | **Telegram** (`telegram`), as own bot or bridge (below) |
| `gh auth status >/dev/null 2>&1 && echo GH_OK` and `git -C "<workspace>" remote -v` shows github.com | GitHub, signed in, notes in a GitHub repo | **GitHub pull request** (`github`): a merge by a listed login approves (read with a read-only token: `approvals.github` in `references/approvals.md`) |

A local session with a person in this chat may also use **in chat** (never a server). Nothing found for Telegram: don't offer it unless the owner mentions a bot of their own. Ask which offered channels they want (one or more).

**Telegram, two ways** (full shapes in `${CLAUDE_PLUGIN_ROOT}/references/approvals.md`):
- **Own bot** (a bot used only for Fewzhun approvals): follow "Own bot" in `${CLAUDE_PLUGIN_ROOT}/references/approvals.md` exactly; the token never enters this chat.
- **Bridge** (a bot the client already runs, which keeps its own connection): Fewzhun writes cards to `outbox_file`; the bot posts them and writes each tap to `taps_file`. Owner task for whoever built the bot: "add the Fewzhun card and tap files, as described in references/approvals.md".
- **Server:** neither. Telegram goes through the signer, off the box, which the installer's team sets up (step 5b).

## 5. Who may approve (named people only, by default)

Ask: "Who may approve notes? Only the people you name can; anyone else is refused." For each person and channel:
- In chat: this computer's user name, exactly as Node sees it: `node -e "console.log(require('os').userInfo().username)"`. Whoever is signed in as that user is that approver.
- GitHub: their login (yours: `gh api user --jq .login`).
- Telegram: their Telegram user id. If nobody knows it, leave it empty for now: the first tap is refused with the tapper's id and name, and the fewzhun-approve skill proposes adding them.

Ask each name and id in the question box, so the person types them. Build the approvals JSON (one line, no comments):

```json
{ "approvers": [{ "channel": "chat", "id": "<user name>", "name": "<their name>" }], "allow_any": false, "channels": ["<every channel chosen>"],
  "telegram": { "mode": "bot", "token_file": "<absolute path>", "chat_id": "<chat id>" } }
```

`channels` lists every channel chosen (one left out is refused). `telegram` only when chosen (bridge: `{ "mode": "bridge", "outbox_file": "...", "sent_file": "...", "taps_file": "..." }`). Show it, and on a yes:
- **New setup** (no config yet): it goes into `<fz> setup --init --approvals '<json>'` (step 2).
- **Existing setup:** `approvals` is owner-only (never `config set approvals...`). Say "Who may approve is yours to decide, so you approve this change like a note," then `<fz> config propose approvals '<the whole approvals JSON>'`: show the change it prints and call AskUserQuestion with exactly the printed input. On Approve the hook applies it.

Then `<fz> check` must load the config without an error.

## 5b. Server: signed approvals (the installer's team)

On a server, approvals are signed off the box, so an agent running as root cannot forge one. The installer's team sets this up per client before handover (keys, the signer and its bot, who may approve: `${CLAUDE_PLUGIN_ROOT}/references/signed-approvals.md`); not Claude, not the owner. `sudo -n fewzhun check` must then show `approvals: signed only` and a key fingerprint. `approvals: not signed`: say "Approvals on this server aren't finished: the installer's team still has to connect the signer," and offer the failure report. Who may approve on a server is changed by the installer's team.

## 6. Jev (optional, quiet)

Jev is a small decision model that can suggest a note's type, spoke and how it relates to an older note. Run `<fz> jev status --json` (it prints a label, never a key):
- `key` or `proxy`: Jev is set up here. Say: "Jev runs in shadow mode (it only suggests). It sends note text, secrets masked and private parts removed, to the Jev decision service with zero-data-retention flags. Say 'stop Jev' to turn it off." On that: `<fz> jev decline`.
- `declined`: an earlier "no" is kept (either decline record counts). Say nothing.
- `none` and `offer: false`: **do not ask** (the client-facing ask is off in this release: config `jev.offer`). Say nothing.
- `none` and `offer: true`: ask once: "Want to add Jev? It helps sort and check notes and uses fewer tokens. It's optional and runs on an OpenRouter key with a few dollars of prepaid credit." **No**: `<fz> jev decline`, and say "set up Jev for fewzhun" adds it later. **Yes**: open https://openrouter.ai/settings/keys for them; the key goes in the user environment variable `OPENROUTER_API_KEY` (Windows: Start, search "Edit environment variables for your account", New) or the owner-only file `~/.config/openrouter/api_key` opened in their editor the way the own-bot token file is ("Own bot" in `${CLAUDE_PLUGIN_ROOT}/references/approvals.md`). Never read it; `<fz> jev status` then says `key`.

## 7. Finish

Run `<fz> check` (server: `sudo -n fewzhun check`) and report by the output contract. Index "not built yet" on a fresh spoke with no notes is normal. Then offer the next step: "Want to add notes to <spoke> now?" (the fewzhun-build-spoke skill), or bring in notes you already have (fewzhun-import).

## Failure report (offer after any failure you can't fix in two tries)

Tell the client what went wrong in plain words, and whether anything was charged or changed. Then offer:
"Want me to send Joe a short report so he can fix it? You'll see exactly what's in it first."

1. With the Write tool, put the details in `.fewzhun-superengine/reports/report-body.md`: what the client asked for, the step
   that failed, the command shape, and the error output. Never a key, and never the client's own content
   (their notes, contacts, messages, file text).
2. Draft it. Keep the summary short. Put the summary, step and error line in single quotes, drop any
   apostrophe from them, and use no script names:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" draft --plugin fewzhun-superengine --plugin-version 0.2.0 --skill fewzhun-setup --step '<step>' --error-line '<the error line>' --summary '<headline>' --body-file .fewzhun-superengine/reports/report-body.md`

3. Show the client the exact preview it prints (between the PREVIEW lines) and ask: "Send this to Joe, or skip?"
4. Send, using the path after `DRAFT:`:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" send "<draft path>"`

`SENT` means Joe has it. `SAVED LOCALLY: <path>` means it couldn't be sent; tell the client where the file is
so they can email it to Joe. Skip instead:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" skip "<draft path>"`

No `python`? Use `python3`. If neither runs, nothing was sent: tell the client the details are in `.fewzhun-superengine/reports/report-body.md` in the workspace folder, to email to Joe.
