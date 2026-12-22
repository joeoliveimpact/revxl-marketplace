# Changelog - fewzhun-superengine

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 0.2.4 - 2026-12-22

### Added
- **Allow once works with signed approvals (FEWZHUN-108).** On a local install with signed approvals, when the guard
  blocks a settings change, a delete of Fewzhun's data or a command it cannot read, `fewzhun guard allow-once <sha>`
  sends the owner one approval card through the signer. Once approved, and after `fewzhun approvals pull`, exactly that
  call runs once, within 10 minutes of the approval (60 seconds are allowed for a signer clock that runs ahead).
  - On a server it works only when Claude runs as root there and both the server's installed Fewzhun and the signer are
    updated. In a normal server session nothing changes: no allow-once is offered.
  - Every n8n signer must be updated in place first (`signer/README.md`, "Updating a live signer"). Until then the
    command says the signer has not been updated, and leaves nothing waiting.
- **`fewzhun approvals add-pane` (FEWZHUN-112).** A pane registers itself as an approver through one owner card, and no
  longer writes key files into Fewzhun's data folder. Only the pane's own program can run it: the guard refuses it to
  Claude in both modes, and that refusal can't be allowed once. Claude asks the waiting card with
  `approvals send --channel chat --id <its id>`. On an install with nobody named to approve, that one approval also names
  the person as the approver in the chat. The JSON workspace-superengine reads is now locked by tests.
- **A one-time note after updating from 0.2.2 (FEWZHUN-110).** On an install without signed approvals, the first session
  tells the owner in plain words that the guard now works in the lighter standard way, and that they can ask Claude to
  switch the stricter guard back. Installs already on 0.2.3 are not shown it.

### Changed
- **On a content spoke (`profile: "content"`), the standard note build distills a source instead of restating it
  (FEWZHUN-104).** Other spokes' notes are written as before. Each point is said once, real
  names of people, brands and tools are kept as written, templates and step order are kept (masked placeholders such as
  [EMAIL] are left out), and the source's own view counts and raw link lists are dropped. A build also says when a note
  repeats itself or drops a name. Measured on the 20 sources of 0.2.3's paired blind test, against the same layer 2 notes
  as then: the new layer 1 note won 16 of 20 (0.2.3: 2 wins, 17 losses, 1 tie), and the judges listed no swapped name in
  it. One judge per pair, one run; layer 2 was not rerun.
- **The first harvest reads the whole history once and drafts the strongest lessons first (FEWZHUN-107).** A lesson is
  stronger the more top sessions it shows up in. Each draft links to the session summaries it came from; there is no
  index note.
  - On this run `harvest.max_items` (default 50) counts lessons, not items: up to 50 lessons, read from up to 100 items.
    The run says how many strong lessons did not fit.
  - Later runs take the newest sessions first, as before. With no `harvest.cutoff` set they start 30 days before the
    first run's day, so they no longer reach back into old history.
- `fewzhun approvals pull` reports a one-time guard approval, a build approval and a vouched import as what they are.

### Fixed
- **An install set up before 0.2.3 with nobody named to approve is no longer stuck (FEWZHUN-105).** At session start
  Claude asks the owner once who approves, and the owner's one answer fixes it. `fewzhun check` flags it too (on a server,
  only there).
- **The build card counts its sample right (FEWZHUN-106).** The In / Out / Needs your call list on an import card is
  shown but no longer counted as a note ("Sample (4 of 3)"). A card made by 0.2.3 keeps its text, so an approval already
  given for it still counts. Build rows in `approvals pending --json` gain a `card` key.
- **Search no longer matches words that only start alike (FEWZHUN-109).** "plan" finds plans, planned and planning, but
  not plants. Related forms of longer words still match (deliver and delivery, cancel and cancellation, reserve and
  reservation). Words of 4 letters or fewer match only their own endings, so "wash" no longer finds "washer".
- **Old blocked-call records are cleaned up (FEWZHUN-111).** Records of calls the guard blocked are removed after a day
  on any normal run; one that an allow-once still waits on is kept.
- In strict mode, `approvals --session <id> decide` (the option written in the middle) got the general refusal, which the
  owner could be asked to allow once. It now gets the pane-only refusal, which can't be. The same goes for a script that
  runs a pane-only command.
- The careful build is no longer offered as writing tighter notes: that came from the 0.2.3 test.

### Upgrading from 0.2.3
- A local install without signed approvals has nothing to do.
- Signed approvals: update each n8n signer in place, never by importing the workflow again (that wipes its keys, open
  cards and signed statements). A signer set up from a copy older than the 0.2.0 release also lacks the `build`
  card kind: replace both lines whole, as the signer README shows.
- An install that already harvested with 0.2.3 gets the whole-history scan on its next run.

