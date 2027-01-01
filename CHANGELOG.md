# Changelog — revxl-marketplace

Marketplace-level changelog. For plugin-specific changes, see each plugin's own CHANGELOG.md.

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.1.139] ... 2026-12-31 (draft, not released; set the date at the merge)

### Added
- **workspace-superengine v0.17.0** ... the workspace overhaul (plan 10). `super-setup` is rebuilt,
with an upgrade and an undo for older workspaces. A Claude Desktop mod: a band above the chat and a side pane, with a
beginner mode. Suggestions of memories, rules and skills worth keeping, approved with one press. A last look before big
steps (`ready-check`), a backup for a start hook that fails, and problem reports that go to Joe by themselves unless
you turn them off. Closeout can feed lessons to Fewzhun when Fewzhun 0.2.5 or newer is installed. A live session summary
kept by a hook. The open tasks of the app you already use (Linear, Notion, Trello, Google Sheets and others) in the pane's
Tasks tab, through the new `task-tracker` skill. Crockpot, which keeps a session's prompt cache warm while you are away (off until you turn it
on; 8 to 48 hours, and a Smart Mode that stops finished sessions early). Full list in the plugin's own CHANGELOG.

### Changed
- **offer-architect v0.3.1** and **notebooklm-superengine v0.5.3** ... their skills now name the new workspace layout
(`.claude/rules/overrides.md`, per-session summary files) instead of the retired one. No
change to what they do.

## [0.1.138] ... 2026-12-31

### Added
- **editor-superengine v0.2.6** ... one hub with seven steps shows your one next thing. What's on screen is now a storyboard: every
line of your reel drawn on your own footage to keep, change or drop, with many new looks behind you, in front of you or full screen.
A side panel shows whose turn it is.

### Changed
- **editor-superengine v0.2.6** ... on the Sound Board every sound starts switched on: play the reel once, swap what bugs you, send.
Every board has the same top and the same button at the bottom.

### Fixed
- **editor-superengine v0.2.6** ... your marks and sounds survive a new cut, work from an old cut is never offered as finished, and
cards only show words and numbers you really gave. Cutouts keep a shirt solid between the arms, and renders no longer fill the disk.

## [0.1.137] ... 2026-12-30

### Added
- **editor-superengine v0.2.5** ... colour comes right after the cut and is picked in chat from one picture; the Grade
Board is there when you ask for it. The editor can use an NVIDIA graphics card: say "check the editor's setup" once to
turn it on. The boards come back by themselves after a restart, and three of them have panels you can resize.

### Fixed
- **editor-superengine v0.2.5** ... words that went missing or came back after a cut, pauses that crept from one Tweak
round to the next, and finished videos, sound mixes and colours lost when a later step failed. Sound effects sit under
the voice, and Claude is warned when a graphic would sit under Instagram's buttons.

## [0.1.136] ... 2026-12-28

### Changed
- **socialcrawl-superengine v0.5.3** ... name a platform and Claude searches that platform, every time. If the search
won't fit your session limit, it picks a smaller one there. The Voice-of-Customer combo now fits a normal session limit:
23 to 65 credits, counted at 125 at most, where it used to be counted at 618 or more. The key check on first use is free.

### Fixed
- **socialcrawl-superengine v0.5.3** ... Search news looks back as far as you ask ("last month", "past year") instead of
always one week, and combo prices are the same in the menu and the pane.

## [0.1.135] ... 2026-12-24

### Fixed
- **shortform-superengine v0.6.4** and **clawyer-superengine v0.1.3** ... on Windows their hooks no longer open Linux (WSL)
by mistake: they use Git's bash, or skip at once when Git isn't there. A slow or busy computer also gets more time before a
hook is skipped: 2.5 minutes at session start, 30 seconds for the others.

## [0.1.134] ... 2026-12-24

### Fixed
- **workspace-superengine v0.16.7** and **notebooklm-superengine v0.5.2** ... a stuck hook can no longer hold up a
session. Their hooks had no time limit of their own, so one that hung made the first message wait up to 10 minutes. A
start hook now stops after 2.5 minutes, enough for a slow or busy computer, and the others after 30 seconds. On Windows
they also no longer open Linux (WSL) by mistake: they use Git's bash, or skip at once when Git isn't there.

## [0.1.133] ... 2026-12-24

### Changed
- **socialcrawl-superengine v0.5.2** ... a plain search now opens on a short priced menu: search everywhere, a combo that
fits, or one platform you pick, with its lowest and highest price a page. Name a platform and it goes straight there.
Search news covers the last week, and on the desktop app the boxes for questions and links grow as you type.

### Fixed
- **socialcrawl-superengine v0.5.2** ... Post stats takes TikTok links, and the AI-visibility check says it asks Perplexity
and Grok, not ChatGPT. "Search everywhere" no longer starts with a price check that counted as a full search.

## [0.1.132] ... 2026-12-24

### Fixed
- **workspace-superengine v0.16.6** and **notebooklm-superengine v0.5.1** ... their hooks now start on Macs. The launcher
file is stored without permission to run, and a Mac refuses to start such a file directly ("Permission denied"), so the
session-start notes and other automatic steps could fail there. They now start through `bash`.

## [0.1.131] ... 2026-12-23

### Fixed
- **email-sequence-superengine v0.3.1** ... Claude can see the whole description of `email-show-up-sequence` again,
so it can match requests for show-up or pre-call emails. Its trigger phrases had been cut off.

## [0.1.130] ... 2026-12-23

### Changed
- **socialcrawl-superengine v0.5.1** ... in the SocialCrawl pane, pressing any call or combo opens a drawer that says in
plain words where it looks and what you get, asks for what it needs with an example, and shows the price beside one Run.
All 44 featured calls and 48 combos are explained, and the shared Target box is gone.

### Fixed
- **socialcrawl-superengine v0.5.1** ... Run no longer seems dead when nothing was typed: messages show beside the button
that was pressed instead of at the top of the list. Extract data from a page sends what to pull out, which SocialCrawl
requires, and Claude waits for a long creator search to finish instead of stopping early.

## [0.1.129] ... 2026-12-22

