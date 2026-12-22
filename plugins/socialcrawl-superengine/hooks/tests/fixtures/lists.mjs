import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { assert, GUARD, run, T, V1 } from "../lib.mjs";

const hooks = dirname(GUARD);
export const root = resolve(hooks, "../../..");
export const snapshot = join(root, "research/socialcrawl-docs-2026-12-12");
const catalogue = readFileSync(join(snapshot, "utility-endpoints.json"));
export const rows = JSON.parse(catalogue).data.endpoints;
const temp = [];
function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "sc-p2-"));
  temp.push(dir);
  return dir;
}
process.on("exit", () => { for (const dir of temp) rmSync(dir, { recursive: true, force: true }); });

export function guardCopy(source, costs) {
  const dir = scratch();
  for (const name of ["give-back.mjs", "ledger.mjs"]) copyFileSync(join(hooks, name), join(dir, name));
  if (Buffer.isBuffer(costs)) writeFileSync(join(dir, "costs.json"), costs);
  else copyFileSync(costs, join(dir, "costs.json"));
  writeFileSync(join(dir, "credit-guard.mjs"), source);
  return join(dir, "credit-guard.mjs");
}
// P3 deliberate: lists.mjs:28. Freeze both sides of the df93731 baseline together.
let historicalCosts;
export function baselineCosts() {
  return historicalCosts ??= execFileSync("git", ["show", "df93731:plugins/socialcrawl-superengine/hooks/costs.json"], { cwd: root });
}
let baseline;
export function baseGuard() {
  if (baseline) return baseline;
  const costs = join(scratch(), "costs.json");
  writeFileSync(costs, baselineCosts());
  return baseline = guardCopy(execFileSync("git", ["show", "df93731:plugins/socialcrawl-superengine/hooks/credit-guard.mjs"], { cwd: root }), costs);
}
let regenerated;
export function guards() {
  const guard = process.env.P2_GUARD_UNDER_TEST || GUARD;
  if (!regenerated) {
    const key = createHash("sha256").update(catalogue).digest("hex");
    const costs = join(tmpdir(), `sc-p2-${key}.json`);
    if (!existsSync(costs)) {
      const out = scratch();
      execFileSync(process.env.PYTHON || (process.platform === "win32" ? "py" : "python3"),
        [join(root, "tools/socialcrawl/gen_refs.py"), "--src", snapshot, "--out", out], { cwd: root, env: { ...process.env, PYTHONUTF8: "1" } });
      renameSync(join(out, "costs.json"), costs);
    }
    regenerated = guardCopy(readFileSync(guard), costs);
  }
  return [guard, regenerated];
}
// The frozen runner filters on id.includes(argv[2]). Qualify IDs for an explicit
// full-suite invocation only, preserving individual IDs for every other caller.
export function suiteFilter(name, fixtures) {
  if (process.argv[2] !== name) return fixtures;
  return fixtures.map(f => ({ ...f, id: name + "/" + f.id }));
}
export function both(id, desc, check) {
  return { p2: true, id: "P2-" + id, desc, fn() {
    const failures = [];
    for (const [i, guard] of guards().entries()) {
      try { check(guard, i); }
      catch (e) {
        if (e.code !== "ERR_FIXTURE_ASSERTION") throw e;
        failures.push((i ? "regen" : "shipped") + " " + e.message);
      }
    }
    assert(!failures.length, failures.join("\n"));
  } };
}
export const curl = (path, method = "GET", body) =>
  `curl -X ${method} "${V1}${path}"${body === undefined ? "" : ` -d '${body}'`}`;
export function expect(guard, command, expected, options = {}) {
  const r = run(command, { budget: { sessionBudget: 20000 }, ...options, guard });
  if (r.exit !== 0 || r.stderr) throw Error("guard execution failed: " + r.stderr);
  const spent = r.state?.spent || 0;
  if (expected instanceof RegExp) {
    assert(r.decision === "deny" && expected.test(r.message) && r.message.endsWith(T) &&
      spent === (options.seedState?.spent || 0), "expected refusal " + expected, r);
  } else assert(r.raw === "" && spent === expected, `expected silent count ${expected}, got ${spent}`, r);
  return r;
}
