# Shared format

The shapes `core/` reads and writes: the format contract for anything that reads or writes Fewzhun's notes, approvals, rule files or logs. Fewzhun is its own plugin; workspace-superengine's skills call Fewzhun (its command line) when it is installed, and never carry a copy of `core/`.

core sha256: `da693ce018d8747b12d90f19e0b38298f7a5efee02bedb0ca59c682caf52661e`

`node scripts/core-sha.mjs` computes it: every file under `core/`, sorted by its posix path, hashed as `path NUL content NUL`, with CRLF turned into LF first. `--write` puts the value above; `--check` (and a test) fails when `core/` changed and this line did not, so a change to the code behind these shapes always shows here.

## Note fields

Frontmatter, one `key: value` per line. A value that could be misread is JSON-quoted; an object, or a list holding objects, is one line of JSON. New fields go in this order, every other field after them: `id, type, title, status, sot_policy, source_date, tags, aliases, supersedes, superseded_by` (`core/notes.mjs` FM_ORDER).

| field | meaning |
|---|---|
| `id` | stable id (see Ids) |
| `type` | one of the install's types; default list: rule, fact, process, system, decision, lesson, daily, person, summary, note, tip (config `types` changes it) |
| `title` | the subject; a rename keeps the id |
| `status` | `active`, `draft`, `conflict` or `superseded`; every note Fewzhun writes carries one explicitly |
| `sot_policy` | `strict` (never fades), `blended`, `decay` (fades even in a curated spoke) |
| `source_date` | `YYYY-MM-DD`; the date that fades a note (then `published`, `date_created`, `captured_at`, `date`; file times are never used) |
| `tags` | canonical term ids only (see Tags) |
| `tag_candidates` | words that were tags but are not terms yet (kept, never dropped); one seen in 2+ notes is offered as a term card (`label candidates`) |
| `aliases` | other names; an old title or an old invalid id goes here |
| `supersedes` | the ONE note id this note replaces (supersede happens only through it) |
| `superseded_by` | set on the retired note, with `status: superseded`; it moves to `_archive/<its path>` (config `archive: "in_place"` keeps it) |
| `supersedes_spoke_ok` | `true` lets `supersedes` name a note in another spoke |
| `applies_to`, `sources`, `last_verified`, `confidence` | needed by the note check at promote. `sources` are refs `<kind>:<id>@<date>`; `confidence` is `low`, `medium`, `high` or a number from 0 to 1 |
| `related` | `[[links]]` (a label batch adds them; import maps a v1 `wiki_articles` here) |
| `original_type` | the type a note had before import mapped it |
| `enforce` | import reads `enforce: false` as "needs an approval" |
| `vouched_by` | written by the importer on vouched notes only: the vouching person's name. Search hides the note until some version of its id has an approval in force |
| `topic` | import reads it as a tag when it names a term, else as a tag candidate; in a content spoke it is the id source (see `build-and-content.md`) |
| a rule key (e.g. `rule_id`) and any registry fields | kept as written; the json rules output rebuilds the registry from them |

## Show rule, per spoke

A spoke's `policy` is set in config. With none, a spoke whose folders are all daily or summary folders is `log`; on a local install with no rule outputs, so is a spoke with a folder that is not a type folder; any other is `curated` (`core/config.mjs` `defaultPolicy`).

| the note | curated shows it | log shows it |
|---|---|---|
| `status: active` | yes | yes |
| no status | no | yes |
| any other status (e.g. `current`) | no | yes |
| `status: draft` | no | no |
| `status: conflict` | no | no |
| `status: superseded` | no | no |
| `superseded_by` set, any status | no | no |
| under a `private/` folder | never searched, never sent to a model | same |

Never notes: `AGENTS.md` and `README.md` at any depth. `<private>...</private>` text is replaced by `[private part removed]` before anything reaches a model, the search mirror, a card or a generated rule file. Cloud-only files (OneDrive and the like) are never opened.

Files an import left out: `import --apply` writes `<work folder>/import-out/<spoke>.json` = `{ v: 1, spoke, out: { "<vault path>": "<reason>" } }` (`core/engine.mjs` `outListFile`). The Out (by rule) and Needs your call groups go on it. The search mirror (`syncMirror`) and search hide those files; taking a file in with `--in` takes it off the list. A note that is searchable now is never put on the list unless the owner names it with `--out` (the card then says "was searchable, will be hidden"). An import that changes the list keeps `out-list.json` = `{ v: 1, spoke, before, after }` in its undo snapshot (`<work folder>/import-undo/<snapshot>/`; `before` is `null` when there was no list), so `import --undo` puts the list back as it was.

