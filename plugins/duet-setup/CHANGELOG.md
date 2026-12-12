# Changelog - duet-setup

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.4.1] - 2026-12-11

From a skill-creator-plus audit of v0.4.0.

Not in Duet's official docs, confirmed live on Joe's setup: create_project makes channels; message_project is limited to 10 messages an hour to the main chat; "Keep this computer awake for Remote Control" keeps bridge jobs running while away from the desk; Duet can run Python 3.13 on its own cloud computer.

### Fixed
- One term per concept: "Rules" now means only a channel's Rules block in its memory. Duet's account-wide ones are "Rule cards (Settings, then Rules)" in SKILL.md, operating.md and the glossary.
- Nothing time-sensitive: operating.md no longer states the Team-plan date, regions or limit mechanics. Claude checks Settings, then Usage and the Help Center article "Get started with Claude Duet" instead. The cost traps stay.
- The "(tested on Joe's setup)" notes are gone from the skill; the evidence lives above.
- The checker runs on Duet's cloud computer. If the script can't be opened, Claude counts with Python's len(); if no code can run, that channel's install stops. "Shared project folder" is replaced with plain wording.
- The failure report says to remove names, links and codes from the error line.

### Changed
- Rule 1 takes the version from SKILL.md's metadata, and the failure report reuses it, so there is one copy.
- Rule-card guidance lives only in operating.md; SKILL.md step 9 points there.
- Step 9 is done when a fresh thread, asked where two sample requests would go, answers in line with the routing map.
- Tools named in full: the Linear connector's list_teams and save_project tools; create_project and message_project as Duet's tools; the ListAgents tool throughout code-bridge.md.
- README: the demo placeholder is removed.

## [0.4.0] - 2026-12-11

From Duet's official docs (out of research preview on 2026-12-10) and Joe's live checks on 2026-12-11.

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
- create_project making channels and message_project's 10-an-hour limit are marked as tested on Joe's setup.
- New failure line: Remote Control can switch itself off after a while.

### Removed
- The Relay page, the bridge: reply route, the session-id check (old bridge rule 3) and code-bridge.md Part 3. Joe's live test showed Duet brings a session's answer back without them.
- The 409, stale-bridge and Relay failure lines.
- All [UNCONFIRMED] marks: each detail is now settled, sourced or cut.

## [0.3.1] - 2026-11-11

### Fixed
From the live test in Duet:
- Phone path to a channel's Instructions: press and hold the channel's name, then tap Instructions (confirmed by Joe's screenshot).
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
- Undocumented bridge details are marked as tested on Joe's setup.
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
