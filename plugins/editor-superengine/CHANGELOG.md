# Changelog — editor-superengine

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.2.8] — 2027-01-01

### Changed
- **Captions are written to the 55-character cut, every time.** Instagram shows about 55 characters, then "… more". The caption
  writer now shows you exactly what people see before they tap, next to the whole line, and sends back a first line that ends too
  soon. It used to be a setting you had to turn on.
- **"Comment WORD" goes near the end of the caption.** The first line is kept for curiosity.

## [0.2.7] — 2027-01-01

### Fixed
- **The last word of a line is no longer cut off.** Three things were clipping it:
  - **Cuts** now leave room for the soft end of a word, and pauses stay as tight as before.
  - **Bluetooth speakers** dropped the end of the last word when a board stopped. Sound and picture still stop at once.
  - **Auphonic** thins soft endings when it cleans a voice. The real ones are put back from your recording. Results you already
    paid for are reused.

### Added
- **A check before the video is made**: if a cut would clip a word, the editor stops and says which one. If you like it short,
  say so and it goes ahead.

Already cutting a reel? A cut you approved stays exactly as you heard it. If a last word in it sounds cut off, just say so.
In a very noisy room, or on a computer without word timing, give the last words a quick listen.

## [0.2.6] — 2026-12-31

### Added
- **One hub, seven steps**: Record, Cut, Listen, Colour, What's on screen, Sound, Finish. The hub shows your one next
  thing, says whose turn it is, and opens the right board for it. Older reels stay out of the way, and you can mark a
  reel as posted or open it again.
- **What's on screen is a storyboard**: every line of your reel is drawn as a finished-looking picture on your own footage.
  Mark each one Keep, Change or Drop. Only the ones you want changed are drawn again.
- **New ways to show a line**: huge words behind your head, stamps, glowing words, hanging signs, photos one by one, a ring
  that points something out, split screens, review cards, phone demos, price tags and more. They go in front of you, behind
  you or full screen, over your own clips and photos, or an AI picture you said yes to.
- **Side panel**: a quick check of whose turn it is, with a preview, Play and Stop, and one Go button. It keeps up by itself.
- **The Sound Board tells you** when sounds are missing and when it is playing only your cut.

### Changed
- **Sound Board**: every sound starts switched on. Play the reel once, swap what bugs you, and one press sends it. Sounds have
  plain names, and the finer controls are under More options.
- **Suggested sounds** land on the moment a word or picture appears, and suit what is on screen.
- **Every board** has the same top and the same button at the bottom, in plain words. Each one says Your turn, Claude is
  working, or Done.
- **Your photos, one by one**: the first photo is there from the start of the line, so no blank cards wait on screen.
- **Colour**: coloured studio light on your skin is corrected the same way in every shot of a reel that has new backgrounds.

### Fixed
- **Your choices stay put**: a new cut keeps your marks and sounds with their words, a screen open in another window can't save
  over newer work, quick changes save in order, and a change made just before you leave a board is kept.
- **Old work is never passed off as new**: after a new cut the editor says which step to check, and it won't offer a final video
  or sound mix made from the old cut.
- **True to what you said**: a card never drops a "not" or an "up to", never invents a number, a price or stars, and shows a
  customer's words only when you gave them. AI pictures are kept away from prices, results and reviews.
- **The video matches the picture you approved**: same shape, same fit, same moment.
- **Cutout**: a shirt between the arms no longer goes see-through. Cutouts made before are made again.
- **AI pictures**: a light line along the edge of a generated picture stays off screen. This applies to pictures added from now
  on; your own pictures and videos are not cropped.
- **Private areas** you hide stay hidden when the clip is used inside a graphic, and a reel can't pull in files from outside its folder.
- **Disk space**: renders no longer leave a hidden copy behind each time.

## [0.2.5] — 2026-12-30

### Added
- **Colour in chat**: right after you sign off the cut, Claude shows one picture with up to four
  colour choices on your own footage, and one reply picks it. Choices look clearly different and
  keep skin natural on every recording. The Grade Board is still there when you ask for it.
