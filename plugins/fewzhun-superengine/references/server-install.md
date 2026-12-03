# Server install (headless Linux)

The fewzhun-setup skill follows this file when the brain goes on a Linux server (a VPS) with nobody at the screen. The server adds a search service for a bot and Claude workers, a nightly link graph, a read-only web page and reader tokens. Nobody types a command: Claude runs each one in the Bash tool, and the owner approves owner-only settings like a note, at the signer. The installer's team sets up the signer for each client (section 2, item 8).

## Names used below

- `<node>`: `command -v node && node --version`. None, or under 20: `ls <code_root>/node/node-v*/bin/node 2>/dev/null | tail -1` (the installer puts its own Node there). Reuse the printed path literally.
- `<etc>`: `/etc/fewzhun`. A server installed by 0.1.0 keeps `/etc/fewzhun-box`; use that when only it exists.
- `<root>`: the private data folder, `/opt/fewzhun-box` unless brain.json says otherwise.
- `<code_root>`: public code, `/opt/fewzhun-box-app` unless brain.json says otherwise. Workers need no membership in `fbx`.
- `<work>`: `~/fewzhun-install/`, where Claude keeps the draft config before install.
- Admin commands run as `sudo -n ...` (no password prompt). `sudo` resets PATH, so always give the full `<node>` path.

Never run the search engine's own `status` command or a forced reindex: both rewrite the index. Never print, echo or `cat` a token, and never put one on a command line. Never install where another brain search service runs (`install.sh` refuses; do not work around it).

## 1. Look before asking

Run these one at a time and keep the answers:

- `uname -s; . /etc/os-release; echo "$PRETTY_NAME"; id -un; id -u` (must be Linux)
- `sudo -n true && echo ADMIN_OK`
- `sudo -n test -f /etc/fewzhun/brain.json -o -f /etc/fewzhun-box/brain.json && echo INSTALLED` (an update, not a first install)
- `free -m; nproc`
- `command -v docker && docker ps --format '{{.Names}}'` and `ip -4 -o addr show | awk '$2=="docker0" || $2 ~ /^br-/ {print $2, $4}'`
- `command -v tailscale && tailscale ip -4`
- `timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone`
- `python3 --version` (3.11 or newer for the graph)
- `test -f ~/.claude/.credentials.json && echo CLAUDE_LOGIN` (the login the nightly graph uses)

Stop and say so plainly when:
- No `ADMIN_OK` and the user is not root: owner task "admin rights": "The install needs admin rights on this server, once. Ask whoever manages the server to give this user admin rights without a password prompt, then tell me to go on." Wait.
- `INSTALLED`: skip section 2. Copy the live file for review with `sudo -n cat <etc>/brain.json` (it holds no secrets), ask only what the owner wants changed, then go to section 3.

## 2. Ask only what Claude could not detect

One question at a time, offering the detected answer as the default.

