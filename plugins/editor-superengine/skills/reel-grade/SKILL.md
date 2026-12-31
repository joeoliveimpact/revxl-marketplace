---
name: editor-superengine:reel-grade
description: Sets the colour of a talking-head reel, right after the cut is signed off and before the Beat Map, captions or graphics. Use when the cut has just been signed off, and on "grade this reel", "match the colour between my recordings", "colour grade", "fix the colour", "make it warmer", "the skin looks off", "skip the colour" or "open the Grade Board". Shows one picture in the chat with up to four choices on the user's own face; one reply picks and approves. The Grade Board is there on request. Every grade is checked so skin stays natural. NOT for cuts, captions or sound.
---

# reel-grade: the reel's colour

Match the colour of takes from different recordings and set the reel's look. It comes first after sign-off, so every later preview already has the right colour.

## Output contract (every run, in this order)

1. The choices picture in the chat, then the message the script printed under `MESSAGE:`, word for word, nothing added. Then stop for the reply.
2. After a reply that picks (or, from the Grade Board (Colour), after the yes): the graded video.
3. A last line: what the user does next, or what still stops the grade.
4. On a failure you can't fix in two tries: what went wrong in plain words, then the failure report below.

Speak the way `${CLAUDE_PLUGIN_ROOT}/skills/editor-start-here/references/what-the-user-hears.md` says: no file names, paths, script names or raw check output.

## Re-invoke guard

- If the conversation was compacted since this skill loaded, invoke it again before going on.
- Re-running is safe: measuring and the choices write into `videos/<reel>/grade/`; a pick writes `grade.json` and `grade-choice.json`; step 4 re-renders only after a new pick or yes.
- If the video changed after step 1 (a new cut), run step 1 again and ask again: the old frames and measurements are stale.
- Follow sections 5 and 6 (Auto edit and controls in chat) of ${CLAUDE_PLUGIN_ROOT}/skills/_shared/references/house-rules.md.

## Ground rules

