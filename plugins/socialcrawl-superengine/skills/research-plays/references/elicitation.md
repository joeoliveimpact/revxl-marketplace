# Elicitation reference — the research rubric and how to ask

### The research rubric — five dimensions, asked before any number

Round 1 covers these five. Every why-line carries **both** halves: **COST** (what the answer
changes about the spend) and **COVERAGE** (what the answer changes about what you get to see).
A dimension priced without its coverage consequence teaches nothing, and a dimension covered
without its cost is how a 2cr call becomes a surprise.

1. **Goal** — what decision does this research feed? (pick a competitor to counter, write a
   launch, price an offer, win a pitch.)
   **COST:** a decision-shaped goal usually needs one play, not three — the biggest single lever
   on the bill. **COVERAGE:** it names the artifact, so we can say up front what the output will
   and will not answer.
2. **Subject** — whose accounts? Named handles and URLs, a client, a competitor set, or a whole
   niche with no names yet.
   **COST:** named handles resolve on `profile` (**1cr most platforms, 5cr on LinkedIn and Xiaohongshu, 6cr on Douyin**) and
   per-platform `search` calls; "the whole niche" needs discovery calls before any of that.
   **COVERAGE:** with no named subject we can only describe the category, never their actual
   content.
3. **Platforms** — which platforms genuinely matter for this question?
   **COST:** most known platforms land on `/v1/{platform}/search` at **1cr** (5cr on 12, including Weibo and Quora, metered up to 218cr a page on others; walk default: 50 pages) — the bottom rung of Ground rule 6. **Instagram's own finds accounts, not posts: use `instagram/search/reels` (1–129cr a page). LinkedIn, X and Facebook have no `{platform}/search`: they search
   through `linkedin/search/posts` (1–56cr), `twitter/search/tweets` (1–9cr, 1 a page) and `facebook/search/posts` (1–17cr, 1 a page)**;
   Facebook's `marketplace/search` and `events/search` are 1cr but narrow, and Snapchat has no search at all. "Everywhere" is the sweep (20 per keyword per language, up to 480).
   **COVERAGE:** every platform dropped is a named blind spot; every one added is another rung.
   Say which, out loud.
4. **Depth & freshness** — a quick read or a defensible audit? A snapshot of right now, or a
   trend across time? On search asks, also ask once: **Does recency matter here, or is this general research?**
   Offer launch/news (7-day half-life), recent trend (14-day half-life), recent but broad
   (30-day half-life), or general (no re-rank). In unattended routines, use general unless
   the run's own prompt specifies recency. For large replies send `format=compact` or
   `format=evidence` with `limit` to trim the output.
   After saving the reply, re-rank it for any choice other than general. For example, for
   launch/news run `node "${CLAUDE_PLUGIN_ROOT}/skills/research-plays/scripts/rerank.mjs" "/tmp/sc-search.json" --half-life 7`.
   Use the actual saved path and the number of days selected above.
   **COST:** depth is the metered dimension — `max=`, `runs=`, `preset=`, page counts. It is
   where a 2cr call becomes 160cr. Freshness across time means repeat runs, so quote per run.
   **COVERAGE:** shallow finds the pattern, deep proves it; one pull cannot show a trend.
5. **End product** — what do they hold at the end? (pain-language doc, ad teardown table,
   offer-ladder map, ICP one-pager, dated radar note.)
   **COST:** the artifact sets the stopping point. Without one, "more data" has no natural end
   and neither does the spend. **COVERAGE:** it fixes which fields the pull must contain, so
   nothing has to be re-bought on a second pass.

**A dimension may be left open, never guessed silently.** State the reading you took in the plan
you re-show, and get a yes on that plan before the run starts. The pitch still needs its own yes.

### How to ask (popup first, text second)

- **Fire `AskUserQuestion`.** The questions arrive as options they click instead of a wall of
  text to parse. That is the normal path here — not an enhancement, not a bonus.
- **Never hard-require it.** If the tool is not available on this surface, ask the same questions
  as a short numbered list: same wording, same why-lines, same round rules. Only delivery changes.
- **3–5 questions per round.** More than five is an interrogation. The popup itself carries at
  most 4 per call, so a round of five becomes two consecutive batches, not a trimmed round.
- **At most 3 rounds.** Round 1 covers every fuzzy dimension. Rounds 2 and 3 fire only if the
  answers opened new gaps, and ask only about what is still fuzzy.
- **Never re-ask something already answered** — not in a later round, not in a later play, not
  after an escalation from `onboarding`.
- **Re-show the plan between rounds; the price comes at the pitch.** They watch the plan sharpen as
  they answer. That visible before → after is the lesson.
- **One question per real ambiguity.** If the answer would not change what gets built or what it
  costs, do not ask it.
- **Batched, never scattered.** Ask a round together; never drip one question per turn.
- Keep every question simple yet fairly detailed, roughly a 7th-grade reading level, and short.
  Teach while assisting — never lecture.
- In a popup the why-line rides in the **option's description**, not in a separate chat line, and
  it says what choosing that option means for their result. In the text fallback it becomes the
  one-line gloss under the question. Nothing is lost either way.
- Frame the why as what it unlocks — *"here is what this buys you"*, never *"you forgot this."*

**A dispatched subagent cannot ask.** Tool availability follows the agent's role, not the
environment: a subagent has no `AskUserQuestion` even when the parent session does. An agent that
hits a real decision **returns the open question** and the main session asks it, then
re-dispatches. If a dispatch prompt contains the words "ask the user", it is wrong.

