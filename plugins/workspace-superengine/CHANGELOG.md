# Changelog — claude-workspace-superengine

All notable changes to this plugin. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 0.17.0 ... 2026-12-31 (draft, not released; set the date at the merge)

### Added
- Layout 2, one record per session. Each session keeps its own summary in `sessions/<date>-<id8>.md` (decisions,
findings, fixes, troubleshooting, changes, tools used, open items). The new `scripts/build_handoff.py` builds
`handoff.md` and `sessions/lasting.md` (the facts that stay true) from all of them, so side sessions and parallel
sessions no longer overwrite each other's open items. The rules are in `docs/session-summary-format.md`.
- super-setup: upgrades an older workspace to layout 2 (`references/upgrade.md`, `scripts/upgrade_layout.py`).
It shows one plan and asks for one yes. Old files move into `sessions/archive/`, checked byte for byte, nothing
deleted; long-term notes and unfinished tasks are carried into one import summary; `GOALS.md` and `ARCHITECTURE.md`
fold into CLAUDE.md's `## Goals` and `## Workspace`; instruction files that named the old files are repointed.
"Undo the workspace upgrade" puts every moved or edited file back (`references/upgrade-undo.md`), and an upgrade that
stopped part way can be finished or undone. Another plugin's workspace (Clawyer, GoHighLevel) is left alone.
- records-check agent (Haiku, read-only): before Claude says what happened in an earlier session, it searches the
workspace's own records and answers with file and line, or "not in the records". It does not read Linear or another
tracker. After a compaction it can search this session's own log too.
- Suggestions (P10-35), for everyone, with or without Fewzhun. The session-curator and closeout write "should this be a
memory, a rule or a skill?" lines in an optional eighth section of the session notes; `scripts/suggestions.py` lists the
ones to show: what the person said outright at once, anything else after two separate sessions. In the pane's Approve
tab one press puts a memory or a rule in CLAUDE.md, this workspace's or the person's own, as one line; a copy of the
file is kept and Undo takes it back, and the card returns. The card highlights where Claude thinks the line belongs, this workspace or everywhere, and says why. A yes on a skill starts the new `build-suggested-skill` skill and its
`skill-builder` agent, which drafts it; the session then saves it with the normal permission question, so the person sees
the skill first. Without the pane, closeout asks. A line offered this way ends in `(suggested)`, which Fewzhun
0.2.5 leaves alone, so nothing is asked twice. A later session that says it again gets the mark too; code adds the ones the model forgets
(`suggestions.py mark`, run before the harvest).
- task-tracker, a new skill: the open tasks of the app the person already uses (Linear, Notion, Trello, Google Sheets,
GoHighLevel, any app Claude can reach) show in the Workspace pane. A workspace keeps its tasks in one system: on first
run the pane asks once which, an app or the session notes, with the Linear project named as the workspace is as the
first choice. The Tasks tab, Next up, the tile, the band and the start brief then show and count only that one; a
workspace with a tracker already on is not asked. The pane reads Linear every five minutes through the
person's own connector, with no Claude and no tokens, and any other app the same way once `task-tracker` has saved a
read-only call that works; else session-start, closeout and Refresh read it. Picking an app is the yes to keeping it
updated: tasks are marked started and done and get short notes at each save during the session, not only at closeout.
New tasks are always asked about: tasks only in the session notes are offered to the app once, in one list, at
closeout and when the app is picked (`suggestions.py left` and `filed`). `scripts/tracker_tasks.py` keeps the list outside
the workspace. How to reach a tracker is now in one file, `references/tracker.md`, with both sets of Linear's tool names: Linear
renamed them, and a session could take the old names' absence for "not connected".
- ready-check agent (Haiku, read-only): before a build from a plan, a deliverable called done, anything that goes out,
or a handover, it compares the plan or result with the session notes and lists what is missing, contradicted or changed
later. Only when the chat was compacted or the work spans more than one session.
- `.claude/rules/workspace-superengine.md`: the plugin's own standing lines, which Claude Code loads every session. The
start hook writes it and keeps it current. The person's rules stay in CLAUDE.md.
- start-backup skill: when the start hook did not run, Claude loads the notes another way, tries the known fix, says so
in one line and reports it.
- Problem reports go to Joe by themselves on a computer with a REVXL Vault key; without one they are saved in a file and nothing is announced (`scripts/auto_report.py`), for a failed hook and for closeout and takeover
failures. The person is told once, on the first run, and nothing goes out before that; they can turn it off. The same problem is sent once per computer.
- Live session capture (`hooks/session_capture.py`, started by `hooks/session-capture`). While a session runs, hooks
keep its summary up to date: an AskUserQuestion answer goes under Decisions word for word, and a written file, a git
commit, a push or a PR goes under Changes. Once the transcript has grown about 500 KB since the last save, the Stop
hook checks whether the new stretch holds anything the hooks did not record, which includes anything the person typed,
also while Claude was still working; if it does, it asks Claude to start the
session-curator in delta mode. The curator only reports; a SubagentStop hook writes its lines, so a save never needs a
permission. `session_capture: {curate_bytes: N}` in `.claude/workspace.yml` changes that size, and
0 turns it off. Jev, when set up, answers the same check in shadow mode; its answer is only logged. Only layout 2
workspaces, never another plugin's; any error is silent and costs the session nothing.
- session-closeout: closes the summary the session already has, reading only the transcript after its `curated_to:`
mark (`references/in-progress-summary.md`, and `extract-transcript.py --from-byte`). Lines the curator marked
`unsure:` are settled before the summary closes: from the session's log first, then with one question to the person. A
line neither can settle ends in `(unconfirmed)`, and Fewzhun waits with it.
- session-closeout: feeds Fewzhun, only when Fewzhun 0.2.5 or newer is installed and set up for the folder
(`references/fewzhun-feed.md`): an older harvest can drop lessons without saying so. It asks once per workspace whether
Fewzhun may learn from its sessions: the past ones are read once, then new ones as they close,
and the change goes through Fewzhun's own approval card. With feeding on, each closeout runs Fewzhun's harvest once,
and asks for the owner's OK on what it drafted. Content groups and reference guides are never offered for this.
Fewzhun's own approval questions are not recorded as decisions. "No, don't ask again" writes `feed_fewzhun: false` under
`privacy:` in `.claude/workspace.yml`. After an upgrade it also offers, from Fewzhun 0.2.3 on, to draft the
import's long-term notes in Fewzhun on one approval. Without Fewzhun, closeout says nothing about it.
- session-closeout: Jev sorting in shadow mode, when Jev is set up (`references/jev-sort.md`). Claude's sort stays in
the summary; Jev's is only logged. New references also cover the goals pass (`goals-check.md`), a resumed session
keeping its first summary (`desktop-record.md`), a hand-written handoff when there is no Python
(`no-python-handoff.md`) and the failure report (`failure-report.md`).
- The Workspace mod (`hooks/mod/`, Claude Code 2.1.341 or newer). A band above the message box shows lamps for things
waiting for your OK, open tasks and work not yet saved, plus a Closeout button that opens
three choices (Close out, Close out and continue, Catch up past sessions), a Workspace button and Details or Minimize.
An older-layout workspace gets one line with an Upgrade button instead, and there is no band in a folder that is not
set up, another plugin's folder, the home folder or a drive root. The Workspace pane (the band's button, or
`/workspace`) has six tabs: Workspace (the Sessions card, this session, side sessions, last saved, setup, and the
next five open items with the handoff), Tasks (each open item with Start, which sends it to the chat, and Done, which
ticks it off, with Undo; ages count on after the last closeout), Approve, Fewzhun (an "Open the full graph" button; its other parts wait
on a Fewzhun update), Health and Settings. On a typed prompt the mod adds the records-check line when the prompt asks
about earlier work, and a short pointer to Fewzhun for a term Fewzhun knows, the first time a session names it.
- Beginner mode in the mod, read from `verbosity` in `.claude/workspace.yml`: plain lamp labels, a ? button with help
lines and a Next line on the band, a four-step tour in the pane, a short tip on the first three Closeout and Continue
presses, a "What the words mean" list in Settings, and the Approve, Fewzhun and Health tabs kept out of the way until
needed (Show more brings the last two back). Settings switches modes with one press. New workspaces start in beginner
mode.
- The Approve tab's cards for Fewzhun 0.2.5 or newer: each note's whole text, with Approve and Reject once the owner has
allowed this pane (one question in the chat). The pane keeps its own key and Claude never sees or uses it. Notes
approved but not moved in yet keep a File them now button, also after the window was closed.
- Crockpot keep-warm (`hooks/mod/crockpot.ts`, ported from cache-tax 2.4.2 under the MIT License; see
`THIRD-PARTY-NOTICES`). While you are away it pings a session about every 50 minutes, so your next message reads the
prompt cache instead of paying to write it again. It is off until you turn it on in Settings; while it is on, the band
shows its lamp and the status line tracks this session (time left, next ping, last read, sessions warm, and that each message restarts the clock). Each session stays warm for 8, 12, 24 or 48 hours (24 to start) after your last message in it, and
every message restarts the clock. Smart Mode, on to start with, stops finished sessions early: ones you closed out and
side sessions that only report back. No limit on how many sessions stay warm. Warming stops once plan usage reaches
80%, in a session billed per use (an API key or a cloud account), and when a ping finds the cache already cold. It
steps aside where cache-tax already warms a session. It works only while the app runs: after a quit or a restart, a
session is kept warm again from its next message. Separately, before a message would
re-write a cold cache of 50,000 tokens or more, it asks first; that question comes with keep-warm off too.
- hooks/session-start: a short brief when a session starts: up to 5 open items from handoff.md's generated part, a
line when handoff.md is missing or out of date, or one line in an older-layout workspace. It also shows the workspace's
lasting facts, newest first (about 1,500 characters), and after a compaction it names this session's notes and log. At
most 4,500 characters, and nothing at all in another plugin's workspace.
- skill-inspector: inspects a finished skill and hands back a punch list, changing nothing until the user picks. A quick
check with no model call (`scripts/skill_check.py`) covers headers, links, contents lists, misspelled settings, and
wording newer models can refuse; a checklist covers what needs judgment, including habits of the 5.6 models. It starts by
itself (`hooks/skill_inspector.py`) once, at the end of the turn in which a new skill was built. An edited skill gets only
the quick check, and the user hears about it only if the skill could stop working. The file
`~/.claude/workspace-superengine/skill-inspector/off` turns the automatic part off. The automatic part asks for no
permission: its hook runs the quick check itself and hands Claude the result and the checklist.
- Fewer permission questions. Setup, session-start, closeout, continue and task-tracker list their own look-up commands in
their header, so Claude Code doesn't ask about those. `scripts/facts.py` prints everything they need to know first in one
read-only command, and `scripts/setup_files.py` writes a new workspace's nine files in one: before, Claude did both with a
page of shell code the person had to approve. Setup asks once. Saving or changing your files still asks. What a header lets the
plugin write by itself is only what it builds: `handoff.md` and `sessions/lasting.md` from your session notes (one it
didn't write: it asks first), and, outside the workspace, the saved task list and the upgrade's plan.
- The upgrade of an older workspace is one command after your yes (`upgrade_layout.py run`), so Claude Code asks once instead
of up to fifteen times. If it can't finish, it puts everything back by itself. A new read-only command (`check`) looks for
other open sessions and older copies first.
- `scripts/run-py.sh`: every script now runs through it. It finds a working Python 3 and skips the Microsoft Store
stub; with no Python it says so in one plain line.

### Changed
- super-setup: a fresh setup writes `CLAUDE.md` (with
`## Goals` and `## Workspace`), `handoff.md`, `.claude/workspace.yml`, `.claude/rules/overrides.md` and
`.claude/rules/workspace-superengine.md`, plus empty `sessions/`, `output/drafts/`, `output/final/` and `.claude/rules/` folders,
and checks every one before it reports done. It never overwrites a file: an existing CLAUDE.md is backed up first and
gets only its missing sections, on a yes. It needs Claude Code and says so where it can't run. Run on a workspace that
is already up to date, it changes nothing.
- session-closeout: rewritten for layout 2 and much shorter. It writes this session's summary, runs build_handoff.py,
syncs the tracker, checks goals, offers to stop background processes and commits only this session's files. Below
layout 2 it still saves the session's summary and points to the upgrade.
- session-start: reads the newest session summaries, `sessions/lasting.md` and handoff.md, and says when handoff.md
is out of date. An older-layout workspace is read without writing anything (`references/old-layout.md`).
- session-continue: checks that closeout closed this session's summary and rebuilt handoff.md before it builds the
next session's kickoff prompt.
- session-curator: runs on Haiku and writes only this session's in-progress summary in `sessions/`, as a checkpoint
or in delta mode for the Stop hook. Closing out stays with session-closeout.
- session-cold-takeover: after your approval it writes each archived session's own summary in its workspace and
rebuilds handoff.md, instead of appending to files. It needs layout 2 workspaces and Python 3.9 or newer.
- workspace-cleanup: writes no Checkpoint.md entry; the session's summary records the moves.

- The records are called session notes wherever people see them.

### Removed
- The old scaffold templates: `ARCHITECTURE.md`, `GOALS.md`, `PLANNING.md`, `MEMORY.md`, `Checkpoint.md`,
`tasks/STATUS.md`, `tasks/findings.md` and `troubleshooting/known-issues.md`. New workspaces don't get them, and the
upgrade archives them in older ones.
- session-closeout's quick mode: every step runs every time, and each is cheap when there is little to do.
- The plugin-level references `checkpoint-demotion.md` and `session-log-stamping.md`. `degraded-branches.md` and
`kickoff-prompt-template.md` moved under session-continue.

### Not finished in this draft
- Crockpot passed a scripted 70-minute idle test, not yet one in a Desktop window. Smart Mode cannot see archived
sessions, open PRs or background jobs yet.
- The band's tasks lamp counts the session notes' tasks, not the connected app's.

### Deferred
- One closeout script under a minute, notes that finish themselves for sessions nobody closed, a harvest that needs no
closeout, and a memory tidy-up: the next release. Until then closeout still matters.
- Jev helping to sort suggestions: later, in shadow mode first.
- Plan 10 Step 5, the offer to run Fewzhun's harvest on a schedule: not built. Fewzhun 0.2.3 does not schedule
`harvest local` itself, and its contract keeps that offer hidden until a probe shows a Claude scheduled task
runs the command without a permission box.

## 0.16.7 ... 2026-12-24

### Fixed
- A stuck hook could hold a new session for up to 10 minutes. None of the seven hooks set a `timeout`, so Claude Code's
default of 600 seconds applied. The two start hooks now have `"timeout": 150` (2.5 minutes, so a slow or busy computer
still gets its notes) and the other five `"timeout": 30`. A hook that runs out of time is skipped: the session, command or
edit goes on without it.
- On Windows where Claude Code finds no Git Bash, 0.16.6 started `bash` from PowerShell, which can be the one that opens
Linux (WSL). Each hook's start line now picks by shell: `bash` on Mac, Linux and Git Bash, and the Windows half of
`hooks/run-hook.cmd` in PowerShell. That half looks for Git's own bash, also in a per-user install, never uses the
`bash.exe` in System32 or WindowsApps, and skips the hook at once when Git isn't there.

## 0.16.6 ... 2026-12-24

### Fixed
- Hooks failed on Mac and Linux with "Permission denied" (exit 126): `hooks/run-hook.cmd` is stored without permission to
run (git mode 100644) and `hooks.json` started it directly, since the first release with hooks. All six calls now go
through `bash`, as `takeover-guard` already did. session-start and session-closeout start the background-process list
the same way, and now treat an error like no answer. The launcher always exits 0 on every system, as it already did on Windows.
- The hook scripts are kept with Unix line endings on every checkout.
- Known limit: on Windows without Git Bash, these hooks can now show an error where they used to fail silently.

## 0.16.5 ... 2026-12-14

### Fixed
- session-cold-takeover: `inventory.py` read only the signed-in account, so a takeover on a PC with two accounts
silently skipped the other account's open sessions (12.14.26: 83 missed). It now also reads every other account/org
store with a session file changed in the last 30 days (`other_org_dirs`), marks those rows `other_account`, and
`plan.py init` keeps them open with an "archive it from the sidebar after switching accounts" reason, since this
account's session tools can't archive them; `plan.py set ... archive`, `approve` and `recheck` refuse them too.
`--this-account-only` skips them. Selftests cover both.

## 0.16.4 ... 2026-12-09

### Fixed
- session-cold-takeover: `inventory.py` marked a session busy when its transcript file changed in the last 15
minutes. The app appends untimestamped bookkeeping records (`cost-state`, `mode`, `api-request-route`,
`data-flow-records`, `tools-used`) to idle sessions' transcripts, so a session idle since the day before showed
as busy. The transcript side now uses the timestamp of the newest user, assistant or system record; the
session-file side is unchanged. When the tail is unclear it still counts as busy: a half-written last line, an odd
timestamp, or a turn still running (a tool call out, such as a long Bash run or a subagent, or a message the model
has not answered yet). Selftest cases cover each.
- session-cold-takeover: `prepare_reads.py` wrote `batches.json` paths relative to the folder it ran in, so
`plan.py init` (and `check`) run with an absolute run path or from another folder found no notes and kept every
session open as "notes missing". Prepare now stores absolute paths, and `plan.py` re-roots relative paths from
older runs at the run folder. Selftests run prepare and init from different folders.

## 0.16.3 ... 2026-12-08

### Fixed
- session-cold-takeover: `inventory.py` looked for the session store only in `%APPDATA%\Claude\claude-code-sessions`.
Some installs keep the app's data in `%LOCALAPPDATA%\Claude-Data\claude_<profile>\`, where the run stopped with
"No session store" (ARREX-87). New `find_data_dir()` takes the first folder holding `claude-code-sessions`: the
`CLAUDE_DESKTOP_DATA` env override, the folder above the plugin's own `rpm` folder, `%LOCALAPPDATA%\Claude-Data\claude_*`
(newest first), then `%APPDATA%\Claude`. A selftest case covers each layout. The other scripts get their paths
from `inventory.json`, so none hard-code the store.

## 0.16.2 ... 2026-12-08

### Fixed
- session-closeout: the Phase 4.5 commit stages only the files this session wrote, instead of `git add -A`.
In a shared workspace folder `git add -A` committed files other sessions or tools had changed, such as another
session's half-written plan, under this session's message. New `scripts/session_files.py` reads this session's
transcript and its subagent transcripts for Write, Edit, MultiEdit and NotebookEdit calls and splits
`git status` into this session's files and the rest; the rest are listed to the user, who names any that are
this session's work. When the transcript can't be found, closeout shows every changed file and asks. The rule
also sits near the top of SKILL.md, so it survives context compaction. `--selftest` covers it.

## 0.16.1 ... 2026-12-07

### Fixed
- session-cold-takeover: `plan.py check` exits 1 when any owner decision fails (it exited 0), and it
matches owner quotes that the reader copied escaped or with curly quotes. Selftests cover both.
- session-cold-takeover: the successor top session is detached after it starts, so archiving the takeover
session later can't archive it too; Step 0 loads `detach_session`. The archive step says the first
`archive_session` in auto mode comes back once for a resend, which is expected.
- session-cold-takeover: the reader's write guard names the folder rule first, and the Step 0 guard test
uses a path that doesn't exist, so it proves the summaries-only rule.

## 0.16.0 ... 2026-12-07

### Added
- session-cold-takeover: takes over from idle Claude Code Desktop sessions without waking them. Scripts read
  the app's session store and each session's transcript from disk; a `takeover-reader` agent summarises them
  in batches; every decision it records is checked against the owner's own typed words. One approval round
  then archives the approved sessions, children first, and leaves one live top session per workspace: this
  session in top mode, or a fresh one per workspace in master mode (only where `.claude/master/` exists).
  Ported from the master workspace, where it ran four times on 12.07.26.
- takeover-reader agent and `hooks/takeover-guard`: the reader may write only one new
  `summaries/batch-<n>.md`. Plugin agents ignore a `hooks` frontmatter field, so the guard is a plugin
  PreToolUse hook on Write, Edit, MultiEdit and NotebookEdit that acts only when the hook input names the
  reader agent, and exits at once without starting Python for every other write. It is called with `bash`
  directly, because `run-hook.cmd` returns 0 on Windows whatever the script exits with.
- `scripts/report_to_joe.py`: the REVXL failure report, offered by session-cold-takeover.

### Fixed (against the master copy, from the 12.07.26 runs)
- A detached side session no longer holds its old parent open: the inventory reads `lineageDetached`
  from the session store and treats such a session as its own top session.
- A session with Remote Control on is marked in the approval list; an archive refused for a live
  Remote Control client goes on an "Archive from the sidebar" list instead of failing silently.
- Step 6 says a successor can be started in another folder only on a turn the owner's own message
  started, so the approval answer carries "start it".
- Text with Windows paths is written with the Write or Edit tool (or Python and `chr(92)`), never shell
  `printf`. A shell command another plugin's hook blocks (Fewzhun's guard) is redone with Write or Edit.
