# Beat Map and Sketches: plan each line, draw it, let the user mark it

## Contents
- What you need first
- 1. Plan the beats
- 2. Build the beat map file
- 3. Think about each line, then draw it
- 4. Check the stills before the user sees them
- 5. Open the Beat Map: Keep, Change, Drop
- 6. Read what the user sent
- 7. Sketches and opening directions
- The saved shapes

```text
Beat Map progress:
- [ ] 1 Beat plan written
- [ ] 2 `✓ Beat map ready`
- [ ] 3 Each line thought through and drawn (`✓ Picks ready`)
- [ ] 4 Stills checked by a fresh helper and fixed
- [ ] 5 Beat Map open in the Browser pane
- [ ] 6 The user's Send checked; Changed lines drawn again and Sent again
- [ ] 7 Sketches checked and open, when a direction is still open
```

A `✗` from step 2: fix the plan and run step 2 again. A `✗` from a check in step 6 or 7: fix that file and run the
check again. A new cut: return to step 1, then follow [Build motion: After a recut or Beat Map change](motion-build.md#after-a-recut-or-beat-map-change) for scene locks and timing. User changes on the board need no new Beat Map file: act on them in step 6; changed scene timing or area still needs Build motion.

The scripts live in `${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/`.

## What you need first

The signed-off cut's word list `<reel folder>/work/edit_map.cut.json` and its frame list
`<reel folder>/work/cuts.json`. Both come from the Cut Board in `editor-superengine:reel-first-cuts`.
If either is missing, the cut isn't signed off yet: say so and go there first.

## 1. Plan the beats

Read the cut's words (`words[i].word`; `i` is the word's number, counted from 0 in list order). Then,
with the Write tool, put the plan in `<reel folder>/work/beat-plan.json`:

`{"beats": [{"w0": 0, "w1": 11, "layout": "full", "value": null, "shows": "...", "why": "..."}], "word_marks": [{"w": 4, "mark": "num"}]}`

- A beat is one stretch with one look on screen, usually one line or one idea. List the beats in
  speaking order; `w0`/`w1` are its first and last word. The beats cover the whole cut: the first
  starts at frame 0 and each runs until the next one starts.
