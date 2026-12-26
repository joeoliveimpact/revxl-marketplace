# Fewzhun Superengine

A notes brain for a business and its AI agents: on your own computer or your own server, built on
demand, approved by a person, searched for free.

> Demo: coming soon.

## What this plugin does

Fewzhun keeps the notes your business runs on (repair tips, a county's area rules, nutrition
guidance, the rules your agents must follow) in plain Markdown files you own, and makes them
something Claude and your other agents can search and cite. You tell Claude what a group of notes
should be about and give it material: points typed in chat, files, links, call transcripts, your
own notes. Claude turns that into draft notes. A person you named approves each one, in a tool you
already use. Approved notes become what your agents search, and approved rules become the rule
files they read every session.

It runs two ways:
- **Local:** in a workspace on your own computer (Windows, Mac or Linux, with or without the Claude
  Code Desktop app). The setup file is `.claude/revxl/fewzhun.json` in that workspace.
- **Server:** on a headless Linux server (a VPS), with a search service your bot and Claude workers
  call with their own token, a nightly link graph, a private read-only web page and optional nightly
  draft notes. Claude installs it with nobody at the screen.

Nobody types a command: Claude runs everything, in plain English first. A setting only the owner
may change (who may approve, for example) is proposed by Claude and approved like a note: in the
chat's question box on your own computer, or with a tap at the signer on a server. On a server, the
installer's team sets up the signer for each client before handing the brain over.

## How it works

- **Spokes on demand.** A spoke is one group of notes. "Build me a spoke about X" creates it, asks
  what counts (curated: only approved notes count, the usual choice for knowledge; log: everything
  counts unless it is a draft or replaced, for running logs), and turns your material into drafts.
