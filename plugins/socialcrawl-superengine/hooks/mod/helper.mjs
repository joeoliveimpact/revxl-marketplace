#!/usr/bin/env node
/*
 * helper.mjs — the SocialCrawl mod's Node helper (0.4.1). The mod (register.tsx) runs it with
 * $.process.run, so the API key is read and sent in this separate process only, never inside the mod, where
 * fs.read and http.fetch are events another plugin can hook (D30 as amended by D36).
 *
 *   node helper.mjs balance          prints one JSON line: {"ok":true,"balance":<n>,"at":"<ISO UTC, whole seconds>"}
 *                                    or {"ok":false,"reason":"no-key"|"http"|"timeout"|"network"|"body"}
 *   node helper.mjs plan <paths>     returns planner steps for a JSON array of called paths
 *   node helper.mjs suggest <json>   records the shadow choice and returns its id or null
 *                                    requires socialcrawl-suggest-shadow.optin and keeps the newest 500 shadow lines
 *   node helper.mjs heartbeat <sid>  writes the N6 heartbeat file and prints nothing; a failure is skipped silently
 *   node helper.mjs budget-write <revxl> <json>
 *                                    saves sessionBudget (integer 1..20000 or null to delete) and/or transcripts
 *                                    ("block" or "allow"), no other keys, into <revxl>/socialcrawl-budget.json;
 *                                    omitted keys stay unchanged on an object or missing file; an existing garbled
 *                                    or non-object file defaults transcripts to "block" unless explicitly supplied, and
 *                                    prints one JSON line: {"ok":true,"budget":<the file as written>}
 *                                    or {"ok":false,"reason":"invalid"|"write"|"readback"|"busy"}
 *   node helper.mjs bugreport-write <revxl> <mode>   saves ask, auto or off and verifies the file
 *   node helper.mjs routes           prints {"ok":true,"routes":[...]} with available labels only, in order:
 *                                    "yt-dlp", "whisper" (files in absolute non-UNC PATH folders), "groq"
 *                                    (nonblank GROQ_API_KEY); never prints a key or PATH folder
 *
 * Both requests use ledger.mjs for the key and origin. The planner has its own exact path check.
 * The key is never printed, logged or written. Always exits
 * 0, through process.exitCode: an explicit exit after a fetch aborts with rc 127 on Node 24/Windows.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ledgerUrl, resolveKey } from "../ledger.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PLUGIN = "socialcrawl-superengine";
const WEEK = 7 * 24 * 60 * 60 * 1000;
const isoSeconds = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
const OWNER = "socialcrawl-budget-pane";
const valid = (v) => Number.isInteger(v) && v >= 1 && v <= 20000;   // credit-guard.mjs valid
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/* G:326: FF FE is UTF-16LE, else UTF-8 with one EF BB BF dropped. */
const decode = (b) => (b[0] === 0xff && b[1] === 0xfe ? b.toString("utf16le", 2) : b.toString("utf8", b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0));

function apiKey() {
  try {
    return resolveKey(process.env, homedir());
  } catch {
    return null;
  }
}

/* GET /v1/credits/balance (0 credits) with a 5 s timeout; a finite number at body.data.balance is a read. */
async function balance() {
  const key = apiKey();
  if (!key) return { ok: false, reason: "no-key" };
  let res;
  try {
    res = await fetch(ledgerUrl("/v1/credits/balance"), { headers: { "x-api-key": key }, signal: AbortSignal.timeout(5000) });
  } catch (e) {
    return { ok: false, reason: e && e.name === "TimeoutError" ? "timeout" : "network" };
  }
  if (!res.ok) return { ok: false, reason: "http" };
  try {
    const body = await res.json();
    const b = body && body.data ? body.data.balance : null;
    if (typeof b === "number" && Number.isFinite(b)) return { ok: true, balance: b, at: isoSeconds() };
  } catch (e) {
    if (e && e.name === "TimeoutError") return { ok: false, reason: "timeout" };
  }
  return { ok: false, reason: "body" };
}

export const PLAN_PATH = "/v1/utility/plan";

export function planUrl(path, query) {
  if (path !== PLAN_PATH) throw new Error("invalid plan path");
  if (typeof query !== "string" || !query || Array.from(query).length > 600) throw new Error("invalid plan query");
  const origin = new URL(ledgerUrl("/v1/credits/balance")).origin;
  const u = new URL(PLAN_PATH, origin);
  u.search = new URLSearchParams({ query }).toString();
  const keys = [...u.searchParams.keys()];
  if (u.pathname !== PLAN_PATH || keys.length !== 1 || keys[0] !== "query") throw new Error("invalid plan URL");
  return u.href;
}

