# Changelog — doomsday-theme-pack

All notable changes to this plugin. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 0.1.1 — 2026-12-12

### Fixed

- The Theme Gallery countdown no longer freezes. In 0.1.0 the clock picture animated its own digits, and Desktop pauses that animation while the window is hidden or minimized, then resumes it from where it stopped: the clock sat still and then ran behind by however long the window was away (3 h 41 min in a test), and it could take 30 seconds to start at all. The clock is now a still picture that the plugin redraws just after each whole second while the gallery is open, from its own timer, so it always shows the right time. Closing the gallery stops the timer.

## 0.1.0 — 2026-12-11

### Added

- First release: 18 animated themes (Green Magic, the original Doom, by default; five more Doom themes; Captain America, Thor, Black Panther, Loki, Thunderbolts, Fantastic Four, Mutants, Scarlet Witch, Spider-Man, Wolverine + Deadpool, Everyone and Hulk). Every scene is under Claude Desktop's 119,000-character safe line, and each theme has been checked live in Desktop.
- The band above the message box: the Avengers: Doomsday logo over animated green magic flames, kept last in the stack so the flames always sit on the box's top edge. Click the logo to open the Theme Gallery.
- The Theme Gallery panel: a live countdown to the US release (midnight Eastern, December 18, 2026) that sits at zero for the opening week and leaves on December 25; **Surprise me**; a switch to hide or show the band; every theme as a framed preview card under DOOM and HEROES, the one that's on glowing green.
- `/look <id>` switches by name; `/look` on its own opens the gallery and says which theme is on. If another plugin already owns `/look`, the pack still loads and the gallery still works.
- `theme-picker` skill: matches what the person asks for to a theme, points them to its gallery card and gives the `/look` line, lists all 18, and walks a theme, band or gallery that doesn't show.