- **Approvals in the tools you already use.** Claude offers only the channels it finds you using:
  - **In chat** (local only): Claude shows the note and asks in the question box; a hook records your
    answer, and a guard stops Claude from recording one itself.
  - **Telegram**: a tap on Approve or Reject, from a bot just for this or through a bot you already run.
    On a server, through a signer off the box (an n8n workflow or a computer of the installer's team),
    which the installer's team sets up per client.
  - **GitHub**: merging a pull request by a listed login approves the notes in it (read straight from
    the GitHub API).
  - **Desktop pane**: Fewzhun already checks the pane's key on every press; the buttons arrive with the
    workspace-superengine plugin.

  On a server a 15-minute timer closes the loop: it pulls the signed decisions, moves approved
  drafts into the agent's own copy of the notes, rebuilds the rule files and reindexes. The agent
  pushes its copy on the owner's yes; the sync timer then makes the notes searchable.

  Who may approve is a setting, and the default is named people only. An approval counts for that
  exact version of the note: a draft edited after its yes needs a new one. Once a note is moved in,
  search trusts its file, so an active note edited by hand counts without a new yes; only rule files
  check the exact text. Old decisions with no name on them are listed,
  never silently counted or dropped. Each decision is re-checked whenever it is read (still a listed
  approver, the card's nonce, a card this install sent). `fewzhun approvals verify` re-checks
  approvals against GitHub and the Telegram cards this install sent.

  What approvals protect against: Claude approving its own drafts. A guard runs before every tool
  call in Claude Code sessions with the plugin on. It blocks only what touches Fewzhun's own state,
  settings, code, generated rule files and tokens, never ordinary work. What approvals cannot stop on
  their own: a program running as the same user (or root) that rewrites files outside Claude's tools,
  or a session without the plugin. So on a server, approvals are **signed off the box** (the box: the
  server the brain runs on): the signer (with its own bot,
  its own approver list and the signing key) signs each decision, and the box can only verify it. An
  agent running as root on the box cannot make a valid approval; it could turn signing off in the
  config, which `check` and `approvals verify` show (`references/signed-approvals.md`,
  `signer/README.md`).
- **Search is hybrid, local and free.** One pinned engine (obsidian-hybrid-search) matches by meaning
  (a small local model, downloaded once, offline, no API key) and by keyword together. It costs no
  tokens; only reading the results does. A relevance floor keeps unrelated questions from returning
  notes, and a question can be searched together with its rephrasings. Fewzhun adds the per-spoke rule for which notes
  count, fading of older notes where you want it, per-reader spokes and cited lines. `--tags` keeps
  only notes tagged with given term ids, `--brief` prints one line per hit, and `--run` logs each
  lookup so a hook can check that an agent looked something up. Search doesn't use the graph: a
  related-notes walk over a spoke's graphify graph is built in but off (on 12.07.26 a fixed test on three workspaces
  found no gain, so `search.walk` stays `false`).
- **See the graph.** "Show me the brain's graph" makes one offline page (`graph view --open` opens it
  in your browser; Claude can also show it in the Browser pane): the notes as a 3D map with three
  layouts, note names for all, on hover or none, and the whole hub (every spoke together), one spoke
  or any mix, with bridge lines between spokes that share an idea. Search it (on the page only,
  linked notes light up next to the hits, each with its reason), filter, read, and trace a path
  through, with motion you can turn off, light or dark, a phone layout, and a flat 2D map where 3D
  can't draw (it switches by itself). It holds only the notes search shows and stays on your computer.
  On a server the private web page shows the same map for each spoke.
- **Ids and tags.** Every note gets a stable id that a rename keeps. Tags come from one word list per
  install, and an optional label batch (it shows its price first and never pays twice for a file)
  adds tags and `[term-id]` line labels. A note's `tags` hold word-list ids only; any other tag
  moves to `tag_candidates` (kept, never dropped), and a word seen in three or more notes is offered
  as a new word-list entry for the owner's yes.
- **Content spokes.** A spoke set to `profile: "content"` holds notes that distill outside sources
  (videos, posts, articles): note types `distill` and `source`, labels only in its Claims, Numbers
  and Tactics / Steps sections, and advice (never a block) when a section is missing or a number
  from the material did not survive. Notes from an earlier content brain and its word list come in
  through import (`label canon` for the word list).
- **Learns from past sessions (off until you say yes).** With workspace-superengine installed, Fewzhun can
  read its session records and draft the lessons that came up in two sessions or that you marked as
  lasting, all on one approval. A first run can make up to 300 small checks (about $1.20 of your Claude plan).
- **Replace, never guess.** A new note replaces an old one only when it names it (`supersedes`); the
  old one is marked and moved to `_archive/` in the same commit.
- **Rules generator.** Approved rule notes become the files agents read: one Claude rules file per
  rule, one Markdown rules file, or a JSON rule list keyed by your own field; an output can hold only
  the rules that match a tag or a field (a hard-rules file, for example). Each says GENERATED at
  the top, and one precedence line tells every agent that approved notes win. Nobody edits these
  files: a file changed by hand is put back to the approved rules at the next run, with a copy kept
  and the owner told.
- **Import.** An existing notes folder or a JSON rule list comes in with a dry run first, a named
  person vouching for notes already approved, and an undo.
- **One approval per build.** A first build of a spoke (`draft --build`) or an import goes to the
  owner as ONE approval: the plan, the note count and a sample. Asked one by one instead: agent
  rules, notes that replace or conflict with another, and notes the safety scan, the note check or
  Jev flagged. A note edited after that approval needs a new yes.
- **Jev (optional, shadow).** If a Jev key (an OpenRouter key for a small decision model) is already
  on the computer, Jev suggests a draft's type where nobody fixed it (a type given by Claude, by the
  note itself, by its folder or by a content spoke sends nothing) and how a draft relates to an older note.
  Suggestions are logged and shown as suggestions only; nothing acts on them. Setup does not offer
  Jev to clients in this release. **What it sends:** when an OpenRouter key exists, Jev runs in
  shadow and sends masked note text (secrets masked, `<private>` text removed) to the Jev decision
  service, with zero-data-retention flags (`zdr`, `data_collection: deny`). `fewzhun jev decline`
  stops it.

## Skills

| Skill | Say | What it does |
|---|---|---|
| `fewzhun-setup` | "set up fewzhun", "set up the brain on this server", "change who can approve" | Detects local or server, installs search, creates the first spoke, sets up only the approval channels you already use and who may approve |
| `fewzhun-build-spoke` | "build me a spoke about X", "turn this into notes" | Asks the topic, name, kind, readers and material; makes drafts (price first when a model is used); sends them for approval; offers tagging |
| `fewzhun-approve` | "approve notes", "the PR was merged", "promote the approved notes" | Shows each waiting note, collects the named person's decision, moves approved notes in, and updates the rule files |
| `fewzhun-import` | "import my notes", "bring my existing brain in" | Dry run in plain words, named vouching, apply on your yes, undo |
| `fewzhun-use` | "search the brain for", "what does the brain say about", "wire my agent to the brain" | Hybrid search, read and cite; which notes win; the precedence line for your agents |
| `fewzhun-check` | "is the brain working", "brain health" | Setup file, search engine, index, waiting approvals, unnamed approvals, rule files, Jev; on a server also the service and nightly jobs |