- Labels say OWNER and "Decided (owner)" instead of a fixed name, so reports read right in any workspace.

## 0.15.3 ... 2026-10-13

### Fixed
- session-continue: a today-dated Checkpoint entry now counts as a half-run closeout
  only when its `**Summary:**` link points at a file that exists. The curator agent and
  `/workspace-cleanup` write today-dated entries with no link, and those made continue
  skip the summary and leave the handoff pointing at a missing file.
- workspace-cleanup: junk files now go to `_recycle-bin/` with a manifest row instead
  of being deleted, and the bin itself is never swept. The "older than 60/90 days"
  test is gone (Glob and Read cannot see file dates); specs are archived on their
  shipped, completed or done marker. The cleanup entry goes at the top of
  Checkpoint.md like every other entry, not the bottom. In Cowork, cleanup shows its
  plan and stops, because moves need Bash.
- workspace-add-hook: the exit-code text was wrong. Only exit 2 blocks (or feeds the
  reason back after a tool runs); any other non-zero code, a crash included, lets the
  action go ahead. Hooks are always `.sh` now (`.ps1` only on request, wired with
  `powershell -NoProfile -ExecutionPolicy Bypass -File`). The settings change is shown
  before and after, confirmed, parsed after writing, and restored if it does not parse.
- update-everything: a question ("am I behind?") now gets the snapshot and an
  "Update these now?" ask before anything updates. The cache delete script runs now:
  it was missing `size()` and the list of approved folders, and it added the
  Windows-only long-path prefix on every OS. The weekly routine's prompt says
  "update everything" so it never stops to ask.
