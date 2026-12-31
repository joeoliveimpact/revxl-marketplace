# The Fewzhun config: every setting

One schema serves both modes (`core/config.mjs` checks it: a wrong value in the keys it checks stops with the key named; `label.*`, `approvals.telegram` and the harvest sources are checked by the code that uses them, when it runs). The file must be plain JSON: no comments.

- **Local workspace:** `<workspace>/.claude/revxl/fewzhun.json`. `fewzhun setup --init --approvals '<json>'` (or `fewzhun spoke create <name> --folders <folder> --init --approvals '<json>'`, which writes the same first config with that spoke; without `--approvals` it is refused, since nobody could approve anything) creates it; the fewzhun-setup skill fills in the rest through `fewzhun config set` (see "Who may change what"). Only the settings under "Both modes" apply.
- **Server:** `/etc/fewzhun/brain.json` (owner root, group fbx, mode 0640). A server installed by 0.1.0 keeps `/etc/fewzhun-box/brain.json`, which is still read when the new file does not exist. Start from `brain.example.json`, replace every `<...>` placeholder, then run `sh cli/install.sh` (a dry run) and `sh cli/install.sh --apply`.

Found in this order: env `FEWZHUN_CONFIG` (the 0.1.0 `FEWZHUN_BOX_CONFIG` still works), `.claude/revxl/fewzhun.json` walking up from the current folder, `/etc/fewzhun/brain.json`, `/etc/fewzhun-box/brain.json`. The shapes the files and logs use are in `references/shared-format.md`.

## Who may change what

The agent (Claude, which on a server may run as root) must never be able to put its own rule into force, so it never edits these files. Fewzhun's guard denies any Write, Edit, MultiEdit, shell, PowerShell or MCP write to them (the workspace file, `/etc/fewzhun/brain.json`, the 0.1.0 file and whatever `FEWZHUN_CONFIG` names), creating a new `.claude/revxl/fewzhun.json` included, except a workspace's first config written with the Write tool in the call's own workspace that holds only safe settings and names at least one approver. A shell command may name them only to read them (`cat`, `head`, `tail`, `less`, `test`, `ls`, `stat`, `wc`, `diff`, `grep`, `jq`, `file`, `sha256sum`, `Get-Content`, `Select-String`, `Test-Path`). Changes go through the command line only:

- **Safe keys: Claude may change them.** `fewzhun config set <key> <value>` sets one setting: a dotted key and the value as JSON (or plain text); `null` removes the key. Safe keys: `spokes` (folders, policy, readers, description, decay, graph, and `outputs` without a `write_via`), `readers`, `types`, `archive`, `search`, `terms_file`, `done_test`, `graph_stuck_retries`, `jev.offer`, `jev.label_cap`, `jev.type_criteria`. Examples: `fewzhun config set readers.bot '{"spokes":["tips"],"view":true}'`, `fewzhun config set spokes.tips.outputs '[{"kind":"markdown","path":"rules/tips.md"}]'`. `fewzhun spoke create|set` changes spokes too.
- **Owner-only keys: they change only with the owner's approval.** `approvals` (all of it: `approvers`, `allow_any`, `channels`, `telegram`, `signing`, `github`), any output's `write_via` (an output that has one counts whole: Claude may not move, change or drop it), `jev.<question>.act` and `.threshold`, `label`, `draft`, `guard`, and every server setting (`root`, `code_root`, `tokens_dir`, `sync`, `harvest`, `graph`, `claude`, `bind`, ...), and `install_id`. `fewzhun config set` refuses them and changes nothing. They are approved like a note, and nobody types a command: `fewzhun config propose <key> <value>` opens a change card with the exact change and the sha256 of the config it was made against. Locally the person answers it in the question box and the hook applies it; with signed approvals it goes to the signer, and only a signed `config_change` statement applies it (`approvals pull` or the 15-minute loop). A change applies once, and only to the config version it was proposed against. A server with no signer yet takes owner settings only from the install config (`install.sh --config`).
- **First setup only.** Before any config exists, `fewzhun setup --init --approvals '<json>'` writes a local workspace's first config once, with the approval settings the person typed in answer to the setup questions. It never writes over an existing file. A server's first config is the file `install.sh --config` copies in when no live one exists. A local config written before `install_id` existed gets one on the command line's first run; its approvals, promote records and rule manifest move with it.

A config that does not load does not stop other work: the guard then denies only calls that touch Fewzhun's own paths, that file included. `fewzhun check` names the bad setting, and the owner fixes it in their own editor (Claude may not write the file).

## Both modes