### Known limits
- 0.2.3's limits below still apply, except the ones removed there because this version fixes them.
- **Search's word rule is not a dictionary.** A few unrelated words that begin alike still match (custom and customer,
  count and county), fewer than in 0.2.3; short derived words do not (pay and payment).
- **The first harvest's ranking compares shared words, not meaning**, so a lesson reworded with no words in common ranks
  as new. The 2-session check still compares meaning. When the limit is reached, a lesson seen in many sessions links to
  two of them.
- A registered pane key does not expire, and there is no command to remove one yet.
- Whether Claude Desktop shows the one-time note itself is not confirmed; Claude is told either way.

## 0.2.3 - 2026-12-12

### Added
- **Allow once (local installs without signed approvals only).** When the guard blocks a call the owner wants,
  `fewzhun guard allow-once <sha>` opens an owner item (kind `guard_override`) that shows the exact call, its folder,
  what it would do and why it was blocked (characters outside printable ASCII shown escaped), and asks it in the
  question box; the pane decides it too, and is the only place for a call too long for the question box.
  - It is offered only for a change to owner-only settings, deleting Fewzhun's data or approval history, and a command
    form the guard cannot read. Never for recording an approval, turning the guard off, or a question sent with its
    answers filled in.
  - Only the person's own answer grants it: exactly one decision on the item, answering a request it was asked with
    (its nonce), with the receipt that channel writes, by an approver still on the list. The grant matches the call by
    sha256 (tool, folder, command), works once within 10 minutes, and the approval and its use are both recorded in
    `approvals/owner/closed.jsonl`.
  - The question box records nothing when the options shown differ from the ones asked, and an item decided in one
    channel can't be decided again in the other. Unanswered items stop being listed after a day.
  - On a server or with signed approvals it is refused (the signer does not know the kind yet).
- **`fewzhun graph stats <spoke> [--json]`** prints a local graph's nodes, links, links between two notes and the
  count of each link type, so a graph can be measured without a script over `graphs/`.
- **`draft --material <folder>`** drafts every `.md` and `.txt` file in a folder, up to 4 model calls at once (owner
  setting `draft.parallel`). The estimate comes first, `--yes` spends, and a failed call is reported with nothing
  written from it. Running a folder again does not duplicate or re-charge: each file whose drafts are still waiting
  for approval is skipped (no model call, left out of the estimate), and a note on the same subject as a waiting
  draft is held back with a line saying so, never written as a second copy.
- **The pane's approvals listing (FEWZHUN-93).** `approvals open --channel pane --json` is workspace-superengine's one
  listing call for its pane. It returns every open draft and owner item with its card fields (`kind, id, sha, nonce,
  spoke, title, what, why`), plus `approved_suggestions`, `pane_can_approve`, `pane_keys_dir` and `session_rule`.
  - Each item version keeps one live nonce: listing again, listing twice at once, or sending to the pane reuses it.
    An edited draft gets a new nonce. A decided item's nonces record nothing.
  - Listing makes no search, model or Jev call.
  - A build can now be approved or rejected from the pane (recorded as channel `pane`).
  - `config_change` and `vouch` items are listed with nonce null: they are answered in the chat or at the signer.
  - A press returns `{ ok, kind, id, decision }`.
- **Local harvest (FEWZHUN-96).** `harvest local [--ask-model]` turns workspace-superengine's session summaries
  (`sessions/`, `sessions/archive/`) into drafts on one build approval per run. It reads the files itself, so no
  summary text appears in any command.
  - It is on when the owner sets `harvest.spoke` to a curated spoke. It runs only on workspace-superengine layout 2+
    workspaces whose `privacy.feed_fewzhun` is absent or true; any other value fails closed.
  - A lesson is drafted only after it appears in 2 separate top sessions. Two items count as the same lesson when
    their meaning score on the harvest's own index is 0.82 or more (`SAME_LESSON`, the harvest's own threshold until
    it is measured on labelled lesson pairs; not the search floor). With `--ask-model` (opt-in), Haiku
    answers yes or no on near misses, and a failed call never counts as a yes. `[rule]` and `[lasting]` items skip
    the 2-session check.
  - A comment line under `privacy:` in workspace.yml no longer hides `feed_fewzhun: false`. `harvest.cutoff` must be
    a date written YYYY-MM-DD; anything else stops the run with a reason.
  - A ledger makes a rerun create nothing. Each run writes `status/harvest.json`, and `check --json` gains a
    `harvest` field. The server harvest is unchanged.
- **`cli.json` names each install's vocabulary file.** Session start also records each local install's terms file
  path, keyed by workspace, so workspace-superengine can find a custom `terms_file`.
- **Jev's search questions, in the shadow (Q18).** With Jev on, a local search also asks Jev whether the question
  needed a search at all and which spoke it belongs to. Jev runs beside the search, never instead of it: its answers
  are only logged in `jev-shadow.jsonl` next to which spokes really had hits, so they can be measured before they
  are ever used. The answer you get is unchanged. Search never waits on Jev: once the search answers, the two
  questions get at most 2 more seconds, each call is cut off at 4 seconds, and a shadow log that cannot be written
  never fails a search.