**Headless or unattended (a Desktop routine, `claude -p`, a loop tick) — a paid call runs only
when the run's own prompt names it; anything else that would spend is REPORTED, NEVER RUN.**
Nobody is there: the popup cannot fire and text will not be read. Report exactly
what you needed and what the run would have cost, and exit without spending. The rule, and the
one limit it runs within, are in [credit-guard.md](../../_shared/references/credit-guard.md).
**Proceeding on a default is FORBIDDEN wherever a default would spend.** Otherwise an unattended
run may continue by itself only on a call its own prompt names or a 0cr step — a free WebSearch pass or
`GET /v1/credits/balance`. And never block silently on an answer that cannot arrive: a run that
stalls on a question is a run that did nothing, and nobody finds out until they check.

### After the rubric on the no-key path — route, then order the menu

When you price the plan the rubric shaped, lead with the **strongest** option that fits the goal, not
the cheapest one — cheapest is a rung on the ladder, never the recommendation by default.

For an ask about to reach the router, use the session's existing `GET /v1/credits/balance`
probe. After a 200, make these two free calls once for this ask, in order:

1. `GET /v1/utility/plan` — take the first 600 Unicode characters of the ask.
   Replace every `%` with ` percent` because the guard refuses an encoded percent sign.
   Then percent-encode its UTF-8 bytes except letters, digits and `-._~`. This encodes spaces as `%20` and also
   encodes both kinds of quote, dollar signs, hashes, braces and brackets.
2. `GET /v1/utility/estimate` — read the successful plan payload (`data` in an API envelope).
   Encode the UTF-8 JSON `{"steps": <its steps array>}` as unpadded base64url. Use it as
   `plan=`; the plan reply has no id.

Prepare each URL outside its Bash call. In these templates substitute the literal SocialCrawl base
URL from the socialcrawl skill and the prepared value. Create a fresh directory for this ask
and type its absolute path in place of `/tmp/sc-ask-742`. Use the working header from that skill.
Run each line as a separate plain curl, with the path typed out after `-o`. Read its file
separately after curl exits successfully with HTTP 200.

```bash
curl -s -H "x-api-key: $SOCIALCRAWL_API_KEY" -w '%{http_code}' -o /tmp/sc-ask-742/plan.json "<origin>/v1/utility/plan?query=<query>"
curl -s -H "x-api-key: $SOCIALCRAWL_API_KEY" -w '%{http_code}' -o /tmp/sc-ask-742/estimate.json "<origin>/v1/utility/estimate?plan=<plan>"
```

Hand off both saved replies by absolute path, including on a second dispatch for the same ask.
On a 401 from `GET /v1/credits/balance`, a non-200, a failed curl, an unreadable or malformed
reply, a missing steps array, an estimate without `valid: true`, a guard refusal of either free call,
or headless trouble, skip any remaining call.
If routing, run the router as today with no replies. Never show a failure as a result.
Keep each option's price from `costs.json`. Beside the option, print its router note verbatim
when the matching calls differ in price: `SocialCrawl's estimate differs: <estimate> vs <our price>`.

**Every research ask reaching the pitch is routed first.** Dispatch
`agents/research-router.md`, never on a named call, the express lane, a free-only ask, or a
suggest-hook notice, handing it the absolute paths of what it reads:
`${CLAUDE_PLUGIN_ROOT}/skills/research-plays/curated-workflows.json`,
`${CLAUDE_PLUGIN_ROOT}/skills/research-plays/references/packages.json`,
`${CLAUDE_PLUGIN_ROOT}/hooks/costs.json` and the
`${CLAUDE_PLUGIN_ROOT}/skills/socialcrawl/references/` folder. Unsure: questions with why-lines, one popup call, one round, sized by
`### How to ask` above. Headless, it stops and reports
([credit-guard.md](../../_shared/references/credit-guard.md)). Otherwise two
or three priced options, the curated play leading when it fits, the strongest present, one
reaching where the curated play does not; the go paragraph in SKILL.md fires the last popup and
its free-path fourth choice.

**A "what are people saying" ask with no platform named always gets the sweep.** (One that names a
platform to look on never reaches this menu: SKILL.md sends it to that platform's own search. A plain
search with none named gets the places menu in the
[socialcrawl skill](../../socialcrawl/SKILL.md#a-search-ask-places-first).) When the `people_saying` row in
`packages.json` fits (what people say, feel or complain about a topic, brand or person), the menu always lists
`search-everywhere`, the universal search (one call, 20 per keyword per language, up to 480, covering up to 23
sources across 18 platforms), usually as the recommended first option; the deeper pulls (comments, Reddit,
YouTube) come after it. Reddit is an option, never the default.

**The menu is a set of options, not a ladder.** Show the tiers that could answer the question
next to each other, each with its own price, so they can compare. Which one leads is the
ordering rule's call, at the top of this section — read it there. One question decides what
order the rows are listed in:

> *"Do you need what real people posted on social platforms, or is a summary of what's published
> on the web enough?"*

Social voice puts tier 1 at the top. Published web puts tier 0 and tier 0.5 at the top.
That answer is how *fits the goal* gets read here — the same ordering rule, not a second one.
**Rows are never removed** — not by that answer, not by a thin balance, not by anything else.
The question sorts the menu; it never shortens it.