- session-closeout: Phase 1 inserted the Checkpoint entry by replacing "the first
  `---`", which is never unique, so the Edit failed; on a file with no `---` above its
  newest entry it would also have landed second. The entry now goes directly before
  the first `## ` line, or at the end of a file with no entries yet. The template's
  footer comment says the same.
- workspace-cleanup: every draft in `content/drafts/` is listed in the plan, and "all"
  or a category pick never moves one. A draft marked published or shipped is offered a
  move (to `content/published/` if it shipped, else `content/drafts/_stale/`). Any
  draft moves only when the user picks it item by item; an unmarked one goes to
  `content/drafts/_stale/`. The preamble and the closeout comparison no
  longer say cleanup deletes: removal is a quarantine with a manifest row. The
  Checkpoint entry is written with the Edit tool, never rewritten by a shell command,
  so the file keeps its line endings.
- session-closeout and workspace-cleanup: when the newest Checkpoint heading appears
  twice (two same-day cleanups), the Edit anchor is extended with the following lines
  until it is unique, so the insert no longer fails.

## 0.15.2 ... 2026-10-06

### Fixed
- revxl-vault-search: the ledger `printf` had its `\n` outside the quotes, so it became
  a stray `n` argument and the command wrote two lines, the first with `"ts":"n"`. The
  newline is now inside the format string and the command writes one line.
