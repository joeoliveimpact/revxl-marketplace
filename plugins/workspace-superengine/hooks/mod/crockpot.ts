// Crockpot: keeps each session's prompt cache warm while its owner is away (through the night), and asks before an
// owner's message goes out into a cold cache.
//
// Ported from cache-tax 2.4.2 by Karan Bansal (hooks/register.ts: the keepwarm engine and the cold-send guard).
// Copyright (c) 2026 Karan Bansal. Released under the MIT License; the full notice is in THIRD-PARTY-NOTICES at the
// plugin root.
//
// Kept from cache-tax: the one-hour clock from the last main request, one `$.model.fork` ping 50 minutes after it, the
// warm-receipt test (a ping must read and write under a tenth of what it read), retries on a busy API (1, 2, 4 minutes),
// "nothing to fork" waiting for the next turn, the idle-break floor (pings stop at half a rewrite), compaction and
// resume handling, and the guard's ask / refuse-once flow and its unattended origins.
// Changed for workspace-superengine: no commands and no windows to arm; each session decides for itself (eligible()),
// with a fleet cap, a nightly budget, auth and plan-limit stops, and cache-tax coexistence. Prices come from the
// engine (estimated_cache_write_usd for a rewrite, the session's cost ledger for a ping), never a price table. No
// brand icon. Nothing here reads `surface` or `isInteractive`.

import type { EngineInterface, Register } from 'claude-code'

import { LIVE_MS, isWork, validSid } from './logic'
import { CROCKPOT } from './words'

// cache-tax's noun as its types/index.d.ts declares it (experimental until its 3.0); absent where cache-tax is not installed.
declare module 'claude-code' {
  interface EngineInterface {
    cacheTax: { status: () => Promise<{ keepwarm: 'on' | 'stopped' | 'off'; pingSkipped: boolean } & Record<string, unknown>> }
  }
}

type Api = EngineInterface
type On = Parameters<Register>[0]
type Timer = { cancel: () => void }

// ---- Defaults (Joe decides the final numbers) ----