### Added
- **fewzhun-superengine v0.2.4** ... with signed approvals, the owner can now let one blocked call run once through the
signer (each n8n signer has to be updated in place first), and a pane can register itself as an approver through one
owner card (`approvals add-pane`, which only the pane's own program can run, never Claude). After an update from 0.2.2
the owner is told once that the guard moved to its lighter mode.

### Changed
- **fewzhun-superengine v0.2.4** ... on a content spoke the standard note build distills a source instead of restating
it and keeps real names: in a 20-pair blind test its notes won 16, up from 2. The first harvest reads the whole session history once and
drafts the strongest lessons first, up to 50, each linked to the sessions it came from.

### Fixed
- **fewzhun-superengine v0.2.4** ... an install from before 0.2.3 with nobody named to approve is asked once who approves
instead of refusing everything, an import card counts its sample right, search no longer finds "plants" for "plan" while
"deliver" still finds "delivery", and old records of blocked calls are cleaned up.

## [0.1.128] ... 2026-12-21

### Changed
- **socialcrawl-superengine v0.5.0** ... the full SocialCrawl catalogue (837 endpoints across 95 platform namespaces,
prices regenerated from the vendor's list) and a new pane with four tabs: Lookups, Suggested, Round-up and Settings.
The band shows once a message names SocialCrawl or a SocialCrawl call runs, opens a Details strip, and
`/socialcrawl-band` keeps it on or hides it. Once the session limit is reached, the guard now refuses the calls it
can't price up front (web monitors, cohort lookups). Settings has a bug-report choice (Ask each time, Automatic or
Off), and search research asks whether recency matters. Finished creator, discover and universal-search runs and
bulk review jobs stay readable at a full limit. Setup checks for Node.js (and Git for Windows on Windows) and offers
to install what's missing. The plugin also installs from its own repository.

## [0.1.127] ... 2026-12-14

### Fixed
- **workspace-superengine v0.16.5** ... `session-cold-takeover` now reads the open sessions of every account used on
this PC in the last 30 days, not only the one signed in now. Sessions on another account are summarised like the rest,
then kept open and listed to archive from the sidebar after switching accounts, because this account's tools can't
archive them. `--this-account-only` keeps the old behaviour.

## [0.1.126] ... 2026-12-14

### Removed
- **editor-superengine v0.2.4** ... two bad, mislabelled starter-pack sound effects (`count-tick.mp3`,
`swish-hit-short.mp3`) are retired. The library check deletes them from every install that still has them, so the
Sound Board stops offering them, and their credits rows are gone. The pack download moves to a rebuilt
`editor-sound-pack-v2.zip` without them, and a pack update now replaces untouched sounds instead of saving a second
`-2` copy of each.

## [0.1.125] ... 2026-12-14

### Added
- **doomsday-theme-pack v0.1.4** ... five animated versions of painted keepers: Wolverine + Deadpool,
Thor, Scarlet Witch, Doctor Doom and Loki (`/look sw-wd-live`, `sw-thor-live`, `sw-wanda-live`, `sw-doom-live`,
`sw-loki-live`). Their magic throbs, embers rise and lightning cracks when a reply lands. The stills stay; the pack
now has 32 themes, 10 of them animated.

## [0.1.123] ... 2026-12-14

### Changed
- **doomsday-theme-pack v0.1.3** ... the theme-picker skill now lists the 27 themes the pack ships, in the
gallery's five sections, so every `/look` it suggests exists. The README leads with Plugins > Add > Add marketplace >
Add from a repository > Sync, and says the pack works in Claude Desktop's Code tab only, not Cowork.

## [0.1.122] ... 2026-12-14

### Changed
- **doomsday-theme-pack v0.1.2** ... 22 new full-detail painted themes (Stillwood silhouette, ink wash, noir and colored
pencil) replace 14 older ones. Each is 8 stacked layers drawn still, since Desktop only plays motion in a single layer;
the art ships as plain files the plugin reads when a theme is drawn. An Animated section keeps Green Magic, Doom: Mask
Noir, Scarlet Witch, Hulk and a new animated Cyclops.

## [0.1.121] ... 2026-12-13

### Added
- **fewzhun-superengine v0.2.3** ... on a local install without signed approvals, the owner can let one blocked
call run once (`guard allow-once`, asked in the chat or the pane; never for recording an approval or turning the
guard off), workspace-superengine's pane can list every open approval and press notes and builds, and a
local harvest turns workspace-superengine's session summaries into drafts on one build approval. `draft --material`
takes a whole folder, `graph stats` measures a graph, and each model step has its own model, effort and price.

### Changed
- **fewzhun-superengine v0.2.3** ... search is about four times faster (one engine process per search: median 6.7 s
to 1.6 s on a 295-note spoke), scores each rephrasing on its own, and uses a re-measured floor of 0.85. The guard
now blocks only four dangers by default (recording an approval, changing owner-only settings, disabling the guard,
wiping the brain), with 0.2.2's rules kept as `guard.mode: strict`
(an updated unsigned install moves to standard; the owner keeps the old rules by approving
`config propose guard.mode strict`). Drafting makes one note per subject, the label
step has caps, an import sorts every file into In, Out or Needs your call, and the graph page's labels follow the
zoom.

### Fixed
- **fewzhun-superengine v0.2.3** ... a made-up word no longer finds notes, and a search with no hits exits 4; a first
config always names who approves; `graph view --json` works; Claude Desktop's own `claude` is used for drafting and
labels; private, scan-flagged, left-out and not-yet-approved vouched notes stay out of search and the rule files; and
a server's `graph.json` no longer shows a reader the titles of notes it hides.
## [0.1.120] ... 2026-12-13

### Fixed
- **doomsday-theme-pack v0.1.1** ... the Theme Gallery countdown no longer freezes. Desktop paused the clock's
self-running animation while the window was hidden, so it sat still and then ran hours behind. The clock is now a still
picture the plugin redraws every second from its own timer while the gallery is open.

## [0.1.119] ... 2026-12-12

### Changed
- **duet-setup v0.5.3** ... asks which apps they use most first, says which are connected and offers to connect the rest
with the current click path, and only then asks to look through them (read only). The open question is the fallback when
they'd rather not connect or say no to looking.

## [0.1.118] ... 2026-12-12

### Changed
- **duet-setup v0.5.2** ... looks at connected tools first. The first planning question names the apps it can see and
asks once, before reading anything, whether it may look through them to draft the work areas (read only). On yes it
proposes areas from what it finds; on no it asks the open question as before. It confirms a connected tracker instead of
asking cold.

## [0.1.117] ... 2026-12-12

### Changed
- **socialcrawl-superengine v0.4.4** ... a slimmer band. On Claude Code Desktop the SocialCrawl band above the message
box is one thin row: a small ring for the session's spending, then credits left, the limit and Usage on one line, 26
pixels tall instead of a three-line card. Light and dark mode both kept; the terminal is unchanged.

## [0.1.116] ... 2026-12-12

### Changed
- **duet-setup v0.5.1** ... neutral install wording. SKILL.md and the plugin README now say to find duet-setup in
your plugins, and to add the marketplace you were given first if it is not there (for example joeoliveimpact/duet-setup,
or your coach's marketplace), instead of naming the REVXL marketplace.

## [0.1.115] ... 2026-12-11

### Added
- **doomsday-theme-pack v0.1.0** ... new plugin: eighteen animated Claude Desktop themes from the
Doomsday universe in one `/look` switcher, Doom on by default. Each scene breathes while Claude works
and celebrates when a reply finishes; all are under Desktop's 119,000-character safe line and were
checked live. Above the message box, the Avengers: Doomsday logo over green magic flames opens the Theme Gallery:
preview cards under DOOM and HEROES, one-click switching, Surprise me, a switch to hide the band, and a
countdown to the December 18 release that sits at zero for the opening week. `/look` switches by name and
opens the gallery. Theme only: no file, network, environment or command access. One skill, `theme-picker`, gives the exact `/look`
line for the theme the person wants and walks a theme that doesn't show.

## [0.1.114] ... 2026-12-11

### Changed
- **duet-setup v0.5.0** ... one kind of rule. Channel Rules saved in memory are gone: every lasting rule, account-wide
or for one channel, is a Duet Rule card the person accepts, and it then shows in Settings, then Rules. Channel
instructions are rewritten from Anthropic's prompting guides to instruct (job, context, how to do the work well, what
good looks like) and never repeat a limit. The checker warns on a Hard rules list or capitals for emphasis.

## [0.1.113] ... 2026-12-11

### Changed
- **duet-setup v0.4.1** ... audit fixes. Rule cards (Settings, then Rules) are named apart from a channel's Rules;
plan, region and limit facts give way to a pointer to Duet's own Usage page and Help Center; the instructions checker
runs on Duet's cloud computer with an exact len() fallback; tools are named in full; one version source; the README
demo placeholder is gone.

## [0.1.112] ... 2026-12-11

### Changed
- **duet-setup v0.4.0** ... rebuilt on Duet's official docs and Joe's live checks. Duet now messages or starts a
Claude Code session and reads its answer itself, so the Relay page, the bridge: reply route and the session-id check
are gone, and the master session is optional. Adds the way into Duet (claude.ai/duet or the Duet app, shown as
Everything), installing the plugin on the claude.ai side, turning on Duet's access to Claude Code, the Team Remote
Control setting, account-wide Rule cards, and costs and plans. Linear tool names settled; no [UNCONFIRMED] marks left.

## [0.1.111] ... 2026-12-09

### Added
- **fewzhun-superengine v0.2.2** ... a brain on a computer can now build its own graph of how its notes connect
(graphify, installed in its own folder, with the price shown first), keep graphify current with a weekly check, and
show the graph in an offline page: a 3D map with three layouts that you can search, filter and read, with the path
between two notes.
- **fewzhun-superengine v0.2.2** ... the graph page shows the whole hub, one spoke or any combination, with bridge lines
between spokes that share an idea. Every session start writes `cli.json` (the command-line path and version) so
workspace-superengine can find Fewzhun; tests lock the commands workspace-superengine runs; setup answers to "set up the
Fewzhun system" and "set up Fewzhun on my vault".

### Fixed
- **fewzhun-superengine v0.2.2** ... the nine problems a client walk-through found, among them an approval answered
outside the brain folder that was lost, guard blocks on harmless commands, and search matching unrelated notes. A graph
build on Windows no longer fails on long note paths, and a big first build on the owner's computer no longer stops at a
time limit (a server keeps its limit). The related-notes walk was measured (a fixed test on three workspaces found no
gain) and stays off. graphify's weekly update switches only to versions this release was tested with; the graph page
opens from `graph view --open`; a computer with only Claude Desktop can build graphs. A question about several things at once no longer finds nothing, and the guard treats `findstr` as a plain read. Catalog bumped to 0.1.108.

## [0.1.110] ... 2026-12-09

### Fixed
- **workspace-superengine v0.16.4** ... two `session-cold-takeover` fixes from the 12.09.26 run. An idle session
no longer shows as busy because the app wrote bookkeeping lines into its transcript, and `plan.py` now finds the
reader notes when it runs from a different folder than the prepare step. Before, every session came back
"notes missing: not safe to archive". Catalog bumped to 0.1.110.

## [0.1.109] ... 2026-12-08

### Fixed
- **workspace-superengine v0.16.3** ... `session-cold-takeover` now finds the Desktop session store when the app
keeps its data in `%LOCALAPPDATA%\Claude-Data\claude_<profile>\` instead of `%APPDATA%\Claude\`. Before, the
inventory step stopped with "No session store" on those installs (ARREX-87). Catalog bumped to 0.1.109.

## [0.1.108] ... 2026-12-08

### Fixed
- **workspace-superengine v0.16.2** ... session-closeout no longer runs `git add -A` at its commit step. It
commits only the files this session wrote, found by the new `scripts/session_files.py` from the session's
transcript, and asks about any other changed files instead of committing another session's work under this
session's message. Catalog bumped to 0.1.108.

## [0.1.107] ... 2026-12-07

### Fixed
- **workspace-superengine v0.16.1** ... five fixes to `session-cold-takeover` found in its first run:
the decision check now fails loudly and accepts quoted words, the successor top session is detached so it
survives the takeover session's archive, the auto-mode archive resend is documented, and the guard test
proves the summaries-only rule. Catalog bumped to 0.1.107.

## [0.1.106] ... 2026-12-07

### Added
- **workspace-superengine v0.16.0** ... new skill `session-cold-takeover`: it reads idle Claude Code Desktop
sessions' transcripts on disk instead of waking them, writes a report of what each workspace decided and left
open, and after one approval round archives them and leaves one live top session per workspace. New
`takeover-reader` agent and `takeover-guard` hook, which lets that agent write only its own new summary file.
Catalog bumped to 0.1.106.

## [0.1.105] ... 2026-12-04

### Fixed
- **fewzhun-superengine v0.2.1** ... the command-line scripts moved from `bin/` to `cli/`, so turning the plugin on
no longer puts them on PATH in every session. The plugin no longer ships a file named `claude` (the server installer
names its graph shim at install time), and the search engine's pinned package files moved into `engine/`. The
skills, the installer, the server units and the guard use the new paths. Catalog bumped to 0.1.105.

## [0.1.104] ... 2026-12-03

### Added
- **fewzhun-superengine v0.2.0** ... new plugin: a notes brain for a business and its AI agents. It replaces the
unreleased fewzhun-box-superengine 0.1.0 with one engine that runs the same way on a computer or a server, and
builds spokes (groups of notes on one topic) only when asked. Each note is approved in the chat, in Telegram or by
merging a GitHub pull request, by named approvers. Search runs on the machine, by meaning and keyword together, with
no token cost. Notes carry ids and tags. The rules generator writes the rule files agents follow and never overwrites
a hand-kept file. Jev is optional and runs in shadow mode only. Catalog bumped to 0.1.104.

## [0.1.103] ... 2026-12-02

### Changed
- **socialcrawl-superengine v0.4.3** ... on Claude Code Desktop in light mode, the SocialCrawl band's dial and
the pane's cards, headings, chips and endpoint rows now switch to light colors; dark mode and the terminal look
the same as before. The band above the prompt now sits correctly beside other plugins' bands on current Claude
Code, and keeps working on older versions.

## [0.1.102] ... 2026-11-20

### Fixed
- **clawyer-superengine v0.1.2** ... setup now installs its document libraries on a Mac with Homebrew's Python,
and no longer reports freshly installed libraries as missing on Windows or Mac. Both were found by a new test
that runs Clawyer's setup on a real Mac and a real Windows machine whenever Clawyer changes.

## [0.1.101] ... 2026-11-19

### Changed
- **clawyer-superengine v0.1.1** ... every court case Clawyer cites is now checked against a free public
case-law database, so a made-up citation fails before it reaches a draft. Setup finds Python, installs it
if missing, and installs the other free tools after one yes. A new step offers the court's own self-help
page, calendar, documents and email, one at a time. Reviewer helpers now read the case's own state and
kind of case first, and the README says plainly what stays on the computer and what is sent out.

## [0.1.100] ... 2026-11-19

### Added
- **clawyer-superengine v0.1.0** ... new plugin: runs a self-represented legal matter in the person's own folder.
Setup asks five plain questions (state, county, court, a matter name, the kind of case), writes the case
files and installs the free document tools. A 15-reviewer council checks every document from the other
side or the court, a verification gate blocks unchecked facts, and a premortem runs before anything goes
out. Built on pro-se-firm v1.7.0 by Mic H. (MIT). Mississippi doctrine is labelled as an example for
other states. Not a lawyer and not legal advice.

## [0.1.99] ... 2026-11-18

### Changed
- **carousel-superengine v0.6.0** ... `carousel-templates` can turn a coach's finished carousels, or one
reference carousel, into a kit of reusable slide layouts in their own brand (reference picks come from the
Content Goldmine dashboard when there is one), and workspace render builds from a saved template or kit
instead of redesigning. The brand name is set once (`{{BRAND_SLUG}}`, by setup or brand-brain). The nine
skills that can fail carry the failure report, and `carousel-review` is listed in the router and README.

## [0.1.98] ... 2026-11-17

### Changed
- **editor-superengine v0.2.3** ... motion scenes get their own build step with a Motion review
board, checked at every common frame rate. The Beat Map can hide private details in B-roll with
blur or black boxes that every render applies, and screenshots work as B-roll. Sound effects are
levelled on their own, and the mix always reaches the master. The Cut Board handles ad-libs,
and the hub opens a new reel without switching to another one.

## [0.1.97] ... 2026-11-16

### Fixed
- **socialcrawl-superengine v0.4.2** ... the catalog description and README row now say what the
plugin itself says: paid calls count against a silent session limit, and a few calls it can't
price (batch jobs, batch scrapes, web monitors, cohorts) are counted at 0. No plugin change.

## [0.1.96] ... 2026-11-16

### Fixed
- **socialcrawl-superengine v0.4.2** ... every hand-written credit price in the skills and
references now matches the price list: about 180 quotes that were lower than the real maximum
are corrected, and a new check stops a too-low price from shipping again.

## [0.1.95] ... 2026-11-16

### Removed
- **shortform-superengine v0.6.3** ... removes its own SocialCrawl credit guard, the hook that
showed an "Allow?" box before SocialCrawl calls of 5 credits or more and every 15 credits after.
That box stalled scheduled tasks, where nobody is there to click it. SocialCrawl spending is now
guarded only by socialcrawl-superengine, which never asks.

## [0.1.94] ... 2026-11-11

### Fixed
- **duet-setup v0.3.1** ... fixes from a live test in Duet. Channels are made with a create_project
tool, and a channel can message the main chat directly. Each chat writes only its own memory,
and channels read the main chat's, so the routing map now lives only there, with no tracker copy.
Quiet hours are described as Duet's own setting, a lapsed sign-in as a Reconnect card, and a new
connector as reaching each chat at its next fresh session.

## [0.1.93] ... 2026-11-11

### Changed
- **editor-superengine v0.2.2** ... the Beat Map is rebuilt: one beat at a time, with a small
sketch of each layout and a timeline of the whole reel. Captions now use real fonts at real
weights (19 new font files ship with the plugin). Marked words are used exactly as marked, and
rebuilding a Beat Map keeps the picks already made. Boards open in Full view inside the editor
hub in place of a separate tab. The picture-match check no longer blocks footage that was not
recorded at 30 frames a second.

## [0.1.92] ... 2026-11-11

### Added
- **duet-setup v0.3.0** ... new plugin: sets up Claude Duet from its main chat, with a coordinator
you name, channels that each do one kind of work with their own instructions and Rules, one
routing map, a task tracker, and an optional link to Claude Code.

## [0.1.91] ... 2026-11-11

### Changed
- **socialcrawl-superengine v0.4.1** ... one band button, **Open SocialCrawl**, opens one pane with
five tabs (Endpoints, Combos, Suggested, Round-up, Settings), and the band shows from the start of
a session once SocialCrawl is set up. The session limit and a new transcript setting live in
Settings: with Blocked saved, the guard refuses every call that pulls a transcript. Credits come
back: after a call returns, the guard reads SocialCrawl's free ledger and swaps the call's hold
for what was charged, shown on the band as Usage. Nothing the plugin tells a user asks them to
type a command, and the unused `setup/setup-key.*` helpers are gone.

## [0.1.90] ... 2026-11-11

### Fixed
- **editor-superengine v0.2.1** ... three fixes from the first full run of 0.2.0. The first cut no
longer drops a frame for footage recorded under 30 frames a second (24 and 25 fps cameras and
phones), which had stopped the cut with a frame-count error. First-time setup on Windows no
longer stops after a Python install that worked, and setup's failure messages now say what
really failed. The Editor Cockpit and the editor hub no longer tick Motion before it is done.

## [0.1.89] ... 2026-11-08

### Changed
- **editor-superengine v0.2.0** ... from 3 skills to 15. The editor now installs and checks its
own tools (editor-doctor), checks the camera and mic before recording, and the client cuts on the
Cut Board and fixes the cut on the Tweak Board, from one recording or several. After the cut:
burned-in captions, on-screen design with 19 scenes, B-roll, colour on the Grade Board, sound and
music on the Sound Board, a cover, trial reels, and an editable timeline for Resolve or another
editor. Saved styles carry a client's look from reel to reel, and style-decoder turns a reel they
like into a style. Also caption-writer for the post caption and reel-teardown for a posted reel.
Third-party notices are in `plugins/editor-superengine/LICENSES/NOTICE`; GSAP is under its own
Standard licence (`runtime/gsap/GSAP-NOTICE`).

## [0.1.88] ... 2026-11-03

### Changed
- **socialcrawl-superengine v0.4.0** ... the credit guard never raises a prompt: every paid call
is counted silently against one limit, the session budget set in the new Budget pane or else the
automatic cap, for every session, Desktop routine and `claude -p` run alike. A mod adds a band
with this session's spending, the Budget, Endpoints, Suggested and Round-up tabs, a balance
status line and a toast per counted call. All three skills offer the standard failure report.
The optional Jev helper can run through a key-injecting proxy (`JEV_API_BASE`), and every Jev
request asks for zero data retention.

### Fixed
- **validate.py** ... a hook script name now ends at a word boundary, so a `.json` or `.jsonl`
name in a hooks.json description no longer reads as a missing `.js` script.

## [0.1.87] ... 2026-10-15

### Changed
- **shortform-superengine v0.6.2** ... the Content Goldmine now reads the comments and can draft
replies. The page moves to dashboard v0.2.2: an honest check line, a notice instead of a blank
Lead magnet board, engagement asks tagged on the Benchmark, and a Reply Queue that keeps every
weekly run. After the page is published, Claude sorts this pull's comments into five more groups
and checks a sample, then the page is published again. On a yes, reply drafts answer questions
under competitors' posts in the client's own words only, checked word for word. content-goldmine
offers the standard failure report, and an en dash between a comment ask and its keyword is now
caught.

## [0.1.86] ... 2026-10-15

### Added
- **Client failure reporting is a standard.** `docs/client-reporting.md` sets out the failure report
every client plugin and skill that can fail must offer: what a report carries (plugin, version,
skill, failed step, error line, client id), what it never carries (credentials, client content),
and the block to paste into each SKILL.md. `scripts/templates/report_to_joe.py` is the shared
reporter each plugin copies, changing only `DEFAULT_LOCAL_DIR`; its `--selftest` runs 125 checks
and never touches the real relay. Reports go through the n8n relay `revxl-client-report-relay`
into Drive `REVXL Client Reports/<plugin>/<client_id>/`. Linked from `docs/plugin-conventions.md`.

### Changed
- **higgsfield-superengine v0.1.6** ... uses the shared reporter, and the hf-generate and
higgsfield-setup failure reports now say which skill and step failed and quote the error line.

## [Unreleased] ... 2026-10-14

### Added
- **The validator now fails when an update adds a required plugin.** `scripts/validate.py`
gained a `dependencies` section, and CI runs it as its own job. Measured 10.13.26: when a
plugin update starts listing another plugin under `dependencies`, Claude Code never installs
that plugin on any update path (CLI, git auto-update, the Desktop plugin screen), and the next
session switches the updated plugin off, so it disappears for the client. A plugin's first
release may still list any dependency. Every later release is compared with origin/main and
fails if it lists a dependency name the released version did not (in `plugin.json` or its
`marketplace.json` entry). Changing a version range or removing a dependency is fine. No
plugin version changes, so no catalog bump.

## [0.1.85] ... 2026-10-13

### Fixed
- **workspace-superengine v0.15.3** ... five bug fixes and a drafts safety rule. `/session-continue` no longer
mistakes a cleanup or curator Checkpoint entry for a half-finished closeout.
`/workspace-cleanup` moves junk to the recycle bin instead of deleting it.
`/workspace-add-hook` builds hooks that really block (exit 2) and checks the settings
file before keeping it. "Am I behind?" now asks before updating anything, and the
cache cleanup script runs. `/session-closeout` puts the new Checkpoint entry above
the newest one instead of failing on the first `---`. `/workspace-cleanup` lists every draft
and never moves one on "all" or a category pick; a draft marked published or shipped is
offered a move, and any draft moves only when picked one at a time.

## [0.1.84] ... 2026-10-08

### Fixed
- **socialcrawl-superengine v0.3.1** ... a safety release for the credit guard (the check that
prices and counts every paid SocialCrawl call). It now watches the PowerShell tool as well as
Bash: a SocialCrawl call through PowerShell always asks first (and is refused when nobody is
there), and the message says to use the Bash tool, where plain calls are still counted quietly.
The session count moved to its own file under `~/.claude/revxl/sessions/`, so another plugin
writing the old TEMP file can no longer overwrite it. Every wait the guard makes now ends
within 7 seconds, well under the 10 seconds after which Claude Code would let the call run
unchecked.

## [0.1.83] ... 2026-10-08

### Added
- **higgsfield-superengine v0.1.5** ... you pick how much each chat may spend, and you see it above the prompt.
- **A cap box per chat.** The first paid job in a chat asks how much this chat may spend: $5, $10, $20, or Not now. Jobs under that amount just run; Not now sends nothing. Until you pick, the old limit applies (at most $5 per 24 hours, with a pop-up for anything bigger).
- **A spend band above the prompt** shows this chat's spend against its cap (before you pick one, against the 24-hour limit), with buttons to raise it (+$5, ×2), go back to $5, or open Details: this chat's jobs (open a finished picture or video), spend by model, and your Higgsfield balance. A reopened chat that already picked a cap or spent shows its band again.
- **Only your clicks change the cap.** Claude is blocked from setting it with a command.
- **Where the band doesn't show** (Cowork, VS Code, WSL, Claude Code older than 2.1.287, or mods turned off), the $5-per-24-hours limit and the per-job pop-up still protect your spending.

## [0.1.82] ... 2026-10-08

### Added
- **stories-superengine v0.1.0** ... new plugin: Instagram + Facebook Stories for coaches.
Lead-magnet story sets and the coach's own words become 1080x1920 frames in Instagram's native
text look, checked before the coach sees them (text off the screen or under Instagram's bars is
blocked), then scheduled as one Metricool story post on Instagram + Facebook (connector or
composio) or posted to Instagram directly, only after the coach says go. Also quote cards and the
shared brand-brain. brand-brain added to `scripts/sync-brand-brain.py` destinations.

## [0.1.81] ... 2026-10-08

### Fixed
- **shortform-superengine v0.6.1** ... with socialcrawl-superengine also installed, both
plugins' credit guards wrote to the same running-total file, and shortform's guard wiped
the SocialCrawl balance check and any pending asks. Shortform's guard now keeps its own
file, so the two no longer interfere.

## [0.1.80] ... 2026-10-07

### Changed
- **socialcrawl-superengine v0.3.0** ... prices now come from the vendor's own 10-06
catalogue (645 endpoints across 68 platforms), including the endpoints that bill per post
or per row. Paid calls no longer ask one by one: each is priced up front and counted
against a silent session cap (the smaller of 500 credits or a quarter of your balance),
and the plugin asks when a call would cross the cap or can't be priced. In a session where
nobody is there to confirm, a paid call is refused and nothing is counted. Research
options now say what they pull, and a "what are people saying" ask always offers the
search-everywhere option. One key box sets up both keys, and no instruction prints a key.
An optional helper (Jev, on your own OpenRouter key) can pick the option for you; without
it you choose from the menu.

## [0.1.79] ... 2026-10-07

### Added
- **gokollab-community-superengine v0.1.4** ... Google Drive transcript lookup now works
through the Composio CLI as well as the gws CLI. Clients who already connected Google Drive
in Composio don't need to install gws.

## [0.1.78] ... 2026-10-07

### Fixed
- **gokollab-community-superengine v0.1.3** ... on a Mac the bundled clientclub CLI and
its token helper failed with "permission denied" because they were stored without the
executable flag. They are now executable, and every run re-applies the flag and clears the
macOS quarantine, so updates can't break it again.

## [0.1.77] ... 2026-10-07

### Fixed
- **workspace-superengine v0.15.2** ... the Vault call ledger line in revxl-vault-search
had a misplaced newline, so a copied command wrote a broken first line, and brain-nudge
stopped for good at the first line it could not read. The command now writes one clean
line, and brain-nudge skips an unreadable line instead of stopping.

## [0.1.76] ... 2026-10-06

### Added
- **shortform-superengine v0.6.0** ... the Content Goldmine. After a competitor pull,
say "run the goldmine" and it builds a dashboard of what broke out in your field, with
the hooks, topics and lead magnets behind it, saved as a page in your project and
published as a private Artifact in your own account. The dashboard is downloaded at a
pinned version, never bundled. The only paid step (comments) always asks first, with
three depth levels and their prices. Reels now use the Goldmine data by default: the
0.5.0 mid-reel Goldmine question is gone, and a one-off counts only when you ask for it. Long project folders on Windows work with no machine setting changed.

## [0.1.75] ... 2026-10-06

### Changed
- **shortform-superengine v0.5.0** ... the five Legit Content Skills (hook, rehooks,
viral, angles, polarize) join the plugin, and reel-scripter becomes the conductor that
calls them step by step and pauses for the client at every checkpoint. Plugin hooks keep
it honest: a skill counts only when it really runs, Step 1 (angles) always runs, a
checkpoint is never crossed without the client, the final script's storyboard is checked
on every save, and an unfinished script is saved as a draft instead of the final file.
The five skills still work on their own. Hooks start Python through a launcher and stay
silent on a machine without Python. Also ships the unreleased 0.4.2: the Step 4b
structure gate, the "cut this reel" handoff to editor-superengine, and the weekly pulse
fixes (a 7-day floor, full paging, "retry the failed handles"). Behaviour change from
0.4.2: txt transcripts now count toward coverage, so hook and theme tables shift on
projects that have them.

## [0.1.74] ... 2026-10-05

### Fixed
- **higgsfield-superengine v0.1.4** ... a lighter safety guard, so it works on a Mac.
- **Paid jobs run on a Mac again.** The guard refused every job on Mac's Claude desktop app, because it looked for the job in Claude's session record a split second before the app wrote it there. That check is gone. Nothing was ever charged; jobs simply couldn't run.
- **The guard keeps only what protects your money:** every job is priced first, anything over the safety cap asks for your OK, and Claude can't go around the plugin to Higgsfield directly. It now also asks (instead of refusing) when Claude's app is in its "bypass" mode.
- **No more screen guard.** It got stuck on during a Mac setup. Setup now simply tells Claude not to look at the screen while your API key is showing.

## [0.1.73] ... 2026-10-02

### Added
- **higgsfield-superengine v0.1.3** ... works on a Mac.
- **The safety guards run on a Mac.** Before, the plugin started its spend guard with a Windows-only command, so on a Mac every paid job was refused and the screen guard was off. Now a small Mac launcher starts the same guard, and only one guard ever decides on each computer.
- **Setup finds Python on a Mac** the same way the other REVXL plugins do (a version check; Homebrew installs it if missing). The key is kept in the Mac Keychain.
- **The skills have a full Mac path**, not a "beta, stop after the price" note.

## [0.1.72] ... 2026-10-02

### Fixed
- **higgsfield-superengine v0.1.2** ... two fixes from the v0.1.1 live walk.
- **The price quote now says when a pop-up is coming.** A job over the client's spend cap used to show "no OK needed" in the quote, then asked anyway at submit. The quote now checks the cap too.
- **Video edits are priced at Higgsfield's real rate.** Seedance 2.5 edits use the 0.6x video-input token rate, confirmed against real billing, so a 5.5 s edit shows about $3.66 instead of $6.10.

## [0.1.71] ... 2026-10-01

### Fixed
- **higgsfield-superengine v0.1.1** ... safety and prompting fixes after a client project
burned credits on unreviewed prompts (JOI-016, 09.30.26).
- **Spend guard:** a paid job is stamped only when the session's own transcript shows that
exact submit as the pending tool call. A hand-built hook event or a background script can no
longer approve spend. The guard also refuses a paid job unless:
  - the model's notes were read;
  - a prompting skill was loaded;
  - the client saw the exact prompt word for word and replied.
- **Pricing:**
  - Video edits are priced on the uploaded clip's real length, so a 5.5 s edit shows about
$6 instead of $30.51.
  - Seedance 2.5 no longer forces an ask for sound (measured: same price on or off).
  - The Flare ceilings were brought down toward the measured charges.
- **Prompting:**
  - A new recipe for adding objects to live footage, effects on black for compositing, and
output checks.
  - Numbered reference manifests, so references stop fusing into one object.
  - Seedance 2.5 and Genjutsu go up to 1080p.
  - Seedance 2.0 uses the documented `<<<image_N>>>` tokens.
  - Qwen, Hailuo and LTX defaults were corrected.
- **Hardening from an adversarial review:**
  - Guarded paths are normalized.
  - The guard refuses scripts that wrap it.
  - It reads the whole session log, not just the end.
  - A "never sent" refund is refused after a job really ran.
- **Known limit:** a deliberately disguised script could still get past the guard. Moving
approval out of Claude's reach is planned for v0.2.

## [0.1.70] ... 2026-09-30

### Added
- **higgsfield-superengine v0.1.0** ... first release. Makes Higgsfield image and video
generation easy just by talking to Claude, through the Higgsfield REST API on the client's
own API key. 8 skills: setup (hidden key box, screen guard while the key is visible),
generate, image and video prompting, static ads, UGC video ads, product shots and
thumbnails. Every paid job is priced first; a spend guard holds jobs to a cap and asks
before anything over it. Failure reports go to REVXL only when the client says Send.
Windows-first; the Mac key box is beta and untested.
- Known in this release: the recorded cost of a job is a ceiling and runs higher than the
real charge (measured 09.30.26: Flare 1k/low $0.02 against $0.12 recorded; Seedance 2.5
480p 4 s $0.58 against $0.90, sound on or off). Approval pop-ups need a permission mode
that can ask: in bypass mode the guard refuses instead. Seedance 2.5 now reaches 1080p on
the API (Higgsfield docs 09.30.26); the plugin's references still say 720p.

## [0.1.69] ... 2026-09-25

### Fixed
- **notebooklm-superengine v0.5.0** ... auth failures route to `/notebooklm-setup reauth`
(Claude runs it; the user only signs in) instead of relaying the CLI's `notebooklm login`
hint, which broke on Windows when Playwright's pinned Chromium build was missing. Setup now
signs in through Google Chrome by default on Mac and Windows, then Edge on Windows, then
bundled Chromium as the last resort.

## [0.1.68] ... 2026-09-09

### Added
- **booking-bandit v0.0.1** ... first entry in the catalog. A skeleton release only:
plugin manifest, README, changelog, MIT license and one placeholder `bb-draft` skill,
published so the plugin is installable and version-tracked before any drafting logic
exists. Booking Bandit drafts Instagram DM replies in a coach's own voice so more
conversations turn into booked calls; the drafting agent and the setup, inbox-polling,
send and tuning skills land in later releases.

## [0.1.67] ... 2026-09-08

### Fixed
- **shortform-superengine v0.4.1** ... the bundled `socialcrawl` API skill, dropped
in 0.4.0, is restored (its `SKILL.md` plus 12 platform references) and retrofitted
to the routing gate: a `## Prereq (E0)` door on the API key, and four terminal-path
blocks (call made, no key, credits short, call failed) behind two new registry
rows, E25 and F10. The ruling it encodes: the research method, the templates and
the guidelines live in shortform-superengine, and socialcrawl-superengine, when
installed, executes the searches.

## [0.1.66] ... 2026-09-08

### Added
- **shortform-superengine v0.4.0** ... the no-dead-end release. A front door
(`start shortform`) and a compass (`what's next in shortform`) that reads the
journey file and ranks two to four moves from wherever the client actually is;
a new `content-plan` skill that builds a weekly pool of 7 to 15 source-tagged
ideas from four sources (the field, the client's own material, fresh signals,
the audience); a `## Terminal paths` section in the top third of every skill,
so the routing survives a context compaction instead of falling off the end;
a sixth CI section, `routing`, that fails the build when a block sits past the
cut, cites no ledger id, or offers an endpoint the table does not name; a
hand-owned SocialCrawl endpoints table; and one state file per brand at
`~/.claude/shortform-superengine/state/<brand>.json` that every skill reads at
the start and writes at the end.

### Changed
- **shortform-superengine v0.4.0** ... the bundled `socialcrawl` skill is retired
to a reference (`skills/_shared/references/socialcrawl-endpoints.md`); deeper
plays live in socialcrawl-superengine and the plugin refuses them in writing
rather than faking them. The Topic Pool mode moved out of `reel-scripter` into
`content-plan`. Vault calls go through the 0.15.0 contract, so this release
requires workspace-superengine 0.15.1 or later for live Vault pulls and runs on
the bundled references without it.

### Removed
- **shortform-superengine v0.4.0** ... the three shortform entries in
`TOKEN_CEILING_WAIVERS`. All nine SKILL.md files are now under the 20,000-byte
compaction ceiling on their own.

## [0.1.65] ... 2026-09-08

### Changed
- **workspace-superengine v0.15.1** ... the `brain-nudge` nudge now asks for a
`Vault: skipped (...)` line, the wording `revxl-vault-search` itself prints. The
plugins' own trigger points still print `Brain:`, and the hook reads the call
ledger rather than the line, so either spelling satisfies it.
- **workspace-superengine v0.15.1** ... the skill map gains the bare frontmatter
spellings the Skill tool also accepts (`reel-scripter`, `lm-create`,
`lm-inspired-by`, `lm-revamp`, measured 09.08.26) plus the three shortform skills
shipping in 0.4.0 and 0.5.0, so no second update is needed when they land.

### Added
- **workspace-superengine v0.15.1** ... a session-start update notice. It names any
installed plugin the marketplace clone on the machine has moved past, one line
each. Its limit: it needs that clone present locally and prints nothing without
it. Read only, silent on every doubt, Desktop and Code only.

## [0.1.64] ... 2026-09-07

### Added
- **workspace-superengine v0.15.0** ... the `brain-nudge` hook. PostToolUse on `Skill`
records which of the 30 content-drafting skills (29 generators plus the email story
intake) ran; PreToolUse on `Write|Edit` adds one line of context when no Vault call has
been logged since it started, asking for a `revxl-vault-search` call or the
`Brain: skipped (...)` line. Once per generator run, never blocks, silent on every error.
Cowork does not load plugin hooks, so it is Desktop and Code only. `revxl-vault-search`
also learns an `angles: a; b; c` hint: a calling plugin's recipe terms become the search
variants instead of rewrites the skill invents. Rebuilt from the closed PR #56 onto the
renamed skill; this is the release lead-magnet 0.2.0, profile-optimization 0.2.0,
offer-architect 0.3.0 and email-sequence 0.3.0 name as their floor.

### Fixed
- **workspace-superengine v0.15.0** ... the `revxl-vault-search` request templates now carry the caller's spoke on every search, note and related call; before, the field was described in prose only and was dropped in practice, so a plugin naming `email-reference-library` could be answered from the key's default area.

## [0.1.63] ... 2026-09-05

### Added
- **email-sequence-superengine v0.3.0** ... the email engine checks the Brain before it drafts. Nine content skills each carry one named trigger that invokes `workspace-superengine:revxl-vault-search` against the `email-reference-library` spoke (a corpus of successful marketing emails) and takes STRUCTURE only ... sequence shape, subject-line patterns, open and close moves ... never a line of source copy. New `references/vault-api.md` carries the wiring: spokes, invocation, the vault's copyright rule verbatim, one recipe per generator, cache, budget, evidence line, degrade. `email-setup` runs the skill's connection test. Requires workspace-superengine 0.14.0 or later for live pulls.

## [0.1.62] ... 2026-09-05

### Added
- **offer-architect v0.3.0** ... Brain wiring. A new `references/vault-api.md` names the
  `frameworks-reference-library` spoke and carries the copyright rule verbatim (structure
  and ideas only, never quoted or closely paraphrased, cited as the source of the idea
  and not the words). `build-value-stack`, `price-matrix`, `finalize-offer` and
  `build-offer-blueprint` each invoke `workspace-superengine:revxl-vault-search` once at
  a named step before drafting and print a `Brain:` evidence line; `intake-coach` runs
  the connection test. `plugin.json` gains the `$schema`, `homepage` and `license`
  fields it was the only catalog plugin missing.

## [0.1.61] ... 2026-09-05

### Added
- **profile-optimization-superengine v0.2.0** ... both audits (`profile-fb-audit`, `profile-ig-audit`) gain a Step 2.5 that checks the RevXL Brain once, after intake is locked and before the first recommendation: `content-strategy` at `depth=med`, which is 1 search and at most 2 note reads, so the plugin's cap is met by construction. New `references/vault-api.md` carries the spoke and its wrong-vault guard, the two recipes, the cache rule, the budget arithmetic, the evidence line and the degrade rule; `profile-setup` runs the connection test. Every call goes through `revxl-vault-search` (workspace-superengine 0.14.0), so the plugin holds no key ladder, no curl and no endpoint. A Brain hit never overrides a bundled rule.

## [0.1.60] ... 2026-09-05

### Added
- **lead-magnet-superengine v0.2.0** ... the three build doors (`lm-create`, `lm-inspired-by`, `lm-revamp`) each check the RevXL Brain once, after the brief is locked and before the first draft line: `frameworks-reference-library` at `depth=med` for structure and step sequence, then `content-strategy` at `depth=low` for hooks, titles and CTA language ... 2 searches + 2 note reads per step, inside the plugin's cap. New `references/vault-api.md` carries the spokes, the six recipes, the cache rule, the budget arithmetic, the evidence line and the reference library's structure-and-ideas-only copyright rule; `lm-setup` runs the connection test. Every call goes through `revxl-vault-search` (workspace-superengine 0.14.0), so the plugin holds no key ladder, no curl and no endpoint.

## [0.1.59] ... 2026-09-05

### Changed
- **carousel-superengine v0.5.0** ... Brain calls go through `revxl-vault-search` (workspace-superengine 0.14.0): the wiring doc keeps its carousel specifics and drops its own key ladder, curl blocks and error table; carousel-create's two triggers invoke the skill by name; the `content-strategy` spoke is named explicitly; carousel-setup runs the skill's connection test.

## [0.1.58] ... 2026-09-05

### Changed
- **meta-ads-superengine v0.4.0** ... Brain calls go through `revxl-vault-search` (workspace-superengine 0.14.0). The plugin's wiring doc keeps its meta-ads specifics and drops its own key ladder, curl blocks and error table; all fifteen Brain-calling skills name the skill ... fourteen trigger points plus setup, which runs the skill's connection test. First of the phase-2 releases that remove every inline Brain call from the catalog.

## [0.1.57] ... 2026-09-05

### Added
- **editor-superengine v0.1.0** ... new plugin. `reel-first-cuts` takes a raw talking-head recording to a finished spoken cut (probe and calibrate, line ruling, a waveform-verified cut list, gap tightening in source coordinates, a speed ruling, one render from the raw, a whole-cut silence budget, the ear pass) and `reel-motion-comps` runs the design-iteration loop for the visuals (divergent directions over real plates, parametric ladders, measured verification, the reviewer rules from frames). `editor-start-here` routes. Every script a skill calls ships inside the plugin and is invoked via `${CLAUDE_PLUGIN_ROOT}`, including a bundled word-timestamp transcriber (`transcribe_words.py`, VAD on, word timestamps on, no vocabulary prompt) so the skill needs no outside ASR. Four shared references carry the house rules, the frame-zero hook standard, preview-before-render, and the art-director design prompt. Deferred to 0.2 as tracked cards: the sound pass, canvas review, the tool router, zoom suggestions. The reference build's private fixtures do not ship.
- **shortform-superengine v0.3.4** ... the ranker stops rewarding account size. Every hook, theme and gap now carries a per-account lift (each account's reels against that account's own median, then the median across accounts; 1.0 is neutral) and the brief ranks on it, never on the pooled view count, which let one large account be the field. Pinned reels and junk rows are dropped before any median and counted loudly. The gap-to-close names three hooks and three themes instead of one, and the scripter checks the project's own scripts before proposing a pairing again. Transcript coverage below the floor prints a DEGRADED line instead of ranking silently. Plus a UserPromptSubmit nudge that names the right skill when a client is about to do the job by hand, the SocialCrawl credit guard (same file as socialcrawl-superengine's), named delegation to `research-plays` when socialcrawl-superengine is installed, and the vault rename below.