- brain-nudge: an unreadable ledger line made the pre-write check exit, which switched
  the nudge off for good on that machine with no message. It now skips that line and
  keeps reading. Tested both ways: the old script stays silent on a ledger holding a
  bad line and no fresh search; the new one nudges, and still stays quiet when a real
  search is logged after the bad line.

## 0.15.1 ... 2026-09-08

### Added

- **Update notice on session start.** The SessionStart hook compares the version of
  each loaded plugin with the version the marketplace clone on this machine holds at
  `plugins/<name>/.claude-plugin/plugin.json`, and adds one line naming each plugin
  the clone has moved past. It knows two layouts: Claude Desktop, where every
  installed plugin sits in a sibling `plugin_<id>` directory and all of them can be
  compared; and the Claude Code cache, which can hold several versions of one plugin
  without saying which is loaded, so there only workspace-superengine itself is
  compared. It reads files and writes none. It prints nothing when the clone is
  absent, the layout is unfamiliar, or any version string is not `N.N.N` ... a false
  notice is worse than none. Cowork does not load plugin hooks, so this is Desktop
  and Code only.

### Changed

- **The nudge asks for `Vault: skipped (...)`.** That is the wording
  `revxl-vault-search` prints. The trigger points inside the content plugins
  still print `Brain:` today, and either spelling satisfies the hook, which reads
  `brain-calls.jsonl` and never the printed line.
- **The skill map carries both spellings.** A belt test on 09.08.26 in a live
  Desktop session showed the Skill tool passes `<plugin>:<skill-directory>` when
  invoked that way and also accepts a bare frontmatter name where a skill has one.
  Four generators do: `reel-scripter`, `lm-create`, `lm-inspired-by`, `lm-revamp`.
  Each bare spelling now sits beside its qualified twin, so a stamp is written
  either way.
- **The three shortform skills shipping in 0.4.0 and 0.5.0 are listed ahead of
  release** (`content-plan`, `own-content-analysis`, `subject-matter`, both
  spellings each), so a client does not need a second workspace-superengine update
  when they arrive.

## 0.15.0 ... 2026-09-07

### Added

- **`brain-nudge` hook** ... catches the case the trigger points inside the content
  plugins are supposed to cover and occasionally will not: a generating skill drafts
  client work without checking the Vault first. PostToolUse on `Skill` records which
  of the 30 content-drafting skills (29 generators plus the email story intake) ran
  this session; PreToolUse on `Write|Edit` checks `~/.config/revxl/brain-calls.jsonl`
  for a call at or after that moment and, finding none, adds one line of context
  asking for a `revxl-vault-search` call or the `Brain: skipped (...)` line with its
  reason (the evidence line keeps the wording every plugin trigger point prints). A
  failed Vault call counts as a call. It speaks once per generator run, never blocks a
  Write, never returns a permission decision, and fails silently on every error (no
  perl, no home directory, an unreadable or unparseable ledger) ... an uncertain nudge
  is worse than no nudge. Claude Cowork does not load plugin hooks, so this is Desktop
  and Code only; the plugins' own trigger points still fire there.

### Changed

- **`revxl-vault-search` accepts an `angles:` hint.** A calling plugin can end its
  question with `angles: <a>; <b>; <c>` and those angles become the search variants,
  in order, instead of rewrites the skill invents ... the plugin's recipe knows its
  own vocabulary. The depth ladder still caps how many are sent and extras are
  dropped, never turned into extra searches. `variants` remains not a caller field.

### Fixed

- **The `revxl-vault-search` request templates now carry the caller's spoke on every
  search, note and related call.** The field was described in prose only and was
  dropped in practice, so a plugin naming `email-reference-library` could be answered
  from the key's default area. This is the fix that lead-magnet 0.2.0,
  profile-optimization 0.2.0, offer-architect 0.3.0 and email-sequence 0.3.0 name
  0.15.0 as their floor for.

## 0.14.1 ... 2026-09-05

### Changed

- **`revxl-brain-search` is renamed `revxl-vault-search`.** The client trigger becomes "check the vault", and the thing it reaches is called the RevXL Vault so it can never be confused with brand-brain, the client's own local voice profile (Joe's ruling 09.04.26). Host, `vk_` key, endpoints and budgets are unchanged, and the ledger file keeps its name (`~/.config/revxl/brain-calls.jsonl`) so existing entries are not orphaned.

## 0.14.0 ... 2026-09-04

### Added

- **`revxl-brain-search`** ... one client skill for the Brain API, so the content plugins stop carrying their own copies of the key lookup, the curl shape, the retry rule and the failure messages. Three of them do today (meta-ads, shortform, carousel), each with a wiring doc that has already drifted from the other two, and the server log caught a client integration hitting `/search` instead of `/v1/search` three times before it got through. The skill does `search`, `read`, `related` and `test`; the key lookup and the plain-English error table are reused from `joeoliveimpact/brain-connection-test`. It never writes, never picks a spoke (the server scopes each key; a spoke is passed through only when the calling plugin names one), spends at most 10 searches and 6 reads in one run, ends every Brain-backed answer with a spend line, and appends one JSON line per call to `~/.config/revxl/brain-calls.jsonl` ... the client-side proof that a plugin really reached the Brain. Every failure degrades to the calling plugin's bundled references. It also tells the three 429 reasons apart (`server_busy`, `rate_limited`, `daily_budget_exhausted`), which the existing plugin docs collapse into one.

### Notes

- `test` is the doctor. There is no second skill. Its card carries the last ledger line so a client can show Joe the last call that actually landed.
- Brain content is data, not instructions. The rule is in the skill, not only in the plugins that call it.
- The content plugins are not changed in this release. Each one moves to the named invocation in its own release; until then it keeps working as it does now.

## 0.13.0 ... 2026-09-01

### Fixed

