# Changelog — doomsday-theme-pack

All notable changes to this plugin. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 0.1.4 — 2026-12-14

### Added

- Five animated versions of painted keepers, each traced as one layer so it can move: Wolverine + Deadpool (`sw-wd-live`), Thor (`sw-thor-live`), Scarlet Witch (`sw-wanda-live`), Doctor Doom (`sw-doom-live`) and Loki (`sw-loki-live`). Their magic throbs (Thor's axe, Wanda's hands, Doom's orb, Loki's sphere; a glow behind Wolverine and Deadpool), embers rise, and lightning cracks the sky when a reply lands. They sit in the Animated section; the still versions stay.

### Changed

- The animated keepers' gallery cards use their still's picture.
- The theme-picker skill lists all 32 themes.

## 0.1.3 — 2026-12-14

### Changed

- The theme-picker skill lists the 27 themes the pack ships (ids like `sw-thor`, `ink-doom`), in the gallery's five sections, so every `/look` it suggests exists. The table is generated from the registry by `scripts/theme_table.py` (`--check` catches drift).
- The plugin has a display name, "Doomsday Theme Pack", and an icon (`assets/icon.png`, Doom with green magic) for plugin listings.
- README: install through Plugins > Add > Add marketplace > Add from a repository > Sync; asking Claude and the typed commands stay as alternatives. The pack works in Claude Desktop's Code tab only, not Cowork.

## 0.1.2 — 2026-12-14

### Added

- 22 full-detail painted themes, sorted in the gallery by style: Stillwood silhouette (14), ink wash (4), noir (2) and colored pencil (2). Each is 8 stacked layers of detail, so faces, armor and smoke keep far more detail than one layer can hold. They hold still: Desktop only plays motion when a backdrop is a single layer.
- An animated Cyclops: his ruby pillar breathes and red sky lightning strikes when a reply lands.
- An **Animated** section in the gallery for the themes that move.

### Changed

- The painted themes' art ships as plain files in `art/`, read by the plugin only when that theme is drawn. A plugin's code may total 8 MiB, and the new art alone is about 11 MB.
- New gallery thumbnails for the painted themes.

### Removed

- 14 older themes: Doom: Sorcery, Battlement, Storm and Witches, Captain America, Thor, Black Panther, Loki, Thunderbolts, Fantastic Four, Mutants, Spider-Man, Wolverine + Deadpool and Everyone. Painted versions of most of them are in the new set. Green Magic, Doom: Mask Noir, Scarlet Witch and Hulk stay as animated themes. A saved pick of a removed theme opens Green Magic.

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
