# Shared format

The shapes `core/` reads and writes: the format contract for anything that reads or writes Fewzhun's notes, approvals, rule files or logs. Fewzhun is its own plugin; workspace-superengine's skills call Fewzhun (its command line) when it is installed, and never carry a copy of `core/`.

core sha256: `f15df4752f9dfa90fe6273042e481674e1764fe58a5a0a722f36fd8e4f90b48b`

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
| `topic` | import reads it as a tag when it names a term, else as a tag candidate; in a content spoke it is the id source (see `build-and-content.md`) |
| a rule key (e.g. `rule_id`) and any registry fields | kept as written; the json rules output rebuilds the registry from them |

## Show rule, per spoke

A spoke's `policy` is set in config. With none, a spoke whose folders are all daily or summary folders is `log`; any other is `curated`.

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

Fading (one formula, `core/notes.mjs` recency): weight = 0.5 + 0.5 x max(0, 1 - age/365); undated 0.75. A note fades when its spoke has `decay: true`, or it says `sot_policy: decay`, or its spoke is a log spoke with no `decay` setting. `sot_policy: strict` and `decay: "never"` never fade.

## Ids

Lowercase letters, digits and single hyphens, at most 60 (`^[a-z0-9]+(?:-[a-z0-9]+)*$`). Made once from the title. Unique per install, archived ids included, and never reused: a clash gets `-2`, `-3`. A rename keeps the id; the old title joins `aliases`.

## Tags and terms

One vocabulary per install: `{ "version": 1, "terms": [{ "id", "term", "aliases": [], "category", "definition"?, "source"? }] }` in config `terms_file`, else `<workspace>/.claude/revxl/fewzhun-terms.json` (local) or `<root>/terms.json` (server). A note's `tags` are term ids only; anything else goes to `tag_candidates`. Matching is whole-token only, and `_` and `-` are part of a word (`hook` never matches inside `hook_contrarian` or `hook-contrarian`). A line that names a term gets inline labels at its start, stacked with no space, `[a][b] ...`, after any indent, quote or list marker (a spaced stack `[a] [b]` is read too); labels are never doubled. Never labelled: headings, code, and the `## Relations` and `## Coined ids` blocks; spoke setting `label.sections` (a content spoke's default: Claims, Numbers & benchmarks, Tactics, Steps) limits labels to lines under those headings (a combined heading such as `## Tactics / Steps` counts when any part is listed).

`fewzhun label canon <canon.json> [--merges <file>] [--definitions <file>] [--apply]` turns a v1 canon into term cards: `id` = the canon id, `term` = the id with `_` as spaces, `aliases` = the `drift_merges`, `lexical_rollups` and `relation_folds` keys whose target is in the canon, `definition` and `source` from the definitions file. A card or alias that clashes with the vocabulary is listed and left out.

## Approvals row