- **The client never types a command.** Claude runs each one with the Bash tool from the client's workspace folder. `<reel>` is the reel's folder name under `videos/`.
- `<editor python>` is the editor's own Python. Windows: `"$(H="$LOCALAPPDATA/revxl/editor-superengine"; P="$(cat "$H/home-pointer.txt" 2>/dev/null | tr -d '\r\n')"; [ -n "$P" ] && [ -f "$P/state.json" ] && H="$P"; printf '%s' "$H")/venv/Scripts/python.exe"`. macOS: `"$(H="$HOME/Library/Application Support/revxl/editor-superengine"; P="$(cat "$H/home-pointer.txt" 2>/dev/null | tr -d '\r\n')"; [ -n "$P" ] && [ -f "$P/state.json" ] && H="$P"; printf '%s' "$H")/venv/bin/python"`. If it doesn't exist, run `editor-superengine:editor-doctor` first. Every command runs as `<editor python> -X utf8 -I "<script>" ...`.
- `<scripts>` is `${CLAUDE_PLUGIN_ROOT}/skills/reel-grade/scripts`. The board server serves the Grade Board from `boards/grade-board/index.html`. `deps.json` lists what editor-doctor installs for this skill; if a package or ffmpeg is missing, run editor-doctor, never `pip install` (it would break the editor's pinned Python).
- `<the video to grade>` is the signed-off cut master, `videos/<reel>/work/renders/master-<tag>.mp4` (tag = the cut's speed with the dot dropped, e.g. `115x`). If it is missing, the cut isn't done: hand back to `editor-superengine:reel-first-cuts`.
- Grade as soon as the cut is signed off, before the Beat Map, captions and graphics. Later is allowed, but say that previews already made must be rendered again, and if the sound pass ran, run its mix again.
- A *look* is one of the five colour presets (natural, warm, punchy, soft-matte, mono); None is no look.

## Hard rules (always on)

1. **The colour is the user's.** Nothing changes until they pick; the suggestion says what measured off, never that one is right.
2. **Nothing is burnt in without the user's yes.** A reply that names a choice from the picture is that yes; after a Grade Board Send, ask. It holds for this conversation only (a re-run needs a new one), because the encode changes the delivered video.
3. **Skin stays natural.** Every look and every Send runs the skin guard. A refused grade is never forced: say so in plain words and offer a lower strength or another colour.
4. **ffmpeg writes the pixels; the page is where the client judges.** Never ship a browser screenshot or canvas readback as the grade: browser colour management shifts it.

## The flow

### 1. Measure

`<editor python> -X utf8 -I "<scripts>/make_grade.py" --reel <reel> --video "<the video to grade>" --reel-dir videos/<reel>`

It measures black, white and skin hue on three frames, bakes each look and checks it against this reel's skin (a ✗ line is a look the guard refused: don't offer it), and writes `grade.json` at the identity; a grade already saved for this reel is kept until a new pick, unless the cut now uses other recordings (then colour starts fresh). "No face found": ask whether this is a graphics-only video.

**1b. Several recordings** (the cut's `work/cuts.json` has `takes`): match them before step 2: `<editor python> -X utf8 -I "<scripts>/grade_match.py" --from-cuts videos/<reel>`. A match already saved for these recordings is kept; add `--ref <n>` only if the user asks to match to another one.

### 2. Choices in the chat

`<editor python> -X utf8 -I "<scripts>/looks_sheet.py" --reel-dir videos/<reel> --choices`

Look at `videos/<reel>/grade/choices.jpg` first: eyes shut or mouth mid-word, run it again with `--frame 1` (then `2`). Show it in the chat (if pictures don't show there, open it in the Browser pane), then the `MESSAGE:` lines. It suggests a sibling reel's look, the saved look or what measured off, offers no change when nothing did, and shows only choices that look different from each other (so two, three or four).

### 3. One reply picks

`<editor python> -X utf8 -I "<scripts>/make_grade.py" --reel-dir videos/<reel> --pick <letter> --sheet <id>`

`<id>` is the one on the first line of the message they answered ("Colour picture 3fa2"). Refused as an older picture: go back to step 2.

| Reply | Do |
|---|---|
| a letter | `--pick` it, then step 4 |
| "B a bit warmer" / "cooler" | add `--temp 0.1` / `--temp -0.1` |
| "half", "D half" | `--pick <the suggested letter, or D> --half` |
| "none" or "A" | `--pick A`; step 4 only if the recordings were matched in 1b (the match is not in the video yet) or an earlier grade is already in it |
| "skip" | `--skip` instead of `--pick`, and never raise colour for this reel again |
| "open the Grade Board" | the Grade Board, below |
| anything unclear | one question |

Auto edit (house-rules section 5): take the suggested letter yourself and go on.

**Colour (the Grade Board, on request).** Not measured yet: do step 1 first, or the board opens empty. `<editor python> -X utf8 -I "<scripts>/looks_sheet.py" --reel-dir videos/<reel>` makes the contact sheet of every look. Start the board server and open the Grade Board inside the hub (`board=grade-board`, Full view), as `${CLAUDE_PLUGIN_ROOT}/skills/editor-doctor/references/board-server.md` step 3 says; the user picks, presses **Looks right, send** and types go. Then `<editor python> -X utf8 -I "<scripts>/grade_from_selection.py" --reel-dir videos/<reel>` bakes it and writes `grade.json`; exit 1 names the problem in one line. Say the pick in plain words (the look by its name, so `soft-matte` is "Soft fade"; strength; suggested fix on or off) and ask "Burn this grade into the video? Say yes to go ahead."

### 4. Burn it in, only on a pick or a yes

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-first-cuts/scripts/render.py" videos/<reel>/work/ "<raw video>" --master --scrub --grade videos/<reel>/grade.json`

Use the reel's raw video; when the cut lists takes, render.py chooses the raw from the cut.

This replaces the cut's master with the graded one, so the visuals and the sound pass use it with no extra encode. It checks the cube's sha before rendering. "Missing or changed": pick or bake again. A change after the user sees it goes back to step 2.

The maths, the 8-bit page vs the float bake, the Windows filter path and the sha check: `${CLAUDE_PLUGIN_ROOT}/skills/reel-grade/references/grade-details.md`.

## What this skill will not decide

- Which colour, how strong, whether to use the suggested fix: the user decides.
- Whether the grade is done: the guard qualifies it; only the user's own look approves it.

## Failure report (offer after any failure you can't fix in two tries)

Tell the client what went wrong in plain words, and whether anything was charged or changed. Then offer:
"Want me to send Joe a short report so he can fix it? You'll see exactly what's in it first."

1. With the Write tool, put the details in `editor-superengine/reports/report-body.md`: what the client asked for, the step
   that failed, the command shape, and the error output. Never a key, and never the client's own content
   (their notes, contacts, messages, file text).
2. Draft it. Keep the summary short. Put the summary, step and error line in single quotes, drop any
   apostrophe from them, and use no script names:

`<editor python> "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" draft --plugin editor-superengine --plugin-version 0.2.5 --skill reel-grade --step '<measure, match, choices, pick, board, bake or apply>' --error-line '<the error line>' --summary '<headline>' --body-file editor-superengine/reports/report-body.md`

3. Show the client the exact preview it prints (between the PREVIEW lines) and ask: "Send this to Joe, or skip?"
4. Send, using the path after `DRAFT:`:

`<editor python> "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" send "<draft path>"`

`SENT` means Joe has it. `SAVED LOCALLY: <path>` means it couldn't be sent; tell the client where the file is
so they can email it to Joe. Skip instead:

`<editor python> "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" skip "<draft path>"`
