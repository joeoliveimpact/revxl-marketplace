import { test, expect } from 'claude-code/testing'
import type { Plugin } from 'claude-code/testing'
import { FLEET_CAP, SIDE_KEEP_PCT, WORKED_MS, eligible, fleetRank, nightOf } from '../hooks/mod/crockpot'
import { CROCKPOT } from '../hooks/mod/words'
import { MD, SET_UP, SID, T0, band, helperOut, label, norm, pane, start, typed, world } from './mod-world'

// Engine tests for Crockpot (hooks/mod/crockpot.ts, keep-warm ported from cache-tax 2.4.2): the mod runs in the real
// engine on the world of mod-world.ts, plus the engine answers Crockpot reads here: the usage
// figures (context, plan windows, the cost ledger), the fork, the dialog and the transcript log.

const MIN = 60_000
/** Hours of mock clock run the mod's 30 s tick hundreds of times: more than the kit's 5 s default. */
const LONG = { timeoutMs: 30_000 } as any
const S = CROCKPOT.standard
const crockFile = (sid: string) => `${MD}/sessions/${sid}.crock.json`
const SETTINGS = `${MD}/crockpot.json`
const OTHERS = ['b0000000-0000-4000-8000-00000000000b', 'c0000000-0000-4000-8000-00000000000c', 'd0000000-0000-4000-8000-00000000000d']

type Fork = { read: number; write: number } | { isAnswered: false; reason: string; status?: number | null; error?: string }
type Opts = {
  files?: Record<string, string>
  pct?: number
  /** percentUsed of the plan windows; [] is a sign-in with no plan. */
  limits?: number[]
  ttl?: '5m' | '1h'
  /** What each ping adds to the session's cost ledger. */
  pingUsd?: number
  noCost?: boolean
  forks?: Fork[]
  /** helper.mjs side's answer. */
  side?: boolean
  /** The dialog's answer, or null to dismiss it. */
  answer?: string | null
  /** No set-up workspace: `files` alone. */
  bare?: boolean
  /** No settings file: Crockpot as it ships, off. Every other test runs with it turned on. */
  asShipped?: boolean
}

let turns = 0
const usage = (o: Record<string, unknown> = {}) => ({ input_tokens: 2, output_tokens: 10, cache_read_input_tokens: 200000, cache_creation_input_tokens: 500, model: 'claude-opus-5-5', ...o })
const turn = (o: Record<string, unknown> = {}) => ({ answer: 'ok', durationMs: 1000, isAborted: false, turnId: `t${++turns}`, reason: 'answer', usage: usage(), ...o }) as any

function crockWorld(on: any, o: Opts = {}) {
  const { w, clock } = world(on, { files: { ...(o.bare ? {} : SET_UP), ...(o.asShipped ? {} : { [SETTINGS]: JSON.stringify({ v: 1, on: true, budget: 1 }) }), ...(o.files ?? {}) },
    run: argv => (argv.includes('side') ? helperOut({ ok: true, found: true, side: o.side === true }) : { exitCode: 0, stdout: '', stderr: '' }) })
  const c = { forks: 0, cost: 0, logs: [] as string[], asked: [] as { question: string; options: string[] }[] }
  const forks = [...(o.forks ?? [])]
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({ value: { startedAt: T0, context: { window: 1_000_000, tokens: 200_000, percent: o.pct ?? 20 },
    rateLimits: (o.limits ?? [12]).map((p, i) => ({ kind: i ? 'seven_day' : 'five_hour', percentUsed: p })),
    ...(o.noCost ? {} : { cost: { usd: c.cost } }), promptCache: { isWarm: true, ttl: o.ttl ?? '1h' } } }))
  on('model.fork', () => {
    c.forks++
    c.cost += o.pingUsd ?? 0.05
    const a = forks.shift() ?? { read: 200000, write: 0 }
    if ('isAnswered' in a) return { value: { usage: usage({ cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }), ...a } }
    return { value: { isAnswered: true, text: 'warm', usage: { input_tokens: 2, output_tokens: 1, cache_read_input_tokens: a.read, cache_creation_input_tokens: a.write } } }
  })
  on('turn.complete', ($: any, e: any) => ({ text: e.answer }))
  on('classic.SessionStart', () => ({}))
  on('classic.PostModelSwitch', () => ({}))
  on('ui.log', ($: any, e: any) => { c.logs.push(e.text); return { value: undefined } })
  on('tool.call', { tool: 'AskUserQuestion' }, ($: any, e: any) => {
    const q = e.questions[0]
    c.asked.push({ question: q.question, options: q.options.map((x: any) => x.label) })
    const a = o.answer === undefined ? null : o.answer
    return a === null ? { deny: 'dismissed' } : { result: { questions: e.questions, answers: { [q.question]: a } } }
  })
  return { w, clock, c }
}