### Changed
- **workspace-superengine v0.14.1** ... `revxl-brain-search` is now `revxl-vault-search`, the client trigger is "check the vault", and the thing is called the RevXL Vault, so it can never be confused with brand-brain, the client's own voice profile (Joe's ruling 09.04.26). Endpoints, key and ledger unchanged.

## [0.1.56] ... 2026-09-04

### Fixed
- **shortform-superengine v0.3.3** ... lands the 08.28 breakout-engine fix that was hand-patched into client caches but never committed: the client's own reels are excluded from the field outliers (Joe's ruling 08.28.26), `outliers_full` replaces the 30-row cap that hid 483 of 513 qualifying field reels, analysis schema 1.3, and the GURU tier is now drawn by `render_visuals.py` (it was computed and then dropped). Also enables VAD (`vad_filter=True`) on the local faster-whisper path, which was decoding trailing silence into invented sentences.
- **course-crawler v0.7.1** ... enables VAD on both local faster-whisper paths (`process_videos.py`, `youtube_pull.py`). Because the catalogue had sat at 0.7.0 while `plugin.json` said 0.5.0, clients on 0.5.0 also receive 0.6.0 (transcription vocabulary prompt) and 0.7.0 (GPU/CPU model default, turbo selectable) with this update.
- **lead-magnet-superengine 0.1.1** ... `plugin.json` now says 0.1.1, matching the catalogue. No content change.

