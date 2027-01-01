# The Sound Board

A board for the sound of a picture-locked reel, "play it all": Claude has already picked every sound, the user
plays the reel once, swaps only what bugs them, and one press sends it back as one file. A sound is in unless the
user takes it out. Sound placement is an ear judgment, so the picture and the sounds go in front of the person who
decides; everything finer waits under More options.

## Contents
- Setting it up
- What the user gets
- Things that matter
- Matching effect levels
- Old patterns

## Setting it up

`new_board.py --reel <reel>` (see SKILL.md for the full command) copies the workspace sound library into the
reel folder (`sfx/`, `beds/`), probes every sound, computes the waveforms, and writes `config.json`,
`waveforms.json` and `sfx_measured.json` into `<paths.videos>/<reel>/` (the waveforms come from
`scripts/make_waveforms.py`, which `new_board.py` calls). The board page itself is
`boards/sound-board/index.html`; it loads those files from `/videos/<reel>/<file>`. Open it at
`/editor/sound-board/?reel=<reel>` on the editor's board server. The user opens it inside the hub (board-server.md step 3); this address is the board's own page.

- `--cues cues.json` seeds proposed cues, a list of `{id, beat, short, why, time, candidates:[...]}`. Leave it
  out for an empty board the user fills.
- `--stops stops.json` seeds proposed music stops, `[{start_s, end_s, label}]`.
- `--bed <file>` presets a music bed (with explicit fade-in and fade-out).
- When the cut was transcribed (`work/cut/tx-cut.json`), the speech stretches go in `speech_spans`, so the board can
  tip when the closer doesn't land in silence.

## What the user gets

- **Play it once,** then one row per sound: play it, its plain name, what it lands on, Swap. Quick sounds of one kind
  close together (three pops on a list) are one row that opens; swapping it swaps all of them.
- **Swap:** Claude's suggestions first, each with a play button, then **No sound here** and **See all sounds**.
- **Keep them all, send** stays at the bottom of the list (**Send** once a sound is out); inside a sub-page the button is **Done**. **Go one by one** asks Keep or Swap for each sound.
- **Fine-tune one sound:** louder or quieter, earlier or later, where the user paused, shorter, fade out, copy,
  remove, with the sound line, the voice wave and the exact numbers. Keyboard shortcuts work on every screen.
- **Add a sound here:** pause on a moment that needs something; it opens on the list of sounds.
- **Music:** drag the track's waveform to slide which part of the track plays, set entry and exit, fade in and out.
- **Plain names:** a `name` on a file's row in `editor/sound/library-index.json` wins; the starter pack has built-in
  names; anything else is named from its file name.
- **Music:** one line per track (hear its strongest part, title, mood, length, origin, Use); "Add a free track" /
  "Use my own track" set `music_request` so Claude walks the user through it after Send. Level is the music vs
  the voice (-18 suggested). "Make room for your voice" starts on at strength 0.8; its slider (0.25-1) appears
  while it is on. It lowers only the music's voice bands and lets them return through pauses. The preview
  follows the same voice curves when available. The dip under voice (4-12 dB, default 6) remains the fallback,
  and an own track needs the "I have the rights" tick.
- **Add a stop where I paused:** a music stop, with cut-at and back-at times. The music fades out to silence by the
  cut, fades back in from the return (defaults 0.3 s and 0.5 s) and keeps running underneath, so it comes back
  mid-phrase.
- **Per cue end:** a length (hard cut) and a hard-cut or fade-out choice: a click should stop dead, a riser
  should breathe out.
- **Sounds feel late or early?** If every hit feels late by the same amount, that is the computer, not the spotting. Nudge until
  they sit right, then judge.
- Decisions survive a reload. Send writes `sound-selection.json` with `unmarked: "kept"`: `cues` holds every sound
  not taken out, `rejected` the ones that were, `undecided` is empty. A save or Send without `unmarked` is from an
  older board, where an unmarked sound was left out: it opens and mixes that way. An older save with nothing marked and nothing ever sent
  opens with every sound on.
