/*
 * PROPERTY SET — the round-2 checker's self-disclosed blind spot, made executable.
 *
 * Its own words: "my 342-chain C2 scan checks within-message consistency (quote vs roster vs
 * total), not quote-vs-row-ceiling. It returned 0 mismatches on a build that under-quotes
 * web/crawl?page=1 by 10,000x ... A future scan should assert quoted >= the row's published
 * ceiling whenever no quantity evidence exists."
 *
 * These are not per-command fixtures. They walk EVERY metered or no-ceiling entry of costs.json
 * (R10: `metered: true` or `range: null` — the rows the retired _perUnit block used to hold,
 * now read from each entry's own label range) — the whole set, not just the rows some other
 * fixture happens to touch — and assert the invariant
 * directly, so a discount reintroduced on ANY row fails here even if nobody wrote a fixture
 * for that endpoint. The figure compared is the one the guard actually commits to: the worst
 * case it writes into the session counter. D28: each row runs under a 20,000 session budget
 * (contract §1, the D24 ceiling), large enough for most published ceilings, so an in-budget row is
 * committed at once and countOf reads its spent. A larger quote is checked at refusal.
 *
 * Direction, restated from the plan's R1 rule: over-quoting is safe and under-quoting is the
 * defect class, so the assertion is >=, never ==.
 *
 * MEASURED PER-BUILD EXPECTATIONS (same 51bdd7f extraction as the sweep set):
 *   P1-per-unit-row-never-below-ceiling  PASS on BOTH — with no quantity evidence at all the
 *                                        pre-fix driver discount had nothing to fire on, so
 *                                        P1 is a regression bar for the future, not a bite.
 *   P2-quantity-params-never-discount    FAIL at 51bdd7f (prism/ai-visibility quoted 2 against
 *                                        a 1605 ceiling)   PASS at the fix HEAD.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { run, V1, COSTS, quoted as countOf, assert, NOLOCAL } from "../lib.mjs";

// D28: use the largest supported session budget for the price sweep.
const ROOMY = { ...NOLOCAL, budget: { sessionBudget: 20000 } };
// The stated maximum a no-ceiling row counts (verb-exact, as the guard's STATED_MAX), else 0 (D28a).
// P3 deliberate: property.mjs:36. Imports is flat; discovery and bulk requests have their own holds.
const STATED = {
  "GET prism/investigate": 200, "POST web/sessions": 20, "POST prism/reviews/bulk": 50,
  "GET prism/creators": 500, "GET prism/discover": 500, "POST prism/creators": 500,
  "POST prism/discover": 500, "POST search/everywhere": 500,
  "POST prism/jobs": 1, "POST web/batch-scrape": 1,
};
const ENTRIES = JSON.parse(readFileSync(COSTS, "utf8"));
const PER_UNIT = Object.fromEntries(
  Object.entries(ENTRIES)
    .filter(([k, e]) => !k.startsWith("_") && e && (e.metered || e.range === null))
    .map(([k, e]) => [k, { high: e.range ? e.range[1] : null }])
);

// Every quantity-shaped param name that has ever been read as a multiplier by this guard, plus
// the five distinct bare-word `driver` values carried by the six rows the checker audited
// (probe, leg, url x2, page, ttl_seconds). None of them is a proven billing driver on any
// shipped row per the in-tree vendor openapi, so none of them may lower a quote.
const QUANTITY_BLOB =
  "limit=1&max=1&page=1&count=1&per_page=1&page_size=1&num_results=1&max_results=1" +
  "&url=1&probe=1&leg=1&ttl_seconds=0";

function rows() {
  return Object.entries(PER_UNIT).map(([key, m]) => {
    const sp = key.indexOf(" ");
    return { key, verb: key.slice(0, sp), path: key.slice(sp + 1), m };
  });
}

// The maximum supported budget is 20000. Read a larger quote from the limit refusal.
function assertOverBudget(res, high) {
  const quote = /this command's worst case: ~(\d+) credits/.exec(res.message);
  assert(res.decision === "deny" && Number(quote?.[1]) >= high && !res.state?.spent,
    "an over-budget request must quote at least " + high + " and commit nothing", res);
}
function invoke(r, query) {
  // P3 deliberate: property.mjs:62. Exercise the enriched batch ceiling as well as the bare batch in the sweep.
  let body = sampleBody(r.path) ?? "{}";
  if (r.key === "POST prism/profiles") {
    body = JSON.stringify({ items: Array(25).fill({ platform: "linkedin", handle: "x" }),
      include: "posts,comments", posts_limit: 100, comments_top_posts: 50, comments_per_post: 200 });
  } else if (r.verb === "POST" && STATED[r.key] === 500) body = '{"max_credits":500}';
  const verbFlag = r.verb === "GET" ? "-s" : `-X ${r.verb} -d '${body}'`;
  return run(`curl ${verbFlag} "${V1}${r.path}${query}"`, ROOMY);
}

import { baseGuard, both, curl, expect, guards, baselineCosts, rows as catalogue, suiteFilter } from "./lists.mjs";
import { FAKE_KEY } from "../lib.mjs";

const YELP = "GET yelp/business/reviews";
const ABSENT_REASON = "absent from 0.4.4 costs.json (counted at the 50 unknown-call floor); now priced from its 12.12 label";
// Expected holds for newly catalogued null-range rows with this sweep's input.
const NULL_RANGE_HOLDS = {
  "GET prism/creators": 500, "GET prism/discover": 500,
  "POST prism/creators": 500, "POST prism/discover": 500,
  "POST search/everywhere": 500, "POST prism/reviews/bulk": 50,
  "POST prism/jobs": 1, "POST web/batch-scrape": 1,
  "POST cohorts/x1/queries": 1, "POST listening/preview": 50,
};
function compareRow(key, old, count, row, approvals, originalEntries) {
  if (typeof old !== "number" || typeof count !== "number") return `${key}: denial (base ${old}, new ${count})`;
  if (!Object.hasOwn(originalEntries, key) || key === YELP) {
    const floor = row?.range === null ? NULL_RANGE_HOLDS[key] : row?.range?.[1];
    if (!Number.isFinite(floor)) return key + ": missing regenerated price or truth-table hold";
    if (count < floor) return `${key}: ${count} below required ${floor}`;
    if (!Object.hasOwn(originalEntries, key) && old === 50 && count < old) approvals[key] = ABSENT_REASON;
  }
  if (count < old && !Object.hasOwn(approvals, key)) return `${key}: ${old} -> ${count}`;
}
const minimalPost = {
  "web/batch-scrape": { urls: ["https://example.org/"] },
  "prism/jobs": { endpoint: "prism/profiles", items: [{ platform: "instagram", handle: "x" }] },
  "prism/reviews/bulk": { platform: "yelp", items: [{}], max_reviews_per_item: 1, languages: "en" },   // H-64 2 (deliberate): Yelp needs a list
  "listening/preview": { max_credits: 50 },
};
function sampleBody(path) {
  if (/^cohorts\/[^/]+\/queries$/.test(path)) return '{"max_credits":1}';
  return JSON.stringify(minimalPost[path]);
}
function sweepCommand({ id, path, method }) {
  let body;
  if (method === "POST" && id === "prism/profiles") {
    const items = Array.from({ length: 50 }, (_, i) => ({ platform: "linkedin", handle: `https://www.linkedin.com/in/x${i + 1}` }));
    body = JSON.stringify({ items });
  } else if (method === "POST" && ["prism/discover", "prism/creators", "search/everywhere"].includes(id)) {
    body = '{"max_credits":500}';
  } else if (method !== "GET") body = (method === "POST" && sampleBody(id)) || "{}";
  return curl(path.replace(/^\/v1\//, "").replace(/\{[^}]+\}/g, "x1"), method, body);
}
function sweep(guard, entries, results) {
  const commands = entries.map(sweepCommand);
  const r = run(commands.join(" && "), { ...ROOMY, guard, env: { ...ROOMY.env, CLAUDE_CODE_SESSION_ATTENDED: "0" }, extra: { tool_use_id: "sweep" } });
  if (r.exit !== 0 || r.stderr) throw Error("sweep guard execution failed: " + r.stderr);
  if (r.decision && entries.length > 1) {
    const mid = Math.floor(entries.length / 2);
    sweep(guard, entries.slice(0, mid), results);
    sweep(guard, entries.slice(mid), results);
    return;
  }
  const held = r.state?.holds?.sweep?.calls;
  if ((held && held.length !== entries.length) || (!held && r.state?.spent)) throw Error("incomplete hold");
  entries.forEach((row, i) => results.set(row.method + " " + row.id, r.decision ? (r.log[0]?.kind || r.decision) + ": " + r.message : held?.[i][1] ?? 0));
}
const canonical = cmd => cmd.replace("curl ", 'curl -H "x-api-key: $SOCIALCRAWL_API_KEY" ');
const holdOptions = { env: { SOCIALCRAWL_API_KEY: FAKE_KEY }, extra: { tool_use_id: "test" } };
export default suiteFilter("property", [
  both("G1-B1-profiles", "each enriched or unreadable profile holds the full per-handle maximum", guard => {
    const item = { platform: "linkedin", handle: "x" };
    const body = { items: [item], include: "posts,comments", posts_limit: 100, comments_top_posts: 50, comments_per_post: 200 };
    const command = extra => curl("prism/profiles", "POST", JSON.stringify({ ...body, ...extra }));
    expect(guard, command({}), 5055);
    assertOverBudget(run(command({ items: Array(25).fill(item) }), { ...ROOMY, guard }), 126375);
    expect(guard, command({ include: ["posts", "comments"] }), 5055);
    expect(guard, command({ comments_per_post: "200" }), 5055);
  }),
  both("G1-B2-walk-cap", "a credit-limited walk can start one more page", guard => {
    const top = ENTRIES["GET instagram/profile/posts"].range[1];
    for (const cap of [100, 10])
      expect(guard, curl("instagram/profile/posts?include=audio,tags,counts&max_credits=" + cap), Math.min(50 * top, cap + top));
  }),
  both("G1-B3-multi-expand", "expanded searches reserve every additional query", guard => {
    const top = ENTRIES["GET search/multi"].range[1];
    for (const [q, n] of [["?expand=context", 4], ["?expand=context&expand_queries=1", 2],
      ["?expand=context&expand_queries=9", 4], ["?expand=context&expand_queries=x", 4], ["", 1]])
      expect(guard, curl("search/multi" + q), n * top);
  }),
  both("G1-B4-yelp-languages", "Yelp history holds the largest explicit language list", guard => {
    for (const [languages, want] of [["en,fr,de,es,it,pt,ja,nl", 416], ["all", 154], [undefined, 154],
      ["en,fr", 154], ["en,,fr", /Send languages as all or a comma-separated list of language codes\./]])
      expect(guard, curl("yelp/business/reviews/history", "POST", JSON.stringify({ languages, max_reviews: 1 })), want);
    // G1fix-guard fix 1: repeated occurrences are summed (never lower than a merged list).
    expect(guard, curl("yelp/business/reviews/history", "POST", "languages=en&languages=fr,de,es&max_reviews=1"), 4 * 52);
    expect(guard, curl("yelp/business/reviews/history", "POST", "languages=all&languages=en&max_reviews=1"), 154 + 52);
  }),
  both("G1-B5-request-stated", "batch, job, review and capped submission holds come from the request", guard => {
    const post = (path, body, want) => {
      const cmd = curl(path, "POST", JSON.stringify(body));
      if (want > 20000) assertOverBudget(run(cmd, { ...ROOMY, guard }), want);
      else expect(guard, cmd, want);
    };
    const url = "https://example.org/a";
    post("web/batch-scrape", { urls: Array(1000).fill(url) }, 1000);
    post("web/batch-scrape", { urls: [url, url, url].join(",") }, 3);
    post("web/batch-scrape", {}, /Send urls as a JSON array of 1 or more URLs\./);
    expect(guard, curl("web/batch-scrape", "POST", "urls=https://example.org/@x"), 1);
    // G1fix-guard fix 1: urls in the query and the body are both counted.
    expect(guard, curl("web/batch-scrape?urls=a,b,c", "POST", JSON.stringify({ urls: [url] })), 4);
    const job = (endpoint, items, want, extra) => post("prism/jobs", { endpoint, items, ...extra }, want);
    const item = { platform: "linkedin", handle: "x" };
    const jobFix = /Send a JSON object with an endpoint and an items array \(1 to 5,000 items, 1 to 1,000 for a GET endpoint\)\./;
    job("/v1/prism/profiles", Array(500).fill(item), 500 * 5055,
      { include: "posts,comments", posts_limit: 100, comments_top_posts: 50, comments_per_post: 200 });
    job("prism/profiles", [item, { platform: "instagram", handle: "x" }], 6);
    job("prism/profiles", Array(5001).fill({}), jobFix);
    job("prism/post-stats", ["linkedin.com/in/x", "instagram.com/p/x", url].map(url => ({ url })), 12);
    job("youtube/channel/about", [{}, {}, {}], 3 * ENTRIES["GET youtube/channel/about"].range[1]);
    job("prism/creators", [{ max_credits: 100000 }], 100000);
    expect(guard, curl("prism/jobs", "POST", "{"), jobFix);
    const reviews = (platform, n, max_reviews_per_item, want, languages) => post("prism/reviews/bulk",
      { platform, items: Array(n).fill({ id: "x" }), max_reviews_per_item, languages }, want);
    reviews("google_maps", 2000, 100000, 2500000);
    // G1fix-guard-2 (H-64 2, deliberate): Yelp needs a language list and adds a page per language.
    reviews("yelp", 10, 490, 50, "en");
    reviews("yelp", 100, 4900, 2600, "en");
    reviews("yelp", 1, undefined, /Send max_reviews_per_item as a whole number from 1 to 100,000\./);
    const form = new URLSearchParams({ platform: "google_play", max_reviews_per_item: "796",
      items: JSON.stringify(Array(100).fill({})), include: "business_full" });
    expect(guard, curl("prism/reviews/bulk", "POST", String(form)), 200);
    post("prism/reviews/bulk", { max_reviews_per_item: 1 }, /Send items as a JSON array of 1 to 20,000 businesses\./);
    for (const [path, max_credits] of [["cohorts/x1/queries", 3000], ["listening/preview", 2000]]) {
      post(path, { max_credits }, max_credits);
      expect(guard, curl(path + "?max_credits=500", "POST", '{"max_credits":200}'), 500);
      expect(guard, curl(path + "?max_credits=500", "POST", "[]"), /Send max_credits as a positive whole number\./);
      post(path, {}, /Send max_credits as a positive whole number\./);
    }
    post("listening/preview", { schedule: {} }, /schedules aren't set up through Claude/);
  }),
  both("G1-B5-job-get-parity", "GET job items share standalone walk, expansion, template and refusal rules", guard => {
    const job = (endpoint, items) => curl("prism/jobs", "POST", JSON.stringify({ endpoint, items }));
    for (const [endpoint, items] of [
      ["instagram/profile/posts", [{ max_credits: 100 }, { max_pages: 3 }]],
      ["search/multi", [{ expand: "context" }, { expand: "context", expand_queries: 1 }]],
      ["search/everywhere", [{ keywords: "x,y", languages: "en,fr" }]],
      ["prism/jobs/x1", [{}]], ["unknown/job-path", [{}, {}]],
      // G1fix-guard fix 1: a no-ceiling GET (stated maximum) still counts per item, never 0.
      ["prism/investigate", [{ goal: "x" }, { goal: "x", budget: "150" }]],
    ]) {
      let total = 0;
      for (const item of items) {
        const solo = run(curl(endpoint + "?" + new URLSearchParams(item)), { ...ROOMY, guard });
        assert(solo.raw === "" && solo.exit === 0, "standalone reference GET must pass", solo);
        total += solo.state?.spent ?? 0;
      }
      expect(guard, job(endpoint, items), total);
    }
    expect(guard, job("prism/creators", [{ max_credits: "x" }]), /Send max_credits as a positive whole number in every occurrence/);
    expect(guard, job("cohorts", [{}]), /Settings.*give-back/i, { seedState: { spent: 20000 } });
  }),
  both("G1-B6-matrix", "every matrix segment is refused (H-64 4 revises H-51's base-route counting)", guard => {
    const fix = /^SocialCrawl call not run: Send the URL without ;\./;
    expect(guard, canonical(curl("prism/creators;v=1?keywords=x")), fix, holdOptions);
    expect(guard, curl("search/everywhere;v=1", "POST", '{"max_credits":5000}'), fix);
    expect(guard, curl("amazon/shop").replace("/v1/", "/v1;v=1/"), fix);
    for (const path of ["instagram/profile/posts;v=1", "instagram;v=1/profile/posts"])
      expect(guard, curl(path + "?max_pages=50"), fix);
  }),
  both("G1-B7-async", "async flags and dynamic headers keep a synchronous hold open", guard => {
    for (const [suffix, body, header, nc] of [
      ["?async=1", undefined, "", true], ["?async=TRUE", undefined, "", true], ["?async=yes", undefined, "", true],
      ["?async=false", undefined, "", true], ["?async=0", undefined, "", true],   // H-64 5 (deliberate): any async key
      ["", '{"async":false,"async":1}', "", true], ["", "async=no", "", true], ["", '{"async":"$X"}', "", true],
      ["", undefined, '-H "$PREF" ', true], ["", undefined, '-H "Prefer: $MODE" ', true],
    ]) {
      const cmd = canonical(curl("amazon/shop" + suffix, "GET", body)).replace("curl ", "curl " + header);
      const r = expect(guard, cmd, 1, holdOptions);
      assert(r.state.holds.test && Boolean(r.state.holds.test.nc) === nc, "unexpected hold for " + cmd, r);
    }
  }),
  both("G1-schedule-text", "schedule refusals give the exact per-run and monthly explanation", guard => {
    // H-60: the unknown-cadence line is "This one would cost N credits every time it runs."
    for (const [every, cost] of [["1d", "700 credits per run, 21000 per month"], ["unknown", "700 credits every time it runs"]]) {
      const cmd = curl("prism/discover", "POST", JSON.stringify({ schedule: { every, max_credits_per_run: 700 } }));
      const r = expect(guard, cmd, /schedules aren't set up through Claude/);
      assert(r.message === "SocialCrawl call not run: schedules aren't set up through Claude. This one would cost " +
        cost + ". If you want it, set it up yourself in your SocialCrawl account. Nothing was sent and nothing was counted.", "exact schedule refusal", r);
    }
  }),

  // G1fix-guard-2 (H-64 items 1-8), each red at f317a12.
  both("G1-2-N1-unreadable-body", "every request-stated row refuses an unreadable body before reading anything (H-64 1)", guard => {
    const urls = JSON.stringify(Array(1000).fill("https://example.org/a"));
    const urlsFix = /^SocialCrawl call not run: Send urls as a JSON array of 1 or more URLs\./;
    // The reviewer's probe: 1,000 body urls + a duplicated key, one url in the query (passed at 1).
    for (const body of [`{"urls":${urls},"ignore_invalid_urls":true,"ignore_invalid_urls":true}`,
      `{"urls":${urls},"formats":{"a":1,"a":2}}`, `[${urls}]`, "{"])
      expect(guard, curl("web/batch-scrape?urls=https://a.org", "POST", body), urlsFix);
    expect(guard, curl("prism/jobs?endpoint=amazon/shop", "POST", '{"endpoint":"amazon/shop","items":[{}],"x":1,"x":2}'),
      /^SocialCrawl call not run: Send a JSON object with an endpoint and an items array/);
    expect(guard, curl("prism/reviews/bulk?platform=google_maps&max_reviews_per_item=1", "POST", '{"items":["x"],"items":["y"]}'),
      /^SocialCrawl call not run: Send items as a JSON array of 1 to 20,000 businesses\./);
    for (const path of ["cohorts/x1/queries", "listening/preview"])
      expect(guard, curl(path + "?max_credits=5", "POST", '{"max_credits":5,"x":1,"x":2}'), /Send max_credits as a positive whole number\./);
  }),
  both("G1-2-N2-bulk-languages", "Yelp and Google Play bulk jobs add one page per listed language per item (H-64 2)", guard => {
    const bulk = (body, query = "") => curl("prism/reviews/bulk" + query, "POST", JSON.stringify(body));
    const eight = "en,fr,de,es,it,pt,ja,nl";
    // The reviewer's probes: 4,000 vs up to 11,000 and 1,000 vs up to 2,000.
    expect(guard, bulk({ platform: "yelp", items: Array(4000).fill("x"), max_reviews_per_item: 196, languages: eight }), 4000 * Math.ceil((4 + 8) / 4));
    expect(guard, bulk({ platform: "google_play", items: Array(1000).fill("x"), max_reviews_per_item: 199, languages: eight }), 1000 * Math.ceil((1 + 8) / 4));
    expect(guard, bulk({ platform: "google_play", items: Array(400).fill("x"), max_reviews_per_item: 796 }), 400 * Math.ceil((4 + 1) / 4));   // en by default
    expect(guard, bulk({ platform: "yelp", items: Array(100).fill("x"), max_reviews_per_item: 196, languages: "en" }, "?languages=fr,de"), 100 * Math.ceil((4 + 3) / 4));
    const text = "SocialCrawl call not run: Send languages as a comma-separated list of language codes. Nothing was sent and nothing was counted.";
    for (const [platform, languages, query] of [["yelp"], ["yelp", "all"], ["yelp", "ALL"], ["Yelp"], ["yelp", "en,,fr"], ["yelp", undefined, "?languages=en"], ["google_play", "all"]]) {
      const r = expect(guard, bulk({ platform, items: ["x"], max_reviews_per_item: 49, languages }, query), /Send languages as a comma-separated list of language codes\./);
      assert(r.message === text, "exact H-64 text", r);
    }
  }),
  both("G1-2-N3-body-only", "body-only fields are read from the body; a query value only raises the count (H-64 3)", guard => {
    expect(guard, curl("prism/reviews/bulk?max_reviews_per_item=1", "POST", JSON.stringify({ platform: "google_maps", items: Array(2000).fill("x") })),
      /Send max_reviews_per_item as a whole number from 1 to 100,000\./);
    expect(guard, curl("prism/reviews/bulk?max_reviews_per_item=1", "POST", JSON.stringify({ platform: "google_maps", items: Array(100).fill("x"), max_reviews_per_item: 400 })), 500);
    const item = { platform: "linkedin", handle: "x" };
    const full = 5 + 5 + 3 * 20 * 5;   // vendor defaults: 3 top posts, 20 comments each
    const body = extra => JSON.stringify({ items: [item], include: "posts,comments", ...extra });
    expect(guard, curl("prism/profiles?comments_per_post=1&comments_top_posts=1", "POST", body({})), full);
    expect(guard, curl("prism/profiles?comments_per_post=1", "POST", body({ comments_top_posts: 2 })), 5 + 5 + 2 * 20 * 5);
    expect(guard, curl("prism/profiles?comments_per_post=40", "POST", body({})), 5 + 5 + 3 * 40 * 5);
    expect(guard, curl("prism/jobs?comments_per_post=1&comments_top_posts=1", "POST",
      JSON.stringify({ endpoint: "prism/profiles", items: Array(10).fill(item), include: "posts,comments" })), 10 * full);
  }),
  both("G1-2-B6-semicolon", "a path or job endpoint with ; is refused, never stripped (H-64 4, revises H-51)", guard => {
    const fix = /^SocialCrawl call not run: Send the URL without ;\./;
    // The reviewer's probes (counted 5 / 41 / 30 / 20 against 100,000 / 2,050 / 120 / 360).
    for (const path of ["prism/creators;max_credits=100000&x=?keywords=a&max_credits=5", "instagram/profile/posts;max_pages=50&x=?username=a",
      "search/multi;expand=context&x=?query=a", "search/everywhere;keywords=a,b,c,d,e,f&languages=en,fr,de&x=?keywords=a",
      "amazon/shop;async=true", "prism/creators;v=1?keywords=x"])
      expect(guard, curl(path), fix);
    expect(guard, curl("amazon/shop").replace("/v1/", "/v1;v=1/"), fix);
    expect(guard, curl("search/everywhere;v=1", "POST", '{"max_credits":5000}'), fix);
    expect(guard, curl("prism/jobs", "POST", JSON.stringify({ endpoint: "instagram/profile/posts;max_pages=50", items: [{ username: "a" }] })), fix);
  }),
  both("G1-2-B7-any-async-key", "any async key keeps the hold open, whatever its value or letter case (H-64 5)", guard => {
    for (const [suffix, body] of [["?async=false"], ["?async=0"], ["?async="], ["?async"], ["?Async=true"], ["?ASYNC=false"],
      ["", '{"async":false}'], ["", '{"Async":0}'], ["", "async="], ["", '{"options":{"async":false}}']]) {
      const cmd = canonical(curl("amazon/shop" + suffix, "GET", body));
      const r = expect(guard, cmd, 1, holdOptions);
      assert(r.state.holds.test?.nc === true, "hold must stay open for " + cmd, r);
    }
    const r = expect(guard, canonical(curl("amazon/shop")), 1, holdOptions);
    assert(!r.state.holds.test.nc, "no async key: the hold closes as before", r);
  }),
  both("G1-2-N4-transcript-jobs", "a job of a transcript route or prism/brief-check is a transcript call (H-64 6)", guard => {
    const items = ["x", "y", "z"].map(v => ({ url: "https://youtu.be/" + v }));
    const job = endpoint => curl("prism/jobs", "POST", JSON.stringify({ endpoint, items }));
    const blocked = { ...ROOMY, budget: { sessionBudget: 20000, transcripts: "block" }, guard };
    for (const [endpoint, hint] of [["youtube/video/transcript", "Use the 1-credit subtitles endpoint"],
      ["/v1/tiktok/post/transcript", "Fetch the media and transcribe it with your own tool."],
      ["prism/brief-check", "Fetch the media and transcribe it with your own tool."]]) {
      const r = run(job(endpoint), blocked);
      assert(r.decision === "deny" && r.message.startsWith("Transcripts are blocked in your SocialCrawl settings.") &&
        r.message.includes(hint) && !r.state?.spent, "blocked transcript job " + endpoint, r);
    }
    const solo = run(curl("youtube/video/transcript?url=https://youtu.be/x"), { ...ROOMY, guard });
    assert(solo.raw === "" && solo.state.spent > 0, "standalone transcript reference passes", solo);
    expect(guard, job("youtube/video/transcript"), 3 * solo.state.spent);
  }),
  both("G1-2-N5-schedule-names", "any body or query name starting with schedule is a schedule (H-64 7)", guard => {
    const sched = /^SocialCrawl call not run: schedules aren't set up through Claude\./;
    const r = expect(guard, curl("search/everywhere", "POST", "keywords=a&max_credits=20&schedule[every]=1h&schedule[max_credits_per_run]=1000"), sched);
    assert(r.message.includes("This one would cost 1000 credits per run, 720000 per month."), "bracket keys read as one schedule", r);
    for (const [path, body] of [["search/everywhere", "keywords=a&max_credits=20&schedule.every=1h"],
      ["search/everywhere?schedule.every=1h", '{"keywords":"a","max_credits":20}'], ["search/everywhere?schedule_every=1h", '{"keywords":"a","max_credits":20}'],
      ["search/everywhere", '{"keywords":"a","max_credits":20,"Schedule":{"every":"1d"}}'], ["listening/streams", "keywords=a&schedule[every]=1h"]])
      expect(guard, curl(path, "POST", body), sched);
  }),
  both("G1-2-M2-listener-stop", "listening pause and DELETE are never refused for the session limit and are still counted (H-64 8)", guard => {
    const full = { budget: { sessionBudget: 20000 }, seedState: { spent: 20000 }, guard };
    for (const [method, path] of [["POST", "listening/streams/x1/pause"], ["DELETE", "listening/streams/x1"]]) {
      const solo = run(curl(path, method), { ...ROOMY, guard });
      assert(solo.raw === "" && solo.state.spent > 0, "counted at its floor", solo);
      const r = run(curl(path, method), full);
      assert(r.raw === "" && r.state.spent === 20000 + solo.state.spent, `${method} ${path} passes at a full limit and is counted`, r);
    }
    for (const cmd of [curl("listening/streams/x1/resume", "POST"), curl("listening/streams/x1/pause", "POST") + " && " + curl("amazon/shop")]) {
      const r = run(cmd, full);
      assert(r.decision === "deny" && /credit limit/.test(r.message), "other calls are still refused at a full limit", r);
    }
  }),

  // G1fix-guard-3 (H-79 items 1-6), each red at dcfdc99.
  both("G1-3-U1-refresh-of", "a reviews bulk job naming refresh_of is refused, body or query (H-79 1)", guard => {
    const text = "SocialCrawl call not run: Send the businesses as items instead of refresh_of. Nothing was sent and nothing was counted.";
    const bulk = (body, query = "") => curl("prism/reviews/bulk" + query, "POST", JSON.stringify(body));
    for (const [body, query] of [
      [{ platform: "google_maps", refresh_of: "job1", max_reviews_per_item: 100000 }],
      [{ platform: "google_maps", refresh_of: "job1", items: ["x"], max_reviews_per_item: 100000 }],
      [{ platform: "yelp", refresh_of: "job1", items: ["x"], max_reviews_per_item: 49, languages: "en" }],
      [{ platform: "google_maps", items: ["x"], max_reviews_per_item: 100 }, "?refresh_of=job1"],
      [{ platform: "google_maps", items: ["x"], max_reviews_per_item: 100, Refresh_Of: "job1" }],
      [{ platform: "google_maps", items: ["x"], max_reviews_per_item: 100 }, "?REFRESH_OF=job1"]]) {
      const r = expect(guard, bulk(body, query), /Send the businesses as items instead of refresh_of\./);
      assert(r.message === text, "exact H-79 refresh_of text", r);
    }
    expect(guard, bulk({ platform: "google_maps", items: ["x"], max_reviews_per_item: 100 }), 50);   // a plain job counts as before
  }),
  both("G1-3-U2-get-data", "curl -G data is read as the query curl sends, never as JSON (H-79 2)", guard => {
    const get = (path, data) => `curl -G "${V1}${path}" -d '${data}'`;
    // The reviewer's probe: the wire query carries max_credits=100000 (counted 500 at dcfdc99); H-81 refuses it.
    expect(guard, get("prism/creators", '{"k":"&max_credits=100000&keywords=a&"}'), /^SocialCrawl call not run: Send -G data as name=value pairs, not JSON\./);
    expect(guard, get("prism/creators", "keywords=a"), 500);   // plain -G data counts as before
    expect(guard, get("prism/creators", "keywords=a&max_credits=900"), 900);
    // -G is a plain call only on GET prism/creators and prism/discover, so the other checks run there.
    const hold = run(canonical(get("prism/creators", "keywords=a&async=true")), { ...ROOMY, ...holdOptions, guard });
    assert(hold.raw === "" && hold.state.holds.test?.nc === true, "-G wire async keeps the hold open", hold);
    expect(guard, get("prism/discover", "keywords=a&schedule_every=1h"), /^SocialCrawl call not run: schedules aren't set up through Claude\./);
    const blocked = run(get("prism/creators", "keywords=a&include=transcript"),
      { ...ROOMY, budget: { sessionBudget: 20000, transcripts: "block" }, guard });
    assert(blocked.decision === "deny" && blocked.message.startsWith("Transcripts are blocked in your SocialCrawl settings.") && !blocked.state?.spent,
      "-G wire include=transcript is a transcript call", blocked);
    // Checker F-1: -G data is decoded like the URL query, so a double-encoded name or value is still caught.
    for (const [path, data] of [["prism/creators", "keywords=a&include=%2574ranscript"], ["prism/discover", "keywords=a&include=%2574ranscript"]]) {
      const r = run(get(path, data), { ...ROOMY, budget: { sessionBudget: 20000, transcripts: "block" }, guard });
      assert(r.decision === "deny" && r.message.startsWith("Transcripts are blocked in your SocialCrawl settings.") && !r.state?.spent,
        "-G double-encoded transcript is locked like the URL query: " + path, r);
    }
  }),
  both("G1-3-U2-get-json", "-G data that looks like JSON is refused, raw or percent-decoded (H-81)", guard => {
    const text = "SocialCrawl call not run: Send -G data as name=value pairs, not JSON. Nothing was sent and nothing was counted.";
    for (const [path, data] of [["prism/creators", '{"keywords":"a","max_credits":100000}'], ["prism/discover", '  {"keywords":"a"}'],
      ["prism/creators", '[{"max_credits":100000}]'], ["prism/creators", '%7B"max_credits":100000}'], ["prism/discover", "%20%5B1%5D"],
      ["prism/creators", '%7B"max_credits":100000}%zz'], ["prism/discover", "%5B1%5D%zz"], ["prism/creators", "+%7B1}"]]) {   // checker F-3: a bad escape elsewhere does not hide it
      const r = expect(guard, `curl -G "${V1}${path}" -d '${data}'`, /^SocialCrawl call not run: Send -G data as name=value pairs, not JSON\./);
      assert(r.message === text, "exact H-81 text for " + data, r);
    }
    // Two -d pieces are already not a plain call: refused before H-81, nothing counted.
    expect(guard, `curl -G "${V1}prism/creators" -d keywords=a -d '{"max_credits":100000}'`, /not a plain `curl`/);
    expect(guard, `curl -G "${V1}prism/creators" -d 'keywords=%7Ba%7D'`, 500);   // a value with a brace is plain name=value data
    expect(guard, curl("prism/discover", "POST", '{"keywords":"a","max_credits":700}'), 700);   // without -G a JSON body is read as before
  }),
  both("G1-3-U3-semicolon-url", "a ; anywhere in the URL, path or query, is refused (H-79 3)", guard => {
    const tail = " Nothing was sent and nothing was counted.";
    const text = "SocialCrawl call not run: Send the URL without ;." + tail;
    // The reviewer's three query probes (500 / 41 / 30 at dcfdc99) and an async hold one.
    for (const path of ["prism/creators?keywords=a;max_credits=100000", "instagram/profile/posts?username=a;max_pages=50",
      "search/multi?query=a;expand=context", "amazon/shop?x=1;async=true", "prism/creators;v=1?keywords=x"]) {
      const r = expect(guard, curl(path), /^SocialCrawl call not run: Send the URL without ;\./);
      assert(r.message === text, "exact H-79 ; text for " + path, r);
    }
    const job = expect(guard, curl("prism/jobs", "POST", JSON.stringify({ endpoint: "instagram/profile/posts;max_pages=50", items: [{ username: "a" }] })),
      /^SocialCrawl call not run: Send the URL without ;\./);
    assert(job.message === text, "job endpoint uses the same text", job);
    expect(guard, curl("instagram/profile/posts?username=a%3Bb"), 41);   // an encoded ; is a value, counted as before
  }),
  both("G1-3-U3-get-data-semicolon", "a ; in curl -G data is refused like a ; in the URL (H-80)", guard => {
    const text = "SocialCrawl call not run: Send the URL without ;. Nothing was sent and nothing was counted.";
    // -G puts the data on the URL, so a ; there is in the URL too.
    for (const [path, data] of [["prism/creators", "keywords=a;max_credits=100000"], ["prism/discover", "keywords=a&x=1;async=true"],
      ["prism/creators", '{"k":";max_credits=100000"}']]) {
      const r = expect(guard, `curl -G "${V1}${path}" -d '${data}'`, /^SocialCrawl call not run: Send the URL without ;\./);
      assert(r.message === text, "exact H-80 text", r);
    }
    expect(guard, `curl -G "${V1}prism/creators" -d 'keywords=a%3Bb'`, 500);   // an encoded ; is a value
    expect(guard, `curl -X POST "${V1}search/everywhere" -d 'keywords=a;b&max_credits=20'`, 20);   // without -G the data is the body, not the URL
  }),
  both("G1-3-F1-transcript-job-text", "a job gated by an item parameter keeps the drop-the-parameter fix (H-79 4)", guard => {
    const blocked = { ...ROOMY, budget: { sessionBudget: 20000, transcripts: "block" }, guard };
    const job = (endpoint, items) => curl("prism/jobs", "POST", JSON.stringify({ endpoint, items }));
    const lead = "Transcripts are blocked in your SocialCrawl settings.";
    const r = run(job("youtube/video", [{ url: "https://youtu.be/x", include: "transcript" }]), blocked);
    assert(r.decision === "deny" && r.message.startsWith(lead + " Drop include=transcript and run the call again."), "item include=transcript keeps its fix", r);
    const route = run(job("youtube/video/transcript", [{ url: "https://youtu.be/x" }]), blocked);
    assert(route.decision === "deny" && route.message.startsWith(lead + " Use the 1-credit subtitles endpoint"), "route-gated job keeps today's text", route);
  }),
  both("G1-3-F2-monitor-schedules", "web monitor schedule fields follow the monitor rule; no 0-credit per-run figure (H-79 5)", guard => {
    const full = { budget: { sessionBudget: 20000 }, seedState: { spent: 20000 } };
    const ceiling = /^SocialCrawl call not run: this call has no computable ceiling and the session has reached its credit limit\./;
    for (const [method, path] of [["POST", "web/monitors"], ["PATCH", "web/monitors/m1"]])
      for (const field of [{ schedule_text: "every day" }, { schedule_cron: "0 9 * * *" }, { cadence_minutes: 60 }, { cadence: "daily" }, { Schedule_Text: "every day" }]) {
        const cmd = curl(path, method, JSON.stringify({ url: "https://example.org", ...field }));
        expect(guard, cmd, 0);
        expect(guard, cmd, ceiling, full);
      }
    expect(guard, curl("web/monitors", "POST", "url=https://example.org&schedule_text=every+day"), 0);
    // Checker F-2: every other schedule name, and schedule_text/cron off the web monitor routes, stay schedules.
    const sched = /^SocialCrawl call not run: schedules aren't set up through Claude\./;
    for (const [path, method, body] of [["listening/streams", "POST", "keywords=a&schedule_text=every+day"],
      ["search/everywhere", "POST", '{"keywords":"a","max_credits":20,"schedule_cron":"0 9 * * *"}'],
      ["web/monitors", "POST", '{"url":"https://example.org","schedule_every":"1h"}'],
      ["web/monitors/m1", "POST", '{"url":"https://example.org","schedule_text":"every day"}']])
      expect(guard, curl(path, method, body), sched);
    const text = "SocialCrawl call not run: schedules aren't set up through Claude. This one bills credits every time it runs. If you want it, set it up yourself in your SocialCrawl account. Nothing was sent and nothing was counted.";
    for (const body of ["keywords=a&schedule[every]=1h", "keywords=a&schedule[every]=weekly"]) {
      const r = expect(guard, curl("listening/streams", "POST", body), /schedules aren't set up through Claude/);
      assert(r.message === text && !/\b0 credits/.test(r.message), "no 0-credit per-run figure", r);
    }
  }),
  both("G1-3-F3-stop-calls", "a paused-status stream PATCH and a bulk cancel pass a full limit and are counted (H-79 6)", guard => {
    const full = { budget: { sessionBudget: 20000 }, seedState: { spent: 20000 }, guard };
    for (const [method, path, body] of [["PATCH", "listening/streams/x1", '{"status":"paused"}'],
      ["POST", "prism/reviews/bulk/x1/cancel"]]) {
      const solo = run(curl(path, method, body), { ...ROOMY, guard });
      assert(solo.raw === "", "counted at its floor", solo);
      const r = run(curl(path, method, body), full);
      assert(r.raw === "" && r.state.spent === 20000 + solo.state.spent, `${method} ${path} passes at a full limit and is counted`, r);
    }
    for (const body of ['{"status":"active"}', '{"keywords":"b"}', '{"status":"paused","status":"active"}', undefined]) {
      const r = run(curl("listening/streams/x1", "PATCH", body), full);
      assert(r.decision === "deny" && /credit limit/.test(r.message), "any other PATCH is still refused at a full limit: " + body, r);
    }
  }),
  both("G1-3b-N1-pause-body", "a stream pause stops spend only as a JSON body with one top-level status paused and no query status (H-83)", guard => {
    const full = { budget: { sessionBudget: 20000 }, seedState: { spent: 20000 }, guard };
    // E1, E2, E5: still pass a full limit, counted +50.
    for (const body of ['{"status":"paused"}', '{"status":"paused","keywords":"b"}', '{"status":" PAUSED "}']) {
      const r = run(curl("listening/streams/x1", "PATCH", body), full);
      assert(r.raw === "" && r.state.spent === 20050, "pause passes a full limit +50: " + body, r);
    }
    // E3, E4, E14 and the other shapes: refused at a full limit, nothing counted.
    for (const [path, body] of [["listening/streams/x1?status=paused", '{"draft":false,"depth":"full"}'], ["listening/streams/x1?status=paused"],
      ["listening/streams/x1", '{"opts":{"status":"paused"}}'], ["listening/streams/x1?status=paused", '{"status":"paused"}'],
      ["listening/streams/x1", "status=paused"], ["listening/streams/x1", '[{"status":"paused"}]'],
      ["listening/streams/x1", '{"status":"paused","status":"paused"}']]) {
      const r = run(curl(path, "PATCH", body), full);
      assert(r.decision === "deny" && /credit limit/.test(r.message) && r.state?.spent === 20000, "refused at a full limit: " + path + " " + body, r);
    }
    // E20, E21, E23: the bulk cancel stop is POST on exactly one job id.
    for (const [method, path] of [["POST", "prism/reviews/bulk/x/y/cancel"], ["POST", "prism/reviews/bulk//cancel"], ["GET", "prism/reviews/bulk/x1/cancel"]]) {
      const r = run(curl(path, method), full);
      assert(r.decision === "deny" && /credit limit/.test(r.message), `${method} ${path} is refused at a full limit`, r);
    }
  }),

  {
    id: "P2-all-rows-never-lower", desc: "compare every regenerated row with the shipped baseline",
    fn() {
      const start = Date.now();
      const originalEntries = JSON.parse(baselineCosts());
      const APPROVED_DECREASES = { [YELP]: "vendor lowered the label from 5-9 (5 credits per page) to 1-5 (1 credit per page) on 12.12" };
      const mutant = "GET synthetic/p2-underquote";
      assert(compareRow(mutant, 50, 8, { range: [1, 9] }, APPROVED_DECREASES, originalEntries) === mutant + ": 8 below required 9" &&
        !Object.hasOwn(APPROVED_DECREASES, mutant), "the absent-row approval must report a one-credit underquote");
      const [installed, scratch] = guards();
      assert(readFileSync(COSTS).equals(readFileSync(join(dirname(scratch), "costs.json"))), "installed and scratch costs differ");
      const prices = JSON.parse(readFileSync(join(dirname(scratch), "costs.json"), "utf8"));
      const [before, after] = [new Map(), new Map()];
      for (const method of new Set(catalogue.map(r => r.method))) {
        const group = catalogue.filter(r => r.method === method);
        for (let i = 0; i < group.length; i += 50) {
          const batch = group.slice(i, i + 50);
          sweep(baseGuard(), batch, before);
          sweep(installed, batch, after);
        }
      }
      for (const path of [...Object.keys(minimalPost), "cohorts/x1/queries"]) {
        const key = "POST " + path, want = NULL_RANGE_HOLDS[key];
        if (after.has(key)) assert(after.get(key) === want, key + " must hold " + want);
        else expect(installed, curl(path, "POST", sampleBody(path)), want);
      }
      const issues = [];
      for (const [key, count] of after) {
        const issue = compareRow(key, before.get(key), count, prices[key], APPROVED_DECREASES, originalEntries);
        if (issue) issues.push(issue);
      }
      const approved = Object.keys(APPROVED_DECREASES).filter(key => key !== YELP).sort();
      console.log(`    ${after.size} rows, ${(Date.now()-start)/1000}s; ${YELP}: ${APPROVED_DECREASES[YELP]}`);
      console.log(`    ${approved.length} class-approved rows: ${approved.join(", ")}`);
      assert(before.get("POST prism/profiles") === 250 && after.get("POST prism/profiles") === 250, "50 LinkedIn profiles must count exactly 250 on both sides");
      assert(before.size === 837 && after.size === 837 && !issues.length, issues.join("\n"));
      for (const guard of guards()) expect(guard, curl("prism/profiles", "POST", "{}"), /items/i);
    }
  },
  both("H25b-async-request", "only explicit async requests retain a canonical synchronous hold", guard => {
    for (const [suffix, body, header, nc] of [
      ["?async=true", undefined, "", true], ["", '{"async":true}', "", true],
      ["", "async=true", "", true], ["", undefined, '-H "Prefer: respond-async" ', true],
      ["?async=false", '{"nested":{"async":true}}', "", true],   // H-64 5 (deliberate): any async key
    ]) {
      const command = curl("amazon/shop" + suffix, "GET", body)
        .replace("curl ", 'curl -H "x-api-key: $SOCIALCRAWL_API_KEY" ' + header);
      const r = run(command, { ...ROOMY, guard, env: { SOCIALCRAWL_API_KEY: FAKE_KEY }, extra: { tool_use_id: "async" } });
      const hold = r.state?.holds?.async;
      assert(r.raw === "" && hold && Boolean(hold.nc) === nc, "unexpected async hold for " + command, r);
    }
  }),
  both("async-start", "each asynchronous start retains its open hold with canonical credentials", guard => {
    const keys = [...catalogue.filter(r => r.delivery === "async_job").map(r => [r.method, r.id]),
      ["GET","prism/jobs"], ["POST","prism/jobs"], ["GET","prism/creators"], ["GET","prism/discover"]];
    for (const [method, path] of keys) {
      const cmd = curl(path + "?max_credits=500", method, method === "POST" ? sampleBody(path) : undefined).replace("curl ", 'curl -H "x-api-key: $SOCIALCRAWL_API_KEY" ');
      const r = run(cmd, { ...ROOMY, guard, env: { SOCIALCRAWL_API_KEY: FAKE_KEY }, extra: { tool_use_id: "open" } });
      assert(r.exit === 0 && r.raw === "" && r.state?.holds?.open?.nc, method + " " + path + " must stay open", r);
    }
  }),
  {
    id: "P1-per-unit-row-never-below-ceiling",
    desc: "PROPERTY: with no quantity evidence in the command, every metered row is counted at least at its label ceiling, and every no-ceiling row is counted at exactly its stated maximum or 0, never an invented figure (D28a), silently within the limit",
    fn() {
      assert(JSON.stringify(ENTRIES["GET economy/imports"].range) === "[20,20]", "imports is flat at 20");
      const checked = [];
      for (const r of rows()) {
        const high = r.m.high;
        const res = invoke(r, "");
        if (typeof high !== "number" || !Number.isFinite(high)) {
          // A row the vendor's label gives no ceiling for (range null). It must not invent a
          // number: it counts its stated maximum, or 0 (D28a, a stated LIMIT), and passes.
          const want = STATED[r.key] || 0;
          assert(res.raw === "" && countOf(res.state) === want, `${r.key}: a no-ceiling row counts exactly ${want}, silently, read ${res.decision} / ${res.stateRaw}`, res);
          continue;
        }
        if (high > ROOMY.budget.sessionBudget) {
          assertOverBudget(res, high);
          checked.push(r.key);
          continue;
        }
        const quoted = countOf(res.state);
        assert(
          quoted !== null,
          `${r.key}: a priced per-unit call must record a numeric worst case, read ${res.stateRaw}`,
          res
        );
        assert(
          quoted >= high && res.raw === "",
          `${r.key}: quoted ${quoted} is BELOW the published ceiling ${high} with no quantity ` +
            `evidence in the command — that is the under-quote class this property exists to catch`,
          res
        );
        checked.push(r.key);
      }
      assert(checked.length >= 30, `expected every metered entry to be walked, checked ${checked.length}`);
    },
  },
  {
    id: "P2-quantity-params-never-discount",
    desc: "PROPERTY: no quantity-shaped query param can pull a metered quote below the row's label ceiling (the S2/D5 class)",
    fn() {
      for (const r of rows()) {
        const high = r.m.high;
        if (typeof high !== "number" || !Number.isFinite(high)) continue;
        const res = invoke(r, `?${QUANTITY_BLOB}`);
        if (high > ROOMY.budget.sessionBudget) {
          assertOverBudget(res, high);
          continue;
        }
        const quoted = countOf(res.state);
        assert(
          quoted !== null && quoted >= high,
          `${r.key}: quoted ${quoted} against a ${high} ceiling once quantity params were ` +
            `present — a param that is not a proven billing driver must never discount`,
          res
        );
      }
      // The exact regression the property was written for, stated as a number.
      const crawl = run(`curl -X POST "${V1}web/crawl?page=1&limit=10000" -d '{}'`, ROOMY);
      assert(
        countOf(crawl.state) === 10000,
        `web/crawl?page=1 must record 10000, read ${crawl.stateRaw}`,
        crawl
      );
    },
  },
  {
    id: "P3-verb-twin-names-whose-price",
    desc: "PROPERTY (D28a, A4): a free GET whose path has a no-ceiling entry on another verb (the path-only fallback) passes silently and counts 0, never that other verb's price",
    fn() {
      const twins = Object.entries(ENTRIES)
        .filter(([k, e]) => !k.startsWith("_") && !k.startsWith("GET ") && e && e.range === null)
        .map(([k]) => [k, `GET ${k.slice(k.indexOf(" ") + 1)}`])
        .filter(([, g]) => ENTRIES[g] && Array.isArray(ENTRIES[g].range) && ENTRIES[g].range[1] === 0);
      assert(twins.length > 0, "expected at least one no-ceiling entry with a free GET twin");
      for (const [key, get] of twins) {
        const res = run(`curl -s "${V1}${get.slice(4)}"`, NOLOCAL);
        assert(res.raw === "" && res.state && res.state.spent === 0,
          `${get}: passes silently and counts 0, never ${key}'s price, read ${res.decision} / ${res.stateRaw}`, res);
      }
    },
  },
]);
