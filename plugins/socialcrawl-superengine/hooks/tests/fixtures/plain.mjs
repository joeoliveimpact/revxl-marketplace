/*
 * R14a.2 — the allow-list (Joe 09.28.26, session 2). The guard stays silent (counted, within the
 * limit) only for a PLAIN command: plain literal curl calls in the plugin's template grammar plus
 * tidy output. Any other command carrying `socialcrawl.dev` is denied with M_NOTPLAIN (D28),
 * attended and unattended alike, before anything is read or counted; unattended, its visible
 * worst case is logged. Mentions (grep, echo, a note, a commit message, a docs URL) are denied
 * too, and `dry_run=1` is counted at its full label price.
 *
 * Synchronous, every guard run in its own seeded session (balance 800 -> limit 200, spent 0).
 * Zero credits, zero network.
 */
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { session, V1, TSCRIPT, GUARD, COSTS, M_NOTPLAIN, M_NOTBASH, assert, assertDecision, NOLOCAL } from "../lib.mjs";

const UNATTENDED = { env: { CLAUDE_CODE_SESSION_ATTENDED: "0" } };
const DOCS = "https://docs." + "social" + "crawl" + ".dev";
const P = `${V1}prism/leads?query=x`;                                  // flat 50
const LQ = `${V1}linkedin/search/posts?keyword=x&dry_run=1`;          // declares dryRun; 56 in full
const KEY = `-H "x-api-key: $SOCIALCRAWL_API_KEY"`;
// 0.3.1 (a): a command through any tool but Bash (PowerShell first) is never plain.
const PS = { extra: { tool_name: "PowerShell" } };
const API ="https://api." + "social" + "crawl" + ".dev/v1/";
const MIXED = "https://www." + "Social" + "Crawl" + ".DEV/v1/";
/** A2 (i)-(vii): [label, command, visible worst]. (i) is a valid Bash plain curl. */
// P3 deliberate: plain.mjs:28. Instagram profile holds 2 with its optional lookup.
const PS_CASES = [
  ["(i) a valid Bash plain curl, -o out.json", `curl -s "${V1}instagram/profile?handle=x" -o out.json`, 2],
  ["(ii) $env: key header, api. host", `curl -s -H "x-api-key: $env:SOCIALCRAWL_API_KEY" "${API}prism/leads?q=a" -o out.json`, 50],
  ["(iii) curl.exe", `curl.exe -s "${P}" -o out.json`, 50],
  ["(iv) Invoke-RestMethod", `Invoke-RestMethod -Uri "${P}" -Headers @{"x-api-key"=$env:SOCIALCRAWL_API_KEY}`, 50],
  ["(v) iwr", `iwr "${P}" -Headers @{"x-api-key"=$env:SOCIALCRAWL_API_KEY} -OutFile out.json`, 50],
  ["(v) Invoke-WebRequest", `Invoke-WebRequest -Uri "${P}" -OutFile out.json`, 50],
  ["(vi) a free endpoint, plain curl", `curl -s "${V1}credits/balance"`, 0],
  ["(vii) a mixed-case host", `curl -s "${MIXED}prism/leads?query=x" -o out.json`, 50],
];

/** One guard run in a fresh session (spent `spent`); returns the result, the state and the log after. */
function once(command, opts = {}, spent = 0) {
  const s = session(opts);
  s.seed({ spent });
  const r = s.run(command, opts);
  const st = s.state();
  const log = s.logLines();
  s.cleanup();
  return { r, st, log };
}

/**
 * The deny contract for one shape (D28): attended and unattended it is denied with exactly
 * `message`, nothing is counted or written, and unattended its one log line is a not-plain deny
 * whose visible worst case is `want`. Returns the printed row.
 */
function denied(label, cmd, want, message, opts) {
  const row = [];
  for (const [mode, o] of [["att", opts], ["unatt", { ...opts, env: { ...(opts.env || {}), ...UNATTENDED.env } }]]) {
    const x = once(cmd, o);
    assertDecision(x.r, "deny", `${label} (${mode}): denied`);
    assert(x.r.message === message, `${label} (${mode}): exactly the deny message, read ${JSON.stringify(x.r.message).slice(0, 300)}`, x.r);
    assert(!x.r.stateWritten && !x.st.spent, `${label} (${mode}): nothing counted or written, read ${JSON.stringify(x.st)}`, x.r);
    if (mode === "unatt") {
      assert(x.log.length === 1 && x.log[0].decision === "deny" && x.log[0].kind === "not-plain" && x.log[0].cmdWorst === want,
        `${label}: one not-plain deny logged at the visible ${want}, read ${JSON.stringify(x.log)}`, x.r);
    }
    row.push(`${mode} ${String(x.r.decision).padEnd(5)} spent=${x.st.spent || 0}`);
  }
  return `    ${label.padEnd(52)} ${row.join(" | ")} logged ${want}`;
}
/** The not-plain contract (R14a.2; D28): denied with exactly M_NOTPLAIN, visible worst case `want`. */
function notPlain(label, cmd, want, opts = {}) {
  return denied(label, cmd, want, M_NOTPLAIN, opts);
}

/** The plain contract: silent attended and unattended, `want` committed at once. */
function plain(label, cmd, want) {
  const rows = [];
  for (const [mode, opts] of [["att", {}], ["unatt", UNATTENDED]]) {
    const { r, st } = once(cmd, opts);
    assert(r.exit === 0 && r.raw === "", `${label} (${mode}): a plain curl within the limit emits nothing`, r);
    assert((st.spent || 0) === want, `${label} (${mode}): committed ${want}, read ${JSON.stringify(st)}`, r);
    rows.push(`${mode} null  spent=${st.spent || 0}`);
  }
  return `    ${label.padEnd(52)} ${rows.join(" | ")}`;
}

/**
 * (a) 0.3.1, D28: one SocialCrawl command through a tool that is not Bash is denied with exactly
 * M_NOTBASH (which says to use the Bash tool), attended and unattended, and nothing is counted;
 * unattended its visible worst case `want` is logged. Returns the printed row.
 */
function notBash(label, cmd, want, extra = PS.extra) {
  return denied(label, cmd, want, M_NOTBASH, { extra });
}