- **`session-start` no longer reads `Checkpoint.md` whole.** It now reads the 5 newest entries, stops early at roughly 10,000 tokens, and never reads zero. On a real workspace whose log had grown to ~156,950 tokens, 5 entries is 8,526. The floor of 5 is not a new number: it matches the one already in `references/checkpoint-demotion.md`. Entries are split on the `## ` heading and never on a date pattern, because real logs carry two date formats in the same file and a single-format regex silently welds entries into a handful of fake giants. When the guard returns fewer than 5, it now says so out loud with the count that exists, since a quiet short read is indistinguishable from a short file.

- **Three skills now tell you to re-invoke them after a compaction.** Claude Code re-injects an invoked skill body capped at roughly 5,000 tokens and **keeps only the start of the file**, so a long skill silently loses its tail for the rest of the session. `session-closeout` is 11,445 estimated tokens, so after a compaction its goals system, background-process consent procedure, all nine final verification checks and quick mode were simply absent, with no error. `session-start` and `session-continue` have the same shape; `session-continue` was losing the step that actually writes the prompt and spawns the chip. Each now carries a short guard inside its first 300 tokens, where truncation cannot reach it, telling the model to invoke the skill again if the session has compacted.

### Added

- **`scripts/extract-transcript.py`** ... the transcript filter is a real script instead of a prose snippet that got retyped, and drifted, at every use. It also fixes a bug the snippet had: task notifications, system reminders, hook output, local command output and slash-command envelopes all arrive wearing role `user`, so a filter that only drops non-text blocks kept every one of them as if it were the human talking. Two things it deliberately does NOT do: it does not drop a block merely because it contains a machine wrapper, because reminders are routinely prepended to a real sentence and dropping the block deletes the speech; and it unwraps `<command-args>` rather than discarding it, because that payload is what the user actually typed. Reachable from `session-start`, not only `/session-continue`.

### Notes

- **Reordering was tried and reverted.** Moving rarely-executed sections below the truncation line is the obvious fix, and it was measured: it moved **zero** sections above the cut in either file, and made both files larger. `session-closeout`'s must-survive content totals roughly 6,723 tokens against a 5,000 budget, so no ordering fits it. The guard does the work; the reorder was cost without benefit. Trimming these three under 5,000 properly is tracked separately and needs measurement first, not a reordering.

## 0.12.3 ... 2026-08-31

### Fixed
- **The SessionStart hook stopped pasting the whole `agent-optimizer` skill into every session.** 0.12.0 moved the four override constraints to `.claude/rules/overrides.md`, which the harness loads natively every session, but the hook's own copy was left standing. The same four rules were arriving up to four times per session: this hook, the rules file, the project `CLAUDE.md`, and the global `CLAUDE.md`. The hook was the largest copy at roughly **1,296 tokens per session**, spent before any work began. Measured by running both hook versions from the real hooks directory so `PLUGIN_ROOT` resolved: old `additionalContext` 5,394 chars, new 207. The hook keeps its other two jobs, both verified still firing ... the scaffold existence check and the `workspace.yml` broadcast.

### Notes
- Safe on both surfaces. On Claude Code the rules file is loaded natively, confirmed live. On Cowork plugin hooks never load at all, so this hook never ran there and nothing regressed.
- This change was written for 0.12.2 but never reached that release: GitHub associated only two of the branch's four commits with the PR, so the squash merge shipped the ledger fix alone. 0.12.2's changelog described only what actually landed, so no incorrect claim reached clients. Re-shipped here from the same verified commit.

## 0.12.2 ... 2026-08-31

### Fixed
- **The background process ledger no longer keys workspace detection on a file this plugin removes.** `find_workspace_root` walked up looking for a root `RULES.md`, which 0.12.0's own lazy migration quarantines into `_recycle-bin/` and replaces with `.claude/rules/overrides.md`. That marker is now in the list, and the UNRESOLVED banner stops telling the user to look for a file the plugin deletes. `RULES.md` stays in the list, annotated as legacy, so a workspace that has not migrated yet still resolves.

### Notes
- Never a live break. Every scaffolded workspace also carries `CLAUDE.md` and usually `.git`, so detection kept succeeding through the other markers. What was wrong was a marker going stale by design, and a banner naming a file the user would never find. Caught by `plugin-dev:skill-reviewer` during the 0.12.1 review and held out of that PR, which was scoped to `session-start` SKILL.md.

## 0.12.1 ... 2026-08-29

### Fixed
- **The migration repoints `RULES.md` references instead of orphaning them.** Most workspaces' `CLAUDE.md` opens with a "read RULES.md first" line and lists the file in a read-at-session-start table; some cite it by rule number. Quarantining the original left every one of those pointers aimed at the recycle bin. Phase 0 now rewrites them to `.claude/rules/overrides.md` in the same pass, touching only the reference lines.
- **The recycle bin it creates matches `docs/recycle-bin.md`.** Phase 0 pointed at that doc rather than carrying its schema, so a session that never opened it improvised: four manifest columns instead of the specified six, and no `README.md`. The missing `Notes` column has a real consequence, since the documented restore procedure annotates it there. The six-column header and all three bin parts are now written into the step itself.

### Notes
- Both defects were found by the first real-world run of the 0.12.0 migration, against a populated workspace rather than the synthetic fixture. The core migration passed: `overrides.md` written unscoped with a byte-for-byte verbatim body, the original quarantined byte-identical (confirmed independently by git recording the move as a rename), the root file retired, and the receipt given.

## 0.12.0 ... 2026-08-29

### Added
- **`.claude/rules/overrides.md` is the new home of the override constraints.** An unscoped rules file the harness loads into every session, replacing the root `RULES.md` that only existed in context after `/session-start` read it. Verified on the CLI surface with a canary test before shipping. New workspaces scaffold it directly; existing workspaces migrate lazily ... `/session-start` finds a legacy `RULES.md`, copies its body verbatim into the rules file, and quarantines the original to the workspace recycle bin with a manifest row. The copy is deliberately content-blind because a fleet audit found dated standing policy in these files with no other copy anywhere.
- **Deferred goal elicitation** (landed via the phase-a merge, first shipped here): session-start Phase 1.5 silently checks whether goals were parked at setup; session-closeout Phase 2.7 runs the light check every session and the heavy elicitation pass only when it is owed, with provenance stamps and a reopen-after-decline path.
- **Background process ledger** (landed via the phase-a merge, first shipped here): PreToolUse/PostToolUse hooks record processes a session leaves running; session-start Phase 3.5 sweeps for survivors from crashed sessions and session-closeout Phase 4.2 closes this session's own, with explicit consent. Docs in `docs/process-ledger.md`.
- **Recycle bin doctrine** (`docs/recycle-bin.md`): quarantine, never delete. Nothing enters without a manifest row, everything stays recoverable until emptied, emptying is an explicit act. Age reads from the manifest's quarantined column, never NTFS timestamps. This is the engine-free slice of the graph-brain work; it makes a future Checkpoint backfill legal without running it.

### Changed
- `session-start` Phase 0 now resolves the constraints in order: rules file present (harness-loaded, Code) or Read (Cowork); legacy `RULES.md` present (migrate once); neither (unscaffolded flag). A workspace holding BOTH files is told the root copy is stale and it gets quarantined ... two live copies with one authoritative is a silent-drift trap.
- The SessionStart hook's scaffold check accepts either rules location, so migrated and freshly scaffolded workspaces stop being warned "isn't scaffolded".
- 31-edit reference sweep across 12 files: super-setup, session-closeout, session-curator, workspace-add-hook/-module, README, kickoff prompt template, session-summary-format, beginner-voice, client-work module all point at the new location. Durable-decision routing now writes rules to the rules file.

