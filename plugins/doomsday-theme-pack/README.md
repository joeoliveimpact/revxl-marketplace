# Doomsday Theme Pack for Claude Desktop

![Green Magic: Doom's green sorcery glows behind the chat, then lightning cracks in when Claude finishes a reply](assets/green-magic-hero.gif)

**Turn Claude into the Doomsday war room.** Thirty-two painted themes from the Doomsday universe live behind your chat: 22 full-detail scenes, plus 10 animated themes that breathe while Claude works and crack with lightning when a reply lands. Pick one with a click.

**Works in:** Claude Desktop's **Code** tab (Claude Code), in dark mode. It does not work in Cowork. The pack itself is free.

![The Doomsday Theme Pack: 22 painted themes in Stillwood, ink wash, noir and colored pencil, and the first 5 animated ones](assets/doomsday-themes.jpg)

## What you get

- **22 full-detail painted themes.** Doom, the Doom battle, Doom and the witches, Captain America and Sam Wilson, Thor, Loki, the Mutants, Cyclops, Scarlet Witch, Hulk, Spider-Man, Wolverine + Deadpool, Fantastic Four and Thunderbolts as Stillwood silhouettes, plus ink wash, noir and colored-pencil versions. Each is drawn in 8 layers of detail and holds still.
- **10 animated themes.** Green Magic, Doom: Mask Noir, Scarlet Witch, Hulk and Cyclops, plus moving versions of five painted keepers (Wolverine + Deadpool, Thor, Scarlet Witch, Doctor Doom and Loki), in their own Animated section.
- **The animated ones react to Claude.** Calm while you type, energy rising while Claude works, a burst of lightning when the answer is done.
- **Green magic on your message box.** A thin bar above the box, "the band", shows the Avengers: Doomsday logo over flames rising off the top of the box. Click the logo to open the Theme Gallery.
- **The Theme Gallery.** Every theme as a preview card. Click one and it switches instantly, or hit **🎲 Surprise me**.
- **A live countdown to Doomsday.** The gallery counts down to the US release, midnight Eastern on December 18, 2026, to the second. It holds at zero through the opening week, then steps aside.
- **Your pick sticks.** New sessions open in the theme you chose.

## Install (about a minute)

You need **Claude Desktop** with Claude Code, the app's **Code** tab.

1. In Claude Desktop, open **Plugins**, click **Add**, then **Add marketplace**.
2. Choose **Add from a repository**, paste `joeoliveimpact/revxl-marketplace`, and click **Sync**. (A plugin is an add-on for Claude; this one only changes how Claude looks.)
3. **Start a new session**: open a new chat in the Code tab.
4. **Send `/look`**: it opens the Theme Gallery. Click a theme and it switches right away. After that, the logo above the message box opens the gallery too.

Rather ask Claude? In a Code tab session, send: *Install the doomsday-theme-pack plugin from the GitHub marketplace joeoliveimpact/revxl-marketplace.* Say yes if it asks to run a command.

Prefer typing it yourself? Send these two lines in a Code tab session (or in Claude Code in a terminal):

```
/plugin marketplace add joeoliveimpact/revxl-marketplace
/plugin install doomsday-theme-pack@revxl-marketplace
```

## Using it

| To | Do this |
|---|---|
| Switch theme | Click the logo above the message box, then click a card |
| Get a random one | **🎲 Surprise me** in the gallery |
| Switch by name | Send `/look sw-thor` (names below) |
| Open the gallery | Click the logo, or send `/look` on its own |
| Hide the logo and flames | **Hide the band** in the gallery (send `/look` to get it back) |

<details>
<summary>All 32 names for <code>/look</code></summary>

| Theme | Send |
|---|---|
| The Battle | `/look sw-battle` |
| Doctor Doom | `/look sw-doom` |
| Doom and the Witches | `/look sw-witches` |
| Captain America | `/look sw-cap` |
| Thor | `/look sw-thor` |
| Loki | `/look sw-loki` |
| The Mutants | `/look sw-mutants` |
| Cyclops | `/look sw-cyclops` |
| Scarlet Witch | `/look sw-wanda` |
| Hulk | `/look sw-hulk` |
| Spider-Man | `/look sw-spidey` |
| Wolverine & Deadpool | `/look sw-wd` |
| Fantastic Four | `/look sw-ff` |
| Thunderbolts | `/look sw-thunderbolts` |
| Doom, Ink Wash | `/look ink-doom` |
| Hulk, Ink Wash | `/look ink-hulk` |
| Spider-Man, Ink Wash | `/look ink-spidey` |
| Scarlet Witch, Ink Wash | `/look ink-wanda` |
| Doom, Noir | `/look noir-doom` |
| Black Panther, Noir | `/look noir-panther` |
| Black Panther, Pencil | `/look pencil-panther` |
| Fantastic Four, Pencil | `/look pencil-ff` |
| Green Magic (the original Doom, default, animated) | `/look green-magic` |
| Doom: Mask Noir (animated) | `/look doom-mask-noir` |
| Scarlet Witch (animated) | `/look scarlet-witch` |
| Hulk (animated) | `/look hulk` |
| Cyclops (animated) | `/look cyclops` |
| Wolverine + Deadpool (animated) | `/look sw-wd-live` |
| Thor (animated) | `/look sw-thor-live` |
| Scarlet Witch, chaos magic (animated) | `/look sw-wanda-live` |
| Doctor Doom (animated) | `/look sw-doom-live` |
| Loki (animated) | `/look sw-loki-live` |

</details>

## Safe by design

It's a theme and nothing else. It sets Claude's colors, draws the backdrop, the band and the gallery, and adds `/look`. It reads only its own theme files. It **never reads your files, never goes online, never reads your settings or keys, and never runs commands**. Every scene, preview and logo ships inside the plugin. The only thing it remembers is your theme and whether the band is showing.

## How it was made

Every theme was painted as a single illustration, traced into layered vector art, and given its own motion: a slow glow, rising embers and a lightning finish. Each scene is kept small enough for Claude Desktop to draw it every time.

## If something doesn't show

- **Just installed?** Start a new session. Themes load when a session starts, and after that switching is instant.
- **No logo above the message box?** You may have hidden it. Send `/look` to open the gallery, then click **Show the band**.
- **Plain background?** Check the plugin is switched on in your plugin list, and that Claude is in dark mode.
- **Another theme showing up instead?** Claude Desktop draws one theme at a time, so if another theme plugin is on, the last one to load wins. Switch the other one off.
- **A "won't paint this theme" message?** Pick another theme, and email the one that failed to the address below.
- **A note that `/look` belongs to another plugin?** Another plugin already uses that command. Use the gallery instead: click the logo.
- **Still stuck?** Email joe@engineforimpact.com with the theme and what you see.

To remove it, ask Claude in a Code session: "uninstall the doomsday-theme-pack plugin".

## Credits

- **Logo:** the Avengers: Doomsday logo by [elijah1ofakind on DeviantArt](https://www.deviantart.com/elijah1ofakind).
- **Countdown:** styled after [avengerscountdown.com](https://avengerscountdown.com/) and synced to the same moment.
- **Built by** Joe Olive at Engine For Impact (REVXL), who builds Claude systems for small business owners. More plugins: [joeoliveimpact/revxl-marketplace](https://github.com/joeoliveimpact/revxl-marketplace).

See [CHANGELOG.md](CHANGELOG.md) for versions.
