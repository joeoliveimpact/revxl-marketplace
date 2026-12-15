#!/usr/bin/env node
/*
 * helper.mjs: the workspace-superengine mod's Node child. Plain Node, no dependencies.
 *
 *   node helper.mjs prune --dir <folder> --days <n> [--keep <session id>] [--max <n, default 50>]
 *     Removes the *.json files in <folder> whose `ts` is a number more than <days> days old, never <keep>.json, at most
 *     <max> in one run; an unreadable or unparseable file is left alone. <folder> must be an existing directory whose path
 *     ends with /.claude/<plugin name>/mod/sessions, the name matching [A-Za-z0-9_-]+. Prints exactly one JSON line and exits 0:
 *       {"ok":true,"removed":N}
 *       {"ok":false,"reason":"usage"}                           any other folder: nothing is removed
 *   node helper.mjs side --sid <session id> --dir <app data>/Claude/claude-code-sessions
 *     Crockpot: whether this session is a Desktop side session. Reads only the local_ records two folders below <dir>
 *     (account, then organization) changed in the last 12 hours, newest first, at most 200, and takes the first whose
 *     cliSessionId is <sid>. Side:
 *     its spawnedFrom has "sideSession":true, or it has a displayParentSessionId or a dispatchParentId, and it is not
 *     lineageDetached (desktop-record.md). Prints exactly one JSON line and exits 0:
 *       {"ok":true,"found":true,"side":true}   {"ok":true,"found":false,"side":false}   {"ok":false,"reason":"usage"}
 *   node helper.mjs --selftest
 *     Prunes folders in a temp folder and checks the usage answer; prints "selftest: N/N passed", exit 1 on any failure.
 *   Any other command prints {"ok":false,"reason":"usage"} and exits 0.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/* B17: the mod's sessions folder under its plugin's own name. */
const SESSIONS = /\/\.claude\/[A-Za-z0-9_-]+\/mod\/sessions$/;

function prune({ dir, days, keep, max }) {
  const isDir = (d) => { try { return statSync(d).isDirectory(); } catch { return false; } };
  if (typeof dir !== "string" || !SESSIONS.test(dir.replace(/\\/g, "/")) || !isDir(dir)) return { ok: false, reason: "usage" };
  const limit = Number.isFinite(max) && max >= 0 ? max : 50, now = Date.now();
  let removed = 0, names = [];
  try { names = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".json")).map((e) => e.name); } catch {}
  for (const name of names) {
    if (removed >= limit) break;
    if (keep && name === `${keep}.json`) continue;
    try {
      const ts = JSON.parse(readFileSync(join(dir, name), "utf8"))?.ts;
      if (typeof ts !== "number" || !Number.isFinite(ts) || !(now - ts > days * 86400000)) continue;
      unlinkSync(join(dir, name));
      removed++;
    } catch { /* left alone */ }
  }
  return { ok: true, removed };
}

const SID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

function side({ dir, sid }) {
  if (typeof sid !== "string" || !SID.test(sid) || typeof dir !== "string" || !dir) return { ok: false, reason: "usage" };
  const list = (d) => { try { return readdirSync(d, { withFileTypes: true }); } catch { return []; } };
  const since = Date.now() - 12 * 3600000, records = [];
  for (const a of list(dir)) if (a.isDirectory()) for (const o of list(join(dir, a.name))) if (o.isDirectory())
    for (const f of list(join(dir, a.name, o.name))) if (f.isFile() && /^local_.*\.json$/.test(f.name)) {
      const path = join(dir, a.name, o.name, f.name);
      try { const m = statSync(path).mtimeMs; if (m >= since) records.push({ path, m }); } catch {}
    }
  records.sort((x, y) => y.m - x.m);
  const mine = new RegExp(`"cliSessionId"\\s*:\\s*"${sid}"`);
  for (const r of records.slice(0, 200)) {
    let text = "";
    try { text = readFileSync(r.path, "utf8"); } catch { continue; }
    if (!mine.test(text)) continue;
    const spawned = /"spawnedFrom"\s*:\s*\{[^}]*"sideSession"\s*:\s*true/.test(text);
    const parent = /"(?:displayParentSessionId|dispatchParentId)"\s*:\s*"[^"]+"/.test(text);
    const detached = /"lineageDetached"\s*:\s*true/.test(text);
    return { ok: true, found: true, side: (spawned || parent) && !detached };
  }
  return { ok: true, found: false, side: false };
}