| Key | Default | What it does |
|-----|---------|--------------|
| `spokes` | none (a server needs one) | Spoke name -> settings (see Spokes below). Names use letters, digits, `-` and `_`. |
| `install_id` | written once by `setup --init` / `spoke create --init` (local) | The local workspace's own id (owner-only). Its working folder (approvals, promote records, rules manifest, index) is keyed by it, so moving or renaming the workspace keeps its approvals. A config without one keys that folder by the workspace path, as before. |
| `types` | rule, fact, process, system, decision, lesson, daily, person, summary, note, tip | The note types this install allows (lowercase). |
| `archive` | `"_archive"` | Where a replaced (superseded) note goes: `"_archive"` moves it to `_archive/<its path>` in the same commit; `"in_place"` leaves it where it is. |
| `terms_file` | local `.claude/revxl/fewzhun-terms.json`, server `<root>/terms.json` | The vocabulary (term cards) tags come from. A server needs an absolute path. |
| `approvals.approvers` | `[]` | Who may approve: a list of `{ "channel", "id", "name" }`, channel one of `chat`, `telegram`, `pane`, `github`. `id` is the computer's user name (chat, pane; local only), the Telegram user id, or the GitHub login. Re-checked every time a decision is read: take someone off and a yes of theirs that was not moved in yet stops counting; notes and rules already moved in stay until they are retired or replaced. |
| `approvals.allow_any` | `false` | `true` lets anyone a channel reaches approve (still recorded by id). The default is named people only. |
| `approvals.channels` | `[]` | The channels this install accepts; empty accepts every channel. |
| `approvals.telegram` | none | Own bot `{ "mode": "bot", "token_file": "<absolute path, owner-only>", "chat_id": "<id>" }`, or bridge `{ "mode": "bridge", "outbox_file": "...", "sent_file": "...", "taps_file": "..." }` (the bridge bot writes each posted card's nonce and message id to `sent_file`; a tap counts only when both match). Neither is safe against root on the box; with `signing.required` Telegram goes only through the signer. See `references/approvals.md`. |
| `approvals.signing` | off | Signed approvals: `{ "required", "install", "public_keys": [{ "id", "ed25519_public_key_b64" }], "signer_url", "token_file", "card_days" }`. `required` defaults to `true` on a server once a public key is listed, `false` locally; when true, `install` and a key are needed, and only statements signed off the box count (GitHub merges too: the signer reads and signs them). `card_days` (default 7, 1 to 90): an open card is not sent again until it is that old; then it is offered once more. Chat and the pane are off then. See `references/signed-approvals.md`. |
| `approvals.github` | none | `{ "repo": "<owner>/<name>", "token_file": "<a file holding a read-only token>" }`: where merged pull requests are read, straight from the GitHub API (no `gh`). |
| `search.floor` | `0.85` | The meaning score (0 to 1) below which a search hit is dropped, so an unrelated question finds nothing. Every hit must also share a word stem with the question (the same word once an ending like -s, -es, -ed or -ing is taken off, so plan matches plans, planned and planning but not plants; a related form of a word of 5 or more letters, so deliver matches delivery and cancel matches cancellation; or a short word plus a common ending, -ment, -ings, -age, -ation, -ature, -ly, -er or -al, so pay matches payment, store matches storage and wash matches washer, but not words that only look like that, such as corn and corner); hits found only by keyword or title need only that. A hit that shares two or more of the question's word stems is kept even below the floor. `null` turns every check off. Measured 12.12.26 on tests/fixtures/floor-set.json with 0.2.3's scoring (each rephrasing on its own, best score kept): on-topic 0.879 and up, unrelated 0.821 at most; 0.85 is the midpoint. Was 0.82. |
| `search.walk` | `false` | `true` adds up to two related notes from a walk over the spoke's graphify graph (locally the one `fewzhun graph build <spoke>` makes in the workspace's data folder, `<data>/workspaces/<install>/graphs/<spoke>/graph.json`, else the older `<workspace>/graphify-out/graph.json`; `<root>/graphs/<spoke>/graph.json` on a server) after the first limit-2 search hits, each re-checked like any hit. Off by default: it was measured on 12.07.26 against the frozen test, did not beat plain search, and so stays off. No graph leaves search exactly as it was. Any graphify version that writes `graph.json` with `nodes`, `links` and `hyperedges` works (0.9.43 and 0.9.112 do). |
| `label.model` | `"haiku"` | The model label batches ask (through the signed-in `claude`). |
| `label.effort` | the model's own | `low`, `medium`, `high`, `xhigh` or `max`: passed to the label batches' model as `--effort`. |
| `label.price_in`, `label.price_out` | the model's list price | Dollars per million input / output tokens, for the label estimate shown before any paid run. Unset: the price of `label.model` (see "Model prices" below). |
| `draft.model` | `"sonnet"` | `haiku`, `sonnet` or `opus`: the model `draft --material` asks. |
| `draft.effort` | the model's own | `low`, `medium`, `high`, `xhigh` or `max`, passed as `--effort` (a model set without an effort runs at that model's own default). |
| `draft.parallel` | `4` | `draft --material <folder>`: how many sources go to the model at once (1 to 16). |
| `label.chunk_chars` | `12000` | Characters per label batch part. |
| `jev.offer` | `false` | Whether the fewzhun-setup skill offers Jev to the client. Off in this release: the ask ships on after the Jev layer passes its test on labelled items. Jev still runs in shadow when a key already exists. |
| `jev.<question>.act`, `.threshold` | `false`, `null` | Per Jev question (`draftType`, `draftSpoke`, `relation`, `contradicts`, `harvestWorth`, `labelApplies`): `act: true` with a measured `threshold` (0 to 1) lets an answer at or above it replace the normal path. Default: shadow only, nothing acts. |
| `guard.mode` | `"standard"` | Owner-only, changed only through an approved `config propose` card. `standard` blocks the four dangers (recording an approval, changing owner-only settings other than through `config propose`, disabling the guard, wiping the brain); `strict` keeps 0.2.2's wider rules. Any other value fails the config check: there is no off. Any loaded config saying `strict` makes the guard strict. |
| `jev.label_cap` | `200` | At most this many Jev calls per label batch. |
| `jev.type_criteria` | `{}` | For an install's own note types: type -> what that type of note holds (12+ characters). The default types have built-in criteria. |

These `harvest` keys apply in both modes too: `harvest.schema.folders` (the folder per type; defaults `10-Rules`, `20-Facts`, `30-Processes`, `40-Systems`, `50-Decisions`, `60-Lessons`, `70-Tips`, `75-People`, `80-Summaries`, `85-Notes`, `90-Daily`), `harvest.schema.applies_to`, `harvest.schema.sot_policy`, `harvest.known_hosts`, `harvest.secret_patterns`, `harvest.promote.repo` and `harvest.promote.on_promote` (all in the harvest section below).

Jev's key is never in this file: env `OPENROUTER_API_KEY` or `~/.config/openrouter/api_key`, or a key-adding proxy in `JEV_API_BASE`. A "no" is kept in `~/.config/openrouter/jev_declined` (or `~/.claude/revxl/jev-declined`).

## Server only