function calledPaths(paths) {
  return Array.isArray(paths) ? paths.filter(p => typeof p === "string" && /^\/v1\/[^\s?#&=%]{1,200}$/.test(p)).slice(0, 20) : [];
}

export function queryOf(paths) {
  return Array.from(calledPaths(paths).join(", ")).slice(0, 600).join("") || null;
}

async function plan(paths) {
  if (!Array.isArray(paths)) return { ok: false, reason: "invalid" };
  const q = queryOf(paths);
  if (!q) return { ok: false, reason: "no-paths" };
  const key = apiKey();
  if (!key) return { ok: false, reason: "no-key" };
  let res;
  try {
    res = await fetch(planUrl(PLAN_PATH, q), { headers: { "x-api-key": key }, signal: AbortSignal.timeout(5000) });
  } catch (e) {
    return { ok: false, reason: e?.name === "TimeoutError" ? "timeout" : "network" };
  }
  if (!res.ok) return { ok: false, reason: "http" };
  try {
    const body = await res.json();
    const rows = Array.isArray(body?.steps) ? body.steps : body?.data?.steps;
    const steps = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(row?.method) || typeof row.path !== "string") continue;
      const path = row.path.replace(/^\/(?:v1\/)?/, "");
      if (/^[A-Za-z0-9_\-\/.@:]{1,200}$/.test(path)) steps.push(row.method + " " + path);
      if (steps.length === 10) break;
    }
    return { ok: true, steps };
  } catch (e) {
    return { ok: false, reason: e?.name === "TimeoutError" ? "timeout" : "body" };
  }
}

