# duet-setup

Set up your Claude Duet the way a coach runs theirs: one main chat that coordinates, and channels that each do one kind of work.

## What this plugin does

You start it from your Duet main chat by saying "set up my Duet". The main chat becomes your coordinator, and you give it a name. Together you plan your channels (each one is a separate chat with its own job), starting with one and growing to three to six. You name each one, and Claude writes its instructions in your words, turns your limits into Rule cards you accept, checks each instructions block fits the 2,000-character field, and lets each channel review its own draft before you lock it in. Then it sets up one routing map so every channel knows where other work goes, a home for each channel in your task tracker (Linear or another), and, if you want it, a link so Duet can hand jobs to Claude Code on your computer.

It asks one question at a time, in plain words. Nothing is created, sent or paid for without your yes. You never type a command: Claude runs every check itself, or tells you exactly where to click.

## Skills

### duet-setup
**Say:** "set up my Duet", "add a channel", "redo my research channel", "organize my channels", "connect Duet to Claude Code".

Plans your channels with you, creates them, writes and checks each channel's instructions, drafts the Rule cards for your limits, runs a review round and a check after install, gives each new channel a first-day checklist, saves the routing map in your main chat, and offers the Claude Code link at the end. It also covers memory, routines and quiet hours, what needs your yes, keeping passwords out of chats, connector care, cost traps, a short glossary and how to correct Claude.

## Agents

None. Everything ships as one skill.

## Install

**Claude Duet (where setup runs):** Duet uses the plugins and skills on your Claude account, so install duet-setup on the claude.ai side. In the Claude app or at claude.ai, open **Plugins**, then **Discover**, find **duet-setup** in your plugins and install it. If it is not there, add the marketplace you were given first (for example joeoliveimpact/duet-setup, or your coach's marketplace). If it looks old, open **Manage marketplaces**, then **Check for updates**. Then open Duet (claude.ai/duet in a browser, or the Claude Duet app on iPhone, Android or Mac; there is no Windows app), go to the main chat (Everything in the sidebar) and say "set up my Duet".

**Claude desktop app (Code tab):** not needed for setup. If it is installed there, saying "set up my Duet" points you to your Duet main chat. The Claude Code link is set up from Duet, with a few clicks, plus two short texts you paste on the Code side if you add a master session.

## Dependencies

- A Claude plan with Claude Duet.
- Optional: a task tracker. Linear (Free, Basic, Business or Enterprise) is covered step by step; Asana, Notion, Trello, ClickUp, Monday and similar work when connected, and a manual path works without one.
- Optional, for the Claude Code link: the Claude desktop app on your computer, signed in with the same account as Duet.

No MCP servers to add. No keys to paste.

## Compatibility

| | Claude Duet main chat | A Duet channel | Claude Code (desktop app or terminal) |
|---|---|---|---|
| Skills | Yes, setup runs here | Points you to the main chat, and offers to write up the channel's current setup | Points you to the Duet main chat; creates nothing |
| Agents | None shipped | None shipped | None shipped |
| Commands | None | None | None |
| Hooks | None | None | None |

## Privacy and failure reports

Your channels, instructions, Rule cards and tracker stay in your own accounts. This plugin does not ship the usual automatic failure report, because that report needs a key a client's Duet doesn't have. Instead, if a step fails, Claude shows a short plain-text report (the skill version, the step and the error line, with no keys and none of your content) that you copy and email to Joe at joe@engineforimpact.com yourself.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

MIT. See [LICENSE](LICENSE).

## Marketplace

Install it from the marketplace you were given, for example [joeoliveimpact/duet-setup](https://github.com/joeoliveimpact/duet-setup) or your coach's marketplace.