Files made by the installer:
- `tokens.json` next to the live brain.json: each reader's token as a sha256 fingerprint only.
- `<tokens_dir>/<reader>` (`tokens_dir` defaults to `/etc/fewzhun/tokens`; a 0.1.0 install's `/etc/fewzhun-box/tokens` is still read): the raw token, readable by root only. Hand it to that reader as a file or secret, never in chat.

## Where things live

| Key | Default | What it does |
|-----|---------|--------------|
| `root` | `/opt/fewzhun-box` | The private data root: `vault/` (the notes repo clone), `spokes/<spoke>/` (active copies + each spoke's index), `graphs/<spoke>/`, `staging/`, `approved/`, root-job `status/<job>.json`. Never point it at another tool's folder. |
| `code_root` | `/opt/fewzhun-box-app` | Public code only: `app/` (the installed plugin), `node_modules/` (the search engine), `venv/` (graphify) and `node/` when Node is bootstrapped. Keep separate from `root`, with neither inside the other. No notes, tokens or graphs. |
| `tokens_dir` | `/etc/fewzhun/tokens` | Raw token files, regardless of where `--config` points. Must stay outside `code_root`. With the default, a token a 0.1.0 install kept in `/etc/fewzhun-box/tokens` is still read. |
| `log_dir` | `/var/log/fewzhun-box` | Where `queries.jsonl` goes: one line per request with time, address, reader name, query, spokes, result count and status. Tokens are never logged. Rotated weekly, 8 weeks kept. |
| `engine` | `<code_root>/node_modules/.bin/obsidian-hybrid-search` | The search engine. Leave unset; tests point it at a stand-in. |
| `timeout_ms` | `20000` | How long one spoke's search may take before that spoke reports failed. |

Permissions set by the installer:
- `<code_root>` is `root:root` mode `0755`; code files are readable and executables runnable by every user, with no write access for other users. `/usr/local/bin/fewzhun` is a root-owned `0755` wrapper that execs Node on `<code_root>/app/cli/fewzhun.mjs`; `/usr/local/bin/fewzhun-box` (the 0.1.0 name) forwards to the same CLI.
- `<root>` is `root:fbx` mode `0750`. `spokes/`, each spoke and `vault/` are `fbx:fbx` mode `2770`; sync uses umask `007`, so copied notes are `0660`.
- `graphs/`, its spoke directories and `status/` are `root:fbx` mode `0750`; published graphs, root-job JSON status and the default promoted ledger are `root:fbx` mode `0640`. The `fbx` server only reads these directories. Atomic writes refuse symlink targets and create exclusive, no-follow temporary files.
- Graph work and cache directories are `/var/lib/fewzhun-box-graph/<spoke>`, `root:root` mode `0700`. The plugin ships the shim as `py/shim/claude-shim` (no file named `claude`); the installer installs it as `app/py/shim/claude`, the name graphify calls, `root:root` mode `0755`; the job never writes a shim.
- `/var/lib/fewzhun-box` is `root:fbx` mode `0750`; its `status/` and model cache are writable by `fbx`. Sync runs as `fbx` and writes `/var/lib/fewzhun-box/status/sync.json`, separate from root-job status. The CLI reads both locations; authenticated `/me` returns only job `ok` and timestamp summaries. `FEWZHUN_BOX_STATE_DIR` overrides `/var/lib/fewzhun-box` for isolated tests.

Unrelated local users cannot read the install root. Readers use their Bearer token through the server. `/read` accepts files resolving inside the requested spoke only, including when a symlink points into `vault/`.

## Network

| Key | Default | What it does |
|-----|---------|--------------|
| `bind` | `"auto-docker"` | The address the service listens on. The installer saves the Docker bridge's IPv4 here, even with NO-CARRIER or a down link. Without `docker_network`, it prefers `docker0`, else the first `br-*` network. Or give an IP. A wildcard (`0.0.0.0`, `::`) is refused. The done-test prints the resolved address. |
| `docker_network` | `null` | Optional Docker network name. The installer uses `docker network inspect` to resolve its bridge, reads that bridge's assigned IPv4, and stores it in `bind`. Set this to choose a specific container network. |
| `port` | `8791` | The port, on the `bind` address and the tailnet address. |
| `tailnet_bind` | `null` | `null` = no phone access. `"auto"` = also listen on this server's Tailscale address (opened as soon as Tailscale is up, checked every minute). Or give the Tailscale IP. |
| `timezone` | `"UTC"` | The time zone for the nightly `graph.time` and `harvest.time`, like `Europe/London`. |

## Spokes (groups of notes, both modes)

`spokes` maps a spoke name to its settings. Names use letters, digits, `-` and `_`.

| Key | What it does |
|-----|--------------|
| `spokes.<name>.folders` | Folders inside the notes repo whose notes belong to this spoke, like `["Guidance"]`. Sub-folders are included. Locally, `""` (or `.`) is the whole workspace. A note's path in the spoke is its path in the repo, so `Guidance/Refunds.md` reads as spoke `guidance`, path `Guidance/Refunds.md`. |
| `spokes.<name>.policy` | Which notes count. `"curated"`: only approved notes (`status: active`). `"log"`: every note except `draft`, `conflict` and superseded ones. Unset: `log` when every folder is a daily or summary folder, else `curated`; in a local workspace, a spoke with no rule `outputs` whose folders are not all type folders (a desktop config) is `log` too, so notes with no status still show. |
| `spokes.<name>.decay` | `true` = older notes rank lower (call logs, meeting notes). `false` = notes keep their rank unless one is marked `sot_policy: decay`. `"never"` = age never matters, whatever a note says (guidance, rules, regulations). Unset: a log spoke fades, a curated one does not. |
| `spokes.<name>.description` | One line on what the spoke holds. People read it in the spoke list, and Jev's spoke question uses it. |
| `spokes.<name>.profile` | Unset, or `"content"`: notes that distill outside sources (their own note fields, `core/schema.mjs`). |
| `spokes.<name>.use` | What the notes are for: the owner's answer to one question, asked when the spoke will hold calls, meetings, emails or customer records. `"internal"` (internal use only): notes keep people's names, phone numbers and emails, and only these spokes' notes may hold them. `"reference"` (a reference guide for clients or external users): notes are meant to hold no personal information; more forms of a phone number and an address are blocked, and the build card lists any person's name still in them. The check knows common forms, not every one: the owner reads the notes. Unset: never asked, so customers' names and contact details stay out. Passwords, keys, card numbers and the common forms of a street address are blocked in every spoke. Changing it changes new notes only. Not together with `profile: "content"`. |
| `spokes.<name>.label.sections` | A list of section names: where a label batch puts inline `[term-id]` labels. |
| `spokes.<name>.readers` | Readers allowed in this spoke, in addition to `readers.<name>.spokes` (the union counts). On a server each must be in `readers`. |
| `spokes.<name>.outputs` | The rule files built from this spoke's approved rule notes (curated spokes only), each with an optional `write_via: { "cmd", "args" }` (`{file}` in args is required): `{ "kind": "claude-rules", "dir": ".claude/rules" }`; `{ "kind": "markdown", "path": "...", "title": "..." }`; `{ "kind": "json", "path": "...", "key": "rule_id", "fields": [...], "header": "none" or "key" }`. Any output may add `where` to hold only matching rules, for example `"where": { "scope": "all-estimates" }` or `{ "tags": ["hard-rule"] }` (every listed tag on the note; any other field: its value, or one of a list). Generated files are never edited by hand: one changed by hand is rewritten to the rules in force at the next `fewzhun rules` or loop run (a copy is kept, and it is reported). A json output's `fields` are frontmatter field names, or `"body"` for the note's text; a rule without the `key` field is left out with a warning naming it. A server needs absolute paths. An agent's existing hand-kept rules files (its CLAUDE.md, a RULES.md, a hand-kept JSON rule registry) are import sources (the fewzhun-import skill), never generator targets: point every output at a new file. The generator refuses a file it did not make. Switching an agent over to the generated files is a separate step, done only on the owner's yes. Details: `references/rule-outputs.md`. |

How age works: a note's age comes from frontmatter `source_date` (YYYY-MM-DD), then `published`, `date_created`, `captured_at`, `date`. The score is multiplied by `0.5 + 0.5 x max(0, 1 - age_in_days / 365)`, so a year-old note counts half; an undated note in a fading spoke gets `0.75`. A note marked `sot_policy: decay` also ages in a `false` spoke, but never in a `"never"` spoke. A note marked `sot_policy: strict` never ages, even in a decay spoke.

Which notes show up (sync copies only these, and the server checks again), by the spoke's `policy`:
- Curated: only a note whose frontmatter says `status: active` (spaces and capitals don't matter). Every other status, and no status at all, hides it.
- Log: every note except `status: draft`, `conflict` or `superseded`.
- A note with `superseded_by` set is hidden in both.
- `AGENTS.md` and `README.md` are instructions, not notes. They are never copied or returned. `private/` folders and `<private>` text never go in.

## Readers (who may read what)

`readers` maps a reader name to its access. Each reader gets its own token (`node cli/tokens.mjs add <name>`; the installer does this for every reader listed).

| Key | What it does |
|-----|--------------|
| `readers.<name>.spokes` | The spokes this reader may search and read. Asking for any other spoke, or one that does not exist, gets the same "not allowed" answer, so a private spoke's existence never leaks. |
| `readers.<name>.view` | `true` = this reader's token also opens the graph pages in the viewer for its spokes. Search and read in the viewer work for any reader. |

CLI `graph query|path|explain` also requires `view: true`. It fetches `/graph/<spoke>/graph.json` with the reader's Bearer token, runs graphify from `<code_root>/venv/bin/graphify` against a `0600` file in the system temporary directory, then deletes that file. It never reads `graphs/` directly. A worker outside `fbx` uses its own token and URL files; the CLI locates `code_root` from its installed app path when brain.json is unreadable.

Changing a reader's spokes takes effect after `systemctl restart fewzhun-server` (the installer does it). Revoking a token (`node cli/tokens.mjs revoke <name>`) takes effect at once.

## Load and memory

| Key | Default | What it does |
|-----|---------|--------------|
| `max_procs` | `2` | At most this many spoke searches run at the same moment; the rest wait their turn. |
| `warm` | `"all"` | `"all"` loads every spoke's search model when the service starts, so the first search is fast. `"lazy"` loads a spoke on its first search (slower first answer, less memory). The installer switches to `"lazy"` when free memory is under about 400 MB per spoke. |
| `memory_max` | `"3500M"` | The service's hard memory cap (systemd `MemoryMax`). Each loaded spoke holds its own model copy, about 400 MB. |

## sync: pull the notes repo

Off by default. When on, a timer pulls the repo every `interval_min` minutes. It copies the notes each spoke shows (its show rule: a curated spoke only approved, active notes) into `<root>/spokes/<spoke>/`, removes copies whose note became hidden or was deleted, and updates the index only for spokes that changed. Line endings become Linux style, a leading BOM is dropped, and `private/` notes and `<private>` text never go in. The search re-reads every hit from `<root>/vault/` and checks it again. With sync off, put notes in `<root>/vault/` yourself and run `systemctl start fewzhun-sync`.

| Key | Default | What it does |
|-----|---------|--------------|
| `sync.enabled` | `false` | Turn the timer and the git pull on. |
| `sync.repo` | none | The notes repo's SSH, HTTPS, local path or `file://` address. Fast-forward pulls only; the box never writes to it. Every git call trusts the clone path and, for local or `file://` repos, the source path with `safe.directory`. |
| `sync.git_config` | `/etc/fewzhun-box/sync.gitconfig` | Root-owned 0644 Git config, rewritten from config on every install. Sync sets `GIT_CONFIG_GLOBAL` to this path for every Git command so upload-pack also trusts local sources. `GIT_CONFIG_NOSYSTEM` is unchanged. |
| `sync.deploy_key` | `/etc/fewzhun-box/deploy_key` | The SSH key for the repo. Only for `git@` or `ssh://` repos, the installer creates it if missing and prints the public half as a PAUSE POINT: add it on GitHub as a deploy key with write access OFF. |
| `sync.interval_min` | `15` | Minutes between pulls. |

## graph: the nightly link graph (graphify)

| Key | Default | What it does |
|-----|---------|--------------|
| `graph.enabled` | `true` | Install graphify and turn on the nightly graph job. |
| `graph.graphify_version` | `"0.9.112"` | The exact graphify version, installed into `<code_root>/venv` on a server and into Fewzhun's own venv on a local install (see "A local install's graph" below). The plugin's one graphify pin: the graph job's commands (`extract --backend --out`, `cluster-only --no-label`) were built on it. A local workspace reads it and `graph.stuck_minutes` (both owner-only). Any other graphify on the computer is never used. |
| `graph.backend` | `"claude-cli"` | The AI that reads notes for the graph. `claude-cli` uses `claude` below, always under the login guard. |
| `graph.time` | `"03:30"` | When the nightly graph job runs (HH:MM in `timezone`). |
| `graph.min_nodes` | `1` | A new graph with fewer nodes than this is refused and the old one stays. Never below 1, so an empty graph never replaces a good one. |
| `graph.graphify` | `<code_root>/venv/bin/graphify` | The graphify command. Leave unset; tests point it at a stand-in. |
| `graph.stuck_minutes` | `20` | Local only. A local graph build has no time limit; when graphify reads no new note for this many minutes, the build is stopped (its whole process tree) as stuck. Keep it above `claude.max_run_minutes` (15), the cap on one model call, so a slow call is never taken for stuck. |
| `graph.model` | `"sonnet"` | `haiku`, `sonnet` or `opus`: the model a graph build asks, local or a server's nightly job (Joe 12.11.26: Sonnet 5.5 at high effort is the graph default; 12.13.26: everywhere). Owner-only. `graph update`'s test always runs on Haiku. |
| `graph.effort` | `"high"` (when `graph.model` is unset) | `low`, `medium`, `high`, `xhigh` or `max`, passed as `--effort` to every graph call (local and server). A `graph.model` set without an effort runs at that model's own default. |
| `graph_stuck_retries` | `2` | Local only (a safe key; the fewzhun-setup skill asks it once): a whole number from 0 to 10. How many times a stuck build is quietly run again from graphify's cache before the person is asked whether to keep waiting, try again or stop. |
| `spokes.<name>.graph` | `true` | Set `false` to leave one spoke out of the graph job. |

How the job runs (`py/graph_job.py`, as root, from `fewzhun-graph.timer`):
- The login guard runs first (see `claude` below). Permanent refusals (missing or unreadable files, missing binary, bad config) stop immediately with exit 2. Only transient refusals (busy, idle gate, near-expiry) retry up to `claude.retries`. The job writes `<root>/status/graph.json` with the reason. Graph-build prints the last guard or graphify error line and exit code.
- For each spoke it runs `graphify extract <root>/spokes/<spoke> --backend claude-cli --out /var/lib/fewzhun-box-graph/<spoke>`, then `graphify cluster-only /var/lib/fewzhun-box-graph/<spoke> --no-label`. `extract` writes `graph.json`; `cluster-only` writes `graph.html`. `--no-label` keeps the "Community N" names, so there is no second round of model calls.
- graphify's `claude` is the guard's stand-in (`claude_guard.py shim`, first on graphify's PATH). Every model call graphify makes passes the guard again and runs with no tools, no MCP servers, no settings and the configured model. graphify's own flags are ignored.
- The root-only work folder `/var/lib/fewzhun-box-graph/<spoke>/` is kept between nights. graphify's cache lives there, so a rerun over unchanged notes makes no model calls, and a run cut off by the time cap resumes where it stopped. Each spoke's `llm_calls` in `status/graph.json` shows how many model calls that night made.
- On a server the whole run for one spoke is capped at `claude.max_run_minutes` and killed if it runs over. A local build has no time cap: it runs as long as graphify keeps reading notes. After `graph.stuck_minutes` with no new note read, its whole process tree is stopped (Windows: `taskkill /T`) and it runs again from graphify's cache, up to `graph_stuck_retries` times, each said in the output. Still stuck, the status records `stuck: true` with what it was doing and how many notes are read, and `graph build` tells Claude to ask the person: keep waiting or try again (both run the build again, from where it stopped), or stop (the next build goes on from there). Nothing read is lost; a model call cut off by a stop is sent again and counted.
- Each note is staged as its own text: the `tags` and `tag_candidates` frontmatter keys and the leading `[term-id]` labels the label step adds are left out (the rest of the frontmatter, `related` links included, stays), so the vocabulary does not become graph nodes. The note itself is not changed.
- Notes are staged at their own relative paths, except one whose staged copy would pass 240 characters (Windows' 260-character path limit; `LongPathsEnabled` is off on most PCs): it is staged as `notes/<12 hex characters>/<its file name>`, and the published `graph.json` gives it back its real path. A note that still does not fit (its own file name is too long) or cannot be read is left out and named in the output; the rest of the graph is built.
- The new graph is published only if `graph.json` parses, has at least `graph.min_nodes` nodes, and `graph.html` exists. Both files are copied next to `<root>/graphs/<spoke>/` and moved in with an atomic rename. On any failure the published graph stays as it was, the work folder's graph is put back, and the status file says why. Any failed spoke makes the unit fail, which starts `fewzhun-alert@graph`.

A local install's graph (no server, no timer; only when asked):
- `fewzhun graph install` puts graphifyy `graph.graphify_version` in its own venv in Fewzhun's per-user data folder (`LOCALAPPDATA`, `XDG_DATA_HOME` or `~/Library/Application Support`, then `revxl/fewzhun-superengine/graphify/venv`): `Scripts\graphify.exe` on Windows, `bin/graphify` on macOS and Linux. It takes Python 3.11 to 3.13 (a 3.14 only when no other is found; the Microsoft Store's `python` is skipped) and installs graphify's dependencies at the versions it was tested with (`pip install -c config/graphify-constraints.txt`). With none found it stops and names what Claude installs unattended: on Windows `winget install --id Python.Python.3.12 --exact --silent --scope user --accept-package-agreements --accept-source-agreements`, on macOS `brew install python@3.12`; elsewhere the owner installs Python 3.12 with the system's package manager. Run again with the same version, it installs nothing.
- `fewzhun graph build <spoke>` first needs a claude command line: `claude` on PATH, else Claude Desktop's own (`CLAUDE_CODE_EXECPATH`). With none it says the graph can't be made on this computer yet and shows no estimate. Then it shows the estimate (the notes, about how many model calls, the model and effort, the price at that model's list price, padded like every other estimate, and the time at about 2.5 minutes a call; over 20 calls it warns that a big build uses a meaningful share of the plan's usage window and runs for hours, so the owner may build it later or overnight) and runs only with `--yes`. It installs graphify if needed, then runs the same job as a server (`py/graph_job.py`, the same `extract` and `cluster-only --no-label`) over the spoke's shown notes (the search mirror), with every model call through `claude_guard.py`'s shim on this computer's own `claude` login: no tools, no MCP servers, no settings, and the model and effort from `graph.model` / `graph.effort` (default Sonnet, high). Locally there is no login-expiry check (as for `draft --material`), and only a short list of profile and PATH settings reach the model run, never an API key or OAuth token.
- The graph goes to the workspace's data folder, `<data>/workspaces/<install>/graphs/<spoke>/graph.json` (with `graph.html`). The work folder and graphify's cache stay in `<data>/workspaces/<install>/graph-work/<spoke>/`, so a rebuild sends only new or changed notes. A failed build keeps the graph it had.
- `fewzhun graph query|explain|path` on a local install runs Fewzhun's own graphify against a temporary copy of that graph. A server, or a worker with a brain address, still asks the server over HTTP.

### graph update: keeping graphify current (weekly)

**Price, before first use (the one step Fewzhun takes without asking):** asking PyPI is free. Only in a week when a newer graphify is out, its test builds a graph of 5 built-in sample notes: one small model call with the haiku model on this computer's (or the server's) Claude login, about 2 to 6 cents. A week with nothing newer costs nothing.

`fewzhun graph update` (`core/graphify-update.mjs`):
1. Picks the version to test: the newest on the plugin's tested list (`config/graphify-versions.json`) that is newer than the graphify in use, else the newest graphifyy on PyPI (`https://pypi.org/pypi/graphifyy/json`). If it is not newer than the graphify in use, or a build here already failed on it, or it is an untested version already tried here, nothing happens.
2. Installs it in a side venv, `<home>/venvs/graphify-<version>`, with its dependencies at the tested versions (`config/graphify-constraints.txt`). The working venv is never touched.
3. Tests it for real: the graph job itself (`py/graph_job.py`: `extract <sample notes> --backend claude-cli --out <temporary folder>`, then `cluster-only <temporary folder> --no-label`, every model call through `claude_guard.py`'s shim) over the plugin's sample notes in `tests/fixtures/graphify-probe/`, then checks `graph.json` has what search's walk and the graph page read: nodes with ids, a `document` node whose `source_file` is a sample note, links whose `source` and `target` are nodes (`relation` text when present), and `hyperedges` with node lists.
4. Pass, for a version on the tested list: `<home>/graphify.json` records it as the graphify in use (`active`) and keeps the one before it as the `fallback`. `graph build`, `graph query|explain|path` on a local install and the server's graph job use it from then on. If a later build fails inside graphify with it, Fewzhun switches back to the fallback, says so, deletes the newer venv and never tries that version again. A refusal before graphify runs (the login guard) switches nothing.
5. Fail: the side venv is deleted, the graphify in use stays, and a failure report goes to the plugin's maintainer (Joe) on its own with `scripts/report_to_joe.py` (draft, then send; nobody is asked: the one report Fewzhun sends without showing it first). A failed install reports the same way. It carries only the old and new versions, the failing step and the error line. The test runs on the built-in sample notes only, so no note of yours can be in it. A report is sent only when this install has the reporting key; otherwise it is kept in `<home>/reports/` and `check` lists it. A newer version that is NOT on the tested list is installed and tested the same way, then removed and reported (the versions and whether the trial passed), never used; `graphify.json`'s `trialed` keeps it from being tried again. A test that could not run, not through graphify itself (a model call failed: a rate limit, the network; the login guard refused), sends no report and changes nothing; the next weekly check tries that version again.
6. `<home>/update-status.json` records when it last checked and what happened.

The pin (`graph.graphify_version`) still decides the first install. A newer version that passed its test is never downgraded to the pin (`graph install`, `cli/install.sh`); a newer pin from a plugin update wins over an older tested version.

Where it runs:
- Local: `<home>` is Fewzhun's per-user graphify folder (`.../revxl/fewzhun-superengine/graphify`). At session start, a hook (`hooks/graphify-update.mjs`) starts `graph update` in the background at most once every 7 days, and only when graphify is installed and a claude command line is found (as for `graph build`). It prints nothing and never slows the session. A lock (`<home>/update.lock`) stops two sessions from running it at once.
- Server: `<home>` is `<code_root>/graphify` (the pin stays in `<code_root>/venv`). `fewzhun-graphify-update.timer` runs it weekly as root, enabled with `graph.enabled`; it may write only `<code_root>/graphify` and the claude login's home (the app and the pinned venv are read-only to it). The graph job may write that folder, so it can switch back.

### The graph page (`graph view` and the server viewer)

- `fewzhun graph view [spoke] [--out <file>.html] [--open]` (local; `--out` must end in `.html` and may not be inside the config, a rule output or `<data>/workspaces`) writes ONE HTML page to `<data>/viewer/<install folder>/<spoke>.html` (`all-spokes.html` with no spoke; outside `<data>/workspaces`, which the guard protects) and prints its path; `--open` opens it in the default browser, or Claude opens it in the Browser pane. It works offline: three r162 and 3d-force-graph 1.73.3 (MIT, vendored in `viewer/vendor/` with their sha256s and licenses) and the page's own code are inlined. No CDN, no web fonts, no network call. A rerun rewrites the file; nothing else is written.
- What is in it: the notes each spoke shows (search's own read, so the show rule, `private/` folders, `<private>` text and retired rule versions all apply), each with its title, the first 600 characters of its text, status, type, tags, spoke and what it replaces, joined to the spoke's `graph.json`. A graph node is kept only when its `source_file` is a shown note, so a hidden note, and any concept graphify took from one, never reaches the page. A shown note the graph does not hold yet is drawn without links. A spoke with no graph shows its notes without links; with no graph at all there is no page.
- In the page: search (the same word-stem rule as `search`, then the walk over the graph; hits and the walk's notes light up, each with its reason, and the camera flies to hit 1), click a note to read it with its status and what it replaces, filters (spoke, type, status, tag), a path between two notes with a fly-through, Motion on or off (it starts off only when the system asks for reduced motion), light or dark, and a phone layout. Without WebGL (or with `#svg` at the end of its address) it draws a 2D SVG map with the same tools. Labels never overlap: a more important label hides the one it would cover. Only shown notes are in it, so in a curated spoke every note is approved; a note that replaces another names it.
- Nothing uploads the page (they run from 3 to 33 MB). The page's search builds each note's word list from its text when it opens. If the 3D map throws after it started (software WebGL), the page switches to the 2D map by itself.
- Server: the viewer's graph button opens `/graph/<spoke>/graph.html`, which is this same page, built on each request from `graphs/<spoke>/graph.json` and the notes that reader may read. It runs in a sandbox (`sandbox allow-scripts`, an opaque origin) that cannot see the viewer's token. Its CSP allows only the page's own three inline scripts by their sha256 (no `'unsafe-inline'`, no outside script), `connect-src 'none'`, and framing only by `/view`. The graph job still publishes graphify's own `graph.html`, but the server no longer serves it.

## harvest: nightly draft notes for approval

Off by default. Each night (`py/harvest.py run`, as root, from `fewzhun-harvest.timer`) it reads what is new in the sources, masks it, asks the model for draft notes, checks every draft, and stages the good ones for a person to approve. It never writes to the vault or to git.

| Key | Default | What it does |
|-----|---------|--------------|
| `harvest.enabled` | `false` | Turn the nightly harvest on. |
| `harvest.time` | `"02:30"` | When it runs (HH:MM in `timezone`). |
| `harvest.cutoff` | `null` | `"YYYY-MM-DD"`: only items on or after this day (in `timezone`) are read. `null` = no cutoff. |
| `harvest.max_drafts` | `12` | At most this many drafts are staged per night; the rest are dropped and counted on the card. |
| `harvest.budget_chars` | `60000` | At most this much masked text goes to the model per night, oldest items first. What does not fit waits for the next night. |
| `harvest.item_chars` | `6000` | Longest single item; longer ones are cut. A source can set its own `max_chars`. |
| `harvest.sources` | `[]` | What to read (below). |
| `harvest.notify` | `null` | A command (a list of words, or one string split like a shell would, never run through a shell) that gets each night's card and each failure alert as JSON on stdin, for people to read: it decides nothing. `null` = no messages; the card is still in `card.md`. |
| `harvest.known_hosts` | `["github.com"]` | A draft that links to any other host is blocked. Add a host only when a real note needs it. |
| `harvest.secret_patterns` | `[]` | Extra regular expressions for the secret-path gate. They add to the built-in list; they never replace it. |
| `harvest.schema.types` | 7 types | The note types a draft may have. |
| `harvest.schema.folders` | the folders under "Both modes" (`10-Rules` ... `90-Daily`) | The vault folder for each type, like `{ "rule": "Guidance" }`. `promote` refuses a type with no folder. |
| `harvest.schema.applies_to` | `["all-agents", "humans", "build"]` | The audiences a draft may name in `applies_to` (exactly one). |
| `harvest.schema.sot_policy` | rule, fact, process, decision: `strict`; system: `decay`; lesson, daily: `blended` | Which `sot_policy` the model is told to use per type. A type not listed is `strict`. `fewzhun draft` uses this setting too; without it, rule, fact, process, decision and person are `strict` and every other type `blended`. |
| `harvest.promote.repo` | `null` | Default `--repo` for `promote`: the client's own git clone of the vault. |
| `harvest.promote.on_promote` | `{ "status": "active", "last_verified": "{today}" }` | Frontmatter fields `promote` sets. `{today}` becomes today's date in `timezone`. With signed approvals, changing the value of a field that is set already puts the rules moved in with the old value out of force until they get a new yes; adding a field does not. |

### Sources

Each source needs a unique `name` (lowercase letters, digits, `-`). The name becomes the start of every source reference the drafts cite, like `daily:notes-2026-11-17@2026-11-17`.

| `type` | Keys | What it reads |
|--------|------|---------------|
| `markdown-dir` | `path`, `glob` (`"*.md"`), `date_from_filename` (`null`), `finished_days_only` (`true`) | Each matching file is one item. With `date_from_filename` set (`true` = `YYYY-MM-DD` in the name, or your own regular expression with groups `y`, `m`, `d`), the date comes from the file name and today's file waits until the day is over. Without it, the file's change time is the item time, so an edited file is read again. |
| `jsonl` | `path`, `text_field` (`"text"`, or a list joined with ` \| `), `ts_field` (`"ts"`), `id_field` (`"id"`) | One item per line. The time may be epoch seconds or ISO 8601. Lines that do not parse are skipped. |
| `sqlite` | `path`, `query` | Opened read-only. The `SELECT` must return `(id, ts, text)` rows; filter out bot and system rows in the query. |

Every source may set `max_chars`. One broken source is reported on the card and never hides the others.

The harvest service runs with a read-only file system except its own folders. A sqlite source in WAL mode needs to write its `-shm` file even to read, so add that database's folder with a drop-in: `systemctl edit fewzhun-harvest`, then `[Service]` and `ReadWritePaths=<folder>`. Do the same for a notify command that writes files.

### What one night does

1. Collect, with no model: items on or after `cutoff`, newer than what the last night took from that source, and never fed before. Secrets, keys, emails, phone numbers, card and ID numbers, street addresses and long numbers are masked. One masked file goes to the model: `<root>/staging/YYYY-MM-DD/input.md`.
2. The login guard, then one model run with no tools (see `claude`).
3. Code sets `status: draft`, `confidence: 0.7` and the dates. Each draft must pass, in order: the threat scan (hidden characters, injection phrases, commands, requests to send or paste secrets, links to hosts not in `known_hosts`) and the secret-path gate (`.env` files, `.credentials.json`, ssh private keys, key files, `/etc/...key...`, `token/` and `tokens/` files, secret folders, plus `secret_patterns`). A hit **blocks** the draft: it is kept in `blocked/` with the line numbers, never staged, never redacted. Then the note check (fields, one `applies_to` from the schema, dates, `id` equals the file name, no masked text, no copied questions) and the source rules (every claim cites a source from tonight's input). A failure **drops** the draft. The scan, the gate and the note check are the core's, the same every Fewzhun write runs (`cli/fewzhun.mjs draft --check`, with the node the unit names in `FEWZHUN_NODE`).
4. Staging: `<root>/staging/YYYY-MM-DD/` (mode 0700) holds `NN-<id>.md` drafts, `blocked/`, `index.json` (every draft with its sha256), `card.md` and `reply.md`.
5. The ledger (`<root>/staging/ledger.json`) records every item fed and what came of it. Any item in it is never fed again. A failed night writes nothing to the ledger and removes what it made (drafts `fewzhun draft` staged that night, numbered from 51, stay), so the next run picks everything up again. When Jev is set up, each fed item also gets one shadow `harvestWorth` judgment, logged next to whether it became a draft; it changes nothing.
6. If `notify` is set, it gets the card (below). With signed approvals, every draft then goes to the signer as its own card (`fewzhun approvals send --channel telegram`; an open card is never sent twice). `<root>/status/harvest.json` records the night (`cards`: sent, skipped, problems).

### The card (what `notify` gets on stdin)

```json
{"kind": "card", "date": "2026-11-17", "header": "Brain drafts for 2026-11-17: 2 to review.",
 "approve": "each draft is approved on its own card (fewzhun approvals send); a reply here decides nothing",
 "drafts": [{"n": 1, "id": "backup-schedule", "title": "Backup schedule", "type": "fact", "folder": "Guidance",
             "file": "01-backup-schedule.md", "sha256": "...", "conflict": false, "collides": false,
             "text": "the whole draft as the approver should see it"}]}
```

A failure alert is `{"kind": "alert", "job": "harvest", "reason": "...", "ts": "...", "text": "one line"}`.

### Deciding

The harvest has no approval path of its own. Each draft is approved or rejected on its own card from the approval channel (with signed approvals: the signer, which posts it to Telegram), and the 15-minute loop (`fewzhun loop`, below) pulls the signed decisions and promotes. The 0.1.0 `harvest.py decide`, `post` and `drain` commands, `harvest.approvers` and `harvest.taps_file` are gone: their `<root>/staging/approvals.jsonl` and taps lines never counted, and `fewzhun approvals legacy` lists any that are left so they can be approved again by name.

### loop: decisions take effect within 15 minutes

`fewzhun-loop.timer` runs `fewzhun loop` every 15 minutes on every server (`install.sh` turns it on). Each run: pulls the signed decisions (a fresh pull: a reset signer or a statement missing from the cache is read again) and applies any signed owner setting change; `promote --apply` into `harvest.promote.repo`; `fewzhun rules`; then starts `fewzhun-sync.service`, which reindexes. Promote commits and never pushes: pushing the clone stays the agent's step, with the owner's yes, and the rule files and the index follow once the sync timer has pulled the push. A failure writes `<root>/status/loop.json` (`fewzhun status` and `check` show it), a failure report draft in `<root>/reports/drafts/` (`scripts/report_to_joe.py send <file>` sends it), and one line to the signer; the same failure again only updates the status file. When the signer cannot be reached, the run stops before promote and rules, so the last good rule files stay.

### promote: approved drafts into the vault repo

```sh
fewzhun promote --repo <clone of the vault>            # dry run: lists what it would do
fewzhun promote --repo <clone of the vault> --apply    # writes and commits
```

- A staged draft promotes only on a named approval of its exact version in the core approvals log (`fewzhun approvals send` / `pull`, see `references/approvals.md`). The 0.1.0 harvest's `approvals.jsonl` lines do not count; `fewzhun approvals legacy` lists the unnamed ones (`by: telegram`) to re-approve by name. `--ids` / `--by` are gone.
- It reads the staged drafts and never changes the staging folder. `--staging <dir>` reads another staging folder of the same layout.
- For each approved draft not yet promoted: sets the `on_promote` fields, picks the folder from `schema.folders`, runs the note check, the threat scan and the secret-path gate (a hit is reported with its line numbers), and writes `<repo>/<folder>/<id>.md`. An existing file there is never overwritten; that note is reported as blocked. A `supersedes: <id>` retires that note in the same commit.
- `--apply` commits exactly those files with the repo's own git identity, with git hooks off. It never pushes and never touches remotes; pushing stays with the client.
- The promoted ledger is `<root>/status/promoted.jsonl`. A re-run is a no-op. Exit 0 = nothing blocked, 1 = something blocked or failed, 2 = refused input.

### Local harvest (`harvest local`, a local install)

`fewzhun harvest local [--json]` turns workspace-superengine's session notes (`sessions/`, `sessions/archive/`) into drafts on one build approval per run (format and gates: `references/shared-format.md`, "Local harvest (96)"). The nightly server harvest above is a different job; of its keys only these apply here, all owner-only:

| Key | Default | What it does |
|-----|---------|--------------|
| `harvest.spoke` | none (off) | The curated spoke the drafts go to. Unset: the run creates nothing and says so; a spoke that is not curated, a content spoke and a reference guide (`use: "reference"`) are refused. Set it with `config propose harvest.spoke <name>`, never by setting `harvest` whole, which drops its other settings. |
| `harvest.cutoff` | `null` | `"YYYY-MM-DD"`: session notes dated earlier (by their file name's date) are left alone. `null` = the first run reads all session notes once and drafts the strongest lessons first (the scan pass; at most `harvest.max_items`, and the card says how many strong lessons did not fit); later runs read from 30 days before that first run's day, so old history is not backfilled. Set a day to go back further, or to limit the first run too. Any other value stops the run with a reason. |
| `harvest.max_items` | `50` | Lessons drafted per run, so at most this many on one card, however many sessions each was written down in. The rest wait for the next run, counted in `left`. |

It runs only on workspace-superengine layout 2+ workspaces whose `privacy.feed_fewzhun` is absent or true. Two lines are the same lesson at a meaning score of 0.88 or more (`core/harvest.mjs` `SAME_LESSON`, the harvest's own threshold, not `search.floor`) and a yes from Sonnet. Those checks run on the person's own Claude plan, about $0.004 each at list price and at most 300 in a run; when Claude can't be reached nothing is merged and the lines wait for a later run. `fewzhun check` fails when the last run failed, or when it was 14 or more days ago and sessions closed since.

## claude: the login the graph and harvest jobs use

The box may share one Claude login with the client's own agent. Two programs refreshing the same login at once can wipe it, so every model call goes through the login guard (`py/claude_guard.py`) first. If any check fails, the job stops cleanly and writes `<root>/status/<job>.json` with `ok: false` and the reason. It never leaves a half-written result.

| Key | Default | What it does |
|-----|---------|--------------|
| `claude.bin` | detected at install | Absolute path to the Claude Code executable, usually `<run_as home>/.local/bin/claude`. The installer detects it with `sudo -u <run_as> -i sh -c 'command -v claude'` when unset or relative, and saves it. A missing path fails validation; failed discovery prints a PAUSE POINT. The guard always executes this absolute path. |
| `claude.run_as` | none | The Linux user that is signed in to Claude. The jobs run as root and drop to this user for each model call. |
| `claude.credentials` | `<run_as home>/.claude/.credentials.json` | That login's credentials file. The guard reads one field, `expiresAt`. If the file is not in `<run_as home>/.claude/`, model calls get `CLAUDE_CONFIG_DIR` set to its folder. |
| `claude.token_file` | `null` | Alternative to credentials: an absolute path to a root-readable regular file, mode `0600`, containing the long-lived token from `claude setup-token`. The guard reads it before dropping privileges and passes it only to the Claude child through `CLAUDE_CODE_OAUTH_TOKEN`, never argv or logs. Credentials are not read in this mode; status records `long-lived token: expiry not checked`. |
| `claude.idle_cmd` | `null` | A command that must exit 0 (for example, a check that the client's agent is idle), or `null`. |
| `claude.busy_url` | `null` | A local address answering JSON with `agent_busy`; a model call runs only while it reads 0. Or `null`. |
| `claude.min_token_minutes` | `60` | The login must have at least this many minutes left, so a run can never be the one that refreshes it. |
| `claude.max_run_minutes` | `15` | Hard time cap on each model run (and, on a server, on each spoke's whole graph run). Over it, the run is killed. Keep it well under `min_token_minutes`. |
| `claude.model` | `"haiku"` | The model the harvest job asks for (the graph job uses `graph.model`). The CLI's own startup report must name it, or the run is killed. |
| `claude.effort` | the model's own | `low`, `medium`, `high`, `xhigh` or `max`, passed as `--effort` to the harvest job (the graph job uses `graph.effort`). |
| `claude.retries` | `12` | Maximum checks for transient refusals; permanent refusals exit 2 immediately. |
| `claude.retry_minutes` | `5` | Minutes between those checks. |

**Model prices** (`core/claude.mjs` `PRICES`, dollars per million input / output tokens, the list prices of what the CLI's aliases name, checked 12.12.26): `haiku` 0.10 / 0.50 (Haiku 5.5), `sonnet` 2 / 10 (Sonnet 5.5), `opus` 4 / 20 (Opus 5.5). Every estimate names its model and uses that model's price, padded per model (`core/claude.mjs` `PADS`: haiku 3.7, sonnet 3.4, opus 3.4; measured on the 12.12.26 100-source runs, so their real charges fall inside their estimates); any other model name (a full name like `claude-haiku-4-5` too) is priced as `opus`, so an estimate never reads low. Effort is not in the price: higher effort writes more tokens, which the padding is meant to cover (the 12.09.26 runs: Haiku about $0.004 and Sonnet high about $0.08 a source).

What every model run looks like: `claude -p --model <model> [--effort <effort>] --tools "" --strict-mcp-config --mcp-config '{"mcpServers":{}}' --setting-sources "" --disable-slash-commands --no-session-persistence --output-format stream-json --verbose --system-prompt ...`, input on stdin, in an empty temporary folder, with a clean environment (no API keys). Before the model writes anything, the CLI reports what it loaded; the run is killed unless that report shows no tools, no MCP servers, the configured model and no API key. A tool call at any point kills it too.

`python3 <code_root>/app/py/claude_guard.py check` runs the checks once and prints the result.

## done_test: what the install check proves

`cli/done-test.sh` (the installer runs it last) checks the real service with these. Paths are `<spoke>/<path in the spoke>`. A check whose setting is missing counts as a failure, except `container`.

| Key | What it does |
|-----|--------------|
| `done_test.reader` | The reader whose token the test uses (default: the first reader). It must be able to read every spoke named below. |
| `done_test.query` | A word that appears in at least one active note. It must return results with no failed spoke, in under 5 seconds. |
| `done_test.semantic` | `{ "q": ..., "expect_path": ... }`: a question that shares no word longer than 3 letters with the note at `expect_path`, but does share a word stem with it (the same word in another form, such as ship and shipment). The note must still come back in the top 10, which proves meaning search works. The test fails if the question shares a longer word with the note, and also, on a healthy server, if they share no word stem: search drops such a note however close the meaning (see `search.floor`). |
| `done_test.superseded` | `{ "q": ..., "path": ... }`: a note marked superseded in the repo. It must not come back, must not be readable, and must have no copy on disk. |
| `done_test.decay` | `{ "q": ..., "decays": ..., "keeps": ... }`: an old dated note in a decay spoke (must have weight under 1) and an old dated note in a `"never"` spoke (must keep weight 1). The query must return both. |
| `done_test.container` | The bot's Docker container name: the test runs `/health` and one search from inside it. `null` skips this check. |
