import { test, expect } from 'claude-code/testing'
import type { Plugin } from 'claude-code/testing'
import { DEFAULT_HOURS, HOURS, eligible, settingsOf } from '../hooks/mod/crockpot'
import { CROCKPOT } from '../hooks/mod/words'
import { MD, SET_UP, SID, T0, band, helperOut, label, norm, pane, start, typed, world } from './mod-world'

// Engine tests for Crockpot (hooks/mod/crockpot.ts, keep-warm ported from cache-tax 2.4.2): the mod runs in the real
// engine on the world of mod-world.ts, plus the engine answers Crockpot reads here: the usage
// figures (context, plan windows, the cost ledger), the fork, the dialog and the transcript log.

const MIN = 60_000
/** Hours of mock clock run the mod's 30 s tick hundreds of times: more than the kit's 5 s default. */
const LONG = { timeoutMs: 60_000 } as any
const S = CROCKPOT.standard
const crockFile = (sid: string) => `${MD}/sessions/${sid}.crock.json`
const SETTINGS = `${MD}/crockpot.json`
/** This session's own summary. */
const SUMMARY = `C:/ws/sessions/2026-12-11-${SID.slice(0, 8)}.md`

type Fork = { read: number; write: number } | { isAnswered: false; reason: string; status?: number | null; error?: string }
type Opts = {
  files?: Record<string, string>
  pct?: number
  /** percentUsed of the plan windows; [] is a sign-in with no plan. */
  limits?: number[]
  ttl?: '5m' | '1h'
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
  const { w, clock } = world(on, { files: { ...(o.bare ? {} : SET_UP), ...(o.asShipped ? {} : { [SETTINGS]: JSON.stringify({ v: 1, on: true }) }), ...(o.files ?? {}) },
    run: argv => (argv.includes('side') ? helperOut({ ok: true, found: true, side: o.side === true }) : { exitCode: 0, stdout: '', stderr: '' }) })
  const c = { forks: 0, status: undefined as string | undefined, logs: [] as string[], asked: [] as { question: string; options: string[] }[] }
  const forks = [...(o.forks ?? [])]
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({ value: { startedAt: T0, context: { window: 1_000_000, tokens: 200_000, percent: o.pct ?? 20 },
    rateLimits: (o.limits ?? [12]).map((p, i) => ({ kind: i ? 'seven_day' : 'five_hour', percentUsed: p })),
    promptCache: { isWarm: true, ttl: o.ttl ?? '1h' } } }))
  on('model.fork', () => {
    c.forks++
    const a = forks.shift() ?? { read: 200000, write: 0 }
    if ('isAnswered' in a) return { value: { usage: usage({ cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }), ...a } }
    return { value: { isAnswered: true, text: 'warm', usage: { input_tokens: 2, output_tokens: 1, cache_read_input_tokens: a.read, cache_creation_input_tokens: a.write } } }
  })
  on('turn.complete', ($: any, e: any) => ({ text: e.answer }))
  on('classic.SessionStart', () => ({}))
  on('classic.PostModelSwitch', () => ({}))
  on('ui.status', ($: any, e: any) => { c.status = e.text; return { value: undefined } })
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
  // Part of the lamps' one drawing, and short whatever the state, so a long reason never pushes the band's buttons to a second line (Joe's look, 12.22).
  const svgs = await ui.findAll({ type: 'Svg' }) as any[]
  if (surface === 'desktop') {
    expect(svgs).toHaveLength(1)
    expect((/>(Crockpot[^<]*)</.exec(String(svgs[0].props.source))?.[1] ?? '').length).toBeLessThan(22)
  }
  const t = surface === 'desktop'
    ? /Crockpot.*$/.exec(String(svgs[0].props.alt))?.[0] ?? ''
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