### Added
- **The validator now fails on manifest/catalogue version drift.** `scripts/validate.py` gained `check_version_parity()` inside the `plugins` section: every published plugin's `plugin.json` version must equal its `marketplace.json` entry, at error severity. Three of sixteen plugins were drifted when the check was introduced (shortform 0.3.1/0.3.2, course-crawler 0.5.0/0.7.0, lead-magnet 0.1.0/0.1.1), which is why fixes committed to this repo were not reaching clients. Proved by making it fail on purpose before the drift was corrected.

### Changed
- `docs/install-troubleshooting.md` said auto-update fires when either `metadata.version` or a plugin's version changes; `docs/plugin-conventions.md` said both files must be bumped. The troubleshooting doc now matches conventions: bump both.

## [0.1.55] ... 2026-09-04

### Added
- **workspace-superengine v0.14.0** ... `revxl-brain-search`, the one client skill for the Brain API (`brain.engineforimpact.com`). Search, read, related and a connection test that doubles as the doctor, with the client's own `vk_` key. Read-only, never picks a spoke, capped at 10 searches and 6 reads per run, a spend line on every Brain-backed answer, and a call ledger at `~/.config/revxl/brain-calls.jsonl` that gives a client machine its first evidence of what actually reached the Brain. Key lookup and error wording reused from `joeoliveimpact/brain-connection-test`. The three content plugins that call the Brain today (meta-ads, shortform, carousel) keep their own wiring for now and move to the named invocation one release at a time.

