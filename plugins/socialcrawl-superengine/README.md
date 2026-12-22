# SocialCrawl Superengine

Deep social research engine on the [SocialCrawl](https://www.socialcrawl.dev/?ref=AQNU384G) API — the
full canon — **837 endpoints across 95 platform namespaces** — with exact per-call credit costs, plus guided
research plays that turn raw endpoints into finished research artifacts.

Runs standalone, and pairs with the RevXL format engines (shortform-superengine etc.):
when this plugin is installed, they detect it and offer its deep plays from inside their
own workflows. They never require it — their bundled lean core covers their day-to-day
calls.

## Skills

| Skill | What it does |
|-------|--------------|
| `socialcrawl` | The full API canon: key resolution, response envelope, credit gates, the priced transcript gate, cheat codes (a 1–5-credit URL dispatcher, batch stats billed per URL), and 95 generated platform references with **exact credits per endpoint**. |
| `research-plays` | Guided workflows: voice-of-customer mining, competitor ad-library recon, AI-visibility (GEO) audits, link-in-bio offer mapping, TikTok audience demographics, dev/tool radar — plus priced big-gun one-shots (creator vetting, lead discovery, share of voice, reputation reports). |
| `onboarding` | One-time setup: bring-your-own API key (guided signup if needed), a 1-credit verify, a plain-English credit-policy briefing, and the detection marker other engines look for. |

## Setup

You need two free programs: **Node.js**, which the credit guard runs on, and, on Windows, **Git for
Windows**. Not sure you have them? Setup checks, and Claude offers to install what's missing.

1. Install `socialcrawl-superengine` from either address: `joeoliveimpact/revxl-marketplace` (all the
   RevXL plugins) or `joeoliveimpact/socialcrawl-superengine`
   ([its own repository](https://github.com/joeoliveimpact/socialcrawl-superengine)).
   - **Claude Desktop:** click **Customize** in the left sidebar, then **Skills**, then **+** next to
     *"Personal plugins"*. Paste the address, click **Sync**, then **Install** on
     **socialcrawl-superengine**.
   - **Terminal,** from the RevXL marketplace:
     ```
     /plugin marketplace add joeoliveimpact/revxl-marketplace
     /plugin install socialcrawl-superengine@revxl-marketplace
     ```
     or from its own repository:
     ```
     /plugin marketplace add joeoliveimpact/socialcrawl-superengine
     /plugin install socialcrawl-superengine@socialcrawl-superengine
     ```
2. In Claude Code (the desktop app or a terminal), say **"set up socialcrawl"**. Bring your own
   SocialCrawl API key (accounts start with 100 free credits); the onboarding skill walks the signup if you don't have one.
3. Set your session limit: press **Limit** on the SocialCrawl band above the message box, pick a number,
   then press **Save** in the **Session credit limit** box. Until you do, the automatic limit applies. On a
   new 100-credit account that is 25 credits, and some single searches are counted above it. Every preset there is
   above a 100-credit balance, so type 100 in **Custom**, press **set**, then **Save**.
4. Done. Ask for data ("get @handle's reels") or outcomes ("what are people saying
   about X", "what ads is <competitor> running").

Your key, your data, your credits — nothing routes through anyone else's account.

## Updating from 0.4.x?

Your saved key, session limit and transcript setting stay. The band above the message box now waits: it
shows once a message names SocialCrawl or a SocialCrawl call runs. Say **"set up socialcrawl"** once, and
Claude explains the band and asks how you want bug reports handled; until you choose, it asks
before sending each one. The [CHANGELOG](CHANGELOG.md) lists what's new.

## Credit discipline (built in)

- Prices are stated before a run, and the option you pick is the go-ahead.
- A silent session limit, as the guard counts it. Before a paid call runs, the guard holds the
  highest price it can count for it (that hold is what the session counts for the call), and it never asks.
  Credits come back later: when SocialCrawl's free ledger shows a charge on that endpoint, made while a call
  to it was open and that call finished cleanly, the guard swaps the endpoint's finished holds for what was
  charged (see the limits below). Batch jobs and scrapes are counted from their items. Creating or resuming a monitor or listener is refused at a full session limit, and a running monitor bills every check later (its upstream cost plus 1, on its cadence), unseen. A transcript call is counted at one unit's price,
  so one that bills many units is counted low. A call that would take the session past the limit is denied, and so is any command carrying
  a SocialCrawl URL that isn't a plain `curl`, such as a loop, a script or a note. The limit is
  your own limit if you set one in SocialCrawl → Settings, else the smaller of 500 credits and 25% of your balance,
  else 500 when the balance can't be read; the same limit holds for every session, Desktop routine
  and `claude -p` run ([credit-guard.md](skills/_shared/references/credit-guard.md)).
- The one-shot Prism reports ("big guns", up to 243 credits a call (`prism/comment-leads`); a full AI-visibility audit up to 1,605)
  always get a balance check + named price — one call, never batched.
- Transcript endpoints work, and they are **priced and gated**: Claude quotes the per-unit
  price (3cr per YouTube video, elsewhere 10 per item, up to 59 (Instagram) / 64 (Facebook) with `include=segments`) and the
  cheaper route (YouTube captions at 1cr; elsewhere the media URL at 1–5cr plus free
  local transcription). Claude asks first and runs one only on your yes; Blocked makes the guard
  enforce it. In SocialCrawl → Settings you can
  block them: the guard then refuses the transcript calls it knows (the `*/transcript`
  endpoints, `POST youtube/transcripts`, `include=transcript` on any call such as
  `prism/video-intel`, `search/everywhere` with `include_transcripts`, `facebook/post` with
  `get_transcript`, and `prism/brief-check`). It catches the known spellings: a command with odd
  URL encoding is refused as not plain, and a spelling it doesn't know can get past the lock, where it
  is counted at that call's ordinary price, which can be lower than the transcript price. Until you save a choice they run, and are counted.
- **What it needs.** The credit guard needs Node.js. The band and the SocialCrawl pane are a mod, so they need Claude Code 2.1.286 or later with mods on (they are on by default). Without the mod the guard still holds every session to the automatic limit, or to a budget file already set, as it counts it (the calls it counts at 0 are refused once the limit is reached). The guard reads calls made in the Bash tool, which on Windows needs Git for Windows; a SocialCrawl call through PowerShell or the Monitor tool is denied.
- **What it covers.** The guard counts the SocialCrawl calls Claude makes as commands. A plugin script that calls SocialCrawl inside itself (shortform-superengine's Goldmine fetch, until shortform 0.7.0) isn't seen. The guard refuses Claude's own Bash, PowerShell, Monitor and file-tool changes to the budget and the guard's record files when a command or path names them; a glob, a `cd` into the folder followed by a bare file name, a path built at runtime, an 8.3 short name in a command, another spelling of `SC_REVXL_HOME`, a script Claude writes, a name spelled in a disguised shell form (ANSI-C quoting, brace expansion and the like), a link or junction to the folder, an MCP tool, or another plugin can still get past it. The same goes for Save: the guard refuses Claude running Save in any plain form; a deliberately disguised command is not caught. If the guard itself hits an error with you at the prompt, a command that mentions transcripts is refused, but any other call passes uncounted (Claude Code's own permission settings still apply); with nobody there, or in a routine, it is refused.
- **The mod.** With mods on, a band above the prompt shows this session's credits: what is left of your limit (or, before a limit is known, what has been counted so far) and Usage, what SocialCrawl's ledger shows was charged. Its buttons are **Limit** (opens Settings), **Open SocialCrawl** (hotkey d) and **Details**, which opens a strip with the session limit, calls, account balance, last call and what is still counted in full (**Compact** closes it). In **Auto** mode, the default, the band shows once a prompt names SocialCrawl or the session makes a SocialCrawl call; **Always on** shows it in every session and **Off** hides it. To change it later, type `/socialcrawl-band auto`, `/socialcrawl-band on` or `/socialcrawl-band off`. The pane has four tabs: Lookups, Suggested (a few picks from your brand notes, your last few prompts and this session's calls; after you first open it, each refresh is one small model call), Round-up (this session's calls) and Settings. Lookups sorts its priced one-click calls into eight groups:
  - **Social:** Pick a platform, then type a handle (@name) or a post link. These calls read public profiles, posts and comments. A call that asks for a region reads the box as a region code and uses US when it is empty.
  - **Search:** Type a search phrase, the same words you would type into a search engine.
  - **Prism:** Type a handle, a topic or a post link. Prism finds and sizes up creators across platforms; Find creators and Discover stop at the cap shown on their row.
  - **Web scraping:** Type the full link of one page (https://…). The call reads that page.
  - **Mentions:** Type a brand, product or category name to see who talks about it and how that changes over time.
  - **Tools:** Helper calls: type what the row's name asks for, such as a link, a handle or a company name.
  - **Combos:** A combo is a research package of one or more calls. Press Run; Claude asks for what it needs and shows the price first.
  - **More platforms:** Pick a platform, then type a handle or a link from it. Calls the pane can't price are listed for Claude to run.
  Settings holds the session credit limit (its own **Save** saves the limit and shows the result beside it), the transcript setting (**Blocked** or **Allowed**, with its own **Save**) and **Bug reports**: When something fails, this plugin can send a short report to Joe Olive at Engine For Impact, who built it (not to SocialCrawl). A report holds what you asked for, the command Claude ran and the error it gave, the skill and step that failed, a short summary, the time, the plugin and its version, and your name and RevXL client id if they are set. Keys in formats we recognize are removed before it is sent, but a name or folder path inside an error message is not. Your RevXL key is used to sign the report in, and is not part of the report. Claude is told to leave out your notes, contacts, private messages and file contents. Pick **Ask each time** (the default: you see every report before it goes, and choose Send or Skip), **Automatic** (reports go without asking, with the same scrub) or **Off** (nothing is sent; a copy stays on this computer). A press saves at once and shows Saved, or "Not saved. Press your choice again." if it didn't; **Reports sent** lists the newest reports. The status line shows your total balance, and a toast follows each counted call. The [CHANGELOG](CHANGELOG.md) has the full list.
- **When credits come back.** Credits the guard held for a call come back about two minutes after the call returns, at the earliest, and only once the ledger shows a charge on that endpoint this session: a call with no charge there (a cache hit, a free not-found answer, a transcript with no captions) keeps its hold until one appears. Until then the band can read high. A call that fails, is interrupted, runs in the background, or is piped or chained keeps its hold, and can count its hold and its charge together for the rest of the session. Nothing comes back without a key, or after three failed ledger reads in a row. Other spending on your account, on the same endpoint while a call is open, counts against the session, and a charge the vendor records more than about 2 minutes after its call returns can be counted late, or not at all.

## License

MIT — see [LICENSE](LICENSE).
