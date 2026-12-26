# Beat Map and Sketches: plan what's on screen, then let the user pick

## Contents
- What you need first
- 1. Plan the beats
- 2. Build the beat map file
- 3. Open the Beat Map
- 4. Read what the user sent
- 5. Sketches and opening directions
- The saved shapes

```text
Beat Map progress:
- [ ] 1 Beat plan written
- [ ] 2 `✓ Beat map ready`
- [ ] 3 Beat Map open in the Browser pane
- [ ] 4 The user's Send checked and summarised
- [ ] 5 Sketches checked and open, when a direction is still open
```

A `✗` from step 2: fix the plan and run step 2 again. A `✗` from a check in step 4 or 5: fix that file and run the
check again. A new cut: return to step 1, then follow [Build motion: After a recut or Beat Map change](motion-build.md#after-a-recut-or-beat-map-change) for scene locks and timing. User changes on the board need no new Beat Map file: act on them in step 4; changed scene timing or area still needs Build motion.

The scripts live in `${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/`.

## What you need first

The signed-off cut's word list `<reel folder>/work/edit_map.cut.json` and its frame list
`<reel folder>/work/cuts.json`. Both come from the Cut Board in `editor-superengine:reel-first-cuts`.
If either is missing, the cut isn't signed off yet: say so and go there first.

## 1. Plan the beats

Read the cut's words (`words[i].word`; `i` is the word's number, counted from 0 in list order). Then,
with the Write tool, put the plan in `<reel folder>/work/beat-plan.json`:

`{"beats": [{"w0": 0, "w1": 11, "layout": "full", "value": null, "shows": "...", "why": "..."}], "word_marks": [{"w": 4, "mark": "num"}]}`

A plan beat may also carry `check` (see `shows` below); leave it out unless the user has a decision to make on that beat.

- A beat is one stretch with one look on screen, usually one line or one idea. List the beats in
  speaking order; `w0`/`w1` are its first and last word. The beats cover the whole cut: the first
  starts at frame 0 and each runs until the next one starts.