## [0.1.54] ... 2026-09-01

### Fixed
- **workspace-superengine v0.13.0** ... `session-start` stops reading `Checkpoint.md` whole (5 newest entries under a ~10k ceiling, never zero), and `session-start` / `session-closeout` / `session-continue` each gained a compaction guard. Claude Code re-injects an invoked skill body capped at roughly 5,000 tokens **keeping only the start of the file**, so a long skill silently loses its tail mid-session; `session-continue` was losing the step that writes the prompt and spawns the chip. Also ships `scripts/extract-transcript.py`, which fixes an over-capture bug in the old prose snippet without introducing the opposite one.

### Added
- **The validator can now fail on skill size.** `scripts/validate.py` gained a token ceiling at **error** severity (5,000 tokens, estimated bytes/4, with a waiver list). The existing word ceiling was a warning that never changed the exit code, so it reported the problem and passed anyway. Introducing the check found **10 published SKILL.md files over the ceiling across six plugins** ... all pre-existing, all baselined as waivers with dated reasons so the gate catches new bloat instead of blocking unrelated work. The list is tracked as an issue, not left buried in a Python dict.
- **CI now runs all five validator sections.** It ran three. `plugin_integrity` and `readme` were local-only, which meant an error the script was fully capable of raising could never fail a pull request ... including the new token ceiling, and including the README catalog drift the release process depends on.