/** A typed prompt, then its turn ends: the owner worked in this session now. */
async function worked($: any, clock: any, text = 'fix the hook') {
  await typed($, text)
  await $.turn.complete(turn())
  await clock.settle()
}

/** The Crockpot line on the band: the lamp's alt on desktop, the text line elsewhere; '' when no lamp is drawn. */
async function lamp($: any, surface: 'desktop' | 'terminal' = 'desktop') {
  const ui = await band($, surface)
  const t = surface === 'desktop'
    ? String((await ui.findAll({ type: 'Svg' })).map((x: any) => String(x.props.alt)).find((a: string) => a.startsWith('Crockpot')) ?? '')
    : String((await ui.find({ type: 'Text', text: /Crockpot/ }))?.text ?? '')
  await ui.unmount()
  return t
}

// cache-tax stand-ins, seated beside the mod: each adds `$.cacheTax` in engine.create, as cache-tax 2.4.2 does.
const cacheTaxOn: Plugin = { name: 'cache-tax', register(on: any) {
  on('engine.create', async (_$: any, e: any, next: any) => ({ ...(await next(e)), cacheTax: { status: async () => ({ keepwarm: 'on', pingSkipped: false }) } }))
} } as any
const cacheTaxOff: Plugin = { name: 'cache-tax', register(on: any) {
  on('engine.create', async (_$: any, e: any, next: any) => ({ ...(await next(e)), cacheTax: { status: async () => ({ keepwarm: 'off', pingSkipped: false }) } }))
} } as any
const cacheTaxThrows: Plugin = { name: 'cache-tax', register(on: any) {
  on('engine.create', async (_$: any, e: any, next: any) => ({ ...(await next(e)), cacheTax: { status: async () => { throw new Error('cache-tax broke') } } }))
} } as any

// ---- Pure decisions ----

test('K1. the night runs noon to noon local time; a session warms only while its owner worked in it today; a side session needs a second owner prompt or a big context', () => {
  const at = Date.UTC(2026, 11, 11, 11, 59)
  expect(nightOf(at, 0)).toBe('2026-12-10')                                   // 11:59 belongs to last night
  expect(nightOf(Date.UTC(2026, 11, 11, 12, 0), 0)).toBe('2026-12-11')
  expect(nightOf(Date.UTC(2026, 11, 12, 3, 0), 0)).toBe('2026-12-11')         // 3 am is still that night
  expect(nightOf(Date.UTC(2026, 11, 11, 17, 0), 300)).toBe('2026-12-11')     // 12:00 at UTC-5
  expect(nightOf(Date.UTC(2026, 11, 11, 16, 59), 300)).toBe('2026-12-10')
  const now = T0, base = { now, side: false, pct: 10, lastRequestAt: now - MIN }
  expect(eligible({ ...base, prompts: 1, lastOwnerAt: now - MIN })).toEqual({ ok: true, until: now - MIN + WORKED_MS })
  expect(eligible({ ...base, prompts: 0, lastOwnerAt: 0 }).ok).toBe(false)
  expect(eligible({ ...base, prompts: 3, lastOwnerAt: now - WORKED_MS }).ok).toBe(false)
  expect(eligible({ ...base, side: true, prompts: 1, lastOwnerAt: now - MIN }).ok).toBe(false)
  expect(eligible({ ...base, side: true, prompts: 2, lastOwnerAt: now - MIN }).ok).toBe(true)
  expect(eligible({ ...base, side: true, prompts: 1, lastOwnerAt: now - MIN, pct: SIDE_KEEP_PCT }).ok).toBe(false)
  expect(eligible({ ...base, side: true, prompts: 1, lastOwnerAt: now - MIN, pct: SIDE_KEEP_PCT + 1 }).ok).toBe(true)
  expect(fleetRank({ sid: 'm', since: 5 }, [{ sid: 'a', since: 1 }, { sid: 'b', since: 9 }, { sid: 'c', since: 5 }, { sid: 'n', since: 5 }])).toBe(2)
})

