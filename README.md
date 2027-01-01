# revxl-marketplace

![REVXL - The AI Revenue XLerator](docs/demos/marketplace-banner.png)

> A curated catalog of Claude superengines from [REVXL](https://engineforimpact.com). Opinionated, multi-skill plugins built for real coaching businesses.

[![Validate Plugins](https://github.com/joeoliveimpact/revxl-marketplace/actions/workflows/validate-plugins.yml/badge.svg)](https://github.com/joeoliveimpact/revxl-marketplace/actions/workflows/validate-plugins.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

---

## What's a "superengine"?

A **superengine** is a multi-skill plugin built around a single domain. One install gives you all the skills, agents, and patterns you need to operate that domain end-to-end. No piecing together loose skills, no figuring out the right combinations.

Each superengine is opinionated about audience, tone, and workflow, so it works out of the box without configuration.

> **Moved:** `plugin-doctor` (fixes stalled plugin updates) lives in its own repo: [joeoliveimpact/plugin-doctor](https://github.com/joeoliveimpact/plugin-doctor).

---

## The catalog

24 plugins. Versions are current as of catalog `0.1.139`.

### 📣 Marketing & Content

| Plugin | Version | What it does |
|---|---|---|
| [email-sequence-superengine](plugins/email-sequence-superengine/) | 0.3.1 | Email nurture engine for high-ticket coaches. 8 sequence generators (pre-call, launch, warm, no-show, follow-up, winback, onboarding) in your voice, with story banks and GHL push. 13 skills. |
| [meta-ads-superengine](plugins/meta-ads-superengine/) | 0.4.0 | Full Meta-ads coaching journey: strategy, breakeven math, creative, launch runbook, daily ops, competitor pulse. 27 skills. **Proprietary license.** |
| [carousel-superengine](plugins/carousel-superengine/) | 0.6.0 | Voice-matched IG/LinkedIn carousel engine: create, render to finished slides, review, save looks or build a kit of reusable layouts, teardown competitor decks. 10 skills. |
| [stories-superengine](plugins/stories-superengine/) | 0.1.0 | Instagram + Facebook Stories: lead-magnet story sets that end on a reply keyword, your own words split into frames, quote cards. Frames in Instagram's native text look with a render check that blocks clipped text; scheduled through Metricool (or Instagram directly) only after your go. 6 skills. |
| [shortform-superengine](plugins/shortform-superengine/) | 0.6.4 | Short-form reel engine with one front door and no dead ends: a competitor analysis and 10-section roadmap, a weekly content plan from four sources, craft-screened reel scripts in your voice, and a weekly competitor pulse. The Content Goldmine pulls your competitors' best-performing reels and their comments into a private dashboard on claude.ai. **16 skills.** |
| [editor-superengine](plugins/editor-superengine/) | 0.2.6 | Raw talking-head recording to a finished reel, in seven steps from one hub. It installs and checks its own tools, checks the camera and mic before recording, and cuts on the Cut Board and Tweak Board. Then every line is planned as a picture on their own footage to keep, change or drop, with captions, scenes, B-roll, colour, sound and music, a cover, trial reels, and an editable timeline for Resolve. Saved styles carry a client's look from reel to reel, and a style can be decoded from a reel they like. 15 skills. |
| [lead-magnet-superengine](plugins/lead-magnet-superengine/) | 0.2.0 | Builds lead magnets three ways: from scratch, from a source, from your existing content. 6 skills + 1 agent. |
| [profile-optimization-superengine](plugins/profile-optimization-superengine/) | 0.2.0 | Social-profile optimization (bio, pinned content, CTA structure) for coach acquisition. 6 skills. |
| [focus-group-superengine](plugins/focus-group-superengine/) | 0.1.1 | Synthetic persona-swarm testing for marketing assets before you publish them. 2 skills. |
| [socialcrawl-superengine](plugins/socialcrawl-superengine/) | 0.5.3 | Deep social research on the SocialCrawl API: 837 endpoints across 95 platform namespaces with exact per-call credits, guided research plays, and priced big-gun one-shots. Paid calls are priced up front and counted against a silent session limit; the few it can't price up front are counted at 0 and refused once the limit is reached. Bring your own key. 3 skills. |
| [higgsfield-superengine](plugins/higgsfield-superengine/) | 0.1.6 | Higgsfield image and video generation just by talking to Claude, on your own Higgsfield API key. Every paid job is priced first and held to a spend cap. Prompting best practices built in, plus guided flows for static ads, UGC video ads, product shots and thumbnails. 8 skills. Windows and Mac. |

### 🤝 Sales & Client Ops

| Plugin | Version | What it does |
|---|---|---|
| [sales-call-blueprint-superengine](plugins/sales-call-blueprint-superengine/) | 0.1.2 | Turns pre-call DM threads and transcripts into customized sales-call blueprints (triage or strategy). 5 skills + 1 agent. |
| [ghl-coach-superengine](plugins/ghl-coach-superengine/) | 0.1.1 | Done-with-you GoHighLevel toolkit: MCP install, tags, pipelines, automations, coach-assistant agent. 8 skills + 2 agents. Requires [GoHighLevel-MCP](https://github.com/mastanley13/GoHighLevel-MCP). |
| [gokollab-community-superengine](plugins/gokollab-community-superengine/) | 0.1.4 | Community-management engine: member onboarding, 1-on-1 call history, Fathom-powered deep posts. 6 skills. |
| [offer-architect](plugins/offer-architect/) | 0.3.1 | Build market-validated offers Hormozi-style: intake, market research, value stack, pricing matrix, launch gate audit. 10 skills + 1 agent. |
| [booking-bandit](plugins/booking-bandit/) | 0.0.1 | Drafts Instagram DM replies in your own voice so more conversations turn into booked calls. Skeleton release: catalog entry and plugin structure only, no drafting logic yet. 1 placeholder skill. |

### ⚙️ Productivity & Meta

| Plugin | Version | What it does |
|---|---|---|
| [promptception](plugins/promptception/) | 0.3.3 | Prompts that write prompts: brain-dump in, expert prompt out. Orchestrator Mode (tiered subagent crew + premortem), builders for `/goal`, `/loop`, `/schedule`, plus `/plan-builder` for jobs too big for one prompt. 7 skills + 5 agents. |
| [workspace-superengine](plugins/workspace-superengine/) | 0.17.0 | Workspace lifecycle: scaffold, session-start, session-closeout, checkpointing, cleanup. Plus `/update-everything`, the one command that updates every plugin, marketplace, and skill layer at once, and `revxl-vault-search`, the one way RevXL plugins reach the RevXL Vault, and `session-cold-takeover`, which carries the work of idle sessions forward from their transcripts on disk without waking them. Suggests memories, rules and skills as you work, for you to approve with one press. Stops Claude from forgetting where you left off. 18 skills + 5 agents. |
| [notebooklm-superengine](plugins/notebooklm-superengine/) | 0.5.3 | Drive NotebookLM from Claude: build notebooks, curate sources, ask, studio outputs. 8 skills. |
| [doomsday-theme-pack](plugins/doomsday-theme-pack/) | 0.1.4 | Thirty-two Claude Desktop themes from the Doomsday universe: 22 full-detail painted scenes (Stillwood silhouette, ink wash, noir, colored pencil) and 10 animated ones (Green Magic, Doom: Mask Noir, Scarlet Witch, Hulk, Cyclops, plus moving Wolverine + Deadpool, Thor, Scarlet Witch, Doctor Doom and Loki), a Theme Gallery and a live countdown to the December 18 release. |
| [course-crawler](plugins/course-crawler/) | 0.7.1 | Capture online course content into structured, searchable local knowledge. 5 skills. |
| [duet-setup](plugins/duet-setup/) | 0.5.3 | Sets up Claude Duet from its main chat: a coordinator you name, channels that each do one kind of work with their own instructions and Rule cards, one routing map, a task tracker, and an optional link to Claude Code. 1 skill. |
| [clawyer-superengine](plugins/clawyer-superengine/) | 0.1.3 | Runs a self-represented legal matter like a small law firm, in your own folder: setup that asks five plain questions and installs what your computer is missing, matter and evidence intake, a check of every cited court case against a free public database, a 15-reviewer council for court orders, filings and anything you are asked to sign, a verification gate, and a premortem before anything goes out. Family, tax, and business or money disputes in any US state; built-in doctrine is Mississippi family law, labelled as an example for any other state or kind of case. Built on pro-se-firm v1.7.0 by Mic H. (MIT). Not a lawyer and not legal advice. 9 skills, 19 agents. |
| [fewzhun-superengine](plugins/fewzhun-superengine/) | 0.2.4 | A notes brain for a business and its AI agents, on your own computer or your own server: Claude builds notes on any topic from what you give it, you approve each one in the chat, in Telegram or by merging a GitHub pull request, and approved notes become what your agents search and the rule files they follow, with offline search by meaning and keyword at no token cost, and an optional map of how the notes connect, shown as an offline page you can search, filter and read. 6 skills. |

---

## Install

Pick the plugins you want. Skip what you don't.

### Claude Desktop (the chat app)

1. Open Claude Desktop
2. Click **Customize** in the left sidebar
3. Click **Skills** → **+** next to *"Personal plugins"*
4. Paste this GitHub path:
   ```
   joeoliveimpact/revxl-marketplace
   ```
5. Click **Sync**, then **Install** on the plugins you want

### Claude Code (developer tool)

```
/plugin marketplace add joeoliveimpact/revxl-marketplace
/plugin install <plugin-name>@revxl-marketplace
```

Or edit `~/.claude/settings.json` directly. See [docs/install-troubleshooting.md](docs/install-troubleshooting.md).

---

## Updates (read this, it is not automatic by default)

Three facts that save you a support message:

1. **Auto-update is OFF by default** for third-party marketplaces like this one. Turn it on once: `/plugin` → **Marketplaces** → `revxl-marketplace` → **Enable auto-update**. Without it, you update manually:
   ```
   /plugin marketplace update revxl-marketplace
   /plugin update <plugin-name>@revxl-marketplace
   ```
2. **Claude Desktop caches the catalog in memory.** After an update, fully quit the app (system tray → Quit, not just closing the window) and relaunch. Otherwise you keep seeing the old version even though the new one is on disk.
3. **Still stuck on an old version?** That's a known pinning stall. Install [plugin-doctor](https://github.com/joeoliveimpact/plugin-doctor) and run `/plugin-doctor`. It diagnoses and fixes it.

New versions ship by version-number bump. If your installed version matches the [catalog](#the-catalog) above, you're current.

---

## Repository structure

```
revxl-marketplace/
├── .claude-plugin/
│   └── marketplace.json          ← the catalog (single source of truth for what's published)
├── .github/workflows/
│   └── validate-plugins.yml      ← CI: validates structure + catalog on every push
├── plugins/
│   └── <plugin-name>/            ← each plugin fully self-contained
│       ├── .claude-plugin/plugin.json
│       ├── skills/  agents/  hooks/
│       └── README.md  CHANGELOG.md  LICENSE
├── docs/                         ← architecture, conventions, troubleshooting
├── scripts/validate.py           ← local CI mirror (run before pushing)
├── README.md  CHANGELOG.md  CONTRIBUTING.md  LICENSE
```

A `plugins/` folder that is **not** in `marketplace.json` is work-in-progress and not installable. The catalog decides what's published.

---

## For developers

- [docs/architecture.md](docs/architecture.md) — how the marketplace is structured and why
- [docs/plugin-conventions.md](docs/plugin-conventions.md) — naming, frontmatter, tone rules
- [docs/creating-plugins.md](docs/creating-plugins.md) — contributor guide
- [CONTRIBUTING.md](CONTRIBUTING.md) — PR process; **every release PR must update this README's catalog table and the root CHANGELOG** (CI enforces catalog/README parity)

---

## License

The marketplace repo is MIT ([LICENSE](LICENSE)). Each plugin carries its **own** license: all MIT except `meta-ads-superengine` (proprietary; view-only source).

## Author

[Joe Olive](mailto:joe@engineforimpact.com) — [REVXL](https://engineforimpact.com)

## Issues / Requests

[Open a GitHub issue](https://github.com/joeoliveimpact/revxl-marketplace/issues) — bug reports, feature requests, "this should also do X" all welcome.
