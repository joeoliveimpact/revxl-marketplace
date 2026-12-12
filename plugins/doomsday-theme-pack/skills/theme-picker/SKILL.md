---
name: theme-picker
description: Helps the user pick one of the Doomsday theme pack's 18 animated Claude Desktop themes, points them to its card in the Theme Gallery (or the exact /look line), and fixes a theme, the logo band or the gallery that does not show. Use when the user asks to change, switch or list their Claude theme or background, names a hero or Doom theme, asks about the countdown or the logo above the message box, or says the theme, gallery or /look is not working.
---

# Theme Picker

The person switches themes themselves: Claude can't click the gallery or send a slash command for them. So the job is to tell them exactly where to click: the Avengers: Doomsday logo above the message box opens the Theme Gallery, and each theme there is a card. The `/look <id>` line is the typed alternative.

## Rules for every run

1. **Name the card, then the line.** Say which card to click, using the name in the table below, and add the typed line, for example `/look thor`, in its own code span. Copy the id exactly: a wrong id only gets back "No theme called…".
2. **Never edit the plugin's files** to change a theme. The scenes are generated and size-checked; a hand edit can stop Desktop drawing them with no error.

## The themes

| Id | Theme | Look |
|---|---|---|
| `green-magic` | Green Magic (default) | the original Doom: hand-built green sorcery |
| `doom-mask-noir` | Doom: Mask Noir | the hooded iron mask up close, comic noir |
| `doom-sorcery` | Doom: Sorcery | green lightning from both fists |
| `doom-battlement` | Doom: Battlement | on a ruined battlement over a burning city, dark oil |
| `doom-storm` | Doom: Storm | striding through rain under a green bolt, woodcut |
| `doom-witches` | Doom: Witches | with four masked witches in a green-glass hall |
| `captain-america` | Captain America | Steve with shield and hammer, Sam flying, rust dusk |
| `thor` | Thor | Stormbreaker and lightning, storm navy |
| `black-panther` | Black Panther | violet claws and energy |
| `loki` | Loki | horned gold helmet, green magic |
| `thunderbolts` | Thunderbolts | the team in charcoal and gold |
| `fantastic-four` | Fantastic Four | the four in ember orange |
| `mutants` | Mutants | the seven in plum and magenta |
| `scarlet-witch` | Scarlet Witch | crown and crimson magic |
| `spider-man` | Spider-Man | rooftop, spider-sense lines |
| `wolverine-deadpool` | Wolverine + Deadpool | claws and katana in an amber dust storm |
| `everyone` | Everyone | the big battle against Doom |
| `hulk` | Hulk | the giant silhouette |

## Switching

Match what the user asked for to one row and point them to its card (and its line). If they asked what themes they have, show the whole table, or send them to the gallery, where the themes are cards under DOOM and HEROES. If they named nothing ("surprise me", "something dark"), offer two or three rows that fit, or point them to the gallery's **🎲 Surprise me** button. The switch is instant and remembered for new sessions. `/look` on its own opens the gallery and says which theme is on.

The gallery's header counts down to the US release: midnight Eastern on December 18, 2026, which is 05:00 UTC (9 PM Pacific on the 17th; give the person their own local time if you know it). It sits at zero for the opening week and leaves the panel on December 25. **Hide the band** / **Show the band** in the gallery turns the logo and flames above the message box off and on.

## When a theme doesn't show

First ask which theme they picked and what they see. Then give one fix at a time, in this order, and stop at the first that works:

1. **Just installed or switched on?** The pack loads when a session starts; ask them to open a new one. After that, `/look` switches instantly with no new session.
2. **Plugin on, dark mode.** In Claude Desktop's plugin list, doomsday-theme-pack must be switched on, and the themes are built for dark mode.
3. **Another theme plugin.** Desktop draws one theme; if another theme plugin is on, the last one to load wins. Ask them to switch the other off.
4. **A "Desktop won't paint this theme" message.** That one theme failed to paint; point them to another card, and ask them to tell Joe (joe@engineforimpact.com) which one.
5. **No logo above the message box.** They may have hidden it: ask them to send `/look` on its own, which opens the gallery, and click **Show the band**. If `/look` doesn't exist either, go to 6.
6. **No logo and no `/look`.** The plugin didn't load: switch it off and on again, then open a new session. A status line saying `/look` belongs to another plugin means only the command is taken: `/look` lines won't work there, so point them to the gallery card instead.
7. **Still nothing.** Ask them to email Joe at joe@engineforimpact.com with the theme and what they see (blank background, old colors, no logo, or no gallery).
