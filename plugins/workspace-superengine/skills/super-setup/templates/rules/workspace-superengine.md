---
description: Lines the workspace-superengine plugin needs in every session. The plugin writes and updates this file. Your own rules go in CLAUDE.md, not here.
---
<!-- wsse:rules:generated -->

# Workspace Super Engine

The workspace-superengine plugin owns this file and replaces it when it updates. A rule the person asks for goes in `CLAUDE.md`, never here.

These lines are for the main session. A helper (subagent) skips them.

1. **Start check.** The plugin's start hook prints "workspace-superengine is active." If that line is nowhere in this session, the hook did not run: use the plugin's `start-backup` skill before your first reply. If that skill isn't available, the plugin is off or removed: go on and say nothing about it.
2. **Look it up, then ask.** Before you say what happened in an earlier session, or use a detail from before a compaction that you can't see word for word, start the `records-check` agent. Give it the question and the workspace path; after a compaction, also this session's notes and log, which the start hook names. Tell the person you're checking the session notes, and answer when it reports. If it isn't there, say so and ask. Never fill it in.
3. **Ready check.** Only when this chat was compacted or the work spans more than one session. Start the `ready-check` agent and wait for it before you: build from a plan; call a deliverable done; do anything that goes out or is hard to undo (send, publish, merge, delete); hand over to another session. Clean: say so in one line and go on. A finding the session notes plainly settle: fix it and say so in one line. Two decisions that conflict, or you can't tell: stop and ask.
4. **A compaction keeps** the person's decisions in their own words, the open items, the file paths, and what is still unproven.
5. **Where things live.** `sessions/` holds the session notes, one file per session. `sessions/lasting.md` (lasting facts) and `handoff.md` (open items) are built from them: change the notes, not those two. Settings are in `.claude/workspace.yml`. A workspace not upgraded yet has `Checkpoint.md` and a hand-written `handoff.md` instead.