- **NVIDIA graphics cards**: on Windows with a recent NVIDIA card, the cutout and the video export
  use it. Already set up? Say "check the editor's setup" once to turn it on (about a
  2 GB download). Every other computer works as before, and a card that fails hands the job to the
  processor.
- **Clear of Instagram's buttons**: the small face box moved inside the safe area, and Claude is
  warned when a card, a graphic or your face sits under a button.
- **Cutout check**: every cutout lists frames that may have a lost hand, a hole or a smudge.
- **Recording check**: it spots a camera that films slower than the file's frame rate.
- **Sounds you never want**: name them in your never-use list and they are not picked again.
- A safe way to see and clear the space that old renders take up.

### Changed
- **Order of steps**: cut, listen, colour, then what goes on screen, then sound.
- **Sound effects**: one for each real thing that happens on screen, ending with its animation and
  kept under your voice. No booms by default.
- **Boards**: panels on the Tweak, Sound and Grade boards can be resized, and boards that were open
  come back after a restart.
- **Cockpit and hub**: they keep up by themselves and agree with each other. The status line is gone.
- **Comment keyword**: saved for each reel, so one reel's word never lands on another.

### Fixed
- **Cutting**: a restarted line keeps words said only once, one-word lines are found, the last word
  is no longer clipped, and an ending you keep stays kept.
- **Tweak Board**: a mark never takes a word you did not mark, cuts no longer creep a little each
  round, and marks that would cut nothing or everything are explained in plain words.
- **Your finished work is safe**: a render, mix, cutout or colour match that fails or is cancelled
  leaves the last good one in place. An approved colour survives being asked about again.
- **After a re-cut**: a video, sound or word timing left from the cut before is refused, not used.
- **Sends**: a new Send always shows as waiting until Claude reads it, and finished ones stop
  showing as open.
- **Sound Board**: sounds play on the first press, each volume handle shows the level you hear, and
  sound from a preview no longer plays twice.
- **Voice clean-up** keeps the stretches you marked as deliberate sounds.
- Word timing no longer crashes on computers with an NVIDIA card.

## [0.2.4] — 2026-12-14

### Removed
- Two starter-pack sound effects, `count-tick.mp3` and `swish-hit-short.mp3`: they sounded bad and
  did not match their names. The library check now deletes them from any install that still has
  them (on setup and before every sound pass), so the Sound Board stops offering them. Their rows
  are gone from `LICENSES/SOUND-PACK-CREDITS.md`. The starter pack download is now
  `editor-sound-pack-v2.zip` (114 files, without them).

### Fixed
- **Starter pack updates**: when a newer pack arrives, a sound still exactly as the last pack
  left it is replaced. Before, every sound was saved a second time with a `-2` name. A sound
  the client changed is still kept, and the new one is saved beside it.

## [0.2.3] — 2026-11-17

### Added
- **Build motion**: motion scenes are built and checked in their own step, after the caption
  look and before the sound. A Motion review board shows every scene. Motion counts as done only
  when each scene is left as it is, or when you say the reel gets no graphics. A beat can use a
  scene written for its own reel, and one command places the scenes on the Beat Map.
- **Hide private details**: on the Beat Map, draw blur or solid black boxes over a B-roll clip,
  for the whole clip or for a time range. The boxes are applied on every render (preview,
  master, trial reels and the hand-off). If a box cannot be applied, the render stops rather
  than show the detail. Before the Beat Map Send, Claude asks whether any B-roll shows private
  details and never answers for you.
