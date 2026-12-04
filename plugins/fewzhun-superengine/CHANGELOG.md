# Changelog - fewzhun-superengine

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 0.2.1 - 2026-12-04

### Fixed
- **The command-line scripts moved from `bin/` to `cli/`.** Claude Code puts an enabled plugin's `bin/` folder on
  PATH, so `install.sh`, `done-test.sh`, `tokens.mjs`, `fewzhun.mjs` and `fewzhun-box.mjs` were on PATH in every
  session. The skills now run `node "${CLAUDE_PLUGIN_ROOT}/cli/fewzhun.mjs"`, a server installs with
  `sh cli/install.sh`, and the installer's `/usr/local/bin` wrappers and the systemd units point at
  `<code_root>/app/cli/`; run the installer again on a server to move them. The guard protects `cli/` as it
  protected `bin/`, allows the CLI only at its new path, and still treats a `bin/fewzhun` path as Fewzhun's CLI.
- **No file named `claude` ships.** The graph job's guarded stand-in for `claude` is now `py/shim/claude-shim`;
  the server installer installs it as `<code_root>/app/py/shim/claude` (root-owned, `0755`), the name graphify
  calls. The graph job still never writes one.
- **The engine's pinned `package.json` and `package-lock.json` moved to `engine/`.** `fewzhun engine` and the
  server installer read them there. The pinned versions (obsidian-hybrid-search 0.12.7, better-sqlite3 12.11.1)
  are the same.

## 0.2.0 - 2026-12-03

Renamed from `fewzhun-box-superengine` (0.1.0 was never merged). One Fewzhun engine now runs in a
local workspace (Windows, Mac or Linux, with or without the Desktop app) and on a headless server.

### Added
- **`core/`**: one self-contained folder (Node 20+, standard library only) for notes, the per-spoke
  show rule (curated or log), one fading formula, a per-install note-type list, ids, the word list
  and tags, the safety scan, hybrid search, drafts, approvals, promote, the rules generator, import
  and spoke settings. `references/shared-format.md` lists its shapes and a checksum (the format
  contract). Fewzhun is its own plugin: workspace-superengine's skills call it when it is installed.
- **Local mode**: the setup file `.claude/revxl/fewzhun.json`; the pinned search engine installed
  per user with its index in local app data, never in a synced folder.
- **Spokes on demand**: `fewzhun spoke create`, drafts from typed points or from material (a model
  step that shows its price first), label batches for tags and `[term-id]` line labels (stacked
  `[a][b]`, never doubled; `_` and `-` are part of a word).
- **Tags = word-list ids only**: draft, import, label and promote move any other tag to
  `tag_candidates` (kept, never dropped); `fewzhun label candidates` offers a word seen in 2+ notes
  as a term card, added only on the owner's yes. Term cards take an optional `definition` and `source`.
- **Content spokes** (spoke `profile: "content"`): note types `distill` and `source`; inline labels
  only in the sections `label.sections` lists (default Claims, Numbers & benchmarks, Tactics, Steps);
  a distill profile for drafts (a number as a confidence, every number in the material should
  survive, advisory length: advice, never a block); a question in `## Hook` or a quoted line passes
  the note check, and a long digit run passes in Numbers & benchmarks or written with separators.
  `fewzhun import` maps v1 content notes (id from `topic`, a `youtube:` source, `last_verified` from
  `captured_at`, `wiki_articles` to `related`, every other v1 field kept) and `fewzhun label canon`
  turns a v1 canon into term cards.
- **One approval per build or import**: `fewzhun draft --build` and `fewzhun import` (the default;
  `--one-by-one` turns it off) put every note on ONE approval with the plan and a sample, bound to
  each note's exact version (a new signed statement kind `build` in `signer/sign.mjs` and the n8n
  template). Agent rules, replacements, conflicts and notes with a scan, note check or Jev flag are
  still asked one by one; a note edited after the approval is not covered.
