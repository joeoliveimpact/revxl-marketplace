// Pure decisions for the workspace-superengine mod: no `$`, no I/O, so claude plugin test can check every one.
// register.tsx and io.ts do the reading and writing; every choice they act on is made here.
import { plural } from './lib'
import type { Counts } from './lib'
import { BEGINNER } from './words'

// ---- Version gate ----

/** Oldest Claude Code this mod runs on: the version every probe ran on. Below it the mod does nothing. */
export const MIN_VERSION = '2.1.341'

/** True when version `v` (`2.1.341`, `2.1.341-dev`, `2.1.341-dev.2026...`) is at least `min`. Unreadable: false. */
export function versionAtLeast(v: string | undefined, min: string): boolean {
  const a = /^(\d+)\.(\d+)\.(\d+)/.exec(v ?? ''), b = /^(\d+)\.(\d+)\.(\d+)/.exec(min)
  if (!a || !b) return false
  for (let i = 1; i <= 3; i++) if (Number(a[i]) !== Number(b[i])) return Number(a[i]) > Number(b[i])
  return true
}

// ---- Keys and paths ----

const SID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

/** A session id that can name a file without leaving its folder. */
export const validSid = (sid: unknown): sid is string => typeof sid === 'string' && SID.test(sid)

/** The workspace key: the root with `\` to `/`, lowercased, trailing slashes removed; its last 40 characters with every char outside [a-z0-9] to
 *  `_`, then `-` and 8 hex digits of a 32-bit FNV-1a hash (UTF-16 code units) of that whole root, so roots that differ
 *  only in punctuation or script get different keys. */
export function wsKey(root: string): string {
  const r = root.replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '')
  let h = 0x811c9dc5
  for (let i = 0; i < r.length; i++) h = Math.imul(h ^ r.charCodeAt(i), 0x01000193) >>> 0
  return `${r.replace(/[^a-z0-9]/g, '_').slice(-40)}-${h.toString(16).padStart(8, '0')}`
}

/** True when the workspace root is the person's home folder or a drive root (`C:/`, `/`): never a place to set up a
 *  workspace. Both paths with `\` to `/`, lowercased, trailing slashes removed. */
export function unsafeSetupRoot(root: string, home: string | null | undefined): boolean {
  const n = (p: string) => p.replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '')
  const r = n(root)
  return r === '' || /^[a-z]:$/.test(r) || (!!home && n(home) !== '' && r === n(home))
}

/** A plugin name that can name a folder (B17; helper.mjs prune accepts the same). */
export const validName = (name: unknown): name is string => typeof name === 'string' && /^[A-Za-z0-9_-]+$/.test(name)

/** The mod's data root, `<home>/.claude/<plugin name>/mod`, forward slashes, so a renamed test build never shares the
 *  real plugin's files (B17); null with no home or a name that cannot name a folder. */
export function modRoot(home: string | null | undefined, name: string): string | null {
  return home && validName(name) ? `${home.replace(/\\/g, '/').replace(/\/+$/, '')}/.claude/${name}/mod` : null
}

/** `<mod root>/sessions/<sid>.json`, or null with no home or an id that could leave the folder. */
export function sessionFile(home: string | null | undefined, sid: string, name: string): string | null {
  const root = modRoot(home, name)
  return root && validSid(sid) ? `${root}/sessions/${sid}.json` : null
}

// ---- State file shapes ----

/** `more`: beginner mode's "Show more" (the Fewzhun and Health tabs), kept per session like `details`. */
export type Session = { v: 1; session_id: string; workspace: string; ts: number; details: boolean;
  prompts: number; shown_terms: string[]; closeout_pressed: boolean; last_prompt_ts: number; more: boolean }
export type Lease = { owner: string; expires: number }

/** A session is live while its heartbeat is under 90 s old; the lease lasts as long. */
export const LIVE_MS = 90_000
export const LEASE_MS = 90_000

// ---- handoff.md (scripts/build_handoff.py, docs/session-summary-format.md "The generated handoff") ----

export const HANDOFF_START = '<!-- wsse:handoff:start -->'
export const HANDOFF_END = '<!-- wsse:handoff:end -->'
export type Pri = 'P0' | 'P1' | 'P2'
export type HandoffItem = { id: string; pri: Pri; text: string; age: string; stale: boolean }
export type Handoff = { state: 'missing' | 'empty' | 'ok' | 'damaged' | 'by-hand'; builtFrom: number | null; items: HandoffItem[] }

const OI = /OI-[A-Za-z0-9]+-[0-9]+/
// build_handoff.py age_text(): "new today", "open 1 day", "open N days"; Do first and Stale add "; <title>, <id8>".
const TAIL = /^(.*) \((new today|open \d+ days?)(?:; .*)?\)\s*$/
const count = (s: string, sub: string) => s.split(sub).length - 1

/** handoff.md with its items' ages as of now. The script writes an age when it builds the file, so "new today" stayed
 *  that way until the next build (Joe's look, 12.30.26): the days since "Built by build_handoff.py on <date>" are added.
 *  UTC days, as the script counts them. Only the generated part; a file built by hand has no ages. */
export function freshAges(text: string | null, nowMs: number): string | null {
  if (text === null) return null
  const a = text.indexOf(HANDOFF_START), b = text.indexOf(HANDOFF_END)
  const made = a < 0 || b < a ? null : text.slice(a, b)
  const built = made === null ? NaN : Date.parse(/^Built by build_handoff\.py on (\d{4}-\d{2}-\d{2}) /m.exec(made)?.[1] ?? '')
  const days = Math.floor(nowMs / 864e5) - Math.floor(built / 864e5)
  if (made === null || !(days > 0)) return text
  return text.slice(0, a) + made.split('\n').map(line => !/^[-*] /.test(line) || !OI.test(line) ? line
    : line.replace(/^(.*) \((?:new today|open (\d+) days?)((?:; .*)?\)\s*)$/, (_all, item: string, n: string | undefined, rest: string) => {
      const age = Number(n ?? 0) + days
      return `${item} (open ${age} ${age === 1 ? 'day' : 'days'}${rest}`
    })).join('\n') + text.slice(b)
}

/** The generated part of handoff.md, read by the session-start hook's own rule (session-start:142-158): one item per
 *  unique OI id on a `- ` or `* ` line between the markers; a line under `## Stale` is stale. The priority may be left
 *  out (then P2, as the format doc and parse_item() say). Text with no age tail keeps its whole rest and age ''.
 *  No markers at all = empty ("no generated part yet", session-start:146). A lone, repeated or out-of-order marker =
 *  damaged (session-start:147; build_handoff.py:405-411 refuses such a file). Item text is cut to 200 characters. */