function args(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) {
    a[argv[i].slice(2)] = argv[i + 1];
    i++;
  }
  return a;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function selftest() {
  const dir = mkdtempSync(join(tmpdir(), "wse-helper-"));
  const me = fileURLToPath(import.meta.url);
  const checks = [];
  const check = (name, ok, detail) => { checks.push(ok); if (!ok) console.log(`FAIL ${name}: ${detail}`); };
  try {
    /* Runs this file as the mod does: a separate process, one JSON line expected on stdout. */
    const call = (argv) => {
      const r = spawnSync(process.execPath, [me, ...argv], { encoding: "utf8", windowsHide: true, timeout: 15000 });
      const lines = (r.stdout || "").split("\n").filter(Boolean);
      let json = null;
      try { json = lines.length === 1 ? JSON.parse(lines[0]) : null; } catch {}
      return { json, raw: r.stdout || "", status: r.status };
    };
    const DAY = 86400000, now = Date.now();
    const sessions = (home, name = "workspace-superengine") => { const d = join(dir, home, ".claude", name, "mod", "sessions"); mkdirSync(d, { recursive: true }); return d; };
    const put = (d, name, text) => writeFileSync(join(d, name), text);
    const prunes = (extra) => call(["prune", ...extra]);
    const s1 = sessions("h1");
    put(s1, "old-8d.json", JSON.stringify({ ts: now - 8 * DAY }));
    put(s1, "mid-6d.json", JSON.stringify({ ts: now - 6 * DAY }));
    put(s1, "mine.json", JSON.stringify({ ts: now - 8 * DAY }));
    put(s1, "corrupt.json", '{"ts":');
    put(s1, "old-8d.txt", JSON.stringify({ ts: now - 8 * DAY }));
    const p1 = prunes(["--dir", s1, "--days", "7", "--keep", "mine"]);
    const left1 = readdirSync(s1).sort();
    check("prune: an 8-day-old file is removed; 6-day-old, --keep, corrupt and non-json files are kept",
      p1.status === 0 && p1.json && p1.json.ok === true && p1.json.removed === 1
      && JSON.stringify(left1) === JSON.stringify(["corrupt.json", "mid-6d.json", "mine.json", "old-8d.txt"]), `${p1.raw.trim()} left=${JSON.stringify(left1)}`);

    const s2 = sessions("h2");
    for (let i = 0; i < 5; i++) put(s2, `old-${i}.json`, JSON.stringify({ ts: now - 8 * DAY }));
    const p2 = prunes(["--dir", s2, "--days", "7", "--max", "2"]);
    check("prune: --max 2 with 5 old files removes exactly 2",
      p2.status === 0 && p2.json && p2.json.ok === true && p2.json.removed === 2 && readdirSync(s2).length === 3, `${p2.raw.trim()} left=${readdirSync(s2).length}`);

    const s3 = join(dir, "elsewhere", "sessions");
    mkdirSync(s3, { recursive: true });
    put(s3, "old.json", JSON.stringify({ ts: now - 8 * DAY }));
    const p3 = prunes(["--dir", s3, "--days", "7"]);
    check("prune: a --dir without the mod's sessions suffix -> reason usage, nothing removed",
      p3.status === 0 && p3.json && p3.json.ok === false && p3.json.reason === "usage" && existsSync(join(s3, "old.json")), p3.raw);

    /* B17: the folder is named by the plugin, so a test build under another name prunes its own; a name outside
     * [A-Za-z0-9_-]+ is refused. */
    const s4 = sessions("h4", "wse-test");
    put(s4, "old.json", JSON.stringify({ ts: now - 8 * DAY }));
    const p4 = prunes(["--dir", s4, "--days", "7"]);
    const s5 = sessions("h5", "a.b");
    put(s5, "old.json", JSON.stringify({ ts: now - 8 * DAY }));
    const p5 = prunes(["--dir", s5, "--days", "7"]);
    check("prune: /.claude/wse-test/mod/sessions is pruned; /.claude/a.b/mod/sessions -> reason usage",
      p4.json && p4.json.ok === true && p4.json.removed === 1 && !existsSync(join(s4, "old.json"))
      && p5.json && p5.json.ok === false && p5.json.reason === "usage" && existsSync(join(s5, "old.json")), `${p4.raw.trim()} ${p5.raw.trim()}`);

    /* side: a side record, a top one, a detached one, an unknown id, and a bad id. */
    const recs = join(dir, "cc-sessions", "acct", "org");
    mkdirSync(recs, { recursive: true });
    put(recs, "local_a.json", JSON.stringify({ cliSessionId: "sid-side", spawnedFrom: { sessionId: "local_p", sideSession: true } }));
    put(recs, "local_b.json", JSON.stringify({ cliSessionId: "sid-top", spawnedFrom: { sessionId: "local_p" } }));
    put(recs, "local_c.json", JSON.stringify({ cliSessionId: "sid-cut", dispatchParentId: "local_p", lineageDetached: true }));
    put(recs, "local_d.json", JSON.stringify({ cliSessionId: "sid-disp", displayParentSessionId: "local_p" }));
    const sideOf = (sid) => call(["side", "--sid", sid, "--dir", join(dir, "cc-sessions")]).json;
    const want = { "sid-side": [true, true], "sid-top": [true, false], "sid-cut": [true, false], "sid-disp": [true, true], "sid-none": [false, false] };
    const got = Object.fromEntries(Object.keys(want).map((k) => [k, sideOf(k)]));
    check("side: sideSession and a parent id are side; a plain spawnedFrom, a detached one and an unknown id are not",
      Object.entries(want).every(([k, [found, isSide]]) => got[k] && got[k].ok === true && got[k].found === found && got[k].side === isSide), JSON.stringify(got));
    const bad = call(["side", "--sid", "../x", "--dir", join(dir, "cc-sessions")]);
    check("side: an id that is not a session id -> reason usage", bad.json && bad.json.ok === false && bad.json.reason === "usage", bad.raw);

    /* Any command but prune (the old search command included) and no command at all: the usage answer, exit 0. */
    const used = [call(["search", "--q", "hook"]), call([])];
    check("search or no command -> reason usage, exit 0",
      used.every((u) => u.status === 0 && u.json && u.json.ok === false && u.json.reason === "usage"), used.map((u) => u.raw.trim()).join(" "));
  } finally {
    for (let i = 0; i < 10; i++) { try { rmSync(dir, { recursive: true, force: true }); break; } catch { await sleep(200); } }
  }
  const passed = checks.filter(Boolean).length;
  console.log(`selftest: ${passed}/${checks.length} passed`);
  process.exitCode = passed === checks.length ? 0 : 1;
}

const argv = process.argv.slice(2);
if (argv[0] === "--selftest") await selftest();
else if (argv[0] === "prune") {
  const a = args(argv.slice(1));
  const r = prune({ dir: a.dir, days: Number(a.days), keep: a.keep, max: a.max === undefined ? 50 : Number(a.max) });
  process.stdout.write(JSON.stringify(r) + "\n");
  process.exitCode = 0;
} else if (argv[0] === "side") {
  const a = args(argv.slice(1));
  process.stdout.write(JSON.stringify(side({ dir: a.dir, sid: a.sid })) + "\n");
  process.exitCode = 0;
} else {
  process.stdout.write(JSON.stringify({ ok: false, reason: "usage" }) + "\n");
}