// ---- Warming ----

test('K2. an owner-worked session warms: no ping before 50 minutes, one at 50, the next 50 after; the band lamp reads "Crockpot on · warming 1 session"', LONG, async ($, on) => {
  const { w, clock, c } = crockWorld(on)
  await start($, clock)
  await worked($, clock)
  expect(await lamp($)).toMatch(/^Crockpot on · warming 1 session · \$0\.00 of \$1\.00 tonight\.$/)
  expect(await lamp($, 'terminal')).toMatch(/Crockpot on · warming 1 session · \$0\.00 of \$1\.00 tonight/)
  await clock.advance(49 * MIN)
  expect(c.forks).toBe(0)
  await clock.advance(MIN)
  expect(c.forks).toBe(1)
  await clock.advance(49 * MIN)
  expect(c.forks).toBe(1)
  await clock.advance(MIN)
  expect(c.forks).toBe(2)
  // the spend is the engine's cost ledger, kept in this session's file for the fleet's nightly total
  expect(await lamp($)).toMatch(/warming 1 session · \$0\.10 of \$1\.00 tonight/)
  const mine = JSON.parse(w.files[crockFile(SID)]!)
  expect(mine).toMatchObject({ warming: true, night: nightOf(T0 + 100 * MIN) })
  expect(Math.abs(mine.spent - 0.1) < 1e-9).toBe(true)
  // Stop warming sits on the band while this session warms
  const b = await band($, 'desktop')
  expect(await label(b, 'band-crockpot-stop')).toBe('Stop warming')
  await b.unmount()
})

test('K3. a session the owner never typed in is skipped: its turns end, nothing is pinged, no lamp, no file, no helper run', LONG, async ($, on) => {
  const { w, clock, c } = crockWorld(on)
  await start($, clock)
  await typed($, 'scheduled job', 'scheduled-trigger')
  await $.turn.complete(turn())
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
  expect(await lamp($)).toBe('')
  expect(w.files[crockFile(SID)]).toBeUndefined()
  expect(w.runs.filter(r => r.argv.includes('side'))).toEqual([])             // the workspace's own runner still runs its checks
})

test('K4. a finished side session stops: its one typed-looking prompt (the brief) does not count; a second owner prompt, or a context over 25%, keeps it warming', LONG, async ($, on) => {
  {
    const { w, clock, c } = crockWorld(on, { side: true })
    await start($, clock)
    await worked($, clock, 'the brief from the parent')
    await clock.advance(2 * 60 * MIN)
    expect(c.forks).toBe(0)
    const side = w.runs.find(r => r.argv.includes('side'))!
    expect(norm(side.argv[1]!).endsWith('/hooks/mod/helper.mjs')).toBe(true)
    expect(side.argv.slice(2, 4)).toEqual(['side', '--sid'])
    expect(side.argv[4]).toBe(SID)
    expect(w.runs.filter(r => r.argv.includes('side'))).toHaveLength(1)       // asked once
  }
})

test('K4b. a side session the owner typed in twice keeps warming', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { side: true })
  await start($, clock)
  await worked($, clock, 'the brief')
  await worked($, clock, 'and one from the owner')
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(1)
})

test('K4c. a finished side session over 25% of its context keeps warming', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { side: true, pct: 30 })
  await start($, clock)
  await worked($, clock, 'the brief')
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(1)
})

// ---- Limits ----