Agents: `agents/` holds the optional careful build (an Opus build manager with note-writer, note-checker, labeler and sorter workers), started only from `fewzhun-build-spoke` when the owner picks it. References: `references/approvals.md` (channels and the approvals log),
`references/agent-wiring.md` (rule files, the precedence line, a bot over HTTP),
`references/promotion.md`, `references/precedence.md`, `references/shared-format.md` (with `rule-outputs.md` and `build-and-content.md`),
`references/signed-approvals.md`, `references/server-install.md`, `references/server-check.md`,
`references/failure-report.md`, `references/desktop-field-map.md`. The off-box signer: `signer/`.
Every setting: `config/CONFIG.md`.

## Install

**Claude Code (Desktop app, Code tab, or terminal):** add the REVXL marketplace, then install
`fewzhun-superengine` from the plugin picker. Open your workspace and say "set up fewzhun".

**On a server:** in Claude Code on the server, install the same plugin and say "set up the brain on
this server".

**Claude Desktop chat / Cowork:** the skills load, but search and approvals run Node on your
computer, which needs Claude Code.

## Requirements

- **Node.js 20 or newer** (local). A server install adds its own pinned Node when there is none.
- **Local:** about 650 MB of disk for the search engine and its model, once. Nothing else to sign up for.
- **Server:** Ubuntu 22.04 or newer, Claude Code signed in with admin rights (passwordless sudo) for
  the install, about 400 MB of memory per spoke kept loaded, Python 3.11 to 3.13 for the graph, Docker if
  your bot runs in a container. Optional: a GitHub notes repo (sync), Tailscale (phone access).
- **Server approvals:** a signer off the box: n8n (with your Telegram bot) or Node on your own
  computer. Pull request approvals need a read-only GitHub token for the notes repo.
- **Optional local graph:** Python 3.11 to 3.13 (Claude installs it for you if missing) and Claude
  Code's command line (`claude`; the one inside Claude Desktop works too).
- **Optional:** a Telegram bot, a Jev key. Python 3 (`python`, `python3` or `py`) for the failure report;
  without it, nothing is sent and the details stay in the workspace's `.fewzhun-superengine/reports/`.

## Compatibility

| | Claude Code (local) | Claude Code on a Linux server | Claude Desktop chat / Cowork |
|---|---|---|---|
| Skills | ✓ | ✓ | skills load; commands need Claude Code |
| Agents | ✓ (the careful build) | ✓ (the careful build) | none |
| Windows / Mac / Linux | ✓ / ✓ / ✓ | Linux only | — |

## Server: steps only the owner can do

The installer never does these; the setup skill turns each into a plain task and does the ones it
can on your yes: a read-only deploy key on GitHub, one firewall rule for your bot's Docker network,
a kernel setting for Claude workers' sandbox, a Tailscale sign-in for phone access, and putting your
bot's token in its container as a secret file.

## Privacy and safety

- Your notes stay yours: plain files in your workspace or your own repo. Fewzhun never pushes on its
  own: promote commits locally and stops. A push, or a pull request for GitHub approval, happens only
  on your separate yes, with your own GitHub access.
- Search runs on your machine; the index sits in local app data, never in a synced folder.
  `private/` folders and `<private>` text never reach search, a model, an approval card or a rule file.
- Every draft passes a safety scan (commands, unknown links, hidden characters, secrets and key paths)
  before it is written, and again before it counts. A hit blocks the note; nothing is redacted or forced in.
- A server listens only on its Docker host address (and optionally Tailscale), refuses a public or
  wildcard address in its settings, stores tokens only as fingerprints, and never logs a token.
- Nothing about your notes is sent to Joe. A failure report, if you choose to send one, holds only
  what failed and how, and you see it first. One exception: the weekly graphify check (about 2 to 6
  cents of your plan's usage, only in a week a newer graphify is out) tests it on built-in sample notes,
  and if that test or its install fails, or the newer version is not one this plugin was tested with, a
  short report (the versions, the failing step, the error line, your client id and the plugin version;
  never a note) goes to Joe on its own. Reports are sent only when this install has the reporting key;
  otherwise they are kept in the install's reports folder and `check` lists them.

## Works with workspace-superengine

Fewzhun is its own plugin and needs no other. The workspace-superengine plugin has small skills that
call Fewzhun when it is installed (and do their usual work when it is not); its Desktop pane (the
Approve buttons) will call Fewzhun the same way. `references/shared-format.md` is the format
contract: the shapes Fewzhun reads and writes, with a checksum of its `core/` folder so any change
shows. Until the pane ships, Desktop users approve in chat.

## Version

0.2.4. See `CHANGELOG.md`.

## License

MIT. See `LICENSE`. The graph page bundles three.js and 3d-force-graph (MIT); their licenses and
those of what they bundle are in `viewer/vendor/`.

Part of the [REVXL marketplace](https://github.com/joeoliveimpact/revxl-marketplace).
