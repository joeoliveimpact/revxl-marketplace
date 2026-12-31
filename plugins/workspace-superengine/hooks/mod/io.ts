// The workspace-superengine mod's reads and writes through `$` (files and child processes). Thin: every decision is
// in logic.ts. Every read tolerates a missing or corrupt file (the defaults); every write is wrapped so a failure
// changes nothing visible.
import type { EngineInterface } from 'claude-code'

import { LEASE_MS, LIVE_MS, cliJsonCandidates, freshAges, graphResultOf, leaseAction, leaseOf, isRunner, mergeSeen, modRoot, onlyPresses,
  parseHandoff, parseRecord, pendingOf, seenOf, sessionFile, sessionOf, setupState, snapshotOf, sweepOf, trackerListOf,
  PAGES, answerOf, appsOf, byWeight, linearRead, linearsOf, placeKey, projectFor, projectsOf, trackerDeclined, trackerOf, validSid, withBlock, withLine, verbosityOf, withVerbosity, wsKey } from './logic'
import type { GraphResult, Handoff, Lease, Mode, PastSummary, Seen, Session, SessionRecord, Setup, Snapshot, LinearProject, TrackerCfg, TrackerItem, TrackerList, TrackerRead } from './logic'

type Api = EngineInterface

/** Who and where: home, this session's id, the workspace root, the plugin's name and the mod's data root
 *  (`<home>/.claude/<name>/mod`, B17), forward slashes. */
export type Ctx = { home: string | null; sid: string; root: string; name: string; md: string | null }

