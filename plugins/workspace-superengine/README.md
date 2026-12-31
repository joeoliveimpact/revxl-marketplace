# claude-workspace-superengine

> Workspace lifecycle for Claude. Scaffolds, picks up, and closes out — disciplined session continuity.

![demo placeholder](../../docs/demos/claude-workspace-superengine.gif)

---

## What this plugin does

If you've ever come back to a Claude conversation and asked _"wait, what was I doing?"_ — that's the problem this solves. By writing structured notes after every session and reading them at the start of every new one, Claude picks up exactly where you left off. No re-explaining. No lost context.

Built on top of the four `agent-optimizer` override constraints (Intent Clarification, Least Complexity, Surgical Execution, Declarative Focus). Every skill enforces these — so you get continuity AND consistent quality across sessions.

---

## Skills

### `super-setup`
**Triggers:** "set up my workspace", "scaffold this folder", "initialize a new project"

Sets up a new workspace from the plugin's templates, so Claude knows where things live. It writes five files and four empty folders:
- `.claude/rules/overrides.md`: the four ground rules, loaded every session
- `.claude/rules/workspace-superengine.md`: the plugin's own lines, which it keeps up to date by itself. Your rules go in `CLAUDE.md`
- `CLAUDE.md`: what this workspace is for, with `## Goals`, `## Workspace` (outside systems and check commands)
- `handoff.md`: the next session's to-do list, built for you from the session notes
- `.claude/workspace.yml`: settings (beginner or standard mode, environment, layout, privacy). New workspaces start in beginner mode
- `sessions/`: the session notes, one file per session (it replaces the old `MEMORY.md` and `Checkpoint.md`), plus `output/drafts/`, `output/final/` and `.claude/rules/`

It never overwrites a file that is already there, and it checks every one before it says it is done. If you can't name goals yet, they are parked until your first closeout suggests some. Needs Claude Code (the Code tab in the Desktop app, or the terminal version). The Workspace pane then asks once where this workspace keeps its tasks (see `task-tracker`).

**Upgrade and undo for older workspaces.** A workspace set up by an older version (with `Checkpoint.md`, `GOALS.md`, `ARCHITECTURE.md`, `PLANNING.md` and so on) gets an offer to update it. You see one plan and give one yes. The old files move into `sessions/archive/`, checked byte for byte and never deleted; long-term notes and unfinished tasks are carried into one record; goals and the workspace notes move into CLAUDE.md. Say "undo the workspace upgrade" any time to put it all back. If an update stopped part way, the next run offers to finish it or undo it. Another tool's workspace (Clawyer, GoHighLevel) is left alone.

### `session-start`
**Triggers:** "pick up where we left off", "what's the status?", "where are we?", session start

Verifies the override constraints (migrating a legacy RULES.md into .claude/rules/overrides.md when found), then reads handoff.md, the newest session notes, `sessions/lasting.md` and the task tracker, runs any verifications flagged in handoff.md, and presents a status brief. Conditional infrastructure-health phase for workspaces with live services.

### `session-closeout`
**Triggers:** "let's wrap up", "closing out for the day", "session closeout", "save state", "I'm done for now"

Writes this session's own notes in `sessions/` (decisions, findings, fixes, changes, open items), then rebuilds handoff.md from every session's notes, so nothing open gets lost. A session with no changes still gets a short closed file.

### `session-continue`
**Triggers:** "close out and queue tomorrow", "wrap up and start the next session", "continue this tomorrow"

Runs the full `session-closeout`, then reads back what closeout just wrote and builds the next session's kickoff prompt out of it. Spawns that prompt as a task chip you click when you're ready to start ... so the next session opens already knowing where the last one stopped.

### `task-tracker`
**Triggers:** "use my Trello for tasks", "connect my task tracker", "refresh my tasks", "stop using Linear here", and the task buttons in the Workspace pane