test(`K5. the fleet cap: with ${FLEET_CAP} other live sessions warming since earlier, this one does not warm and the band says why`, LONG, async ($, on) => {
  const files: Record<string, string> = {}
  OTHERS.forEach((sid, i) => {
    files[`${MD}/sessions/${sid}.json`] = JSON.stringify({ v: 1, session_id: sid, workspace: 'C:/other', ts: T0 })
    files[crockFile(sid)] = JSON.stringify({ v: 1, ts: T0, night: nightOf(T0), spent: 0, warming: true, since: T0 - (i + 1) * MIN, model: null, rate: null })
  })
  const { clock, c } = crockWorld(on, { files })
  await start($, clock)
  await worked($, clock)
  expect(await lamp($)).toMatch(/^Crockpot on · warming 3 sessions/)
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
  // the others' heartbeats are old now: this session's stop reason shows
  expect(await lamp($)).toBe(`Crockpot stopped here · ${S.why.fleet(FLEET_CAP)}.`)
})

test('K5b. a warming session whose heartbeat stopped does not hold a fleet place', LONG, async ($, on) => {
  const files: Record<string, string> = {}
  OTHERS.forEach((sid, i) => {
    files[crockFile(sid)] = JSON.stringify({ v: 1, ts: T0, night: nightOf(T0), spent: 0, warming: true, since: T0 - (i + 1) * MIN, model: null, rate: null })
  })
  const { clock, c } = crockWorld(on, { files })
  await start($, clock)
  await worked($, clock)
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(1)
})

test("K6. the nightly budget: other sessions' spend tonight counts; at the budget nothing is pinged and the band says so", LONG, async ($, on) => {
  const files = { [crockFile(OTHERS[0]!)]: JSON.stringify({ v: 1, ts: T0, night: nightOf(T0), spent: 1, warming: false, since: 0, model: null, rate: null }) }
  const { clock, c } = crockWorld(on, { files })
  await start($, clock)
  expect(await lamp($)).toBe('Crockpot spent $1.00 of $1.00 tonight.')
  await worked($, clock)
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
  expect(await lamp($)).toBe(`Crockpot stopped here · ${S.why.budget(FLEET_CAP)}.`)
})

test("K6b. the nightly budget: this session's own pings stop before the next would pass it", LONG, async ($, on) => {
  expect(nightOf(T0)).toBe(nightOf(T0 + 3 * 60 * MIN))                      // the test's 3 hours sit in one night here
  const { clock, c } = crockWorld(on, { pingUsd: 0.3 })
  await start($, clock)
  await worked($, clock)
  await clock.advance(3 * 60 * MIN)
  expect(c.forks).toBe(3)                                                     // $0.90 spent; a fourth ($0.30) would pass $1.00
  expect(await lamp($)).toBe(`Crockpot stopped here · ${S.why.budget(FLEET_CAP)}.`)
})

test('K7. no plan windows (an API key or a cloud account): Crockpot never pings and the band says why', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { limits: [] })
  await start($, clock)
  await worked($, clock)
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
  expect(await lamp($)).toBe(`Crockpot stopped here · ${S.why.auth(FLEET_CAP)}.`)
})

test('K7b. Crockpot warms where the engine refuses $.session.identity(), as it does for every marketplace plugin', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on)
  on('session.identity', () => ({ deny: 'answers only a mod that managed settings enable' }))
  await start($, clock)
  await worked($, clock)
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(1)
})

test('K8. a cold receipt (the ping read nothing) stops warming after that one ping', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { forks: [{ read: 0, write: 200000 }] })
  await start($, clock)
  await worked($, clock)
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(1)
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(1)
  expect(await lamp($)).toBe(`Crockpot stopped here · ${S.why.cold(FLEET_CAP)}.`)
})

test('K8b. a ping that wrote a tenth of what it read is cold too', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { forks: [{ read: 100000, write: 10000 }] })
  await start($, clock)
  await worked($, clock)
  await clock.advance(3 * 60 * MIN)
  expect(c.forks).toBe(1)
})

test('K9. over the plan limit (a usage window at 80% or more): no ping', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { limits: [12, 85] })
  await start($, clock)
  await worked($, clock)
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
  expect(await lamp($)).toBe(`Crockpot stopped here · ${S.why.plan(FLEET_CAP)}.`)
})

test('K9b. a five-minute cache cannot be kept by a 50-minute ping: no ping', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { ttl: '5m' })
  await start($, clock)
  await worked($, clock)
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
})