function appendShadow(file, line) {
  // Serialize appends with replacement so two completed picks cannot overwrite each other.
  const lock = file + ".lock";
  const deadline = performance.now() + 2000;
  for (;;) {
    try {
      writeFileSync(lock, "", { flag: "wx" });
      break;
    } catch (e) {
      if (e.code !== "EEXIST") {
        // Compaction is unavailable. Preserve the pick in the append-only file.
        appendFileSync(file, line);
        return;
      }
      // The pane times out the entire helper after 20 s. Recover a lock left by a killed helper.
      try { if (Date.now() - statSync(lock).mtimeMs > 60000) unlinkSync(lock); } catch {}
      if (performance.now() >= deadline) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  const tmp = file + "." + process.pid + ".tmp";
  try {
    let prior;
    try { prior = readFileSync(file, "utf8"); } catch {}
    // A hand-labelled final record may have no trailing newline.
    appendFileSync(file, prior && !prior.endsWith("\n") ? "\n" + line : line);
    try {
      const lines = prior ? prior.replace(/\n$/, "").split("\n") : [];
      if (lines.length >= 500) {
        writeFileSync(tmp, lines.slice(-499).join("\n") + "\n" + line);
        renameSync(tmp, file);
      }
    } catch {
      try { unlinkSync(tmp); } catch {}
    }
  } finally {
    try { unlinkSync(lock); } catch {}
  }
}

async function suggest(req) {
  const root = revxl();
  if (!root || !existsSync(join(root, "socialcrawl-suggest-shadow.optin"))) return { ok: false, reason: "off" };
  if (!isObj(req) || !Array.isArray(req.featured) || !req.featured.length || !req.featured.every(item =>
    isObj(item) && typeof item.id === "string" && /^[A-Za-z0-9_:\-]{1,80}$/.test(item.id) &&
    typeof item.name === "string" && item.name.length <= 120)) return { ok: false, reason: "invalid" };
  const featured = req.featured.map(({ id, name }) => ({ id, name }));
  const ids = new Set(featured.map(item => item.id));
  const haiku = Array.isArray(req.haiku) ? req.haiku.filter(id => ids.has(id)) : [];
  const sid = String(req.sid || "").replace(/[^a-z0-9_-]/gi, "") || "nosession";
  const paths = calledPaths(req.paths);
  if (!paths.length) return { ok: false, reason: "no-paths" };
  const planner = await plan(paths);
  let child;
  const dir = mkdtempSync(join(tmpdir(), "sc-suggest-"));
  try {
    const file = join(dir, "request.json");
    writeFileSync(file, JSON.stringify({ called: paths.map(p => p.slice(4)), planned: planner.steps ?? [], featured }));
    child = spawnSync(process.execPath, [join(ROOT, "hooks", "jev.mjs"), "suggest", file],
      { encoding: "utf8", timeout: 8000, env: process.env });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  if (child.signal || child.error?.code === "ETIMEDOUT") return { ok: false, reason: "jev-timeout" };
  if (child.status !== 0) return { ok: false, reason: "jev-" + (child.status ?? 6) };
  let verdict;
  try { verdict = JSON.parse(child.stdout); } catch {}
  if (!isObj(verdict) || !(verdict.pick === null || ids.has(verdict.pick)) || !Number.isFinite(verdict.p)) {
    return { ok: false, reason: "jev-body" };
  }
  const line = { ts: isoSeconds(), sid, paths_sha256: createHash("sha256").update(JSON.stringify(paths)).digest("hex"),
    plan_ok: planner.ok, jev: verdict.pick, jev_p: verdict.p, haiku, label: null };
  try {
    appendShadow(join(root, "socialcrawl-suggest-shadow.jsonl"), JSON.stringify(line) + "\n");
  } catch { return { ok: false, reason: "write" }; }
  return { ok: true, jev: verdict.pick };
}

/* The revxl folder, as the mod finds it: SC_REVXL_HOME as given when it holds more than spaces, else <home>/.claude/revxl. */
function revxl() {
  const o = process.env.SC_REVXL_HOME;
  if (o && o.trim()) return o;
  const home = process.env.USERPROFILE || process.env.HOME;
  return home ? join(home, ".claude", "revxl") : null;
}

/* N6: <revxl>/heartbeat/socialcrawl-superengine/<sid>.json, written whole to a temporary file in the same folder and
 * renamed over it (a rerun replaces it). Each write first prunes this plugin's own folder: a .json or .tmp file older
 * than 7 days is deleted; no other folder is ever touched. */
function heartbeat(raw) {
  const sid = String(raw || "nosession").replace(/[^a-z0-9_-]/gi, "");
  const root = revxl();
  if (!sid || !root) return;
  const dir = join(root, "heartbeat", PLUGIN);
  mkdirSync(dir, { recursive: true });
  const old = Date.now() - WEEK;
  for (const name of readdirSync(dir)) {
    if (!/\.(json|tmp)$/.test(name)) continue;
    try {
      const p = join(dir, name);
      const s = statSync(p);
      if (s.isFile() && s.mtimeMs < old) unlinkSync(p);
    } catch {}
  }
  let version = null;
  try {
    version = JSON.parse(readFileSync(join(ROOT, ".claude-plugin", "plugin.json"), "utf8")).version ?? null;
  } catch {}
  const rec = { v: 1, plugin: PLUGIN, version, pane_command: "/socialcrawl-budget", session_id: sid, ts: isoSeconds() };
  const tmp = join(dir, `${sid}.${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(rec));
  try {
    renameSync(tmp, join(dir, `${sid}.json`));
  } catch (e) {
    try { unlinkSync(tmp); } catch {}
    throw e;
  }
}

/* Validate the whole choice before writing: one or both owned keys, no others (including routines). */
function choiceOf(json) {
  let c;
  try { c = JSON.parse(json); } catch { return null; }
  if (!isObj(c)) return null;
  const keys = Object.keys(c);
  if (!keys.length || keys.some((k) => k !== "sessionBudget" && k !== "transcripts")) return null;
  if (Object.hasOwn(c, "sessionBudget") && c.sessionBudget !== null && !valid(c.sessionBudget)) return null;
  if (Object.hasOwn(c, "transcripts") && c.transcripts !== "block" && c.transcripts !== "allow") return null;
  return c;
}

/* Merges the choice into the budget file, keeping every other key it doesn't own (an old `routines` block is dropped, below), through a temporary file in the same
 * folder renamed over it, so no half-written file is ever there (a half-written one reads to the guard as no session
 * budget and, since 0.4.1, as transcripts blocked: GT §3). A
 * failure before the rename leaves the old file as it was and deletes the temporary file. Then it reads it back.
 * A lock file covers the whole read-modify-write-readback; ponytail: two savers breaking one stale lock in the same instant can both hold it. */
function budgetWrite(root, json) {
  const c = choiceOf(json);
  if (!root || !c) return { ok: false, reason: "invalid" };
  const bf = join(root, "socialcrawl-budget.json");
  const lockPath = `${bf}.save.lock`;
  try {
    mkdirSync(root, { recursive: true });
  } catch {
    return { ok: false, reason: "write" };
  }
  const start = performance.now();
  for (;;) {
    try {
      writeFileSync(lockPath, "", { flag: "wx" });
      break;
    } catch (e) {
      if (e && e.code === "ENOENT") return { ok: false, reason: "write" };
    }
    try {
      if (Date.now() - statSync(lockPath).mtimeMs > 10000) unlinkSync(lockPath);
    } catch {}
    if (performance.now() - start >= 2000) return { ok: false, reason: "busy" };
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  try {
    let o = {};
    let raw = null;
    try {
      raw = readFileSync(bf);
    } catch (e) {
      if (!e || e.code !== "ENOENT") return { ok: false, reason: "write" };   // there but unreadable: never replaced blind
    }
    let garbled = raw !== null;
    if (raw !== null) {
      try {
        const p = JSON.parse(decode(raw));
        if (isObj(p)) { o = p; garbled = false; }
      } catch {}   // garbled: o stays {} and garbled stays true
    }
    if (Object.hasOwn(c, "sessionBudget")) {
      if (c.sessionBudget === null) delete o.sessionBudget;   // Automatic deletes the key (D32)
      else o.sessionBudget = c.sessionBudget;
    }
    // H-39: a garbled or non-object file imposes block unless a transcript choice is explicitly supplied.
    if (Object.hasOwn(c, "transcripts")) o.transcripts = c.transcripts;
    else if (garbled) o.transcripts = "block";
    delete o.routines;   // D55: the old routines block is never read, and every save drops it
    o.updatedAt = isoSeconds();
    o.updatedBy = OWNER;
    const text = JSON.stringify(o, null, 2) + "\n";
    const tmp = `${bf}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, text);
      renameSync(tmp, bf);
    } catch {
      try { unlinkSync(tmp); } catch {}
      return { ok: false, reason: "write" };
    }
    try {
      const back = JSON.parse(readFileSync(bf, "utf8"));
      if (JSON.stringify(back) === JSON.stringify(o)) return { ok: true, budget: back };
    } catch {}
    return { ok: false, reason: "readback" };
  } finally {
    try { unlinkSync(lockPath); } catch {}
  }
}

/* Inspect every eligible PATH folder without executing anything or disclosing its location. */
function routes() {
  const found = new Set();
  const names = new Map();
  for (const [label, bases] of [["yt-dlp", ["yt-dlp"]], ["whisper", ["whisper", "whisper-cli", "whisper.cpp", "faster-whisper", "whisperx"]]]) {
    for (const base of bases) for (const ext of ["", ".exe", ".cmd"]) names.set(base + ext, label);
  }
  for (const folder of (process.env.PATH || "").split(delimiter)) {
    if (!folder || !isAbsolute(folder) || folder.startsWith("\\\\") || folder.startsWith("//")) continue;
    try {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const label = names.get(entry.name.toLowerCase());
        if (!label) continue;
        try {
          if (statSync(join(folder, entry.name)).isFile()) found.add(label);
        } catch {}
      }
    } catch {}
  }
  if ((process.env.GROQ_API_KEY || "").trim()) found.add("groq");
  return { ok: true, routes: ["yt-dlp", "whisper", "groq"].filter((label) => found.has(label)) };
}