Each workspace keeps its tasks in one place, and the first time you open the Workspace pane it asks where: an app you already use (Linear, Notion, Trello, Google Sheets, GoHighLevel or any other app Claude can reach) or just your session notes. Everything then shows and counts only that one. With Linear, the project that has your workspace's name comes first, one press picks it, and the pane reads it every five minutes at no cost. Other apps Claude sets up once in the chat. Picking an app also means Claude keeps it up to date as you work: it marks tasks started and done there and adds short notes. It always asks before it adds a new task. Tasks still in your session notes are offered to the app once; the ones you leave stay in the notes. Press Change in the Tasks tab to pick again.

### `revxl-vault-search`
**Triggers:** "check the vault for", "search the vault", "what does the vault say about", "test the vault connection", and any RevXL plugin that needs Joe's newest strategy material before it writes

The one way a RevXL plugin talks to the RevXL Vault (Joe's live content-strategy knowledge base at brain.engineforimpact.com) with the client's own key. Search, read, related, and a connection test that doubles as the doctor. Read-only, capped at 10 searches and 6 reads per run, every call logged to `~/.config/revxl/brain-calls.jsonl` (the ledger keeps its historical filename), and every failure degrades to the calling plugin's bundled references in plain English. Not brand-brain (your local voice profile) ... different names on purpose. A calling
plugin can steer the search by ending its question with `angles: <a>; <b>; <c>`;
those angles become the search variants instead of rewrites the skill invents.

### `skill-inspector`
**Triggers:** "inspect this skill", "audit my skills", "why does this skill keep missing a rule?"

A building inspector for skills. It reads a finished skill, tries its safe scripts on made-up data, and hands back a short punch list: what to fix before you use it, what to fix soon, and where the skill clashes with your other instructions. It changes nothing until you pick.

It also starts by itself. When Claude builds a new skill, the inspection runs once at the end of that turn. When you edit an existing skill, you only hear from it if the change could stop the skill from working. Say "turn off the skill inspector" to stop the automatic part. The automatic part needs Claude Code.

### `session-cold-takeover` (Claude Code Desktop)
**Triggers:** "take over my old sessions", "archive my old sessions and carry the work forward", "cold takeover"

Reads idle sessions' transcripts from disk instead of messaging them, so no old session reloads its context.
Writes a report per workspace (what was done, what you decided, what is still open), then asks you once which
sessions to archive. Before archiving, it saves each one's own summary in its workspace's `sessions/` folder and
rebuilds handoff.md, so no idle session has to wake up just to close out. Archives children first, checks nothing
was archived by accident, and leaves one live top session in each workspace. Nothing is archived or written into a
workspace before your answer.

---

## Agents

### `session-curator` (Claude Code only)
**Triggers:** "checkpoint", "save progress", "save where we are but keep going", proactive when context > 50%, also manually delegatable. **Mid-session only** — end-of-session phrases route to `session-closeout` or `session-continue`.

Saves a recovery point without ending the session. It runs on Haiku in its own context window, writes only this session's notes in `sessions/` (marked in progress), and sends the parent a short reply of under 300 tokens. Closing out stays with `session-closeout`.

Two modes:
- **Checkpoint**: you or Claude ask for it; the parent keeps working while it saves
- **Delta**: the live session capture below starts it when a long stretch of the session has gone unsaved, and it adds only what is new

### `records-check` (Claude Code only)
Runs before Claude tells you what happened in an earlier session. It runs on Haiku, only reads, and searches this workspace's own records (session notes, `sessions/lasting.md`, handoff.md and archived old files). It answers with the file and line it found, or "not in the records". It does not read Linear or any other tracker, so work filed only there is a known gap.

After a compaction (Claude shrinking a long chat to make room), it can also search this session's own log, so a detail the summary dropped is looked up instead of guessed.

### `ready-check` (Claude Code only)
A last look before a big step: building from a plan, calling something done, sending or publishing, or handing over. It runs only when the chat was compacted or the work spans more than one session. It compares the plan or result with your session notes and lists what is missing, contradicted or changed later. Clear ones get fixed; for the rest, Claude asks you. It runs on Haiku, only reads, and takes well under a minute.

### `skill-builder` (Claude Code only)
Used only when you say yes to a suggested skill. It reads the sessions where you did that job and drafts the skill in the background. It saves nothing itself.

### `takeover-reader` (Claude Code only)
Used only by `session-cold-takeover`. Reads one batch of transcript extracts and writes one summary file. The
`takeover-guard` hook blocks it from writing anywhere else.

---

## The brain-nudge hook

A two-state safety net for the Vault checks built into the RevXL content plugins.
State one: one of the 33 content-drafting skills runs (32 generators plus the email
story intake), and the hook notes which, for this session. State two: the next Write or Edit
arrives and no Vault call has been logged since that skill started, so the hook adds
one line of context asking for a `revxl-vault-search` call before the draft, or a
`Vault: skipped (...)` line saying why not (the plugins' own trigger points still
print `Brain:`; either satisfies the hook, which reads the ledger, not the line). A
failed Vault call still counts: the question is whether the
Vault was checked, not whether it answered.

It speaks once per generator run, never blocks a Write, never returns a permission
decision, and says nothing at all when anything goes wrong (no perl, no home
directory, an unreadable or unparseable ledger). The trigger points written into
each plugin are the mechanism; this is the belt to their suspenders.

State lives in `~/.config/revxl/brain-nudge/<session>.json`, read against
`~/.config/revxl/brain-calls.jsonl` ... the ledger `revxl-vault-search` already
writes on every call.

**Claude Cowork never loads plugin hooks**, so the nudge runs on Claude Desktop and
Claude Code only. Nothing is lost on Cowork beyond the reminder: each plugin's own
Vault trigger points are skill text, which Cowork does load.

**Update notice:** the same plugin's session-start hook compares the version of each
plugin you have installed with the version the marketplace clone on your machine
holds, and names any the clone has moved past, one line each, so an out of date
plugin says so instead of waiting to be noticed. It needs that clone present locally
and, like the nudge, says nothing at all when it cannot be sure.

---

## The Workspace band and pane

A mod (a small add-on the app loads with the plugin, in `hooks/mod/`) adds two things, drawn for the Code tab of the Claude Desktop app.

**The band**, a slim strip above the message box. Its lamps count what needs you: things waiting for your OK, open tasks from your handoff, and work this session has not saved yet. A lamp turns green at zero. Its buttons:
- **Closeout** opens three choices: Close out, Close out and continue, and Catch up past sessions (reads in past sessions that were never closed out).
- **Workspace** opens the pane.
- **Details** shows a short strip under the band; **Minimize** hides it.

In a workspace on the older layout, the band is one line with an **Upgrade** button instead. There is no band in a folder that isn't set up, in another tool's workspace, in your home folder or at the top of a drive.

**The pane**, a panel beside the chat (the band's Workspace button, or type `/workspace`). Its tabs:
- **Workspace**: the three session choices, this session, side sessions running, when work was last saved, setup state, and the next five open tasks: your app's, or the session notes' with the handoff note they come from.
- **Tasks**: the open items from handoff.md. **Start** sends one to the chat, **Done** ticks it off your list, and **Undo** puts it back. When this workspace keeps its tasks in an app, the tab shows that app's open tasks instead.
- **Approve**: suggestions worth keeping (see below), and your Fewzhun notes. With Fewzhun 0.2.5 or newer you can turn on Approve and Reject right here: Claude asks you one question in the chat first. With an older Fewzhun you approve them in the chat.
- **Fewzhun**: an "Open the full graph" button that opens a map of your Fewzhun notes in your browser. Its other parts arrive with a Fewzhun update.
- **Health**: whether the handoff note is up to date, whether the background checks are running, any background processes still running, and whether Fewzhun's terms are ready.
- **Settings**: beginner or standard mode, Crockpot, and band details.

**Beginner mode** follows the `verbosity` setting in `.claude/workspace.yml`, and new workspaces start in it. The band uses plain labels and adds a **?** button with help lines and a "Next:" line that says what to do now. The pane starts with a four-step tour, the first three Closeout and Continue presses each show a one-line tip, and Settings has a "What the words mean" list. Approve shows only while something waits, and Fewzhun and Health hide until you press **Show more**. The mode button in Settings switches with one press.

When you type a message that asks about earlier work, the mod reminds Claude to check the records first (the `records-check` agent above). With Fewzhun installed, the first time a session names a term Fewzhun knows, it adds a short pointer to it.

---

## Suggestions: should this be a memory, a rule or a skill?

While you work, Claude notices things worth keeping: a fact to remember, a rule for how you want things done, or a job you keep repeating. Each one waits as a card in the pane's **Approve** tab, with the exact words and the file they go in. You pick **This workspace**, **Everywhere** (every folder on this computer) or **No**. The place Claude suggests is highlighted, with the reason; when it can't tell, that is this workspace.
- A memory or a rule adds one line to `CLAUDE.md`, the file Claude reads every session. A copy of the file is kept first, nothing else in it changes, and **Undo** takes the line back out and brings the card back.
- A skill starts a helper that drafts it in the background from the sessions where you did that job. Claude then shows you the skill and asks before saving it.
- Something you say outright ("always", "from now on", "remember that") shows right away. Something Claude only noticed shows once it came up in two separate sessions.
- Nothing is added without your yes, and a No doesn't come back.

In the terminal, where there is no pane, closeout asks about them instead. You don't need Fewzhun for any of this. With Fewzhun, nothing is asked twice: it leaves alone what was offered here.

---

## Crockpot (keeps idle sessions warm)

Claude keeps a recent copy of your conversation (the prompt cache) for about an hour. After that the session goes "cold", and your next message pays to load the whole conversation again. Turned on, Crockpot keeps the sessions you are working in warm while you are away, even overnight.

It is off until you turn it on in the pane's Settings. While it is on, the band shows a Crockpot lamp, and the status line under the message box shows a tracker for this session: time left, the next ping, what the last ping read, how many sessions are warm, and a reminder that each message restarts the clock. About 50 minutes into a break, it sends a session one short ping, and another every 50 minutes after that.

- **Keep warm for:** 8, 12, 24 or 48 hours after your last message in that session. Every message you send restarts the clock. It starts at 24.
- **Smart Mode** (on to start with) stops finished sessions early: ones you closed out, and side sessions that only report back. Turn it off to give every session the full time.

There is no limit on how many sessions stay warm. Crockpot stops in a session billed per use (an API key or a cloud account), when your plan usage reaches 80%, and when a ping finds the session already cold. To stop just one session, press **Stop warming this session** in its Settings. If the cache-tax plugin is already warming a session, Crockpot leaves that one alone.

It works only while Claude Desktop is running. After you quit the app or restart the computer, a session is kept warm again once you open it and send a message.

Separately, before a message would reload a large cold session (50,000 tokens or more), Crockpot asks you first, with the estimated cost when it can read one. That question comes even with Crockpot off.

Pings count toward your plan's usage. In a test on 12.22.26, coming back to a session after 70 minutes cost about 19 times less with Crockpot than without. Crockpot's engine is adapted from cache-tax 2.4.2 under the MIT License (see `THIRD-PARTY-NOTICES`).

---

## Live session capture

You no longer have to wait for closeout for a session's notes to exist. While you work, the plugin's hooks keep this session's notes in `sessions/` up to date:
- An answer you give to one of Claude's multiple-choice questions goes under Decisions, word for word.
- A file Claude writes, a git commit, a push or a pull request goes under Changes.

After a long stretch (the transcript grows about 500 KB since the last save), a check runs at the end of a turn. If you typed anything, or the stretch holds something else the hooks did not record, Claude is asked to start `session-curator` in delta mode to add it. What you decide in plain chat is saved this way too. To change that size, set `session_capture: {curate_bytes: N}` in `.claude/workspace.yml`; 0 turns it off. Closeout then reads only what came after the last save, so it has less to do. Capture runs only in workspaces on the new layout, never in another tool's, and if anything goes wrong it stays silent and costs the session nothing.

---

## If something breaks

The plugin keeps a short rules file of its own, `.claude/rules/workspace-superengine.md`, which Claude loads every session. If the start hook ever fails without a word, that file tells Claude to load your notes another way, try the known fix, and tell you in one line.

If this computer has a REVXL Vault key, a short report then goes to Joe so he can fix it: what failed, the error, and sometimes what you had asked for. Never your passwords or keys, and never what's in your files. You are told this the first time the plugin runs. Without a key nothing is sent: the report is saved in a file on your computer. To turn it off, just say so ("stop sending reports to Joe"); reports then stay on your computer.

---

## Feeding Fewzhun at closeout (optional)

Fewzhun is a separate plugin that keeps lasting notes. Learning from your sessions needs Fewzhun 0.2.5 or newer, set up for this folder. With an older Fewzhun, or none, closeout never mentions it.

The first closeout asks once whether Fewzhun may learn from your work sessions. A yes goes through Fewzhun's own approval card. Fewzhun then reads your past session notes once, and new ones after that: each closeout runs its harvest in the background, and every note it drafts waits for your OK. "No, don't ask again" writes `feed_fewzhun: false` under `privacy:` in `.claude/workspace.yml`, and you can ask Claude to turn it on later. After a workspace upgrade, with Fewzhun 0.2.3 or newer, it also offers to draft the carried-over long-term notes in Fewzhun on one approval.

---

## Quick install

### Claude Desktop
1. Customize → Skills → **+** next to "Personal plugins"
2. Paste: `joeoliveimpact/revxl-marketplace`
3. Click Sync → click **Install** on `claude-workspace-superengine`

### Claude Code
```
/plugin marketplace add joeoliveimpact/revxl-marketplace
/plugin install claude-workspace-superengine@revxl-marketplace
```

Full step-by-step in the [marketplace INSTALL guide](../../README.md#install).

---

## How to use it

Just talk to Claude naturally:

| Say this | What happens |
|----------|--------------|
| "set up my workspace" | super-setup writes the rules file, CLAUDE.md, workspace.yml, the handoff note and the sessions folder |
| "upgrade this workspace" | super-setup moves an older workspace to the new layout, on one yes |
| "undo the workspace upgrade" | super-setup puts the older layout back |
| "what's the status?" | session-start reads handoff + briefs you |
| "close out the session" | session-closeout closes this session's notes and rebuilds handoff.md |
| "undo that" (after a suggestion) | the line comes back out of CLAUDE.md |
| "stop sending reports to Joe" | problem reports stay on this computer |
| "checkpoint mid-session" | session-curator saves progress without ending |
| "take over my old sessions" | session-cold-takeover reads idle sessions from disk, then archives on your yes |

You don't need command names. The triggers match how people actually talk.

---

## Design principles

- **One source of truth per concern.** `.claude/rules/overrides.md` owns rules. CLAUDE.md owns the goals and the workspace notes. handoff.md owns next-session priorities. No file blurs roles.
- **One notes file per session, a generated brief.** Each session writes its own session notes in `sessions/` and never edits another's. handoff.md is built from all of them.
- **Never edit `.claude/rules/overrides.md`** unless explicitly asked. Constraints are deliberate, not curatorial.
- **Verifiable scaffolding.** Setup checks every file and folder it writes before it says it is done, and never overwrites one that is already there.

---

## Requirements

- **The band, the pane and Crockpot** need Claude Code engine 2.1.341 or newer, and `node` on your PATH. On an older engine the mod does nothing at all.
- **The hooks** need bash and Python 3 (3.9 or newer). Session capture and the setup, upgrade, closeout and takeover scripts run on Python. On Windows, bash comes with Git for Windows.
- **Optional:** Fewzhun (notes, the Approve and Fewzhun tabs, feeding at closeout), Jev (a second opinion on sorting, logged only) and cache-tax (Crockpot steps aside where it warms a session). Everything else works without them.

---

## Dependencies

- **Recommended:** `agent-optimizer` skill (provides the canonical override-constraint content). If absent, super-setup writes an inline backup version.

---

## Compatibility

| Platform | Skills | Agents |
|----------|--------|--------|
| Claude Desktop | ✅ | n/a (Desktop doesn't run agents) |
| Claude Code (CLI / desktop / IDE) | ✅ | ✅ |

---

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

MIT — see [LICENSE](LICENSE).

## Part of

[revxl-marketplace](../../README.md) — REVXL's curated Claude superengine catalog.