One append-only log, `<work folder>/approvals/approvals.jsonl` (local: Fewzhun's folder in local app data, `<data>/revxl/fewzhun-superengine/workspaces/id-<install_id>/`, or `<workspace slug>/` for a config without an `install_id`; server: `<root>`):

`{ "v": 1, "id", "sha", "spoke", "decision": "approve"|"reject", "channel": "telegram"|"pane"|"chat"|"github", "approver_id", "approver_name", "at", "receipt", "nonce"? }` (`nonce`: the answered card's, when there was one)

`sha` = sha256 of the note text with LF line endings and no BOM. A decision binds to that id AND that sha. Rows without an approver id never count (`approvals legacy` lists them). `import` adds rows with `channel` and `approver_id` `import:vouched`, the vouching person as `approver_name` and `{ list, sha256 }` of the vouched list as the receipt. Open requests: `approvals/pending/<nonce>.json`. Pane keys: `approvals/pane-keys/<session>.sha256`. Telegram cards sent: `approvals/state/telegram-sent.jsonl`, `{ nonce, chat_id, message_id, via: "bot"|"bridge", at }`, the first row per nonce counts. The last `approvals verify`: `approvals/state/verify.json`. A row counts only while it passes the re-check at read time (`rowProblem`): approver still listed, the card's `nonce` on Telegram, chat and pane rows, and for Telegram a sent card with that nonce and message id. GitHub rows keep `verified_at` and a receipt `{ repo, pr, merge_commit }`.

## Signed approval statement

With `approvals.signing.required`, only these count (merges too, signed by the signer). Cache: `approvals/signed.jsonl`, `{ stmt, sig }` per line, verified on every read; pull state `approvals/state/signer.json`.

`stmt` = exactly `{ "v": 1, "kind": "note"|"config_change"|"vouch"|"build", "install", "note_id", "note_sha", "decision": "approve"|"reject", "approver_id", "approver_name", "channel", "nonce", "card_id", "issued_at", "epoch", "seq" }`, strings but `v` and `seq` (from 1); any other field refuses it. Signed bytes: `canonical(stmt)` = `JSON.stringify` with keys sorted, UTF-8 (`core/signed.mjs`). `sig` = base64 Ed25519. A public key is `{ "id", "ed25519_public_key_b64" }` (raw 32 bytes, base64). It counts when a listed key verifies it for this `install`. `note_sha` is computed by the signer from the full text sent. `config_change` / `vouch` / `build`: an owner item (`approvals/owner/<id>.json`) whose text (`ownerItemText`) has that sha. Later wins: epochs by first `issued_at`, then `seq`; a new epoch or a `seq` gap re-reads from the start. Protocol: `signer/README.md`. Signing lives only in `signer/`.

## Build approval, content spoke

In `references/build-and-content.md`.

## Drafts

- Local: a `status: draft` note in the workspace is the queue. `fewzhun draft` writes `<folder for its type>/<id>.md` when that is inside the spoke, else `<the spoke's first folder>/<id>.md`.
- Server: the nightly harvest stages `<root>/staging/YYYY-MM-DD/NN-<id>.md` from `01`; `fewzhun draft` stages from `51`. Staged drafts are only read. A staged draft's spoke is the one whose folders hold `<folder for its type>/<id>.md`.
- Promote: a draft whose type folder lies outside its spoke (an imported brain's own layout) is promoted in place.

## Search floor

A hit whose meaning score (the engine's semantic cosine, `scores.semantic`) is below config `search.floor` is dropped; a hit with no meaning score (keyword or title only) is kept. Default `0.82`, calibrated 2026-12-01 on the pinned engine's local model: 8 shop notes, 8 on-topic questions (right note's score 0.832 to 0.924) and 8 unrelated ones (best score 0.680 to 0.814), each also with two rephrasings searched together (on-topic 0.832 to 0.922, unrelated at most 0.802); 0.82 sits in the gap. Several queries in one search go to the engine together, which merges them by reciprocal rank.

## Search options, the lookup log, the graph walk

`tags` (CLI `--tags a,b`, HTTP `tags=a,b`): canonical term ids (`^[a-z0-9][a-z0-9_-]{0,59}$`, else `bad_query`); a note is a hit only when its `tags` (a list, or one comma-separated value) hold every one. `--brief`: one line per hit, `<id> | <title> | L<line> <first cited line>`.

Lookup log (CLI `--run <id>` or env `FEWZHUN_RUN_ID`; id `^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$`): one JSON line per search appended to `<work folder>/lookups/<id>.jsonl` (no readable config: `~/.config/revxl/fewzhun/lookups/<id>.jsonl`): `{ "ts": "<ISO time>", "run", "tags": [...], "query": "<the question>", "ids": ["<note id>", ...] }`.

Graph walk (`core/walk.mjs`, config `search.walk`, default `false`, not measured): reads a graphify `graph.json` as plain JSON (`nodes` with `id`, `file_type`, `source_file`; `links` with `source`, `target`, `relation`; top-level `hyperedges` with `nodes`), locally `<workspace>/graphify-out/graph.json`, on a server `<root>/graphs/<spoke>/graph.json`. graphify itself is never run on a search. When it is on, a search keeps places 1 to limit-2, the walk's best two notes (each re-checked like any hit) come next, then the rest; a hit added by the walk carries `walk: { score, depth }` and the answer `walk: { <spoke>: "ok" | "isolated" | "saturated" }`. No graph adds nothing: the answer is byte for byte the same.

## Rule outputs

The rule files, an output's `where`, `write_via` and the manifest: `references/rule-outputs.md` (part of this contract).

## Config

One schema (`core/config.mjs`), found in this order: `FEWZHUN_CONFIG` (then the 0.1.0 `FEWZHUN_BOX_CONFIG`), `<workspace>/.claude/revxl/fewzhun.json` walking up, `/etc/fewzhun/brain.json`, the 0.1.0 `/etc/fewzhun-box/brain.json` (read-only). A path ending in `.claude/revxl/fewzhun.json` is a local workspace's. Settings Claude may change (`fewzhun config set`): `core/config.mjs` `SAFE_KEYS` and `SAFE_JEV`; any other change is owner-only (`ownerView` differs): an approved `config propose` card, or `setup --init` once (`core/spoke.mjs`).

## Desktop field map

The desktop plugin's fields next to core's: `references/desktop-field-map.md`.