function bugreportWrite(root, mode) {
  if (!root?.trim() || !["ask", "auto", "off"].includes(mode)) return { ok: false, reason: "invalid" };
  const file = join(root, "bug-reports.json");
  const tmp = `${file}.${process.pid}.tmp`;
  const text = JSON.stringify({ mode, updatedAt: isoSeconds(), updatedBy: OWNER }, null, 2) + "\n";
  try {
    mkdirSync(root, { recursive: true });
    writeFileSync(tmp, text);
    renameSync(tmp, file);
  } catch {
    try { unlinkSync(tmp); } catch {}
    return { ok: false, reason: "write" };
  }
  try {
    if (readFileSync(file, "utf8") === text) return { ok: true, mode };
  } catch {}
  return { ok: false, reason: "readback" };
}

function entryPath(path) {
  const absolute = resolve(path);
  try { return realpathSync(absolute); } catch { return absolute; }
}
const isEntry = process.argv[1] && entryPath(process.argv[1]) === entryPath(fileURLToPath(import.meta.url));
if (isEntry) {
  const [cmd, arg, arg2] = process.argv.slice(2);
  process.exitCode = 0;
  if (cmd === "plan" || cmd === "suggest") {
    let input;
    try { input = JSON.parse(arg); } catch {}
    const result = await (cmd === "plan" ? plan(input) : suggest(input)).catch(() => ({ ok: false, reason: "error" }));
    process.stdout.write(JSON.stringify(result) + "\n");
  } else if (cmd === "balance") {
    balance()
      .catch(() => ({ ok: false, reason: "network" }))
      .then((o) => process.stdout.write(JSON.stringify(o) + "\n"));
  } else if (cmd === "budget-write") {
    let o;
    try {
      o = budgetWrite(arg, arg2);
    } catch {
      o = { ok: false, reason: "write" };
    }
    process.stdout.write(JSON.stringify(o) + "\n");
  } else if (cmd === "bugreport-write") {
    process.stdout.write(JSON.stringify(bugreportWrite(arg, arg2)) + "\n");
  } else if (cmd === "routes") {
    process.stdout.write(JSON.stringify(routes()) + "\n");
  } else if (cmd === "heartbeat") {
    try {
      heartbeat(arg);
    } catch {}
  }
}
