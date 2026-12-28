# The search ladder — cheap-first, once the platform is named

**No platform named? This ladder does not apply yet.** The places menu comes first: search everywhere, a
fitting combo, or one platform they pick ([socialcrawl skill](../../socialcrawl/SKILL.md#a-search-ask-places-first)).
Reddit is one platform on that menu, never the default.

## They named a platform to look on

Say the price, then make the one call. The ask is the go: no menu, no recency question.

- **The call** is `/v1/{platform}/search`, except: Instagram → `instagram/search/reels` (**1–129cr** a page; its
  `/search` finds account names, not posts) · Reddit → `reddit/omni-search` (**5–9cr**, comments included;
  `reddit/search` is posts only, 1cr a page, up to 73cr with `limit`, `include=media`, `include_body=`,
  `relevant_to=` and a paid `label=`) ·
  LinkedIn, X and Facebook → the posts searches in item 6. Snapchat and Truth Social have no search: say so
  and offer the places menu.
- **Several platforms named:** one search on each. Add the prices up and say the total first.
- **It won't fit what's left of the session limit** (the guard counts the top of the range): say so and use
  a search there that is counted lower (TikTok: `tiktok/search/top`, 1–11cr). None that fits → offer
  `search/everywhere` with `sources=<platform>` (20 per keyword per language, up to 480; counted the same),
  on the platforms it covers.
- **They asked what people say on TikTok, YouTube, X, Threads, Instagram or LinkedIn:** end with one line
  offering the Voice-of-Customer combo there, because the search finds posts, not the comments under them.
  On one platform it reads 3 posts: 23 to 55cr. Not on Reddit, whose search brings comments already.

**Not this rule**: a play they named (it runs, on that platform only), the platform as the topic ("about TikTok
Shop"), finding accounts ("search TikTok for nutrition coaches"), one account's own posts, what's trending,
ads, and reviews (Trustpilot, G2). Each keeps its own call.

6. **Search cheap-first — climb the ladder once they named a platform.** A play's own searches
   start on the cheapest rung that answers the question: `/v1/{platform}/search` (**1–218cr a page (walk default: 50 pages): 1cr a page on many
   social platforms, 5cr on 12 including Weibo and Quora** — `ebay`, `home_depot`, `walmart`, `wayfair`; and
   metered on others: `threads/search` **1–218cr a page**, `tiktok/search` **1–52cr**, `douyin/search` up to **125cr**) when the platform is known. ⚠️ **Four platforms have no
   `{platform}/search` at all, so check which search each one has:** LinkedIn's cheapest content
   search is `linkedin/search/posts` at **1–56cr**, metered (`/people` is **10–50cr**, `/jobs` **10cr**; the 1cr
   `/industry`, `/location`, `/schools` are id resolvers, not search), X/Twitter has
   `twitter/search/tweets` at **1–9cr** (1 a page) plus `twitter/ai-search` at **5cr** for a question, Facebook has
   `facebook/search/posts` at **1–17cr** (1 a page) plus the narrow `events/search` and `marketplace/search` at 1cr and `adlibrary/search/*` at 5cr, and
   Snapchat has no search at all. Check the platform before quoting a floor ·
   `/v1/reddit/omni-search` (**5–9cr**, metered: 1cr per search page + 1cr per expanded
   thread, min 5) for all of Reddit with top comments inline ·
   `/v1/search/news` (**2–62cr**, metered: base fee + 1cr per leg that returns articles) for
   news · `/v1/search/forums` (**10cr flat**) for Reddit + Hacker News + Naver together ·
   `/v1/search/everywhere` (**20 per keyword per language, up to 480**) only for a true cross-platform sweep (up to 23 sources across 18 platforms). A named
   platform stays there even when the ask *sounds* broad.

> **They named a platform? Climb before booking the sweep (20 per keyword per language, up to 480).** The bottom
> rung's price varies by platform and the Reddit and news rungs are metered, so quote the range. The
> forums rung is flat:
>
> | Scope of the question | Endpoint | Credits | What drives it |
> |----------------------|----------|---------|----------------|
> | One platform they named | `/v1/{platform}/search`, with the exceptions above | **1–218cr a page** | 1cr a page on many social platforms · 5cr on 12 including Weibo and Quora (`ebay`, `home_depot`, `walmart`, `wayfair`) · metered on others: `threads/search` 1–218, `tiktok/search` 1–52, `douyin/search` 5–125 |
> | All of Reddit, top comments inline | `/v1/reddit/omni-search` | **5–9cr** | 1cr/search page + 1cr/expanded thread, min 5 |
> | News across the web | `/v1/search/news` | **2–62cr** | base fee + 1cr/leg returning articles |
> | Discussion sites together (Reddit + Hacker News + Naver) | `/v1/search/forums` | **10** | flat |
> | A true cross-platform sweep (up to 23 sources across 18 platforms) | `/v1/search/everywhere` | **20 per keyword per language, up to 480** | auto-refunds if every source fails |
>
> `search/forums` fits when the question spans discussion sites but does not need
> Instagram/TikTok/YouTube in the mix.

**The ladder inside a package row.** Each row in [packages.json](packages.json) is this ladder
for one kind of ask: its `free` path, when it has one, is the bottom rung and its paid `options`
sit above it. Start on the free rung; step up to a paid option only when the free one cannot answer.