### Fixed (found by turning those sections on)
- **`dead_ref` could not fail on Windows.** The reference regex captures everything up to whitespace, so a path cited mid-sentence captured the prose ellipsis after it as part of the filename ... `references/mine.md...`. Windows silently strips trailing dots when resolving a path, so all 34 of these resolved locally and the check passed. Linux does not, so the very first CI run of this section reported 34 dead references across the catalog. Trailing dots and ellipses are now stripped before the existence check. Worth stating plainly: this check had been structurally incapable of failing for any reference followed by punctuation, on the only platform it was ever run on, and the house style of using "..." instead of an em-dash is what put the ellipses there.

## [0.1.53] ... 2026-08-31

### Fixed
- **workspace-superengine v0.12.3** ... the SessionStart hook no longer pastes the entire `agent-optimizer` skill into every session, cutting roughly **1,296 tokens per session for every client**. 0.12.0 had already moved those four constraints to `.claude/rules/overrides.md` for the harness to load natively; the hook's copy was left behind, so the same rules landed up to four times per session. The hook's scaffold check and `workspace.yml` broadcast are unchanged and verified still firing. Written for 0.12.2 but missed that release, since only two of the branch's four commits were attached to the PR.

## [0.1.52] ... 2026-08-31

### Fixed
- **workspace-superengine v0.12.2** ... the background process ledger stopped keying workspace detection on `RULES.md`, the file 0.12.0's own lazy migration quarantines into the recycle bin. `.claude/rules/overrides.md` joins the marker list, and the "I could not work out which workspace this is" banner no longer names a file the plugin removes. `RULES.md` is kept as a legacy marker so an unmigrated workspace still resolves. Never a live break, since `CLAUDE.md` and `.git` covered every scaffolded workspace between 0.12.0 and now.

## [0.1.51] ... 2026-08-29

### Fixed
- **workspace-superengine v0.12.1** ... the lazy `RULES.md` migration now repoints the references it used to orphan, and creates a recycle bin matching the documented schema. Found by running the migration on its first real populated workspace instead of the fixture: the core copy was verbatim and the original byte-identical, but the manifest was improvised at four columns instead of six, leaving a restore nowhere to annotate, and the bin `README.md` was never created. Phase 0 pointed at `docs/recycle-bin.md` rather than carrying the schema, so a session that never opened the doc could not follow it.

## [0.1.50] ... 2026-08-29

### Changed
- **workspace-superengine v0.12.0** ... the override constraints move from a root `RULES.md` (read only when session-start ran) to `.claude/rules/overrides.md`, which Claude Code loads into every session natively. Existing workspaces migrate themselves on their next `/session-start`: verbatim copy, original quarantined to a recycle bin with a manifest row, one-line receipt. Ships the recycle-bin doctrine (quarantine, never delete) and the phase-a work landed earlier the same week: deferred goal elicitation and the background process ledger.

## [0.1.49] — 2026-08-29

### Fixed
- **workspace-superengine v0.11.1** ... `session-continue` could stop halfway and hand back to the user instead of finishing. It ran the closeout, then reported progress and waited, stranding the user one command short of the task chip that is the entire reason the skill exists. Reported from a live run the day 0.11.0 shipped.

## [0.1.48] — 2026-08-28

### Added
- **workspace-superengine v0.11.0** ... `session-closeout` stamps the session transcript's path onto the Checkpoint entry, and `session-continue` reads that transcript alongside the handoff. The handoff records what was decided; the log holds the reasoning behind it, and where the two disagree the user is asked rather than one being picked silently.
- **workspace-superengine v0.11.0** ... the plugin's first `references/` directory (six on-demand files) plus `docs/skill-size-exceptions.md`, and `session-curator` narrowed to mid-session use so it stops competing with closeout for end-of-session phrases.
- **workspace-superengine v0.11.0** ... a new `session-continue` skill. It runs the full closeout, then reads back the files closeout just wrote and assembles the next session's kickoff prompt out of them, spawning it as a task chip the user clicks when they are ready to start.
- **workspace-superengine v0.11.0** ... `session-closeout` now writes a per-session summary file of its own (new Phase 0.7) instead of packing the whole write-up into the Checkpoint entry. The Checkpoint entry shrinks to a burst plus a pointer at that file, and a 30-day window demotes older entries to one-liners in the same file.
- **workspace-superengine v0.11.0** ... new `docs/session-summary-format.md`, the format reference for the session-summary artifact.

## [0.1.47] — 2026-08-25

### Changed
- **socialcrawl-superengine v0.2.1** — the credit guard has never fired since 0.1.1 and now does in terminal sessions; six metered endpoints were priced as flat calls; `prism/lookup` was hardcoded free but bills 1 credit; the API key is no longer written into commands or requested in chat, with a new `setup/` key helper.

## [0.1.46] — 2026-08-24

### Fixed
- **promptception v0.3.3** ... 0.3.1's `commands/` directory was itself the client-blocking bug. A `commands/<name>.md` sharing its name with `skills/<name>/` is served instead of the skill on Claude Code Desktop, so all seven promptception skills launched with no instructions and clients reported that the skill's instructions never reached them. A router's "invoke the X skill" line is text handed to the model, not a second lookup, so nothing ever loaded the skill body. 0.3.1 added those routers specifically to cover "surfaces where a command registers and shadows a same-named skill"; the routers were that shadow. All seven are deleted, returning the plugin to the 0.3.0 shape that worked. Every advertised command still resolves, because a skill is slash-invocable on its own.

## [0.1.45] — 2026-08-23