export function parseHandoff(text: string | null): Handoff {
  if (text === null) return { state: 'missing', builtFrom: null, items: [] }
  const s = text.indexOf(HANDOFF_START), e = text.indexOf(HANDOFF_END)
  if (s < 0 && e < 0) return { state: 'empty', builtFrom: null, items: [] }
  if (count(text, HANDOFF_START) !== 1 || count(text, HANDOFF_END) !== 1 || e < s) return { state: 'damaged', builtFrom: null, items: [] }
  let hand = false, builtFrom: number | null = null, stale = false
  const seen = new Set<string>(), items: HandoffItem[] = []
  for (const line of text.slice(s + HANDOFF_START.length, e).split(/\r?\n/)) {
    if (/^Generated by hand/.test(line)) hand = true
    const b = /from (\d+) summaries/.exec(line)
    if (builtFrom === null && b) builtFrom = Number(b[1])
    if (line.startsWith('## ')) { stale = line.startsWith('## Stale'); continue }
    const m = /^[-*] /.test(line) ? OI.exec(line) : null
    if (!m || seen.has(m[0])) continue
    seen.add(m[0])
    let rest = line.slice(m.index + m[0].length), pri: Pri = 'P2'
    const p = /^\s*[[(]\s*(p[0-2])\s*[\])]/i.exec(rest)
    if (p) { pri = p[1]!.toUpperCase() as Pri; rest = rest.slice(p[0].length) }
    rest = rest.trim()
    const t = TAIL.exec(rest)
    items.push({ id: m[0], pri, text: clip(t ? t[1]!.trim() : rest, 200), age: t ? t[2]! : '', stale })
  }
  return { state: hand ? 'by-hand' : items.length ? 'ok' : 'empty', builtFrom, items }
}

// ---- Session record frontmatter (docs/session-summary-format.md "Frontmatter") ----

export type SessionRecord = { status: 'closed' | 'in-progress' | null; title: string | null; updated: string | null }

export function parseRecord(text: string | null): SessionRecord {
  const out: SessionRecord = { status: null, title: null, updated: null }
  if (text === null) return out
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return out
  for (const line of lines.slice(1)) {
    if (line.trim() === '---') break
    const kv = /^([A-Za-z_]+):\s*(.*?)\s*$/.exec(line)
    if (!kv) continue
    const v = kv[2]!.replace(/^"(.*)"$/, '$1')
    if (kv[1] === 'status') out.status = v === 'closed' || v === 'in-progress' ? v : null
    else if (kv[1] === 'title') out.title = v || null
    else if (kv[1] === 'updated') out.updated = v || null
  }
  return out
}

/** Notes a press in the pane made in a window nobody typed in: no log, and nothing but `- none`, ticked-off tasks and
 *  answered suggestions. There is nothing in them to close out or catch up on. */
export function onlyPresses(text: string | null): boolean {
  if (text === null || !/^transcript:\s*"?none"?\s*$/m.test(text)) return false
  return text.split(/\r?\n/).every(l => !/^\s*[-*+]\s/.test(l) || /^[-*]\s+(?:none\s*$|closes:|keeps:|settled:)/i.test(l))
}

// ---- Setup state ----

export type Setup = 'foreign' | 'not-set-up' | 'old-layout' | 'ok'
export type SetupInput = { hasClaudeMd: boolean; hasOverrides: boolean; hasRulesMd: boolean; workspaceYml: string | null;
  hasCheckpoint: boolean; hasFirmConfig: boolean; ghlFileCount: number }

/** Ported from hooks/session-start. Foreign, lines 44-54: firm.config.json, or 2+ GoHighLevel files unless workspace.yml
 *  has a `set_up_by:` or `scaffolded_by:` line starting `workspace-superengine` (line 49). Not set up, line 58: no
 *  CLAUDE.md, or neither .claude/rules/overrides.md nor RULES.md. Old layout, lines 105-110: the last `layout:` line of
 *  workspace.yml (lines 70-81, CR dropped) does not start with a number of 2 or more (an optional quote first), while
 *  workspace.yml or Checkpoint.md exists. The hook runs these as separate checks; one answer here takes them in that
 *  order. `ghlFileCount` counts the six files of line 45. A scaffolded folder with no workspace.yml (so no layout) and
 *  no Checkpoint.md is foreign too: the hook says nothing there (lines 105-112 print no OLD line, and the brief at
 *  line 289 is left out), so the mod stays silent as well. */
export function setupState(w: SetupInput): Setup {
  const ours = w.workspaceYml !== null && /^(set_up_by|scaffolded_by):[ \t]*workspace-superengine/m.test(w.workspaceYml)
  if (w.hasFirmConfig || (w.ghlFileCount >= 2 && !ours)) return 'foreign'
  if ((!w.hasOverrides && !w.hasRulesMd) || !w.hasClaudeMd) return 'not-set-up'
  if (w.workspaceYml === null && !w.hasCheckpoint) return 'foreign'
  let layout = ''
  for (const line of (w.workspaceYml ?? '').split('\n')) if (line.replace(/\r$/, '').startsWith('layout:')) layout = line.replace(/\r$/, '').slice(7)
  const n = /^\s*"?([0-9]+)/.exec(layout)
  if ((!n || Number(n[1]) < 2) && (w.workspaceYml !== null || w.hasCheckpoint)) return 'old-layout'
  return 'ok'
}

export type Mode = 'beginner' | 'standard'

/** The workspace's mode from workspace.yml's text, read as hooks/session-start:66-89 reads it: the last line starting
 *  `verbosity:`, the key, any `#` comment and the whitespace around the value dropped. Only `beginner`, in any case
 *  (the hook hands the raw value on), gives beginner; any other value, no such line or no file gives standard. It
 *  changes drawing only. */