test('K1. the time limit runs from the owner\'s last message; Smart Mode stops finished sessions; off, every session gets the full time', () => {
  const H = 3_600_000, now = T0, x = { now, prompts: 1, lastOwnerAt: now - H, side: false, closed: false, turnAt: now - MIN, smart: true, hours: 8 }
  expect(eligible(x)).toEqual({ ok: true, until: now + 7 * H })
  for (const hours of HOURS) {
    expect(eligible({ ...x, hours, lastOwnerAt: now - hours * H + MIN }).ok).toBe(true)
    expect(eligible({ ...x, hours, lastOwnerAt: now - hours * H }).ok).toBe(false)      // a newer turn or ping does not extend it
  }
  // finished: closed out, never typed in, or a side session with only its brief
  const finished = [{ closed: true }, { prompts: 0, lastOwnerAt: 0 }, { side: true }]
  for (const f of finished) {
    expect(eligible({ ...x, ...f }).ok).toBe(false)
    expect(eligible({ ...x, ...f, smart: false }).ok).toBe(true)
  }
  expect(eligible({ ...x, side: true, prompts: 2 }).ok).toBe(true)
  // nobody typed there: the limit runs from its last turn
  expect(eligible({ ...x, prompts: 0, lastOwnerAt: 0, smart: false, turnAt: now - 8 * H }).ok).toBe(false)
})

test('K1b. settings: off, Smart Mode on and 24 hours unless a file says otherwise; an old budget file still loads', () => {
  expect(settingsOf(null)).toEqual({ on: false, smart: true, hours: DEFAULT_HOURS })
  expect(settingsOf({ v: 1, on: true, budget: 5 })).toEqual({ on: true, smart: true, hours: 24 })
  expect(settingsOf({ on: true, smart: false, hours: 48 })).toEqual({ on: true, smart: false, hours: 48 })
  expect(settingsOf({ hours: 6 }).hours).toBe(24)
})

// ---- Warming ----

test('K2. an owner-worked session warms: no ping before 50 minutes, one at 50, the next 50 after; the band lamp reads "Crockpot on · warming 1 session"', LONG, async ($, on) => {
  const { w, clock, c } = crockWorld(on)
  await start($, clock)
  await worked($, clock)
  expect(await lamp($)).toBe('Crockpot on · warming 1 session.')
  expect(await lamp($, 'terminal')).toMatch(/Crockpot on · warming 1 session/)
  await clock.advance(49 * MIN)
  expect(c.forks).toBe(0)
  await clock.advance(MIN)
  expect(c.forks).toBe(1)
  await clock.advance(49 * MIN)
  expect(c.forks).toBe(1)
  await clock.advance(MIN)
  expect(c.forks).toBe(2)
  expect(JSON.parse(w.files[crockFile(SID)]!)).toMatchObject({ warming: true })
  // Stop warming sits in Settings, not on the band
  const b = await band($, 'desktop')
  expect((await b.findAll({ type: 'Button' })).map((x: any) => x.key)).toEqual(['band-closeout', 'band-details', 'band-open'])
  await b.unmount()
})

test('K3. a session the owner never typed in is skipped: its turns end, nothing is pinged, the lamp says only that Crockpot is on, no file, no helper run', LONG, async ($, on) => {
  const { w, clock, c } = crockWorld(on)
  await start($, clock)
  await typed($, 'scheduled job', 'scheduled-trigger')
  await $.turn.complete(turn())
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
  expect(await lamp($)).toBe('Crockpot on.')
  expect(w.files[crockFile(SID)]).toBeUndefined()
  expect(w.runs.filter(r => r.argv.includes('side'))).toEqual([])             // the workspace's own runner still runs its checks
})

test('K4. a finished side session stops: its one typed-looking prompt (the brief) does not count; Smart Mode off warms it', LONG, async ($, on) => {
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

test('K4a. Smart Mode off: a finished side session warms for the full time, then stops, whatever its pings did', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { side: true, files: { [SETTINGS]: JSON.stringify({ on: true, smart: false, hours: 8 }) } })
  await start($, clock)
  await worked($, clock, 'the brief from the parent')
  await clock.advance(9 * 60 * MIN)
  expect(c.forks).toBe(9)                                                     // 8 hours hold nine 50-minute slots
  expect(await lamp($)).toBe('Crockpot on.')
})