### Fixed
- **promptception v0.3.2** ... plan-builder asked for consent to run in plan mode and then never called `EnterPlanMode`. The consent was collected, nothing switched, and 0.3.1's changelog claimed the gate was enforced when it was not. Step 6 now calls the tool, writes the plan into the file the harness designates, and calls `ExitPlanMode` to hold the approval gate. The Step 0 consent wording was also corrected: the read-only lock starts when the plan is ready, not across the whole pass.

## [0.1.44] — 2026-08-22

### Added
- **promptception v0.3.1** — a `commands/` directory: seven thin routers so the commands the README advertises exist as real files on every surface. On the Claude Code CLI the bare names already resolved to the namespaced skills (proven by control experiment); the routers cover surfaces where a command registers and shadows a same-named skill, and each routes straight back to its skill.
- **promptception v0.3.1** — plan-builder enforces its review gate with real plan mode where the session supports it (consent asked once up front; the finished plan is presented through the plan-approval gate; the hand-rolled pause remains the fallback). The silent skeleton draft returns as the interview's question generator, plans have no question cap (batches of up to four, as many rounds as the blanks demand), and the crew engages automatically the moment the interview completes.
- **Repo CI** — new `plugin_integrity` section in `scripts/validate.py`: dead reference paths, orphan references, bare sibling slash commands, advertised-command resolution, absolute paths, hook integrity, word ceilings. Two checks ship as warnings pending cleanup of 53 pre-existing findings in other plugins (SKLLPLG-192).

### Fixed
- **promptception v0.3.1** — goal-builder's flat claim that Claude can never change the permission mode, corrected to the verified asymmetry (it can tighten with consent; only loosening needs the user's controls). loop-builder's capability probe can no longer create a real scheduled task without an explicit go, and its rubric now leads with repeat safety. loop-mechanics no longer contradicts itself on what Esc stops. The ownership question is no longer asked twice on the escalation route. Every builder carries a headless not-asked path.

## [0.1.43] — 2026-08-21

### Changed
- **promptception v0.3.0** — the four builders now share one entry gate instead of each carrying its own copy of the same opening routine. It runs in two phases: a read-only look at what the session actually has plus the teach decision before the user's brain-dump, then the right-door check and the ownership question after it. Half those checks cannot be judged before the user has spoken, which is why the four copies had drifted apart.
- **promptception v0.3.0** — new `/plan-builder` for jobs too big for a single prompt, plus a mastery layer across every builder: a closing debrief, reasoning stated at real decision points, one next-level suggestion, and a repeat user gets to draft first and be coached.
- **promptception v0.3.0** — tool behavior moved into per-tool reference files, each with a dated sources block. Facts that come from observation rather than Anthropic's documentation are labeled as observation.

### Fixed
- **promptception v0.3.0** — a workspace set to `verbosity: standard` had beginner explanations forced on it anyway. The old skip rule left a case matching neither branch; the new rule is a true partition where only the exact value `standard` turns teaching off.
- **promptception v0.3.0** — the builders told a stuck user to type `/schedule-builder`, but the plugin has no commands directory at any version and its skills surface namespaced. Every sibling skill is now offered in plain language.
- **promptception v0.3.0** — `/plan-builder` contradicted itself about where a direct invocation starts.
- **promptception v0.3.0** — the capability probe named no routes to try. It now lists what to look for per capability, and stays read-only until the moment a promise is actually made.

## [0.1.43] — 2026-08-16

### Fixed
- **socialcrawl-superengine v0.2.0** — batch endpoints bill **per row**, not per call. 0.1.x advertised `prism/post-stats` as "refresh a whole watchlist for 1 credit"; it meters per successful URL at that URL's platform rate, so 100 Instagram links is **500 credits, not 1** — a 500× understatement inherited from SocialCrawl's own docs and confirmed by a live test. Eight endpoints bill per row / item / 50-id chunk / page; each now renders its unit, and the credit guard always asks before a metered call. **Anyone who ran a large batch on 0.1.x should check their balance.**
- **socialcrawl-superengine v0.2.0** — pagination guidance pointed at retired parameters. SocialCrawl shipped a universal `cursor`; the refs still directed callers at each platform's native param (`max_id`, `next_max_id`, `page`), which is the most likely cause of "the skill told me to call the wrong thing". 24 of 48 refs were affected.
- **socialcrawl-superengine v0.2.0** — the credit guard mis-priced two endpoints: `costs.json` was keyed by bare path, so `POST /web/sessions` (5cr) passed as free against `GET /web/sessions` (0cr), and `POST /web/agent` (25cr) was absent entirely. Costs are now verb-qualified. `POST /youtube/transcripts` is also correctly denied — a live test confirmed 3 credits *per video*, so there is no batch discount that would justify the exception.

### Added
- **socialcrawl-superengine v0.2.0** — full catalogue coverage: **48 platforms / 381 endpoints** (was 43 / 333), with ebay, home_depot, target, walmart and web as new platform refs. Every endpoint carries the API's own description, its parameters and a ready-to-run curl.
- **socialcrawl-superengine v0.2.0** — a "Which endpoint should I use?" routing map (seven decision tables) and a five-rung search ladder, so the cheapest correct endpoint is actually reachable; previously every cross-platform search routed to `search/everywhere` at 20 credits while `search/forums` at 10 appeared nowhere. Plus endpoint-selection guidance for all 48 platforms and a pagination section carrying the warning that each page is a separately billed call.

### Changed
- **socialcrawl-superengine v0.2.0** — refs are generated from SocialCrawl's OpenAPI spec instead of its prose docs, and verified against the **live** catalogue rather than a committed snapshot. The old source documented GET operations only, so it structurally could not see the 17 non-GET endpoints on web / youtube / prism, and a snapshot-based check only ever proved the refs matched a neighbouring file in the repo.

## [0.1.42] — 2026-08-09