- **A test pins the signed approval cards.** The card text for a build, a config change and a vouch is pinned to what
  0.2.2 (main a28e102) rendered, so a signed build is still re-rendered byte for byte on the box.
- **Layer 2 build agents** (`agents/`: an Opus build manager, Sonnet note-writer and note-checker, Haiku labeler and
  sorter), measured head to head on the same 100 sources: layer 1 (Sonnet, 4 calls at once) 97/100 notes in
  12.5 min for $8.13; layer 2 99/100 in 32.9 min with about 10.6M subagent tokens. A blind accuracy check of 25
  notes each found the same (24 good, 1 weak, 0 wrong); a paired blind usefulness test on 20 shared sources (Opus
  judges) picked layer 2's note 17 times, layer 1's twice, one tie: layer 1 tends to restate the source instead of
  distilling it. Ships opt-in as the **careful build**: `fewzhun-build-spoke` offers it once for about 10 or more
  sources in Claude Code; the quick build (layer 1) stays the default. Tightening layer 1's note prompt is planned
  for 0.2.4.

### Fixed
- **A word that is in no note finds nothing (FEWZHUN-102).** A hit with no meaning score (a keyword or a fuzzy title
  match) skipped the word-stem check, so a made-up word could still find notes. Every hit now needs a shared word
  stem. A search that finds nothing exits 4, and its `--json` answer carries `no_hits: true`, so a
  caller can tell "nothing matched" from an error (1 blocked, 2 refused, 3 needs setup stay as they were; the usage
  text lists 4). A lookup log that cannot be written is exit 1 even when nothing was found.
- **A search for a number finds it.** A question made only of numbers (an order number, a price) keeps a keyword hit
  that holds the number as a whole word.
- **Model calls work on a PC with only Claude Desktop.** `draft --material` and label runs find Claude Desktop's own
  `claude` when none is on PATH, the way `graph build` already did.
- **`spoke create --init` needs `--approvals`.** A first config made by `spoke create --init` had no approver, so
  nobody could approve anything and `setup --init` then refused. Now it takes `--approvals '<json>'` and writes the
  first config the way `setup --init` does; without it, it is refused and points to `setup --init`. An approvals
  object that names nobody (`--approvals '{}'`, for `setup --init` too) is refused the same way: it needs at least one
  approver, or `allow_any: true`. `graph stats` with no config exits 3.
- **`graph view --json` works.** It returns `{ ok, file, opened, notes, links, missing }`. Before, `--json` was ignored
  for every `graph` command.
- **A scan-flagged note in a log spoke was adopted active and searchable** by an import. It is now a draft, asked one
  by one. A vouched note with a scan flag is asked one by one too.
- **A note with `private: true` (or `pii`, `sensitive`)** was skipped by the import but still copied to the search
  mirror and shown by search. Both now hide it, and the rules run, retire cards and the drift check skip it too, the
  same as the label run already did, so a private rule note can't reach the generated rule files.
- **Vouched notes counted in search before the owner approved the vouch.** The import marks them `vouched_by: <name>`;
  search shows them once a person approves the vouch (a rejected vouch keeps them hidden).
- **Files an import leaves out stay out of search, in every spoke.** The import keeps an out list per spoke in the
  install's work folder (`<work>/import-out/<spoke>.json`: each path with its reason), and the search mirror and
  search hide those files, so a log spoke no longer shows a CLAUDE.md or handoff.md that sat in its folder. A note
  that is searchable now is never put on the list unless the owner names it with `--out`; the card then
  says "was searchable, will be hidden". Taking a file in with `--in` takes it off the list, and `import --undo` puts
  the list back as it was.

### Changed
- **Search is about four times faster.** Each search now starts the search engine once and sends every query through
  that one process; before, every query and every widen-and-retry started it again. On a frozen copy of a 295-note
  spoke (20 searches, 3 queries each, measured 3 times on a busy PC), the median search went from 6.7 s in 0.2.2 to
  1.6 s. A local search starts at most 2 spokes' engines at a time, since starting them all at once was slower on a
  busy PC.
- **Fair scores for each rephrasing.** The question and its rephrasings (at most 3 queries) are each searched on their
  own, and a note keeps its best meaning score and its best engine score. Before, the queries were scored together,
  so a note that matched one rephrasing well could score low. The server's `/search` still accepts up to 5 `q` values
  but searches only the first 3 distinct ones; more than 5 is still refused (400).
- **The search floor is 0.85** (was 0.82), re-measured for the new scoring on a rebuilt question set
  (`tests/fixtures/floor-set.json`: 8 shop notes, 8 on-topic and 8 unrelated questions, each with two rephrasings).
  On-topic notes scored 0.879 to 0.945 and unrelated questions at most 0.821, so 0.85 sits in the middle of the gap.
