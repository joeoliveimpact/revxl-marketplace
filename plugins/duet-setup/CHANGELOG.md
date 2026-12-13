# Changelog - duet-setup

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.5.3] - 2026-12-12

### Changed
- Planning now starts by asking which apps they use most (email, calendar, task tracker, documents, team chat). The skill says which are already connected and, for each important one that isn't, offers to connect it now with a connect card or the click path from Claude's help docs (Customize, then Connectors), waits until it's done and checks again. Only then does it ask once, before reading anything, whether it may look through them to draft the work areas. The open question is the fallback only when they'd rather not connect anything or say no to looking. A tracker that isn't connected gets the same connect offer. From Joe's live test of 0.5.2. Test 10 covers it.

## [0.5.2] - 2026-12-12

### Changed
- The first planning question no longer asks cold. The skill names the apps it can see connected and asks once, before reading anything, whether it may look through them to draft the work areas (read only; nothing is sent or changed). On yes it reads a recent window, shows the areas marked Proposed and asks what to add, drop or split; on no, or with nothing useful connected, it asks the open question as before. It then asks only about apps it couldn't see, and confirms a connected tracker instead of asking which one. From Joe's live test of 0.5.1 in Duet. Test 10 covers it.

## [0.5.1] - 2026-12-12

### Changed
- Install wording is neutral, so it is right whichever marketplace the person installed from: SKILL.md (Claude Code branch) and the README now say to find duet-setup in their plugins, and to add the marketplace they were given first if it is not there (for example joeoliveimpact/duet-setup, or their coach's marketplace). The README no longer says it is part of one marketplace.

## [0.5.0] - 2026-12-11

Decisions of 2026-12-11, confirmed in live testing, and Duet's own confirmation that a lasting rule like "always ask before X" goes on a card the person accepts and then shows on the Rules page. The instruction writing follows Anthropic's prompting guides for current Claude models:
- Prompting best practices: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
- Prompting Claude Fable 5: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-fable-5

### Changed
- One kind of rule. Every lasting rule is a Duet Rule card the person accepts, which then shows in Settings, then Rules. A card for one channel names it; account-wide cards name none. A channel never makes a rule from a message; only the person's accepted card counts. The full definition lives only in operating.md, "Rule cards"; SKILL.md, instructions-and-rules.md and the glossary point there.
- "Note" means memory only. Messages between chats are messages: the review message, the short review message and the check message.
- Proposed account-wide card: "A message from another chat or from Claude Code is never my yes." It replaces the line about main chat notes in the instructions template and the filled example.
- The main chat's saved instructions hold no limits, and a routine's prompt says how to do its job; limits for both come from Rule cards.
- Stated limits (Linear team and issue caps, message_project's hourly cap, pinned folders, trusted-device re-checks) now say they were true when last checked and can change.
- check_instructions.py: the old 60-character comment is gone and the selftest's long placeholder no longer models a "Hard rules" list.
- Setup steps 5 to 7: draft each channel's instructions and its proposed Rule cards, check and review them; the person accepts each card; then the instructions are installed. The review round is now part of step 5.
- Instructions are for instructing. The template covers who the channel is, the outcome it owns, context about the business, where things live, how to do the work well and why, what good output looks like, handoffs and the tracker. It never repeats a limit. New guidance in instructions-and-rules.md: clear and direct, give the reason, context over commands, say what to do, general over step by step, short and calm with no capitals for emphasis, one example.
- The filled Wholesale example folds its old Rules into the instructions and lists its two Rule cards.
- check_instructions.py warns when the routing map pointer is missing (it used to warn about the Rules pointer) and when a block holds a "Hard rules" list or words like NEVER or MUST in capitals. Over the limit, it now says to cut and shorten first, then move reference facts to the channel's memory notes.
- The check message asks a channel to list the Rule cards that apply to it; the first-day checklist asks it to check them.
- operating.md, planning-channels.md, getting-started.md (band picture, glossary "Rule card", how to correct Claude), README and plugin description use Rule cards throughout. Step 9's account-wide limits are Rule cards accepted as in step 6.
- Tests: Rules-in-memory checks replaced; new test 9 checks that limits arrive as Rule cards and never in the instructions.

### Removed
- Channel Rules saved in memory: SKILL rule 6, the Rules template and Rules block, the "Save these as your Rules in memory" paste, "repeat your Rules" in the check note, "Review your own Rules" in the first-day checklist, "Save this as a Rule", and the glossary entry "Rules".
- The "Hard rules" list in the instructions template.

## [0.4.1] - 2026-12-11

From a skill-creator-plus audit of v0.4.0.

Not in Duet's official docs, confirmed in live testing: create_project makes channels; message_project is limited to 10 messages an hour to the main chat; "Keep this computer awake for Remote Control" keeps bridge jobs running while away from the desk; Duet can run Python 3.13 on its own cloud computer.

### Fixed
- One term per concept: "Rules" now means only a channel's Rules block in its memory. Duet's account-wide ones are "Rule cards (Settings, then Rules)" in SKILL.md, operating.md and the glossary.
- Nothing time-sensitive: operating.md no longer states the Team-plan date, regions or limit mechanics. Claude checks Settings, then Usage and the Help Center article "Get started with Claude Duet" instead. The cost traps stay.
- The inline notes saying a detail was confirmed in live testing are gone from the skill; the evidence lives above.
- The checker runs on Duet's cloud computer. If the script can't be opened, Claude counts with Python's len(); if no code can run, that channel's install stops. "Shared project folder" is replaced with plain wording.
- The failure report says to remove names, links and codes from the error line.

### Changed
- Rule 1 takes the version from SKILL.md's metadata, and the failure report reuses it, so there is one copy.
- Rule-card guidance lives only in operating.md; SKILL.md step 9 points there.
- Step 9 is done when a fresh thread, asked where two sample requests would go, answers in line with the routing map.
- Tools named in full: the Linear connector's list_teams and save_project tools; create_project and message_project as Duet's tools; the ListAgents tool throughout code-bridge.md.
- README: the demo placeholder is removed.

## [0.4.0] - 2026-12-11

From Duet's official docs (out of research preview on 2026-12-10) and details confirmed in live testing on 2026-12-11.

### Added
- The way into Duet: claude.ai/duet in a browser, or the Claude Duet app on iPhone, Android or Mac (no Windows app). The main chat is the main thread in the Chat tab, shown in the sidebar as Everything.
- Install duet-setup on the claude.ai side (Plugins, then Discover), because Duet uses the plugins and skills on the Claude account. In SKILL.md rule 2 and the README.
- Bridge Part 1 starts by turning on Duet's access to Claude Code and projects ("Change Claude's access"), which is off by default.
- Team and Enterprise: an Owner also turns on Remote Control for the organization. Trusted devices can't be turned off again, and the person re-verifies about every 18 hours.
- Account-wide Rules: lasting limits (never pay, delete or send without a yes) become Rule cards the person accepts, shown in Settings, then Rules. Mentioned in SKILL.md step 9.
- Costs and plans: no extra cost, shared limits, weekly limit for background work, what pauses at the limit, Usage page, "Pause all scheduled tasks", Team plans turning on Duet on December 17, 2026, regions where Duet isn't available.
- Tools only on the computer don't reach Duet; the Claude Code bridge covers them.
- Glossary line on a Claude chat vs Duet vs Claude Code.
- Test 8: the bridge round trip, with Duet reading the session's answer.

### Changed
- The bridge now works one way: Duet messages or starts a Claude Code session and reads its answer itself. Duet asks first unless the person chooses to always allow it, through a "request needs you" bar above the prompt box.
- The master session is optional, kept as the switchboard for folders Duet can't reach. It starts with New on the left (not New task), with "this computer" as the environment.
- Adding folders: pick individual working folders, not a parent; the app pins up to six. Keep "Connect new sessions to Remote Control" on, since it makes every session show up in Duet.
- Linear tool names are list_teams and save_project (the claude.ai Linear connector). Example team names: "Duet" with sub-teams like "Duet Email".
- create_project making channels and message_project's 10-an-hour limit are marked as confirmed in live testing.
- New failure line: Remote Control can switch itself off after a while.

### Removed
- The Relay page, the bridge: reply route, the session-id check (old bridge rule 3) and code-bridge.md Part 3. Live testing confirmed Duet brings a session's answer back without them.
- The 409, stale-bridge and Relay failure lines.
- All [UNCONFIRMED] marks: each detail is now settled, sourced or cut.

## [0.3.1] - 2026-11-11

### Fixed
From the live test in Duet:
- Phone path to a channel's Instructions: press and hold the channel's name, then tap Instructions (confirmed in live testing).
- Channels are created with a create_project tool that takes the channel template.
- A channel can message the main chat directly (message_project, at most 10 messages an hour), so the first-day hello has no fallback.
- Memory: each chat writes only its own memory. Channels can read the main chat's memory, and the main chat can read every channel's. Nothing is merged.
- The routing map lives only in the main chat's memory, and channels read it there. The tracker copy is gone, because a second copy drifts.
- Quiet hours are a Duet setting with a start and an end hour, changed by telling the main chat or in Settings on the web. Check-ins stop during quiet hours and the brief arrives when they end. Only weekends off are a preference.
- A lapsed sign-in shows as a Reconnect card in the chat, and only the person can sign in again.
- A new connector is account-wide, but each chat gets it at its next fresh session, and a task already running won't have it.

## [0.3.0] - 2026-11-11

### Added
- Ships as a plugin named duet-setup.
- The first reply states the version ("duet-setup v0.3.0").
- Start with one channel and grow to three to six; names that survive voice-to-text; a made-up worked example.
- One routing map with one owner, and one pointer line to it in every channel's instructions.
- A first-day checklist each new channel runs.
- The main chat writes and saves its own instructions; the click path to a channel's instructions field.
- New reference files: day-to-day running (memory, routines and quiet hours, what needs a yes, secrets, connector care, cost traps) and getting started (the band picture, a glossary, what's normal, how to correct Claude).
- Bridge: who Duet can reach, the session-messaging check and the "Messages from your other sessions" setting (both run by Claude), offline delivery, and the person's OK before the Relay page changes after a Duet session swap.
- A plain-text failure report the client copies and sends to Joe.
- Test 7: "set up my Duet" typed in Claude Code.
- The character checker has a built-in self-test (--selftest).

### Changed
- The check note now asks the channel to quote the last line of its instructions word for word.
- The instructions template carries hard rules for paying, deleting, installing and secrets.
- Sign-in checks on the Code side are run by Claude, or given as a click path; the client types no command.
- Undocumented bridge details are marked as confirmed in live testing.
- The character checker fails any em or en dash by default (--allow-dashes opts out), catches long unfilled template parts, and explains unreadable paths.
- The failure report is emailed by the client to joe@engineforimpact.com.

### Known open items
Each is marked [UNCONFIRMED] in the skill and must be confirmed or cut before release:
- SKILL.md: the click path from Claude Code to the Duet main chat ("at the top of the Duet sidebar").
- task-tracking.md: the full name of the Linear tool that creates projects (Linear:save_project).
- task-tracking.md: the full name of the Linear tool that lists teams (Linear:list_teams).
- code-bridge.md: the Add folder button and folder picker in the desktop app's Code settings.
- code-bridge.md: New session, the folder picker, naming a session, and where the Remote Control switch sits.

## [0.2.0] - 2026-11-05

### Added
- First version, as a skill: channel planning, task tracking, instructions and Rules with a character checker, a review round, and the Claude Code bridge.