1. **Where the notes live.** "Are your notes in a GitHub repo? If yes, what is its address?" Use the SSH form `git@github.com:<owner>/<repo>.git` and turn sync on. Notes only in a folder on this server: sync stays off and Claude copies them in after the install.
2. **Spokes** (groups of notes). "Which folders hold which kind of notes?" Propose names from the folder names. Per spoke: `policy` (`curated` for knowledge and rules: only approved notes show; `log` for running logs: everything not marked draft, conflict or replaced), and `decay`: `"never"` for rules and guidance, `true` for call logs and meeting notes (older ones rank lower), `false` for the rest.
3. **Readers** (who may read which spokes). Propose `bot` (every spoke, `view: true` so its token also opens the graph pages) and `workers` (Claude workers on this server). Ask only if the owner wants a reader kept out of a spoke.
4. **The bot's container.** If Docker lists containers, ask which one is the bot, or none. Its name goes in `done_test.container`. No Docker: `bind` must be an IP; ask which address the bot uses.
5. **Phone access.** "Do you want to open the brain's web page from your phone over Tailscale (your private device network)?" Yes sets `tailnet_bind: "auto"`.
6. **The nightly graph.** On by default. It uses this user's Claude login (`claude.run_as` = `id -un`). Confirm `claude.bin` is the absolute path (`sudo -u <run_as> -i sh -c 'command -v claude'`). Choose `claude.token_file` (a root-only `0600` file holding a `claude setup-token` token) or `claude.credentials`. No Claude login on the server: ask whether to sign Claude in first or turn the graph off.
7. **Nightly draft notes** (harvest). Off by default. Ask once: "Do you want the brain to draft new notes each night from your bot's logs, for you to approve? You can add it later." On a yes, ask which folders or files to read, then follow the harvest section of `${CLAUDE_PLUGIN_ROOT}/config/CONFIG.md`.
8. **Approvals.** On a server they are signed off the box by the signer: Telegram taps, and GitHub PR merges the signer reads and signs; never in-chat. The installer's team sets up the signer and puts `approvals.signing` in this first config (`${CLAUDE_PLUGIN_ROOT}/signer/README.md`); without it, owner settings cannot change later.

Then write `<work>/brain.json` with the Write tool, starting from `${CLAUDE_PLUGIN_ROOT}/config/brain.example.json`. Every setting is in `${CLAUDE_PLUGIN_ROOT}/config/CONFIG.md`. Rules:
- Rule outputs (`spokes.<name>.outputs`): An agent's existing hand-kept rules files (its CLAUDE.md, a RULES.md, a hand-kept JSON rule registry) are import sources (the fewzhun-import skill), never generator targets: point every output at a new file. The generator refuses a file it did not make. Switching an agent over to the generated files is a separate step, done only on the owner's yes.
- No `<...>` placeholder may remain. Set unused ones to `null` (or `[]` for lists). With harvest off, `harvest.sources` is `[]`.
- `timezone` = the detected zone. `bind` stays `"auto-docker"` when Docker is present.
- `done_test`: fill it now only if Claude can read the notes on this server; pick the values by section 6. Otherwise leave only `reader` and `container`.

## 3. Dry run, then the owner's yes

`sudo -n sh "${CLAUDE_PLUGIN_ROOT}/bin/install.sh" --config ~/fewzhun-install/brain.json`

It changes nothing. `would:` lines are the plan; `STOP:` is a refusal (fix the named setting, run again). A stop because Node is missing is normal: the install adds Node first. Summarize the plan in 4 to 8 plain lines, ask "Install now?" and wait for a clear yes.

## 4. Install

On the yes, run with `run_in_background` (the first install downloads the search engine and its model, often 5 to 15 minutes) and wait for it:

`sudo -n sh "${CLAUDE_PLUGIN_ROOT}/bin/install.sh" --config ~/fewzhun-install/brain.json --apply`

`--config` is used only when no live brain.json exists yet. To change settings later, never copy or edit the live file (the guard denies it). Show the owner what changes, then on a yes: a safe key (spokes, readers, types, archive, search, terms_file, done_test, jev.offer, jev.label_cap, jev.type_criteria) with `sudo -n fewzhun config set <key> '<json>'`; an owner-only key (approvals, write_via, Jev act or threshold, label, every server setting such as sync, harvest, graph, claude, bind) with `sudo -n fewzhun config propose <key> '<json>'`: a card the owner approves at the signer, applied by the loop within 15 minutes (`${CLAUDE_PLUGIN_ROOT}/config/CONFIG.md`, "Who may change what"). Then the same `--apply` line.

Notes only in a folder on this server (sync off): after the install, `sudo -n cp -R <notes folder>/. <root>/vault/ && sudo -n systemctl start fewzhun-sync`.

Approved drafts take effect by themselves: `fewzhun-loop.timer` (every 15 minutes) pulls the signed decisions, promotes into `harvest.promote.repo`, rebuilds the rule files and reindexes, and alerts on a failure. Promote never pushes: when it has committed, ask the owner, then push the clone with the agent's own access.