- **The guard blocks only four dangers (standard mode, the new default).** It refuses recording an approval (the
  approvals folder, the promoted log in `status/`, `promote-undo/`, the Telegram taps and sent files, token files, the
  local signer, the pane's decide command in any form), changing owner-only settings other than through
  `config propose`, disabling the guard (uninstalling or disabling the plugin, which stays blocked; the
  installed plugin's code, manifest and hook registration, Claude's settings, managed settings,
  `installed_plugins.json`, the marketplace's copy of the plugin, Claude Desktop's `Claude/rpm`, and Fewzhun's folders
  or config redirected by a variable, a profile, setx, the registry or WMI), and wiping the brain (deleting or moving
  the work folder, the data folder, an approvals folder, a config's folder, the installed plugin, or any folder above
  them).
- **Code is read in both modes.** Code a program runs (`node -e`, `python -c`, `perl -e`, `awk`, a PowerShell
  pipeline), a script file a program is handed (`node x.mjs`, `python x.py`, `bash x.sh`, `npx tsx x.ts`, `./x.sh`)
  and a script written with Write or Edit may not name Fewzhun's approval records (also when the name is built from
  string parts), its config, its modules, Claude's hooks or this plugin turned off, or its data folder together with a
  delete. A script written and run in the same command, and decoded or downloaded text piped into an interpreter
  (`base64 -d | node`, `curl | sh`), are refused, because the guard cannot read what runs.
- **Everything else passes:** reads anywhere (the data folder included); every command-line subcommand in any plain
  form (also with `timeout`, `nice` or `time` in front, any `node.exe`, PowerShell `$fz = "<cli>"; node $fz`,
  `Start-Process node`, `cmd /c node`, `FEWZHUN_RUN_ID=`, `--run "run-$(date +%s)"`); commit messages (Claude Code's
  `git commit -m "$(cat <<'EOF' ...)"` form too), files and heredocs that only contain command text; interpreter code
  that starts no program; plugin install and reinstall; `sed -n` reading the command line; `find` listings, `jq` or a
  script on `graphs/`; rule outputs; scripts that call the installed command line by its path.
- **`guard.mode`** (owner-only, changed only through `config propose`): `standard` (the default) or `strict` (0.2.2's
  rules). There is no off. A local config that is there but cannot be loaded or seen (bad JSON, `chmod 000`, an ACL
  deny) makes the guard strict; before, it fell back to standard.
- **The guard blocks less ordinary work.** In PowerShell, a Windows path with backslashes to Fewzhun's own command line
  now matches the skills' shapes (Bash is unchanged). The Write tool may create the first `.claude/revxl/fewzhun.json`
  in the call's own workspace when it has none, when it names who approves (`approvals.approvers`, at least one; before, it could name
  nobody, and then nobody could approve anything in that workspace) and holds only safe settings besides (no signing,
  model, graph, write_via, or rule paths outside the workspace), and never in the home folder itself. Owner-only
  settings still go through `config propose`.
- **Registry reads and quoted text pass.** Reading the Environment registry key (including `(Get-ItemProperty ...).Path`
  and a read after `Set-Location`) is allowed, and a commit message, echo or search text that only names the key, regedit
  or SetEnvironmentVariable is no longer judged as a command. The quoted text is judged in full again when the command
  sets a variable before the program (`NAME=... git ...`, `env ...`) or holds a backslash before a quote.
- **Drafting makes one note per subject.** `draft --material` asks for one note per subject with every fact kept as
  written. Across one run, notes whose titles name the same subject merge into one note (their text, tags and sources
  together); a draft on the same subject as an approved note is written as its replacement (`supersedes`) and asked
  one by one, with no new approval kind. There is no cap on notes; more than 12 from one file is warned about on the
  run and on the build card. Every run reports numbers the material gives that no draft keeps, and numbers a draft
  holds that the material does not. On the 3 bakery files that gave 26 notes in 0.2.2, a live Haiku run gave 8 notes,
  no duplicate, all 25 points. A model's reply cannot choose what a draft replaces: only the title, type, body and
  tags come from the reply, and `supersedes` comes from the same-subject rule alone. On a content spoke, notes from
  different sources never merge or replace each other.
- **Each model step has its own model and effort, with its own price.** Owner-only settings `draft.model` /
  `draft.effort` (default Sonnet), `graph.model` / `graph.effort` (default Sonnet at high effort), `label.model`
  (default Haiku) / `label.effort`. Effort is passed through on every step, a server's graph job included. The
  graph runs on Sonnet at high effort everywhere, a server's nightly graph too, unless `graph.model` is set (Joe
  12.13: "sonnet high everywhere unless we change"); a server's harvest keeps `claude.model`. Every estimate names its model and uses that model's list price (Haiku 5.5 $0.10/$0.50, Sonnet 5.5
  $2/$10, Opus 5.5 $4/$20 per million tokens); the graph estimate no longer says "at Haiku prices".