### Fixed
- **workspace-superengine v0.10.0** — cache cleanup no longer reports success after silently deleting nothing on Windows. `MAX_PATH` (260 chars) made `shutil.rmtree` fail partway through on any plugin bundling `node_modules`; the guidance now requires the `\\?\` extended-length prefix, a read-only `onerror` handler, and a freed-vs-planned comparison so a short delete says so instead of printing a success line. On the live run that surfaced this, the same pass went from 0.03 GB to 4.48 GB.
- **workspace-superengine v0.10.0** — the scaffold now creates `output/` (singular), matching every existing workspace; it previously created `outputs/`, so every new workspace started out inconsistent with every older one.
- **workspace-superengine v0.10.0** — `session-start` no longer reports a workspace as incompletely scaffolded when only `PLANNING.md` is absent. It is read if present.

### Changed
- **workspace-superengine v0.10.0** — `session-start` pulls the configured issue tracker **before** reading local scaffold files (was Phase 3.5, now Phase 0.5). Where a tracker is configured it is the record of record; local files are a summary that goes stale as soon as work happens in another workspace. Disagreements between the two are now surfaced with both versions for the user to resolve — never silently reconciled in either direction.

## [0.1.41] — 2026-08-04

### Changed
- **workspace-superengine v0.9.1** — `/update-everything` gains cache health: live-PID cross-checking so stale `.in_use` lock files stop reading as "loading two versions at once", plus superseded-version reporting and a triple-gated cleanup offer (never the current version, never one a live process holds, never without explicit consent).

## [0.1.40] — 2026-08-03

### Changed
- **workspace-superengine v0.9.0** — adds `/update-everything`, one command that runs every update path (marketplaces → plugins → npx skills global+project → CLI), reports a before/after diff, names the Desktop-installed plugins the CLI cannot reach, health-checks workspace-local skills for unparseable frontmatter, and offers to schedule itself weekly.

## [0.1.32–0.1.39] — 2026-07-12 → 2026-08-02 (catch-up entry)

The per-release log went dark for this window; reconstructed from the catalog's git history. Rule going forward (CI-enforced): every release PR updates this file and the README catalog table.

### Added
- **meta-ads-superengine v0.3.0** (07.23, catalog 0.1.38) — 27-skill Meta-ads coaching journey. First proprietary-licensed plugin in the catalog.
- **lead-magnet-superengine v0.1.0** (07.12, 0.1.33) — three-door lead-magnet engine.
- **focus-group-superengine v0.1.0 → 0.1.1** (07.12, 0.1.31/0.1.34) — synthetic persona-swarm marketing tester; 0.1.1 adds honest depth tiers.
- **profile-optimization-superengine v0.1.0** (07.13, 0.1.36) — social-profile optimization engine.

### Changed
- **promptception v0.2.0** (08.02, 0.1.39) — Orchestrator Mode (2 skills + 5 tiered agents + trigger hook) and `/goal-builder`, `/loop-builder`, `/schedule-builder`. Repo also gains `.gitattributes` forcing LF on shell scripts.
- **workspace-superengine v0.8.2** (08.01) — commits the workspace repo at closeout.
- **carousel-superengine v0.2.1 → v0.2.2** (07.12–13, 0.1.32/0.1.35) — config read-path fix; winning-check + read-side analysis wiring.
- **carousel-superengine catalog drift fixed** (07.24, 0.1.38) — entry said 0.3.0 while plugin.json shipped 0.4.1; both stale spots corrected.

## [0.1.31] — 2026-07-21

### Changed
- Plugin: [shortform-superengine](plugins/shortform-superengine/CHANGELOG.md) **v0.3.1** — ships C19, the sixth enforced craft screen. Secondary-hook placement is no longer a single judgement call: Step 3 computes the placement COUNT from the length target via the retention-psychology dosage table (30s→1 · 45s→1–2 · 60s→2–3 · 90s→3–4) before generating, then offers three scored options per slot. Dogfood catch — a 63s listicle shipped with one secondary hook and the user hand-added the two the table calls for. The fix landed after v0.3.0 was tagged, so this bump is what puts it in clients' hands.

## [0.1.30] — 2026-07-16

### Changed
- Plugin: [shortform-superengine](plugins/shortform-superengine/CHANGELOG.md) **v0.3.0** — the C-gate + dogfood release. Dual-track analysis (spoken transcripts primary, captions a separate packaging read — schema 1.2 additive), live pipeline-shape ingest in the scripting brief, Pattern Matrix beat/pattern measurement layer (field-proven on a 1,000-reel corpus), GURU competitor tier, visual deliverables renderer, Brain API triggers, and five enforced craft screens surfaced by own-brand dogfooding: mandatory skeleton optimization, custom-idea field vetting (LOSER→pivot / UNTESTED→first-mover de-risk), loop-integrity seam check, second-person-default line pass, text-overlay storyboard. Verified end-to-end on two live reels before ship.

## [0.1.29] — 2026-07-07

### Removed
- Plugin: **plugin-doctor** moved out to its own standalone repo — [joeoliveimpact/plugin-doctor](https://github.com/joeoliveimpact/plugin-doctor). A repair tool for stalled/404'd plugin installs shouldn't ship inside the marketplace it repairs (chicken-and-egg), and it's a general-purpose utility. Existing installs are unaffected; re-add it from the new home with `claude plugin marketplace add joeoliveimpact/plugin-doctor` then `claude plugin install plugin-doctor@plugin-doctor`. Catalog now ships 12 plugins.

## [0.1.28] — 2026-07-06

### Fixed
- Plugin: [gokollab-community-superengine](plugins/gokollab-community-superengine/CHANGELOG.md) v0.1.2 — bundled `clientclub` CLI binaries rebuilt with the `add-users-to` array-body fix: `groups channels add-users-to --stdin` now accepts the JSON **array** body the API requires (previously failed locally with `cannot unmarshal array into map`, breaking the `onboard-member` add-to-channel step). All four platform binaries updated.

## [0.1.26] — 2026-07-05

### Added
- Plugin: [socialcrawl-superengine](plugins/socialcrawl-superengine/CHANGELOG.md) v0.1.1 — **enforced credit-guard hook**. A `PreToolUse` (Bash) hook cost-gates every paid SocialCrawl call before it spends and hard-blocks the 9 banned `*/transcript` endpoints; fail-open (any error → allow) and scoped to socialcrawl.dev commands only, so it never interferes with other work. Ships a 333-endpoint `costs.json` cost table + `credit-guard.mjs`. Adds `_shared/references/{credit-guard,untrusted-data}.md` — the credit-gate ritual and an injection-defense guide for treating scraped social content as untrusted data.

### Changed
- Plugin: [shortform-superengine](plugins/shortform-superengine/CHANGELOG.md) v0.2.3 — bundled `socialcrawl` lean core picks up the same `_shared/references/{credit-guard,untrusted-data}.md` safety guidance and a regenerated lean SKILL, keeping it in sync with the socialcrawl-superengine canon.

## [0.1.25] — 2026-07-04

### Added
- **New plugin: [socialcrawl-superengine](plugins/socialcrawl-superengine/CHANGELOG.md) v0.1.0** — deep social research superengine on the SocialCrawl API. Full 43-platform / 333-endpoint canon with exact per-call credits (generated from SocialCrawl's own docs + pricing registry), guided research plays (VoC mining, ad-library recon, AI-visibility audits, link-in-bio offer mapping, audience demographics, dev radar), and hard-gated big-gun one-shots (creator vetting, lead discovery, share-of-voice — 15–50cr, never batched). BYO key. Pairs with RevXL format engines via a detection marker, or runs standalone. 3 skills, zero MCPs. Catalog now ships 11 plugins.

### Changed
- Plugin: [shortform-superengine](plugins/shortform-superengine/CHANGELOG.md) v0.2.2 — bundled `socialcrawl` skill is now a generated lean core derived from the socialcrawl-superengine canon (12 refs, exact credits, 19 unused platform refs removed); competitor-cross-reference / reel-scripter / onboarding detect the superengine and offer its deep plays when installed (never a blocker); both-transcribers onboarding + dual-OS updating guide; reel-scripter Topic Pool mode.

## [0.1.14] — 2026-06-15

### Changed
- Plugin: [sales-call-blueprint-superengine](plugins/sales-call-blueprint-superengine/CHANGELOG.md) v0.1.2 — adds a gold-standard exemplar (`references/exemplar-strategy-blueprint.md`) and makes `strategy-blueprint` study + match it, enforcing full depth (all 10 discovery topics expanded, 3 scripted pillars, ~7-objection playbook, "do not compress" + ~25–35K target). Fixes thin output that didn't match the example blueprints.

## [0.1.13] — 2026-06-15

### Fixed
- Plugin: [sales-call-blueprint-superengine](plugins/sales-call-blueprint-superengine/CHANGELOG.md) v0.1.1 — skills now reference bundled `references/` and `templates/` files via `${CLAUDE_PLUGIN_ROOT}` instead of bare relative paths, so the frameworks, templates, and quality checklist load reliably once the plugin is installed on a client machine (bare paths could resolve against the user's working directory and silently fail to load).

## [0.1.12] — 2026-06-15

### Added
- **New plugin: [sales-call-blueprint-superengine](plugins/sales-call-blueprint-superengine/CHANGELOG.md) v0.1.0** — turns a pre-call DM thread into a customized, psychology-driven sales-call blueprint for coaches and closers. 5 skills (`start`, `setup`, `guide`, `triage-blueprint`, `strategy-blueprint`) + a `sales-blueprint-builder` batch agent. Two output modes (deep Pre-Call Prep doc / live Call-Time card), source-agnostic transcript pull (Fathom/Fireflies/Granola/GHL/manual/local-audio), pluggable delivery (Google Drive/local/GHL note/chat/custom), and a config-driven setup that ships with placeholders so each installer runs `setup` fresh. Pricing is never stored — supplied live. Catalog now ships 7 plugins.

## [0.1.10] — 2026-06-04

### Added
- **New plugin: [gokollab-community-superengine](plugins/gokollab-community-superengine/CHANGELOG.md) v0.1.0** — install-and-run community automation for clientclub / GoHighLevel (GoKollab) coaches: tiered member onboarding, group-call recap posts, and 1:1 call-history upkeep. Self-installs dependencies, captures the operator's own login (browser-MCP localStorage token capture, no terminal), discovers + confirms the community channel map, and runs an "ask the coach" setup interview. Bundles the clientclub CLI for Windows/macOS/Linux. Catalog now ships 6 plugins.

## [0.1.9] — 2026-06-02

### Changed
- Plugin: [course-crawler](plugins/course-crawler/CHANGELOG.md) v0.5.0 — Skool-native (signed Mux) video support: `discover_skool.py` detects `videoId`/signed-token lessons and adds a `--mux-page` extractor; `process_videos.py` now sends the required `Referer` for signed Mux playback (previously 403'd). Surfaced archiving a Skool classroom whose videos are Mux-hosted rather than YouTube/Loom.

## [0.1.8] — 2026-05-20

### Changed
- Plugin: [course-crawler](plugins/course-crawler/CHANGELOG.md) v0.4.0 — OCR-gated slide extraction (new feature); promo-video filter, GPU-Whisper crash containment, and Windows long-path (`\\?\`) support (fixes). All developed in-cache during plugin testing across the two prior sessions; now upstreamed.

## [0.1.7] — 2026-05-19

### Removed
- **revxl-os-superengine delisted from the catalog** — not release-ready. Plugin code is retained in `plugins/revxl-os-superengine/` and is unaffected; only the marketplace entry was removed. Mirrors the built-but-unpublished pattern used for `revxl-webhook-channel` (commit `d833b46`). The catalog now ships 5 plugins.

## [0.1.6] — 2026-05-17

### Changed
- **CI/local validator drift fixed.** Extracted CI's three inline check groups into one committed `scripts/validate.py`; the workflow now calls that script (`python scripts/validate.py --section ...`) instead of inline heredocs. Contributors run the identical command locally before pushing, so a green local run == green CI. Closes the gap where the SKILL.md YAML-frontmatter check only ran in CI (the bug that slipped `course-crawler` 0.3.0 → CI red). `CONTRIBUTING.md` updated to point at the script.

## [0.1.5] — 2026-05-17

### Fixed
- Plugin: [course-crawler](plugins/course-crawler/CHANGELOG.md) v0.3.2 — fixed unquoted-colon YAML frontmatter in `skills/course/SKILL.md` that was failing marketplace CI (pre-existing since 0.3.0). All 5 course-crawler skill frontmatters now parse.

## [0.1.4] — 2026-05-17

### Changed
- Plugin: [course-crawler](plugins/course-crawler/CHANGELOG.md) v0.3.1 — lesson-centric output tree (`<course>/NN-module/NN-lesson/` with `<lesson>.md` text+links, `transcript.md`, `slides/`, `downloads/`); replaces the scattered type-first layout. Shared `lesson_order` so scrape + transcribe write the same folders; `process_videos` no longer deletes the lesson folder.

## [0.1.3] — 2026-05-17

### Added
- Plugin: [course-crawler](plugins/course-crawler/CHANGELOG.md) v0.3.0 — capture any online content (single pages, full courses incl. Skool classrooms, YouTube playlists) into a clean knowledge-base archive. Browser-backend abstraction, assisted/manual login, Next.js `__NEXT_DATA__` Skool parser, clean per-course output tree (Markdown + reference links + assets + slides + transcripts), and local GPU Whisper by default with Groq/OpenAI fallback.

## [0.1.2] — 2026-05-15

### Added
- Plugin: [offer-architect](plugins/offer-architect/CHANGELOG.md) v0.2.2 — Hormozi-structured offer building for coaches, with a 3–5 page Offer Blueprint + plain-English Projected Success Score report as the capstone outputs. Two-layer scoring (preventive exit-checks + capstone audit), 4-framework naming system (MAGIC / SMILE & SCRATCH / Igor / Neumeier), and a hard no-inventing-deliverables rule enforced via provenance tags.

## [0.1.0] — 2026-05-07

### Added
- Initial marketplace release
- Plugin: [claude-workspace-superengine](plugins/claude-workspace-superengine/CHANGELOG.md) v0.1.0
- Plugin: [ghl-coach-superengine](plugins/ghl-coach-superengine/CHANGELOG.md) v0.1.0
- CI: GitHub Actions workflow for plugin schema validation on every push
- Docs: architecture, plugin-conventions, creating-plugins