- **Approvals**: one log for four channels (in chat with a question-box hook and a guard, Telegram
  own bot or bridge, the Desktop pane key, a merged GitHub pull request). Named approvers by
  default; an approval binds to the note's exact version; unnamed old decisions are listed, never
  counted or dropped. Every decision is re-checked whenever it is read (approver still listed, the
  card's nonce, a Telegram card this install sent).
- **Signed approvals** (servers): the box can verify an approval but never make one. A signer off
  the box (an n8n workflow template that needs no n8n server setting: its values sit in one Signer
  config node and it signs with WebCrypto; or a reference signer on the owner's computer, in `signer/`)
  posts cards with its own Telegram bot, checks its own approver list and signs each decision with an
  Ed25519 key the box never holds; the box pulls and verifies. With `approvals.signing.required`
  (default on a server once a public key is set), unsigned rows, taps, chat and pane decisions are
  listed as not in force. GitHub pull requests are read straight from the GitHub API (no `gh`).
  `signer/keygen.mjs` makes the keys; `references/signed-approvals.md` has the installer's team's
  steps (they set the signer up per client). Owner settings and vouched import lists are approved
  like a note (`fewzhun config propose`; the question box locally, the signer on a server): nobody
  types a command. `fewzhun approvals retire <id>` sends a rule in force as a card ("Retire rule
  <id>?" at the signer); a Reject retires it, from the rule files and from curated search. The CLI
  refuses to run with a Node preload (`NODE_OPTIONS` `--require`/`--import`/`--loader`/`-r`,
  `NODE_PATH`), and the systemd units clear both.
- **Guard, narrowed**: with signed approvals it protects only Fewzhun's own state, config, code
  (`core`, `adapters`, `hooks`, `bin`, `lib`, `signer`), generated rule files and token files, never
  ordinary work; an unsigned install keeps stricter checks. Fewzhun's CLI runs only in the skills'
  shapes (no `env`/`VAR=` prefix, pinned program paths). A config typo no longer blocks other work.
  Tested on a corpus of real agent commands.
- **Promote with supersede**: only through an explicit `supersedes: <id>`; the old note is stamped
  and moved to `_archive/` in the same commit. Never pushes.
- **Rules generator**: approved rule notes into Claude rules files, one Markdown rules file, or a
  JSON rule list keyed by a chosen field, each with a GENERATED notice, a manifest and an optional
  write-through command; `references/precedence.md` holds the one precedence text. Each run rewrites
  every output to exactly the rules in force (the last good files stay only while the signer or key
  cannot be read); the manifest records each file's note versions and signatures, and `fewzhun
  check` flags a file that does not match them. Generated files are never hand-edited: a listed file
  changed by hand is drift, rewritten to the rules in force after a backup and reported (`rules`
  exits 1, the loop alerts); `--force` is gone. An output's `where` (tags and frontmatter fields)
  holds only the matching rules, for example a `.claude/rules/hard-rules.md`.
- **Search options**: `--tags a,b` (term ids, all on the note; also `tags=` over HTTP), `--brief`
  (one line per hit: id, title, cited line) and a lookup log (`--run <id>` or `FEWZHUN_RUN_ID`:
  `{ts, run, tags, query, ids}` appended to `<work>/lookups/<id>.jsonl`, for hooks).
- **Related-notes walk** (`core/walk.mjs`, config `search.walk`): over a spoke's graphify
  `graph.json`, merged after the first limit-2 search hits. **Walk not measured, ships OFF**: the
  frozen question set was not run in this release; no graph leaves search byte for byte the same.
- **Import**: an existing notes folder or JSON rule list, dry run by default, named vouching, undo.
- **Signed local session start** (`hooks/session-rules.mjs`): a signed local install has no loop, so
  session start rewrites its generated rule files to the rules in force (quiet, never blocks).
- **Jev (optional)**: four typed questions in shadow mode only; nothing acts on an answer. Config
  `jev.offer` (default false) keeps the client-facing setup ask off in this release. A type or spoke
  already fixed by a flag or a mapping (the note's own type, its folder, a registry, a content
  spoke) is never asked, so no note text is sent for it; a content spoke adds `distill` and
  `source` to the type question.
- **Skills**: `fewzhun-setup`, `fewzhun-build-spoke`, `fewzhun-approve`, `fewzhun-import`,
  `fewzhun-use`, `fewzhun-check`, each with the failure report.
- **References**: `server-install.md`, `server-check.md`, `approvals.md`, `signed-approvals.md`,
  `precedence.md`, `shared-format.md` (with `rule-outputs.md` and `build-and-content.md`), `desktop-field-map.md`; `agent-wiring.md` now covers the rule
  files and the precedence line.

### Changed
- The CLI is `fewzhun` (`fewzhun-box` still forwards to it). Server config `/etc/fewzhun/brain.json`;
  a 0.1.0 server's `/etc/fewzhun-box/brain.json` is still read. systemd units are `fewzhun-*`.
- Server search, read and sync run on `core/`; a curated spoke shows only approved notes, a log
  spoke everything except drafts, conflicts and replaced notes.
- A server draft counts only on a named approval of its exact version; `promote --ids/--by` is gone.
- Chat approval is local only, and must answer the exact question this install asked. A Telegram
  bridge reads a new taps file from its top.
- The three `fewzhun-box-*` skills are replaced by the six above.
- graphify stays pinned at 0.9.112 (the server's nightly graph); the walk reads any `graph.json`
  that version or a desktop's own graphify (0.9.43) writes.
- A missing `done_test` setting now fails the done-test; a public `bind` address is refused; a
  spoke's own `readers` are served by the search service; `label terms` adds staged words to the word
  list on the owner's yes; a local config without `install_id` gets one on the first run (its
  approvals move with it).

- Fix round E (re-check 5): the guard, an accident brake (not a wall against the same user), denies
  `sudo` with `-E`, `--preserve-env`, `env` or `VAR=` for any program and `sudo` with `xargs` /
  `find -exec` carrying the CLI, a variable or the input; any shell command naming `settings.json` or
  `settings.local.json` that is not a plain read; a settings Write or Edit that changes any `env`
  key; writes to the no-config lookup log `~/.config/revxl/fewzhun/lookups/`. Known limits are listed
  in `references/signed-approvals.md`. The walk says `no_graph` when there is no graph; macOS honours
  `XDG_DATA_HOME`; CI runs Node 20 and 22.
- Fix round E2: the settings rule applies only when the command also names `.claude` (or the bare
  name from a `.claude` folder); `git add`/`diff`/`log`/`status`/`show`/`blame`/`commit` and another
  folder's `settings.json` (`.vscode`) pass; `find -exec ... \;` no longer reads `\;` as a path.

- Fix round F (re-check 6): a command naming the CLI passes only in the skills' exact shapes; under any
  other program (`env`, `doas`, `su -c`, `setsid`, `xargs`, an unknown wrapper), next to `NODE_OPTIONS` /
  `NODE_PATH` text, or under `sudo` with a shell string building the program at run time it is denied.
  Settings writes are judged by their target (reads, diffs and copies out of `.claude/settings*.json`
  pass); `allowManagedHooksOnly` and writes to `managed-settings.json` / `managed-settings.d` are denied;
  with no install the no-config lookup log and reader token stay guarded. `references/approvals.md` lists
  exactly what the guard denies and its known limits.
- Fix round F2 (re-check 7): a command naming the CLI anywhere, a quoted string too (`flock -c`, `script -c`,
  `watch`, `tmux`, `at`), passes only as a skill shape or under a program that only reads text.
- Fix round G (re-check 8): the CLI counts only in command position (`docker logs fewzhun` is text); `git -c` exec keys, `man -P` and a pipe into a shell or interpreter make a text-only program run it; a variable set anywhere in the command is denied.
### Removed
- `lib/notes.mjs`, `lib/engine.mjs`, `py/promote.py`, `py/scan.py` (now in `core/`).

## 0.1.0 - 2026-11-17

First release. A private notes brain for a client's own headless Linux server, built from a search
service proven live on a client server and generalized: every client-specific value now lives in one
config file, `/etc/fewzhun-box/brain.json` (see `config/CONFIG.md`).

### Added
- **Search service** (Node 20+, no packages of its own): one warm search engine per spoke
  (obsidian-hybrid-search 0.12.7, pinned with its lockfile), results from several spokes merged by
  rank, read-only `GET` endpoints for search, read, the reader's own access and health. Active notes
  only (`status: active`, no `superseded_by`); `AGENTS.md` and `README.md` are never returned. Age
  lowers rank only in spokes set to decay, or for notes marked `sot_policy: decay` outside a
  `"never"` spoke.
- **Per-reader tokens** stored as sha256 fingerprints, compared in constant time, revocable at once.
  A spoke a token may not read and one that doesn't exist get the same answer. Tokens are never logged.
- **Sync** (off by default): fast-forward pulls with a read-only deploy key, active copies per spoke,
  reindex only for spokes that changed, engine environment scrubbed.
- **Nightly link graph** with graphify 0.9.112 in its own venv, one graph per spoke, cached so
  unchanged notes cost no model calls, published only when complete; a failed night keeps the old graph.
- **Read-only web page** with a strict security header; each spoke's graph only for a token allowed it.
- **Nightly draft notes** (off by default): masked sources, one no-tools model run, a threat scan and
  a secret-path gate that block bad drafts, staging for approval through the client's own bot
  (`fewzhun-box harvest decide`), and `fewzhun-box promote` into the client's own clone, never pushed.
- **Login guard** for every model call: idle and busy checks, at least 60 minutes left on the Claude
  login, no tools, a hard time cap, and a status file on any refusal.
- **Installer** (`bin/install.sh`): dry run by default, safe to re-run, refuses to take over another
  brain search service, checks memory, locked-down systemd services, named pause points for the
  owner-only steps, and a done-test (`bin/done-test.sh`) that checks both directions.
- **Skills**: `fewzhun-box-setup`, `fewzhun-box-check`, `fewzhun-box-use`, each with the standard
  failure report (`scripts/report_to_joe.py`).
- **References**: `references/agent-wiring.md` (a bot over HTTP) and `references/promotion.md`.