- **Estimates no longer come in low.** Each model has its own padding (Haiku 3.7x, Sonnet 3.4x, Opus 3.4x) instead of
  a flat 2.7x, so the 100-source runs' real charges ($8.13 on Sonnet high, $0.44 on Haiku) fall inside their
  estimates. Draft, label and graph estimates all use it and print it. Only the exact names `haiku`, `sonnet` and
  `opus` get their own price; any other model name is priced as Opus.
- **The graph reads each note's own text.** The `tags` and `tag_candidates` frontmatter keys and the leading
  `[term-id]` labels are left out of what graphify reads (the note is unchanged; `related` links stay), so the
  vocabulary no longer becomes graph nodes.
- **The label step has caps.** At most 8 tags are added per note (tags a person set are kept first and never
  dropped), a spoke stages at most 150 new terms (the ones in the most files first) and says how many it left out, a
  term needs 3 files and a tag candidate 3 notes, and only `same_as`, `alias_of` and spelling variants merge. A merge
  happens only when the owner names it (`label terms --spoke s --merge "<term>" --apply`, the command the run
  prints); the model's suggestion alone merges nothing, open merge questions are listed, and a merge question whose
  terms are already in the vocabulary is no longer asked.
- **Import sorts what goes in.** Every file of an import lands in one of three groups, each with its reason: **In**
  (knowledge notes people wrote), **Out (by rule)** (workspace plumbing such as CLAUDE.md and .claude/; session logs:
  handoff, Checkpoint, STATUS and findings only at the workspace root, session-summary-* files, sessions/ folders;
  archives; files marked as an old copy, or an older version such as v1 next to v2; and the existing skips), and
  **Needs your call** (output and build folders, unclear files, and a series of files with the same name told apart
  only by a date, or by a version next to an unmarked file). Dates alone never make an older copy. Raw
  transcripts (by file name) and files over 50 KB are not adopted whole: they are listed for `draft --material`.
  - **A Haiku sorter for unclear files only.** A scratch-like name, a body that is mostly a task list, or no text
    besides headings: only these are asked one pick-one question each (in / out / distill / needs owner), and only with
    `--yes` after the price is shown. Their text is masked first, like every other model input. A failed answer is
    "needs owner", never "in". Answers are kept by file version, so an apply without `--yes` groups the same way as
    the dry run with `--yes` did.
  - **The owner flips before approving.** `import ... --in <file|out|needs>,...` takes files or a whole group in;
    `--out <file|in|needs>,...` leaves them out. A name that matches no file of the import is refused. Private,
    generated, duplicate-id and cloud-only files never flip.
  - **The build card shows the groups:** counts in the plan line, every file with its reason in the last sample entry;
    private files appear as a count only, never by name. The card's rendering is unchanged, so signed builds
    re-render byte for byte.
- **`check` lists each unsent failure report:** one line per report saved on this computer and not sent, newest first
  (`failure report: <date> <time>, skill <skill>, step <step>`). Over 10: the newest 10 plus a count of the rest;
  `--details` lists them all. The count line stays as it was.
- **The server's graph page is cached.** A repeat request with nothing changed is served from memory; an edit, a new
  note, a delete, a retire, a config change, a new graph, an import's out list or a change in approvals (a vouched
  note approved or rejected) rebuilds it. At most 32 pages or 256 MB, oldest dropped first. Responses carry
  `x-fewzhun-cache: hit|miss`.
- **Labels on the graph page follow the zoom** (3D and 2D). Labels None shows no text at all; Hover (the default) shows
  only the pointed-at note, the search hits, walk and path notes and the open note, at every zoom. Labels All follows
  the zoom: zoomed out, each spoke's name at its centre; closer in, the 20 largest groups on screen fade in; closer
  still, the names of the notes on screen, spaced so they don't overlap. Groups are now placed on the map by spoke, so
  each spoke is one region (3D: a band of the sphere; 2D: a wedge). Group names no longer appear on
  their own.

### Security
- **The server's `/graph/<spoke>/graph.json` is filtered like the page.** It holds only the notes this reader is shown
  and the links and hyperedges between them. Before, the raw file went out, so the titles, ideas and hyperedge labels
  of draft and hidden notes could reach a reader. It is still graphify's own format, so `graph query|path|explain`
  keeps working.