Fading (one formula, `core/notes.mjs` recency): weight = 0.5 + 0.5 x max(0, 1 - age/365); undated 0.75. A note fades when its spoke has `decay: true`, or it says `sot_policy: decay`, or its spoke is a log spoke with no `decay` setting. `sot_policy: strict` and `decay: "never"` never fade.

## Ids

Lowercase letters, digits and single hyphens, at most 60 (`^[a-z0-9]+(?:-[a-z0-9]+)*$`). Made once from the title. Unique per install, archived ids included, and never reused: a clash gets `-2`, `-3`. A rename keeps the id; the old title joins `aliases`.

## Tags and terms

One vocabulary per install: `{ "version": 1, "terms": [{ "id", "term", "aliases": [], "category", "definition"?, "source"? }] }` in config `terms_file`, else `<workspace>/.claude/revxl/fewzhun-terms.json` (local) or `<root>/terms.json` (server). A note's `tags` are term ids only; anything else goes to `tag_candidates`. Matching is whole-token only, and `_` and `-` are part of a word (`hook` never matches inside `hook_contrarian` or `hook-contrarian`). A line that names a term gets inline labels at its start, stacked with no space, `[a][b] ...`, after any indent, quote or list marker (a spaced stack `[a] [b]` is read too); labels are never doubled. Never labelled: headings, code, and the `## Relations` and `## Coined ids` blocks; spoke setting `label.sections` (a content spoke's default: Claims, Numbers & benchmarks, Tactics, Steps) limits labels to lines under those headings (a combined heading such as `## Tactics / Steps` counts when any part is listed).

`fewzhun label canon <canon.json> [--merges <file>] [--definitions <file>] [--apply]` turns a v1 canon into term cards: `id` = the canon id, `term` = the id with `_` as spaces, `aliases` = the `drift_merges`, `lexical_rollups` and `relation_folds` keys whose target is in the canon, `definition` and `source` from the definitions file. A card or alias that clashes with the vocabulary is listed and left out.

A note gets at most 8 tags from the vocabulary (`core/terms.mjs` `MAX_TAGS`): its own tags first, never dropped, then the terms found most often. A term is staged when it is in 3 files (`core/label.mjs` `MIN_FILES`); only `same_as`, `alias_of` and spelling variants fold, and a staged merge is applied only when the owner names it (`label terms --merge`).

## Approvals row