## 5. Pause points (the installer prints `PAUSE POINT (<name>): ...`)

Turn each into an owner task. Never paste the line itself.

| Pause point | Tell the owner | Who does it |
|---|---|---|
| deploy key | "On GitHub, open your notes repo, then Settings, Deploy keys, Add deploy key. Paste the key I show you, name it fewzhun, and leave Allow write access OFF." Show the public key from the line (a public key is safe to show). | Owner. Then Claude runs `sudo -n systemctl start fewzhun-sync` and checks with the fewzhun-check skill. |
| firewall | "Your firewall blocks your bot from reaching the brain. I can add one rule that lets only your bot's Docker network in. Add it?" | Claude, on a yes: the `ufw allow ...` from the line, with `sudo -n`. |
| kernel setting | "Claude workers on this server need one kernel setting so their safety sandbox can start. Change it?" | Claude, on a yes: the line's command with `sudo -n sh -c '...'`. |
| tailscale | "Phone access needs Tailscale on this server. I can install it; you then sign in once from a link." | Claude on a yes (below), then the owner signs in. |
| token for `<reader>` | Worker: "I'll save this reader's key where Claude workers on this server look for it. It is never shown." Bot: "Your bot needs its key as a secret file. Whoever set up your bot adds it; the how-to is in references/agent-wiring.md." | Worker: Claude (below). Bot: owner or the bot's builder. |

Tailscale, on the owner's yes: `curl -fsSL https://tailscale.com/install.sh -o /tmp/tailscale-install.sh && sudo -n sh /tmp/tailscale-install.sh`, then `sudo -n tailscale up --timeout 10s`, and give the owner the sign-in link it prints.

Save a worker reader's token for this user without printing it:

`mkdir -p ~/.config/revxl/fewzhun && sudo -n install -o <user> -m 600 <tokens_dir>/<reader> ~/.config/revxl/fewzhun/token && echo saved`

(`<user>` is what `id -un` printed in section 1, written out, not as a variable. `<tokens_dir>` is `tokens_dir` in brain.json, `/etc/fewzhun/tokens` by default; a 0.1.0 install's tokens stay in `/etc/fewzhun-box/tokens`, which `tokens.mjs` still reads.) Write the address from the PAUSE POINT line (`http://<bind>:8791`) to `~/.config/revxl/fewzhun/url`, then confirm with `fewzhun status`.

## 6. The done-test and its settings

The installer ends with the done-test (one PASS, FAIL or SKIP line per check). A FAIL saying a `done_test` setting is not set means the test notes are not picked yet: pick them as in `${CLAUDE_PLUGIN_ROOT}/references/server-check.md` section 3.

## 7. Readers later: add, change spokes, revoke, list

- Add: on a yes, `sudo -n fewzhun config set readers.<reader> '{"spokes":["<spoke>"],"view":false}'`, then `sudo -n <node> "${CLAUDE_PLUGIN_ROOT}/bin/tokens.mjs" add <reader>` and `sudo -n systemctl restart fewzhun-server`. It prints where the token file is, never the token. Hand it over as in section 5.
- Change spokes: show the exact change to `readers.<reader>.spokes`, get the owner's yes, `sudo -n fewzhun config set readers.<reader>.spokes '["<spoke>"]'`, then `sudo -n sh "${CLAUDE_PLUGIN_ROOT}/bin/install.sh" --apply` and `sudo -n systemctl restart fewzhun-server`.
- Revoke (owner's yes first; anything using it stops at once): `sudo -n <node> "${CLAUDE_PLUGIN_ROOT}/bin/tokens.mjs" revoke <reader>`.
- List: `sudo -n <node> "${CLAUDE_PLUGIN_ROOT}/bin/tokens.mjs" list` (only the last 4 characters).