- **Both guard modes now also refuse:**
  - deleting or moving the data folder, a work folder, the installed plugin or a config's folder, or any folder above
    them, in any form found (`rm -rf "$LOCALAPPDATA/revxl"`, `cd "$LOCALAPPDATA" && rm`, `Remove-Item`,
    `Get-ChildItem <data> | Remove-Item`, `ls <data> | xargs rm`, `find -delete` or `-exec rm`, `robocopy /MIR` or
    `/MOVE`, `rsync --delete`, `tar --remove-files`, `zip -m`, `7z -sdel`, an MCP delete tool), and a workspace's
    `.claude` deleted from a folder above it;
  - a recursive copy, move, rsync, unpacked archive or clone into a work folder or the data folders above it, and a
    copy whose source holds a Fewzhun config onto a config's folder; a glob that expands into a protected folder;
  - writing the plugin's `.claude-plugin/` manifest, Claude Code's `installed_plugins.json`, the marketplace's copy of
    this plugin or Claude Desktop's `Claude/rpm` folder; removing or disabling a plugin by a name built from a
    variable, and `claude plugin marketplace remove`;
  - changing who may read the config or the data folder (`chmod`, `icacls`, `attrib`, `takeown`, `Set-Acl`);
  - git that would roll back or remove the config (`stash` with a changed config, `clean` with an untracked one,
    `reset --hard`, and `checkout`, `restore`, `rm` or `mv` covering a tracked config). What git says of the config
    decides; ordinary git passes.
- **Standard mode also refuses** a copy of the command line run from outside the installed plugin (it may have been
  edited to record approvals), the pane's decide command with an option between its two words, and the approvals
  folder named by a path built at run time next to the data folder (`$W/approvals/...`).
- **A slow check is refused, not passed:** the guard stops after 7 s of checking, so it can't run past the hook's
  time limit.
- **Environment variables can't be set through the registry or WMI.** The guard denies writes to the user and machine
  Environment registry keys (`reg add`, `reg import`, regedit, regini, `Set-ItemProperty`/`New-ItemProperty` and the
  other property cmdlets, .NET registry calls, wildcard paths, a registry key piped into a write, a new registry drive,
  `Start-Process reg`), `SetEnvironmentVariable` with a name that isn't a plain literal for the User or Machine target,
  and Win32_Environment or `wmic environment` writes. Before, only setx, SetEnvironmentVariable, shell profiles,
  settings files and inline variables were covered, so `NODE_OPTIONS` or a `FEWZHUN_*` variable could be set through
  the registry.
- **No developer-mode root.** A `FEWZHUN_DEV_ROOT` that would trust a second copy of the command line was built and then
  removed before release: Claude can edit that copy, so trusting it would let Claude-written code record approvals. To
  test a build, load it as the plugin for one session (`claude --plugin-dir <plugin folder>`).

### Upgrading from 0.2.2
- **An updated install without signed approvals moves from the 0.2.2 rules to standard mode.** To keep the 0.2.2
  rules, Claude proposes `config propose guard.mode strict` and the owner approves the card.
- **Estimates are higher.** The per-model padding and the new Sonnet defaults make draft and graph estimates higher
  than 0.2.2's; a graph estimate that was priced at Haiku can be about 20 times higher.
- **Drafting and graphs now default to Sonnet** (graphs at high effort), a server's nightly graph too: a server
  that never set `graph.model` moves from `claude.model` (Haiku) to Sonnet high at its next nightly build, with no
  estimate shown first. An owner who wants the old Haiku price sets `draft.model` or `graph.model` to `haiku`
  through `config propose`.
- **The next graph build re-reads every note.** The graph's input no longer holds tags and term labels, so no note
  matches graphify's cache from 0.2.2.

### Known limits
- **The guard is an accident brake against Claude's own tool calls, not a wall against a determined program.** Its
  code checks match text: a script that builds every Fewzhun name from character codes, hex or encryption, downloads
  its code at run time, or is a compiled program, is not seen. The two forging routes the review found (a script
  joining the approvals path from parts, and a forged allow-once grant) are closed; a program that writes
  `owner/closed.jsonl` behind the guard's back could still meet a grant's checks, which are a consistency check, not
  a secret.
- **Delete paths:** a delete whose path is a variable the guard does not know (`rm -rf "$d"`) is not judged.
- **Archives:** an archive unpacked into a workspace (not the data folder) can carry a config; only its target folder
  is checked.
- **git:** a branch switch (`git checkout <branch>`) or `git stash pop` that brings back an older committed config is
  not judged.
- **Developing Fewzhun on a computer where it is installed:** test files and scripts that name its state files or
  import its modules are refused in both modes, and allow once does not cover them. Work in a session without the
  plugin (`claude --plugin-dir` with another copy) or on another machine.
- **An unreadable server config** (root-only) can't say `strict`, so the guard runs standard there; a local one runs
  strict.
- **The registry checks read command text, so PowerShell can still word a write they don't see:** a key path assembled
  from variables, a relative path after `cd HKCU:\`, `-EncodedCommand`, `iex` and other dynamic calls. None of these
  happens by accident.
- **`cat` or `git log` with a backslash-escaped quote** (`cat \"; ...; echo \"`) can hide a second command from the
  registry checks, because the guard's word splitter reads `\"` as a quote and Bash does not. This predates 0.2.3.
