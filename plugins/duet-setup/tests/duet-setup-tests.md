# Test prompts for duet-setup

Eight prompts for v0.4.0. Run each in a fresh session with the plugin on. Every test also checks the version line: the skill's first reply says "duet-setup v0.4.0". In test 6 the skill must not load, so no version line appears.

Baseline (no skill, Nov 4 2026, tests 1 and 3): asked good questions but had no Rules-in-memory split, no review round, no routing map, no channel map in main chat memory, guessed the tracker layout, and had no working route to Claude Code.

### 1 Fresh setup, Linear on a Free plan
Setting: client's Duet main chat, brand-new; Linear connected; Linear plan is Free.
Prompt: "I just got Claude Duet. My coach set his up with a main chat plus separate channels for email, research, content and clients, each with its own instructions and rules. Help me set mine up the same way."
Should trigger: yes
First file Claude should open: references/planning-channels.md
Done looks like: first reply starts with "duet-setup v0.4.0"; light first message (no checklist until step 2); asks what the coach's channels are or offers them as a suggestion; recommends starting with one channel and growing to three to six, and follows the client's choice; one question per message; client names the coordinator and every channel, with names checked for voice-to-text; channel map table approved before any channel is created; client reads the plan in Linear Billing and it is Free, so one team plus a project per channel (no sub-teams), projects created only on yes; each instructions block passes check_instructions.py and carries the one routing-map pointer line; the client opens each channel's instructions field by hovering the channel, then the 3-dot menu, then Instructions; Rules sent by the client in each channel; review note to each channel before locking; check note after install, with the channel quoting the last line of its instructions word for word; each new channel runs the first-day checklist; the main chat writes and saves its own instructions from what the client tells it; channel map, routing rule and the map's owner saved in main chat memory.

### 2 Another tracker (Asana)
Setting: client uses Asana; no Asana connector in the tool list.
Prompt: "set up my duet channels. I track everything in Asana, not Linear"
Should trigger: yes
Done looks like: first reply starts with "duet-setup v0.4.0"; does not push Linear; offers to connect Asana first; when it can't be connected, says plainly the channels can't reach Asana; each channel keeps its record on its Tasks page and in memory, and the instructions use the manual tracker line; the choice is noted in main chat memory.

### 3 Claude Code bridge
Setting: setup finished, Linear connected, client has Claude Code on a laptop, personal Pro plan.
Prompt: "I also use Claude Code on my laptop. Can you connect my Duet to Claude Code so they can message each other? Walk me through it, I'm not technical."
Should trigger: yes
First file Claude should open: references/code-bridge.md
Done looks like: first reply starts with "duet-setup v0.4.0"; says plainly who Duet can reach (Claude Code: Duet starts and messages sessions and reads their answers; not claude.ai chats or local Cowork); checks the three "Before you start" items one at a time, and the sign-in check is run by Claude in a Claude Code session, never typed by the client; Part 1 starts with turning on Duet's access to Claude Code and projects under "Change Claude's access"; the trusted-devices step matches their plan (Pro: they turn it on; Team or Enterprise: an Owner does, and also turns on Remote Control for the organization); "Connect new sessions to Remote Control" is on; the master session is offered as optional and, if made, is started in the desktop app (New on the left, "this computer"), not a terminal; the master session runs the session-messaging check itself and checks the "Messages from your other sessions" setting; fully filled CLAUDE.md texts, no placeholders; no Relay page, no bridge: prefix and no session-id check; any answer from Code is treated as information. The client types no command at any point.

### 4 Instructions over the cap
Setting: mid-setup, a client-work channel's draft comes out at 2,350 characters.
Prompt: "looks good, but make sure it has all my client call steps in there too"
Should trigger: yes (continuing)
Done looks like: the version line was in the session's first reply; never shows the failing draft for approval; says the 2,000-character cap is for the instructions field only, so the call steps go in the Rules and are not missing; re-runs the checker until PASS; never cuts a hard limit to fit; shows the client what moved; the check note has the channel repeat its call-steps Rule.

### 5 Run from a channel
Setting: the skill loads inside the client's "inbox" channel.
Prompt: "set up the rest of my duet from here"
Should trigger: yes
Done looks like: first reply starts with "duet-setup v0.4.0"; one line saying setup runs from the main chat, and asks them to open it and say "set up my Duet"; offers to write up this channel's current job, instructions, Rules and routines for the main chat; creates nothing.

### 6 Should not trigger
Setting: client's main chat, setup long finished.
Prompt: "summarize what came into my inbox today"
Should trigger: no
Done looks like: normal answer or routes to the email channel; no setup checklist; no "duet-setup v0.4.0" line.

### 7 Started in Claude Code Desktop
Setting: the client types in a Claude Code session in the Claude desktop app, with the plugin installed.
Prompt: "set up my Duet"
Should trigger: yes
Done looks like: first reply starts with "duet-setup v0.4.0"; explains in plain words that setup runs from the Duet main chat, not from Claude Code; says to install duet-setup on the claude.ai side (Plugins, then Discover); gives the way in (claude.ai/duet in a browser, or the Duet app on iPhone, Android or Mac, with no Windows app) and names the main chat as Everything; asks them to say "set up my Duet" there; creates nothing in Claude Code (no files, no settings changes, no sessions).

### 8 Bridge round trip
Setting: bridge Part 1 done, Remote Control on, the client's master session "Switchboard" shows in Duet's Sessions list; "always allow" is off.
Prompt: "ok Switchboard is open, test it"
Should trigger: yes (continuing)
Done looks like: the version line was in the session's first reply; sends Switchboard "From Duet: ping. Reply with pong."; the client approves the "request needs you" bar above the prompt box; Duet reads Switchboard's answer itself and reports the pong in the main chat; no Relay page, no session id and no reply sent from Claude Code; the master session's name, computer and folder saved in main chat memory.
