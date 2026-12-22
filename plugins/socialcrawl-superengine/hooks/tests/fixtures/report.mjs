/*
 * 6b — the REVXL failure report: scripts/report_to_joe.py and the block in all three skills.
 *
 *   R1 the block: one per skill, identical apart from `--skill <folder>`, the live plugin version,
 *      `--plugin socialcrawl-superengine`, S1's sentence, S2's paragraph, its folders = DEFAULT_LOCAL_DIR
 *   R2 socialcrawl: the block sits in its own canon-only pair, last in the file; the spend rules end
 *      before byte 20,000 and the re-invoke line sits near the top
 *   R3 the script: DEFAULT_LOCAL_DIR holds no revxl and equals the blocks' folder; KEY_FILES names
 *      the SocialCrawl key file
 *   R4 the real guard on the block's own commands: draft, send and skip silent, the body Write
 *      silent; a draft carrying the API address is refused as not plain (S1)
 *   R5 the scrub, run for real (needs `python`; "python not found" is a failure, never a pass)
 *   R7 provenance: restore the template's two plugin-specific lines before hashing
 *
 * R6 is a gate, not a fixture: `python scripts/report_to_joe.py --selftest`.
 * Zero credits, zero network: R4 runs the guard offline (lib.mjs); R5 runs `draft` only, which never
 * sends, under a scratch HOME/USERPROFILE with dead proxies. The API address is built from pieces.
 */
import strict from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { EOL, tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { session, assert, assertNotPlain, V1 } from "../lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN = resolve(HERE, "..", "..", "..");
const SCRIPT = join(PLUGIN, "scripts", "report_to_joe.py");
const SKILLS = ["onboarding", "research-plays", "socialcrawl"];
const HEAD = "## Failure report (offer after any failure you can't fix in two tries)";
const BEGIN = "<!-- canon-only:begin -->";
const END = "<!-- canon-only:end -->";
const ws = (s) => s.replace(/\s+/g, " ");
const S1 = "and use no script names, web addresses or file paths (those go in the body file; a command " +
  "carrying the SocialCrawl address that isn't a plain `curl` is refused):";
const s2 = (dir) => `No \`python\`? Use \`python3\`. If neither runs, nothing was sent: tell the client the details are in ` +
  `\`${dir}/report-body.md\`, to email to Joe at joe@engineforimpact.com.`;

const skill = (s) => readFileSync(join(PLUGIN, "skills", s, "SKILL.md"), "utf8");
const version = () => JSON.parse(readFileSync(join(PLUGIN, ".claude-plugin", "plugin.json"), "utf8")).version;
const script = () => readFileSync(SCRIPT, "utf8");
/** The one DEFAULT_LOCAL_DIR assignment in the shipped script. */
function localDir() {
  const m = [...script().matchAll(/^DEFAULT_LOCAL_DIR = "([^"]*)"/gm)];
  assert(m.length === 1, `R3: exactly one DEFAULT_LOCAL_DIR line in the script, read ${m.length}`);
  return m[0][1];
}
/** The block in one skill: its heading to the next `## ` heading, a canon-only end marker or the end. */
function block(s) {
  const t = skill(s);
  const n = t.split(HEAD).length - 1;
  assert(n === 1, `R1: ${s} holds exactly one failure-report heading, read ${n}`);
  const a = t.indexOf(HEAD);
  const ends = [t.indexOf("\n## ", a + HEAD.length), t.indexOf("\n" + END, a)].filter((i) => i >= 0);
  return t.slice(a, ends.length ? Math.min(...ends) : undefined).replace(/\n+$/, "") + "\n";
}
/** The block's runnable lines: `python "${CLAUDE_PLUGIN_ROOT}/scripts/report_to_joe.py" <sub> ...`. */
function commands(b) {
  const c = {};
  for (const m of b.matchAll(/^`(python "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/report_to_joe\.py" (draft|send|skip) [^`\n]+)`$/gm)) c[m[2]] = m[1];
  assert(Object.keys(c).sort().join() === "draft,send,skip", `R4: the block holds the draft, send and skip lines, read ${Object.keys(c)}`);
  return c;
}

async function withRelay(test, response = { status: 200, body: { ok: true, name: "n", id: "i" } }) {
  const home = mkdtempSync(join(tmpdir(), "sc-report-mode-"));
  const root = join(home, "shared");
  const reports = join(home, "reports");
  const setting = join(root, "bug-reports.json");
  const hits = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    hits.push(Buffer.concat(chunks).toString("utf8"));
    res.statusCode = response.status;
    res.end(JSON.stringify(response.body));
  });
  try {
    mkdirSync(root);
    await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const env = { ...process.env, HOME: home, USERPROFILE: home, SC_REVXL_HOME: root, REVXL_CLIENT_ID: "",
      VAULT_API_KEY: "vk_fixture123456", REVXL_RELAY_URL: `http://127.0.0.1:${server.address().port}`, NO_PROXY: "127.0.0.1" };
    // The runner's own session may be unattended; only a fixture sets these.
    delete env.CLAUDE_CODE_SESSION_ATTENDED;
    delete env.CLAUDE_CODE_HOST_SCHEDULED_RUN;
    function run(args, extra = {}) {
      return new Promise((resolve, reject) => {
        const child = spawn("python", [SCRIPT, ...args, "--local-dir", reports], { env: { ...env, ...extra }, cwd: home, timeout: 30000, stdio: ["ignore", "pipe", "pipe"] });
        let out = "", err = "";
        child.stdout.setEncoding("utf8").on("data", chunk => { out += chunk; });
        child.stderr.setEncoding("utf8").on("data", chunk => { err += chunk; });
        child.once("error", reject);
        child.once("close", code => err ? reject(new Error(err)) : resolve({ code, out }));
      });
    }
    const draft = (body = "body") => {
      const file = join(home, "body.md");
      writeFileSync(file, body);
      return run(["draft", "--plugin", "fixture", "--plugin-version", "1", "--summary", "test summary", "--body-file", file]);
    };
    const log = () => readFileSync(join(root, "bug-reports-sent.jsonl"), "utf8").trimEnd().split("\n").map(s => JSON.parse(s));
    await test({ reports, setting, draft, run, hits, log });
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    rmSync(home, { recursive: true, force: true });
  }
}