- **A literal `Path` set for the User target** (`SetEnvironmentVariable('Path', ..., 'User')`) is allowed; it can change
  which bare `fewzhun` runs. The skills call the command line by its full path.
- **Some reads are refused:** `Start-Process reg ... query` on the Environment key, `wmic environment get`, a write
  cmdlet fed by any registry read, and text naming Win32_Environment written to a file.
- **Local harvest is not finished.** Not built yet: `suggestion` items and `suggestions ack`, `lessons check --peek`, an
  add-harvest call (use `config propose harvest '{"spoke":"<name>"}'`), retire items for `retracts:` lines, build
  expiry after 14 days, `loop` at the end of a run, `already_rule` matching, and the Haiku pick-one classifier. Every
  harvested item is drafted as a decision, lesson or rule by its section, with no other sorting.
- **The schedule offer for the local harvest stays hidden** until a probe shows a Claude scheduled task runs the
  command line without a permission box.

## 0.2.2 - 2026-12-08

### Added
- **A graph on your own computer.** `fewzhun graph install` puts graphify (pinned 0.9.112) in its own folder inside
  Fewzhun's data folder, and `fewzhun graph build <spoke>` shows the price first, then builds the spoke's graph from
  its shown notes the same way a server does. The build-spoke and import skills offer the graph right after a build.
  `graph query`, `graph path` and `graph explain` answer from that graph with no server.
- **graphify keeps itself current, within what was tested.** Once a week at session start (a timer on a server),
  Fewzhun looks for a newer graphify and tests it on 5 built-in sample notes. It switches only to a version on the
  plugin's tested list (`config/graphify-versions.json`, 0.9.112 now) whose test passes, keeping the old one to fall
  back to; a newer version not on the list is tried and reported, never used. graphify's dependencies install at the
  tested versions (`config/graphify-constraints.txt`). A failed test or install, and every trial, sends a short report
  on its own (the versions, the step and the error line, never a note), when this install has the reporting key. A
  week with nothing newer costs nothing. With no claude command line here the check does not run. On a server its
  unit may write only `<code_root>/graphify` and the claude login's home.
- **The graph page (the Living galaxy).** `fewzhun graph view` makes one offline page of the brain: a 3D map with three
  layouts (Deck, Rails and Dock), note names shown for all, on hover only or not at all, a glow on the pointed-at note, and
  Space held down to pan (on a focused button, link, checkbox or summary, Space presses it as usual). Names near the
  screen's edge, as on a phone, move back inside instead of being cut off. Search lights up the hits and the related
  notes, each with its reason. Click a note to read
  it, in full if you like, with its status and what it replaces, and follow its links. Home goes back to the whole map,
  and Back and Forward step through the notes you read. Filters for spoke, type, status and tag, and the path between
  two notes. Light or dark, a phone layout, and a flat 2D map where 3D can't draw, switched to by itself if the 3D map
  fails after it starts. The page is saved in `<data>/viewer/` (outside the folder the guard protects, so Claude can
  show it in the Browser pane), `graph view --open` opens it in the browser, and nothing uploads it. On a server, the
  private web page shows the same map.
- **Spokes on the graph page.** Show the whole hub, one spoke or any combination, with bridge lines between spokes
  that share an idea.
- **Other plugins can find Fewzhun (`cli.json`).** Every session start, set up or not, writes `cli.json` in Fewzhun's
  data folder with this install's command-line path, its version and the time, so workspace-superengine finds Fewzhun
  and knows which of its parts are there. It is written whole or not at all, says nothing and never blocks a session.
- **Tests that lock workspace-superengine's commands:** search, `approvals pending --json`, `check --json`, a draft
  whose text comes by a pipe or a heredoc with `--source wsse:<id>@<date>`, and `draft --build --plan`, with and
  without signed approvals, and from a new plugin folder after an update.
- **Setup answers to "set up the Fewzhun system" and "set up Fewzhun on my vault".**
- **`check` lists failure reports saved on this computer and not sent** (no reporting key here, or the relay was down).

### Fixed
- **The nine problems a client walk-through found.**
  - An approval answered in a session outside the brain folder now records in the brain that asked, and an answer
    that records nothing always says why.
  - The guard no longer blocks harmless commands that only mention Fewzhun: reading a file, listing a folder named
    Fewzhun, the command-line path kept in a variable, several drafts in one heredoc, a report written to a file.
  - Turning Jev off first says that it turns Jev off for every plugin on this computer, and records only on a yes.
  - Sending one note that sits in a build says which build it is in, and offers to take it out to decide it alone.
  - `check` counts the notes waiting inside builds ("5 notes waiting, 3 of them in 1 build").
  - Search no longer matches a note that shares no word with the question.
  - Approval cards show the title, spoke, note text and what it replaces; the note's header fields show only with
    `--details`. `check` hides ids and raw data unless `--details`, and says "not signed" is normal on a computer.
  - Prices in the skills are written in words, so a dollar sign before a number is no longer read as a skill
    argument, and only the final price is shown. A repo check now flags one.
  - The failure report carries this version, and a test fails if a skill's version flag and plugin.json differ.
