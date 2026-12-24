---
name: fewzhun-setup
description: >
  Sets up Fewzhun, the client's notes brain, on this computer or a Linux server, and changes
  it later. Use for "set up fewzhun", "set up the Fewzhun system", "set up Fewzhun on my
  vault", "set up the brain", "install the brain", "set up my second brain",
  "set up the brain on this server", "how do I approve notes", "change who can
  approve", "connect telegram for approvals", "add a reader", "give my bot access to the brain",
  "new token for", "revoke a token", "switch the stricter guard back on", "set up Jev for fewzhun". Detects local workspace or headless
  server, installs the offline search engine, creates the first spoke, and offers only the approval
  channels the client already uses. For clients and their Claude workers. NOT for adding notes to a
  spoke (fewzhun-build-spoke), approving drafts (fewzhun-approve) or health checks (fewzhun-check).
---

# fewzhun-setup: set up the brain, locally or on a server

## Output contract (every run, in this order)

1. What Claude found, one plain line each: local workspace or server, Node, an earlier Fewzhun setup, the Desktop app, a Telegram bot, Jev.
2. Each question Claude still needs answered, one at a time, only for what it could not detect.
3. What will be created or changed, as a short plain list, then "Go ahead?" and a clear yes before anything is written.
4. The approval channels set up, who may approve on each, and what the owner still has to do.
5. The `fewzhun check` result in plain words, and one last line: "The brain is ready", or what still stops it.
6. On a failure you can't fix in two tries: the failure report below.

## Re-invoke guard (read before step 1)

- If the conversation was compacted since this skill loaded, invoke this skill again before going on.
- Re-running is safe. An existing setup is changed, never started over: never delete `.claude/revxl/fewzhun.json`, the server's `brain.json`, the approvals folder, a token or the search index.
- Never write to the approvals log or edit the config file yourself (the guard denies it). Settings change only through `<fz> config set` (safe keys) and `<fz> spoke create|set`. Owner-only settings (`approvals`, a `write_via`, a Jev `act`/`threshold`, server settings) are written once by `<fz> setup --init`, from the person's own answers; after that only through `<fz> config propose <key> '<json>'`, approved like a note (step 5). Never set `allow_any: true` unless the owner asks for "anyone" in those words.
- Never print, echo or `cat` a token, key or bot token. Never put one on a command line, and never ask the client to paste one into the chat.
- Never run the search engine's own `status` command or a forced reindex.

## Ground rules

- **Nobody types a command.** Claude runs everything in the Bash tool. When the owner must do something by hand, give a click path.
- Plain English first, then the term once: "spoke (one group of notes, like your repair tips)", "approval channel (where you say yes to a note)".
- `<fz>` = `node "${CLAUDE_PLUGIN_ROOT}/cli/fewzhun.mjs"`, run from the workspace folder. Add `--json` when you need to read a field. Exit codes: 0 ok, 1 something blocked, 2 input refused, 3 needs setup.

## 1. Local or server?

Run one at a time: `node --version`, `uname -s 2>/dev/null || echo Windows`, `echo "${CLAUDE_CODE_ENTRYPOINT:-}"`, `<fz> check`.

- `<fz> check` names a config: an earlier setup. Say which mode it is in, show its spokes (`<fz> spoke list`), ask what the owner wants changed, and go to that step only.
- The owner wants the older, stricter safety guard back (a session-start note offers it once): `<fz> config propose guard.mode strict`, asked as in step 5, "Existing setup"; `standard` is the lighter one. Nobody named to approve yet: do that first (step 5).
- Exit 3 `no Fewzhun config found`: a new setup; ignore its hint.
- `uname -s` `Windows`, `MINGW*`, `MSYS*` or `CYGWIN*` is Windows (Git Bash); `Darwin` is macOS.
- Windows or macOS, or the entrypoint is `claude-desktop`: **local** (this workspace on this computer).
- Linux: an existing `/etc/fewzhun/brain.json` or `/etc/fewzhun-box/brain.json` means **server**. Otherwise ask once: "Should the brain serve only this workspace (local), or run on this server for your bot and Claude workers around the clock (server)?" Suggest server when there is no screen (`echo "${DISPLAY:-}${WAYLAND_DISPLAY:-}"` prints nothing) and `sudo -n true` works.
- **Server:** follow `${CLAUDE_PLUGIN_ROOT}/references/server-install.md` from its section 1, and use steps 4, 5 and 5b below for its `approvals` settings. Then step 7.

Local needs Node 20 or newer. None, or older: owner task "Fewzhun runs on Node.js, a free program. Open nodejs.org, download the LTS installer, run it, then restart Claude and say set up fewzhun again." Stop.

