# Doomsday Theme Pack for Claude Desktop

![Green Magic: Doom's green sorcery glows behind the chat, then lightning cracks in when Claude finishes a reply](assets/green-magic-hero.gif)

**Turn Claude into the Doomsday war room.** Eighteen illustrated, animated themes from the Doomsday universe live behind your chat. Each one breathes while Claude works and cracks with lightning in its own colors when a reply lands. Pick one with a click.

**Works in:** Claude Desktop's **Code** tab (Claude Code), in dark mode. The pack itself is free.

![All 18 themes in the Doomsday Theme Pack: six Doom themes and twelve heroes](assets/all-18-themes.jpg)

## What you get

- **18 animated themes.** Six of Doom (Green Magic, Mask Noir, Sorcery, Battlement, Storm, Witches) and twelve heroes and teams: Captain America, Thor, Black Panther, Loki, Thunderbolts, Fantastic Four, Mutants, Scarlet Witch, Spider-Man, Wolverine + Deadpool, Everyone (a 31-hero battle against Doom) and Hulk.
- **They react to Claude.** Calm while you type, energy rising while Claude works, a burst of lightning when the answer is done.
- **Green magic on your message box.** A thin bar above the box, "the band", shows the Avengers: Doomsday logo over flames rising off the top of the box. Click the logo to open the Theme Gallery.
- **The Theme Gallery.** Every theme as a preview card. Click one and it switches instantly, or hit **🎲 Surprise me**.
- **A live countdown to Doomsday.** The gallery counts down to the US release, midnight Eastern on December 18, 2026, to the second. It holds at zero through the opening week, then steps aside.
- **Your pick sticks.** New sessions open in the theme you chose.

## Install (about a minute)

You need **Claude Desktop** with Claude Code, the app's **Code** tab.

1. Open a session in the **Code** tab.
2. Paste this message and send it. (A plugin is an add-on for Claude; this one only changes how Claude looks.)
   > Install the doomsday-theme-pack plugin from the GitHub marketplace joeoliveimpact/revxl-marketplace.

   If Claude asks to run a command to install it, say yes.
3. When Claude says it's installed, **start a new session**: open a new chat in the Code tab. Green Magic appears behind the chat and the logo sits above the message box.
4. Click the logo and pick a theme.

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
| Switch by name | Send `/look thor` (names below) |
| Open the gallery | Click the logo, or send `/look` on its own |
| Hide the logo and flames | **Hide the band** in the gallery (send `/look` to get it back) |

<details>
<summary>All 18 names for <code>/look</code></summary>

| Theme | Send |
|---|---|
| Green Magic (the original Doom, default) | `/look green-magic` |
| Doom: Mask Noir | `/look doom-mask-noir` |
| Doom: Sorcery | `/look doom-sorcery` |
| Doom: Battlement | `/look doom-battlement` |
| Doom: Storm | `/look doom-storm` |
| Doom: Witches | `/look doom-witches` |
| Captain America (Steve + Sam) | `/look captain-america` |
| Thor | `/look thor` |
| Black Panther | `/look black-panther` |
| Loki | `/look loki` |
| Thunderbolts | `/look thunderbolts` |
| Fantastic Four | `/look fantastic-four` |
| Mutants | `/look mutants` |
| Scarlet Witch | `/look scarlet-witch` |
| Spider-Man | `/look spider-man` |
| Wolverine + Deadpool | `/look wolverine-deadpool` |
| Everyone (the big battle) | `/look everyone` |
| Hulk | `/look hulk` |

</details>

## Safe by design

It's a theme and nothing else. It sets Claude's colors, draws the backdrop, the band and the gallery, and adds `/look`. It **never reads your files, never goes online, never reads your settings or keys, and never runs commands**. Every scene, preview and logo is built into the plugin. The only thing it remembers is your theme and whether the band is showing.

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
