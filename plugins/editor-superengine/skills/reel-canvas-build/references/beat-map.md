# Beat Map and Sketches: plan each line, draw it, let the user mark it

Contents: what you need first; 1 plan the beats; 2 build the file; 3 think of pictures; 4 get them; 5 draw and check;
6 open the board; 7 read what they sent; 8 sketches; the saved shapes.

Go through the steps in order. A `✗` means fix that file and run it again. A new cut: steps 1 and 2 (`--replace` moves their marks and your ideas to the new lines and names what it couldn't place), steps 3 to 6 for the lines that changed, then, with custom scenes, [Build motion: After a recut or Beat Map change](motion-build.md#after-a-recut-or-beat-map-change). Board changes need no new beat map file (step 7).

The scripts live in `${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/`.

## What you need first

The signed-off cut's `<reel folder>/work/edit_map.cut.json` and `work/cuts.json`. Missing means the cut isn't signed
off: say so and go to `editor-superengine:reel-first-cuts`.

## 1. Plan the beats

Read the cut's words (`words[i].word`, `i` counted from 0). Write `<reel folder>/work/beat-plan.json`:

`{"beats": [{"w0": 0, "w1": 11, "layout": "full", "value": null, "shows": "...", "why": "..."}], "word_marks": [{"w": 4, "mark": "num"}]}`

- A beat is one stretch with one look, usually one line. In speaking order, covering the whole cut: `w0`/`w1` are
  its first and last word, the first starts at frame 0 and each runs until the next.
- Layouts keep the user visible (full-screen choices follow the rule linked below): `full` the face fills
  the screen, `split` graphic on top, `stack` face on top, `pip` face in a small box, `overlay` a card over the face
  for just its own words. Without a world scene, alternative layouts show only with **Change where you sit on screen** (style.md);
  for world scenes see [Build motion: Scene areas and the face](motion-build.md#scene-areas-and-the-face).
- `value`: a number said in those words, else `null`. `shows` and `why` are one plain line each. Add
  `check` only for a layout decision the user must make, e.g.
  `"check": "Stack keeps your face on top and gives this graphic room below. Is that the layout you want?"`
- `word_marks`: `num` a number said aloud, `key` a key word, `emph` a word to stress, `cta` the call to action.

## 2. Build the beat map file

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/make_beat_map.py" --reel-dir "<reel folder>" --plan "<reel folder>/work/beat-plan.json"`

`✓ Beat map ready` means done. If a beat map file exists it refuses, because the user's edits are in it: ask before
adding `--replace` (it keeps the old file, picks on unchanged words and their note to you, and lists what it
couldn't keep). If the board is open, reload it straight after, or it saves the old map back.

## 3. Think of a picture for each line

**Your idea is what gets drawn.** The script invents no words: a line with no idea gets a fact it says (number, list,
question, comment word) or just the user. First open their photos and clips in `<reel folder>/broll/`.

**Think in things.** Ask of every line, abstract ones too: what real thing or place would a stranger recognise as
this line? The picture carries the meaning; the big word names it.

| Line | Picture | Big word | How |
|---|---|---|---|
| "Just a Google search with brains." | a brain sitting on a search bar | brains | `glow-word`, hidden, `back: picture` |
| "An assistant with hands." | gloved hands reaching out of a laptop, each holding a task | Hands | `glow-word`, hidden, `back: picture` |
| "You teach it once." | one light switch flipped on | Once | `stamp`, `back: picture` |
| "The time you get back." | an empty hammock at noon (or an hourglass running upward) | Time | `big-word`, front, `back: picture` |
| "We redid this kitchen in nine days." | their before and after photos | Before, After | `split-reveal`, hidden |
| "Sales went up 38 percent." | rising bars in an evening city | 38% | `rising-bars`, front |
| "This is the cushion in your knee." | their knee picture | Cushion | `ring-point`, front, `back: picture` |
| "You can book in ten seconds." | their booking screenshot | Book | `phone-demo`, hidden |

Every idea passes all five:
1. Cover the words: the picture alone tells a stranger what the line says.
2. Read on its own it is still true: no dropped "not", no half of a pair.
3. The big word is the point, one to three words: never glue words, never picked for length.
4. The place suits this business and this line.
5. One thing to look at.

| Line | Bad idea | Why |
|---|---|---|
| "Before you spend a dollar, see what it does." | "DOLLAR" lit up | a loose word (3) |
| "That's not an agent." | "AGENT" huge over a lake | says the opposite (2); wrong place (4) |
| "It can't happen without you." | "HAPPEN WITHOUT" | glue words, nothing to see (1, 3) |

With no picture of theirs a graphic draws its own place (paper page, curtain, evening city, brick wall, sky, town):
test 4 applies to that too.

**The mix, at Medium and High.** At least half the graphics are full screen, behind the user or their footage. The
older word cards (key words on paper, points, crossed-out pair, search box, number cards, and their light or dark
screens): at most 2 a reel at High, 3 at Medium, never two in a row, not counting the opening headline and the
comment box. Never more than three plain lines in a row, one graphic never twice running, and never three of one sort
running (cards over the user are one sort; bigger pictures differ by graphic and where the user is). A line too weak
for a picture takes a camera move (`"graphic": "move-in"`), not a word card.

Write `<reel folder>/work/line-jobs.json`, one entry per beat id:

`{"b_001": "hook", "b_004": {"word": "brains", "picture": "a brain sitting on a search bar", "graphic": "glow-word", "you": "hidden", "back": "picture", "files": ["brain-search.png"]}}`

| Key | What to put |
|---|---|
| `job` | `hook`, `question`, `contrast`, `list`, `number`, `show`, `emphasis`, `cta`, `plain` |
| `need` | `before-after`, `steps`, `product`, `place`, `money`, `review`, `screen`, `story`, `myth`, `how-it-works` |
| `graphic` | a folder in `${CLAUDE_PLUGIN_ROOT}/scenes/` (its `scene.json` names the boxes and their room), `clip-top`, `clip-box` or `clip-card` for a picture alone, or `move-in` |
| `you`, `back`, `place` | `hidden`, `front`, `box` or `below`; `"back": "picture"` puts their picture behind the graphic; `top` or `card` |
| `focus` | with `front` over a picture, where its subject is: `top` stays put; `middle` slides up (top 30% leaves the screen); `bottom` slides and grows (top half leaves) |
| `word` | the big word, said on the line |
| `picture`, `files` | what proves the line, and which of their files show it (`[]`: none; left out, matched by name) |
| `card` | a headline, up to 3 `list` points, key words, or a `contrast` pair (the rejected one first) |
| `slots`, `params`, `given`, `quote` | a graphic's other boxes and settings. `given`: numbers, prices (as money: `$20 a visit`) and a star rating, as the user told you. `quote`: a customer's own words; a review card shows nothing else. `ring-point` circles nothing without `params` `x`, `y`, `size` (pixels of 1080x1920) |

Refused, with the reason: a word or number neither said nor in `given`, a glue-word big word (`Just me`, `Without you`: a
little word counts next to a person), a word the line says
no to (a `Wrong` or `Not this` stamp or the crossed-out word shows the no), and crossing out one of two things
joined by "and".

## 4. Get the pictures, one ask

Ideas first, pictures second, stills last. **Every picture leaves room.** Before you ask for or make one, keep these
areas empty and calm (fractions of the frame, x then y, measured on a desk shot):

| Look | It keeps |
|---|---|
| `glow-word` | .10-.90, .14-.40, and dark there |
| `big-word` | .07-.87, .20-.43; with `params` `"spot": "low"` (a line without you on it) .07-.87, .54-.75 |
| `stamp` | .10-.86, .28-.48 |
| `hanging-sign` | .11-.86, .15-.42, ropes to the top |
| `rising-bars` | number .09-.67, .14-.29; bars .30-.82 across |
| `route-map` | number .07-.40, .13-.33; pin .62-.78, .24-.35 |
| `ring-point` | your `x`, `y`, the word above it (below near the top) |
| a headline or card with `front` | .07-.89, .20-.42 (it moves above the head) |
| the user, `front` or `below` | head .21-.67, .40-.68; body full width from .50 down |
| the user, `box` | window .28-.67, .48-.69, head from .44 |
| picture `top` (and `below`) | fills y 0-.53, showing only its middle half (.24-.76) |
| picture `card` | a tilted card .16-.79, .14-.44, showing only its middle (.26-.74) |

Behind the user use mid or dark pictures: a light one leaves a dark fringe in their hair. Then run
`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/auto_pick.py" --reel-dir "<reel folder>" --level medium --no-pictures`
(it draws no stills). It prints `note:` lines (fix those ideas), `balance:` lines (think those lines again; it
never fills them) and the lines still waiting for a picture, marking the ones only the user can supply. Then:

1. Add what they already have with `editor-superengine:reel-broll`, and another tool's pictures as AI.
2. Send ONE short list: each line, what its picture shows, "film or add this" or "I can make it with AI", and one
   total price for the AI ones. Their app, work, people and products are theirs to film; so is anything behind a
   number, price, review or before and after.
3. They answer once: yes, some, or no. Make the approved ones as reel-broll's "Stills for a reel" says. Nothing is
   made or spent without that yes.
4. For a no, give the line a graphic with its own backdrop that passes the tests, or just the user.

## 5. Draw the stills and check them

Run the same command without `--no-pictures`. It picks every line the user hasn't changed, saves
`work/auto-pick.json` with up to three other choices, and draws each on their own frames with the render's pages.
`--level low` is a plain talking video. **Cutouts** (`front`, `box`, `below`) add time when the video is made; at
Medium they are offered for the user to choose and picked by Claude only at High. Say the time the command prints.

Then `<the same command> --check` flags what code can judge and lists every still. Give that list to a fresh helper
(Agent tool): open every still at full size and report, by line, chopped hands, holes or hard edges in the cutout,
covered faces, closed eyes, words that clash or can't be read small, and pictures that fail section 3's tests. Fix,
draw again and have the fixed ones looked at before the board opens.

## 6. Open the Beat Map

World-scene areas and the full-screen tick: the link in section 1.

Start the boards (`${CLAUDE_PLUGIN_ROOT}/skills/editor-doctor/references/board-server.md`), then open
`{url}editor/hub/?reel=<reel>&board=beat-map&view=full` with `Claude_Browser:preview_start`. The board is **What's on
screen**, one numbered picture per line; say "line 4" to match. Tell them: **Keep**, **Change** (say what) or
**Drop** (just you) on each line, or just press **Looks right, send**, which keeps every unmarked line; then type go.
Tapping a picture swaps the look, clip or words; **More options** has marks, how it comes in and a note. A line waiting
for a picture has **Add my own** and **Make one with AI** (this only asks you: follow reel-broll).
Before Send, ask whether any B-roll shows private details (names, emails, money, messages, notifications); if yes, the user taps that line and opens **Hide private details**. Never answer for them.

A line tagged **Check** says why in its panel. A new cut blocks Send until the map is rebuilt (step 1). After they
change **Number shown**, rebuild the graphic choices with
`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/scene_fill.py" catalog --reel-dir "<reel folder>"`
(`scenes/why.json` says why a greyed one doesn't fit; it also refreshes the 3D card's places). The render reads the
Beat Map Send (`beat-map-selection.json`).

### Editing style

**Zooms** under **More options** set the editing style ([style.md](style.md)). **Claude asks before the preview** keeps the
style picked at this reel's start, else follow [Build motion: Before building](motion-build.md#before-building).

## 7. Read what the user sent

The user types **go** after Send. Check the file:

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/beat_schema.py" check "<reel folder>/beat-map-selection.json"`

A line's note may start with its mark: `[keep]`, `[drop]`, or `[change]` and what they want different; no mark is
Keep. Rewrite each Changed line's entry to answer it (name a `graphic` when they asked for a look), then run
section 5's command again, same `--level`, after every Send:

- `✓ Drawn again: ...`: only Changed lines (and lines whose picture arrived) were redrawn, the rest are locked.
  Check them, reload the board and ask them to look at the **New** lines and Send again. Build nothing until then.
- `✓ Everything they sent is kept`: go on to the preview.
- `Still waiting for a picture: ...`: ask, or say those lines will be just them, and get their answer first.

Then tell them by line number what will be on screen, and act on `needs` and their notes. Then:

1. Graphics picked here are built in. With no look locked on Sketches (Opening look), record [Build motion: No graphics](motion-build.md#no-graphics).
2. With no caption look chosen, invoke `editor-superengine:reel-captions` (its look page needs this Send).
3. Make the preview as [build.md](build.md) section 2 says.

## 8. Sketches and opening directions

Only when the user asks for a custom animated look or an opening to choose from. Do this before their Beat Map Send is
used (step 7): with no locked look, the graphics picked on the Beat Map are what gets built.

Sketches per beat and 2 to 4 directions for an open decision, usually the opening ([design-loop.md](design-loop.md)),
saved in the reel folder. Write `<reel folder>/sketches.state.json` and check it:

`<editor python> -X utf8 -I "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/beat_schema.py" check-sketches "<reel folder>/sketches.state.json" --beat-map "<reel folder>/beat-map.state.json"`

Open `{url}editor/hub/?reel=<reel>&board=sketches&view=full` (reload it if it was open). Its Send saves
`sketches-selection.json`: read `pick` and every `note`. **Lock this look** sets `locked_at` in
`sketches.state.json` at once; build it in Build motion and offer no new directions unless they unlock.

## The saved shapes

`beat_schema.py` holds the checks and the whole beat map file (`beat-map.state.json`, `beat-map-selection.json` on
Send).

- **Beat:** `scene` is `null` or `{id, slots, params?}` with every slot given (`""` leaves it empty); `broll` is `null`
  or `{src, in, out, fit, ledger_id, place?}` with `out - in == end_f - start_f`; `transition` as in transitions.md.
- **Sketches** (`sketches.state.json`, `sketches-selection.json` on Send): `schema` 1, `reel`, `rough`,
  `directions` (`{id, name, why, frames, note}`), `pick`, `sketches` (`{id, beat, title, media, note}`), `note`,
  `sent_at`, `locked_at`, optional `scenes: {<beat id>: <scene>}`. Paths are relative to the reel folder.