- Layouts keep the user visible by default; full-screen scene choices follow the rule linked in section 5. `full`: the face fills the screen; `split`: graphic on the
  top half, the face on the bottom half; `stack`: the face on top, graphic below;
  `pip` (picture-in-picture): graphic fills the screen, the face in a small box at the top right;
  `overlay`: the face fills the screen with a card over the lower part, on top of the other beats for just
  its own words. Without a world scene, alternative layouts show only with **Layout switches** (style.md).
  For world scenes, follow [Build motion: Scene areas and the face](motion-build.md#scene-areas-and-the-face).
- `value` is a number the beat's scene would show, and only one the user says in those words. Otherwise `null`.
- `shows` and `why`: one short plain line each. The picks in section 3 replace them. Leave `check` out unless the
  user has a layout decision to make on that beat: then one plain line saying what the layout does, such as
  `"check": "Stack keeps your face on top and gives this graphic room below. Is that the layout you want?"`
- `word_marks`, one mark per word: `num` a number said aloud, `key` a key word of the line, `emph` a
  word to stress, `cta` the call to action.
- The board's `needs` box is the user's: what they need from you.

## 2. Build the beat map file

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/make_beat_map.py" --reel-dir "<reel folder>" --plan "<reel folder>/work/beat-plan.json"`

`✓ Beat map ready` means done. A `✗` line names what to fix in the plan. If the reel already has a
beat map file, it refuses, because the user's edits are in it: ask the user before adding `--replace`,
which keeps the old one beside the new one, keeps picks on beats whose words did not change and your
"Anything you need from Claude?" text, and lists any it could not keep. If the Beat Map is open, reload the hub at that board (the same address)
straight after a replace: an open board still holds the old beat map file and would save it back over the new one.

## 3. Think about each line, then draw it

Do this before the board opens. **Your written idea is what gets drawn.** The script invents no words: a line you
write no idea for gets a fact it really says (its number, its list, its question, the comment word) or just the user.

**Look at their pictures first.** Open each photo and clip in `<reel folder>/broll/` (add new ones with
`editor-superengine:reel-broll`), so you know what each one shows.

**One idea per line, tested before you write it:**

1. Cover the words: does the picture alone tell a stranger what the line says?
2. Read on its own, is it still true? No dropped "not", no half of a pair.
3. Is the big word the point of the line, one to three words? Never glue words, never a word picked for its length.
4. Is the place right for this business and this line (a lawyer's desk, a bakery)?
5. Is there one thing to look at?

No idea passes? Write `{"job": "plain"}`: just the user with a camera move is a good answer, not a failure.

| Line | need | Picture | Big word | User |
|---|---|---|---|---|
| "We redid this kitchen in nine days." | before-after | `split-reveal`, their two photos | Before, After | hidden |
| "It stays warm even in the snow." | how-it-works | their house cut open, lit inside | Warm | hidden |
| "Sugar makes kids hyper? Myth." | myth | `stamp` over their candy photo | Myth | hidden |
| "We opened this shop in 1978." | story | `photo-stack`, shop then and today | 1978 | hidden |
| "You can book in ten seconds." | screen | `phone-demo`, their booking screenshot | Book | hidden |
| "Then give the dough one hour to rest." | steps | `hanging-sign` in the bakery | Rest | front |
| "This is the cushion in your knee." | how-it-works | `ring-point` on their knee picture | Cushion | front |
| "Sales went up 38 percent." | money | `rising-bars` | 38% | front |
| "Ten years of dirt, gone." | before-after | `clip-top`: their patio half washed | none | below |

| Line | Bad idea | Why it fails |
|---|---|---|
| "Before you spend a dollar, see what it does." | "DOLLAR" lit up | a loose word; the point is what it does (3) |
| "That's not an agent." | "AGENT" huge over a lake | says the opposite (2); the lake is nowhere near the point (4) |
| "Work and personal accounts, in one spot." | "work" crossed out | half a pair: they want both (2) |
| "A search can't happen without you." | "HAPPEN WITHOUT" | glue words (3); nothing to see (1) |

A graphic with no picture of theirs brings its own backdrop, so test 4 applies to it: `stamp` a paper page,
`photo-stack` a table, `review-card` a bright room, `phone-demo` a coral studio, `rising-bars` an evening city,
`hanging-sign` a brick shop wall, `glow-word` a stage curtain, `big-word` sky over water (places and travel only),
`route-map` a town. Where that is wrong, put their picture behind (`"back": "picture"`) or choose another.

Then write `<reel folder>/work/line-jobs.json`, one entry per beat id:

`{"b_001": "hook", "b_004": {"need": "steps", "word": "prices", "picture": "their price page on a phone", "graphic": "phone-demo", "files": ["prices.png"]}}`

| Key | What to put |
|---|---|
| `job` | `hook`, `question`, `contrast`, `list`, `number`, `show`, `emphasis`, `cta`, `plain` |
| `need` | what the line has to show: `before-after`, `steps`, `product`, `place`, `money`, `review`, `screen`, `story`, `myth`, `how-it-works`. Leave it out when the face is enough |
| `word` | the big word, said on the line |
| `picture` | in plain words, what would prove this line |
| `files` | which of their pictures show it (`[]`: none of them does). Left out, pictures are matched by file name |
| `card` | wording for a card: a short headline, up to 3 points for a `list`, key words, or the two things for a `contrast` (the rejected one first) |
| `graphic`, `you`, `back`, `place`, `slots`, `params` | your idea: a graphic in `${CLAUDE_PLUGIN_ROOT}/scenes/` (read its `scene.json` for the box names) or `clip-top`, `clip-box`, `clip-card` for their picture alone, how they show (`hidden`, `front`, `box`, `below`), `"back": "picture"` for their clip behind, `place` `top` or `card` |
| `given` | numbers, prices, ratings or quotes the user told you, in their words |

The script refuses, with the reason: a word or number that isn't said or in `given`, a big word made of glue words,
a word the line says no to (unless the look shows the no: a `Wrong` or `Not this` stamp, the word crossed out), and
crossing out one of two things the line joins with "and". Give the first line, numbers, lists, proof and the ask
their ideas first; no look or kind of picture repeats next door. Then:

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/auto_pick.py" --reel-dir "<reel folder>" --level medium`

It picks every line the user hasn't changed, saves `work/auto-pick.json` with up to three other choices, and draws
each with the render's own pages on their own frames. Read its `note:` lines and fix the idea they name.
`--level low` is a plain talking video; `high` allows more graphics.

- **Cutouts** (`front`, `box`, `below`) take a few extra minutes to make. At Medium they are offered for the user
  to choose, and Claude picks them itself only at High. Say the time when you mention one.
- **A line waiting for a picture** shows a stand-in and is built as just the user. Its card on the board says
  what to film or add, with **Add my own** and **Make one with AI**. Ask only for a picture the idea truly needs.
  AI pictures: follow reel-broll, which shows the price and waits for a yes. Never make or spend without it.

## 4. Check the stills before the user sees them

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/auto_pick.py" --reel-dir "<reel folder>" --check`

It flags what code can judge and lists every still's path with its words. Give that list to a fresh helper
(Agent tool) with this job: open every still at full size and report, by line number, a chopped hand or finger, a
hole or hard edge in the cutout, a covered face, words that clash, are cut off or are unreadable small, and any
picture that fails one of section 3's five tests. Fix what it finds (change that line's entry, run section 3 again) and have
the fixed stills looked at again. Then open the board.

## 5. Open the Beat Map: Keep, Change, Drop

World-scene areas and the full-screen tick follow [Build motion: Scene areas and the face](motion-build.md#scene-areas-and-the-face).

Start the boards (`${CLAUDE_PLUGIN_ROOT}/skills/editor-doctor/references/board-server.md`), then open the Beat Map inside the hub:
`{url}editor/hub/?reel=<reel>&board=beat-map&view=full` with `Claude_Browser:preview_start`.
The board is called **What's on screen**: one numbered picture per spoken line. Say "line 4" to the user, matching
those numbers. Tell them: **Keep**, **Change** (say what) or **Drop** (just you) on each line, or just press
**Looks right, send**, which keeps every line they didn't mark; then type go.
Tapping a picture swaps the look, their clip, the words on a graphic (**Fix the words, or see all that fit**) or,
under **More options**, word marks, how it comes in and a note.
Before Send, ask whether any B-roll shows private details (names, emails, money, messages, notifications); if yes, the user taps that line and opens **Hide private details**. Never answer for them.

A line tagged **Check** says why at the top of its panel. A new cut blocks Send until the beat map is rebuilt
(step 1). After the user changes **Number shown**, rebuild the graphic choices with
`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/scene_fill.py" catalog --reel-dir "<reel folder>"`
(`scenes/why.json` says why a greyed one doesn't fit; the same command refreshes the 3D card's places after the
face step). The render reads the Beat Map Send (`beat-map-selection.json`).

### Editing style

Under the board's **More options**, **Zooms**: **Zoom in and out between cuts** (punch-ins) or **Change where you sit on screen** (layout switches),
plus zooms on stressed words, a slow zoom and more settings. **Claude asks before the preview** leaves this reel's choice open; the style picked for this reel at its start, if any, still applies, otherwise follow [Build motion: Before building](motion-build.md#before-building).
Custom saved settings stay as set until that control changes. See [style.md](style.md).

## 6. Read what the user sent

The user types **go** after Send. Check the file first:

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/beat_schema.py" check "<reel folder>/beat-map-selection.json"`

Each line's note may start with their mark: `[keep]`, `[drop]`, or `[change]` followed by what they want
different. No mark is Keep. For every `[change]`, rewrite that line's entry in `line-jobs.json` to answer the
note (give a `graphic` when they asked for a certain look). Then run section 3's `auto_pick.py` again, with the
same `--level`, after every Send:

- `✓ Drawn again: ...`: only Changed lines (and lines whose picture just arrived) were redrawn. Kept lines are
  locked. Check the new stills (section 4), reload the board and ask them to look at the lines marked **New** and
  Send again. Nothing is built until that Send.
- `✓ Everything they sent is kept`: go on to the preview.
- `Still waiting for a picture: ...`: ask for those, or say those lines will be just them, and get their answer
  before building.

Then tell the user, by line number, what will be on screen; act on `needs` and their other notes, or ask about
any you can't act on yet.

Then:

1. Graphics picked here are built in. With no look locked on Sketches there is nothing for Build motion or Motion
   review to do: record that as [Build motion: No graphics](motion-build.md#no-graphics) says.
2. With no caption look chosen, invoke `editor-superengine:reel-captions`. Its look page can be drawn only now
   that the Beat Map is sent.
3. Make the preview as [build.md](build.md) section 2 says.

## 7. Sketches and opening directions

The Sketches board shows rough sketches per beat and 2 to 4 directions for an open decision (most often
the opening look); the user picks one direction and leaves notes. Make them with the design loop
([design-loop.md](design-loop.md)), save them inside the reel folder, write `<reel folder>/sketches.state.json`
(shape below) and check it:

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/beat_schema.py" check-sketches "<reel folder>/sketches.state.json" --beat-map "<reel folder>/beat-map.state.json"`

Open Sketches inside the hub: `{url}editor/hub/?reel=<reel>&board=sketches&view=full` (if it is already open,
reload it straight after writing, so it doesn't save its old copy over yours). Its Send saves
`<reel folder>/sketches-selection.json`: read `pick` and every `note`. When the user presses Lock this look,
`locked_at` is set in `sketches.state.json` at once (it reaches `sketches-selection.json` only on their next Send).
The look is now locked. Claude builds the reel's scenes in [Build motion](motion-build.md); the user reviews
them on the Motion review board before the voice-only preview and the Sound Board. Do not offer new
directions unless the user unlocks the look. A look picked here is offered on the Beat Map beside
**See every graphic**.

## The saved shapes

`beat_schema.py` holds the checks; these are what the boards save. The board pages live in
`boards/beat-map/` and `boards/sketches/` (the board server copies them into the workspace).

- **Beat map file** (`beat-map.state.json`, and `beat-map-selection.json` on Send): `schema` 1, `reel`,
  `fps`, `words` (`work/edit_map.cut.json`), `beats`, `word_marks`, `proposed` (your picks per beat:
  `layout`, `value`, `shows`, `why`, and optional `check`), `notes` (per beat: their mark and their words), `needs`,
  `sent_at` (`null`, or the time of the last Send).
- **Beat:** `{id, start_f, end_f, speech_anchor: {text, w0, w1}, layout, value, scene, broll, transition, you?, cover_face?}`.
  Frames are the cut's frames at `fps`; `end_f` is where the next beat starts. `scene` is `null` or
  `{id, slots: {<name>: "<text>"}, params?: {<name>: <number|string|bool>}}`; every slot is given,
  with `""` to leave it empty. `broll` is `null` or `{src, in, out, fit, ledger_id, place?}`: source frames at the
  cut's fps, `out - in == end_f - start_f`, fit `cover` or `blur-fill`. `transition` is `null` (a hard cut) or an
  object as in transitions.md.
- **Picks** (`work/auto-pick.json`): per line `pick`, `alts`, `more`, `why`, and where they apply `need`,
  `picture` (`what`, `have`, `ledger_id`), `mark`, `mark_note`, `new`.
- **Sketches** (`sketches.state.json`, and `sketches-selection.json` on Send): `schema` 1, `reel`,
  `rough` (a whole-reel rough video, or `null`), `directions` (`{id, name, why, frames, note}`),
  `pick` (a direction id, or `null`), `sketches` (`{id, beat, title, media, note}`; `beat` is a beat
  id), `note`, `sent_at`, `locked_at` (`null`, or when the user locked the pick), and optional
  `scenes: {<beat id>: <scene object>}` with the same scene shape. Every file path is relative to the reel folder.