- **Stills as B-roll**: screenshots and images (PNG, JPG, WebP) can be placed as B-roll.
- **Sound-effect levels**: the sound pass evens out sound-effect loudness on its own ("Match
  effect levels" on the Sound Board, on by default). Levels you set by hand are kept, and an
  effect that could not be raised enough is marked. The mix check says why a cue was not heard.

### Changed
- **Frame rates**: scenes keep exact frames at every common frame rate (checked at 23.976, 24,
  25, 29.97, 30, 50 and 59.94), and the Motion review renders at the reel's own rate.
- **World scenes**: on a stack or split layout the face stays in its slot unless you pick
  "Graphics take the whole screen". The caption band is checked on every frame, and a crossing
  names its beat, time and words.
- **Sound Board**: it plays the newest preview made after the motion was approved, and says
  which file it plays.
- **Guides**: the skill guides and references match what the code does, with one owner for each
  rule. Placing scenes or picking the style no longer reopens the Beat Map Send.

### Fixed
- **Cut Board ad-libs**: the Cut Board lines up the locked script with what was actually said,
  ad-libs included, and a script fix replaces every match.
- **Hub on a new reel**: opening the hub on a new reel builds its rows itself. It never switches
  to another reel on its own or shows a raw 404.
- **Sound in the master**: the sound mix always lines up with the cut, so it reaches the master.
  Approving "Latest mix" approves the real preview, and a re-mix after your OK makes the master
  ask for a new preview.
- **Motion choice**: building motion clears an earlier "no motion graphics" choice, so new
  scenes always reach the Motion review.
- **Beat Map**: it shows Loading until it knows its state, and a reel scene on its own beat no
  longer stops the Send.

## [0.2.2] — 2026-11-11

### Added
- **Caption fonts**: the full Inter and Montserrat font families ship with the plugin (19 new
  font files). Caption looks use real heavy weights, and the doctor checks the bundled font
  files.
- **Full view**: a board opens in Full view inside the editor hub, with Back to hub and a step
  band, in place of a separate tab.

### Changed
- **Beat Map**: rebuilt as one beat at a time, with a small sketch of each layout, a timeline of
  the whole reel, and a flag on a beat Claude wants looked at.
- **Rebuilding a Beat Map** keeps the picks already made on beats whose words did not change,
  and names any it could not keep.

### Fixed
- **Word marks**: a mark stays on the word or words you marked. One marked word no longer grows
  into a whole sentence, and two marks in one sentence no longer stop the captions step.
- **Picture-match check**: it no longer blocks a correct cut from a recording that is not 30
  frames a second. It reports what it measured, says the cut video is older only when the file
  times show it, and reports any piece it could not compare.

## [0.2.1] — 2026-11-11

### Fixed
- **First cut, frame count**: the first-cut render now carries exactly the frames the cut list
  states. Footage recorded under 30 frames a second (23.976, 24 or 25) lost a frame at any speed,
  and a cut at 1.2x could lose one at any frame rate, so the render stopped on its own
  frame-count check. The scrubbing copy and a screen recording that follows the cut are fixed the
  same way.
- **First-time setup on Windows**: setup no longer stops at "Installing Python" when the install
  worked. It checks that the installed Python runs and carries on. Setup's failure messages now
  say what failed, in the tool's own words; "check the internet connection" appears only when a
  download failed.
- **Editor Cockpit and hub, Motion step**: a reel with no sketches file no longer shows Motion
  (and the Sketches board) as done. Motion is done when the sketches are locked, or when the sent
  Beat Map asks for no scene on any beat.

### Known limits
- A recording whose picture starts after its sound holds the first picture for that gap in the
  first cut; the sound stays in step.
- When an install script inside the HyperFrames install fails, setup's message gives the exit
  code and may leave out the script's own error line.

## [0.2.0] — 2026-11-08

### Added
- **`editor-doctor`**: installs the editor's tools itself (Python, Node, ffmpeg, Chrome headless
  shell, HyperFrames, the transcription and cutout models), all pinned by sha256 (HyperFrames by
  its npm lock hashes), checks them,
  and starts the editor hub and boards.
- **`recording-preflight`**: checks the camera and sound from a 10-second test clip before the
  client records.
- **Boards**: the Cut Board and Tweak Board (first cut), Beat Map and Sketches (on-screen plan
  and direction), the caption Look Picker, Grade Board, Sound Board, Cover Picker, the Trials
  board, and the editor hub that links them.
- **`reel-captions`**: burned-in captions with truthful word marks and a picked caption look.
- **`reel-broll`**: own or AI-generated B-roll as cutaways over Beat Map beats.
- **`reel-grade`**: measured colour options on one contact sheet; the client picks on the Grade
  Board; recordings matched to each other.