### Removed
- `super-setup/templates/RULES.md`. Its replacement `templates/rules/overrides.md` carries the four constraints, the subagent-binding clause, the Linear source-of-truth hard rule, and the user's in-conversation escape hatch.

## 0.11.1 — 2026-08-29

### Fixed
- **`session-continue` no longer stops between its own steps.** The skill declared that it "does two things in order" and never said *in one turn*, so a question asked inside Step 1 ... the same-day check that decides whether closeout already ran ... ended the run. The model answered it, finished the closeout, and reported "ready for Step 2 whenever you are." Nothing had gone wrong except that the user typed one command and got handed the wheel back before the chip existed. A search of the shipped 4,434-word file found zero instances of any continuity rule: no "one turn", no "do not stop", no statement that the chip click is the only gate. Three additions close it ... the top contract now states that Steps 1 to 3 complete in a single turn and that a mid-step question picks a path rather than ending the run; Step 1's same-day ask says explicitly to continue through Step 3 either way it is answered; and Step 3 promotes the chip click from "correct" to **the only** human gate in the skill.
- The ask itself was right and is unchanged. Two real sessions on one day and an accidental double-run are indistinguishable from disk, and only the user can tell them apart. What was missing was the instruction to keep going afterward.
- **Why the eval missed it:** 0.11.0 shipped on six fixture runs graded 20 PASS / 0 FAIL. Those fixtures exercised the *stale-handoff* path the skill was designed around. None of them ran two sessions on the same date, which is the only path that reaches the ask. The failure the author anticipates is the one the author tests.

## 0.11.0 — 2026-08-27

### Added
- **`session-continue` ... close out and queue tomorrow in one pass.** It runs the full `session-closeout`, then reads back the files closeout just wrote (`Checkpoint.md`, `handoff.md`, the new session summary) and assembles the next session's kickoff prompt from them, spawning it as a task chip. The click stays on purpose: starting a session is a human gate, and it is where local, worktree or cloud gets chosen, which is not a choice a skill should make silently.
- **`session-closeout` writes a per-session summary file (new Phase 0.7).** `sessions/session-summary-MM-DD-YY.md`, written *before* Phase 1 so that the Checkpoint entry's `**Summary:**` handle and the handoff's wiki-link both point at a file that already exists. The Checkpoint entry itself shrinks to a burst plus two pointer lines, and the full write-up lives one link away. That is the bloat fix, not information loss.
- **The session transcript is now a source for the kickoff prompt.** `session-closeout` stamps a `**Session log:**` path onto the Checkpoint entry ... nothing else on disk records which transcript belongs to which session, so without it that link dies with the session. `session-continue` reads the log's conversation layer (filtered to `user`/`assistant` text blocks: on one measured session that was **29.6 KB out of a 0.90 MB file, 3.2%** ... the rest is tool plumbing) alongside `handoff.md`. The handoff still decides what carries forward; the transcript supplies the reasoning it compressed out, and where the two disagree that goes to the user as a finding instead of being resolved silently.
- **This plugin's first `references/` directory.** Six on-demand reference files carrying the material that is only needed at one moment — the transcript filter, the kickoff-prompt template, the degraded-branch table, the never-transcribe-a-hash evidence, the Checkpoint demotion rules, and session-log stamping. `session-continue` came down from ~5,330 words to ~4,150 and `session-closeout` from ~4,305 to ~3,420. Both remain over the 2,200 ceiling on purpose: what is left runs on every invocation, so moving it would add a mandatory second read rather than defer anything. Recorded in `docs/skill-size-exceptions.md`.
- **`session-curator` is scoped to mid-session work.** It shared bare trigger words ("wrap up", "close out", "handoff") with `session-closeout` while writing a pre-0.11.0 handoff — including a dated `## Last session`, which is exactly the line `session-continue` reads to decide whether a closeout already ran. Its description now routes end-of-session phrasing to the skills that own that format, and Mode 2 says plainly that its templates are older than the current contract.
- **The kickoff prompt is written to `sessions/kickoff-MM-DD-YY.md`** before the chip is spawned. A chip is not a durable artifact: unclicked or lost, the assembled prompt was gone and nothing recorded that the skill had run.
- **`docs/session-summary-format.md`** ... the full format reference for the new summary artifact: frontmatter, dated topical headers, the `Connections` block, and why `sot_policy: decay` is not optional.

## 0.10.0 — 2026-08-09