export function verbosityOf(text: string | null): Mode {
  let v = ''
  for (const line of (text ?? '').split('\n')) if (line.startsWith('verbosity:')) v = line.slice(10).replace(/#.*/, '').trim()
  return v.toLowerCase() === 'beginner' ? 'beginner' : 'standard'
}

// ---- The person's own task app (references/tracker.md) ----

/** A workspace keeps its tasks in one system (Joe, 12.31.26: "one or the other"), and workspace.yml says which: a task
 *  app whose block is on, else the session notes (`trackerDeclined`), else nobody has picked yet and the pane asks.
 *  This is the app: the on-rule of scripts/build_handoff.py tracker_line, except that one wins here. `tracking`: `on`,
 *  Claude keeps it updated, which picking it means; `read`, only shown, from before that; '' an older block without it. */
export type TrackerCfg = { key: string; name: string; team: string; teamId: string; project: string; projectId: string; scope: string; tracking: 'on' | 'read' | '' }
const TRACKERS: Record<string, string> = { tracker: 'Tracker', linear: 'Linear', jira: 'Jira', asana: 'Asana', trello: 'Trello', clickup: 'ClickUp',
  github_issues: 'GitHub Issues', todoist: 'Todoist' }
/** One YAML scalar, as scripts/build_handoff.py `scalar` reads it: quoted text with its own escapes, or bare text up to ` #`. */
function scalarOf(raw: string): string {
  const v = raw.trim(), one = /^'((?:[^']|'')*)'/.exec(v), two = /^"((?:[^"\\]|\\.)*)"/.exec(v)
  return one ? one[1]!.replace(/''/g, "'") : two ? two[1]!.replace(/\\(["\\])/g, '$1') : /^['"]/.test(v) ? v.slice(1).split(v[0]!)[0]! : v.startsWith('#') ? '' : v.replace(/ #.*$/, '').trim()
}
function blocksOf(yml: string | null): Record<string, Record<string, string>> {
  const kids: Record<string, Record<string, string>> = {}
  let cur = ''
  for (const row of (yml ?? '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!row.trim() || row.trimStart().startsWith('#')) continue
    const top = /^([A-Za-z_][\w-]*):/.exec(row), kid = /^\s{1,4}([A-Za-z_][\w-]*):\s*(.*)$/.exec(row)
    if (top) { cur = top[1]!; kids[cur] = {} }
    else if (kid && cur) kids[cur]![kid[1]!] ??= scalarOf(kid[2]!)
  }
  return kids
}
export function trackerOf(yml: string | null): TrackerCfg | null {
  const kids = blocksOf(yml)
  for (const [key, label] of Object.entries(TRACKERS)) {
    const k = kids[key], says = k?.tracking?.toLowerCase() ?? '', on = ['on', 'true', 'yes'].includes(says)
    if (k && (k.status?.toLowerCase() === 'configured' || on)) return { key, name: (key === 'tracker' && k.name) || label, team: k.team ?? '', teamId: k.team_id ?? '',
      project: k.project ?? '', projectId: k.project_id ?? '', scope: k.scope ?? '', tracking: on ? 'on' : ['read', 'off', 'false', 'no'].includes(says) ? 'read' : '' }
  }
  return null
}
/** Which place a list belongs to: the block's id, else its name. scripts/tracker_tasks.py `place_key` is the same. */
export const placeKey = (cfg: TrackerCfg) => cfg.projectId || cfg.teamId || cfg.project
/** The person picked their session notes (or said no to an app): not asked again, nothing looked for. */
export const trackerDeclined = (yml: string | null) => { const k = blocksOf(yml); return Object.keys(TRACKERS).some(x => k[x]?.status?.toLowerCase() === 'declined') }

/** Where a top-level block starts and ends (its last indented line before the next top-level key), or null. */
function spanOf(rows: string[], key: string): [number, number] | null {
  const at = rows.findIndex(r => r.startsWith(`${key}:`))
  if (at < 0) return null
  let end = at + 1
  for (let i = at + 1; i < rows.length && !/^[^\s#]/.test(rows[i]!); i++) if (/^\s+[^\s#]/.test(rows[i]!)) end = i + 1
  return [at, end]
}
/** workspace.yml with these lines in one top-level block, at its top and at its own indent; its other lines (a list of
 *  projects, a comment) and everything outside it stay. */
export function withBlock(yml: string, key: string, kids: Record<string, string>): string {
  const nl = yml.includes('\r\n') ? '\r\n' : '\n', rows = yml.split(/\r?\n/), span = spanOf(rows, key)
  const was = span ? rows.slice(span[0] + 1, span[1]) : [], own = was.map(r => /^(\s+)[^\s#]/.exec(r)?.[1]).find(Boolean) ?? '  '
  const [pad, old] = own.length > 4 ? ['  ', []] : [own, was]      // no reader takes a deeper indent: then the block is written whole
  let gone = false                                                 // under a key that is replaced: what it held goes too
  const block = [`${key}:`, ...Object.entries(kids).map(([k, v]) => `${pad}${k}: ${k === 'status' ? v : `'${v.replace(/\s+/g, ' ').replace(/'/g, "''")}'`}`),
    ...old.filter(r => {
      if (!r.trim() || /^\s*#/.test(r)) return true
      if (r.startsWith(pad) && /^[^\s-]/.test(r.slice(pad.length))) gone = Object.keys(kids).some(k => r.startsWith(`${pad}${k}:`))
      return !gone
    })]
  if (!span) {
    while (rows.length && !rows[rows.length - 1]!.trim()) rows.pop()
    return [...rows, ...(rows.length ? [''] : []), ...block, ''].join(nl)
  }
  rows.splice(span[0], span[1] - span[0], ...block)
  return rows.join(nl)
}

/** The app's open tasks as saved by scripts/tracker_tasks.py or by the pane's own read; null when there is no list, or
 *  it is another app's or place's (changed since). The titles are other people's words: drawn, and quoted to Claude. */
export type TrackerItem = { id: string; title: string; pri: string; due: string }
export type TrackerList = { name: string; place: string; readAt: string; total: number; more: boolean; items: TrackerItem[]; read: TrackerRead | null }
const tidy = (v: unknown, most: number) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').replace(/[\s\x00-\x1f\x7f-\x9f]+/g, ' ').trim().slice(0, most)
const itemsFrom = (rows: unknown[]): TrackerItem[] => rows.map(obj).map(x => ({ id: tidy(x.id, 200), title: tidy(x.title, 200), pri: tidy(x.pri, 20), due: tidy(x.due, 20) }))
  .filter((x, i, all) => /^[A-Za-z0-9#][A-Za-z0-9._:#/-]{0,79}$/.test(x.id) && x.title && all.findIndex(y => y.id === x.id) === i)
export function trackerListOf(raw: unknown, cfg: TrackerCfg): TrackerList | null {
  const o = obj(raw)
  if (o.v !== 1 || !Array.isArray(o.items) || tidy(o.name, 40).toLowerCase() !== cfg.name.toLowerCase()) return null
  if ((typeof o.for === 'string' ? o.for : '') !== placeKey(cfg)) return null
  const items = itemsFrom(o.items)
  return { name: cfg.name, place: tidy(o.place, 80), readAt: tidy(o.read_at, 40), total: typeof o.total === 'number' && o.total >= items.length ? o.total : items.length,
    more: o.more === true, items, read: readOf(o.read) }
}

/** How the pane reads the app by itself, with no Claude: one call to a connector's tool, and where the answer keeps the
 *  list and each field (`page.items`). Linear's is made here; Claude saves another app's once it has seen it work. */
export type TrackerRead = { server: string; tool: string; args: Record<string, unknown>; list: string; id: string; title: string; pri: string; due: string }
const READS = new Set(['list', 'get', 'search', 'read', 'find'])
const NAMES = new Set(['linear', 'notion', 'trello', 'asana', 'clickup', 'todoist', 'jira', 'atlassian', 'monday', 'github', 'gitlab', 'airtable', 'google', 'sheets', 'highlevel', 'ghl', 'api'])
const WRITES = new Set(['create', 'update', 'delete', 'save', 'send', 'post', 'add', 'set', 'move', 'archive', 'execute', 'exec', 'run', 'write', 'remove', 'complete', 'close', 'edit',
  'assign', 'upload', 'import', 'merge', 'append', 'clear', 'copy', 'share', 'invite', 'cancel', 'trash', 'upsert', 'patch', 'put', 'insert', 'submit', 'publish', 'reply', 'comment',
  'rename', 'duplicate', 'reopen', 'unarchive', 'restore', 'reorder', 'drop', 'toggle', 'mark', 'replace', 'change', 'start', 'stop', 'reset', 'graphql', 'fetch', 'request'])
/** The pane's own call asks nobody, so only a tool whose name begins with reading (after the app's name, at most) and
 *  says nothing else is ever called. Too strict is fine: then Claude reads the app. scripts/tracker_tasks.py has the same. */
export const isReadTool = (tool: string) => {
  const w = tool.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  return READS.has(w[NAMES.has(w[0] ?? '') ? 1 : 0] ?? '') && !w.some(x => WRITES.has(x))
}
export function readOf(raw: unknown): TrackerRead | null {
  const o = obj(raw), s = (k: string) => (typeof o[k] === 'string' ? (o[k] as string) : ''), args = obj(o.args)
  if (!s('server') || !isReadTool(s('tool')) || !s('id') || !s('title') || JSON.stringify(args).length > 4000) return null
  return { server: s('server'), tool: s('tool'), args, list: s('list'), id: s('id'), title: s('title'), pri: s('pri'), due: s('due') }
}
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
/** Each connected Linear with the newer tool names, whatever its server is called: `prefix` is what a gateway puts first. */
export type LinearAt = { server: string; prefix: string }
export const linearsOf = (names: string[]): LinearAt[] => names.flatMap(n => {
  const m = /^mcp__(.+?)__(.*)ListIssues$/.exec(n)
  return m && names.includes(`mcp__${m[1]}__${m[2]}ListTeams`) ? [{ server: m[1]!, prefix: m[2]! }] : []
})
export function linearRead(cfg: TrackerCfg, at: LinearAt): TrackerRead | null {
  const view = UUID.test(cfg.projectId) ? { type: 'Project', projectId: cfg.projectId }
    : UUID.test(cfg.teamId) && !cfg.project ? { type: 'Team', teamId: cfg.teamId, facet: 'all', includeSubTeams: true } : null
  return view && { server: at.server, tool: `${at.prefix}ListIssues`, list: 'issues', id: 'identifier', title: 'title', pri: 'priority', due: 'dueDate', args: { view, limit: 50,
    filter: { statusType: { $is: ['triage', 'backlog', 'unstarted', 'started'] } }, orderBy: 'updatedAt',
    select: { identifier: true, title: true, priority: true, dueDate: true } } }
}
const dig = (v: unknown, path: string): unknown => (path ? path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), v) : v)
/** The tasks in one answer, or null when it isn't the list we know: then the last list stays. */
export function answerOf(text: string, r: TrackerRead): { items: TrackerItem[]; more: boolean } | null {
  let o: unknown
  try { o = JSON.parse(text) } catch { return null }
  const rows = dig(o, r.list)
  if (!Array.isArray(rows)) return null
  const items = itemsFrom(rows.map(x => ({ id: dig(x, r.id), title: dig(x, r.title), pri: r.pri && dig(x, r.pri), due: r.due && dig(x, r.due) })))
    .map(x => (x.pri === 'No priority' ? { ...x, pri: '' } : x))
  if (rows.length && !items.length) return null
  return { items: items.slice(0, 50), more: items.length > 50 || dig(o, 'page.hasMore') === true }
}

/** Linear can't list Urgent first (one way starts at Low, the other at none; seen live 12.31.26), so the pane reads up to
 *  PAGES pages and sorts: by priority, then the soonest due, else as they came. */
export const PAGES = 4
const RANK = ['Urgent', 'High', 'Medium', 'Low']
export function byWeight(items: TrackerItem[]): TrackerItem[] {
  const rank = (x: TrackerItem) => (RANK.indexOf(x.pri) + RANK.length + 1) % (RANK.length + 1), due = (x: TrackerItem) => x.due || '9999'
  return items.filter((x, i) => items.findIndex(y => y.id === x.id) === i).map((x, i) => ({ x, i }))
    .sort((a, b) => rank(a.x) - rank(b.x) || (due(a.x) < due(b.x) ? -1 : due(a.x) > due(b.x) ? 1 : a.i - b.i)).map(o => o.x)
}

/** The task apps connected here, by their tools. A connector's server can be a random id and a gateway names many apps,
 *  so an app counts when most of one server's tools speak of it. Sheets and CRMs hold more than tasks: never guessed. */
const APPS: [string, RegExp][] = [['Notion', /\bnotion/i], ['Trello', /\btrello/i], ['Asana', /\basana/i], ['ClickUp', /\bclick ?up/i], ['Todoist', /\btodoist/i],
  ['Jira', /\bjira/i], ['Monday', /\bmonday(\.com)?\b/i]]
export function appsOf(tools: { name: string; description?: string }[]): string[] {
  const by = new Map<string, string[]>()
  for (const t of tools) {
    const m = /^mcp__(.+?)__(.+)$/.exec(t.name)
    if (m) by.set(m[1]!, [...(by.get(m[1]!) ?? []), `${m[2]!.replace(/_/g, ' ')} ${t.description ?? ''}`])
  }
  const has = (re: RegExp) => [...by.values()].some(ts => ts.length > 2 && ts.filter(t => re.test(t)).length * 2 > ts.length)
  return [...(linearsOf(tools.map(t => t.name)).length ? ['Linear'] : []), ...APPS.filter(([, re]) => has(re)).map(([n]) => n)]
}
export type LinearProject = { id: string; name: string; team: string; teamId: string }
/** Null: not an answer we know. */
export function projectsOf(text: string): LinearProject[] | null {
  try {
    const rows = obj(JSON.parse(text)).projects
    return !Array.isArray(rows) ? null : rows.map(obj).map(p => ({ id: tidy(p.id, 40), name: tidy(p.name, 80), team: tidy(obj(p.leadTeam).name, 80), teamId: tidy(obj(p.leadTeam).id, 40) }))
      .filter(p => UUID.test(p.id) && p.name)
  } catch { return null }
}
/** The one project named as this workspace is (its name in workspace.yml, or its folder); two alike, or none: null. */
export function projectFor(projects: LinearProject[], yml: string | null, root: string): LinearProject | null {
  const flat = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}#+]/gu, '')
  const mine = new Set([flat(scalarOf(/^workspace_name:(.*)$/m.exec(yml ?? '')?.[1] ?? '')), flat(root.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '')])
  mine.delete('')
  const hit = projects.filter(p => mine.has(flat(p.name)))
  return hit.length === 1 ? hit[0]! : null
}

/** The mode the mod draws: what workspace.yml asks for only in a set-up workspace (`ok`) that is not the home folder or
 *  a drive root; everywhere else standard, so the mod adds nothing there and never reads or writes the seen file. */
export const modeIn = (asked: Mode, setup: Setup, root: string, home: string | null | undefined): Mode =>
  setup === 'ok' && !unsafeSetupRoot(root, home) ? asked : 'standard'

// ---- The lamps ----

/** The band and top-card counts. `approve`: the suggestions waiting (`suggestN`, for everyone) plus Fewzhun's notes; null
 *  while neither count is known (B3).
 *  Closed only while no typed prompt came after the record's `updated` time (B4); an unreadable `updated` leaves the
 *  record's status as it is. D2: `tasks` is null (not known) exactly when tasksLine shows its one line in place of the
 *  list (an old layout, no generated handoff, a damaged one; `setup` absent = ok). D3: `approveChecked` = the runner
 *  asked for the pending count (the snapshot's `approve_checked`). `app`: the task app this workspace picked, with its
 *  list as last read; the tasks are then its alone, and handoff.md is not counted. */
export function countsOf(x: { approveN: number | null; suggestN?: number | null; approveChecked?: boolean; fewzhun: boolean; fewzhunOld?: boolean; setup?: Setup; handoff: Handoff;
  app?: { name: string; list: TrackerList | null } | null; record: SessionRecord; session: Pick<Session, 'prompts' | 'closeout_pressed' | 'last_prompt_ts'> }): Counts {
  const saved = Date.parse(x.record.updated ?? '')
  const closed = x.record.status === 'closed' && !(Number.isFinite(saved) && x.session.last_prompt_ts > saved)
  const line = tasksLine(x.setup ?? 'ok', x.handoff)
  return {
    approve: x.fewzhun ? (x.approveN === null ? x.suggestN || null : x.approveN + (x.suggestN ?? 0)) : x.suggestN ?? null,
    approveChecked: x.fewzhun && x.approveChecked === true,
    fewzhun: x.fewzhun,
    fewzhunOld: x.fewzhun && x.fewzhunOld === true,
    ...(x.app ? { tasks: x.app.list?.total ?? null, tasksWhy: x.app.list ? null : 'unread' as const, waits: 0, app: x.app.name, more: x.app.list?.more === true } : {
      tasks: line === null ? x.handoff.items.length : null,
      tasksWhy: line === AFTER_UPGRADE ? 'old-layout' as const : line === DAMAGED ? 'damaged' as const : line === NO_HANDOFF ? 'no-handoff' as const : null,
      waits: x.handoff.items.filter(i => i.pri === 'P0').length }),
    close: closed ? 0 : x.session.prompts > 0 ? 1 : 0,
    closed,
    step: closed ? 3 : x.session.closeout_pressed ? 2 : x.session.prompts > 0 ? 1 : 0,
  }
}

/** "just now", "4 min ago", "2 hr ago", "3 days ago", or "not yet" with no time or one that cannot be read. */
export function agoText(nowMs: number, at: string | number | null): string {
  const t = typeof at === 'number' ? at : typeof at === 'string' ? Date.parse(at) : NaN
  if (!Number.isFinite(t)) return 'not yet'
  const min = Math.floor((nowMs - t) / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  if (min < 1440) return `${Math.floor(min / 60)} hr ago`
  const d = Math.floor(min / 1440)
  return `${d} ${d === 1 ? 'day' : 'days'} ago`
}

/** Beginner mode's Next row: the single best thing to do now, first match wins. `missed`: a past session was left open
 *  (notClosedOut); `approve`, `tasks`: the counts, null when not known; `closed`: this session's closeout is written and
 *  nothing was typed since (Counts.closed); `prompts`: typed prompts this session. */
export function nextHint(x: { missed: boolean; approve: number | null; closed: boolean; prompts: number; tasks: number | null; more?: boolean }): string {
  const N = BEGINNER.next
  if (x.missed) return N.missed
  if (x.approve !== null && x.approve > 0) return N.approve(x.approve)
  if (x.closed) return N.saved
  if (x.prompts === 0) return x.tasks !== null && x.tasks > 0 ? N.tasks(x.tasks, x.more) : N.start
  return N.going
}

// ---- Lease: one background runner per workspace ----

const leaseOk = (l: unknown): l is Lease => !!l && typeof (l as Lease).owner === 'string' && Number.isFinite((l as Lease).expires)

/** Take a missing, unreadable or expired lease; renew our own; else wait. */
export function leaseAction(lease: unknown, sid: string, nowMs: number): 'take' | 'renew' | 'wait' {
  if (!leaseOk(lease)) return 'take'
  if (lease.owner === sid) return 'renew'
  return lease.expires <= nowMs ? 'take' : 'wait'
}

/** Read back on the next tick: this session runs the background work only while the lease is its own and unexpired. */
export const isRunner = (lease: unknown, sid: string, nowMs: number) => leaseOk(lease) && lease.owner === sid && lease.expires > nowMs

// ---- Fewzhun gate (references/shared-format.md "WSSE contract") ----

export const PARTS = { pointer: '0.2.2', pending: '0.2.2', pane: '0.2.5', labels: '0.2.3', graph: '0.2.2' } as const
/** waits on the owner's P29 re-run; flip only on the owner's go */
export const LOOP_APPROVED = false

export const fewzhunCan = (detected: { version: string } | null, part: keyof typeof PARTS) =>
  !!detected && versionAtLeast(detected.version, PARTS[part])

/** Where Fewzhun's cli.json may be, in the order to try; the first readable one wins. Fewzhun's hooks/cli-pointer.mjs
 *  writes it to core/engine.mjs dataDir(): %LOCALAPPDATA% on Windows (~/AppData/Local when unset), $XDG_DATA_HOME when set, else
 *  ~/Library/Application Support on macOS or ~/.local/share. */
export function cliJsonCandidates(env: { LOCALAPPDATA?: string | null; XDG_DATA_HOME?: string | null; home?: string | null }): string[] {
  const home = env.home ? env.home.replace(/\\/g, '/').replace(/\/+$/, '') : null
  return [env.LOCALAPPDATA, home && `${home}/AppData/Local`, env.XDG_DATA_HOME, home && `${home}/Library/Application Support`, home && `${home}/.local/share`]
    .filter((d): d is string => !!d)
    .map(d => `${d.replace(/\\/g, '/').replace(/\/+$/, '')}/revxl/fewzhun-superengine/cli.json`)
}

// ---- Terms ----

export type Vocab = { version: 1; terms: { id: string; term: string; aliases: string[] }[] }

const WORD = /[\p{L}\p{N}_-]/u
const escRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Where `name` first stands as a whole token in `text` (Fewzhun's rule: `_` and `-` are part of a word), else -1. */
function tokenAt(text: string, name: string): number {
  const rx = new RegExp(escRx(name).replace(/\s+/g, '\\s+'), 'giu')
  for (let m = rx.exec(text); m; m = rx.exec(text)) {
    if (!WORD.test(text[m.index - 1] ?? ' ') && !WORD.test(text[m.index + m[0].length] ?? ' ')) return m.index
    rx.lastIndex = m.index + 1
  }
  return -1
}

/** A term the mod may use: non-empty, at most 80 characters (B10), not starting with `-` (A9; Fewzhun refuses those too), no control characters. */
export const usableTerm = (term: unknown): term is string =>
  typeof term === 'string' && !!term.trim() && term.length <= 80 && !term.trimStart().startsWith('-') && !/\p{Cc}/u.test(term)

/** The vocabulary's usable term entries, in order. A vocabulary is valid when `terms` is a list and `version` is absent
 *  or 1 (what Fewzhun itself accepts); anything else gives none. An entry whose `term` is not usable is skipped. */
export function vocabTerms(vocab: unknown): Vocab['terms'] {
  const v = vocab as { version?: unknown; terms?: unknown } | null
  if (!v || typeof v !== 'object' || (v.version !== undefined && v.version !== 1) || !Array.isArray(v.terms)) return []
  return (v.terms as Vocab['terms']).filter(t => !!t && usableTerm(t.term))
}

/** The canonical terms the prompt names, by `term` or an alias, whole-token, any case: prompt order, unique, every one
 *  (promptPlan cuts the new ones to 3). Only `vocabTerms` (valid vocabulary, usable terms) are matched. */
export function matchTerms(promptText: string, vocab: unknown): string[] {
  const found: [number, string][] = []
  for (const t of vocabTerms(vocab)) {
    const names = [t.term, ...(Array.isArray(t.aliases) ? t.aliases : [])].filter((n): n is string => typeof n === 'string' && !!n.trim())
    const at = Math.min(...names.map(n => tokenAt(promptText, n.trim())).filter(i => i >= 0))
    if (Number.isFinite(at)) found.push([at, t.term])
  }
  return [...new Set(found.sort((a, b) => a[0] - b[0]).map(f => f[1]))]
}

/** A term is offered once per session. */
export const newTerms = (matched: string[], shown: string[]) => matched.filter(t => !shown.includes(t))

// ---- Text length ----

/** At most `max` characters, cut at the last line end inside the limit when it sits in the last 200 characters before
 *  the limit, else at the limit; never inside a surrogate pair. */
export function clip(text: string, max = 1000): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max), nl = cut.lastIndexOf('\n')
  if (nl > 0 && nl >= max - 200) return cut.slice(0, nl)
  const c = cut.charCodeAt(max - 1)
  return c >= 0xd800 && c <= 0xdbff ? cut.slice(0, max - 1) : cut
}

// ---- Records line ----

export const RECORDS_LINE = 'Before saying what happened in an earlier session, start the records-check agent (Haiku); answer when it reports.'

const EARLIER = [/\b(last|previous|earlier|prior)\s+(session|conversation|week)\b/i, /\bwhat did we\b/i, /\bdid we already\b/i,
  /\bwhere did we leave off\b/i, /\bpick up where\b/i, /\bremember when\b/i]

export const asksAboutEarlierWork = (text: string) => EARLIER.some(r => r.test(text))

/** The pointer line; any run of whitespace in a term becomes one space. */
export const fallbackLine = (terms: string[]) => 'Fewzhun may know: ' + terms.map(t => t.replace(/\s+/g, ' ')).join(', ')

/** B10 + C6: the text added for one prompt, never more than `max` characters in all, in this order: the records line,
 *  the "Fewzhun may know" pointer. The pointer is never cut mid-word: terms drop from its end until it fits, and with
 *  none left there is no pointer. */
export function fitBlocks(x: { records: boolean; mayKnow: string[] }, max = 1000): string[] {
  const out: string[] = []
  let left = max
  const add = (b: string) => { out.push(b); left -= b.length }
  if (x.records && RECORDS_LINE.length <= left) add(RECORDS_LINE)
  for (let n = x.mayKnow.length; n > 0; n--) {
    const p = fallbackLine(x.mayKnow.slice(0, n))
    if (p.length <= left) { add(p); break }
  }
  return out
}

// ---- The per-prompt decision ----

/** A prompt that counts as work: typed (`composer` or `bridge`) and not a command (text starting with `/`, B5). */
export const isWork = (kind: string | undefined, text: string) => (kind === 'composer' || kind === 'bridge') && !text.startsWith('/')

export type PromptPlan = { records: boolean; mayKnow: string[]; mark: string[] }

/** Everything the prompt hook decides, before any I/O. Typed = `composer` or `bridge` only; a `/` command is not work.
 *  Every new matched term, at most 3 per prompt in prompt order, goes into the pointer and is marked shown; the terms
 *  already shown come off before the cut, so a new term is never dropped behind them. */
export function promptPlan(x: { kind: string | undefined; text: string; setup: Setup; fewzhun: { version: string } | null;
  vocab: unknown; session: Pick<Session, 'shown_terms'> }): PromptPlan {
  const plan: PromptPlan = { records: false, mayKnow: [], mark: [] }
  if (!isWork(x.kind, x.text) || x.setup === 'foreign') return plan
  plan.records = x.setup === 'ok' && asksAboutEarlierWork(x.text)
  if (!fewzhunCan(x.fewzhun, 'pointer')) return plan
  const fresh = newTerms(matchTerms(x.text, x.vocab), x.session.shown_terms).slice(0, 3)
  plan.mark = fresh
  plan.mayKnow = fresh
  return plan
}

// ---- State files: read with defaults (a missing or corrupt file is the defaults) ----

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {})
const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d)

/** This session's file, whole: every field the right type, else its default. */
export function sessionOf(raw: unknown, sid: string, workspace: string): Session {
  const o = obj(raw)
  return {
    v: 1, session_id: sid, workspace, ts: num(o.ts, 0),
    details: o.details === true,
    prompts: num(o.prompts, 0),
    shown_terms: Array.isArray(o.shown_terms) ? o.shown_terms.filter((t): t is string => typeof t === 'string') : [],
    closeout_pressed: o.closeout_pressed === true,
    last_prompt_ts: num(o.last_prompt_ts, 0),
    more: o.more === true,
  }
}

/** `approve_checked` (D3): the runner asked Fewzhun for the pending count; an older file without it = not asked yet.
 *  `approve_owner`: how many of `approve_n` only the owner can decide, in chat; an older file without it = 0.
 *  `approve_file`: notes approved but not moved in yet, the same way. */
export type Snapshot = { v: 1; ts: number; approve_n: number | null; approve_owner: number; approve_file: number; approve_checked: boolean; suggest_n: number | null;
  sweep: { live: number; degraded: boolean } | null }

export function snapshotOf(raw: unknown): Snapshot | null {
  const o = obj(raw)
  if (o.v !== 1) return null
  const s = obj(o.sweep)
  const n = typeof o.approve_n === 'number' && o.approve_n >= 0 ? o.approve_n : null
  return { v: 1, ts: num(o.ts, 0), approve_n: n, approve_owner: n === null ? 0 : Math.min(n, Math.max(0, num(o.approve_owner, 0))),
    approve_file: Math.max(0, num(o.approve_file, 0)), approve_checked: o.approve_checked === true, suggest_n: typeof o.suggest_n === 'number' && o.suggest_n >= 0 ? o.suggest_n : null,
    sweep: typeof s.live === 'number' && s.live >= 0 ? { live: s.live, degraded: s.degraded === true } : null }
}

/** Beginner mode's first-time help, per workspace (`<mod root>/seen/<wsKey>.json`): the tour done, presses of Closeout
 *  and Continue that showed their hint, sessions that showed the glossary lines. */
export type Seen = { v: 1; tour: boolean; closeout: number; cont: number; intro: number }

/** A missing or corrupt file reads as all zero and false. */
export function seenOf(raw: unknown): Seen {
  const o = obj(raw)
  return { v: 1, tour: o.tour === true, closeout: num(o.closeout, 0), cont: num(o.cont, 0), intro: num(o.intro, 0) }
}

/** Read, merge, write: `tour` is OR-ed and each count is the larger, so nothing is ever lowered and a write lost between
 *  two sessions only repeats one hint once. */
export const mergeSeen = (a: Seen, b: Partial<Seen>): Seen => ({ v: 1, tour: a.tour || b.tour === true,
  closeout: Math.max(a.closeout, b.closeout ?? 0), cont: Math.max(a.cont, b.cont ?? 0), intro: Math.max(a.intro, b.intro ?? 0) })

export function leaseOf(raw: unknown): Lease | null {
  return leaseOk(raw) ? { owner: raw.owner, expires: raw.expires } : null
}

// ---- Child output (Fewzhun's CLI, process-ledger) ----

/** `approvals pending --json` (shared-format.md "--json fields WSSE reads"): `n` counts both lists, `pending` and
 *  `owner` (decisions only the owner makes, each one; notes inside an open build are already left out of `pending`, so
 *  nothing counts twice); `owner` alone is 0 when absent or not a list. `file`: notes approved but not moved in yet
 *  (`approved_waiting`, from 0.2.5), which search does not find; they are not in `n`. Null when the exit is not 0, the output is not
 *  JSON or `pending` is not a list. */
export function pendingOf(exitCode: number, stdout: string): { n: number; owner: number; file: number } | null {
  if (exitCode !== 0) return null
  try {
    const o = obj(JSON.parse(stdout))
    if (!Array.isArray(o.pending)) return null
    const owner = Array.isArray(o.owner) ? o.owner.length : 0
    return { n: o.pending.length + owner, owner, file: Math.max(0, num(o.approved_waiting, 0)) }
  } catch { return null }
}

/** process-ledger `list` (process-ledger.pl:1206-1341): `STOPPABLE: N` counts what this workspace left running that is
 *  ours; a `! DEGRADED (last 24h):` line marks a ledger that missed something. Anything else (the UNAVAILABLE banner,
 *  a non-zero exit, no STOPPABLE line) cannot be read, so null. */
export function sweepOf(exitCode: number, stdout: string): { live: number; degraded: boolean } | null {
  if (exitCode !== 0 || !/^BACKGROUND PROCESS LEDGER\r?$/m.test(stdout)) return null
  const m = /^STOPPABLE: (\d+)/m.exec(stdout)
  return m ? { live: Number(m[1]), degraded: /^! DEGRADED \(last 24h\): /m.test(stdout) } : null
}

export type GraphResult = 'opened' | 'none' | 'failed'

/** `graph view --open`, by its exit code alone: 0 the page was written and opened, 1 no graph yet, anything else failed
 *  (2 refused, not a local install; 3 not set up here, or the page could not be written). */
export const graphResultOf = (exitCode: number): GraphResult => exitCode === 0 ? 'opened' : exitCode === 1 ? 'none' : 'failed'

/** `approvals open --channel pane --json` (shared-format.md 93): every open item with Fewzhun's own card text (`what`),
 *  kept whole. A `nonce` of null = answered in the chat, never here. `signed`: exit 2, the pane is off for this brain. */
export type PaneItem = { id: string; kind: string; nonce: string | null; title: string; what: string; why: string | null }
export type PaneList = { items: PaneItem[]; canApprove: boolean; signed: boolean }

export function paneListOf(exitCode: number, stdout: string): PaneList | null {
  if (exitCode === 2) return { items: [], canApprove: false, signed: true }
  if (exitCode !== 0) return null
  try {
    const o = obj(JSON.parse(stdout))
    if (!Array.isArray(o.items)) return null
    return { signed: false, canApprove: o.pane_can_approve === true,
      items: o.items.map(obj).filter(i => typeof i.id === 'string' && typeof i.title === 'string').map(i => ({ id: i.id as string,
        kind: typeof i.kind === 'string' ? i.kind : 'note', nonce: typeof i.nonce === 'string' ? i.nonce : null, title: i.title as string,
        what: typeof i.what === 'string' ? i.what : '', why: typeof i.why === 'string' ? i.why : null })) }
  } catch { return null }
}

/** One `approvals decide` press: `{ ok: true, ... }`, else its reason in Fewzhun's words. */
export function pressOf(stdout: string): { ok: boolean; reason: string } {
  try {
    const o = obj(JSON.parse(stdout))
    return { ok: o.ok === true, reason: String(o.reason ?? o.error ?? '') }
  } catch { return { ok: false, reason: '' } }
}

// ---- Suggestions (scripts/suggestions.py) ----

export type Kind = 'memory' | 'rule' | 'skill'
/** One card. `line` is exactly what a yes writes; `sha` names it. */
export type Suggestion = { id: string; kind: Kind; how: 'said' | 'seen'; line: string; sha: string; sessions: number; everywhere: boolean
  /** Where Claude thinks it belongs; `everywhere` only when the notes say so and this workspace offers it. */
  place: 'workspace' | 'everywhere' }
export type Suggestions = { items: Suggestion[]; long: { workspace: boolean; everywhere: boolean } }

/** `suggestions.py list --json`; null when it gave no list. An item with a missing part is left out, never guessed. */
export function suggestionsOf(exitCode: number, stdout: string): Suggestions | null {
  if (exitCode !== 0) return null
  try {
    const o = obj(JSON.parse(stdout)), long = obj(o.long)
    if (o.ok !== true || !Array.isArray(o.items)) return null
    return { long: { workspace: long.workspace === true, everywhere: long.everywhere === true },
      items: o.items.map(obj).filter(i => /^SG-[A-Za-z0-9]{8}-\d+$/.test(String(i.id)) && ['memory', 'rule', 'skill'].includes(String(i.kind))
        && typeof i.line === 'string' && i.line && /^[0-9a-f]{16}$/.test(String(i.sha)))
        .map(i => ({ id: i.id as string, kind: i.kind as Kind, how: i.how === 'said' ? 'said' : 'seen', line: i.line as string, sha: i.sha as string,
          sessions: num(i.sessions, 1), everywhere: i.everywhere === true, place: i.everywhere === true && i.place === 'everywhere' ? 'everywhere' : 'workspace' })) }
  } catch { return null }
}

/** `settle` and `undo`: `{ ok, reason }`. The last line is read: a launcher may print before it. */
export function settledOf(stdout: string): { ok: boolean; reason: string; undo: boolean } {
  try {
    const o = obj(JSON.parse(stdout.trim().split('\n').pop() ?? ''))
    return { ok: o.ok === true, reason: typeof o.reason === 'string' ? o.reason : '', undo: o.undo === true }
  } catch { return { ok: false, reason: '', undo: false } }
}

/** workspace.yml with its top-level `verbosity:` set to `to`; every other character stays. */
export function withVerbosity(yml: string, to: Mode): string {
  const nl = yml.includes('\r\n') ? '\r\n' : '\n'
  if (/^verbosity:/m.test(yml)) return yml.replace(/^verbosity:[ \t]*("[^"\r\n]*"|'[^'\r\n]*'|[^\s#]*)/m, `verbosity: ${to}`)
  return `${yml}${yml === '' || yml.endsWith('\n') ? '' : nl}verbosity: ${to}${nl}`
}

// ---- What the pane shows ----

/** One other session's summary in `sessions/` (io.readRecords reads the newest 10). */
export type PastSummary = { id8: string; status: SessionRecord['status']; title: string | null; updated: string | null }

/** B8: the first summary in `list` that is in progress, was last updated more than 24 hours ago (an unreadable time
 *  does not count), and whose session is not live: a past session was not closed out. Else null. */
export const notClosedOut = (list: PastSummary[] | null, liveIds: string[], nowMs: number): PastSummary | null =>
  (list ?? []).find(p => p.status === 'in-progress' && nowMs - Date.parse(p.updated ?? '') > 24 * 3_600_000
    && !liveIds.some(id => id.slice(0, 8) === p.id8)) ?? null

/** Open items, P0 first, otherwise in the handoff's own order. */
export const openItems = (h: Handoff) => [...h.items.filter(i => i.pri === 'P0'), ...h.items.filter(i => i.pri !== 'P0')]

export const AFTER_UPGRADE = 'Tasks show here after the upgrade.'
export const DAMAGED = 'The handoff file is damaged. Ask Claude to repair it.'
export const NO_HANDOFF = 'No handoff yet.'

/** B1: the one line Next up and the Tasks tab show in place of the list, or null to show the list (and its own "none"
 *  line). An old layout shows the upgrade line; a damaged file its repair line; no generated handoff (no file, or one
 *  with no generated part) "No handoff yet.", so neither ever says there is nothing open. */
export function tasksLine(setup: Setup, h: Handoff): string | null {
  if (setup === 'old-layout') return AFTER_UPGRADE
  if (h.state === 'damaged') return DAMAGED
  if (h.state === 'missing' || (h.state === 'empty' && h.builtFrom === null)) return NO_HANDOFF
  return null
}

export type HealthRow = { what: string; word: string; tone: 'success' | 'warning' | 'plain'; more: string }

/** The Health tab, real rows only. */
export function healthRows(x: { handoff: Handoff; summaries: number; runner: boolean; lease: Lease | null; sid: string; nowMs: number;
  sweep: Snapshot['sweep']; fewzhun: { version: string } | null; vocab: boolean; setup?: Setup }): HealthRow[] {
  const h = x.handoff
  const hand: HealthRow = h.state === 'missing' ? { what: 'Handoff', word: 'Missing', tone: 'plain', more: 'the next closeout writes it' }
    : h.state === 'damaged' ? { what: 'Handoff', word: 'Needs repair', tone: 'warning', more: 'ask Claude to repair it' }
    : h.state === 'empty' && h.builtFrom === null ? { what: 'Handoff', word: 'Nothing generated yet', tone: 'plain', more: '' }
    : h.state === 'by-hand' ? { what: 'Handoff', word: 'Written by hand', tone: 'plain', more: '' }
    : h.builtFrom !== null && h.builtFrom !== x.summaries
      ? { what: 'Handoff', word: 'Out of date', tone: 'warning', more: `built from the notes of ${plural(h.builtFrom, 'session', 'sessions')}, ${x.summaries} now` }
      : h.builtFrom !== null ? { what: 'Handoff', word: 'Fresh', tone: 'success', more: '' }
      : { what: 'Handoff', word: 'Generated', tone: 'plain', more: '' }
  const other = !!x.lease && x.lease.owner !== x.sid && x.lease.expires > x.nowMs
  // R2: the runner's work is off in a foreign folder or one not set up, so the row never says it runs there.
  const checks: HealthRow = x.setup === 'foreign' || x.setup === 'not-set-up' ? { what: 'Background checks', word: 'Off in this folder', tone: 'plain', more: '' }
    : { what: 'Background checks', word: x.runner ? 'Running in this window' : other ? 'Running in another session' : 'Starting',
      tone: x.runner || other ? 'success' : 'warning', more: '' }
  const s = x.sweep
  const left: HealthRow = { what: 'Background processes', word: !s ? 'Not checked yet' : s.live ? `${s.live} running` : 'None',
    tone: s && !s.live ? 'success' : 'warning', more: s?.degraded ? 'the process record missed something in the last day' : '' }
  // `vocab`: the vocabulary holds at least one usable term.
  const terms: HealthRow = !x.fewzhun ? { what: 'Fewzhun terms', word: 'Not detected yet', tone: 'warning', more: '' }
    : !fewzhunCan(x.fewzhun, 'pointer') ? { what: 'Fewzhun terms', word: 'Needs a Fewzhun update', tone: 'warning', more: '' }
    : !x.vocab ? { what: 'Fewzhun terms', word: 'No vocabulary yet', tone: 'plain', more: '' }
    : { what: 'Fewzhun terms', word: 'Ready', tone: 'success', more: 'Claude is pointed to Fewzhun when you type one' }
  return [hand, checks, left, terms]
}
