---
name: build-suggested-skill
description: Builds a skill from a suggestion the person said yes to. Use when the Workspace pane sends a suggestion id with "workspace" or "everywhere", when closeout gets a yes on a suggested skill, or when the person says "build that suggested skill", "make that a skill" or "build it again" about one. Starts a background helper that writes the skill from the sessions where the job was done. For a skill with no suggestion behind it, use a skill-creator skill instead.
argument-hint: <suggestion id> <workspace | everywhere>
---

# Build a suggested skill

The person's yes covers one skill, in one place. A background helper writes it while they keep working.

`python` means `bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-py.sh"`.

1. **What and where.** The arguments are a suggestion id (`SG-...`) and `workspace` or `everywhere`. No id: run `python "${CLAUDE_PLUGIN_ROOT}/scripts/suggestions.py" known "<workspace>"`, and ask which one when more than one skill fits. No place: ask "Only in this workspace, or everywhere on this computer?"
2. **The evidence.** Grep `sessions/` and `sessions/archive/` for the id. The line that starts with it says the job; that file and every file with `again: <id>` are the sessions that did it.
3. **Name and folder.** A short name for the job: small letters, digits and hyphens, at most 40 characters. The folder is `.claude/skills/<name>/` in the workspace, or `~/.claude/skills/<name>/` for everywhere, as a full path. A skill with that name already there, in either place: don't touch it. Ask: "You already have a skill called <name>. Should I improve that one, or build this under another name?"
4. **Start the helper.** Say one line: "Building the skill \"<name>\" in the background. I'll tell you when it's ready to try." Start the `skill-builder` agent in the background with: the name, the full folder path, the job, the full paths of the session notes from step 2, and the workspace's path. Then go on with whatever the person needs.
5. **When it reports.** `Built:` check that `<folder>/SKILL.md` exists and its `name:` is the folder's name. Then tell them, in plain words: the skill is ready, the sentence to say, what it will ask for, and anything the helper wasn't sure about, as a question. Offer to try it now on a real job.
   `Not built:` say why, and what would help ("Do this job once more with me and I'll have enough to go on").
6. **"Undo that."** Ask first, then move the folder to `sessions/archive/removed-skills/<name>/` (never delete it), and run `python "${CLAUDE_PLUGIN_ROOT}/scripts/suggestions.py" undo "<workspace>" <id> --session "$CLAUDE_CODE_SESSION_ID"`.
