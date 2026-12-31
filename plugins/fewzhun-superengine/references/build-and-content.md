# Build approval and content spokes

Part of the shared format (`references/shared-format.md`): the one approval for an initial build or an import (`core/draft.mjs` `buildSplit`, `openBuild`) the content spoke profile (`core/schema.mjs`, `core/importer.mjs`), and what a spoke is for (its `use`).

## Build approval

One approval covers an initial build (`fewzhun draft --build --spoke <s>`) or an import (the default; `--one-by-one` turns it off). The owner item `{ kind: "build", id: "build-<12 hex>", install, spoke, plan, notes: [{ id, sha, spoke }], sample: [{ id, text }], created }`; its text is the plan, the note count, `manifest sha256` = sha256 of one `<id> <sha>\n` line per note, the id list and a sample of 3 notes (private parts removed). Signed: one signer card, `kind: "build"`; the statement stands for every `{ id, sha }` on the item while the stored item still renders to the signed text. Local: one question box; Approve appends one row per note (`channel: "chat"`, the answer's `nonce`, `receipt.build` = the item id). The notes stay `status: draft` until promote. Asked one by one instead: `type: rule` in a curated spoke, a note with `supersedes` or a conflict, and a note with a scan hit, a note check problem or a Jev answer that may act and differs (`core/draft.mjs` `buildSplit`). A note changed after the approval is a new version: not covered.

## What a spoke is for (`use`)

Spoke setting `use`, the owner's own answer, asked when the spoke will hold calls, meetings, emails or customer records: "Is this for internal use only, or are you using this as a reference guide for clients or external users?" Set with `spoke create` / `spoke set` `--use`. Not on a content spoke.

| `use` | What the notes hold about people | The note check |
|---|---|---|
| `internal` | Names, phone numbers, emails, and who said what, so the owner can look up what was said to and by a client | Lets phone numbers and emails through, in this spoke's notes only |
| `reference` | Meant to hold no personal information: no person's name, whoever it is | As in every other spoke, plus more forms of an address and of a phone number |
| not set (never asked) | Customers' names and contact details left out; staff and suppliers may be named | As in every other spoke |

- **Blocked in every spoke:** passwords, keys, card numbers, the common forms of a street address, and the threat scan. The check knows common forms, not every one, so a reference guide's card asks the owner to read the notes before saying yes. So "send it to <email>" is blocked in an internal spoke too, because it reads as an instruction to an agent; "<name>'s email is <email>" passes.
- **Finding names (reference).** The drafting call returns the people its source names, a hand-written note gets them from `draft --people "<name>,<name>"` (or `none`), an import from `import --people`. They are kept in Fewzhun's work folder, never in a note. Code looks for them in the finished notes: the run prints `advice:` per note, and the build's plan lists each name with its notes, or says how many notes were not checked. A name nobody listed is not found.
- **Sources (reference).** `sources` holds a short code instead of the file's name, because a call's file is often named after the person; the run prints which code is which file.
- **An import run again** leaves a note that is approved and unchanged alone, every byte, moved in or not yet. The proof is the one a rule needs (`core/rules.mjs`): with signed approvals, a signed yes. One edited since its yes becomes a draft and waits for a new one.
- **An import takes notes in word for word.** For a reference guide, leave the files about people out and make notes from them with `draft --material`.
- **On a server,** an internal spoke belongs only to readers inside the business. The nightly harvest has its own prompt (`py/draft.py`): it masks phone numbers, emails and addresses before the model reads them and skips anything about one customer, whatever a spoke's `use` says.
- Changing `use` later changes new notes only.

## Content spoke

Spoke setting `profile: "content"`: notes that distill outside sources (a video, podcast, post or article). Its types are `distill` (condensed into the sections) and `source` (a raw capture); both are curated, never `summary`. An install with a content spoke has both types.

- Sections, in order: `## Hook`, `## Subject`, `## Claims`, `## Tactics / Steps`, `## Numbers & benchmarks`, `## Examples`, `## Relations`. A draft that lacks one gets advice, never a block. Length is advice only; drafting from material reports every number of the material that no draft keeps.
- Inline labels: `[id]` stacks at the start of Claims, Numbers & benchmarks and Tactics / Steps lines.
- Note check: a question in `## Hook` or on a quoted line (a quote block, a line that opens with a quote mark, a quote left open to the end) passes; elsewhere it blocks. A 6+ digit run passes in `## Numbers & benchmarks`; elsewhere only with separators (`1,250,000`).
- `## Relations`: a few plain sentences, only relations the source states, no list of raw links. Imported v1 notes keep the shape they came with, `- <from-id> -> <to-id> : <verb>` (term ids). No code reads either shape, and Relations lines are never labelled.
- v1 import (`fewzhun import` into a content spoke): `id` = the slug of `topic` (the old id joins `aliases`); `sources: [youtube:<video id>@<source_date>]` (from `video_url` or a `yt-<id>` id); `last_verified` = `captured_at`; `type` = `distill` when `distill_ratio` is set, else `source`; `wiki_articles` -> `related`; `applies_to` default; tags that are not terms -> `tag_candidates`. Every other v1 field is kept as written: `topic`, `captured_at`, `author`, `platform`, `content_type`, `video_url`, `performance`, `duration_sec`, `source_count`, `author_authority`, `insight_type`, `vet_substance`, `vet_reason`, `source_file`, `distill_ratio`, `consistency_score`, `superseded_by` (`null` is unset). The note check's scan flags an unknown host: a content spoke whose notes carry `video_url` needs that host in `harvest.known_hosts`.