test('K9c. no cost ledger: the first ping goes, then warming stops, since the budget could not be kept', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { noCost: true })
  await start($, clock)
  await worked($, clock)
  await clock.advance(3 * 60 * MIN)
  expect(c.forks).toBe(1)
  expect(await lamp($)).toBe(`Crockpot stopped here · ${S.why.cost(FLEET_CAP)}.`)
})

test('K10. a busy API is retried after 1 and 2 minutes, then warming goes on', LONG, async ($, on) => {
  const busy = { isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded' } as const
  const { clock, c } = crockWorld(on, { forks: [busy, busy] })
  await start($, clock)
  await worked($, clock)
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(1)
  await clock.advance(MIN)
  expect(c.forks).toBe(2)
  await clock.advance(2 * MIN)
  expect(c.forks).toBe(3)
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(4)
})

// ---- cache-tax ----

test('K11. cache-tax warming this session: Crockpot idles (no ping) and the band says cache-tax has it', { plugins: [cacheTaxOn], timeoutMs: 30_000 } as any, async ($, on) => {
  const { clock, c } = crockWorld(on)
  await start($, clock)
  await worked($, clock)
  await clock.advance(3 * 60 * MIN)
  expect(c.forks).toBe(0)
  expect(await lamp($)).toBe(`Crockpot idle · ${S.idleWhy}.`)
})

test('K11b. cache-tax installed but not warming this session: Crockpot warms', { plugins: [cacheTaxOff], timeoutMs: 30_000 } as any, async ($, on) => {
  const { clock, c } = crockWorld(on)
  await start($, clock)
  await worked($, clock)
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(1)
})

test('K11c. cache-tax absent, or its status call throwing: nothing errors and Crockpot warms', { plugins: [cacheTaxThrows], timeoutMs: 30_000 } as any, async ($, on) => {
  const { w, clock, c } = crockWorld(on)
  await start($, clock)
  await worked($, clock)
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(1)
  expect(w.toasts).toEqual([])
  expect(c.logs.filter(l => /error|threw|failed/i.test(l))).toEqual([])
})

// ---- The cold-send guard ----

const RESUME = { session_id: SID, source: 'resume', seconds_since_last_response: 7200, context_tokens: 200000, prompt_cache_likely_expired: true,
  estimated_cache_write_usd: 4, model: 'claude-opus-5-5' }

test("K12. a cold send asks first, priced from the engine's estimated_cache_write_usd; dismissed, it is refused once and the resend goes through", LONG, async ($, on) => {
  const { w, clock, c } = crockWorld(on, { answer: null })
  await start($, clock)
  await $.classic.SessionStart(RESUME as any)
  const before = w.submits.length
  await typed($, 'where were we')
  expect(c.asked).toHaveLength(1)
  expect(c.asked[0]!.question).toBe(S.guardAsk('1h00m', '200,000', '$4.00'))
  expect(c.asked[0]!.options).toEqual(['Send anyway ($4.00)', "Don't send"])
  expect(w.submits.length).toBe(before)                                       // dropped
  await typed($, 'where were we')
  expect(w.submits.length).toBe(before + 1)                                   // the resend pays
  expect(c.asked).toHaveLength(1)
})

test("K12b. Send anyway lets the message through; Don't send drops it and asks again next time", LONG, async ($, on) => {
  {
    const { w, clock } = crockWorld(on, { answer: 'Send anyway ($4.00)' })
    await start($, clock)
    await $.classic.SessionStart(RESUME as any)
    const before = w.submits.length
    await typed($, 'go on')
    expect(w.submits.length).toBe(before + 1)
  }
})

test("K12c. Don't send drops the message; the next send asks again", LONG, async ($, on) => {
  const { w, clock, c } = crockWorld(on, { answer: "Don't send" })
  await start($, clock)
  await $.classic.SessionStart(RESUME as any)
  const before = w.submits.length
  await typed($, 'go on')
  await typed($, 'go on')
  expect(w.submits.length).toBe(before)
  expect(c.asked).toHaveLength(2)
})

test('K12d. a prompt nobody typed (a peer session) goes through with the price logged; a slash command and a warm cache are never asked about', LONG, async ($, on) => {
  const { w, clock, c } = crockWorld(on)
  await start($, clock)
  await $.classic.SessionStart(RESUME as any)
  const before = w.submits.length
  await typed($, 'report back', 'peer')
  await typed($, '/workspace')
  expect(w.submits.length).toBe(before + 2)
  expect(c.asked).toEqual([])
  expect(c.logs.at(-1)).toBe(S.guardPassed('1h00m', '200,000', '$4.00', 'peer'))
  await $.classic.SessionStart({ ...RESUME, seconds_since_last_response: 60 } as any)
  await typed($, 'still warm')
  expect(c.asked).toEqual([])
})

test('K12e. with cache-tax installed its own guard asks, so Crockpot does not', { plugins: [cacheTaxOff], timeoutMs: 30_000 } as any, async ($, on) => {
  const { w, clock, c } = crockWorld(on)
  await start($, clock)
  await $.classic.SessionStart(RESUME as any)
  const before = w.submits.length
  await typed($, 'where were we')
  expect(c.asked).toEqual([])
  expect(w.submits.length).toBe(before + 1)
})

// ---- Settings, Stop warming, where it works ----

test('K13. Settings: Crockpot ships off: no ping, no lamp; Turn on writes the setting and warms; a budget press saves it; Turn off stops it and the lamp goes', LONG, async ($, on) => {
  const { w, clock, c } = crockWorld(on, { asShipped: true })
  await start($, clock)
  await worked($, clock)
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
  expect(await lamp($)).toBe('')
  const p = await pane($, 'terminal')
  await p.press({ key: 'tab-Settings' })
  expect(await p.find({ key: 'crockpot' })).toBeTruthy()
  expect(await p.find({ type: 'Text', text: S.settingsOff })).toBeTruthy()
  expect(await label(p, 'crockpot-toggle')).toBe(S.turnOn)
  await p.press({ key: 'crockpot-toggle' })
  expect(await p.find({ type: 'Text', text: S.settingsOn })).toBeTruthy()
  expect((await p.find({ type: 'Button', key: 'crockpot-budget-1' }))?.props.variant).toBe('primary')
  await p.press({ key: 'crockpot-budget-2' })
  expect(JSON.parse(w.files[SETTINGS]!)).toMatchObject({ on: true, budget: 2 })
  expect((await p.find({ type: 'Button', key: 'crockpot-budget-2' }))?.props.variant).toBe('primary')
  await p.press({ key: 'crockpot-toggle' })
  expect(JSON.parse(w.files[SETTINGS]!)).toMatchObject({ on: false, budget: 2 })
  expect(await label(p, 'crockpot-toggle')).toBe(S.turnOn)
  await worked($, clock)
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
  expect(await lamp($)).toBe('')
  await p.press({ key: 'crockpot-toggle' })
  await p.unmount()
  await worked($, clock)
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(1)
})

test('K13b. beginner mode words: the lamp and Settings use the plain wording', LONG, async ($, on) => {
  const { clock } = crockWorld(on, { files: { [`C:/ws/.claude/workspace.yml`]: 'layout: 2\nset_up_by: workspace-superengine\nverbosity: beginner\n' } })
  await start($, clock)
  await worked($, clock)
  expect(await lamp($)).toMatch(/^Crockpot on · keeping 1 session warm · \$0\.00 of \$1\.00 used tonight\.$/)
  const p = await pane($, 'terminal')
  await p.press({ key: 'tab-Settings' })
  expect(await p.find({ type: 'Text', text: CROCKPOT.beginner.settingsOn })).toBeTruthy()
  await p.unmount()
})

test('K14. Stop warming stops this session until its owner types again', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on)
  await start($, clock)
  await worked($, clock)
  const b = await band($, 'terminal')
  await b.press({ key: 'band-crockpot-stop' })
  await b.unmount()
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
  expect(await lamp($)).toBe(`Crockpot stopped here · ${S.why.you(FLEET_CAP)}.`)
  await worked($, clock, 'back again')
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(1)
})

test('K15. a folder that is not set up shows no band, so Crockpot neither warms nor guards there', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { bare: true })
  await start($, clock)
  await worked($, clock)
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
  await $.classic.SessionStart(RESUME as any)
  await typed($, 'where were we')
  expect(c.asked).toEqual([])
})