- A sound is known by the moment in the recording it lands on, so a re-cut or rebuild keeps what was chosen, whatever
  the new words or numbers. A sound whose words were cut waits, switched off, and comes back with them. A line swapped to another take keeps
  its choices; another saying of the same words starts fresh. If the board's
  own save is gone, the last Send restores it.
- Send saves `bed.carve` as `{on, strength}`. Old selections without that key keep their original dip and
  re-bake unchanged. No voice, no usable bands, or a failed carve uses the dip and says so. Resolve receives
  the simpler dip as volume keyframes and a note that the voice carve is applied only in our render.
- **Put the music on the beat** (beat-sync, off by default): a checkbox on the Music screen, greyed out with "no steady beat found in this track"
  when the bed's `grid` is null. On, the track start (`offset_s`) snaps to its nearest beat whenever it changes,
  faint beat ticks show on the cue strip, and "Move sounds onto the beat" moves only the cues within
  `min(period/8, 80 ms)` of a beat onto it. Turning it off moves nothing back. Send carries `bed.beat_sync`.
- **Lengths:** a cue's `len` counts from the file start and is never cut before the hit lands; `start_on_mark` cues
  start their file on the marker. A length from the cue file ends in a 0.12 s fade.
- **Levels:** every automatic effect level holds its peak at least 10 dB under the voice's peak; a level set by hand wins.
- **Voice:** the board plays the cut's own voice, copied at setup. After a recut it says so and won't play or send:
  rebuild it with `new_board.py`.
- **Missing sounds:** the board says how many won't play and gives the user the words "put the missing sounds back for
  <reel>". Verify the library (SKILL.md step 1), save the `cues` list from the reel's `config.json` to a file and run
  `new_board.py` with it: the library is copied into the reel again and their choices stay.
- **Peak offsets:** a sound with `peak_s` in its library row starts `peak_s` early, in the preview, the loop and
  the bake, so its hit lands on the marker; every sent cue carries `peak_s` (0 when unknown). Speech never moves.

## Things that matter

- **Levels start at a clean peak.** Each candidate's raw default brings its measured peak to about -1 dBFS;
  kept picks then use the loudness matching below. A file peaking under -6 dBFS is flagged as a quiet master: mixing can't rescue
  it, it needs a louder copy first.
- **Nothing is trusted from a table.** Durations and peaks are probed, because library notes go stale and
  libraries are not level matched.
- **Propose only what should ship.** Every proposed sound is on, and one press sends them all.
- The board never touches the sound output itself. `sound-selection.json` is the ruling, and `mix.py` takes it
  from there.

## Matching effect levels

- **Match how loud the sounds are** is on by default. Kept, measurable effects share a target: the median of each
  effect's maximum momentary loudness plus its sent gain. Measurement adds one second of silence so short hits register.
- Hand-set gain wins. Slider, Louder/Quieter or keyboard +/- marks it as yours; Back to the matched loudness clears that mark;
  changing the file keeps it. Hand-set picks still count toward the target.
- Automatic gains aim for that target, capped so the effect's peak stays 10 dB under the voice's peak (and
  never above -1 dBFS). The board's **held under your voice** means that cap held it down. An unknown source peak supplies no cap.
- The mix check never asks to raise an effect already at that level: present is enough, and the user's ear decides.
- Matching off keeps sent gains; a default (not hand-set) level is still held under the voice. Effects too quiet to measure keep their sent gain, are marked skipped,
  and do not contribute to the target; this does not mean the mix check calls them silent.
- The board's numbers are a preview; bake's `sound/levels.json` records the gains actually used.
- If the mix check flags a silent effect, tell the user that sound makes no noise and ask them to pick
  another file for that moment on the Sound Board.

## Old patterns

- Old library rows without loudness measurements keep their sent preview gain on the board; bake measures
  those files, so its target may differ.
- Old Sends without a hand-set mark count as hand-set when gain differs from the -1 dBFS peak default
  by more than 0.05 dB, when the source peak is known.
