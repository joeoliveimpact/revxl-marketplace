# Design loop: comps, ladders and rulings

Use it to design or iterate a visual (the hook, an opening look, a
treatment) before anything is rendered for real. `<editor python>` is the editor's own
Python, as in SKILL.md's Ground rules.

Two laws above
everything: **the reviewer (the user) rules from frames, never prose** · **iteration is parametric,
not conversational.**

Before the first comp, read
`${CLAUDE_PLUGIN_ROOT}/skills/_shared/references/house-rules.md` (rule 4: load the
governing docs first, and show divergent directions before one finished thing).

## The loop

1. **Directions first, divergent in APPROACH.** 2–4 directions per open decision, low-fi,
   over the REAL plates (never a proxy — check plate resolution before comping; a 2x
   upscale is a picture judgment on a proxy). Nothing that is the dictionary
   illustration of its word. Each direction's label strip names its approach and tradeoff.
   The hook direction is also bound by
   `${CLAUDE_PLUGIN_ROOT}/skills/_shared/references/frame-zero-hook.md`: the complete
   visual text hook is readable at 0.000s, and only the secondary pieces may animate in.
2. **Build one CSS/param factory per element under iteration.** A hook treatment exposed
   as `hook_white_css(halo, lift, blur, alpha)` is the pattern: every craft variable is a
   parameter. First build may be an agent; **every subsequent tweak is a main-thread
   parameter change + re-render** — seconds, near-free.
3. **Tweaks ship as LADDERS, not single attempts.** Spread / blur / opacity / stroke:
   render 3–4 rungs plus ONE stacked comparison image (crop to the element region) so the
   reviewer judges the whole axis in a single look. Measure don't opine: the counter-flood
   % (accent colour remaining in letter bowls) is the lift-vs-glow discriminator; opacity
   in chained drop-shadows is NON-linear (−40% alpha bought −15pp, −20% bought −5.5pp).
4. **The reviewer's picks are rulings.** Number them, write them down the same turn, and cite
   them on every artboard label strip that implements them.
   Rulings come off rendered frames, never off a description:
   `${CLAUDE_PLUGIN_ROOT}/skills/_shared/references/preview-before-render.md`.

Done when the user's pick is a numbered ruling; a rejected ladder goes back to step 3.

## Measurement kit

- **Ink measured on rendered Ranges**, never block boxes.
- **SVG ink bbox measured, never the declared viewBox** (a viewBox correction applied to a
  different wordmark would clip it — verify which file a viewBox belongs to before using it).
- **SVG clips its own filter output** — `overflow:visible` on any svg carrying a
  drop-shadow, or the shadow slices at the letter edge.
- **Unmasked font control**: a loaded face must NOT measure the same width as its
  fallback; the renderer exits nonzero on a miss.
- **Prove the guard fails**: push a comp out of bounds on a throwaway copy and confirm
  the check reports it. Blur radii bigger than half a letter bowl (~10–15px wide at
  headline sizes) go INTO the letters, not around them.
- **Instagram safe zone:** everything that matters sits inside x 60-960, y 220-1470 on the
  1080x1920 frame, pictures and the face box included. Measure every comp and still before the
  user sees it:
  ```bash
  <editor python> "${CLAUDE_PLUGIN_ROOT}/skills/reel-canvas-build/scripts/ig-safe-zones.py" --page comp.html
  ```

  `--page` measures a real 1080x1920 page in Chrome: text, pictures and any `data-k="face"` box
  (it samples a timed page on its own; `--at 0,1.2` picks the seconds). Pictures running edge to edge are footage or background and pass;
  `data-bleed="why"` leaves an element out on purpose. For a sheet of SVG frames use `--svg comps.html`
  instead; there, mark the face box `data-k="face"`, and text is found by the colour constants at the
  top of the script, so set them to the comp's own colours. A run that finds nothing to measure fails.
  The finished reel's faces and cards are checked again by the quality check.

## Conventions

- Artboards 1080×1920 + a dark mono label strip BELOW the frame (direction letter,
  approach, timings, ruling numbers, what's INVENTED vs ruled vs [PROPOSED]).
- The approved script copy verbatim, always. UI mock content (thread questions,
  filenames) is allowed but labeled "UI CONTENT, not script" on the artboard.
- Comp animations = one infinite CSS keyframe timeline per element (cues as % of loop);
  JS class-toggle restarts silently fail in the Browser pane. Comps are mock-ups only: the
  final video never loops and never uses CSS keyframe animation, so a comp's timeline is
  never ported as-is. Rebuild the locked look as reel scenes in [Build motion](motion-build.md).
- Design comps show choreography, never the clock — a stamp lands on its word's onset
  and a pop fires on its onset; re-check both against the word list when rebuilding in Build motion.
- Word lists: consume by word number only, never segment number; skip empty-text tokens.

## Token discipline (the melt rules)

- Checker/audit passes only on spec-bearing steps (timing derivations, word lists,
  governing docs). A recolor gets a look, not a 120k audit.
- Kill a runaway agent as soon as its useful work has landed; salvage and finish main-thread.
- **One review surface** — a single canvas the reviewer comments on. Never mirror every
  iteration into a second copy.

The Sketches (Opening look) controls ship their library notice in `boards/sketches/LICENSE-tweakpane` and version record
in `boards/sketches/VERSION.json`; keep both with the board.