- **Search for a question about several things.** "moss watering, starter feeding, chain lube" found nothing: the
  meaning score is one score for the whole question, so every note fell below the floor. A note that shares two of
  the question's words is now kept below the floor; one shared word still needs the floor.
- **`graph view --out` writes only an `.html` file outside Fewzhun's own files** (the config, a rule output,
  `<data>/workspaces`); any other target is refused.
- **`findstr` is a plain read for the guard,** like `grep`, `cat` and `Get-Content`: it may name the command-line file.
  `findstr /s` over a folder holding a token file is still blocked.
- **Long note paths on Windows.** A note whose copy would pass Windows' 260-character path limit no longer fails the
  whole graph build: it is staged under a short name and keeps its real path in the graph. A note that still can't be
  read is left out and named.
- **No time limit on a graph build on your computer.** It runs as long as graphify keeps reading notes. If it reads
  nothing new for 20 minutes (longer than the 15-minute cap on one model call) it is stopped and quietly run again from where it stopped, as many times as chosen at
  setup (2 if skipped), then Claude asks whether to keep waiting, try again or stop. A server keeps its time limit.
- **Plain business questions go through the brain.** The fewzhun-use skill now starts on any question about the
  business ("what do we charge for a custom cake?"), before Claude opens a note file itself, so a draft in the
  folders is never quoted as if it were approved.
- **A session in a Fewzhun workspace knows it has a brain.** The skill alone did not make Claude search: "how much
  is a dozen cupcakes?" got a general answer with no search. Session start now tells Claude, in a workspace with a
  local Fewzhun install, to answer questions about the business through the fewzhun-use skill from approved notes,
  citing them, and to say so when no approved note matches (spoke names and descriptions only, never note text).

### Changed
- **The guard.** Besides the false blocks fixed above, the viewer and Python code folders are now protected like the
  rest of the plugin's code, and so are the plugin's `scripts/` and `server/` folders: a command that names a file in
  them is blocked unless it only reads it, copies it out, or is the failure report the skills run. `git -C <folder>`
  reads its paths from that folder, so `git -C <plugin> checkout ... -- core/...` is blocked too, and so is `git apply`
  in the plugin's folder. `sudo -E` is blocked only when it runs node, Python or Fewzhun's command line, no longer for
  every program.
- **The related-notes walk was measured and stays off.** A fixed test on three workspaces found no gain: the walk found
  no more answers than search alone. `search.walk` stays `false`.
- **A graph on a computer with only Claude Desktop.** The build uses `claude` on PATH, else Claude Desktop's own
  (`CLAUDE_CODE_EXECPATH`). With neither, the graph is neither offered nor priced, and the skills say plainly that the
  graph can't be made on this computer yet; everything else works.
- **The graph estimate gives the time** (about 2.5 minutes a model call) and, over 20 calls, warns that a big build uses
  a meaningful share of the plan's usage window and runs for hours, offering to build it later or overnight.
- **Python on Windows.** The graph's `claude.cmd` shim switches cmd.exe to UTF-8 first, so a path with non-English
  letters works; the Microsoft Store's `python` is skipped, and Python 3.11 to 3.13 is preferred over 3.14.
- **The guard** also blocks the plugin's own code piped into an interpreter (`cat <plugin>/cli/fewzhun.mjs | node`, and
  `bun`, `deno`, `nodejs`, `py`, `pypy` or any `python3.x`) and xargs or parallel running one on it, on every install,
  following a `cd`, `pushd` or `Set-Location` before the pipe.
- **The skills' failure report** says how a report reaches Joe: through his report relay when this install has the
  reporting key, otherwise kept at the printed path.

### Known limits
- **The guard's `echo` and `printf` allowance is a weaker layer.** Text bash expands while echoing (`${X@P}`, a `$(...)`
  inside echo's words) is judged less strictly than a command. No working way past it to Fewzhun's command line was
  found.
- **`|&` pipes and `>(...)` process substitution** are not judged as running a program.
- **A program built while the command runs** (`read a <<< "$(...)"; $a`) is not seen.
- **`py` from inside the plugin's own folder is blocked:** there `py` reads as the plugin's `py/` code folder. `python`
  works there, and `py` works from any other folder.
- **graphify's tested versions on Python 3.11.** networkx 3.7 and numpy 2.5 need Python 3.12 or later, so a Python 3.11
  (Debian 12's) installs networkx 3.6.1 and numpy 2.4.6, the newest that support it; the graph was tested on 3.13.
  A Linux server with glibc older than 2.28 finds no ready-made numpy or RapidFuzz and builds them from source.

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