- **`reel-sound-pass`**: music, sound effects, voice clean-up (free, or Auphonic with a yes
  gate), mix and master. A starter sound pack is downloaded on first use from a pinned,
  sha256-checked file; its credits ship in `LICENSES/SOUND-PACK-CREDITS.md`.
- **`reel-cover`**: a cover frame with an optional short title, usable as frame zero.
- **`reel-trials`**: trial reels that each change exactly one opening, hook, camera field or look.
- **`pro-editor-handoff`**: an editable timeline for DaVinci Resolve Studio or another editor.
- **`style-decoder`**: decodes a reel's editing style into a saved style later edits follow.
- **`caption-writer`**: writes or audits the post caption under a finished reel.
- **`reel-teardown`**: tears down a posted reel and shows the same footage rebuilt.
- **Saved styles**: a client's look (edit, captions, colour, transitions) carried from reel to
  reel, with a default style and named styles.
- **Scenes**: 19 on-screen scenes (titles, lower thirds, lists, quotes, stat cards, end cards, a
  3D glass card), seven adapted from HyperFrames.
- **Several recordings**: cuts from two recordings, a separate mic synced to the camera, and
  Shorts cut from one long recording.
- **`LICENSES/NOTICE`** lists every copied or adapted file and every download the installer
  makes; GSAP's terms are in `runtime/gsap/GSAP-NOTICE`.

### Changed
- **`editor-start-here`** routes to all 15 skills.
- **`reel-first-cuts`** is driven from the Cut Board and Tweak Board.
- **`reel-canvas-build`** replaces `reel-motion-comps`: plan on the Beat Map, pick a direction
  on Sketches, design, then render.

## [0.1.0] — 2026-09-04

First release. The editing half of the short-form pipeline, split out so it can be
installed without the strategy and scripting engines.

### Added
- **`editor-start-here`** — the router. Pipeline order (first cuts, then picture lock,
  then motion comps), which skill answers which ask, when each shared reference
  applies, and the dependency check with the exact commands that verify ffmpeg,
  ffprobe, Python and faster-whisper.
- **`reel-first-cuts`** — raw recording to finished spoken cut in one build pass.
  Ten stages, three of which stop for a human ruling, plus the ear-driven correction
  loop. The governing rule is calibrate from the file, never ship a magic number.
- **`reel-motion-comps`** — the design-iteration loop for reel visuals: divergent
  directions over the real plates, one parameter factory per element, ladders instead
  of single attempts, and a measurement kit that has each caught a real defect.
- **Four shared references** under `skills/_shared/references/`:
  `house-rules.md` (duplicate before the first cut, fewest generations, never judge
  picture on a proxy, half-ass setup makes half-ass output), `frame-zero-hook.md`
  (the complete visual hook readable at 0.000s), `preview-before-render.md` (cheap
  previews approved before any render), and `design-prompt.md` (the art-director
  prompt for a design canvas).
- **Bundled scripts**, all invoked through `${CLAUDE_PLUGIN_ROOT}`:
  `reel-first-cuts/scripts/probe.py` (true frame rate, RMS envelope, per-file
  thresholds, duplicate-frame table), `gaps.py` (gap tightening in source
  coordinates, orphan guard), `render.py` (one filter graph from the raw, master and
  scrub), `silence_budget.py` (the aggregate silence gate),
  `transcribe_words.py` (word-timestamped transcript, VAD on, hard-fails on an empty
  word list), and `reel-motion-comps/scripts/ig-safe-zones.py` (Instagram UI reserve
  pre-check).

### Deliberately not shipped
- **Regression fixtures.** The fixture table and its runner keyed on one client's
  verbatim voice-over lines and their timecodes, so they cannot ship in a public
  plugin. The defect classes they guard are documented in
  `skills/reel-first-cuts/references/correction-loop.md` instead.
- **`reel-sound-pass`** — music, SFX spotting and mastering levels. Deferred to 0.2.
- **`design-canvas-review`** — the single review surface. Deferred to 0.2;
  `reel-motion-comps` names the requirement without depending on the skill.
- **The Design / Higgsfield / HyperFrames router** and **zoom suggestions** on the
  spoken cut. Both deferred to 0.2 rather than shipped half-built.