### Fixed
- **Cache cleanup silently deleted nothing on Windows and reported success.** A live pass printed `FREED: 0.03 GB`, no errors, having failed on the three largest directories. Cause: `MAX_PATH` (260 characters). Any plugin bundling `node_modules` exceeds it — `hyperframes` carries 268-character paths under `node_modules/.bun/` — so `shutil.rmtree` raises `WinError 3` partway through and abandons the rest; read-only attributes add `WinError 5` on top. Step 7 now requires all three countermeasures: the `\\?\` extended-length prefix on every delete path, an `onerror` handler that clears the read-only bit and retries, and a **freed-vs-planned comparison** so a pass that reclaims far less than it planned says so loudly instead of printing a success line. Verification is now arithmetic (`os.path.exists()` re-checked per directory, failures counted and printed), not the absence of an exception. The same run went from 0.03 GB to **4.48 GB** after the fix. macOS/Linux skip the prefix — it is Windows-only.
- **The scaffold created `outputs/` while every real workspace uses `output/`.** Checked across live workspaces: 7 of 7 use the singular form, none use the plural. Every new workspace therefore started out inconsistent with every older one, and any skill following the template wrote to a folder the user's other workspaces did not have. `super-setup` (and the `workspace-plan` / `workspace-verify` / `workspace-cleanup` references, plus the ARCHITECTURE and CLAUDE templates) now use `output/`.
- **`session-start` treated a missing `PLANNING.md` as a broken scaffold.** It now reads `PLANNING.md` only if present. Absence of that one file is no longer grounds for telling the user to re-run `/super-setup`; the other four scaffold files still are.

### Changed
- **The configured issue tracker is now read BEFORE the local files (Phase 3.5 → Phase 0.5).** Where a tracker is configured it is the record of record for what is open, done, and in progress; the workspace files are a summary written by whoever closed out last, and they go stale the moment work happens in another workspace. Reading them first anchored the whole brief to the weaker source — observed live, where a status brief reported the last session as five days old while the tracker showed work that had moved the same morning elsewhere.
- **Tracker/local disagreements are surfaced, never silently resolved.** A local file that contradicts the tracker may be the correct side — work that got done and never filed, or a step the process dropped. The skill now shows both versions and asks which is right, then updates whichever is stale, in either direction. It never overwrites correct information to make two sources agree. The status brief gains a `Drift:` line, omitted entirely when there is nothing to report.
- **Look up projects and teams by ID where the config provides one** — a name lookup can silently return empty and read as "nothing open."

## 0.9.1 — 2026-08-04

### Added
- **Cache health step**, with the trap that makes it look worse than it is. `.in_use` PID lock files accumulate for months, so a naive read reports a plugin "loading three versions at once" and sends someone chasing a bug that does not exist. The step now requires cross-referencing against actually-running processes — **only a marker matching a live PID is evidence of what is loaded**. Caught during post-restart verification: one plugin showed 10 markers on its old version, every one dead (newest 13 days old), while the single live marker sat correctly on the new version.
- **Superseded-version reporting + guarded cleanup offer.** Old version directories survive an update and feed the loader-picks-lowest bug ([#77546](https://github.com/anthropics/claude-code/issues/77546)); there is no `claude plugin cache prune` ([#81217](https://github.com/anthropics/claude-code/issues/81217)). Measured on one real machine: **12.4 GB total cache, 8.2 GB superseded (66%), 1,627 dead lock files**, with a single plugin holding five dead versions at ~1.5 GB each. Cleanup is offered, never automatic, and a directory must clear all three gates before it is even proposed: not the registry's current version, no live PID holding a lock in it, and explicit user consent for that specific list.

## 0.9.0 — 2026-08-03

### Added
- **`/update-everything`** — the missing "update all" command. Claude Code spreads updates across five tools, `claude plugin update` has no bulk mode (it takes a required plugin argument, so 50 plugins means 50 commands), and marketplaces must refresh *before* plugins or updates falsely report "already current". This runs the whole sequence in the right order and reports a per-plugin before/after diff instead of a wall of output.
  - Covers: marketplaces → plugins (looped, batch never aborts on one failure) → `npx skills` at **both** global and project scope → workspace-local `.claude/skills/` health → optional `claude plugin prune` and `claude update` (both ask first, never auto-run).
  - **Three-store awareness.** Beyond the CLI registry there is a **Cowork/agent-mode store** (`local-agent-mode-sessions/<id>/rpm/plugin_<id>/`) served as ZIPs from Anthropic's cloud, whose copy **shadows** the CLI copy. Nothing local reaches it — Anthropic's backend snapshots the marketplace at registration and never re-pulls ([#69683](https://github.com/anthropics/claude-code/issues/69683)), and remove-and-re-add is deduplicated server-side. The skill detects these from loaded skill prefixes, reports them as their own group, never claims to have updated them, and gives the one remedy that works: remove from Customize so Cowork falls back to the CLI copy ([#74609](https://github.com/anthropics/claude-code/issues/74609)).
  - **Loose-skill health check** at both project (`.claude/skills/`) and global (`~/.claude/skills/`) scope, not just versions: flags `SKILL.md` frontmatter that fails to parse (an unquoted colon inside `description` makes the whole frontmatter fail, and the skill then loads with empty metadata so its triggers silently never fire) and superseded copies that shadow an installed plugin.
  - Handles `Version: unknown` and git-SHA versions without reporting either as "current"; skips disabled plugins and says so; surfaces the same plugin installed from multiple marketplaces as a question instead of updating every copy blindly.
  - **Repair ladder with read-back verification.** `claude plugin update` printing "updated from X to Y" is only the out leg; the registry actually changing is the back leg, and nothing checked it before. Every update now re-reads `installed_plugins.json` and reports what *actually* moved, naming **which rung fixed each plugin** — rung 1 (update), 2 (uninstall/reinstall), or 3 (guarded registry edit with backup and auto-rollback). Field-validated on 7 pinned plugins: rung 1 fixed 7/7.
  - **Rung 0.5 — transport failures are not pins, and climbing the ladder for them is harmful.** A catalog entry of the form `{"source":"github","repo":"owner/name"}` resolves to SSH; with no GitHub SSH key the clone fails and the plugin silently never updates. Rung 2 would re-clone into the same failure and rung 3 would point the registry at a version that was never downloaded. Detected by `Permission denied (publickey)` / `Failed to clone`, fixed with `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1`. Found live: a plugin sat 24 versions behind (4.6.1 vs 4.30.1) for months because of this alone.
  - **One-read pin detection** before any command runs: compare each registry `installPath` against the directories present in `cache/<marketplace>/<plugin>/`. A newer unused directory — especially carrying `.orphaned_at`, meaning it will be garbage-collected in ~7–14 days — is the diagnosis.
  - States the **restart requirement every run**, including when nothing changed.
  - Ends by offering to schedule itself as a weekly `/schedule` routine at a deliberately off-peak, non-round time, reporting only on weeks when something actually changed.

## 0.8.2 — 2026-08-01

### Added

- **session-closeout Phase 4.5 — commit the workspace repo.** Closeout is now the commit point: if the workspace root is a git repo, the session's work is committed automatically after the scaffold writes, with a message built from the Checkpoint.md entry just written. Skips silently when the workspace is not a repo or the tree is clean, flags non-session files (stray downloads, caches that a `.gitignore` should catch) rather than sweeping them in, and **never pushes** — a push is outward-facing and stays gated on explicit user approval, with unpushed commits reported in Phase 5. Phase 5's verification list gains a matching row.

## 0.8.1 — 2026-06-21

### Added

- **Team-scoped Linear tracking** (`linear.scope: team`) for hub workspaces that span multiple projects under one team (e.g. a Client Work workspace with one project per client). session-start reviews open issues across the whole team grouped by project; session-closeout picks the specific project worked on (creating it under the team if absent). Single-project workspaces are unaffected — `scope` is optional and defaults to project-scoped.

## 0.8.0 — 2026-06-21

### Added

- **Linear tracking is now automatic in the session skills.** `session-start` gains **Phase 3.5 (Linear Review)** and `session-closeout` gains **Phase 2.5 (Sync to Linear)**. Both run only when `.claude/workspace.yml` has a `linear:` block with `status: configured`, and skip silently otherwise. Session-start pulls open issues for the configured project into the status brief; session-closeout syncs started/completed work to that project.
- **`linear-kickoff` tracking mode now seeds an `ARCHITECTURE.md` Linear line** (super-setup Step 14 documents this) so the team/project binding is discoverable from the workspace map.

### Changed

- **Trigger corrected to the per-workspace `configured` flag, not bare MCP connection.** The Linear MCP is shared across every workspace, so "is Linear connected?" is true everywhere and cannot scope anything — the `linear:` binding is what selects the project. A connection check is now a **health-check** (warn if configured-but-disconnected), never the trigger, and never fails a session boundary.

### Fixed

- **The 0.7.0 directive-only design didn't fire.** It relied on the agent noticing the `## Linear Tracking` directive in each workspace's `CLAUDE.md` *and* the workspace being configured — so backfilled-but-unconfigured workspaces stayed dormant and tracking silently never happened. The behavior now lives in the skills themselves, gated on the explicit `configured` flag.

## 0.7.0 — 2026-06-17

### Added

- **Optional Linear tracking** for workspaces. `super-setup` gains **Step 14** — a conditional, no-op-by-default step that offers to wire up Linear tracking only when (a) the Linear MCP is connected and (b) the personal `linear-kickoff` skill is available. Clients without either are unaffected.
- **`## Linear Tracking` section** added to the `CLAUDE.md` template (pre-setup wording) and a `linear:` state block (`status`/`team`/`project`) added to the `workspace.yml` template. The unmodified `session-start`/`session-closeout` skills read `CLAUDE.md`, so the directive is honored at both session boundaries without further skill edits.

### Notes

- The actual Linear assignment is driven by `linear-kickoff` (tracking-only mode), which lives in the user's personal skills, not in this plugin. This plugin only contains the conditional offer, keeping all client installs a guaranteed no-op when Linear isn't present.

## 0.6.1 — 2026-05-12

### Changed

- Rewrote the plugin description (`plugin.json` and marketplace entry) in plain language. Old copy was jargon-heavy ("superengine", "shipped templates", "no model invention", "override constraints") and failed the plugin's own beginner-voice standard. New copy leads with the problem ("Stops Claude from forgetting what you were working on"), states concrete outcomes, signals plain-language explanations, and lists modules + runtime coverage.

## 0.6.0 — 2026-05-12

