# Open my editor hub

Claude runs these commands in the user's workspace with the editor Python from the Ground rules in SKILL.md.
The user never types a command. Opening uses [board-server.md step 3](board-server.md); missing reel rows build automatically.
Run these explicit refresh commands after an edit or a Send is acted on:

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/editor-doctor/scripts/board_sync.py"`

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/editor-doctor/scripts/hub_rows.py"`

Start or reuse the [board server](board-server.md), then open its printed URL plus `editor/hub/` in the Browser
pane with `preview_start`. The page reads `hub-data.json` every 15 seconds; Reload re-reads it without discarding
the open board or moving the player when its URL is unchanged. Claude runs the explicit refresh script; the server can build missing rows without video tools. It reads
the configured editor/videos folders, the board manifest, artifacts, Health STATUS entries and Goldmine exports;
media inspection and frame extraction use the installed video tools. The script never spends credits or probes the setup.

The page shows one reel and its next thing: a picture that plays the newest version, one main button, then
seven steps (Record, Cut, Listen, Colour, What's on screen, Sound, Finish). Tapping a step opens its board.
Leave Claude a note, All my reels and More options are folded underneath; More options holds every board,
requests, quick changes, the cover, This one is posted, styles, Goldmine, Health, Controls, Full workspace and
Reload. The status says Your turn, Claude is working or Done. Full workspace puts an open board beside the reel
on a wide window. The layout is in the hub's own `hub.state.json`, saved through `__state?name=hub` in an
existing reel; with no reels the toggle is disabled, and deleting that reel deletes the preference.

Opening a board fills the pane, under a slim bar with the seven steps and whose turn it is; Back to hub, Escape
or the pane's Back returns to the same place with the board and draft kept. Only Full workspace shows a board
beside the reel. Boards are named by their step, the board's own name small beside it (Listen, Tweak Board). Use
`editor/hub/?reel=<reel>&board=<board id>&view=full` to open a built board (`board=review` for the Final check).
A board named by the address stays put; one you tapped moves on when its step is finished and focus is outside
it. Unknown or unbuilt boards open the hub with a short status line.

A board Claude has not made yet is not offered: its step says "Done in the chat" or when it comes, and the
address opens one calm screen. A finished step's board says "Done. Change something? Edit it and send again."
and asks for "go" only while a Send is waiting.

## What the hub works out

- Later proof counts: a finished step means the ones before it are past, so work approved in chat or finished
  outside the boards does not read as unfinished. Past the cut, the proof must be newer than the cut and the
  last cut or ear-pass Send. Colour is never filled in.
- A board made from an older cut than `work/cuts.json` is named as such, with the words to type for a fresh one
  ("update What's on screen for the new cut", "rebuild the Tweak Board for the new cut", "rebuild the Sound Board
  for the new cut").
- Done: `<reel folder>/reel-done.json`, `{"done": true, "date": "YYYY-MM-DD", "link": "", "note": ""}`. This one
  is posted writes it. When the user says in chat that a reel is posted, write the same file, then run both
  refresh commands. `{"done": false}` reopens it.
- Claude is working: previews, final videos and motion renders write `<reel folder>/working.json`
  (`what`, `started`, `beat` in milliseconds) and remove it. A `beat` over two minutes old is ignored.

## What Claude reads after a Send

All Sends use `/videos/<reel>/__save?board=hub&name=<file>`; `reel-done.json` is saved the same way and needs
no action from you. A successful Send records a request; it does not
start tools. Read the whole file before acting and keep earlier entries when acknowledging a request.

| File | Meaning and next action |
|---|---|
| `review.json` | `{ "approve": true, "preview": "<latest finished preview filename>", "note": "<text>", "sent_at": "<ISO>" }`. The page plays the newest finished `renders/* Preview 720p - *.mp4`, excluding `.partial.mp4`, or `sound/final.mp4` labelled "Latest mix" when it is newer. Approve still identifies the real preview file. Send notes uses `approve: false`. Read notes and make requested fixes. For approval, invoke `editor-superengine:reel-canvas-build`; `references/build.md` section 1 owns eligibility and the OK order, and section 3 records it with `--from-review`. When present, the page also shows the master and QA result. Approval does not publish anything. |
| `reel-notes.json` | Append-only list of note text, kind and player time. Read these before working on the reel and apply the user's instructions. |
| `hub-requests.json` | Append-only request objects (`at`, `reel`, `skill`, `ask`, `choices`), or controls entries (`kind: "controls"`, `value`, `at`). Use the table below, keyed on `skill`. Quick adjustments are requests with the chosen values, not fabricated board selections. |

| `skill` | What Claude does |
|---|---|
| `health` | This skill's doctor (step 2). |
| `adjust-cut` | Invoke `editor-superengine:reel-first-cuts` (the gaps). |
| `adjust-grade` | Invoke `editor-superengine:reel-grade`. |
| `adjust-sound` | Invoke `editor-superengine:reel-sound-pass`. |
| `style` | Ask "Save these choices as a new style?"; on yes, run `<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/_shared/saved_style.py" save-from-reel <reel folder>`, read back the result, say the new name and offer a rename in the same line. This saves the choices and the workspace skill. Refresh with both scripts above. |
| `styles` | Run `<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/_shared/saved_style.py"`: `choices.action` = `rename` runs `rename <choices.id> <choices.label>`; `default` runs `set-default <choices.id>`. `auto` runs `<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/_shared/style_learn.py" auto <choices.id> on\|off --workspace <workspace folder>` using `choices.on`. Read back in one plain line and refresh with both scripts above. |
| `captions` | Ask once, "The words on the video, or the text under the post?" The text under the post is `editor-superengine:caption-writer`; words on the video are `editor-superengine:reel-captions`. |
| `broll` | Invoke `editor-superengine:reel-broll`; use the user's clips on the Beat Map tab. |
| `qa` | Invoke `editor-superengine:reel-canvas-build`; follow its `references/qa-check.md` for that reel (pre check, then the full check on the latest Master when one exists). |
| `handoff` | Invoke `editor-superengine:pro-editor-handoff` with the user's `choices.editor`: DaVinci Resolve or another editor's files. |
| `trial` | Invoke `editor-superengine:reel-trials` from the approved cut; read `trials-selection.json` after Send and report keep/skip in plain words. |
| `cover` | Invoke `editor-superengine:reel-cover`; prepare candidates, open the Cover Picker, then apply the user's Send. |
| `goldmine` | The router's not-built line plus its one follow-up (`${CLAUDE_PLUGIN_ROOT}/skills/editor-start-here/SKILL.md`, "Not built yet"). |

At the start of every editing turn (including a direct skill run), inspect each configured reel's `hub-requests.json` for controls entries not yet marked `handled_at`. Across reels, the last controls entry wins by ISO `at` (within a file, later entries break ties). For `kind: "controls"` and `value: "simple"|"advanced"`, run the doctor with `--set-controls <value>`, then mark the pending controls entries `handled_at` with the current ISO time, preserving every entry and all other requests. Run both refresh commands above. Process these before a new chat controls request so the user's current ask wins. The config is the single source of truth; the browser cache is overwritten from it on every board load. A hub flip applies immediately to the open hub and its loaded iframes, posts the timestamped request, and follows the saved config on the next load. The user never types a command.

The page serializes list updates and re-reads disk before appending, including repeated clicks. A failed POST
keeps the draft and exposes a copy-to-paste line with the payload. It never claims a failed Send succeeded.
The existing server offers whole-file writes, so simultaneous writes from separate browsers are not a transaction.
Use one active hub when sending requests.

## Goldmine

Goldmine uses the workspace's `reel-build/goldmine-run.json`, or the active shortform brand state's `project_path`.
The current pointer is authoritative: missing compute exports show the credits empty state, never stale/sample
numbers. `n` is the export's `corpus.reels_total`, alongside the manifest's breakout count.