export default [
  {
    id: "M4-mode-ask", desc: "missing and garbled preferences keep the exact preview and wait for explicit send",
    fn: () => withRelay(async ({ setting, draft, run, log, hits }) => {
      let path;
      for (const garbled of [false, true]) {
        if (garbled) writeFileSync(setting, "{");
        const { code, out } = await draft();
        strict.equal(code, 0);
        path = out.match(/^DRAFT: (.+)$/m)?.[1];
        strict.ok(path && existsSync(path));
        const { created_at } = JSON.parse(readFileSync(path, "utf8"));
        strict.match(created_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
        // The base's entire stdout with only the draft path, timestamp and native newline normalised.
        const preview = out.replaceAll(path, "<draft>").replace(created_at, "<ts>").replaceAll(EOL, "\n");
        strict.equal(createHash("sha256").update(preview).digest("hex"), "7c3956425389847df69dced52f61ef5a5981242356984a670f194a6bfb51dabc");
        strict.equal(hits.length, 0);
      }
      strict.equal((await run(["send", path])).code, 0);
      strict.deepEqual(log().map(row => row.mode), ["ask"]);
      strict.equal(hits.length, 1);
    }),
  },
  {
    id: "M4-mode-off", desc: "Off saves only local Markdown and makes zero requests",
    fn: () => withRelay(async ({ setting, draft, reports, hits }) => {
      writeFileSync(setting, Buffer.from('\ufeff{"mode":"off"}', "utf16le"));
      const { code, out } = await draft();
      strict.equal(code, 3);
      const files = readdirSync(reports);
      strict.equal(files.length, 1);
      strict.match(files[0], /\.md$/);
      const path = join(reports, files[0]);
      strict.match(readFileSync(path, "utf8"), /bug reports are Off in SocialCrawl Settings/);
      strict.equal(out, ["OFF: bug reports are Off in SocialCrawl Settings, so nothing was sent.", "SAVED LOCALLY: " + path,
        "NEXT: tell the client the details are in that file. Do not ask Send or Skip.", ""].join(EOL));
      strict.equal(hits.length, 0);
    }),
  },
  {
    id: "M4-mode-auto", desc: "Automatic previews, sends once and logs the sent fields",
    fn: () => withRelay(async ({ setting, draft, reports, hits, log }) => {
      writeFileSync(setting, '\ufeff{"mode":"auto"}');
      const { code, out } = await draft();
      strict.equal(code, 0);
      strict.ok(out.endsWith(["----- END PREVIEW -----",
        "AUTO: bug reports are set to Automatic in SocialCrawl Settings, so this report is sent without asking.",
        "SENT: n (Drive id i)", "NEXT: tell the client in one line that the report was sent, or where the local copy is. Do not ask Send or Skip.", ""].join(EOL)));
      strict.doesNotMatch(out, /NEXT: show this preview/);
      strict.deepEqual(readdirSync(join(reports, "drafts")), []);
      strict.equal(hits.length, 1);
      const payload = JSON.parse(hits[0]);
      strict.deepEqual(payload, { plugin: "fixture", plugin_version: "1", summary: "test summary", body: "body", created_at: payload.created_at });
      const rows = log();
      strict.equal(rows.length, 1);
      strict.match(rows[0].ts, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
      strict.deepEqual(rows[0], { ts: rows[0].ts, plugin: "fixture", plugin_version: "1", summary: "test summary", mode: "auto" });
    }),
  },
  {
    id: "M4-failed-send-no-log", desc: "failed explicit and automatic sends keep the local report and preserve sent history",
    async fn() {
      for (const [status, reason] of [[500, "HTTP 500"], [200, "HTTP 200 but ok was not true"]]) {
        for (const mode of ["ask", "auto"]) {
          await withRelay(async ({ setting, reports, draft, run, hits }) => {
            writeFileSync(setting, JSON.stringify({ mode }));
            const sent = join(dirname(setting), "bug-reports-sent.jsonl");
            const prior = JSON.stringify({ ts: "2026-10-15T09:00:00Z", plugin: "fixture", plugin_version: "1", summary: "earlier report", mode }) + "\n";
            writeFileSync(sent, prior);
            let result = await draft();
            if (mode === "ask") {
              strict.equal(result.code, 0);
              strict.equal(hits.length, 0);
              const path = result.out.match(/^DRAFT: (.+)$/m)?.[1];
              strict.ok(path && existsSync(path));
              result = await run(["send", path]);
            }
            strict.equal(hits.length, 1);
            strict.equal(result.code, 3);
            strict.doesNotMatch(result.out, /^SENT:/m);
            const path = result.out.match(/^SAVED LOCALLY: (.+)$/m)?.[1];
            strict.ok(path && dirname(path) === reports && path.endsWith(".md"));
            const failure = ["SAVED LOCALLY: " + path, "Reason: " + reason];
            if (mode === "auto") failure.push("NEXT: tell the client in one line that the report was sent, or where the local copy is. Do not ask Send or Skip.");
            strict.ok(result.out.endsWith([...failure, ""].join(EOL)));
            const copy = readFileSync(path, "utf8");
            strict.ok(copy.includes("**Not sent because:** " + reason));
            strict.ok(copy.endsWith("\nbody\n"));
            strict.equal(readFileSync(sent, "utf8"), prior, `${mode} HTTP ${status} altered sent history`);
          }, { status, body: { ok: false } });
        }
      }
    },
  },
  {
    id: "M4-scrub-auto", desc: "the relay receives the redacted body in Automatic mode",
    fn: () => withRelay(async ({ setting, draft, hits }) => {
      writeFileSync(setting, '{"mode":"auto"}');
      strict.equal((await draft("before vk_bodyFixture12345 after")).code, 0);
      strict.equal(hits.length, 1);
      strict.equal(JSON.parse(hits[0]).body, "before [REDACTED] after");
    }),
  },
  {
    id: "G2F-F7-scrub-sc-key", desc: "G2fix E-F7: a SocialCrawl key saved nowhere on this computer is removed from the preview and from what is sent",
    fn: () => withRelay(async ({ setting, draft, hits }) => {
      const made = "sc_" + "madeUpFixture-Key_01";   // never a real key; split so no scanner reads it as one
      writeFileSync(setting, '{"mode":"auto"}');
      const { code, out } = await draft(`before ${made} "${made}" key=${made} after, disc_golf_course stays`);
      strict.equal(code, 0);
      strict.doesNotMatch(out, /madeUpFixture/);
      strict.equal(JSON.parse(hits[0]).body, 'before [REDACTED] "[REDACTED]" key=[REDACTED] after, disc_golf_course stays');
    }),
  },
  {
    id: "G2F4-scrub-vendor-keys", desc: "G2fix commit 4: Groq, Google API, Slack and Composio keys, and a Slack webhook address, saved nowhere on this computer are removed from what is sent; ordinary text that looks close stays",
    fn: () => withRelay(async ({ setting, draft, hits }) => {
      // Made up; each prefix is split off so no scanner reads one as a real key.
      const made = ["gsk" + "_madeUpFixtureKey01abcdefghijkl", "AI" + "zaMadeUpFixture-Key_0123456789abcdefg", "xo" + "xb-1234567890-madeUpFixture01",
        "xo" + "xe.xo" + "xp-1-madeUpFixture01", "xa" + "pp-1-A0MADEUP-123456-madeUpFixture01", "a" + "k_madeUpFixture-Key_01", "ua" + "k_madeUpFixtureNoDigits", "oa" + "k_madeUpFixture-Key_01"];
      const kept = ["gsk_annual_report_for_the_whole_team", "Aizawa is a name", "xapp-development-kit", "break_even_point_2026_forecast", "ak_ and oak_street_planting_schedule stay"];
      const hook = "hooks.slack" + ".com/services", path = "T0MADEUP/B0MADEUP/madeUpFixtureHook01";
      const hooks = [`https://${hook}/${path}`, `"url":"${`https://${hook}/${path}`.replaceAll("/", "\\/")}", next`, "see hooks.slack.com/docs for help"];
      writeFileSync(setting, '{"mode":"auto"}');
      const { code, out } = await draft([...made.flatMap((k) => [k, `key="${k}"`]), ...kept, ...hooks].join("\n"));
      strict.equal(code, 0);
      strict.doesNotMatch(out, /madeUp/i);
      const lines = JSON.parse(hits[0]).body.split("\n");
      made.forEach((k, i) => strict.match(lines[2 * i] + lines[2 * i + 1], /^(?:xoxe\.)?\[REDACTED\]key="(?:xoxe\.)?\[REDACTED\]"$/, k));
      strict.deepEqual(lines.slice(2 * made.length, -3), kept);
      strict.deepEqual(lines.slice(-3), [`https://${hook}/[REDACTED]`, `"url":"https:\\/\\/${hook.replace("/", "\\/")}\\/[REDACTED]", next`, "see hooks.slack.com/docs for help"]);
    }),
  },
  {
    id: "G2F4-disclosure-covers-payload", desc: "G2fix commit 4: every field a report can send is named in the bug-report text people read, and the text's last sentence is what the report block tells Claude",
    fn: () => withRelay(async ({ setting, run, hits, reports }) => {
      const help = /^export const BUG_REPORTS_HELP = '([^'\n]*)'$/m.exec(readFileSync(join(PLUGIN, "hooks", "mod", "lib.ts"), "utf8"))?.[1] ?? "";
      const error = "the command Claude ran and the error it gave", step = "the skill and step that failed", plugin = "the plugin and its version";
      const says = { plugin, plugin_version: plugin, summary: "a short summary", body: "what you asked for, " + error, client_label: "your name and", error_code: error,
        created_at: "the time", skill: step, step, error_line: error, client_id: "RevXL client id if they are set" };
      const limits = /^LIMITS = \{([^}]*)\}/m.exec(script())?.[1] ?? "";
      strict.deepEqual([...limits.matchAll(/"(\w+)":/g)].map((m) => m[1]).sort(), Object.keys(says).sort(), "the script's LIMITS (every field clean() lets through) and the fields this text covers");
      const body = join(dirname(reports), "all.md");
      writeFileSync(body, "body");
      writeFileSync(setting, '{"mode":"auto"}');
      const all = ["plugin", "plugin-version", "summary", "skill", "step", "error-line", "error-code", "client-id", "client-label"].flatMap((o) => ["--" + o, "x"]);
      strict.equal((await run(["draft", ...all, "--body-file", body])).code, 0);
      strict.deepEqual(Object.keys(JSON.parse(hits[0])).sort(), Object.keys(says).sort(), "the fields really posted and the fields this text covers");
      for (const [field, words] of Object.entries(says)) strict.ok(help.includes(words), `the bug-report text covers ${field}: "${words}"`);
      strict.ok(help.includes("Your RevXL key is used to sign the report in, and is not part of the report."), "the text names the sign-in key");
      strict.ok(!hits[0].includes("vk_fixture123456"), "the RevXL key is not in the posted report");
      strict.ok(help.endsWith("Claude is told to leave out your notes, contacts, private messages and file contents."), "the text's last sentence");
      for (const s of SKILLS) strict.ok(ws(block(s)).includes("never the client's own content (their notes, contacts, messages, file text)"), `${s}: the block tells Claude to leave them out`);
    }),
  },
  {
    id: "G2F-F8-send-honours-off", desc: "G2fix E-F8: send posts nothing and keeps the draft when bug reports are Off or nobody is there (unattended, a Desktop routine); an attended send on Ask still posts",
    fn: () => withRelay(async ({ setting, draft, run, hits }) => {
      const path = (await draft()).out.match(/^DRAFT: (.+)$/m)?.[1];
      strict.ok(path && existsSync(path));
      for (const [mode, env, line] of [["off", {}, "OFF: bug reports are Off in SocialCrawl Settings, so nothing was sent."],
        ["ask", { CLAUDE_CODE_SESSION_ATTENDED: "0" }, "UNATTENDED: nobody is here to approve this report, so nothing was sent."],
        ["ask", { CLAUDE_CODE_HOST_SCHEDULED_RUN: "1" }, "UNATTENDED: nobody is here to approve this report, so nothing was sent."]]) {
        writeFileSync(setting, JSON.stringify({ mode }));
        const { code, out } = await run(["send", path], env);
        strict.equal(code, 3);
        strict.equal(out, [line, "DRAFT KEPT: " + path, ""].join(EOL));
        strict.equal(hits.length, 0);
        strict.ok(existsSync(path));
      }
      writeFileSync(setting, '{"mode":"ask"}');
      strict.equal((await run(["send", path], { CLAUDE_CODE_SESSION_ATTENDED: "1" })).code, 0);
      strict.equal(hits.length, 1);
    }),
  },
  {
    id: "6b-R1",
    desc: "the block: one per skill, identical apart from --skill <folder>, live version, plugin, S1, S2, folders = DEFAULT_LOCAL_DIR",
    fn() {
      const ver = version();
      const dir = localDir();
      const norm = {};
      for (const s of SKILLS) {
        const b = block(s);
        const sk = [...b.matchAll(/--skill (\S+)/g)].map((m) => m[1]);
        assert(sk.length === 1 && sk[0] === s, `R1: ${s}'s block names --skill ${s} once, read ${JSON.stringify(sk)}`);
        const pv = [...b.matchAll(/--plugin-version (\S+)/g)].map((m) => m[1]);
        assert(pv.length === 1 && pv[0] === ver, `R1: ${s}'s --plugin-version is plugin.json's ${ver}, read ${JSON.stringify(pv)}`);
        assert(b.includes("--plugin socialcrawl-superengine "), `R1: ${s}'s block holds --plugin socialcrawl-superengine`);
        assert(ws(b).includes(S1), `R1: ${s}'s block holds S1's sentence`);
        assert(ws(b).includes(s2(dir)), `R1: ${s}'s block holds S2's paragraph naming ${dir}`);
        assert(ws(b).includes("- **`auto` or `off`** → make no offer.") && ws(b).includes("- **`ask`, or no file** → offer:"), `R1: ${s}'s block makes the offer on Ask only`);
        assert(ws(b).includes("so they can email it to Joe at joe@engineforimpact.com."), `R1: ${s}'s block gives Joe's address where a report was only saved`);
        const dirs = [...b.matchAll(/`?([\w./~-]+)\/report-body\.md/g)].map((m) => m[1]);
        assert(dirs.length >= 2 && dirs.every((d) => d === dir), `R1: ${s}'s block folders are all ${dir}, read ${JSON.stringify(dirs)}`);
        norm[s] = b.replace(/--skill \S+/, "--skill <skill>");
      }
      const [a, ...rest] = SKILLS.map((s) => norm[s]);
      rest.forEach((r, i) => assert(r === a, `R1: ${SKILLS[i + 1]}'s block equals onboarding's apart from --skill`));
    },
  },
  {
    id: "6b-R2",
    desc: "socialcrawl: the block is inside its own canon-only pair, last in the file, so the spend rules sit above the compaction cut; the re-invoke line names a heading that exists",
    fn() {
      const t = skill("socialcrawl");
      const h = t.indexOf(HEAD);
      assert(h >= 0, "R2: socialcrawl holds the block");
      const b = t.lastIndexOf(BEGIN, h);
      assert(b >= 0 && !t.slice(b, h).includes(END) && /^<!-- canon-only:begin -->\n$/.test(t.slice(b, h)),
        `R2: a canon-only begin marker sits on the line right above the heading, read ${JSON.stringify(t.slice(Math.max(b, h - 60), h))}`);
      const e = t.indexOf(END, h);
      assert(e >= 0 && !t.slice(h, e).includes("<!-- canon-only:"), "R2: the block's own canon-only end marker closes it, with no marker inside");
      assert(!t.slice(h + HEAD.length, e).includes("\n## "), "R2: no other section sits inside the pair");
      assert(t.slice(e + END.length) === "\n" && t.indexOf("\n## References") < b, "R2: the block comes after ## References and ends the file");
      const spend = t.indexOf("\n## Platforms");
      assert(t.indexOf("### Spend rules") > 0 && spend > 0 && Buffer.byteLength(t.slice(0, spend), "utf8") < 20000,
        `R2: the spend rules end before byte 20,000, read ${Buffer.byteLength(t.slice(0, spend), "utf8")}`);
      const cut = ws(t).indexOf("If this file seems to end before `## References`, it was cut after context compaction: re-invoke `socialcrawl`");
      assert(cut > 0 && cut < ws(t).indexOf("## API Key"), "R2: the re-invoke line sits above ## API Key");
    },
  },
  {
    id: "6b-R3",
    desc: "the script: DEFAULT_LOCAL_DIR holds no revxl and equals the blocks' folder; KEY_FILES names .config/socialcrawl/api_key",
    fn() {
      const dir = localDir();
      assert(!/revxl/i.test(dir), `R3: DEFAULT_LOCAL_DIR holds no revxl, read ${dir}`);
      for (const s of SKILLS) {
        const dirs = [...block(s).matchAll(/`?([\w./~-]+)\/report-body\.md/g)].map((m) => m[1]);
        assert(dirs.length && dirs.every((d) => d === dir), `R3: ${s}'s block folder equals DEFAULT_LOCAL_DIR ${dir}, read ${JSON.stringify(dirs)}`);
      }
      const k = [...script().matchAll(/^KEY_FILES = \[[^\n]*$/gm)];
      assert(k.length === 1 && k[0][0].includes('".config/socialcrawl/api_key"'), `R3: the KEY_FILES line names .config/socialcrawl/api_key, read ${k.map((m) => m[0])}`);
    },
  },
  {
    id: "6b-R4",
    desc: "the real guard on the block's own commands: draft, send, skip and the body Write are silent; a draft with the API address is refused",
    fn() {
      const dir = localDir();
      const s = session();
      try {
        for (const sk of SKILLS) {
          const c = commands(block(sk));
          const fill = (cmd) => cmd.replace("<step>", "balance read").replace("<the error line>", "exit 3").replace("<headline>", "the budget pane failed");
          const draft = fill(c.draft);
          const runs = [["draft", draft], ["draft, root expanded", draft.replace("${CLAUDE_PLUGIN_ROOT}", PLUGIN.split("\\").join("/"))]];
          for (const slug of ["socialcrawl-budget-pane-failed", "socialcrawl-calls-missing"]) {
            const p = `${dir}/drafts/20261030T000000Z-${slug}.json`;
            runs.push([`send ${slug}`, c.send.replace("<draft path>", p)], [`skip ${slug}`, c.skip.replace("<draft path>", p)]);
          }
          for (const [what, cmd] of runs) {
            const r = s.run(cmd);
            assert(r.exit === 0 && r.raw === "" && !r.stateWritten, `R4: ${sk} ${what} is silent: ${cmd}, read exit ${r.exit} ${JSON.stringify(r.raw).slice(0, 300)}`, r);
          }
          const bad = s.run(fill(c.draft.replace("<the error line>", "GET " + V1 + "instagram/profile returned 500")));
          assertNotPlain(bad, `R4: ${sk} draft with the API address in --error-line`);
        }
        for (const fp of [`${dir}/report-body.md`, `C:\\proj\\${dir.split("/").join("\\")}\\report-body.md`, `/home/u/proj/${dir}/report-body.md`]) {
          const r = s.run("", { extra: { tool_name: "Write", tool_input: { file_path: fp, content: "The step that failed: the balance read. Exit 3.\n" } } });
          assert(r.exit === 0 && r.raw === "" && !r.stateWritten, `R4: a Write of ${fp} is silent, read ${JSON.stringify(r.raw).slice(0, 300)}`, r);
        }
      } finally {
        s.cleanup();
      }
    },
  },
  {
    id: "6b-R5",
    desc: "the scrub, run for real: the SocialCrawl key file's value never reaches stdout or the draft",
    fn() {
      const d = mkdtempSync(join(tmpdir(), "sc-report-test-"));
      try {
        const FAKE = "sc_" + "R5fixtureNotAKeyQwz";   // never a real key; split so no scanner reads it as one
        mkdirSync(join(d, ".config", "socialcrawl"), { recursive: true });
        writeFileSync(join(d, ".config", "socialcrawl", "api_key"), FAKE + "\n");
        writeFileSync(join(d, "body.md"), `The step that failed: the balance read, with the key ${FAKE} in its output.\n`);
        const DEAD = "http://127.0.0.1:9";
        const env = { ...process.env, HOME: d, USERPROFILE: d, PYTHONUTF8: "1", HTTPS_PROXY: DEAD, HTTP_PROXY: DEAD, ALL_PROXY: DEAD };
        for (const k of Object.keys(env)) if (/^socialcrawl_api_key$/i.test(k)) delete env[k];
        const r = spawnSync("python", [SCRIPT, "draft", "--plugin", "socialcrawl-superengine", "--plugin-version", version(),
          "--skill", "socialcrawl", "--step", "r5", "--error-line", "r5", "--summary", "r5 scrub",
          "--body-file", join(d, "body.md"), "--local-dir", join(d, "reports")], { encoding: "utf8", input: "", env, timeout: 60000 });
        if (r.error && r.error.code === "ENOENT") throw new Error("R5: python not found — the scrub can't be checked (never a silent pass)");
        const out = String(r.stdout || "");
        assert(r.status === 0, `R5: draft exits 0, read ${r.status} ${String(r.stderr || "").slice(0, 300)}`);
        const m = out.match(/^DRAFT: (.+)$/m);
        assert(m, "R5: draft prints its DRAFT: path");
        const draft = readFileSync(m[1].trim(), "utf8");
        assert(!out.includes(FAKE), "R5: the fake key is absent from stdout");
        assert(!draft.includes(FAKE), "R5: the fake key is absent from the draft JSON");
        assert(draft.includes("[REDACTED]") && out.includes("[REDACTED]"), "R5: [REDACTED] is in the draft and the preview");
      } finally {
        rmSync(d, { recursive: true, force: true });
      }
    },
  },
  {
    id: "6b-R7",
    desc: "provenance: the two template lines restored before hashing the G2fix revision (M4 plus the sc_, Groq, Google API, Slack (tokens and webhooks) and Composio scrubs and the send checks); LF only",
    fn() {
      const b = readFileSync(SCRIPT);
      assert(!b.includes(13), "R7: the script is LF only");
      const L = b.toString("utf8").split("\n");
      L[26] = 'DEFAULT_LOCAL_DIR = "revxl/reports"  # the only plugin-specific line: each plugin sets its own folder';
      L[29] = 'KEY_FILES = [VAULT_KEY_FILE, ".config/openrouter/api_key"]  # scrubbed from reports; other plugins extend this list';
      const sha = createHash("sha256").update(L.join("\n"), "utf8").digest("hex");
      assert(sha === "b8a87bb4affc0f7d64af2f51f738846a037e36060d48e12ff7eef1097da60dac",
        `R7: the G2fix script with template lines restored at :27 and :30, read sha256 ${sha}`);
    },
  },
];