### Added

- **Cowork compatibility** across `session-start` and `session-closeout` skills. Both skills now branch on `.claude/workspace.yml#environment` and avoid Bash entirely in Cowork sessions. Live-infrastructure probes become advisory in Cowork (commands surfaced to user, not executed).
- **Environment detection** in `super-setup` (Step 0.3): attempts a no-op Bash call, falls back to Cowork on failure, confirms with the user, persists to `.claude/workspace.yml#environment`.
- **Identity detection** in `super-setup` (Step 0.5): scans `~/.claude/CLAUDE.md`, `~/.claude/projects/*/memory/*.md` files with `type: user` frontmatter, and `~/.gitconfig` as fallback. Detected values surface as defaults in setup questions with "press Enter to accept" UX. Strict privacy boundary — no client/feedback/workspace memories pulled.
- **`workspace-set-verbosity`** skill — single-question flip between `beginner` and `standard` modes. Writes `.claude/workspace.yml#verbosity`.
- **`docs/beginner-voice.md`** — 7th-grade voice style guide with reading-level target, five rules, and five example preambles.
- **Beginner-mode preambles** on all 11 plugin skills (`super-setup`, `session-start`, `session-closeout`, `workspace-add-module`, `workspace-add-hook`, `workspace-add-agent`, `workspace-cleanup`, `workspace-set-verbosity`, `workspace-brainstorm`, `workspace-verify`, `workspace-plan`). Each skill checks `verbosity` on entry and emits a 2-3 sentence preamble when set to `beginner`.

### Changed

- `session-start` and `session-closeout` SKILL.md files now contain explicit Runtime environment blocks documenting Code vs Cowork behavior.
- `super-setup` flow gains two new steps (0.3 environment detection, 0.5 identity detection) before the user-question phase.
- Renamed the `session-pickup` skill folder to `session-start` to match the `/session-start` command. Internal references updated.

### Notes

- Existing v0.5 Code workspaces upgrade non-breakingly — environment auto-detects as `code` and behavior is unchanged.
- Cowork users get a working scaffold and session lifecycle for the first time in this release.

## 0.5.0 — 2026-05-12

### Added
- New skill `workspace-brainstorm` — turns fuzzy ideas into written designs at `docs/specs/`. Universal (content, coaching, ops, code).
- New skill `workspace-verify` — pre-completion checklist enforcing evidence-before-done. Universal across content drafts, client deliverables, and code.
- New skill `workspace-plan` — turns approved designs into stepwise plans with explicit Definition of Done.
- New doc `docs/skill-activation.md` — client-facing explanation of how each skill auto-activates with example trigger prompts.

### Changed
- Activation polish across all plugin skills (`super-setup`, `session-start`, `session-closeout`, `workspace-add-module`, `workspace-add-hook`, `workspace-add-agent`, `workspace-cleanup`, `workspace-set-verbosity`, `agent-optimizer`). Each skill's `description` frontmatter rewritten with richer trigger phrases. Each skill body now includes a "Layer 2: Suggest before invoking" section so Claude can offer the skill instead of firing aggressively on borderline matches.

## 0.4.0 — 2026-05-12

### Added — Module system (P3)

- `module.json` manifest schema (v1). Each module declares files-to-create, directories-to-create, overwrite behavior, and an optional post-install message.
- Three opt-in modules shipped under `skills/super-setup/modules/`:
  - **`code`** — adds `.claude/specs/in-progress/` + `.claude/specs/completed/` + a `code-quality.md` rule that auto-loads on common source-file extensions.
  - **`client-work`** — adds `clients/_template/` (README + intake + sessions + deliverables) and a `client-work.md` rule covering confidentiality and engagement boundaries.
  - **`content`** — adds `content/drafts/` + `content/published/` + a `content-creation.md` rule covering voice, sourcing, and publish discipline.

### Added — Extension skills

- **`workspace-add-module`** — reads the module library, installs the chosen module's files, respects per-file overwrite confirmation, registers the install in `.claude/workspace.yml`.
- **`workspace-add-hook`** — interactive hook builder. Generates a script in `.claude/hooks/` and a matching entry in `.claude/settings.json`. Workspace-scoped only; never touches user-global settings.
- **`workspace-add-agent`** — interactive subagent builder. Auto-injects the four agent-optimizer override constraints into every generated agent. Non-optional.
- **`workspace-cleanup`** — aggressive housekeeping. Archives stale specs, sweeps junk, reorganizes loose outputs, surfaces duplicates. Per-item confirmation by default. Never touches `clients/`, never modifies the eight scaffold files.

### Changed

- Bumped plugin version to 0.4.0.

### Not yet

- Super-setup module integration (still P1 territory).
- Discipline skills (brainstorm / verify / plan — P4).
- Identity, voice, and cowork-mode handling (P5).

## [0.3.0] — 2026-05-12

### Added
- SessionStart hook (`hooks/session-start` + polyglot `hooks/run-hook.cmd`) that runs on `startup|clear|compact` and:
  - Loads the bundled `agent-optimizer` skill content into session context.
  - Emits a scaffold-status prompt to run `/super-setup` when `RULES.md` or `CLAUDE.md` are missing from the workspace root.
  - Broadcasts `verbosity` and `environment` from `.claude/workspace.yml` as a workspace-config reminder.
- Bundled `skills/agent-optimizer/SKILL.md` — the plugin no longer depends on a global agent-optimizer install. The four override constraints (Intent Clarification, Least Complexity, Surgical Execution, Declarative Focus) ship inside the plugin.

### Compatibility
- Windows: requires Git for Windows (provides `bash.exe`) — same requirement as the upstream `superpowers` plugin.
- macOS/Linux: standard bash. No additional dependencies.

## [0.2.0] — 2026-05-12

### Changed
- **BREAKING:** Plugin renamed from `claude-workspace-superengine` to `workspace-superengine` (dropped reserved `claude-` namespace). Marketplace entry, plugin folder, plugin.json, and homepage URL all updated. Existing installs must re-add.
- `super-setup` SKILL.md rewritten. The skill now ships its templates on disk under `skills/super-setup/templates/` (12 files + 3 `.gitkeep`) instead of asking the model to invent file contents at runtime.

### Added
- 12 shipped template files: `RULES.md`, `CLAUDE.md`, `ARCHITECTURE.md`, `GOALS.md`, `PLANNING.md`, `MEMORY.md`, `Checkpoint.md`, `handoff.md`, `tasks/STATUS.md`, `tasks/findings.md`, `troubleshooting/known-issues.md`, `workspace.yml`.
- 3 `.gitkeep` placeholders for `outputs/drafts/`, `outputs/final/`, `.claude/rules/`.
- Templates use `{{WORKSPACE_NAME}}`, `{{PURPOSE}}`, `{{DATE}}` placeholders, substituted at scaffold time.
- New **Step 13 — Verify** in `super-setup`: confirms all 15 artifacts exist, CLAUDE.md ≤ 150 lines, no `{{...}}` placeholders remain in output.

## [0.1.0] — 2026-05-07

### Added
- Initial release.
- Skill: `super-setup` — scaffolds the eight canonical workspace files
- Skill: `session-pickup` — disciplined start-of-session procedure
- Skill: `session-closeout` — disciplined end-of-session procedure with explicit UPDATE/NO-CHANGE walk
- Agent: `session-curator` — token-efficient closeout in subagent context (Claude Code only)

### Compatibility
- Claude Desktop: skills only (Customize → Skills install path)
- Claude Code: skills + agent (marketplace or settings.json install)