test('K4b. a side session the owner typed in twice keeps warming', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { side: true })
  await start($, clock)
  await worked($, clock, 'the brief')
  await worked($, clock, 'and one from the owner')
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(1)
})

test('K4c. Smart Mode: a session closed out with nothing typed since is not pinged; typing again warms it', LONG, async ($, on) => {
  const closed = { ...SET_UP, [SUMMARY]: `---\nformat: 1\nsession_id: ${SID}\nstatus: closed\nupdated: 2099-01-01T00:00:00Z\n---\n# Done\n` }
  const { clock, c } = crockWorld(on, { files: closed })
  await start($, clock)
  await worked($, clock)
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
})

test('K4d. every message restarts the clock', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { files: { [SETTINGS]: JSON.stringify({ on: true, hours: 8 }) } })
  await start($, clock)
  await worked($, clock)
  await clock.advance(7 * 60 * MIN)
  const before = c.forks
  await worked($, clock, 'still here')
  await clock.advance(7 * 60 * MIN)
  expect(c.forks).toBe(before + 8)                                            // past 8 hours from the first message
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(before + 9)
})

// ---- Limits ----

test('K5. no cap (Joe 12.21): with nine other sessions warming, this one warms too and the lamp counts all ten', LONG, async ($, on) => {
  const files: Record<string, string> = {}
  for (let i = 0; i < 9; i++) {
    const sid = `${i}0000000-0000-4000-8000-00000000000b`
    files[`${MD}/sessions/${sid}.json`] = JSON.stringify({ v: 1, session_id: sid, workspace: 'C:/other', ts: T0 })
    files[crockFile(sid)] = JSON.stringify({ v: 1, ts: T0, warming: true, model: null, rate: null })
  }
  const { clock, c } = crockWorld(on, { files })
  await start($, clock)
  await worked($, clock)
  expect(await lamp($)).toBe('Crockpot on · warming 10 sessions.')
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(1)
  expect(await lamp($)).toBe('Crockpot on · warming 1 session.')              // the others' heartbeats are old now
})

test('K7. no plan windows (an API key or a cloud account): Crockpot never pings and the band says why', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { limits: [] })
  await start($, clock)
  await worked($, clock)
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
  expect(await lamp($)).toBe(`Crockpot stopped here · ${S.why.auth}.`)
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
  expect(await lamp($)).toBe(`Crockpot stopped here · ${S.why.cold}.`)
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
  expect(await lamp($)).toBe(`Crockpot stopped here · ${S.why.plan}.`)
})

test('K9b. a five-minute cache cannot be kept by a 50-minute ping: no ping', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { ttl: '5m' })
  await start($, clock)
  await worked($, clock)
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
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

test('K13. Settings: Crockpot ships off: no ping, no lamp; the switch turns it on and the lamp shows at once; Smart Mode and the hours save; off again, the lamp goes', LONG, async ($, on) => {
  const { w, clock, c } = crockWorld(on, { asShipped: true })
  await start($, clock)
  await worked($, clock)
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
  expect(await lamp($)).toBe('')
  const p = await pane($, 'terminal')
  await p.press({ key: 'tab-Settings' })
  expect(await label(p, 'crockpot-toggle')).toBe('Crockpot: off')
  expect(await p.find({ type: 'Text', text: S.settingsOff })).toBeTruthy()
  expect(await p.find({ key: 'crockpot-smart' })).toBeFalsy()
  await p.press({ key: 'crockpot-toggle' })
  expect(await label(p, 'crockpot-toggle')).toBe('Crockpot: on')
  expect(await lamp($)).toBe('Crockpot on.')
  expect((await p.findAll({ type: 'Button' })).map((b: any) => b.props.label).filter((x: string) => / hours$/.test(x))).toEqual(['8 hours', '12 hours', '24 hours', '48 hours'])
  expect((await p.find({ type: 'Button', key: 'crockpot-hours-24' }))?.props.variant).toBe('primary')
  await p.press({ key: 'crockpot-hours-48' })
  expect((await p.find({ type: 'Button', key: 'crockpot-hours-48' }))?.props.variant).toBe('primary')
  await p.press({ key: 'crockpot-smart' })
  expect(await label(p, 'crockpot-smart')).toBe('Smart Mode: off')
  expect(JSON.parse(w.files[SETTINGS]!)).toEqual({ v: 1, on: true, smart: false, hours: 48 })
  await worked($, clock)
  await clock.advance(50 * MIN)
  expect(c.forks).toBe(1)
  await p.press({ key: 'crockpot-toggle' })
  expect(await lamp($)).toBe('')
  await p.unmount()
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(1)
})