- Layouts keep the user visible by default; full-screen scene choices follow the rule linked in section 3. `full`: the face fills the screen; `split`: graphic on the
  top half, the face on the bottom half; `stack`: the face on top, graphic below;
  `pip` (picture-in-picture): graphic fills the screen, the face in a small box at the top right;
  `overlay`: the face fills the screen with a card over the lower part, on top of the other beats for just
  its own words. Propose layouts; the user changes any they don't like. Without a world scene, alternative layouts show only with **Layout switches** (style.md).
  For world scenes, follow [Build motion: Scene areas and the face](motion-build.md#scene-areas-and-the-face).
- `value` is a number the beat's scene would show, and only one the user says in those words.
  Otherwise `null`.
- `shows` and `why`: one short plain line each, what would be on screen and why it helps that line. The picks in
  section 2 replace them.
  Describe only what the chosen layout can draw, respecting the user's full-screen choice linked in section 3.
  Without that choice, add `check` for an unresolved layout decision: one plain line saying what the
  layout does. The board flags it for the user.
  For example: `"check": "Stack keeps your face on top and gives this graphic room below. Is that the layout you want?"`
- `word_marks`, one mark per word: `num` a number said aloud, `key` a key word of the line, `emph` a
  word to stress, `cta` the call to action. Zoom punches and captions later read `emph` and `key` as
  suggestions only.
- Ask the user in the chat for anything you need from them (a logo, a photo). The board's
  `needs` box is theirs: what they need from you.

## 2. Build the beat map file

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/make_beat_map.py" --reel-dir "<reel folder>" --plan "<reel folder>/work/beat-plan.json"`

It turns word numbers into frames, checks every beat, and saves the beat map file. `✓ Beat map ready` means
done. A `✗` line names what to fix in the plan; fix it and run it again. If the reel already has a
beat map file, it refuses, because the user's edits are in it: ask the user before adding `--replace`,
which keeps the old one beside the new one, keeps picks on beats whose words did not change and your
"Anything you need from Claude?" text, and lists any it could not keep. If the Beat Map is open, reload the hub at that board (the same address)
straight after a replace: an open board still holds the old beat map file and would save it back over the new one.

### Pick for every line

Do this before the board opens (an open board saves its old copy over the picks). First write what job each line does
in `<reel folder>/work/line-jobs.json`, one entry per beat id, using the line's words, its marks and the lines around it:

`{"b_001": "hook", "b_004": {"job": "list", "card": ["Slow pages", "No prices"]}}`

Jobs: `hook`, `question`, `contrast`, `list`, `number`, `show` (points at something), `emphasis`, `cta`, `plain`.
`card` is optional wording for a card, made only of words said on that line; other words are refused. A card is
read without the rest of the sentence, so give one only when the words make sense alone. `number` is for a figure
worth seeing big (40, 30 percent), not the "one" in "more than one account". Give a card
wherever fewer words read better big: up to 3 points for a `list`, the two things for a `contrast` (the wrong one
first), a short headline for the `hook`, two to five key words elsewhere. A missing entry gets a job from simple
rules. Then:

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/auto_pick.py" --reel-dir "<reel folder>" --level medium`

It puts a pick on every line the user hasn't changed (a line they changed, noted or Sent stays theirs), saves
`work/auto-pick.json` (the pick, three other choices where the words allow them, everything else that fits in
`more`, a reason, and a picture of the pick and the three) and prints what couldn't be offered. The looks: a headline
card, a huge number, a card per point, one thing crossed out for the other, a typed search box, key words on paper, a
comment box, and most of them again full screen with the user in a window. A card that says the words keeps the
captions off its line (its `quiet` setting). The first line, lists, numbers and calls to action never stay plain;
`--level low` is a plain talking video (nothing to pick) and `high` allows graphics on more lines. Names, order and
shares are in `catalog/options.json`. It also runs the face step when that is missing; slow zooms are offered only
with punch-ins. Run it again after the plan is rebuilt.

## 3. Open the Beat Map

World-scene areas and the full-screen tick follow [Build motion: Scene areas and the face](motion-build.md#scene-areas-and-the-face).

Start the boards (`${CLAUDE_PLUGIN_ROOT}/skills/editor-doctor/references/board-server.md`), then open the Beat Map inside the hub:
`{url}editor/hub/?reel=<reel>&board=beat-map&view=full` with `Claude_Browser:preview_start`.
The board is called **What's on screen**. It is a storyboard: one numbered picture per spoken line, with the choice's name under it.
Say "line 4" to the user, matching those numbers; a card lying over a line is part of that line. **Looks right, send** is always at the bottom.
Tapping a picture opens the line: Claude's pick and why, up to three others, **Just me on screen**, **My own clip**,
**Fix the words, or see all that fit** (number shown, the words on the graphic, **See every graphic**, **Remove scene**, where they sit)
and **More options** (word marks, how it comes in, a note). **More options** under the storyboard holds the zooms,
open questions, the reminder and quiet stretches, big music hits and "Tell Claude something". Changes save as they go.
Tell the user: look at the pictures, tap any you want to change, then press Looks right, send, and type go.
Before Send, ask whether any B-roll shows private details (names, emails, money, messages, notifications); if yes, the user taps that line and opens **Hide private details**. Never answer for them.

A line tagged **Check** has a reason at the top of its panel. Opening it and pressing **Done** clears a review reason; a line with
nothing picked, a bad number or a bad clip start stays tagged until fixed. A new cut blocks Send until the beat map is rebuilt (step 1).
The clips under **My own clip** come from `broll/clips.json`.

**See every graphic** lists thumbnails, suggestions first, filled from that line's cut words in `scenes/suggest.json`; `scenes/why.json` explains why grey ones don't fit.
After the user changes **Number shown**, rebuild the choices with `<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/scene_fill.py" catalog --reel-dir "<reel folder>"`.
The 3D card's choices depend on the face position: refresh with the same command after the face step; shots too tight for either place grey the card, and a clear place is suggested to keep the card box off the eyes and mouth.
The words on a graphic keep their character limits and its values their bounds. A counter's value comes from **Number shown**.
A look picked in Sketches is offered beside **See every graphic**; New reel scenes from the locked look are placed in both maps by Build motion's `place` step.
The render reads the Beat Map Send (`beat-map-selection.json`).

### Editing style

Under **More options**, **Zooms**: choose **Zoom in and out between cuts** (punch-ins) or **Change where you sit on screen** (layout switches).
Zooms also offers zooms on words marked stress, a slow zoom and, under **More zoom settings**, the level, a settle at the start and following the face.
**Claude asks before the preview** leaves this reel's choice open; the style picked for this reel at its start, if any, still applies, otherwise follow [Build motion: Before building](motion-build.md#before-building).
Custom saved settings stay as set until that control changes. See [style.md](style.md) for the rules.

## 4. Read what the user sent

The user types **go** after pressing Send. Send saves `<reel folder>/beat-map-selection.json`. Check it first:

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/beat_schema.py" check "<reel folder>/beat-map-selection.json"`

Then tell the user, in plain words, what changed, by line number: lines whose layout, number, graphic or clip differs from
`proposed`, their notes (`notes`; an empty note only marks a line as their own pick), the marked words, and `needs` (what they need from you). `sent_at` is when they sent it.
Act on the notes, or ask about any you can't act on yet.
A beat that still carries `check` and whose layout equals the proposed layout was left as planned.

Then go on to the preview:

1. Graphics picked here are built in. With no look locked on Sketches there is nothing for Build motion or Motion
   review to do: record that as [Build motion: No graphics](motion-build.md#no-graphics) says.
2. With no caption look chosen, invoke `editor-superengine:reel-captions`. Its look page can be drawn only now
   that the Beat Map is sent.
3. Make the preview as [build.md](build.md) section 2 says.

## 5. Sketches and opening directions

The Sketches board shows rough sketches per beat and 2 to 4 directions for an open decision (most often
the opening look); the user picks one direction and leaves notes. Make the sketches and direction
frames with the design loop (`${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/references/design-loop.md`),
save them inside the reel folder, then write `<reel folder>/sketches.state.json` with the Write tool
(shape below) and check it:

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/beat_schema.py" check-sketches "<reel folder>/sketches.state.json" --beat-map "<reel folder>/beat-map.state.json"`

Once it passes, if the Sketches board is open, reload the hub at that board (the same address) straight after writing sketches, so it doesn't save its
old copy over yours.

Open Sketches inside the hub: `{url}editor/hub/?reel=<reel>&board=sketches&view=full`. Its Send saves `<reel folder>/sketches-selection.json`:
read `pick` (the chosen direction) and every `note`. When the user presses Lock this look,
`locked_at` is set in `sketches.state.json` at once (it reaches `sketches-selection.json` only on their next Send).
The look is now locked. Claude builds the reel's scenes in [Build motion](motion-build.md); the user reviews
them on the Motion review board before the voice-only preview and the Sound Board. Do not offer new
directions unless the user unlocks the look. When there's more to show, add it to the page.

## The saved shapes

`beat_schema.py` holds the checks; these are what the boards save. The board pages themselves live in
`boards/beat-map/` and `boards/sketches/` (the board server copies them into the workspace).

- **Beat map file** (`beat-map.state.json`, and `beat-map-selection.json` on Send): `schema` 1, `reel`,
  `fps`, `words` (`work/edit_map.cut.json`), `beats`, `word_marks`, `proposed` (your picks per beat:
  `layout`, `value`, `shows`, `why`, and optional `check`), `notes` (the user's, per beat), `needs`, `sent_at` (`null`, or
  the time of the last Send).
- **Beat:** `{id, start_f, end_f, speech_anchor: {text, w0, w1}, layout, value, scene, broll, transition, cover_face?}`.
  Frames are the cut's frames at `fps`; `end_f` is where the next beat starts. `scene` is `null` or
  `{id, slots: {<name>: "<text>"}, params?: {<name>: <number|string|bool>}}`; every slot is given,
  with `""` to leave it empty. Scene-specific limits, transcript numbers and duration are checked before render.
  `broll` is `null` or `{src, in, out, fit, ledger_id}` from reel-broll: source frames at the cut's fps,
  `out - in == end_f - start_f`, fit `cover` or `blur-fill`. Pick it in the Beat Map tab and Send once.
  `transition` is `null` (a hard cut) or an object as in transitions.md.
- **Sketches** (`sketches.state.json`, and `sketches-selection.json` on Send): `schema` 1, `reel`,
  `rough` (a whole-reel rough video, or `null`), `directions` (`{id, name, why, frames, note}`),
  `pick` (a direction id, or `null`), `sketches` (`{id, beat, title, media, note}`; `beat` is a beat
  id), `note`, `sent_at`, `locked_at` (`null`, or when the user locked the pick), and optional
  `scenes: {<beat id>: <scene object>}` with the same scene shape. Every file path is relative to the reel folder.
