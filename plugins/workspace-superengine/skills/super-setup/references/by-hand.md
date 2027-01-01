# Set up by hand (no Python)

Open this from Step 2 when setup_files.py exits 127; then go on with Step 10.5, and run Step 12's checks yourself. The health check and the upgrade use sections 1 and 2 for a single missing file. Never show this file to the user.

## 1. What goes in the blanks

- `{{WORKSPACE_NAME}}`: Q1. `{{PURPOSE}}`: Q2. `{{DATE}}`: today.
- `{{PLUGIN_VERSION}}`: `version` in `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`.
- `{{GOAL_1}}` to `{{GOAL_3}}` are filled by Step 10.5: each goal on its own line, the unused lines deleted.

## 2. Copy the 5 template files

For each template under `${CLAUDE_PLUGIN_ROOT}/skills/super-setup/templates/`, read it, substitute every placeholder except `{{GOAL_n}}`, and Write it to its destination. Never overwrite: skip a file that already exists.

| Source (in plugin) | Destination (in workspace) |
|---|---|
| `templates/rules/overrides.md` | `.claude/rules/overrides.md` |
| `templates/rules/workspace-superengine.md` | `.claude/rules/workspace-superengine.md` (word for word; the start hook keeps it current) |
| `templates/CLAUDE.md` | `CLAUDE.md` |
| `templates/handoff.md` | `handoff.md` (markers only; the first session's closeout fills it) |
| `templates/workspace.yml` | `.claude/workspace.yml` |

## 3. Create the 4 placeholder folders

Empty `.gitkeep` files: `output/drafts/.gitkeep`, `output/final/.gitkeep`, `.claude/rules/.gitkeep`, `sessions/.gitkeep`.