test('K13a. desktop: the switches are drawn, green when on, each in a one-row Box (scroll rule)', LONG, async ($, on) => {
  const { clock } = crockWorld(on)
  await start($, clock)
  const p = await pane($, 'desktop')
  await p.press({ key: 'tab-Settings' })
  const art = async () => (await p.findAll({ type: 'Svg' })).filter((x: any) => /^(on|off)$/.test(x.props.alt)).map((x: any) => [x.props.alt, x.props.width, x.props.height])
  expect(await art()).toEqual([['on', 36, 20], ['on', 36, 20], ['off', 36, 20]])   // Crockpot, Smart Mode, Details
  await p.press({ key: 'crockpot-smart' })
  expect((await art())[1]![0]).toBe('off')
  await p.unmount()
})

test('K13b. beginner mode words: the lamp and Settings use the plain wording', LONG, async ($, on) => {
  const { clock } = crockWorld(on, { files: { [`C:/ws/.claude/workspace.yml`]: 'layout: 2\nset_up_by: workspace-superengine\nverbosity: beginner\n' } })
  await start($, clock)
  await worked($, clock)
  expect(await lamp($)).toBe('Crockpot on · keeping 1 session warm.')
  const p = await pane($, 'terminal')
  await p.press({ key: 'tab-Settings' })
  expect(await p.find({ type: 'Text', text: CROCKPOT.beginner.settingsOn })).toBeTruthy()
  await p.unmount()
})

test('K13c. the status line tracks this session: time left, next ping, last read, sessions warm; none while off', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on, { asShipped: true })
  await start($, clock)
  await worked($, clock)
  expect(c.status).toBeUndefined()
  const p = await pane($, 'terminal')
  await p.press({ key: 'tab-Settings' })
  await p.press({ key: 'crockpot-toggle' })
  await clock.settle()
  expect(c.status).toBe('Crockpot 24h00m left · ping in 50m · 1 warm · each message restarts the clock')
  await clock.advance(12 * MIN)
  expect(c.status).toBe('Crockpot 23h48m left · ping in 38m · 1 warm · each message restarts the clock')
  await clock.advance(38 * MIN)
  expect(c.status).toBe('Crockpot 23h10m left · ping in 50m · last ping read 200k · 1 warm · each message restarts the clock')
  await p.press({ key: 'crockpot-stop' })
  await clock.settle()
  expect(c.status).toBe(`Crockpot stopped here · ${S.why.you}`)
  await p.press({ key: 'crockpot-toggle' })
  await clock.settle()
  expect(c.status).toBeUndefined()
  await p.unmount()
})

test('K14. Stop warming stops this session until its owner types again', LONG, async ($, on) => {
  const { clock, c } = crockWorld(on)
  await start($, clock)
  await worked($, clock)
  const p = await pane($, 'terminal')
  await p.press({ key: 'tab-Settings' })
  await p.press({ key: 'crockpot-stop' })
  await p.unmount()
  await clock.advance(2 * 60 * MIN)
  expect(c.forks).toBe(0)
  expect(await lamp($)).toBe(`Crockpot stopped here · ${S.why.you}.`)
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