export const TTL_MS = 60 * 60 * 1000
export const PING_AFTER_MS = 50 * 60 * 1000
const MIN_PING_MS = 60 * 1000
const MAX_RETRIES = 3
/** The guard asks only above this context (cache-tax's BIG_TOKENS). */
export const BIG_TOKENS = 50_000
/** A warm ping reads the prefix and writes only its own message: a write of this share of the read or more means it was cold. */
const WARM_WRITE_SHARE = 0.1
/** Pings in one idle break stop once they reach a rewrite divided by this (cache-tax's Ping floor, default 2). */
const PING_FLOOR = 2
const PING_PROMPT = 'Reply with the single word: warm'
/** A session counts as worked today while its owner's last prompt is under this old. */
export const WORKED_MS = 16 * 60 * 60 * 1000
/** A finished side session keeps warming only above this share of its context window, in percent. */
export const SIDE_KEEP_PCT = 25
/** At most this many sessions warm at once, across every workspace on this machine. */
export const FLEET_CAP = 3
export const DEFAULT_BUDGET = 1
export const BUDGETS = [0.5, 1, 2, 5] as const
/** Warming stops once any plan-usage window (five-hour, seven-day) is at least this full, in percent. */
export const PLAN_STOP_PCT = 80
/** A night runs from noon to noon, local time. */
export const NIGHT_TURN_HOUR = 12
// Prompts no person sent, so nobody could send them again after a refusal (cache-tax's UNATTENDED).
const UNATTENDED = new Set(['task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'projects-relay', 'coordinator', 'observer', 'observer-activity'])

// ---- Pure decisions ----

export type Why = 'auth' | 'cold' | 'plan' | 'budget' | 'fleet' | 'ttl' | 'floor' | 'failed' | 'busy' | 'cost' | 'you'

/** The night a moment belongs to, `YYYY-MM-DD` of the local date twelve hours earlier; `offsetMin` as getTimezoneOffset gives it. */
export function nightOf(ms: number, offsetMin = new Date(ms).getTimezoneOffset()): string {
  return new Date(ms - offsetMin * 60_000 - NIGHT_TURN_HOUR * 3_600_000).toISOString().slice(0, 10)
}

/** Whether this session warms now, and until when. `prompts`, `lastOwnerAt`: its owner's typed prompts and the last one's
 *  time. A side session's first typed-looking prompt is read as its parent's brief, so the owner has typed in it from the
 *  second on. A side session the owner never typed in is finished once its turn ends; it keeps warming only above
 *  SIDE_KEEP_PCT of its context. A session the owner never typed in is skipped. */
export function eligible(x: { now: number; prompts: number; lastOwnerAt: number; side: boolean; pct: number | null; lastRequestAt: number }): { ok: boolean; until: number } {
  const worked = x.lastOwnerAt > 0 && x.now - x.lastOwnerAt < WORKED_MS
  if (worked && x.prompts >= (x.side ? 2 : 1)) return { ok: true, until: x.lastOwnerAt + WORKED_MS }
  if (x.side && (x.pct ?? 0) > SIDE_KEEP_PCT && x.lastRequestAt > 0 && x.now - x.lastRequestAt < WORKED_MS) return { ok: true, until: x.lastRequestAt + WORKED_MS }
  return { ok: false, until: 0 }
}

/** How many live warming sessions came before this one: it may warm while that is under FLEET_CAP. */
export const fleetRank = (me: { sid: string; since: number }, others: { sid: string; since: number }[]) =>
  others.filter(o => o.sid !== me.sid && (o.since < me.since || (o.since === me.since && o.sid < me.sid))).length

/** A ping's receipt is warm when it read the cache and wrote under a tenth of what it read. */
export const warmReceipt = (u: { cache_read_input_tokens: number; cache_creation_input_tokens: number }) =>
  u.cache_read_input_tokens > 0 && u.cache_creation_input_tokens < WARM_WRITE_SHARE * u.cache_read_input_tokens

export const fmtUsd = (usd: number) => '$' + (usd >= 100 ? usd.toFixed(0) : usd.toFixed(2))

export function fmtDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 60000)), h = Math.floor(total / 60), m = total % 60
  return h > 0 ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`
}

/** One session's Crockpot file, `<mod root>/sessions/<sid>.crock.json`: what it spent tonight, whether it is warming and
 *  since when, and the last rewrite rate the engine priced for its model (dollars a token). helper.mjs prune removes it
 *  with the session files once `ts` is 7 days old. */
export type CrockFile = { v: 1; ts: number; night: string; spent: number; warming: boolean; since: number; model: string | null; rate: number | null }

const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d)

export function crockFileOf(raw: unknown): CrockFile {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
  return { v: 1, ts: num(o.ts, 0), night: typeof o.night === 'string' ? o.night : '', spent: Math.max(0, num(o.spent, 0)),
    warming: o.warming === true, since: num(o.since, 0), model: typeof o.model === 'string' ? o.model : null,
    rate: typeof o.rate === 'number' && o.rate > 0 && Number.isFinite(o.rate) ? o.rate : null }
}

/** The settings, `<mod root>/crockpot.json`: off until its owner turns it on (Joe 12.22.26, until a live test proves a
 *  ping keeps the cache warm), the nightly budget one of BUDGETS. */
export type CrockSettings = { on: boolean; budget: number }

export function settingsOf(raw: unknown): CrockSettings {
  const o = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  return { on: o.on === true, budget: (BUDGETS as readonly number[]).includes(o.budget as number) ? o.budget as number : DEFAULT_BUDGET }
}

export type Fleet = { warming: { sid: string; since: number }[]; spent: number; rates: Record<string, { rate: number; ts: number }> }

/** The other sessions, from the session folder's listing: a warming one counts only while its heartbeat file is live;
 *  every one's spend tonight counts, live or not. Files over 36 hours old are skipped unread. */
export function fleetOf(files: { name: string; mtimeMs: number }[], read: Record<string, CrockFile>, me: string, now: number, night: string): Fleet {
  const live = new Set(files.filter(f => /\.json$/.test(f.name) && !f.name.endsWith('.crock.json') && now - f.mtimeMs < LIVE_MS).map(f => f.name.slice(0, -5)))
  const out: Fleet = { warming: [], spent: 0, rates: {} }
  for (const [sid, c] of Object.entries(read)) {
    if (sid === me) continue
    if (c.night === night) out.spent += c.spent
    if (c.warming && live.has(sid)) out.warming.push({ sid, since: c.since })
    if (c.model && c.rate && (out.rates[c.model]?.ts ?? -1) < c.ts) out.rates[c.model] = { rate: c.rate, ts: c.ts }
  }
  return out
}

// ---- State: this process's session ----

type Receipt = { read: number; write: number; usd: number | null }
type S = {
  sid: string; lastRequestAt: number; ctx: number; pct: number | null; model: string | null; compacted: boolean
  pending: Timer | null; inFlight: boolean; tick: number; gen: number; retries: number; waitForTurn: boolean
  warming: boolean; since: number; until: number; stopped: Why | null; idleFor: 'cache-tax' | null; last: Receipt | null; breakUsd: number
  night: string; spent: number; rate: number | null; rateModel: string | null; ackedAt: number
  side: boolean | null; loaded: boolean
}
const fresh = (sid = ''): S => ({ sid, lastRequestAt: 0, ctx: 0, pct: null, model: null, compacted: false, pending: null, inFlight: false,
  tick: 0, gen: 0, retries: 0, waitForTurn: false, warming: false, since: 0, until: 0, stopped: null, idleFor: null, last: null, breakUsd: 0,
  night: '', spent: 0, rate: null, rateModel: null, ackedAt: 0, side: null, loaded: false })
let s: S = fresh()
export const settings: CrockSettings = { on: false, budget: DEFAULT_BUDGET }
let fleet: Fleet = { warming: [], spent: 0, rates: {} }

/** What register.tsx hands Crockpot: null while the mod is off here (version gate, nothing read yet, or a folder that
 *  shows no band); else the mod root, this session's id as last read, its owner's prompts, beginner mode. */
export type Here = { md: string; home: string | null; sid: string; prompts: number; lastOwnerAt: number; beginner: boolean }
let host: { here: () => Here | null } = { here: () => null }
/** Asks for a redraw of the band and pane; never throws. */
function redraw($: Api) {
  try { void $.ui.invalidate('ui.render') } catch { /* the next refresh draws it */ }
}

const W = (h: Here | null) => (h?.beginner ? CROCKPOT.beginner : CROCKPOT.standard)

// ---- Files ----

async function readJson($: Api, path: string): Promise<unknown> {
  try { return JSON.parse(await $.fs.read(path)) } catch { return null }
}
const crockPath = (md: string, sid: string) => `${md}/sessions/${sid}.crock.json`

async function writeMine($: Api, h: Here, now: number) {
  if (!validSid(s.sid)) return
  const f: CrockFile = { v: 1, ts: now, night: s.night, spent: s.spent, warming: s.warming, since: s.since, model: s.rateModel, rate: s.rate }
  try { await $.fs.write(crockPath(h.md, s.sid), JSON.stringify(f) + '\n') } catch { /* the next write tries again */ }
}

/** The settings file and the other sessions' Crockpot files. Never throws. */
export async function readFleet($: Api, md: string, me: string, now: number): Promise<void> {
  Object.assign(settings, settingsOf(await readJson($, `${md}/crockpot.json`)))
  let files: { name: string; mtimeMs: number }[] = []
  try { files = await $.fs.list(`${md}/sessions`) } catch { /* none */ }
  const read: Record<string, CrockFile> = {}
  for (const f of files) {
    const sid = f.name.endsWith('.crock.json') ? f.name.slice(0, -'.crock.json'.length) : ''
    if (!validSid(sid) || sid === me || now - f.mtimeMs > 36 * 3_600_000) continue
    read[sid] = crockFileOf(await readJson($, `${md}/sessions/${f.name}`))
  }
  fleet = fleetOf(files, read, me, now, nightOf(now))
}

export async function saveSettings($: Api, change: Partial<CrockSettings>) {
  const h = host.here()
  Object.assign(settings, change)
  redraw($)
  if (h) try { await $.fs.write(`${h.md}/crockpot.json`, JSON.stringify({ v: 1, ...settings }) + '\n') } catch { /* kept in memory */ }
  if (h) await arm($).catch(() => {})
}

// ---- The engine ----

/** Reads the session the process runs now; a new id (a /clear or a resume) starts the state over, with its own file. */
async function seat($: Api) {
  const id = await $.session.id()
  if (id === s.sid && s.loaded) return
  if (id !== s.sid) { disarm(); s = fresh(id) }
  s.loaded = true
  const h = host.here()
  if (!h) { s.loaded = false; return }
  const mine = crockFileOf(await readJson($, crockPath(h.md, id)))
  const now = await $.clock.now()
  if (mine.night === nightOf(now)) { s.night = mine.night; s.spent = mine.spent }
  if (mine.rate && !s.rate) { s.rate = mine.rate; s.rateModel = mine.model }
}

function disarm() {
  if (s.pending) s.pending.cancel()
  s.pending = null
  s.tick++
}

function isCold(now: number) {
  return s.lastRequestAt > 0 && !s.compacted && now - s.lastRequestAt >= TTL_MS
}

/** The engine's rewrite rate for the session's model: this session's own reading, else another session's. */
function rate(): number | null {
  if (s.rate && (!s.model || !s.rateModel || s.rateModel === s.model)) return s.rate
  return s.model ? fleet.rates[s.model]?.rate ?? null : null
}
const coldUsd = () => { const r = rate(); return r && s.ctx > 0 ? r * s.ctx : null }

async function setWarming($: Api, on: boolean, now: number) {
  const was = s.warming
  s.warming = on
  if (on && !was) s.since = now
  const h = host.here()
  if (h && on !== was) await writeMine($, h, now)
  if (on !== was) redraw($)
}

async function stop($: Api, why: Why | null) {
  s.stopped = why
  s.retries = 0
  s.gen++
  disarm()
  await setWarming($, false, await $.clock.now())
  redraw($)
}

/** cache-tax's read-only noun (its README, "Reading the state from another mod"), where cache-tax is installed: null
 *  when it is not (there is then no `$.cacheTax`, so the call throws) or the call fails. The engine requires the noun
 *  spelled at the call site, so it is never held in a variable. */
async function cacheTax($: Api): Promise<{ keepwarm?: string; pingSkipped?: boolean } | null> {
  try {
    const st: unknown = await $.cacheTax.status()
    return st && typeof st === 'object' ? st as { keepwarm?: string; pingSkipped?: boolean } : null
  } catch { return null }
}

/** Is this a side session, by its Desktop record (helper.mjs side), asked once: false off Desktop or on any failure.
 *  The records sit under %APPDATA% on Windows and ~/Library/Application Support on macOS. */
async function sideOf($: Api, h: Here): Promise<boolean> {
  if (s.side !== null) return s.side
  s.side = false
  if (!validSid(s.sid)) return false
  try {
    const appData = ((await $.env.get('APPDATA')) || (h.home ? `${h.home}/Library/Application Support` : '')).replace(/\\/g, '/')
    if (!appData) return false
    const r = await $.process.run(['node', `${$.plugin.root}/hooks/mod/helper.mjs`, 'side', '--sid', s.sid, '--dir', `${appData}/Claude/claude-code-sessions`], { timeoutMs: 10000 })
    const o = r.exitCode === 0 ? JSON.parse(r.stdout) as { ok?: unknown; side?: unknown } : null
    s.side = !!o && o.ok === true && o.side === true
  } catch { s.side = false }
  return s.side
}

/** Every check before a ping, in order; null when it may go. 'rest' is not a stop: the session just is not one to warm
 *  now (Crockpot off, nothing worked today, a finished side session, past its time). */
async function checks($: Api, h: Here, now: number): Promise<Why | 'rest' | 'cache-tax' | null> {
  if (!settings.on) return 'rest'
  const prompts = h.sid === s.sid ? h.prompts : 0, lastOwnerAt = h.sid === s.sid ? h.lastOwnerAt : 0
  const needSide = prompts === 1 || (prompts === 0 && (s.pct ?? 0) > SIDE_KEEP_PCT)
  const side = needSide ? await sideOf($, h) : false
  const el = eligible({ now, prompts, lastOwnerAt, side, pct: s.pct, lastRequestAt: s.lastRequestAt })
  s.until = el.until
  if (!el.ok || el.until <= now) return 'rest'
  const ct = await cacheTax($)
  if (ct && ct.keepwarm === 'on' && ct.pingSkipped !== true) return 'cache-tax'
  try {
    const u = await $.session.usage()
    if (typeof u.context?.tokens === 'number' && u.context.tokens > 0) s.ctx = u.context.tokens
    if (typeof u.context?.percent === 'number') s.pct = u.context.percent
    // Plan windows are empty off a subscription, so none means pings would be billed. `$.session.identity()` would say
    // it outright, but the engine answers that only for mods an organization's managed settings enable (measured 12.22.26).
    if (!u.rateLimits?.length) return 'auth'
    if (u.rateLimits.some(l => typeof l.percentUsed === 'number' && l.percentUsed >= PLAN_STOP_PCT)) return 'plan'
    // promptCache arrived after 2.1.332's declarations; absent there, so read loosely.
    if ((u as { promptCache?: { ttl?: string } }).promptCache?.ttl === '5m') return 'ttl'
  } catch { return 'cost' }
  await readFleet($, h.md, s.sid, now)
  if (!settings.on) return 'rest'
  if (fleetRank({ sid: s.sid, since: s.warming ? s.since : now }, fleet.warming) >= FLEET_CAP) return 'fleet'
  if (s.night !== nightOf(now)) { s.night = nightOf(now); s.spent = 0 }
  const next = s.last?.usd ?? 0
  if (fleet.spent + s.spent + next >= settings.budget) return 'budget'
  const rewrite = coldUsd()
  if (rewrite !== null && s.last?.usd != null && s.breakUsd + next >= rewrite / PING_FLOOR) return 'floor'
  return null
}

/** After an answer, a stop or a change: sets the ping timer, or says why there is none. */
export async function arm($: Api): Promise<void> {
  disarm()
  const h = host.here()
  if (!h || !s.loaded) return
  const now = await $.clock.now()
  disarm()
  if (s.stopped || s.idleFor || !s.lastRequestAt || s.compacted || s.waitForTurn || isCold(now) || s.inFlight) return setWarming($, false, now)
  const tick = s.tick
  const why = await checks($, h, now)
  if (s.tick !== tick) return
  if (why === 'rest') return setWarming($, false, now)
  if (why === 'cache-tax') { s.idleFor = 'cache-tax'; return setWarming($, false, now) }
  if (why) return stop($, why)
  const untilCold = s.lastRequestAt + TTL_MS - now
  const due = Math.max(1000, s.lastRequestAt + PING_AFTER_MS - now)
  s.pending = $.clock.after(Math.min(s.until - now, untilCold, due), () => { void ping($).catch(() => {}) })
  await setWarming($, true, now)
}

async function costNow($: Api): Promise<number | null> {
  try { const c = (await $.session.usage()).cost?.usd; return typeof c === 'number' && Number.isFinite(c) ? c : null } catch { return null }
}

async function ping($: Api) {
  s.pending = null
  const tick = s.tick
  const now = await $.clock.now()
  if (s.tick !== tick) return s.pending || s.inFlight ? undefined : arm($)
  if (s.inFlight) return
  const h = host.here()
  if (!h) return
  if (!s.lastRequestAt || s.compacted || s.waitForTurn || isCold(now)) return arm($)
  // A request since this timer was set moved the clock; schedule from it.
  if (now - s.lastRequestAt < PING_AFTER_MS - 1000) return arm($)
  // A host that slept past a retry's slot must not send it inside the last minute.
  if (s.retries && now >= s.lastRequestAt + TTL_MS - MIN_PING_MS) return stop($, 'busy')
  const why = await checks($, h, now)
  if (s.tick !== tick) return
  if (why === 'rest') return setWarming($, false, now)
  if (why === 'cache-tax') { s.idleFor = 'cache-tax'; return setWarming($, false, now) }
  if (why) return stop($, why)
  const gen = s.gen, sentAt = s.lastRequestAt, sid = s.sid
  const before = await costNow($)
  s.inFlight = true
  const sent = await $.model.fork({ prompt: PING_PROMPT }).then(reply => ({ reply }), (err: unknown) => ({ err }))
  const after = await costNow($)
  const at = await $.clock.now()
  s.inFlight = false
  if (s.sid !== sid) return
  // What the ping cost, by the engine's own ledger. An owner's turn that overlapped the fork is counted in with it.
  const billed = 'err' in sent || (!!sent.reply && 'usage' in sent.reply)
  const usd = before !== null && after !== null && after >= before ? after - before : null
  if (billed && usd !== null && usd > 0) {
    if (s.night !== nightOf(at)) { s.night = nightOf(at); s.spent = 0 }
    s.spent += usd
    s.breakUsd += usd
    await writeMine($, h, at)
  }
  // A stop, a compaction or a main request replaced what this fork was sent for: its reply is dropped.
  if (gen !== s.gen || s.lastRequestAt !== sentAt) return s.pending ? undefined : arm($)
  if ('err' in sent) return stop($, 'failed')
  const reply = sent.reply
  if (!reply) return stop($, 'failed')
  if (reply.isAnswered === false) {
    // A restarted process has no conversation to fork until its first turn; the session waits for one.
    if (reply.reason === 'nothing-to-fork') { s.waitForTurn = true; return arm($) }
    if (reply.reason === 'api-error' && (reply.status === null || reply.status === 429 || reply.status >= 500)) {
      const wait = MIN_PING_MS * 2 ** s.retries
      if (s.retries < MAX_RETRIES && at + wait < s.lastRequestAt + TTL_MS - MIN_PING_MS) {
        s.retries++
        disarm()
        s.pending = $.clock.after(wait, () => { void ping($).catch(() => {}) })
        redraw($)
        return
      }
      return stop($, 'busy')
    }
    return stop($, 'failed')
  }
  const u = reply.usage
  s.last = { read: u.cache_read_input_tokens, write: u.cache_creation_input_tokens, usd: billed ? usd : 0 }
  if (!warmReceipt(u)) return stop($, 'cold')
  if (usd === null) return stop($, 'cost')
  s.retries = 0
  s.lastRequestAt = now
  await arm($)
}

// ---- What the band and Settings draw ----

export type View = { show: boolean; tone: 'on' | 'off' | 'stopped' | 'idle'; lead: string; rest: string; warmingHere: boolean; n: number; spent: number; reason: string | null }

/** The Crockpot lamp's line. Drawn only when there is something to say: sessions warming, money spent tonight, a stop
 *  in this session or cache-tax warming it. Off, the default, draws no lamp unless money was spent tonight. */
export function view(beginner: boolean, now: number): View {
  const w = beginner ? CROCKPOT.beginner : CROCKPOT.standard
  const tonight = nightOf(now)
  const spent = fleet.spent + (s.night === tonight ? s.spent : 0)
  const n = fleet.warming.length + (s.warming ? 1 : 0)
  const money = w.money(fmtUsd(spent), fmtUsd(settings.budget))
  const reason = s.stopped ? w.why[s.stopped](FLEET_CAP) : null
  const base = { warmingHere: s.warming, n, spent, reason }
  if (!settings.on) return { ...base, show: spent > 0, tone: 'off', lead: w.off, rest: spent > 0 ? ` · ${money}` : '' }
  if (s.idleFor) return { ...base, show: true, tone: 'idle', lead: w.idle, rest: ` · ${w.idleWhy}` }
  if (n > 0) return { ...base, show: true, tone: 'on', lead: w.on, rest: ` · ${w.warming(n)} · ${money}` }
  if (reason) return { ...base, show: true, tone: 'stopped', lead: w.stopped, rest: ` · ${reason}` }
  if (spent > 0) return { ...base, show: true, tone: 'on', lead: w.name, rest: ` ${w.spent(fmtUsd(spent), fmtUsd(settings.budget))}` }
  return { ...base, show: false, tone: 'on', lead: '', rest: '' }
}

/** The band's Stop warming button: stops this session until its owner types again. */
export function stopHere($: Api) {
  return stop($, 'you')
}

// ---- The cold-send guard (cache-tax's prompt.submit) ----

/** Before an owner's message goes into a cold cache: asks in the engine's dialog; dismissed or unanswerable, refuses once
 *  and the resend goes through. Steps aside where cache-tax answers, since its own guard asks. Null lets the prompt on. */
export async function guard($: Api, e: { text?: unknown; origin?: { kind?: string } }): Promise<{ drop: string } | null> {
  try {
    const h = host.here()
    if (!h || typeof e.text !== 'string') return null
    const kind = e.origin?.kind
    if (kind === 'plugin') return null
    await seat($)
    if (isWork(kind, e.text) && s.stopped === 'you') { s.stopped = null; redraw($) }
    if (e.text.trimStart().startsWith('/')) return null
    const now = await $.clock.now()
    if (!isCold(now) || s.ctx < BIG_TOKENS) return null
    if (await cacheTax($)) return null
    const w = W(h), usd = coldUsd(), price = usd === null ? null : fmtUsd(usd)
    const ago = fmtDuration(now - s.lastRequestAt - TTL_MS), tokens = s.ctx.toLocaleString('en-US')
    if (kind && UNATTENDED.has(kind)) { $.ui.log(w.guardPassed(ago, tokens, price, kind)); return null }
    if (s.ackedAt && s.ackedAt === s.lastRequestAt) { s.ackedAt = 0; return null }
    const sid = s.sid, send = w.send(price)
    let answer: string | null = null
    try { answer = await $.ui.ask(w.guardAsk(ago, tokens, price), { header: CROCKPOT.name, options: [send, w.keep] }) } catch { answer = null }
    if (s.sid !== sid) return { drop: w.moved }
    if (answer === send) return null
    if (answer !== null) return { drop: w.notSent(price) }
    s.ackedAt = s.lastRequestAt
    return { drop: w.refused(ago, tokens, price) }
  } catch { return null }
}

// ---- The hooks ----

export function registerCrockpot(on: On, h: { here: () => Here | null }) {
  host = h

  on('turn.step', async function* ($, e, next) {
    let main = false
    try {
      if (!e.agentId && host.here()) {
        await seat($)
        s.lastRequestAt = await $.clock.now()
        main = true
      }
    } catch { /* the turn goes on */ }
    const r = yield* next(e)
    try {
      const u = r.usage
      // A response over the new prefix after a compaction: the clock is good again.
      if (main && s.compacted && u && u.cache_read_input_tokens + u.cache_creation_input_tokens > 0) {
        s.compacted = false
        s.ctx = u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens
      }
    } catch { /* nothing */ }
    return r
  })

  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    try {
      if (e.agentId || !host.here()) return r
      await seat($)
      const now = await $.clock.now()
      // turn.step stamps the exact request time; when no step of this turn did, the turn's end is the floor.
      if ((e.usage || !e.isAborted) && now - s.lastRequestAt > e.durationMs) s.lastRequestAt = now
      if (e.usage || (!e.isAborted && e.reason !== 'error')) {
        s.compacted = false
        s.waitForTurn = false
        s.breakUsd = 0
      }
      if (e.usage?.model) s.model = e.usage.model
      try {
        const u = await $.session.usage()
        if (typeof u.context?.tokens === 'number' && u.context.tokens > 0) s.ctx = u.context.tokens
        else if (e.usage) s.ctx = e.usage.input_tokens + e.usage.cache_read_input_tokens + e.usage.cache_creation_input_tokens
        if (typeof u.context?.percent === 'number') s.pct = u.context.percent
      } catch { /* the last figures stand */ }
      // A new turn starts a new break: a stop for this break's reasons ends; Stop warming waits for the owner.
      if (s.stopped !== 'you') s.stopped = null
      s.idleFor = null
      s.ackedAt = 0
      await arm($)
    } catch { /* the session goes on */ }
    return r
  })

  on('session.compact', async ($, e, next) => {
    const r = await next(e)
    try {
      if (!e.agentId && e.trigger !== 'precompute' && r.skip === undefined) {
        s.compacted = true
        s.ctx = 0
        s.gen++
        disarm()
        await setWarming($, false, await $.clock.now())
      }
    } catch { /* nothing */ }
    return r
  })

  // A resumed or forked transcript: its clock, context and the engine's price for re-caching it seed the state.
  on('classic.SessionStart', async ($, e, next) => {
    const r = await next(e)
    try {
      if (e.source !== 'resume' && e.source !== 'fork' && e.source !== 'clear') return r
      disarm()
      s = fresh(await $.session.id())
      if (e.source === 'clear') return r
      const now = await $.clock.now()
      if (typeof e.context_tokens === 'number' && e.context_tokens > 0) s.ctx = e.context_tokens
      if (typeof e.seconds_since_last_response === 'number') s.lastRequestAt = now - e.seconds_since_last_response * 1000
      if (typeof e.model === 'string') s.model = e.model
      if (typeof e.estimated_cache_write_usd === 'number' && e.estimated_cache_write_usd > 0 && s.ctx > 0) {
        s.rate = e.estimated_cache_write_usd / s.ctx
        s.rateModel = s.model
      }
    } catch { /* nothing */ }
    return r
  })

  // A model switch: the engine prices a rewrite on the new model. Its cache is not written yet, so a ping before the
  // next turn would pay for the whole context; warming waits for that turn.
  on('classic.PostModelSwitch', async ($, e, next) => {
    const r = await next(e)
    try {
      s.model = e.to_model
      if (e.context_tokens > 0 && e.estimated_cache_write_usd > 0) {
        s.rate = e.estimated_cache_write_usd / e.context_tokens
        s.rateModel = e.to_model
      }
      s.waitForTurn = true
      disarm()
      await setWarming($, false, await $.clock.now())
    } catch { /* nothing */ }
    return r
  })
}