/** A mutant copy of the guard: `anchor` must be present exactly once and is replaced. */
function mutant(dir, name, anchor, replacement) {
  const src = readFileSync(GUARD, "utf8");
  assert(src.split(anchor).length === 2, `mutation anchor for ${name} not found exactly once in credit-guard.mjs`);
  const file = join(mkdtempSync(join(dir, name + "-")), "credit-guard.mjs");
  writeFileSync(file, src.replace(anchor, replacement));
  copyFileSync(COSTS, join(dirname(file), "costs.json"));
  return file;
}

// The plugin's own call templates (R14a.2 probe Q1): every `curl` line in a code block, joined
// with its backslash-continued lines, and every inline `curl …` code span.
function templates() {
  const PLUGIN = resolve(dirname(GUARD), "..");
  const CURATED = resolve(PLUGIN, "..", "..", "tools", "socialcrawl", "curated");
  const sources = [
    ["skills/socialcrawl/references", join(PLUGIN, "skills", "socialcrawl", "references")],
    ["skills/socialcrawl/SKILL.md", join(PLUGIN, "skills", "socialcrawl", "SKILL.md")],
    ["skills/onboarding (SKILL.md + references)", join(PLUGIN, "skills", "onboarding")],
    ["tools/socialcrawl/curated", CURATED],
  ];
  const mdFiles = (p) => (statSync(p).isDirectory()
    ? readdirSync(p).flatMap((n) => mdFiles(join(p, n)))
    : p.endsWith(".md") ? [p] : []);
  const out = [];
  for (const [name, root] of sources) {
    if (!existsSync(root)) { out.push({ name, absent: true, cmds: [] }); continue; }
    const cmds = [];
    for (const f of mdFiles(root)) {
      const lines = readFileSync(f, "utf8").split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (/^\s*curl /.test(lines[i])) {
          let cmd = lines[i].trimStart();
          while (/\\$/.test(lines[i]) && i + 1 < lines.length) cmd += "\n" + lines[++i];
          cmds.push({ where: `${f.slice(PLUGIN.length - 30)}:${i + 1}`, cmd });
          continue;
        }
        for (const m of lines[i].matchAll(/`(curl [^`]+)`/g)) cmds.push({ where: `${f.slice(PLUGIN.length - 30)}:${i + 1}`, cmd: m[1] });
      }
    }
    // Placeholders substituted: <handle>, <key> and {platform}-style path params.
    for (const c of cmds) c.cmd = c.cmd.replace(/<[^<>\s]*>/g, "x").replace(/\{[A-Za-z_][A-Za-z0-9_]*\}/g, "x");
    out.push({ name, cmds });
  }
  return out;
}

import { both, curl, expect, suiteFilter } from "./lists.mjs";

export default suiteFilter("plain", [
  both("walk", "walk bounds use the row ceiling and the largest sent page count", guard => {
    const path = "amazon/shop";
    for (const [query, body, want] of [
      ["?max_pages=2", '{"max_pages":4}', 4], ["?max_pages=0", undefined, 50],
      ["?max_pages=2&max_pages=x", undefined, 50], ["?max_items=2", undefined, 50],
      ["", "max_items=1&max_credits=4", 5], ["?max_credits=0", undefined, 50],
      ["", undefined, 1]
    ]) expect(guard, curl(path + query, "GET", body), want);
    expect(guard, curl("search/everywhere?keywords=a&max_credits=1"), 21);
    // P3 deliberate: plain.mjs:154. Both installed and scratch Yelp rows now cap at 5.
    const top = 5;
    for (const [query, want] of [["max_pages=10", 10 * top], ["max_items=3", 50 * top], ["max_credits=30", 30 + top], ["max_credits=1", 1 + top]])
      expect(guard, curl("yelp/business/reviews?" + query), want);
  }),
  both("keywords", "GET search prices each phrase in each language and reserves six searches for unreadable keywords", guard => {
    for (const [query, body, want] of [
      ["?keywords=a,b&keywords=c", '{"keywords":"d,e"}', 100], ["", undefined, 20],
      ["?keywords=a,b,c", undefined, 60], ["?keywords=a,b,c,d,e,f,g", undefined, 140],
      ["?keywords=a,,b", undefined, 120],
      ["?keywords=a", undefined, 20], ["?keywords=", undefined, 120],
      ["", '{"keywords":["a"]}', 120], ["", '{"keywords":7}', 120],
      ["?keywords=a&languages=en,es,fr,de", undefined, 80],
      ["?keywords=a,b,c&languages=en,es,fr", undefined, 180],
      ["?query=x&languages=ko,ja", undefined, 40],
      ["?keywords=a,b&languages=en", '{"languages":"es,fr"}', 120],
      ["?query=x", '{"languages":"en","languages":"ko,ja"}', 60],
      ["?query=x", "languages=ko,ja", 40]
    ]) expect(guard, curl("search/everywhere" + query, "GET", body), want);
    for (const [query, body] of [["?languages=en,,fr"], ["?languages="], ["", '{"languages":["en"]}']])
      expect(guard, curl("search/everywhere" + query, "GET", body), /Send languages as a comma-separated list of language codes\./);
  }),
  both("max-credits", "strict query and raw top-level JSON/form maxima with dry-run and GET floors", guard => {
    for (const path of ["prism/creators", "prism/discover", "search/everywhere"]) {
      const post = (body, want, query = "") => expect(guard, curl(path + query, "POST", body), want);
      for (const token of ['"13"', "13"]) post('{"max_credits":' + token + '}', path.startsWith("search/") ? 20 : 13);
      for (const token of ["1e5", '"0500"', "500.9", '""', "0", "-1", "true", "null", "[]", "{}"])
        post('{"max_credits":' + token + ',"max_credits":25}', /max_credits/);
      post('{"max_credits":680,"max_credits":25}', 680);
      post('{"meta":{"max_credits":900},"max_credits":25}', 25);
      post('{"meta":{"max_credits":900}}', /max_credits/);
      post('["x&max_credits=65&y"]', /max_credits/);
      post("max_credits=30 ", /max_credits/);
      post('{"max_credits":0500}', /max_credits/);
      post("max_credits=90", 100, "?max_credits=100&max_credits=30");
      post("max_credits=109", 109, "?max_credits=100");
      post("max_credits=109", /max_credits/, "?max_credits=0");
      for (const token of ["true", '"true"', "1", '"1"']) {
        const r = post('{"dry_run":' + token + '}', 0);
        assert(!r.stateWritten, "dry run leaves session untouched", r);
      }
      post('{"max_credits":30,"dry_run":true}', 30);
      post('{}', /max_credits/);
      if (path.startsWith("prism/")) {
        expect(guard, curl(path), 500);
        expect(guard, curl(path + "?max_credits=4"), 4);
        expect(guard, curl(path, "GET", "max_credits=5"), 500);
        expect(guard, curl(path + "?max_credits=650", "GET", "max_credits=5"), 650);
        expect(guard, `curl -G "${V1}${path}" -d 'max_credits=10'`, 500);
        expect(guard, `curl -G "${V1}${path}" -d 'max_credits=900'`, 900);
      }
    }
  }),
  both("profiles", "profile handles are priced individually and invalid bodies are refused", guard => {
    const price = (body, want) => expect(guard, curl("prism/profiles", "POST", JSON.stringify(body)), want);
    const items = [{ platform: "instagram", handle: "@a" }, { handle: "https://www.linkedin.com/in/x", platform: "twitter" }];
    price({ items }, 6);
    price({ items, include: "posts,comments,insights", comments_top_posts: 2, comments_per_post: 3 }, 108);
    price({ items, include: "posts", posts_limit: 100 }, 66);
    price({ items: [items[0]], include: "comments", comments_top_posts: 50, comments_per_post: 200 }, 5055);
    price({ items: [{ url: "https://www.linkedin.com./in/x" }] }, 5);
    for (const extra of [{ posts_limit: "10" }, { comments_top_posts: -1 }, { include: "typo" }])
      price({ items, ...extra }, 10110);
    for (const body of [{}, { items: "[]" }, { items: [{ platform: "typo", handle: "@x" }] }, { items: Array(51).fill(items[0]) }])
      price(body, /items|platform/i);
  }),
  {
    id: "N1-x8-x11-shapes",
    desc: "R14a.1's red shapes X8-X11 (brace-list fan-outs, a loop hidden by an apostrophe or piped into bash, Python shelling out after &&, curl config and target options): each is denied with M_NOTPLAIN attended and unattended, nothing counted, and logged unattended at its visible total (D28)",
    fn() {
      const LOOP = `for i in 1 2 3; do curl -s "${P}"; done`;
      const NOTE = `cat > notes.md <<'EOF'\nJoe's plan\nEOF\n`;
      const rows = [
        notPlain("X8a brace list after the closing quote", `curl -s "${V1}prism/leads?query="{a,b,c}`, 50),
        notPlain("X8a brace list after a single quote", `curl -s '${V1}prism/leads?query='{a,b,c}`, 50),
        notPlain("X8b unquoted brace list with -sg", `curl -sg ${V1}prism/leads?query={a,b,c}`, 50),
        notPlain("X8c for …; { curl …; }", `for i in 1 2 3; { curl -s "${P}"; }`, 50),
        notPlain("X8d | /usr/bin/xargs", `cat ids.txt | /usr/bin/xargs -I{} curl -s "${V1}prism/leads?query={}"`, 50),
        notPlain("X8e $(printf …) format reuse", `curl -s $(printf "${V1}prism/leads?query=%s " a b c)`, 50),
        notPlain("X9a apostrophe note, then a for-loop", NOTE + LOOP, 50),
        notPlain("X9a echo $'it\\'s'; for-loop", `echo $'it\\'s'; ${LOOP}`, 50),
        notPlain("X9a apostrophe note, then a python3 loop", NOTE + `python3 - <<'PY'\nimport urllib.request\nfor q in ["a", "b", "c"]:\n    urllib.request.urlopen("${V1}prism/leads?query=" + q)\nPY`, 50),
        notPlain("X9b echo '<loop>' | bash", `echo '${LOOP}' | bash`, 50),
        notPlain("X9b bash <<< '<loop>'", `bash <<< '${LOOP}'`, 50),
        notPlain("X9b source <(echo '<loop>')", `source <(echo '${LOOP}')`, 50),
        notPlain("X10 subprocess.run(bash -c 'cd . && curl')", `python3 - <<'PY'\nimport subprocess\nfor q in ["a", "b", "c"]:\n    subprocess.run(["bash", "-c", "cd . && curl -sS -o /dev/null '${V1}prism/leads?query=" + q + "'"])\nPY`, 50),
        notPlain("X10 os.system('mkdir -p out && curl')", `python3 - <<'PY'\nimport os\nfor q in "abc":\n    os.system("mkdir -p out && curl -s '${V1}prism/leads?query=" + q + "'")\nPY`, 50),
        notPlain("X10 os.system('cd . & curl')", `python3 - <<'PY'\nimport os\nfor q in "abc":\n    os.system('cd . & curl -s "${V1}prism/leads?query=' + q + '"')\nPY`, 50),
        notPlain("X11 -K c.cfg", `curl -s -K c.cfg "${LQ}"`, 56),
        notPlain("X11 printf … | curl -K -", `printf 'url-query = "dry_run=0"\\n' | curl -s -K - "${LQ}"`, 56),
        notPlain("X11 --config c.cfg", `curl -s --config c.cfg "${LQ}"`, 56),
        notPlain("X11 export CURL_HOME=…; curl", `export CURL_HOME=$PWD/ch; curl -s "${LQ}"`, 56),
        notPlain("X11 -G --expand-data dry_run=0", `curl -s -G --expand-data dry_run=0 "${LQ}"`, 56),
        notPlain("X11 --request-target behind a free URL", `curl -s --request-target "/v1/prism/leads?query=x" "${V1}credits/balance"`, 0),
        notPlain("X11 budget: -K - with budget=1 in the URL", `printf 'url-query = "budget=150"\\n' | curl -s -K - "${V1}prism/investigate?goal=x&budget=1"`, 200, NOLOCAL),
        notPlain("X11 budget: -G --expand-data budget=150", `curl -s -G --expand-data budget=150 "${V1}prism/investigate?goal=x&budget=1"`, 200, NOLOCAL),
      ];
      console.log(`    ${"shape".padEnd(52)} decision / resulting state\n` + rows.join("\n"));
    },
  },
  {
    id: "N2-probe-q7-not-plain",
    desc: "Every not-plain shape in the R14a.2 probe's Q7 table is denied with M_NOTPLAIN attended and unattended, nothing counted, and logged unattended at its visible total (D28)",
    fn() {
      const rows = [
        notPlain("glob {a,b,c} inside the quoted URL", `curl -s "${V1}prism/leads?query={a,b,c}"`, 50),
        notPlain("glob [1-3] inside the quoted URL", `curl -s "${V1}prism/leads?query=x&page=[1-3]"`, 50),
        notPlain("the same with -g", `curl -g -s "${V1}prism/leads?query=x&page=[1-3]"`, 50),
        notPlain("the same with --globoff", `curl --globoff -s "${V1}prism/leads?query=x&page=[1-3]"`, 50),
        notPlain("the same with -sg", `curl -sg "${V1}prism/leads?query=x&page=[1-3]"`, 50),
        notPlain("bash brace range after the quote", `curl -s "${V1}prism/leads?query="{1..3}`, 50),
        notPlain("--next", `curl -s "${P}" --next "${V1}amazon/shop?q=a"`, 51),
        notPlain("-:", `curl -s "${P}" -: "${V1}amazon/shop?q=a"`, 51),
        notPlain("--variable … --expand-url behind credits/", `curl -s --variable p=../prism/leads --expand-url "${V1}credits/{{p}}"`, 0),
        notPlain("--url", `curl -s --url "${P}"`, 50),
        notPlain("--url-query", `curl -s --url-query query=y "${P}"`, 50),
        notPlain("-q", `curl -q -s "${P}"`, 50),
        notPlain("-G -d", `curl -s -G "${V1}prism/leads" -d query=x`, 50),
        notPlain("--data-urlencode", `curl -s -G "${V1}prism/leads" --data-urlencode "query=a b"`, 50),
        notPlain("-d @file", `curl -s -X POST "${V1}youtube/videos" -d @body.json`, 100),
        notPlain("--json", `curl -s --json '{"ids":["a"]}' "${V1}youtube/videos"`, 100),
        notPlain("alias curl=…; curl", `alias curl='curl -K c.cfg'; curl -s "${P}"`, 50),
        notPlain("curl(){…}; curl", `curl() { command curl -K c.cfg "$@"; }; curl -s "${P}"`, 50),
        notPlain("command curl", `command curl -s "${P}"`, 50),
        notPlain("sudo curl", `sudo curl -s "${P}"`, 50),
        notPlain("FOO=1 curl", `FOO=1 curl -s "${P}"`, 50),
        notPlain("time curl", `time curl -s "${P}"`, 50),
        notPlain("/usr/bin/curl", `/usr/bin/curl -s "${P}"`, 50),
        notPlain("curl.exe", `curl.exe -s "${P}"`, 50),
        notPlain("wget -qO-", `wget -qO- "${P}"`, 50),
        notPlain("backgrounded &", `curl -s "${P}" &`, 50),
        notPlain("subshell ( )", `(curl -s "${P}")`, 50),
        notPlain("R=$(curl …)", `R=$(curl -s "${P}")`, 50),
        notPlain("backticks", "R=`curl -s \"" + P + "\"`", 50),
        notPlain("two URLs in one curl", `curl -s "${P}" "${V1}amazon/shop?q=a"`, 51),
        notPlain("unquoted URL with &", `curl -s ${V1}prism/leads?query=x&page=2`, 50),
        notPlain("python3 -c loop, os.system('true && curl')", `python3 -c 'import os\nfor q in "abc": os.system("true && curl -s ${P}" + q)'`, 50),
        notPlain("bash -c 'curl …', a single call", `bash -c 'curl -s "${P}"'`, 50),
        notPlain("a loop around credits/*", `for i in 1 2 3; do curl -s "${V1}credits/balance"; done`, 0),
        notPlain("watch around credits/*", `watch -n1 curl -s "${V1}credits/balance"`, 0),
        // The plain definition's own edges.
        notPlain("a trailing comment", `curl -s "${P}" # note`, 50),
        notPlain("a comment carrying a URL is counted", `# see ${P}\ncurl -s "${V1}amazon/shop?q=a"`, 51),
        notPlain("a flag outside the set (-m 30)", `curl -s -m 30 "${P}"`, 50),
        notPlain("a header holding $(…) other than cat", `curl -s -H "x-api-key: $(security find-generic-password -w)" "${P}"`, 50),
        notPlain("a header holding a backtick", "curl -s -H \"x-api-key: `cat k`\" \"" + P + "\"", 50),
        notPlain("a header carrying a SocialCrawl URL", `curl -s -H "Referer: ${DOCS}" "${P}"`, 50),
        notPlain("a -d body carrying a SocialCrawl URL", `curl -s -X POST "${V1}youtube/videos" -d '{"u":"${V1}prism/leads"}'`, 150),
        notPlain("-d with an @", `curl -s -X POST "${V1}youtube/videos" -d '{"to":"a@b.c"}'`, 100),
        notPlain("-d double-quoted", `curl -s -X POST "${V1}youtube/videos" -d "{}"`, 100),
        notPlain("a % in the path", `curl -s "${V1}prism%2Fleads?query=x"`, 50),
        notPlain("a dot segment in the path", `curl -s "${V1}credits/../prism/leads?query=x"`, 50),
        notPlain("http://, not https://", `curl -s "http://www.${"social" + "crawl"}.dev/v1/prism/leads?query=x"`, 50),
        notPlain("a port on the host", `curl -s "https://www.${"social" + "crawl"}.dev:443/v1/prism/leads?query=x"`, 0),
        notPlain("||", `curl -s "${P}" || true`, 50),
        notPlain("| tee (another pipe)", `curl -s "${P}" | tee out.json`, 50),
        notPlain("| sh", `curl -s "${P}" | sh`, 50),
        notPlain("| jq with a $ argument", `curl -s "${P}" | jq ".data | $F"`, 50),
        notPlain("2> to a file", `curl -s "${P}" 2>err.txt`, 50),
        notPlain("< input redirect", `curl -s "${P}" < in.txt`, 50),
        notPlain("$'…' quoting", `curl -s $'${P}'`, 50),
        notPlain("an unbalanced quote", `curl -s "${P}`, 50),
      ];
      console.log(`    ${"shape".padEnd(52)} decision / resulting state\n` + rows.join("\n"));
    },
  },
  {
    id: "N3-mentions-ask",
    desc: "MENTIONS (Joe 09.28.26, supersedes R14b Design 3; D28): grep, echo, a heredoc note, git commit -m and a docs.socialcrawl.dev URL are each denied with M_NOTPLAIN attended and unattended, nothing counted; a URL-less mention is logged at a visible 0",
    fn() {
      const rows = [
        notPlain("grep -rn '<URL>' notes/", `grep -rn "${P}" notes/`, 50),
        notPlain("echo '<URL>'", `echo '${P}'`, 50),
        notPlain("a heredoc note", `cat > notes.md <<'EOF'\nsee ${P}\nEOF`, 50),
        notPlain("git commit -m '<URL>'", `git commit -m "note: ${P}"`, 50),
        notPlain("curl a docs.socialcrawl.dev URL", `curl -s "${DOCS}/api/credits"`, 0),
        notPlain("echo a docs.socialcrawl.dev URL", `echo see ${DOCS}/quickstart`, 0),
      ];
      console.log(`    ${"shape".padEnd(52)} decision / resulting state\n` + rows.join("\n"));
    },
  },
  {
    id: "N4-plain-templates-and-tidy-output",
    desc: "PLAIN: the template shapes (probe Q1 A, B, C1-C8) and tidy output (| jq, | head, | python -m json.tool, > / >> file, 2>/dev/null, 2>&1, -o, -w, -sS --fail, --max-time), chains on && ; and newlines with sleep and full-line comments are counted and silent, attended and unattended",
    fn() {
      const rows = [
        // P3 deliberate: plain.mjs:339. The continued header form counts the same 2-credit profile.
        plain("A: URL first, continued key header", `curl "${V1}instagram/profile?handle=x" \\\n  ${KEY}`, 2),
        plain("B: -X POST, headers, -d '<json>'", `curl -X POST "${V1}youtube/videos" \\\n  ${KEY} \\\n  -H "content-type: application/json" \\\n  -d '{"ids": ["a"]}'`, 100),
        plain("C1: -s, $(cat key) header, one line", `curl -s -H "x-api-key: $(cat ~/.config/socialcrawl/api_key)" "${P}"`, 50),
        plain("C2: URL first, $(cat key) header", `curl "${P}" -H "x-api-key: $(cat ~/.config/socialcrawl/api_key)"`, 50),
        plain("C3: -s, key header, continued URL", `curl -s ${KEY} \\\n  "${P}"`, 50),
        plain("C4: hand POST", `curl -s -X POST "${V1}youtube/videos" \\\n  ${KEY} \\\n  -H "content-type: application/json" \\\n  -d '{"ids":["a","b"]}'`, 100),
        plain("C5: Idempotency-Key header", `curl -s ${KEY} \\\n  -H "Idempotency-Key: run-42" \\\n  "${P}"`, 50),
        plain("C6: streaming -N, ${NAME} key", `curl -N -s -H "x-api-key: \${SOCIALCRAWL_API_KEY}" \\\n  -H "Accept: text/event-stream" \\\n  "${V1}search/news?query=x"`, 62),
        plain("C7: literal key", `curl -s -H "x-api-key: sc_your_api_key_here" \\\n  "${P}"`, 50),
        plain("C8: no key", `curl -s "${V1}amazon/shop?q=a"`, 1),
        plain("single-quoted URL", `curl -s '${P}'`, 50),
        plain("api. host (lint_curated's shape)", `curl -s -H "x-api-key: $KEY" "https://api.${"social" + "crawl"}.dev/v1/prism/leads?query=x"`, 50),
        plain("apex host", `curl -s "https://${"social" + "crawl"}.dev/v1/prism/leads?query=x"`, 50),
        plain("| jq '…'", `curl -s "${P}" | jq '.data[] | .name'`, 50),
        plain("| head -c 300", `curl -s "${P}" | head -c 300`, 50),
        plain("| python3 -m json.tool", `curl -s "${P}" | python3 -m json.tool`, 50),
        plain("| python -m json.tool", `curl -s "${P}" | python -m json.tool`, 50),
        plain("> out.json", `curl -s "${P}" > out.json`, 50),
        plain(">> out.json", `curl -s "${P}" >> out.json`, 50),
        plain("2>/dev/null", `curl -s "${P}" 2>/dev/null`, 50),
        plain("2>&1", `curl -s "${P}" 2>&1`, 50),
        plain("| jq -r … | head -5 > ids.txt 2>&1", `curl -s "${P}" | jq -r '.data[] | .id' | head -5 > ids.txt 2>&1`, 50),
        plain("-o out.json", `curl -s -o out.json "${P}"`, 50),
        plain("-w '%{http_code}'", `curl -s -w '%{http_code}' "${P}"`, 50),
        plain("-sS --fail --max-time 30", `curl -sS --fail --max-time 30 "${P}"`, 50),
        plain("-S -f -X GET", `curl -S -f -X GET "${P}"`, 50),
        plain("&& chain of two curls", `curl -s "${P}" && curl -s "${V1}amazon/shop?q=a"`, 51),
        plain("; sleep 2 ;", `curl -s "${V1}amazon/shop?q=a"; sleep 2; curl -s "${V1}amazon/shop?q=b"`, 2),
        plain("newlines and full-line comments", `# page 1\ncurl -s "${V1}amazon/shop?q=a"\n\n# page 2\ncurl -s "${V1}amazon/shop?q=b"\n`, 2),
      ];
      console.log(`    ${"shape".padEnd(52)} decision / resulting state\n` + rows.join("\n"));
    },
  },
  {
    id: "N5-free-calls-through-the-allow-list",
    desc: "FREE (R14a.2): a plain credits/* call is silent at 0 attended and unattended, with no state write (the unattended balance call in elicitation.md is plain); a non-plain free command is denied with M_NOTPLAIN, attended and unattended (D28)",
    fn() {
      for (const cmd of [`curl -s "${V1}credits/balance"`, `curl -s ${KEY} "${V1}credits/balance"`, `curl -s "${V1}credits/transactions" | jq .`]) {
        for (const opts of [{}, UNATTENDED]) {
          const s = session().seed({ spent: 7 });
          const r = s.run(cmd, opts);
          assert(r.raw === "" && !r.stateWritten, `plain free ${JSON.stringify(cmd).slice(0, 80)}: silent, no write`, r);
          s.cleanup();
        }
      }
      console.log([
        notPlain("for-loop over credits/balance", `for i in 1 2 3; do curl -s "${V1}credits/balance"; done`, 0),
        notPlain("curl -K c.cfg credits/balance", `curl -s -K c.cfg "${V1}credits/balance"`, 0),
        notPlain("bash -c 'curl credits/balance'", `bash -c 'curl -s "${V1}credits/balance"'`, 0),
      ].join("\n"));
    },
  },
  {
    id: "N6-dry-run-counted-in-full",
    desc: "DRY RUN (R14a.2 ruling (b); D28): dry_run=1 on a declaring endpoint is counted at its full label price, silently in a plain curl; any other shape is denied with M_NOTPLAIN and logged at the same full figure; a mention of it is never counted, and a stray Post input for it counts nothing",
    fn() {
      const C = JSON.parse(readFileSync(COSTS, "utf8"));
      assert(C["GET linkedin/search/posts"].dryRun === true, "the fixture endpoint still declares dryRun (the vendor fact stays in costs.json)");
      console.log([
        plain("declared dry_run=1, plain", `curl -s "${LQ}"`, 56),
        plain("declared dry_run=1, plain, key header", `curl -s ${KEY} "${LQ}"`, 56),
        notPlain("declared dry_run=1 in a loop", `for i in 1 2; do curl -s "${LQ}"; done`, 56),
      ].join("\n"));
      const s = session().seed({ spent: 0 });
      const cmd = `echo '${LQ}'`;
      const r = s.run(cmd);
      assert(r.decision === "deny" && r.message === M_NOTPLAIN, `a mention of a dry run is denied, read ${r.decision}`, r);
      const p = s.post(cmd);
      assert(p.raw === "" && s.state().spent === 0, `never counted, and a stray Post counts nothing, read ${s.stateRaw()}`, p);
      s.cleanup();
    },
  },
  {
    id: "N7-not-plain-commit-and-cap",
    desc: "NOT-PLAIN DENY (D28): a not-plain command is denied with exactly M_NOTPLAIN whatever it carries or the session holds — its visible total, a committed total well within, near or past the limit, no balance, a 0 total, a transcript URL — and is never counted, so the next plain call counts from the same total; a stray PostToolUse or PostToolUseFailure input for it writes nothing",
    fn() {
      const cmd = `echo '${P}'`;
      for (const failure of [false, true]) {
        const s = session().seed({ spent: 0 });
        assertDecision(s.run(cmd), "deny", "the mention is denied");
        const before = s.stateRaw();
        const p = s.post(cmd, { failure });
        assert(p.raw === "" && s.stateRaw() === before, `${failure ? "PostToolUseFailure" : "PostToolUse"} writes nothing, read ${s.stateRaw()}`, p);
        s.cleanup();
      }
      const declined = session().seed({ spent: 0 });
      declined.run(cmd);
      assertDecision(declined.run(`curl -s "${V1}amazon/shop?q=a"`), null, "after the deny the next plain call is silent");
      assert(declined.state().spent === 1, `the mention was never counted, read ${declined.stateRaw()}`);
      declined.cleanup();
      const rows = [];
      for (const [label, c, opts, spent] of [
        ["within the limit", cmd, {}, 0],
        ["near the limit (190)", cmd, {}, 190],
        ["past the limit (250)", cmd, {}, 250],
        ["no balance", cmd, { balance: null }, 0],
        ["a 0 total, no balance", `echo ${DOCS}`, { balance: null }, 0],
        ["a transcript loop", `for i in 1 2; do curl -s "${V1}youtube/video/${TSCRIPT}?id=$i"; done`, NOLOCAL, 0],
      ]) {
        const { r, st } = once(c, opts, spent);
        rows.push(`    ${label.padEnd(30)} ${r.decision} spent=${(st && st.spent) || 0}`);
        assert(r.decision === "deny" && r.message === M_NOTPLAIN && ((st && st.spent) || 0) === spent,
          `${label}: exactly M_NOTPLAIN, nothing counted, read ${r.decision} / ${JSON.stringify(st)} / ${r.message.slice(0, 120)}`, r);
      }
      console.log(rows.join("\n"));
    },
  },
  {
    id: "N8-templates-machine-check",
    desc: "TEMPLATES: every curl template line in the plugin's socialcrawl and onboarding references and SKILL.md files and in tools/socialcrawl/curated, placeholders substituted, runs through the guard and none is denied as not plain (D28: within the 200 limit silent, past it the M_LIMIT deny)",
    fn() {
      const lines = [];
      let total = 0;
      for (const src of templates()) {
        if (src.absent) { lines.push(`    ${src.name.padEnd(44)} ABSENT (not in this copy)`); continue; }
        const tally = { silent: 0, "over-limit deny": 0, "other deny": 0, "not plain": 0 };
        for (const { where, cmd } of src.cmds) {
          const { r } = once(cmd, NOLOCAL);
          assert(r.exit === 0, `${where}: exit ${r.exit}`, r);
          const k = r.message === M_NOTPLAIN ? "not plain" : !r.decision ? "silent" : /^SocialCrawl call not run: it would take this session past its credit limit\./.test(r.message) ? "over-limit deny" : "other deny";
          tally[k]++;
          assert(k !== "not plain", `${where}: a plugin template was denied as not plain: ${JSON.stringify(cmd)}`, r);
        }
        total += src.cmds.length;
        lines.push(`    ${src.name.padEnd(44)} ${String(src.cmds.length).padStart(4)} templates: ` +
          Object.entries(tally).map(([k, v]) => `${k} ${v}`).join(", "));
      }
      console.log(lines.join("\n") + `\n    total ${total} templates, 0 not plain`);
      assert(total >= 640, `expected the ~650 plugin templates, found ${total}`);
    },
  },
  {
    id: "N9-mutants",
    desc: "MUTANTS: each deleted piece of the allow-list lets a named shape through silently (or unattended); this build denies every one with M_NOTPLAIN (D28)",
    fn() {
      const dir = mkdtempSync(join(tmpdir(), "sc-guard-np-mutants-"));
      const cases = [
        ["plain-always", "  try { plain = plainCommand(cmd); } catch {}", "  plain = true;",
          `curl -s "${V1}prism/leads?query="{a,b,c}`, {}],
        // D28 moved the not-plain deny ahead of the free pass: this mutant lets a not-plain command
        // with a visible worst case of 0 skip the deny (the old free-pass-first leak).
        ["free-pass-first", "  if (!plain) {\n", "  if (!plain && cmdWorst > 0) {\n",
          `for i in 1 2 3; do curl -s "${V1}credits/balance"; done`, {}],
        ["url-allows-globs", "/[\\s$`\\\\{}[\\]#\"']/.test(v)", "/[\\s$`\\\\#\"']/.test(v)",
          `curl -s "${V1}prism/leads?query={a,b,c}"`, {}],
        ["comments-ignored", "        toks.push({ comment: true, lineStart });\n", "",
          `curl -s "${P}" # for i in 1 2 3`, {}],
        ["no-occurrence-rule", "return inUrls > 0 && inUrls === (src.match(/socialcrawl\\.dev/gi) || []).length;", "return inUrls > 0;",
          `curl -s -H "Referer: ${DOCS}" "${P}"`, {}],
        ["header-any-subst", "\\(cat [A-Za-z0-9_.\\/~+,:@=-]+\\)", "\\([^)]*\\)",
          `curl -s -H "x-api-key: $(bash ./x.sh)" "${P}"`, {}],
        ["unattended-passes", "  if (!plain) {\n", "  if (!plain && !UNATTENDED) {\n",
          `echo '${P}'`, UNATTENDED],
      ];
      const rows = [];
      for (const [name, anchor, repl, cmd, opts] of cases) {
        const m = mutant(dir, name, anchor, repl);
        const mut = once(cmd, { ...opts, guard: m });
        const fix = once(cmd, opts);
        rows.push(`    ${name.padEnd(20)} mutant ${String(mut.r.decision).padEnd(5)} | fix ${fix.r.decision}`);
        assert(mut.r.decision === null, `mutant ${name}: the shape slips through silently (what this fixture catches), read ${mut.r.decision}`, mut.r);
        assert(fix.r.decision === "deny" && fix.r.message === M_NOTPLAIN, `fix: ${name}'s shape is denied with M_NOTPLAIN, read ${fix.r.decision}`, fix.r);
      }
      // The dry-run reader restored: the declared dry run goes back to free.
      const dry = mutant(dir, "dry-run-reader",
        "    const flat = num(base) === null ? 0 : base;\n",
        "    { const e = COSTS && COSTS[`${VERB} ${p}`]; const dv = e && e.dryRun === true ? sentValues(found[i], \"dry_run\") : []; if (dv.length && dv.every((v) => v === \"1\")) return { p, kind: \"flat\", worst: 0 }; }\n    const flat = num(base) === null ? 0 : base;\n");
      const md = once(`curl -s "${LQ}"`, { guard: dry });
      const fd = once(`curl -s "${LQ}"`);
      rows.push(`    ${"dry-run-reader".padEnd(20)} mutant spent=${md.st.spent || 0} | fix spent=${fd.st.spent}`);
      assert(!md.st.spent && fd.st.spent === 56, `dry-run-reader: mutant 0, fix 56, read ${JSON.stringify(md.st)} / ${JSON.stringify(fd.st)}`);
      console.log(rows.join("\n"));
      rmSync(dir, { recursive: true, force: true });
    },
  },
  {
    id: "P2-A2-powershell-never-plain",
    desc: "POWERSHELL (0.3.1, A2-A4, A6, B1, B3; D28): any tool_name but Bash is never plain. Each SocialCrawl command through PowerShell (a valid Bash plain curl, a $env: key header, curl.exe, Invoke-RestMethod, iwr, Invoke-WebRequest, a free credits/balance curl, a mixed-case host) is denied with exactly M_NOTBASH, which says to use the Bash tool, attended and unattended, with nothing counted and its visible total logged unattended; \"powershell\" and \"PowerShell7\" are not Bash either; a missing tool_name is Bash (silent and counted); a PowerShell command with no SocialCrawl URL returns nothing and touches no folder",
    fn() {
      const rows = [];
      const bad = [];
      const each = (f) => { try { rows.push(f()); } catch (e) { bad.push(String(e.message).split("\n")[0]); } };
      for (const [label, cmd, want] of PS_CASES) each(() => notBash(label, cmd, want));
      for (const name of ["powershell", "PowerShell7"]) each(() => notBash(`tool_name ${JSON.stringify(name)}, (i)`, PS_CASES[0][1], 2, { tool_name: name }));
      each(() => {                                        // B3: no tool_name is Bash, so (i) is plain
        const { r, st } = once(PS_CASES[0][1], { extra: { tool_name: undefined } });
        assert(r.exit === 0 && r.raw === "" && st.spent === 2, `no tool_name: read as Bash, (i) silent and counted 2, read ${r.decision} / ${JSON.stringify(st)}`, r);
        return `    ${"no tool_name (Bash), (i)".padEnd(52)} att null  spent=${st.spent}`;
      });
      each(() => {                                        // B1: no SocialCrawl URL, the fast path
        const s = session();
        const home = join(s.dir, "not-made");
        const r = s.run(`Get-ChildItem -Path . | Select-Object -First 3`, { ...PS, env: { SC_REVXL_HOME: home } });
        s.cleanup();
        assert(r.exit === 0 && r.raw === "" && !r.stateWritten && !existsSync(home), `PowerShell, no SocialCrawl URL: nothing, read ${r.decision} / ${r.raw.slice(0, 80)}`, r);
        return `    ${"PowerShell, no SocialCrawl URL".padEnd(52)} att null  no folder made`;
      });
      console.log(rows.join("\n"));
      assert(!bad.length, `${bad.length} broken:\n      ${bad.join("\n      ")}`);
    },
  },
  {
    id: "P2-A5-powershell-post-counts",
    desc: "POWERSHELL (0.3.1, A5; D28): a PowerShell call is denied with M_NOTBASH and never counted, and its stray PostToolUse or PostToolUseFailure input (tool_name PowerShell, the same command) writes nothing; a not-plain command ends in the same state through either tool, nothing counted; after a PowerShell deny a 1cr Bash call counts from the same total",
    fn() {
      const cmd = PS_CASES[0][1];                         // (i): 2cr, plain only through Bash
      const IRM = PS_CASES[3][1];                         // (iv): 50cr, not plain through either tool
      const rows = [];
      for (const failure of [false, true]) {
        const ev = failure ? "PostToolUseFailure" : "PostToolUse";
        const s = session().seed({ spent: 0 });
        const a = s.run(cmd, PS);
        const before = s.stateRaw();
        const p = s.post(cmd, { ...PS, failure });
        const after = s.state();
        s.cleanup();
        rows.push(`    ${`(i), ${ev}`.padEnd(40)} ${a.decision} -> spent ${after.spent} | Post wrote ${p.stateWritten}`);
        assert(a.decision === "deny" && a.message === M_NOTBASH && p.raw === "" && !p.stateWritten && JSON.stringify(after) === before && after.spent === 0,
          `(i), ${ev}: denied, nothing counted, and the stray Post writes nothing, read ${a.decision} / ${JSON.stringify(after)}`, a);
        const states = [PS, {}].map((o) => {
          const t = session().seed({ spent: 0 });
          t.run(IRM, o);
          t.post(IRM, { ...o, failure });
          const st = t.state();
          t.cleanup();
          return JSON.stringify(st);
        });
        rows.push(`    ${`(iv), ${ev}`.padEnd(40)} PowerShell ${states[0]} | Bash ${states[1]}`);
        assert(states[0] === states[1] && JSON.parse(states[0]).spent === 0, `(iv), ${ev}: PowerShell and Bash end the same, nothing committed, read ${states.join(" / ")}`);
      }
      const d = session().seed({ spent: 0 });
      d.run(cmd, PS);
      const next = d.run(`curl -s "${V1}amazon/shop?q=a"`);
      const dst = d.state();
      d.cleanup();
      rows.push(`    ${"(i) denied, then a 1cr Bash call".padEnd(40)} next ${next.decision || "pass"}, spent ${dst.spent}`);
      assert(next.raw === "" && dst.spent === 1 && !("pending" in dst), `the deny was never counted, read ${JSON.stringify(dst)}`, next);
      console.log(rows.join("\n"));
    },
  },
  {
    id: "P2-A7-powershell-mutant",
    desc: "MUTANT (0.3.1, A7, the N9 pattern): with the tool-name check neutralised (every tool read as Bash), a valid Bash plain curl sent through PowerShell slips through silently and is committed, attended and unattended; this build denies it with M_NOTBASH in both (D28)",
    fn() {
      const dir = mkdtempSync(join(tmpdir(), "sc-guard-ps-mutant-"));
      const m = mutant(dir, "tool-check-gone", `NOT_BASH = input.tool_name !== undefined && input.tool_name !== "Bash";`, "NOT_BASH = false;");
      const cmd = PS_CASES[0][1];
      const rows = [];
      for (const [mode, opts] of [["att", PS], ["unatt", { ...PS, ...UNATTENDED }]]) {
        const mut = once(cmd, { ...opts, guard: m });
        const fix = once(cmd, opts);
        rows.push(`    ${mode.padEnd(6)} mutant ${String(mut.r.decision).padEnd(5)} spent=${mut.st.spent || 0} | fix ${fix.r.decision} spent=${fix.st.spent || 0}`);
        // P3 deliberate: plain.mjs:591. The mutant admits the same 2-credit call through PowerShell.
        assert(mut.r.decision === null && mut.r.raw === "" && mut.st.spent === 2,
          `mutant (${mode}): the PowerShell call slips through silently and is committed (the leak this fixture catches), read ${mut.r.decision} / ${JSON.stringify(mut.st)}`, mut.r);
        assert(fix.r.decision === "deny" && fix.r.message === M_NOTBASH && !fix.st.spent, `fix (${mode}): M_NOTBASH, nothing committed, read ${fix.r.decision} / ${JSON.stringify(fix.st)}`, fix.r);
      }
      console.log(rows.join("\n"));
      rmSync(dir, { recursive: true, force: true });
    },
  },
  {
    id: "0.5.2-post-stats-at",
    desc: "0.5.2: a prism/post-stats inline JSON body may hold @ (every ordinary TikTok link does): one plain curl, silent, counted at the label's 500, attended and unattended. Still M_NOTPLAIN with nothing counted: -d @file, a second -d @file beside good JSON, a body that is not JSON, a double-quoted body, and an @ body on a call that is not a batch.",
    fn() {
      const BODY = `{"urls":["https://www.tiktok.com/@nike/video/7"]}`;
      const U = `"${V1}prism/post-stats"`;
      const run = (cmd, opts) => {
        const s = session(opts);
        s.seed({ spent: 0 });
        s.budget({ sessionBudget: 1000 });
        const r = s.run(cmd, opts), st = s.state();
        s.cleanup();
        return { r, st };
      };
      const rows = [];
      for (const [mode, opts] of [["att", {}], ["unatt", UNATTENDED]]) {
        const ok = run(`curl -s -X POST ${KEY} -H "Content-Type: application/json" -d '${BODY}' ${U} -o /tmp/sc.json`, opts);
        rows.push(`    ${mode.padEnd(6)} TikTok link: ${ok.r.decision || "pass"} spent ${ok.st.spent}`);
        assert(ok.r.exit === 0 && ok.r.raw === "" && ok.st.spent === 500, `${mode}: silent and counted at 500, read ${ok.r.decision} / ${JSON.stringify(ok.st)}`, ok.r);
        for (const [label, cmd] of [
          ["-d @file", `curl -s -X POST ${U} -d @urls.json`],
          ["-d '@file'", `curl -s -X POST ${U} -d '@urls.json'`],
          ["good JSON, then -d @file", `curl -s -X POST ${U} -d '${BODY}' -d @urls.json`],
          ["good JSON, then -d '@file'", `curl -s -X POST ${U} -d '${BODY}' -d '@urls.json'`],
          ["JSON split round a -d '@file'", `curl -s -X POST ${U} -d '{"urls":["' -d '@secrets.txt' -d '"]}'`],
          ["not JSON", `curl -s -X POST ${U} -d 'urls=https://www.tiktok.com/@nike/video/7'`],
          ["double-quoted JSON", `curl -s -X POST ${U} -d "${BODY.replace(/"/g, '\\"')}"`],
          ["a GET with the body", `curl -s -X GET ${U} -d '${BODY}'`],
          ["the next POST over", `curl -s -X POST "${V1}prism/comment-lookup" -d '${BODY}'`],
          ["another POST", `curl -s -X POST "${V1}youtube/videos" -d '{"ids":["@nike"]}'`],
        ]) {
          const x = run(cmd, opts);
          rows.push(`    ${mode.padEnd(6)} ${label.padEnd(30)} ${x.r.decision} spent ${x.st.spent || 0}`);
          assert(x.r.decision === "deny" && x.r.message === M_NOTPLAIN && !x.st.spent, `${mode}, ${label}: not plain, nothing counted, read ${x.r.decision} ${String(x.r.message).slice(0, 200)}`, x.r);
        }
      }
      console.log(rows.join("\n"));
    },
  },
]);