export async function ctxOf($: Api, name: string): Promise<Ctx> {
  const home = (await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || null
  return { home, sid: await $.session.id(), root: (await $.session.root()).replace(/\\/g, '/'), name, md: modRoot(home, name) }
}

export async function readText($: Api, path: string): Promise<string | null> {
  try { return await $.fs.read(path) } catch { return null }
}

async function readJson($: Api, path: string): Promise<unknown> {
  const t = await readText($, path)
  if (t === null) return null
  try { return JSON.parse(t) } catch { return null }
}

async function writeJson($: Api, path: string, value: unknown): Promise<boolean> {
  try { await $.fs.write(path, JSON.stringify(value) + '\n'); return true } catch { return false }
}

function exists($: Api, path: string): Promise<boolean> {
  return $.fs.exists(path).catch(() => false)
}

async function names($: Api, dir: string): Promise<string[]> {
  try { return (await $.fs.list(dir)).map(f => f.name) } catch { return [] }
}

// ---- State files ----

export async function readSession($: Api, c: Ctx): Promise<Session> {
  const f = sessionFile(c.home, c.sid, c.name)
  return sessionOf(f ? await readJson($, f) : null, c.sid, c.root)
}

/** Written only by its own session. An id that cannot name a file writes nothing. */
export async function writeSession($: Api, c: Ctx, s: Session): Promise<boolean> {
  const f = sessionFile(c.home, c.sid, c.name)
  return f ? writeJson($, f, { ...s, v: 1, session_id: c.sid, workspace: c.root }) : false
}

export async function readSnapshot($: Api, c: Ctx): Promise<Snapshot | null> {
  return c.md ? snapshotOf(await readJson($, `${c.md}/workspaces/${wsKey(c.root)}.json`)) : null
}

export async function writeSnapshot($: Api, c: Ctx, s: Snapshot): Promise<boolean> {
  return c.md ? writeJson($, `${c.md}/workspaces/${wsKey(c.root)}.json`, s) : false
}

const seenPath = (c: Ctx) => (c.md ? `${c.md}/seen/${wsKey(c.root)}.json` : null)

export async function readSeen($: Api, c: Ctx): Promise<Seen> {
  const p = seenPath(c)
  return seenOf(p ? await readJson($, p) : null)
}

/** Read, merge (logic.ts mergeSeen), write; any session of the workspace may write it, on a press or a first pane draw. */
export async function writeSeen($: Api, c: Ctx, change: Partial<Seen>): Promise<boolean> {
  const p = seenPath(c)
  return p ? writeJson($, p, mergeSeen(seenOf(await readJson($, p)), change)) : false
}

/** One tick of the lease: read it, judge the read-back of the last tick's write, then take or renew.
 *  ponytail: last-writer-wins lease confirmed by read-back; move to an atomic create in helper.mjs if two runners are ever seen */
export async function tickLease($: Api, c: Ctx, nowMs: number): Promise<{ runner: boolean; lease: Lease | null }> {
  if (!c.md || !validSid(c.sid)) return { runner: false, lease: null }
  const path = `${c.md}/leases/${wsKey(c.root)}.json`
  const lease = leaseOf(await readJson($, path))
  const runner = isRunner(lease, c.sid, nowMs)
  if (leaseAction(lease, c.sid, nowMs) !== 'wait') await writeJson($, path, { owner: c.sid, expires: nowMs + LEASE_MS })
  return { runner, lease }
}

/** Other sessions on this workspace with a heartbeat under 90 s old: their ids. Only a file whose modified time is under
 *  90 s old is read; an older one cannot hold a live heartbeat and is skipped unread (B16). */
export async function liveOthers($: Api, c: Ctx, nowMs: number): Promise<string[]> {
  if (!c.md) return []
  const out: string[] = []
  let files: { name: string; mtimeMs: number }[] = []
  try { files = await $.fs.list(`${c.md}/sessions`) } catch { /* none */ }
  for (const f of files) {
    const n = f.name, id = n.replace(/\.json$/, '')
    if (id === n || id === c.sid || !validSid(id) || !(nowMs - f.mtimeMs < LIVE_MS)) continue
    const o = await readJson($, `${c.md}/sessions/${n}`) as { workspace?: unknown; ts?: unknown } | null
    if (o && typeof o.workspace === 'string' && wsKey(o.workspace) === wsKey(c.root) && typeof o.ts === 'number' && nowMs - o.ts < LIVE_MS) out.push(id)
  }
  return out
}

/** The runner's first tick: helper.mjs `prune` removes other session files whose `ts` is over 7 days old, at most 50
 *  (A13). The removal is in the helper because the engine's file API has no remove before 2.1.341. */
export async function pruneSessions($: Api, c: Ctx, nowMs: number): Promise<number> {
  if (!c.md) return 0
  try {
    const r = await $.process.run(['node', `${$.plugin.root}/hooks/mod/helper.mjs`, 'prune', '--dir', `${c.md}/sessions`, '--days', '7', '--keep', c.sid],
      { timeoutMs: 10000 })
    const n = r.exitCode === 0 ? (JSON.parse(r.stdout) as { removed?: unknown } | null)?.removed : 0
    return typeof n === 'number' ? n : 0
  } catch { return 0 }
}

// ---- The workspace ----

/** The layout state and, from the same workspace.yml read, the mode, whether the file exists (`hasYml`) and
 *  the workspace's task app, null when none is on (`noApp`: the person said no to one). */
export async function readSetup($: Api, root: string): Promise<{ setup: Setup; mode: Mode; hasYml: boolean; tracker: TrackerCfg | null; noApp: boolean }> {
  const at = (p: string) => exists($, `${root}/${p}`)
  const ghl = ['coach-profile.md', 'pipelines.md', 'follow-up.md', 'client-roster.md', 'attention-needed.md', 'automation-inventory.md']
  const [hasClaudeMd, hasOverrides, hasRulesMd, hasCheckpoint, hasFirmConfig, ...marks] = await Promise.all(
    ['CLAUDE.md', '.claude/rules/overrides.md', 'RULES.md', 'Checkpoint.md', 'firm.config.json', ...ghl].map(at))
  const workspaceYml = await readText($, `${root}/.claude/workspace.yml`)
  return { setup: setupState({ hasClaudeMd: hasClaudeMd!, hasOverrides: hasOverrides!, hasRulesMd: hasRulesMd!, hasCheckpoint: hasCheckpoint!,
    hasFirmConfig: hasFirmConfig!, ghlFileCount: marks.filter(Boolean).length, workspaceYml }), mode: verbosityOf(workspaceYml), hasYml: workspaceYml !== null, tracker: trackerOf(workspaceYml), noApp: trackerDeclined(workspaceYml) }
}

/** The task app's saved list. Its folder does not follow the plugin's name: scripts/tracker_tasks.py writes it there too. */
const trackerFile = (c: Ctx) => (c.home ? `${c.home.replace(/\\/g, '/')}/.claude/workspace-superengine/tracker/${wsKey(c.root)}.json` : null)
export async function readTracker($: Api, c: Ctx, cfg: TrackerCfg | null): Promise<TrackerList | null> {
  const f = trackerFile(c)
  return cfg && f ? trackerListOf(await readJson($, f), cfg) : null
}

/** One read of a connector through the session's own connection: no Claude, no tokens. Its text, or null. */
async function askApp($: Api, server: string, tool: string, args: Record<string, unknown>): Promise<string | null> {
  try {
    const r = await Promise.race([$.mcp.call(server, tool, args), $.clock.sleep(20_000).then(() => null)])
    const last = r && !r.isError ? r.content.at(-1) as { text?: unknown } | undefined : undefined
    return typeof last?.text === 'string' ? last.text : null
  } catch { return null }
}

/** Reads the open tasks again and saves them (as ARREX does, every few minutes; Joe, 12.31.26). False: the pane can't by
 *  itself, or the app didn't answer; the last list stays. More than one Linear connected: the first that knows the place. */
export async function pullTracker($: Api, c: Ctx, cfg: TrackerCfg, last: TrackerList | null, found = last?.found ?? false): Promise<boolean> {
  const f = trackerFile(c)
  if (!f) return false
  type Got = { items: TrackerItem[]; more: boolean }
  const keep = async (got: Got, way: TrackerRead) => writeJson($, f, { v: 1, name: cfg.name, place: last?.place || cfg.project || cfg.team, for: placeKey(cfg),
    read_at: new Date(await $.clock.now()).toISOString(), total: got.items.length, more: got.more, found, items: got.items.slice(0, 50), ...(cfg.key === 'linear' ? {} : { read: way }) })
  let empty = null as { got: Got; way: TrackerRead } | null
  const ways: TrackerRead[] = cfg.key === 'linear' ? linearsOf((await $.tool.list()).map(t => t.name)).flatMap(at => linearRead(cfg, at) ?? []) : last?.read ? [last.read] : []
  for (const way of ways) {
    let got = null as Got | null
    for (let page = 0; page < (cfg.key === 'linear' ? PAGES : 1); page++) {
      const text = await askApp($, way.server, way.tool, page ? { ...way.args, skip: page * 50 } : way.args), part = text === null ? null : answerOf(text, way)
      if (!part) { got = null; break }          // a page that failed: the whole read did, and the last list stays
      got = { items: [...(got?.items ?? []), ...part.items], more: part.more }
      if (!part.more) break
    }
    if (!got) continue
    // Empty can also mean "not in this account", so another connected Linear is asked before it is believed.
    if (!got.items.length) { empty ??= { got, way }; continue }
    if (cfg.key === 'linear') got.items = byWeight(got.items)
    return keep(got, way)
  }
  return empty ? keep(empty.got, empty.way) : false
}

export async function connectedApps($: Api): Promise<string[]> { return appsOf(await $.tool.list()) }

/** What the Tasks tab offers while no app is chosen. */
export type Found = { apps: string[]; projects: LinearProject[] }
/** The projects of every connected Linear, one row per project. `sure`: every page of every one answered, so a name
 *  found once is there once. Null: none answered. */
export async function linearProjects($: Api): Promise<{ projects: LinearProject[]; sure: boolean } | null> {
  const all = new Map<string, LinearProject>()
  let sure = true, answered = false
  for (const at of linearsOf((await $.tool.list()).map(t => t.name))) {
    let full = false
    for (let page = 0; page < PAGES && !full; page++) {
      const text = await askApp($, at.server, `${at.prefix}ListProjects`, { view: { type: 'All' }, limit: 50, skip: page * 50, orderBy: 'updatedAt' })
      const got = text === null ? null : projectsOf(text)
      if (!got) break
      answered = true
      for (const p of got) all.set(p.id, p)
      full = got.length < 50
    }
    sure &&= full
  }
  return answered ? { projects: [...all.values()], sure } : null
}

/** The pane's changes to workspace.yml, read again just before each write: use this Linear project; keep it updated or
 *  only show it; no task app here. */
async function editYml($: Api, root: string, change: (yml: string) => string): Promise<boolean> {
  const path = `${root}/.claude/workspace.yml`, yml = await readText($, path)
  if (yml === null) return false
  const next = change(yml)
  if (next === yml) return false
  try { await $.fs.write(path, next); return true } catch { return false }
}
export function useProject($: Api, root: string, p: LinearProject): Promise<boolean> {
  return editYml($, root, yml => (trackerOf(yml) || trackerDeclined(yml) ? yml : withBlock(yml, 'linear', { status: 'configured', team: p.team, team_id: p.teamId, project: p.name, project_id: p.id })))
}
export function setTracking($: Api, root: string, key: string, on: boolean): Promise<boolean> {
  return editYml($, root, yml => withLine(yml, key, 'tracking', on ? '"on"' : 'read'))
}
export function noTaskApp($: Api, root: string): Promise<boolean> {
  return editYml($, root, yml => (trackerOf(yml) ? yml : withBlock(yml, 'tracker', { status: 'declined' })))
}
export async function matchProject($: Api, root: string, projects: LinearProject[]): Promise<LinearProject | null> {
  return projectFor(projects, await readText($, `${root}/.claude/workspace.yml`), root)
}

export async function readHandoff($: Api, root: string, now: number): Promise<{ handoff: Handoff; text: string | null }> {
  const text = freshAges(await readText($, `${root}/handoff.md`), now)
  return { handoff: parseHandoff(text), text }
}

const SUMMARY = /^(\d{4}-\d{2}-\d{2})-([A-Za-z0-9]{8})\.md$/

/** This session's record (`sessions/*-<id8>.md`, or `sessions/archive/`; none = nothing saved yet), the count of summary
 *  files in both folders (session-start:131-135) and, with `scan`, the newest 10 other summaries in `sessions/` (file-name
 *  order, newest first; not the archive). Without `scan`, `others` is null (not read). */
export async function readRecords($: Api, root: string, sid: string, scan: boolean): Promise<{ record: SessionRecord;
  others: PastSummary[] | null; summaries: number }> {
  const top = (await names($, `${root}/sessions`)).filter(n => SUMMARY.test(n)).sort()
  const archive = (await names($, `${root}/sessions/archive`)).filter(n => SUMMARY.test(n)).sort()
  const id8 = sid.slice(0, 8)
  const mine = top.filter(n => SUMMARY.exec(n)![2] === id8).pop()
  const mineArchived = mine ? undefined : archive.filter(n => SUMMARY.exec(n)![2] === id8).pop()
  const record = parseRecord(mine ? await readText($, `${root}/sessions/${mine}`)
    : mineArchived ? await readText($, `${root}/sessions/archive/${mineArchived}`) : null)
  const others = !scan ? null : await Promise.all(top.filter(n => SUMMARY.exec(n)![2] !== id8).reverse().slice(0, 10).map(async n => {
    const text = await readText($, `${root}/sessions/${n}`), r = parseRecord(text)
    return { id8: SUMMARY.exec(n)![2]!, status: onlyPresses(text) ? null : r.status, title: r.title, updated: r.updated }
  }))
  return { record, others, summaries: top.length + archive.length }
}

// ---- Fewzhun (references/shared-format.md "WSSE contract") ----

/** The first readable cli.json of `cliJsonCandidates` (logic.ts). The CLI file it names
 *  must exist, else Fewzhun is not detected (B13). */
export async function detectFewzhun($: Api, home: string | null): Promise<{ cli: string; version: string } | null> {
  const env = { LOCALAPPDATA: await $.env.get('LOCALAPPDATA'), XDG_DATA_HOME: await $.env.get('XDG_DATA_HOME'), home }
  for (const path of cliJsonCandidates(env)) {
    const j = await readJson($, path) as { cli?: unknown; version?: unknown } | null
    if (j && typeof j.cli === 'string' && j.cli && typeof j.version === 'string')
      return (await exists($, j.cli)) ? { cli: j.cli, version: j.version } : null
  }
  return null
}

/** The workspace's Fewzhun vocabulary. The mod never reads Fewzhun's config, per the contract: a custom terms_file is
 *  not seen until Fewzhun exposes its path. */
export async function readVocab($: Api, root: string): Promise<unknown> {
  return readJson($, `${root}/.claude/revxl/fewzhun-terms.json`)
}

/** Both lists' count and how many of it are owner items, and the approved notes not moved in yet (logic.ts pendingOf); null when Fewzhun gave no count. */
export async function pendingCount($: Api, cli: string, root: string): Promise<{ n: number; owner: number; file: number } | null> {
  try {
    const r = await $.process.run(['node', cli, 'approvals', 'pending', '--json'], { cwd: root, timeoutMs: 15000 })
    return pendingOf(r.exitCode, r.stdout)
  } catch { return null }
}

/** Fewzhun's `graph view --open`: it writes one offline page of the whole brain and opens it in the default browser
 *  itself. Only the exit code is read (its --json does not work for graph commands in 0.2.2). Never throws. */
export async function openGraph($: Api, cli: string, root: string): Promise<GraphResult> {
  try {
    const r = await $.process.run(['node', cli, 'graph', 'view', '--open'], { cwd: root, timeoutMs: 120000 })
    return graphResultOf(r.exitCode)
  } catch { return 'failed' }
}

/** One of the plugin's launchers in hooks/, started as the hooks start it (run-hook.cmd on Windows, which runs bash on the
 *  extensionless script elsewhere), with CLAUDE_PROJECT_DIR set as a hook has it. The arguments are plain words: no path
 *  goes through cmd.exe. */
export async function hookRun($: Api, root: string, args: string[]): Promise<{ exitCode: number; stdout: string }> {
  const hooks = `${$.plugin.root.replace(/\\/g, '/')}/hooks`
  const win = (await $.env.get('OS')) === 'Windows_NT'
  const argv = win ? ['cmd.exe', '/d', '/c', `${hooks}/run-hook.cmd`.replace(/\//g, '\\'), ...args] : ['bash', `${hooks}/${args[0]}`, ...args.slice(1)]
  return $.process.run(argv, { cwd: root, env: { CLAUDE_PROJECT_DIR: root }, timeoutMs: 30000 })
}

/** process-ledger `list` (process-ledger.pl:164-175). */
export async function sweepStatus($: Api, root: string): Promise<{ live: number; degraded: boolean } | null> {
  try {
    const r = await hookRun($, root, ['process-ledger', 'list'])
    return sweepOf(r.exitCode, r.stdout)
  } catch { return null }
}

/** The Mode button: one press changes the `verbosity:` line of workspace.yml, read again just before the write. */
export async function writeMode($: Api, root: string, to: Mode): Promise<boolean> {
  const path = `${root}/.claude/workspace.yml`
  const yml = await readText($, path)
  if (yml === null) return false
  try { await $.fs.write(path, withVerbosity(yml, to)); return true } catch { return false }
}