## 2. Local: the config and the first spoke

The config is `<workspace>/.claude/revxl/fewzhun.json`. On a new setup, ask steps 4 and 5 (channels, who may approve) first. Then:

`<fz> setup --init --approvals '<the approvals JSON from step 5>'`

Then ask:

1. "What is the first group of notes about?" (for example repair tips, a county's area rules, nutrition).
2. The spoke name: propose a short lowercase name from the answer (`repair-tips`).
3. The folder: propose one named after the spoke. If the client already keeps notes on this in a folder, use it, and offer the fewzhun-import skill afterwards.
4. The kind, in plain words: "Knowledge where only notes you approved should count (curated, the usual choice), or a running log where everything counts unless marked draft or replaced (log)?"

5. Only when it will hold calls, meetings, emails or customer records, with the question box: "Is this for internal use only, or are you using this as a reference guide for clients or external users?" Internal use only is `--use internal` (notes keep names, phone numbers and emails); a reference guide is `--use reference` (no personal information). Later: `<fz> spoke set <name> --use <answer>`, for new notes only.

Then: `<fz> spoke create <name> --folders "<folder>" --policy <curated|log> --description "<one line on what it holds>"`, plus `--use` when 5 was asked.

Use `--folders .` only when the owner wants the whole workspace in one spoke.

Only when the config (Read tool) has no `graph_stuck_retries`, ask once: "The optional map of how your notes connect (the graph): if building it ever gets stuck, how many times should I quietly try again before asking you?" (0, 2 recommended, or 5), then `<fz> config set graph_stuck_retries <the number>`; skipped: `<fz> config set graph_stuck_retries 2`.

Then go to step 3; skip 4-5 (already asked).

## 3. Local: the search engine

Tell the client first: "Search runs on this computer. Installing it takes about 520 MB of disk once; after that it works offline, with no API key or account."

On a yes, with `run_in_background` (it can take several minutes): `<fz> engine install`, then `<fz> engine reindex`. `installed` or `already installed` and one `reindexed` line per spoke = done. Exit 3 names what is missing; say it plainly.

## 4. Approval channels: offer only what the client already uses

Detect, never guess:

| Check (one at a time) | Found means | Offer |
|---|---|---|
| The entrypoint is `claude-desktop` (step 1) | The Claude Code Desktop app | Say: "Approve buttons in the Desktop pane come later (the workspace-superengine plugin); until then, approve here in the chat." |
| `env \| cut -d= -f1 \| grep -i telegram` (names only) and, on a server, `docker ps --format '{{.Names}}'` | A Telegram bot token or a running bot | **Telegram** (`telegram`), as own bot or bridge (below) |

GitHub pull request approvals are not offered here; if asked, Joe's team sets that channel up (`approvals.github` and a read-only token file, `${CLAUDE_PLUGIN_ROOT}/references/approvals.md`).

Locally, **in chat** (`chat`: Claude shows the note and asks in the question box) is always on (step 5); never on a server. No Telegram found: offer it only if the owner mentions a bot of their own. Ask which other offered channels they want.

**Telegram, two ways** (full shapes in `${CLAUDE_PLUGIN_ROOT}/references/approvals.md`):
- **Own bot** (a bot used only for Fewzhun approvals): follow its "Own bot" section exactly; the token never enters this chat.
- **Bridge** (a bot the client already runs, with its own connection). Owner task for whoever built the bot: "add the Fewzhun card and tap files (references/approvals.md)".
- **Server:** neither; Telegram goes through the installer team's signer, off the box (step 5b).

## 5. Who may approve (named people only, by default)

Ask: "Who may approve notes? Only the people you name can; anyone else is refused." Locally, always list this computer's user as a `chat` approver and keep `chat` in `channels`: setting changes, first-build approvals and vouched imports are always asked here in the chat. For each person and channel:
- In chat: this computer's user name, exactly as Node sees it: `node -e "console.log(require('os').userInfo().username)"`. Whoever uses that login approves under the name you give it, so name the person who uses this computer.
- Telegram: their Telegram user id. If nobody knows it, leave that person off `approvers` for now: the first tap is refused with the tapper's id and name, and the fewzhun-approve skill proposes adding them.

Ask each name and id in the question box, so the person types them. Build the approvals JSON (one line, no comments; write every path with forward slashes):

```json
{ "approvers": [{ "channel": "chat", "id": "<user name>", "name": "<their name>" }], "allow_any": false, "channels": ["<every channel chosen>"],
  "telegram": { "mode": "bot", "token_file": "<absolute path>", "chat_id": "<chat id>" } }
```

A channel left out of `channels` is refused. `telegram` only when chosen (a bridge's shape: step 4). Show it, and on a yes:
- **New setup** (no config yet): it goes into `<fz> setup --init --approvals '<json>'` (step 2).
- **Existing setup:** `approvals` is owner-only. Say "Who may approve is yours to decide, so you approve this change like a note," then propose only what changes, one key at a time, each after the last is approved: `<fz> config propose approvals.approvers '<the whole new list>'` or `<fz> config propose approvals.channels '<the whole new list>'`. Show the change it prints and ask with AskUserQuestion exactly as printed; on Approve the hook applies it. When session start or `check` says nobody at this computer can approve (normal on a new computer), run the command it gives instead: only the brain's owner should say yes, it adds this computer and takes nobody off, and a no is remembered. When only someone in Telegram can answer, `config propose` sends the card there itself and `<fz> approvals pull --channel telegram` applies the answer. A token-file channel (own-bot Telegram, GitHub) on an existing install is added by Joe's team.

Then `<fz> check` must load the config without an error.

## 5b. Server: signed approvals (the installer's team)

On a server, approvals are signed off the box, so an agent running as root cannot forge one. The installer's team sets this up per client before handover and changes it later (`${CLAUDE_PLUGIN_ROOT}/references/signed-approvals.md`). `sudo -n fewzhun check` must then show `approvals: signed only` and a key fingerprint; `approvals: not signed`: say "Approvals on this server aren't finished: the installer's team still has to connect the signer," and offer the failure report.

## 6. Jev (optional, quiet)

Jev, a small decision model, can suggest a note's type, spoke and link to an older note. Run `<fz> jev status --json` (it prints a label, never a key):
- `key` or `proxy`: say: "Jev only suggests; nothing acts on its answers. It sends note text, secrets masked and private parts removed, to the Jev decision service, asking it to keep nothing. Say 'stop Jev' to turn it off." On that: `<fz> jev decline` (it prints a warning and records nothing); say the warning to the owner, and on their yes run `<fz> jev decline --yes`.
- `declined`: say nothing (an earlier "no" is kept; either decline record counts).
- `none` and `offer: false`: **do not ask**, say nothing (config `jev.offer`).
- `none` and `offer: true`: ask once: "Want to add Jev? It helps sort and check notes and uses fewer tokens. It's optional and runs on an OpenRouter key with a few dollars of prepaid credit." **No**: decline as above, and say "set up Jev for fewzhun" adds it later. **Yes**: open https://openrouter.ai/settings/keys for them; the key goes in the user environment variable `OPENROUTER_API_KEY` (Windows: Start, search "Edit environment variables for your account", New) or the owner-only file `~/.config/openrouter/api_key`, opened in their editor like the own-bot token file. Never read it; `<fz> jev status` then says `key`.

## 7. Finish

Run `<fz> check` (server: `sudo -n fewzhun check`) and report by the output contract. `check` exit 3 right after setup is expected when its only issues are `index: not built yet` (a spoke with no notes) or `search engine: missing` (step 3): never rerun setup or loop on check. Then offer the next step: "Want to add notes to <spoke> now?" (the fewzhun-build-spoke skill), or bring in notes you already have (fewzhun-import).

## Failure report (offer after any failure you can't fix in two tries)

Tell the client what went wrong in plain words, and whether anything was charged or changed. Then offer:
"Want me to send Joe a short report so he can fix it? You'll see exactly what's in it first."

1. With the Write tool, put in `.fewzhun-superengine/reports/report-body.md` what the client asked for, the failed step,
   the command shape and the error output. Never a key or the client's own content (notes, contacts, messages, file text).
2. Draft it with a short summary. Put the summary, step and error line in single quotes, with no apostrophes or script names:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" draft --plugin fewzhun-superengine --plugin-version 0.2.4 --skill fewzhun-setup --step '<step>' --error-line '<the error line>' --summary '<headline>' --body-file .fewzhun-superengine/reports/report-body.md`

3. Show the client the exact preview it prints (between the PREVIEW lines) and ask: "Send this to Joe, or skip?"
4. Send, using the path after `DRAFT:`:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" send "<draft path>"`

`SENT`: Joe has it (sent through his report relay). `SAVED LOCALLY: <path>`: not sent (this install has no reporting key,
or the relay was down); tell the client it is kept at that path. Skip instead:

`python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" skip "<draft path>"`

No `python`? Use `python3`, then `py`. If none runs, nothing was sent: tell the client the details are in `.fewzhun-superengine/reports/report-body.md` in the workspace folder.