One append-only log, `<work folder>/approvals/approvals.jsonl` (local: Fewzhun's folder in local app data, `<data>/revxl/fewzhun-superengine/workspaces/id-<install_id>/`, or `<workspace slug>/` for a config without an `install_id`; server: `<root>`):

`{ "v": 1, "id", "sha", "spoke", "decision": "approve"|"reject", "channel": "telegram"|"pane"|"chat"|"github", "approver_id", "approver_name", "at", "receipt", "nonce"? }` (`nonce`: the answered card's, when there was one)

`sha` = sha256 of the note text with LF line endings and no BOM. A decision binds to that id AND that sha. Rows without an approver id never count (`approvals legacy` lists them). `import` adds rows with `channel` and `approver_id` `import:vouched`, the vouching person as `approver_name` and `{ list, sha256 }` of the vouched list as the receipt. Open requests: `approvals/pending/<nonce>.json`. Pane keys: `approvals/pane-keys/registered/<session>.sha256` (approved with `approvals add-pane`, used press after press) and `approvals/pane-keys/<session>.sha256` (the older single-use file). Telegram cards sent: `approvals/state/telegram-sent.jsonl`, `{ nonce, chat_id, message_id, via: "bot"|"bridge", at }`, the first row per nonce counts. The last `approvals verify`: `approvals/state/verify.json`. A row counts only while it passes the re-check at read time (`rowProblem`): approver still listed, the card's `nonce` on Telegram, chat and pane rows, and for Telegram a sent card with that nonce and message id. GitHub rows keep `verified_at` and a receipt `{ repo, pr, merge_commit }`.

## Signed approval statement

With `approvals.signing.required`, only these count (merges too, signed by the signer). Cache: `approvals/signed.jsonl`, `{ stmt, sig }` per line, verified on every read; pull state `approvals/state/signer.json`.

`stmt` = exactly `{ "v": 1, "kind": "note"|"config_change"|"vouch"|"build"|"guard_override", "install", "note_id", "note_sha", "decision": "approve"|"reject", "approver_id", "approver_name", "channel", "nonce", "card_id", "issued_at", "epoch", "seq" }`, strings but `v` and `seq` (from 1); any other field refuses it. Signed bytes: `canonical(stmt)` = `JSON.stringify` with keys sorted, UTF-8 (`core/signed.mjs`). `sig` = base64 Ed25519. A public key is `{ "id", "ed25519_public_key_b64" }` (raw 32 bytes, base64). It counts when a listed key verifies it for this `install`. `note_sha` is computed by the signer from the full text sent. `config_change` / `vouch` / `build` / `guard_override`: an owner item (`approvals/owner/<id>.json`) whose text (`ownerItemText`) has that sha. Later wins: epochs by first `issued_at`, then `seq`; a new epoch or a `seq` gap re-reads from the start. Protocol: `signer/README.md`. Signing lives only in `signer/`.

## Build approval, content spoke

In `references/build-and-content.md`.

## Drafts

- Local: a `status: draft` note in the workspace is the queue. `fewzhun draft` writes `<folder for its type>/<id>.md` when that is inside the spoke, else `<the spoke's first folder>/<id>.md`.
- Server: the nightly harvest stages `<root>/staging/YYYY-MM-DD/NN-<id>.md` from `01`; `fewzhun draft` stages from `51`. Staged drafts are only read. A staged draft's spoke is the one whose folders hold `<folder for its type>/<id>.md`.
- Promote: a draft whose type folder lies outside its spoke (an imported brain's own layout) is promoted in place.

## Search floor

A hit with a meaning score (the engine's semantic cosine, `scores.semantic`) is kept only when it shares a word stem with the question or its rephrasings (in its title, body, tags or aliases; two words share a stem when they share a base after one inflection is taken off: -s (not after s), -es after s/x/z/ch/sh, -ies/-ied back to y, -ed (not after e) or -ing, putting back a dropped e or undoing a doubled last letter, each base at least 3 letters; or when the shorter base has 5 or more letters and the longer starts with it, or the shorter has 6 or more letters, ends in e or y and the longer starts with it less that letter; or, since 0.2.5, when they share a base once a common ending is taken off as well: -ment, -ings, -age, -ation, -ature, -ly, -er or -al, except words that only look like that, listed in `relatedWords` (core/search.mjs); plan ~ plans/planned/planning, deliver ~ delivery, cancel ~ cancellation, reserve ~ reservation, pay ~ payment, store ~ storage, plan !~ plants, corn !~ corner; until 0.2.4 it was a 4-letter prefix match, FEWZHUN-109) and either reaches config `search.floor` or shares two of the question's words; a hit with no meaning score (keyword or title only) is kept when it shares a word stem, and `null` turns every check off. Default `0.85`, re-calibrated 2026-12-12 for 0.2.3's scoring (each rephrasing searched on its own, a note keeps its best meaning score) on `tests/fixtures/floor-set.json` (8 shop notes, 8 on-topic and 8 unrelated questions, each with two rephrasings; the 2026-12-01 set survived only as prose and was rebuilt): on-topic notes scored 0.879 to 0.945, unrelated questions at most 0.821, so 0.85 sits mid-gap. Under 0.2.2's merged scoring the same set gave on-topic from 0.849 and unrelated up to 0.819; single questions alone gave on-topic from 0.779 and unrelated up to 0.821 (no gap). Earlier history: 0.82 was set 2026-12-01 on the first set (single questions 0.814 vs 0.832). The stem check was added 2026-12-04: the 0.2.1 client walk's "what should I do before polishing" scored 0.828 and 0.855 on two unrelated notes, above every floor that keeps real hits; since 0.2.3 it also applies to hits with no meaning score (a fuzzy title match found notes for a word in no note, FEWZHUN-102). The two-word rule was added 2026-12-08: the meaning score is one cosine for the whole question, so "moss watering, starter feeding, chain lube" scored every note below the floor, keyword matches included. Several queries in one search are each sent to the engine on their own (at most 3: the question and two rephrasings) and merged per note: its highest meaning score and its highest engine score.

## Search options, the lookup log, the graph walk

`tags` (CLI `--tags a,b`, HTTP `tags=a,b`): canonical term ids (`^[a-z0-9][a-z0-9_-]{0,59}$`, else `bad_query`); a note is a hit only when its `tags` (a list, or one comma-separated value) hold every one. `--brief`: one line per hit, `<id> | <title> | L<line> <first cited line>`.

Lookup log (CLI `--run <id>` or env `FEWZHUN_RUN_ID`; id `^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$`): one JSON line per search appended to `<work folder>/lookups/<id>.jsonl` (no readable config: `~/.config/revxl/fewzhun/lookups/<id>.jsonl`): `{ "ts": "<ISO time>", "run", "tags": [...], "query": "<the question>", "ids": ["<note id>", ...] }`.

Graph walk (`core/walk.mjs`, config `search.walk`, default `false`; measured 2026-12-07, it missed its bars and stays off): reads a graphify `graph.json` as plain JSON (`nodes` with `id`, `file_type`, `source_file`; `links` with `source`, `target`, `relation`; top-level `hyperedges` with `nodes`), locally `<work folder>/graphs/<spoke>/graph.json` (only search's walk falls back to the 0.2.1 place, `<workspace>/graphify-out/graph.json`), on a server `<root>/graphs/<spoke>/graph.json`. graphify itself is never run on a search. When it is on, a search keeps places 1 to limit-2, the walk's best two notes (each re-checked like any hit) come next, then the rest; a hit added by the walk carries `walk: { score, depth }` and the answer `walk: { <spoke>: "ok" | "isolated" | "saturated" }`. No graph adds nothing: the answer is byte for byte the same.

## Rule outputs

The rule files, an output's `where`, `write_via` and the manifest: `references/rule-outputs.md` (part of this contract).

## Config

One schema (`core/config.mjs`), found in this order: `FEWZHUN_CONFIG` (then the 0.1.0 `FEWZHUN_BOX_CONFIG`), `<workspace>/.claude/revxl/fewzhun.json` walking up, `/etc/fewzhun/brain.json`, the 0.1.0 `/etc/fewzhun-box/brain.json` (read-only). A path ending in `.claude/revxl/fewzhun.json` is a local workspace's. Settings Claude may change (`fewzhun config set`): `core/config.mjs` `SAFE_KEYS` and `SAFE_JEV`; any other change is owner-only (`ownerView` differs): an approved `config propose` card, or the first config once: `setup --init --approvals`, or `spoke create --init --approvals` (`core/spoke.mjs` `initConfig`; `setSpoke` never creates a config).

## Desktop field map

The desktop plugin's fields next to core's: `references/desktop-field-map.md`.

## WSSE contract

What workspace-superengine (WSSE) relies on, each with the first Fewzhun version that has it. WSSE hides a part whose item this install lacks.

| Item | Linear | Minimum |
|---|---|---|
| A command that never runs the CLI may name its path | FEWZHUN-91 | 0.2.2 |
| WSSE's CLI shapes, locked by tests | FEWZHUN-92 | 0.2.2 |
| `cli.json` | FEWZHUN-95 | 0.2.2 |
| `cli.json` `terms` (each install's terms file) | A3 Q20 | 0.2.3 |
| Pane approvals listing (`approvals open --channel pane`), builds pressed from the pane | FEWZHUN-93 | 0.2.3 |
| `approvals add-pane` (absorbs FEWZHUN-94) | FEWZHUN-112 | 0.2.4 |
| Local harvest (`harvest local`) | FEWZHUN-96 | 0.2.3 |
| Graph page (`graph view --open --json`) | item 7 | 0.2.2 (`--json`: 0.2.3) |

- **Naming the CLI (91).** `git grep`, `grep`, `rg`, `ls`, `cat`, `type`, `Get-Content`, `Select-String` and `findstr` pass when they only name `cli/fewzhun.mjs` or a `revxl` folder, as long as they would pass without that name. Under `guard.mode: strict`, still denied: `python -c` and other inline code; on an install without signed approvals, a shell read naming the work folder or the plugin's code (use Read, Grep, Glob).
- **Shapes (92),** always `node "<cli>"` with `cli` from `cli.json`: `search "<q>" [--spokes s] [--limit N] --brief|--json`; `approvals pending --json`; `check --json`; `draft --spoke s --type t --title "..." --source wsse:<id>@<date>` with the body on stdin (a pipe or a heredoc); `draft --build --spoke s --plan "..."`. `draft --check` is not a WSSE gate. Tests: `tests/node/wsse-contract.test.mjs`.
- **`cli.json` (95):** `<data folder>/cli.json` (Windows `%LOCALAPPDATA%\revxl\fewzhun-superengine\`, else `$XDG_DATA_HOME` or the OS default), rewritten at every session start, set up or not, by `hooks/cli-pointer.mjs` (temporary file, then rename; silent but for the one-time guard notice after an update from 0.2.2; exit 0): `{"cli": "<absolute path to cli/fewzhun.mjs>", "version": "<plugin.json version>", "written_at": "<ISO UTC>"}`. One per user: after an update an older session's guard knows only its own root, so it denies the new path. It may be missing: a Fewzhun older than 0.2.2, no session started since the install, or a data folder inside a synced folder (the hook then writes nothing). From 0.2.3 it also carries `"terms": { "<workspace folder>": "<absolute path of that install's vocabulary file>" }` (config `terms_file`, else `<workspace>/.claude/revxl/fewzhun-terms.json`; the file need not exist): each session start adds or updates its own workspace's entry when it has a local config and keeps the others. WSSE looks its workspace up there instead of guessing the default path.
- **Pointer lines (A3 Q21).** Fewzhun's SessionStart line (`hooks/brain-context.mjs`) already points the model at the `fewzhun-use` skill. WSSE's line only adds the matched term ("Fewzhun may know: X") and never repeats the skill pointer.
- **Graph (item 7).** No graph file is kept up to date for WSSE. `graph view [spoke] [--open] --json` (local installs only) renders `<data folder>/viewer/<install folder>/all-spokes.html` (or `<spoke>.html`) on demand and opens it itself with `--open`: `{ "ok": true, "file", "opened", "notes", "links", "missing": [<spokes with no graph>] }`, exit 0; no graph for any spoke: `{ "ok": false, "missing" }`, exit 1; refused (a server, an unknown spoke) exit 2; not set up or not writable exit 3. Before 0.2.3 `--json` printed text, so read only the exit code from a 0.2.2 install. Pages run 3 to 33 MB and are rendered fresh every time (seconds).
- **Pane listing (93).** `approvals open --channel pane --json` is the pane's one listing call. It writes (it opens requests), so it is separate from `approvals pending`; refused (exit 2) when signed approvals are required. It returns:

| field | meaning |
|---|---|
| `items` | every open item, drafts first, then owner items: `{ kind, id, sha, nonce, spoke, title, what, why }`. `kind` `note` (a draft; plus `replaces`: the id it supersedes or null, and `path`), `build` (plus `notes`: how many), `config_change`, `vouch` (plus `notes` for a vouch), `guard_override` or, from 0.2.4, `pane_approver`. `what` = what changes: a note's body; an owner item's whole card text (for a build: the plan, every note id and a sample). `why` = a note's `sources` joined (e.g. `wsse:9f3c2a1b@2026-12-08`), a build's plan, `vouched for by <name>`, or one plain line for the other kinds. `<private>` parts are removed from a note's `title` and `what`; an owner item is listed whole (0.2.5), with each `<` in a value written `\u003c`. A draft on an open build is listed once, as the build |
| `nonce` | what a press sends. Only `note`, `build` (and from 0.2.3's guard work `guard_override`) carry one; `config_change`, `vouch` and `pane_approver` have `null`: they are answered in the chat (or at the signer), never in the pane |
| `approved_suggestions` | always `[]` (the `suggestion` kind is not built yet) |
| `pane_can_approve` | whether this computer's signed-in user passes the approver check for channel `pane` (listed in `approvals.approvers` with channel `pane`, or `approvals.allow_any`; and `approvals.channels` empty or holding `pane`) |
| `pane_keys_dir` | absolute folder where the pane writes `<session>.sha256` before a press |
| `session_rule` | the regular expression a session id (the key file's name) must match |

Nonces: one live nonce per item version. Listing again, `approvals send --channel pane` and two listings at once (one lock) all return the same nonce; a new version of a draft (new sha) gets a new nonce and the old request is closed; a decided item's requests are closed, and a press on any nonce of a decided item records nothing (`ok: false`). Requests have no expiry. Listing makes no search, model or Jev call (no row in `jev-shadow.jsonl`).

A press: the pane writes sha256 of a fresh single-use key to `<pane_keys_dir>/<session>.sha256`, then runs, as its own child process (never through Claude's tools; the guard refuses it to Claude), the `approvals` subcommand `decide <nonce> approve|reject --session <session> --json` with the key on stdin. Output: `{ "ok": true, "kind": "note"|"build", "id", "decision", "row" }` (a build adds `notes`: its note count); a refusal `{ "ok": false, "reason" }`, exit 1. A note's decision is one row, channel `pane`. A build approved from the pane records one approve row per note version on it, channel `pane`, and closes the build; a build rejected from the pane closes it and every note on it waits to be asked one by one. Off when signed approvals are required.
- **Local harvest (96).** `harvest local [--json]` (local installs; the server's `harvest <args>` is unchanged). It reads the summaries from disk itself; no summary text is ever in a command, on stdin or in a heredoc. It asks nothing, reads no input and ends by itself, so a program may start it in the background. From 0.2.5 it makes yes/no checks with Claude (below), on the person's own plan. `--ask-model` (0.2.3, 0.2.4) is still taken and changes nothing.
  - Switched on by owner-only config `harvest.spoke`: a `curated` spoke (any other is refused: `ok: false`, nothing created). Optional owner-only `harvest.cutoff` (`YYYY-MM-DD`: summaries dated earlier are left alone; unset = the first run reads every summary (the scan pass below) and later runs read from 30 days before that first run's day, so old history is never backfilled run after run; any other value stops the run with a reason) and `harvest.max_items` (lessons drafted per run, so at most this many on one card; default 50). There is no add-harvest call yet: set it with `config propose harvest '{"spoke": "<name>"}'`.
  - Fences, failing closed: `<workspace>/.claude/workspace.yml` must exist with a top-level `layout:` integer of 2 or more; `privacy.feed_fewzhun` (block or flow style) must be absent or `true` after removing a trailing `# comment` and quotes; anything else (`false`, `no`, `False`, `"false"`, empty, a `privacy:` line that is neither a block nor `{...}`) skips with one line. No config, no `harvest.spoke` or a fence: exit 0, one line (`reason`), nothing created.
  - What it reads: the summary format below. Candidates are the top-level `- ` bullets of `## Decisions`, `## Findings`, `## Fixes` and `## Troubleshooting`, except `- none`, `closes:` and `retracts:` lines. `[rule]` and `[lasting]` (any case) are read in Decisions and Findings only and removed from the note text. A line that ends in `(unconfirmed)` (0.2.5) waits: it is not drafted and not taken, only counted (`unconfirmed`); once the mark is gone, with the line as it was or corrected, the next run takes it, however old its session is. Item key: `<id8>-<date>-<first 12 hex of sha256 of the item text>` (lowercased, a leading `Decision:`/`Finding:`/`Fix:` label and every non-letter, non-digit run ignored), so appends and edits to other items leave it alone; a reworded item is a new item.
  - One lesson, one draft (0.2.5). Two lines are the same lesson when they are the same line word for word (case, spacing and the end mark aside), or when the engine's meaning score `scores.semantic` is at or above `SAME_LESSON` (0.88, measured 12.23.26; the harvest's own number, not `search.floor`) **and** Sonnet answers yes (core `claudeRun`, the subscription, no tools). No score is a yes on its own, and a lower score is not asked about. Every new line is compared with every line the harvest has seen, from an index of its own (`<work folder>/mirror/.lessons/`, reindexed once per run with this run's lines in it), in one engine session. Checks run up to 6 at a time and at most 300 in a run (`checks`), the likeliest pairs first. A failed or unclear check is neither a yes nor a no (`model_errors`): nothing is merged, the lines it is about wait for a later run (`left`), and the scan pass below stays open. Hand-marked lines join the same way; a `[rule]` line never joins a lesson whose note is no rule.
  - The 2-session gate (Fewzhun's only): a lesson is drafted only when it shows up in 2 or more distinct `top_session_id`s (a summary without one counts as its own `session_id`, so a side session counts as its top). A lesson with a `[rule]` or `[lasting]` line skips the gate. A lesson is drafted once, never again; later copies join its note (`joined`), also when the owner rejected it. What is drafted is its newest wording, with that session's day as `source_date`; when the note check blocks that wording, the next newest is tried. Note types: `rule` when one of its lines is a `[rule]`, else Decisions = `decision`, Findings, Fixes and Troubleshooting = `lesson`; the title is the line's first 80 characters; `sources` = one `wsse:<id8>@<date>` per summary the lesson came from, oldest first; frontmatter `related` = the same summaries as wikilinks, `[[<YYYY-MM-DD>-<id8>]]` (the summary's file name; 0.2.4, FEWZHUN-107), and nothing else is written about them: no index note; frontmatter `harvest_key` = the item key of the wording drafted.
  - A line that already has a note from the same summary is not drafted again (0.2.5), in any spoke and whatever became of the note, rejected included: a note with this line's `harvest_key`, or one with `wsse:<id8>@<date>` in its `sources` that holds the line's text or has a title that is the line's start (what `draft --source wsse:<id8>@<date>` makes).
  - The scan pass (0.2.4, FEWZHUN-107): the first run (a ledger with no `scan` entry) reads the whole history once (from `harvest.cutoff` when one is set) and drafts the strongest lessons first, at most `harvest.max_items`. A lesson's strength is the number of distinct top sessions it shows up in; one with a `[rule]` or `[lasting]` line counts as 2 or more; equal strength keeps newest first. Every later run drafts the newest lessons first. The scan is used up only by a run that read at least one lesson and left no line waiting for a check (0.2.5). Strong lessons over the cap are counted in `scan.dropped` and `over`: those in a session from the later runs' start day on come with the next run (`over.next`); older ones (`over.old`) stay in the ledger, and are drafted when a new session says them again, or when the owner sets an earlier `harvest.cutoff`.
  - What one run creates, nothing else: the drafts, and ONE `build` owner item covering exactly this run's plain drafts (never other drafts waiting in the spoke), the strongest lessons first in its list and its sample; its plan says how many strong lessons did not fit. Rule drafts and anything the build split flags (core/draft.mjs `buildSplit`) stay pending one by one. Nothing is asked in a chat; every item is approvable from the pane (93) or the approve skill. A wording the note checks block is not written and not tried again; when every wording of a lesson is blocked, each key and reason is in `blocked_items`, and a clean wording in a later session is drafted.
  - Remembers: `<work folder>/harvest/ledger.json` (`items`: key -> `{ state: seen|drafted|blocked, lesson, top, id?, reason? }`; `lessons`: id -> `{ tops, state: waiting|proposed }`; `scan`: `{ at, day, summaries, items, lessons, dropped }` once the scan pass is used up; `answers`: checks already paid for about lines that still wait; `unconfirmed`: the summaries with a line that waits to be confirmed), saved at the end of a run (`answers` also while it asks). A rerun creates nothing; a run that failed or was stopped takes no line, and its drafts (found again by `harvest_key`) are taken, not written twice. One run at a time: the lock names its process, and a lock whose process is gone, or whose process number belongs to another program by now, does not hold up the next run (0.2.5).
  - Status: every run writes `<work folder>/status/harvest.json` and prints it with `--json`: `{ ok, ts, last_run, created, blocked, denied (always 0: the guard never sees summary text), skipped (files that look like session summaries but can't be read as one, `session-summary-*.md` included), held (lessons waiting for a second top session), left (lines a later run will take), build (the owner item id or null), drafts, blocked_items, asked, model_errors (checks that failed), scan (null, or on the scan pass { summaries, items, lessons, dropped }: summaries read, lines found, strong lessons, strong lessons that did not fit under the cap), reason }`. New in 0.2.5: `checks` (yes/no checks made with Claude); `lines` `{ read, drafted, joined, held, blocked, left, old }`, where every line read is counted once and the ways add up to `read` (`old`: over the cap, and only in sessions older than later runs look back); `joined` `{ <note id>: <lines> }`; `over` `{ next, old }`; `unconfirmed` (lines that wait to be confirmed; not in `lines`; a line can wait for good, so this is never an error). `reason` can be set on an `ok: true` run: nothing readable yet, or Claude could not be reached. `check --json` adds `harvest: { set_up, spoke, last_run, ok }`.
  - Not built yet (contract v6 item 6): the `suggestion` kind and `suggestions ack`, `lessons check` (with `--peek`), the add-harvest call, retire items for `retracts:` lines, build expiry after 14 days, ending each run with `loop`, the `already_rule` match on existing rule notes, and Haiku's pick-one classifier (rule, lasting fact, workspace skill, global skill, nothing). The offer to run it on a schedule stays hidden until a probe shows a Claude scheduled task runs this command without a permission box.

**The session summary format the harvest reads** (owned by WSSE: its `docs/session-summary-format.md`). Files `<YYYY-MM-DD>-<id8>.md` in `<workspace>/sessions/` and `sessions/archive/` (a name in both counts once, from `sessions/`; other names such as `kickoff-*` are not read). YAML frontmatter: `format: 1` (any other value or none: skipped and counted), `session_id`, `top_session_id`, `status` (only `closed` is harvested; `in-progress` waits), plus `title`, `updated`, `transcript`, `plugin_version`, `written_by` (not read). The body has seven `## ` sections in this order: Decisions, Findings, Fixes, Troubleshooting, Changes, Tools used, Open items; one item per top-level `- ` line (indented lines are not read; `- none` when empty).
- **Adding the pane as an approver (112; 0.2.4).** `approvals add-pane --session <id> [--name <shown name>] --json`, with sha256 (64 hex characters) of a key the pane made and keeps on stdin, run from the workspace folder (elsewhere: exit 3, no config). The caller writes nothing in Fewzhun's data folder and reads no config. `<id>` is any label matching `session_rule`; one that stays the same across restarts (with the key kept in the pane's own storage) is asked once. Not registered yet: `{ "ok": true, "registered": false, "user", "session", "session_rule", "key_fp", "change", "sha", "nonce", "show", "ask" }`, exit 0: ONE owner card (`change`, a `pane_approver` item `pane-<12 hex>`). Claude shows `show` and asks exactly `ask` with the question box; the owner's Approve adds `{ "channel": "pane", "id": <this computer's user>, "name" }` to `approvals.approvers`, adds `pane` to `approvals.channels` when that list is not empty, and puts the key's sha256 on record for the session. Calling again with the same session and key returns the same card and question. Registered: `{ "ok": true, "registered": true, "user", "session", "session_rule", "key_fp" }`, exit 0. From then on a press is only `approvals decide <nonce> approve|reject --session <id> --json` with the key on stdin, press after press (no key file to write; a 0.2.3 pane's single-use key file in `pane_keys_dir` still works, and one left over does not block an approved key, 0.2.5). The permission does not run out, and the card says so: it holds until the pane approver is taken off `approvals.approvers`, and then what was approved in the pane stops counting too. Reject adds nothing and leaves a key approved before working. A new key for a session is a new card; the old key stays on record until the owner approves the new one. With two cards of one session waiting, the key asked last is the one that stays, whichever is approved first (0.2.5). Errors: `{ "ok": false, "reason" }`, exit 1, when the person at this computer cannot answer the card: they are not a `chat` approver, and someone on the list can answer in Telegram. When nobody can answer (no approver at all, FEWZHUN-105, or, from 0.2.5, people on the list but none who can answer from this computer, as after a move to a new one) the person here may answer it: the card says who may approve now, and the Approve also adds `{ "channel": "chat", "id": <this computer's user>, "name" }` and turns the chat on, so they can answer later cards in the chat. Nobody is taken off the list; `{ "ok": false, "error", "exit": 2 }` for a missing or bad `--session`, stdin that is not a sha256, a server, or signed approvals (the pane is off there); exit 3 without a config. The card is listed by `approvals open --channel pane` as kind `pane_approver` with `nonce: null` (it is answered in the chat, never in the pane). Only the pane's own child process runs `add-pane`: the guard refuses it to Claude's tools in both modes, and that block can never be allowed once (a key Claude registered would look like the pane's). The pane then hands Claude `show` and `ask`, or just the card's id: Claude asks a waiting card with `approvals send --channel chat --id <change>` (`approvals pending` lists it).

**`--json` fields WSSE reads** (`cli/fewzhun.mjs`; pretty-printed JSON on stdout). Any command stopped with an exit code prints `{ "ok": false, "error", "exit" }` instead (exit 3 = needs setup, for example no config or no search engine).

`search ... --json` (local; through the brain server the answer is the server's `/search` body instead). At most 3 queries (the question and two rephrasings), each its own engine call; more is `bad_query`. The server's `/search` accepts up to 5 `q` values (the 0.2.2 API) and searches the first 3 distinct ones; more than 5 is refused (400). From 0.2.3 a search that ran and matched nothing exits 4 with the normal answer plus `no_hits: true` (exit 0 when a spoke failed; a lookup log that cannot be written is exit 1):

| field | meaning |
|---|---|
| `ok` | `false` only when every spoke failed |
| `hits` | best first; each `{ spoke, id, path, title, type, status, date, score, weight, final_score, stale, lines: [{ line, text }] }`, plus `walk: { score, depth }` on a hit the walk added |
| `spokes` | the spokes searched |
| `failed` | only when a spoke failed: `{ <spoke>: <message> }` |
| `walk` | only when the walk ran: `{ <spoke>: "ok" \| "isolated" \| "saturated" }` |
| `text` | the plain answer |
| `no_hits` | `true` when nothing matched (exit 4; from 0.2.3); absent when there are hits |
| `code`, `error`, `allowed` | a refused search instead: `code` `bad_query` (exit 2) or `not_allowed` (exit 1) |

`approvals pending --json`:

| field | meaning |
|---|---|
| `pending` | drafts with no named decision on their current version: `{ id, sha, spoke, path, title }`, plus `staged: true` on a server's staged draft |
| `owner` | open owner items: `{ id, kind, sha, ... }`; `kind` `config_change` (`key`, `value`, `before`, `base_sha`), `vouch` (`by`, `list_sha`, `notes`) or `build` (`spoke`, `plan`, `notes`, `sample`); also `guard_override` (`tool`, `cwd`, `command`, `danger`) and `pane_approver` (`user`, `name`, `session`, `key_sha`); `notes` = `[{ id, sha, spoke }]`. `card` = the card text version: 3 from 0.2.5 on every item, 2 on a build from 0.2.4, none before; an item keeps the text of its own version, so an approval signed over it still counts. An open item older than 3 whose card holds a `<private>` tag is closed and has to be proposed again |
| `no_id` | draft paths without a valid id |
| `no_spoke` | staged drafts whose type folder is in no spoke |

`check --json`: `{ "ok": <true when the exit code is 0>, "lines": [<the check's lines, as in the text output>], "harvest": { "set_up", "spoke", "last_run", "ok" } }` (`harvest` from 0.2.3); the owner settings lines only with `--details`.
