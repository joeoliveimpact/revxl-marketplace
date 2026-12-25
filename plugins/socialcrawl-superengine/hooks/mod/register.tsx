import type { ButtonProps, ElementChildren, ElementConstructor, EngineInterface, FsStat, Register, ResolveInput, TextProps } from 'claude-code'

import { ageOf, autoOf, bandOf, bandDial, decodeBytes, summaryCard, controlFace, controlWidth, flatTab, steadySvg, pill, pillOrPlain, SECTIONS, eyebrow, rowCard, newestFor, parseBudget, parseHelper, limitOf, revxlOf, sidOf, spentOf, statusOf, toastOf } from './lib'
import { GARBLED, READ_ERROR, READ_ERROR_LOCKED, NOTHING_TO_SAVE, PRESS_SET_FIRST, SAVING, PANE_FAILED, SAVED, SESSION_HELP, SESSION_PRESETS, balanceState, changesOf, choiceOf, fmt, holds, notSaved, objOf, parseWrite, warningsOf } from './lib'
import { BUSY, ENDPOINTS, LIMIT_REACHED, NO_PRICE, capOf, comboText, combosOf, endpointText, rowPrice, requestOf, slugOf } from './lib'
import { DEPENDS_HELP, GROUP_PLATFORMS, SITES, TRANSCRIPT_LOCKED, moreOf, moreText, groupOptions, platformGroups, platformOptions, plural, siteOptions, sitesFor } from './lib'
import type { MoreRow } from './lib'
import type { Choice, Snap } from './lib'
import { LOADING, NO_NEW, allowOf, askOf, brandSlug, choicesOf, notRefreshed, pathsFor, picksOf, systemOf, tokensLine, usageOf, userHandle } from './lib'
import type { Combo, Endpoint, Suggestion } from './lib'
import { NO_ROUTINE, QUOTES_NOTE, addedSince, callRows, fileHref, isAbsolute, lastRoutine, mapPath, nameOf, outputsOf, routineLines, summaryOf } from './lib'
import { shown } from './lib'
import { BUG_REPORT_MODES, BUG_REPORTS_HELP, BUG_REPORTS_NOT_SAVED, NO_REPORTS, sentRows } from './lib'
import { APPEARANCE_HELP, APPEARANCE_KEY, CUSTOM_BAD, HOW_IT_WORKS, LOCK_HELP, lockPreselected, LOCK_UNRECOGNISED, SAVE_BUSY, STYLES, chip, customOf, lockPick, lockToSend, parseRoutes, routesFound, storedLock, styleOf } from './lib'
import type { Lock, Style } from './lib'
import { fullOf, settleFor, usageFor, usageWords, USAGE_LINE, GROUP_HELP } from './lib'
import { COMBO_HINT, boxRows, MORE_ASK, MORE_HINT, FUTURE_DATE, NO_POST_STATS, PHONE_HINT, SENT, fieldsOf } from './lib'
import type { Field } from './lib'
import { API_HOST, BAND_MODE_KEY, BAND_MODES, DETAILS_LABEL, UNKNOWN, WAKE_RE, bandColumns, columnText, detailStrip, isBudget } from './lib'

// socialcrawl-superengine mod (0.4.0, slices 5a–5d, 6a and 3g): the band above the prompt is this session's spending (from the
// guard's own files), the status line is the account's total balance, a toast follows each counted call, and the
// N6 heartbeat says the mod loaded. The balance and the heartbeat run in helper.mjs through $.process.run: the key
// is read and sent in that process only, never here, where fs.read and http.fetch are events other plugins can hook.

type Api = EngineInterface
type PaneInput = ResolveInput<'Pane'> & { props: { bodyColumns: number } }

// This load's balance reads. ponytail: module state, gone on a hot reload with the timers; the line then stays as
// last set until the next session.
const reads = { snap: null as Snap | null, fail: null as string | null, inFlight: false, timers: false }

/** Where the guard keeps its files for this session (G:318-320). */
async function where($: Api): Promise<{ revxl: string | null; sid: string }> {
  const home = (await $.env.get('USERPROFILE')) || (await $.env.get('HOME'))
  return { revxl: revxlOf(await $.env.get('SC_REVXL_HOME'), home), sid: sidOf(await $.session.id()) }
}

function helper($: Api, ...args: string[]) {
  return $.process.run(['node', `${$.plugin.root}/hooks/mod/helper.mjs`, ...args], { timeoutMs: 8000 })
}

async function budgetOf($: Api, revxl: string): Promise<Record<string, unknown>> {
  try {
    return parseBudget(decodeBytes((await $.fs.read(`${revxl}/socialcrawl-budget.json`, { as: 'bytes' })).base64))
  } catch {
    return {}
  }
}

async function showStatus($: Api) {
  const { revxl } = reads.snap ? await where($) : { revxl: null }
  const budget = revxl ? await budgetOf($, revxl) : {}
  $.ui.status(statusOf(reads.snap, reads.fail, await $.clock.now(), budget))
}

async function readBalance($: Api) {
  if (reads.inFlight) return
  reads.inFlight = true
  try {
    const r = await helper($, 'balance')
    const out = parseHelper(r.exitCode, r.stdout)
    if (out.ok) reads.snap = { balance: out.balance, at: await $.clock.now() }
    reads.fail = out.ok ? null : out.reason
  } catch {
    reads.fail = 'helper'
  } finally {
    reads.inFlight = false
  }
  invalidatePane($)
  await showStatus($)
}

/** A balance read now (never awaited by the hook), then one 15-minute refresh and a 1-minute age tick for the session. */
function startReads($: Api) {
  $.clock.after(0, () => void readBalance($).catch(() => {}))
  if (reads.timers) return
  reads.timers = true
  $.clock.every(900_000, () => void readBalance($).catch(() => {}))
  $.clock.every(60_000, () => void showStatus($).catch(() => {}))
}

async function heartbeat($: Api) {
  await helper($, 'heartbeat', sidOf(await $.session.id()))
}

let details = false
let woken = false
let bandMode: keyof typeof BAND_MODES = 'auto'

function wake($: Api) {
  if (woken) return
  woken = true
  $.ui.invalidate('ui.render')
}

async function bandData($: Api) {
  if (bandMode === 'off') return null
  const { revxl, sid } = await where($)
  if (!revxl) return null
  const { state, stateExists, stateFailed, record, recordFailed, last, spent, usage, full } = await sessionData($, revxl, sid)
  if (last || stateExists) woken = true
  if (bandMode === 'auto' && !woken) return null
  const file = await budgetFile($, revxl)
  const limit = limitOf(file.b.sessionBudget, last)
  const limitUnknown = stateFailed || file.error || (recordFailed && !isBudget(file.b.sessionBudget))
  const columns = details ? bandColumns(limit, limitUnknown, callRows(record, sid), recordFailed, reads.snap,
    reads.fail, last, full ?? (spent === null || 'full' in parseBudget(state) ? null : 0), await $.clock.now()) : []
  const counted = limitUnknown ? null : spent
  return { ...bandOf(counted, limit, last), spent: counted, limit, usage, columns }
}

// ---- The Settings tab (5a-ii). Presets change only the pending choice; only Save writes, through the helper's
// atomic budget-write, and "Saved" shows only when the file reads back as chosen (D37). The pane is the only shipped
// writer: no model-callable tool, no prompt but a person's own press (the 5b-5d launcher), /socialcrawl-budget only opens the pane, and the guard refuses
// Claude's own commands that name budget-write (5a-ii R2-1).

const PANE = { id: 'sc-pane', title: 'SocialCrawl' }
type Tab = 'Lookups' | 'Suggested' | 'Round-up' | 'Settings'
const TAB_NAMES: Tab[] = ['Lookups', 'Suggested', 'Round-up', 'Settings']
const TAB_SHORT: Partial<Record<Tab, string>> = { Suggested: 'Picks' }
const ui = { tab: 'Lookups' as Tab, section: 'Social' as typeof SECTIONS[number]['label'] }
// What the person pressed and hasn't saved: only the fields pressed, so every other field shows the file as it is now.
type SaveField = 'session' | 'transcripts'
const pane = { pressed: {} as Partial<Choice> & { transcripts?: Lock }, note: { session: '', transcripts: '' }, typed: '', saving: null as SaveField | null }
const routes = { found: null as string[] | null, asked: false }
const bugReports = { saving: false, note: '' }
const look = { style: undefined as Style | undefined }
const help = { open: false }
const more = { open: new Set<string>(), group: '', platform: '' }
const sites = { open: false, group: '', pick: '' }

async function styleNow($: Api): Promise<Style> {
  try { return styleOf(look.style ?? (await $.store.get(APPEARANCE_KEY))) } catch { return styleOf(look.style) }
}

/** Settings asks from a detached timer, retrying failures on activation; a draw never starts a process (M5). */
function askRoutes($: Api) {
  if (routes.asked) return
  routes.asked = true
  $.clock.after(0, () => void helper($, 'routes').then(r => {
    routes.found = parseRoutes(r.exitCode, r.stdout)
    if (routes.found === null) routes.asked = false
    invalidatePane($)
  }).catch(() => { routes.asked = false }))
}

/** Opening without a tab keeps the user's last tab; Suggested alone starts its refresh. */
function openPane($: Api, tab?: Tab) {
  paneData = undefined
  tabs.typing = null   // closed before the redraw it asked for: the reopened box is a new one
  pane.pressed = {}
  pane.note = { session: '', transcripts: '' }
  bugReports.note = ''
  pane.typed = ''
  if (tab) ui.tab = tab
  if (ui.tab === 'Settings') askRoutes($)
  if (ui.tab === 'Suggested') {
    suggest.opened = true
    kick($)
  }
  return $.ui.open({ id: PANE.id, title: PANE.title })
}

/** A tab press clears its note and redraws; Suggested alone starts its refresh. */
function switchTab($: Api, tab: Tab) {
  ui.tab = tab
  tabs.note = NO_NOTE
  if (tab === 'Settings') askRoutes($)
  if (tab === 'Suggested') {
    suggest.opened = true
    kick($)
  }
  invalidatePane($)
}

// A framed section spends two columns on borders and two on horizontal padding.
function listWidth(e: PaneInput) {
  return Math.max(1, e.props.bodyColumns * 7 - 28)
}

/** Desktop section headings mirror the Lantern preview; other surfaces keep bold Text. */
function heading($: Api, e: PaneInput, title: string, dimColor?: boolean) {
  const { Box, Svg, Text } = $.ui.resolve(e)
  return e.surface === 'desktop' ? steadySvg(Box, Svg, { key: title, ...eyebrow(title, listWidth(e)) }) : Text({ bold: true, dimColor, children: [title] })
}

// The plain fallback uses the same key, label and press handler on older desktop hosts.
function paneControl<T>($: Api, e: PaneInput, key: string, label: string,
  build: (face: Pick<ButtonProps, 'plain'> & ElementChildren) => T, selected = false) {
  return pillOrPlain(e.surface === 'desktop', key, drawn => {
    if (!drawn || e.surface !== 'desktop') return build({})
    const { Box, Svg } = $.ui.resolve(e)
    const width = listWidth(e)
    return build({ plain: true, children: [steadySvg(Box, Svg, { key: `${key}-pill`, ...controlFace(label, width, selected) })] })
  })
}

/** Plain-string toggles shared by help, sites and each group's extra calls. */
function toggle($: Api, e: PaneInput, key: string, label: string, onPress: () => void) {
  const { Button } = $.ui.resolve(e)
  return paneControl($, e, key, label, face => Button({ key, label, onPress, ...face }))
}

/** The budget file as the pane shows it: its object; `garbled` when it reads but isn't a JSON object (saving replaces
 *  it); `error` when it is there but the read was refused (R2-5: never saved over, since the real file may hold a budget). */
async function budgetFile($: Api, revxl: string): Promise<{ b: Record<string, unknown>; garbled: boolean; error: boolean }> {
  const f = `${revxl}/socialcrawl-budget.json`
  try {
    const o = objOf(decodeBytes((await $.fs.read(f, { as: 'bytes' })).base64))
    return { b: o ?? {}, garbled: o === null, error: false }
  } catch {
    return { b: {}, garbled: false, error: await $.fs.exists(f).catch(() => true) }   // unsure is an error: no save
  }
}

/** The band and pane read the same counted total and ledger facts from the guard's two files. */
async function sessionData($: Api, revxl: string, sid: string) {
  const statePath = `${revxl}/sessions/socialcrawl-${sid}.json`
  const state = await $.fs.read(statePath).catch(() => null)
  const stateExists = state !== null || await $.fs.exists(statePath).catch(() => null)
  const recordPath = `${revxl}/socialcrawl-calls.jsonl`
  const contents = await $.fs.read(recordPath).catch(() => null)
  const recordFailed = contents === null && await $.fs.exists(recordPath).catch(() => true)
  const record = contents ?? ''
  const stateFailed = state === null && stateExists !== false
  return { state, stateExists, stateFailed, record, recordFailed, last: newestFor(record, sid), spent: stateFailed ? null : spentOf(state),
    usage: usageFor(state, settleFor(record, sid)), full: fullOf(state) }
}

function press($: Api, patch: Partial<Choice> & { transcripts?: Lock }) {
  if (pane.saving) return
  if ('session' in patch) pane.typed = ''
  pane.pressed = { ...pane.pressed, ...patch }
  pane.note['session' in patch ? 'session' : 'transcripts'] = ''
  invalidatePane($)
}

/** After the helper ran: "Saved" only when it said ok and the file reads back as sent; else the reason, and the
 *  pending choice stays. */
async function afterSave($: Api, revxl: string, field: SaveField, sent: Record<string, unknown>, r: { exitCode: number; stdout: string } | null) {
  const out = r ? parseWrite(r.exitCode, r.stdout) : { ok: false as const, reason: 'helper' }
  if (!out.ok) pane.note[field] = out.reason === 'busy' ? SAVE_BUSY : notSaved(out.reason)
  else {
    const back = await budgetFile($, revxl)
    if (!back.garbled && !back.error && holds(back.b, sent)) {
      delete pane.pressed[field]
      pane.note[field] = SAVED
    } else pane.note[field] = notSaved('readback')
  }
  invalidatePane($)
}

// ---- The Endpoints and Combos tabs (5b, D42/D43). A press submits the user's priced pick, one in flight at a time.

// ponytail: module variables, not host state (that needs a types contract); a hot reload empties the boxes and drops a
// queued label. `note` belongs to one launcher and is drawn beside it, so a scrolled list never hides it.
const NO_NOTE = { key: '', text: '' }
const tabs = { typed: {} as Record<string, string>, open: null as string | null, queued: null as string | null, note: NO_NOTE, json: {} as Record<string, unknown>,
  drawn: {} as Record<string, string>, typing: null as string | null, redraw: null as string | null }

/** A plugin JSON file, parsed; kept after the first good read. */
async function jsonOf($: Api, rel: string): Promise<unknown> {
  if (tabs.json[rel] == null) {
    try {
      const o: unknown = JSON.parse(await $.fs.read(`${$.plugin.root}/${rel}`))
      if (o && typeof o === 'object') tabs.json[rel] = o
    } catch { /* unread: no price */ }
  }
  return tabs.json[rel] ?? null
}

function noteOn($: Api, key: string, text: string) {
  tabs.note = { key, text }
  invalidatePane($)
}

/** What a call's row opens to: its plain line, its boxes, and a last line. A `blocked` call can't run whatever is typed,
 *  so its Run says why at once instead of opening. */
type Drawer = { what: string; fields: Field[]; hint?: string; blocked?: boolean }

const typedIn = (f: Field) => tabs.typed[f.id] ?? ''

/** A launcher Button. Its press, and only its press, submits: `make()` at press time gives the prompt, a note, or
 *  null (no price: nothing sent). There is no `disabled`, so the one-at-a-time rule is checked here. With a `drawer`,
 *  the row's name opens it, and Run opens it first when the call has a box; the Run inside submits. */
function launcher($: Api, Button: ElementConstructor<ButtonProps>, key: string, name: string, label: string, make: () => string | { note: string } | null, e: PaneInput, price = '', style: Style = 'Lantern rows', drawer?: Drawer) {
  const { Box, Svg, Text } = $.ui.resolve(e)
  // Only Round-up's Summarize has no drawer: a plain Button in every style.
  const card = !!drawer && style === 'Cards'
  const row = !!drawer && style === 'Lantern rows' && e.surface === 'desktop'
  const open = !!drawer && tabs.open === key
  const send = async () => {
    if (tabs.queued !== null) return noteOn($, key, BUSY)
    const made = make()
    if (made === null) return noteOn($, key, NO_PRICE)
    if (typeof made !== 'string') return noteOn($, key, made.note)
    tabs.queued = key
    noteOn($, key, '')
    try {
      const r = await $.prompt.submit({ text: made, asUser: true })
      tabs.note = { key, text: r.drop === undefined ? SENT : `Not sent: ${r.drop}` }
    } catch {
      tabs.note = { key, text: 'Not sent.' }
    } finally {
      tabs.queued = null
      invalidatePane($)
    }
  }
  const show = (opened: boolean) => {
    tabs.open = opened ? key : null
    noteOn($, key, '')
  }
  const action = tabs.queued === key ? (drawer ? 'Queued' : `Queued · ${name}`) : card ? 'Run  →' : drawer ? 'Run' : label
  const button = paneControl($, e, key, action, face => Button({ key, label: action, ...face,
    onPress: () => drawer?.fields.length && !drawer.blocked && tabs.open !== key ? show(true) : send() }))
  const note = tabs.note.key === key && tabs.note.text ? [Text({ color: tabs.note.text === SENT ? 'success' : 'warning', wrap: 'wrap', children: [tabs.note.text] })] : []
  const available = listWidth(e)
  const beside = available - controlWidth('Queued', available) - 7
  const stacked = beside < 168
  const mark = open ? '▾' : '▸'
  const face = row ? rowCard(name, price, stacked ? available : beside, open) : null
  // The name opens and closes the drawer. Desktop rows press the drawn card itself.
  const head = !drawer ? null :
    face ? pillOrPlain(true, `open-${key}`, drawn => Button({ key: `open-${key}`, label: drawn ? face.alt : `${mark} ${label}`, onPress: () => show(tabs.open !== key),
      ...(drawn ? { plain: true, children: [steadySvg(Box, Svg, { key: `open-${key}-pill`, ...face })] } : {}) })) :
    toggle($, e, `open-${key}`, `${mark} ${card ? name : label}`, () => show(tabs.open !== key))
  // An open row that asks for something has its Run in the drawer, below what it asks for.
  const inside = open && drawer.fields.length > 0
  // Mobile has no field, so a needed box that is empty says once that Claude asks for it.
  const hint = drawer?.hint ?? (e.surface === 'mobile' && drawer?.fields.some(f => !f.optional && !typedIn(f).trim()) ? PHONE_HINT : undefined)
  const opened = !open ? [] : [Box({ key: `drawer-${key}`, flexDirection: 'row', gap: 1, paddingLeft: 1, children: [
    ...(e.surface === 'desktop' ? [Box({ key: `edge-${key}`, width: 0.3, backgroundColor: 'claude', flexShrink: 0, children: [] })] : []),
    Box({ key: `inside-${key}`, flexDirection: 'column', flexGrow: 1, flexShrink: 1, children: [
      ...(drawer.what ? [Text({ wrap: 'wrap', children: [drawer.what] })] : []),
      ...drawer.fields.flatMap(f => entry($, e, f, key, send)),
      ...(hint ? [Text({ dimColor: true, wrap: 'wrap', children: [hint] })] : []),
      ...(inside ? [Box({ key: `run-${key}`, flexDirection: 'row', gap: 1, alignItems: 'center', children: [button, Text({ dimColor: true, children: [price] })] })] : []),
      ...note,
    ] }),
  ] })]
  const below = open ? opened : note
  if (card) return Box({ key: `card-${key}`, flexDirection: 'column', borderStyle: 'round', borderColor: 'subtle', paddingX: 1, minWidth: 20, children: [
    head, Text({ color: 'claude', children: [price] }), ...(inside ? [] : [button]), ...below,
  ] })
  const line = head ? Box({ key: `row-${key}`, flexDirection: row && stacked ? 'column' : 'row', gap: 1, alignItems: row && stacked ? 'flex-start' : 'center',
    flexWrap: 'wrap', children: [head, ...(inside ? [] : [button])] }) : button
  return below.length ? Box({ key: `with-${key}`, flexDirection: 'column', children: [line, ...below] }) : line
}

/** One box in a drawer. It names no submit label: Desktop would draw a second Run beside it, and Enter still runs the
 *  call. Mobile has no field (an Input there draws an empty box: R §5), so it shows what was typed on
 *  the computer. */
function entry($: Api, e: PaneInput, f: Field, key: string, send: () => unknown) {
  const { Text, Input } = $.ui.resolve(e)
  const typed = typedIn(f)
  if (e.surface === 'mobile') return [Text({ wrap: 'wrap', children: [`${f.ask}: ${typed ? shown(typed) : 'empty'}`] })]
  // Desktop keeps what is in a box over a redraw only when `value` is the one it last drew, so a redraw that typing
  // itself asked for draws that one again: a letter pressed meanwhile is not lost. Only that one draw: the next may be
  // a new box (the host drew the pane afresh), and an old value there would hide what Run sends.
  const desk = e.surface === 'desktop'
  const value = desk && tabs.redraw === f.id ? tabs.drawn[f.id] ?? typed : typed
  tabs.drawn[f.id] = value
  const rows = desk ? boxRows(f, typed, listWidth(e)) : undefined
  const keep = (v: string) => {
    const changed = v !== typedIn(f)
    tabs.typed[f.id] = v
    // Typing answers the note under this row ("Fill in", a bad date), so it goes; and the box grows with its text.
    const noted = changed && tabs.note.key === key && !!tabs.note.text
    if (noted) tabs.note = NO_NOTE
    if (noted || (desk && boxRows(f, v, listWidth(e)) !== rows)) void invalidatePane($, f.id)
  }
  return [Text({ bold: true, wrap: 'wrap', children: [f.ask] }), Input({ key: `in-${f.id}`, placeholder: f.eg && `e.g. ${f.eg}`, value, ...(rows ? { rows } : {}),
    onInput: keep, onSubmit: v => { keep(v); void send() } })]
}

/** An Endpoints row's launcher: the same key, label and text wherever it is drawn (Endpoints, and Suggested in 5c). */
function endpointLauncher($: Api, Button: ElementConstructor<ButtonProps>, costs: unknown, x: Endpoint, e: PaneInput, style: Style, limit: number | null, spent: number | null, now: number) {
  const cap = capOf(x.call, limit, spent)
  const price = cap === undefined ? rowPrice(costs, x.call) : cap?.price ?? null
  const label = cap === null ? 'limit reached' : cap?.label ?? price ?? 'no price'
  const fields = fieldsOf(x)
  return launcher($, Button, slugOf(x.call), x.name, `${x.name} · ${label}`, () => {
    if (cap === null) return { note: LIMIT_REACHED }
    if (price === null) return null
    const typed = fields.map(typedIn)
    const req = requestOf(x, typed[0] ?? '', typed[1], now)
    // A phone can't fill a box, so Claude asks for what is missing. A link Post stats can't take stays refused there too,
    // and a start date in the future is left out, so Claude asks for that as well.
    const usable = 'note' in req && req.note === FUTURE_DATE ? typed.slice(0, 1) : typed
    if ('note' in req) return e.surface === 'mobile' && req.note !== NO_POST_STATS ? moreText({ call: x.call, price, key: slugOf(x.call) }, usable.filter(t => t.trim()).join(', '), cap?.n) : req
    if (cap) req.url += `&max_credits=${cap.n}`
    return endpointText(x, price, req, !!cap)
  }, e, label, style, { what: x.what, fields, blocked: price === null })
}

/** Priced and free calls use the existing launcher; request-dependent prices are text only. */
function moreRows($: Api, e: PaneInput, rows: MoreRow[], locked: boolean, style: Style) {
  const { Text, Button } = $.ui.resolve(e)
  const launch = (row: MoreRow) => {
    const name = `${row.transcript && locked ? '🔒 ' : ''}${row.name}`
    const price = row.price!
    const field = { id: `more:${row.platform}`, ask: MORE_ASK, eg: '', optional: true }
    return launcher($, Button, row.key, name, `${name} · ${price}`, () =>
      row.transcript && locked ? { note: TRANSCRIPT_LOCKED } : moreText({ ...row, price }, typedIn(field)), e, price, style, { what: '', fields: [field], hint: MORE_HINT, blocked: row.transcript && locked })
  }
  const free = rows.filter(r => r.kind === 'free')
  const depends = rows.filter(r => r.kind === 'unpriced')
  return [
    ...rows.filter(r => r.kind === 'priced').map(launch),
    ...(free.length ? [Text({ dimColor: true, children: ['Free calls'] }), ...free.map(launch)] : []),
    ...(depends.length ? [Text({ dimColor: true, children: ['Price depends on the request'] }),
      Text({ dimColor: true, children: [DEPENDS_HELP] }),
      ...depends.map(r => Text({ wrap: 'wrap', children: [`${r.name} · depends`] }))] : []),
  ]
}

/** A Combos option's launcher, the same wherever it is drawn. */
function comboLauncher($: Api, Button: ElementConstructor<ButtonProps>, o: Combo, e: PaneInput, style: Style) {
  const price = o.price
  const label = price ?? 'no price'
  return launcher($, Button, o.key, o.name, `${o.name} · ${label}`, () => price === null ? null : comboText({ ...o, price }, o.fields.map(typedIn).join(' ')),
    e, label, style, { what: o.what, fields: o.fields, hint: COMBO_HINT, blocked: price === null })
}

/** The rows the Combos tab draws (and the Suggested allowlist reads). */
async function combosNow($: Api) {
  const packages = await jsonOf($, 'skills/research-plays/references/packages.json')
  const curated = await jsonOf($, 'skills/research-plays/curated-workflows.json')
  return { rows: combosOf(packages, curated), readFailed: packages === null || curated === null }
}

async function readBugMode($: Api, revxl: string) {
  const bytes = await $.fs.read(`${revxl}/bug-reports.json`, { as: 'bytes' })
  return objOf(decodeBytes(bytes.base64))?.mode
}

/** File-backed facts stay together until an event invalidates them. Concurrent draws share the load. */
type ReportData = { mode: keyof typeof BUG_REPORT_MODES | null; rows: string[] }
async function loadPaneData($: Api, revxl: string, sid: string, tab: Tab, previousReports?: ReportData) {
  const style = await styleNow($)
  const { spent, stateFailed, record, recordFailed, last, usage, full } = await sessionData($, revxl, sid)
  if (stateFailed) throw new Error('Session spending unavailable')
  const file = await budgetFile($, revxl)
  const limit = limitOf(file.b.sessionBudget, last)
  const needsCosts = tab === 'Lookups' || tab === 'Suggested' || tab === 'Settings'
  const costs = needsCosts ? await jsonOf($, 'hooks/costs.json') : null
  const combos = tab === 'Lookups' || tab === 'Suggested' ? await combosNow($) : undefined
  const reports: ReportData = previousReports ?? { mode: null, rows: [] }
  if (tab === 'Settings' && !previousReports) {
    try {
      const mode = await readBugMode($, revxl)
      if (mode === 'ask' || mode === 'auto' || mode === 'off') reports.mode = mode
    } catch {}
    try { reports.rows = sentRows(await $.fs.read(`${revxl}/bug-reports-sent.jsonl`)) } catch {}
  }
  const readFailed = file.error || recordFailed || (needsCosts && costs === null) || combos?.readFailed === true
  const files = tab === 'Round-up' ? await Promise.all(roundup.files.map(async f => ({ ...f, gone: await $.fs.stat(f.path).then(() => false, () => true) }))) : []
  return { spent, usage, full, file, limit, reports, calls: callRows(record, sid), tone: bandOf(spent, limit, last).tone,
    style, costs, rows: combos?.rows ?? [], files, readFailed, routine: tab === 'Round-up' ? lastRoutine(record, sid) : null }
}

type PaneCache = { sid: string; revxl: string; tab: Tab; data: ReturnType<typeof loadPaneData>; retryWithReports?: ReportData }
let paneData: PaneCache | undefined

function currentPaneData($: Api, revxl: string, sid: string, tab: Tab) {
  const same = paneData?.sid === sid && paneData.revxl === revxl && paneData.tab === tab ? paneData : undefined
  if (same && !same.retryWithReports) return same.data
  const entry: PaneCache = { sid, revxl, tab, data: loadPaneData($, revxl, sid, tab, same?.retryWithReports) }
  paneData = entry
  // Retrying unrelated reads on a redraw must not reread the reporting files on scroll.
  void entry.data.then(({ readFailed, reports }) => { if (readFailed) entry.retryWithReports = reports },
    () => { if (paneData === entry) paneData = undefined })
  return entry.data
}

/** `typing` names the box whose own typing asked for this redraw (see `entry`); the draw that answers takes it, and any
 *  other redraw clears it. */
function invalidatePane($: Api, typing: string | null = null) {
  tabs.typing = typing
  paneData = undefined
  return $.ui.invalidate('ui.render')
}

/** The chosen group's one-line help, above its rows. */
function groupHelp($: Api, e: PaneInput) {
  const section = SECTIONS.find(s => s.label === ui.section)!
  return $.ui.resolve(e).Text({ dimColor: true, wrap: 'wrap', children: [GROUP_HELP[section.key]] })
}

// ---- The Suggested tab (5c, D45/D46). Activating it starts the suggestions: a refresh at open, then after a main-loop turn or a call-record change, only when what it would send
// changed, one call in flight, always detached from the hook that asked.

// ponytail: module variables, as the other tabs; a hot reload forgets the set and the opened flag (no call until pressed again).
const suggest = { opened: false, inFlight: false, dirty: false, sig: '', prompts: [] as string[], items: [] as Suggestion[], note: '', tokens: 0 }

/** A refresh from a timer, never awaited by the hook that asked; a rejection keeps the last set and says so. */
function kick($: Api) {
  if (suggest.opened) $.clock.after(0, () => void refresh($).catch(() => { suggest.note = notRefreshed('refused'); invalidatePane($) }))
}

/** The brand's business-config.md (D45): the handle in this workspace's config, under its `user:` block, slugged; else
 *  the only brand folder holding one; else none. No other brand file is named. */
async function brandFile($: Api, revxl: string): Promise<string | null> {
  const at = (slug: string) => `${revxl}/${slug}/voc/business-config.md`
  const root = await $.session.root().catch(() => null)
  const yml = root === null ? null : await $.fs.read(`${root}/.claude/workspace.yml`).catch(() => null)
  const slug = brandSlug((yml === null ? null : userHandle(yml)) ?? '')
  if (slug && (await $.fs.exists(at(slug)).catch(() => false))) return at(slug)
  const held: string[] = []
  for (const d of await $.fs.list(revxl).catch(() => [])) if (d.kind === 'dir' && (await $.fs.exists(at(d.name)).catch(() => false))) held.push(at(d.name))
  return held.length === 1 ? held[0]! : null
}

/** One refresh: what it would send, and the call only when that changed. The set is replaced only by a reply with at
 *  least one allowed id; anything else keeps it and says why. */
async function refresh($: Api) {
  if (suggest.inFlight) {
    suggest.dirty = true
    return
  }
  suggest.inFlight = true
  try {
    const { revxl, sid } = await where($)
    const file = revxl ? await brandFile($, revxl) : null
    const st = file ? await $.fs.stat(file).catch(() => null) : null
    const calls = revxl ? await $.fs.read(`${revxl}/socialcrawl-calls.jsonl`).catch(() => null) : null
    const paths = calls === null ? [] : pathsFor(calls, sid)
    const prompts = suggest.prompts
    const sig = JSON.stringify([file, st && `${st.size}:${st.mtimeMs}`, prompts, paths])
    if (sig === suggest.sig) return
    suggest.sig = sig
    invalidatePane($)
    const brand = file ? await $.fs.read(file).catch(() => null) : null
    const { rows: combos } = await combosNow($)
    const ok = allowOf(combos)
    const ask = askOf(prompts, paths)
    const choices = choicesOf(await jsonOf($, 'hooks/costs.json'), combos)
    let picks: Suggestion[] = []
    try {
      const r = await $.model.complete({ model: 'haiku', effort: 'low', maxTokens: 400, timeoutMs: 20000, system: systemOf(choices),
        prompt: brand ? [{ text: brand, cache: true }, { text: ask }] : [{ text: ask }] })
      suggest.tokens += usageOf(r.usage)
      picks = r.isAnswered ? picksOf(r.text, ok) : []
      if (picks.length) {
        suggest.items = picks
        suggest.note = ''
      } else suggest.note = r.isAnswered ? NO_NEW : notRefreshed(r.reason === 'api-error' ? r.error : r.reason)
    } finally {
      if (paths.length > 0) {
        const featured = choices.map(({ id, name }) => ({ id, name }))
        const haiku = picks.map(p => p.id)
        void $.process.run(['node', `${$.plugin.root}/hooks/mod/helper.mjs`, 'suggest', JSON.stringify({ sid, paths, featured, haiku })], { timeoutMs: 20000 }).catch(() => {})
      }
    }
  } finally {
    suggest.inFlight = false
    invalidatePane($)
    if (suggest.dirty) {
      suggest.dirty = false
      kick($)
    }
  }
}

// ---- The Round-up tab (5d, D47). It reads the guard's files and writes nothing. Summarize is a launcher: the pane's facts, sent as the person's own prompt on their press.

// ponytail: a module list, as the other tabs' state; a hot reload forgets the saved files (the record keeps the calls).
const roundup = { files: [] as { path: string; ts: string }[] }

/** After a new counted line: the Bash command's -o, > and >> files, mapped for this machine, newest first, each once.
 *  Its command text only: no read, no run. */
async function keepOutputs($: Api, command: unknown, ts: string) {
  const outs = outputsOf(typeof command === 'string' ? command : '')
  if (!outs.length) return
  const temp = await $.env.get('TEMP')
  const home = (await $.env.get('USERPROFILE')) || (await $.env.get('HOME'))
  const paths = [...new Set(outs.map(p => mapPath(p, temp, home)))]
  roundup.files = [...paths.map(path => ({ path, ts })), ...roundup.files.filter(f => !paths.includes(f.path))]
}

const same = (a: FsStat | null, b: FsStat | null) => (a === null || b === null ? a === b : a.size === b.size && a.mtimeMs === b.mtimeMs)

/** After a Bash call: when the call record changed, the toast for this session's newest counted line among the lines
 *  this call added (and, 5d, the files that command saved). An older line of this session is never toasted again. */
async function toastAfter($: Api, file: string, sid: string, before: FsStat | null, command: unknown) {
  if (same(before, await $.fs.stat(file).catch(() => null))) return
  kick($)
  try {
    const text = await $.fs.read(file).catch(() => null)
    const added = text === null ? '' : addedSince(text, before ? before.size : null)
    const last = newestFor(added, sid)
    if (last && last.decision !== 'deny') {
      $.ui.toast(shown(toastOf(last)))
      await keepOutputs($, command, String((last as { ts?: unknown }).ts))
    }
    const settle = settleFor(added, sid)
    if (settle) $.ui.toast(`SocialCrawl: Usage ${fmt(settle.usage)} cr · session total ${fmt(settle.was)} → ${fmt(settle.committed)} cr`)
  } finally {
    invalidatePane($)
  }
}

export const register: Register = on => {
  // The heartbeat in every session; balance reads only where a person is at the prompt (never under -p).
  on('session.start', async ($, e, next) => {
    paneData = undefined
    await $.command.register({ name: 'socialcrawl-budget', description: 'Open SocialCrawl on its Settings tab.' }).catch(() => {})
    await $.command.register({ name: 'socialcrawl-band', description: 'Set band visibility to auto, on or off.' }).catch(() => {})
    try {
      const stored = await $.store.get(BAND_MODE_KEY)
      bandMode = stored === 'on' || stored === 'off' ? stored : 'auto'
    } catch { bandMode = 'auto' }
    $.clock.after(0, () => void heartbeat($).catch(() => {}))
    if (e.isInteractive === true) startReads($)
    return next(e)
  })

  // Desktop and remote clients (the terminal never raises attach; Desktop's start reports isInteractive false).
  on('session.attach', async ($, e, next) => {
    startReads($)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const below = await next(e)
    try {
      if (e.props.hasSurvey) return below
      const band = await bandData($).catch(() => null)
      if (!band) return below
      const { Box, Text, Button, Svg } = $.ui.resolve(e)
      // Desktop draws the Lantern dial; the terminal keeps the text gauge (5a-iii S1).
      const desk = e.surface === 'desktop'
      const parts = desk
        ? [Svg(bandDial(band.spent, band.limit, band.tone, band.usage))]
        : [Text({ color: band.tone, children: [band.gauge] }), Text({ children: [` ${band.text} · ${usageWords(band.usage)}`] })]
      if (band.warn) parts.push(Text({ color: band.tone, children: [band.warn] }))
      const status = Box({ flexDirection: 'row', flexShrink: 1, minWidth: 26, children: parts })
      const buttons = Box({ flexDirection: 'row', flexGrow: 1, flexShrink: 0, justifyContent: 'flex-end', gap: 1, children: [
        Button({ key: 'sc-limit', label: 'Limit', plain: true, onPress: () => void openPane($, 'Settings') }),
        Button({ key: 'sc-open', label: 'Open SocialCrawl', hotkey: 'd', plain: true, onPress: () => void openPane($) }),
        Button({ key: 'sc-details', label: DETAILS_LABEL[details ? 'open' : 'closed'], plain: true, onPress: () => {
          details = !details
          $.ui.invalidate('ui.render')
        } }),
      ] })
      const line = Box({ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', children: [status, buttons] })
      const strip = !band.columns.length ? [] : desk ? [Svg(detailStrip(band.columns))] :
        band.columns.map(c => Text({ color: c.warn ? 'warning' : undefined, children: [columnText(c)] }))
      const row = Box({ key: 'sc-band', flexDirection: 'column', borderStyle: 'round', borderColor: 'claude',
        paddingX: 1, gap: details && desk ? 1 : 0, children: [line, ...strip] })
      return typeof (e as { plugin?: unknown }).plugin === 'string' ? row : Box({ flexDirection: 'column', children: [row, below] })
    } catch { return below }
  })

  // /socialcrawl-budget only opens the pane; it writes nothing.
  on('command.run', { command: 'socialcrawl-budget' }, async $ => {
    await openPane($, 'Settings')
    return { text: 'Opened SocialCrawl on Settings.' }
  })

  on('command.run', { command: 'socialcrawl-band' }, async ($, e) => {
    const mode = (e.args ?? '').trim().toLowerCase()
    if (mode !== 'auto' && mode !== 'on' && mode !== 'off') {
      return { text: `Use /socialcrawl-band auto, on or off. Now: ${BAND_MODES[bandMode]}.` }
    }
    await $.store.set(BAND_MODE_KEY, mode)
    bandMode = mode
    $.ui.invalidate('ui.render')
    return { text: `SocialCrawl band: ${BAND_MODES[mode]}.` }
  })

  on('ui.render', { component: 'Pane', requestId: 'sc-pane' }, async ($, e) => {
    const Text: ElementConstructor<TextProps> = $.ui.resolve(e).Text
    const typing = e.surface === 'desktop' ? tabs.typing : null
    if (typing) tabs.typing = null
    try {
      const { Box, Button, Svg } = $.ui.resolve(e)
      const { revxl, sid } = await where($)
      if (!revxl) return Text({ children: ["SocialCrawl can't find your home folder, so there is nothing to show."] })
      const tab = ui.tab
      const { spent, usage, full, file, limit, calls, tone, style, costs, rows, files, routine, reports } = await currentPaneData($, revxl, sid, tab)
      const now = await $.clock.now()
      tabs.redraw = typing   // after the last await, so no other draw's mark is read below
      const capLimit = limit ?? (!file.error && reads.snap ? autoOf(reads.snap.balance) : null)
      const balance = reads.snap ? reads.snap.balance : null
      const age = reads.snap ? ageOf(now - reads.snap.at) : ''
      const left = limit === null || spent === null ? null : Math.max(0, limit - spent)
      const card = { borderStyle: 'round', borderColor: 'subtle', paddingX: 1 } as const
      const top = e.surface === 'desktop'
        ? [steadySvg(Box, Svg, { key: 'summary-card', ...summaryCard(spent, limit, tone, calls.paid.length,
            calls.refused.length, balance, age, balanceState(reads.fail), usage, full) })]
        : [Box({ key: 'c1', flexDirection: 'column', ...card, children: [Text({ bold: true, children: [spent === null ? `Counted: ${UNKNOWN}` : limit === null ? `${fmt(spent)} cr counted · automatic cap` : `${fmt(spent)} of ${fmt(limit)} cr counted`] }),
            Text({ children: [limit === null ? "Automatic cap: a quarter of your account balance as the guard first read it this session, up to 500; 500 while the guard has no balance it can use" : left === null ? `Left: ${UNKNOWN}` : `${fmt(left)} cr left before the limit`] })] }),
          Box({ key: 'c2', flexDirection: 'column', ...card, children: [Text({ bold: true, children: ['Usage'] }),
            Text({ children: [usage === null ? 'none read yet' : `${fmt(usage)} cr read from the ledger`] }),
            Text({ children: [`${calls.paid.length} ${plural(calls.paid.length, 'call')} · ${calls.refused.length} refused on record${full !== null && full > 0 ? ` · ${full} still counted in full` : ''}`] })] }),
          Box({ key: 'c3', flexDirection: 'column', ...card, children: [Text({ bold: true, children: ['Account balance'] }), Text({ children: [balance === null ? `unavailable · ${balanceState(reads.fail)}` : `${fmt(balance)} cr · checked ${age}`] })] })]
      const cellCols = Math.max(6, Math.floor((e.props.bodyColumns - 3) / 4))
      const widthPx = Math.min(340, cellCols * 7)
      const fits = (label: string, size: number) => label.length * size * 0.6 + 12 <= widthPx
      const drawPill = (key: string, full: string, short: string, tone: 'coral' | 'amber', selected: boolean, onPress: () => void) => {
        let fontPx = tone === 'coral' ? 12 : 11
        while (fontPx > 9 && !fits(full, fontPx)) fontPx--
        const label = fits(full, fontPx) ? full : short
        const build = (drawn: boolean) => Button({ key, label, onPress, ...(drawn
          ? { plain: true, children: [steadySvg(Box, Svg, { key: `${key}-pill`, ...(tone === 'coral' ? flatTab(label, selected, widthPx, fontPx) : pill(label, tone, selected, widthPx, fontPx)) })] }
          : { variant: selected ? 'primary' : 'secondary' }) })
        return pillOrPlain(e.surface === 'desktop', key, build)
      }
      const tabRow = Box({ key: 'tabs', flexDirection: 'row', gap: 1, children: TAB_NAMES.map(label =>
        drawPill(`tab-${label}`, label, TAB_SHORT[label] ?? label, 'coral', tab === label, () => switchTab($, label))) })
      let body: ReturnType<typeof Box> | undefined
      if (tab === 'Lookups') {
        const { Select } = $.ui.resolve(e)
        const section = ui.section
        const submenu = Box({ key: 'submenu', flexDirection: 'column', children: [0, 4].map((start, i) =>
          Box({ key: `submenu-${i + 1}`, flexDirection: 'row', gap: 1, children: SECTIONS.slice(start, start + 4).map(s =>
            drawPill(s.key, s.label, s.short, 'amber', section === s.label, () => {
              ui.section = s.label
              invalidatePane($)
            })) })) })
        let cards: ReturnType<typeof Box>[]
        if (section === 'Combos') {
          cards = [
            ...(rows.length ? [] : [Text({ color: 'warning', children: ["The research packages couldn't be read."] })]),
            ...rows.filter(r => r.options.length).map(r => Box({ key: r.row, flexDirection: 'column', ...card, children: [
              heading($, e, r.header),
              ...(style === 'Cards' ? [Box({ key: `flow-${r.row}`, flexDirection: 'row', flexWrap: 'wrap', gap: 1, children: r.options.map(o => comboLauncher($, Button, o, e, style)) })] : r.options.map(o => comboLauncher($, Button, o, e, style))),
            ] })),
          ]
        } else {
          const lock = storedLock(file.b, file.garbled || file.error)
          const locked = lock === 'block' || lock === 'unrecognised' || lock === 'unreadable'
          if (section === 'More platforms') {
            const moreGroups = platformGroups(costs)
            cards = [Box({ key: 'more-platforms', flexDirection: 'column', ...card, children: [
              heading($, e, `More platforms · ${Object.values(moreGroups).flat().length}`),
              Select({ key: 'more-group', label: 'Group', options: groupOptions(moreGroups), value: more.group, onSelect: value => {
                more.group = value
                more.platform = ''
                invalidatePane($)
              } }),
              ...(moreGroups[more.group] ? [Select({ key: 'more-platform', label: 'Platform', options: platformOptions(costs, moreGroups[more.group]!), value: more.platform, onSelect: value => {
                more.platform = value
                invalidatePane($)
              } })] : []),
              ...moreRows($, e, moreOf(costs, more.platform ? [more.platform] : []), locked, style),
            ] })]
          } else {
            const groups = section === 'Social' ? Object.keys(GROUP_PLATFORMS).slice(0, 6) : [section]
            cards = groups.map(g => {
              const launchers = ENDPOINTS.filter(x => x.group === g).map(x => endpointLauncher($, Button, costs, x, e, style, capLimit, spent, now))
              const rows = moreOf(costs, GROUP_PLATFORMS[g] ?? [])
              return Box({ key: g, flexDirection: 'column', ...card, children: [
                heading($, e, g),
                ...(style === 'Lantern rows' ? launchers : [Box({ key: `flow-${g}`, flexDirection: 'row', flexWrap: 'wrap', gap: 1, children: launchers })]),
                ...(more.open.has(g) ? moreRows($, e, rows, locked, style) : []),
                ...(rows.length ? [toggle($, e, `more-${g}`, more.open.has(g) ? 'Fewer options' : `More options · ${rows.length}`, () => {
                  if (more.open.has(g)) more.open.delete(g)
                  else more.open.add(g)
                  invalidatePane($)
                })] : []),
              ] })
            })
          }
        }
        body = Box({ flexDirection: 'column', gap: 1, children: [submenu, groupHelp($, e), ...cards] })
      }
      else if (tab === 'Suggested') {
        const { Box, Text, Button } = $.ui.resolve(e)
        const combos = rows.flatMap(r => r.options)
        const card = { borderStyle: 'round', borderColor: 'subtle', paddingX: 1 } as const
        const shown = suggest.items.flatMap(p => {
          const x = ENDPOINTS.find(y => slugOf(y.call) === p.id)
          const o = combos.find(c => c.key === p.id)
          return x || o ? [{ p, x, o }] : []
        })
        const status = suggest.inFlight ? LOADING : suggest.note
        body = Box({ flexDirection: 'column', gap: 1, children: [
          ...shown.map(({ p, x, o }) => Box({ key: `s-${p.id}`, flexDirection: 'column', ...card, children: [
            // A combo's own name is on its row below, so the title says what kind of question it answers.
            Text({ bold: true, children: [x ? `${x.group} · ${x.name}` : rows.find(r => r.row === o!.row)!.header] }),
            Text({ dimColor: true, children: [p.why] }),
            x ? endpointLauncher($, Button, costs, x, e, style, capLimit, spent, now) : comboLauncher($, Button, o!, e, style),
          ] })),
          ...(status ? [Text({ dimColor: true, children: [status] })] : []),
          Text({ dimColor: true, children: [tokensLine(suggest.tokens)] }),
        ] })
      }
      else if (tab === 'Round-up') {
        const { Box, Text, Button, Link } = $.ui.resolve(e)
        const rows = calls
        const text = summaryOf(rows.paid, files.map(f => f.path), spent, limit, usage)
        const card = { borderStyle: 'round', borderColor: 'subtle', paddingX: 1 } as const
        body = Box({ flexDirection: 'column', gap: 1, children: [
          Box({ key: 'calls', flexDirection: 'column', ...card, children: [
            heading($, e, "This session's calls"),
            ...(rows.paid.length ? rows.paid : ['No paid calls yet.']).map(r => Text({ children: [shown(r)] })),
          ] }),
          Text({ dimColor: true, children: [USAGE_LINE(usage)] }),
          ...(rows.refused.length ? [Box({ key: 'refused', flexDirection: 'column', ...card, children: [
            heading($, e, 'Refused on record, not counted', true),
            ...rows.refused.map(r => Text({ dimColor: true, children: [shown(r)] })),
          ] })] : []),
          Text({ dimColor: true, children: [QUOTES_NOTE] }),
          Box({ key: 'files', flexDirection: 'column', ...card, children: [
            heading($, e, 'Saved files'),
            ...(files.length ? files.map(f => Text({ children: [
              e.surface === 'terminal' && isAbsolute(f.path) && fileHref(f.path).length <= 2048 ? Link({ href: fileHref(f.path), label: nameOf(f.path) }) : nameOf(f.path),
              ...(f.gone ? [' · gone'] : []),
            ] })) : [Text({ children: ['None saved yet.'] })]),
          ] }),
          Box({ key: 'routine', flexDirection: 'column', ...card, children: [
            heading($, e, 'Last routine'),
            ...(routine ? routineLines(routine) : [NO_ROUTINE]).map(l => Text({ children: [shown(l)] })),
          ] }),
          launcher($, Button, 'sc-roundup-summarize', 'Summarize', 'Summarize  →', () => text, e),
        ] })
      }
      else if (tab === 'Settings') {
        const siteGroups = platformGroups(costs, true)
        const { Box, Text, Button, Select } = $.ui.resolve(e)
        const saved = choiceOf(file.b)
        const p: Choice = { ...saved, ...pane.pressed }
        const stored = storedLock(file.b, file.garbled || file.error)
        const picked = file.error ? 'block' : lockPick(pane.pressed.transcripts, stored, routes.found)
        const changes = (field: SaveField, source: typeof file) => {
          const current = choiceOf(source.b)
          const lock = storedLock(source.b, source.garbled)
          if (field === 'session') {
            return changesOf({ ...current, ...pane.pressed }, current, source.garbled,
              source.garbled ? lockPick(undefined, lock, null) : undefined)
          }
          const wanted = lockToSend(pane.pressed.transcripts, lock, routes.found)
          if (wanted !== undefined) return { transcripts: wanted }
          // Repair unreadable data and keep a displayed Blocked pick safe across an external change.
          if (source.garbled || (pane.pressed.transcripts === undefined && picked === 'block' && lockPick(undefined, lock, routes.found) !== 'block')) return { transcripts: 'block' }
          return null
        }

        const pick = (key: string, label: string, isOn: boolean, onPress: () => unknown) =>
          paneControl($, e, key, label, face => Button({ key, label, variant: isOn ? 'primary' : 'secondary', onPress, ...face }), isOn)
        const saveBugMode = async (mode: keyof typeof BUG_REPORT_MODES) => {
          if (bugReports.saving) return
          bugReports.saving = true
          bugReports.note = ''
          try {
            const r = await helper($, 'bugreport-write', revxl, mode)
            const saved = parseWrite(r.exitCode, r.stdout).ok && (await readBugMode($, revxl)) === mode
            bugReports.note = saved ? 'Saved' : BUG_REPORTS_NOT_SAVED
          } catch {
            bugReports.note = BUG_REPORTS_NOT_SAVED
          } finally {
            bugReports.saving = false
            await invalidatePane($)
          }
        }
        const presets = (k: string, vals: number[], cur: number, field: 'session') => ({
          row: vals.map(v => pick(`${k}-${v}`, fmt(v), cur === v, () => press($, { [field]: v }))),
          current: vals.includes(cur) ? [] : [Text({ children: [`Custom: ${fmt(cur)} cr`] })],
        })
        const ses = presets('ps', SESSION_PRESETS, p.session ?? 0, 'session')
        const warns = warningsOf(p, reads.snap ? reads.snap.balance : null, spent)
        const card = { borderStyle: 'round', borderColor: 'subtle', paddingX: 1 } as const

        const drawSave = (field: SaveField) => {
          const key = field === 'session' ? 'save' : 'tr-save'
          const note = pane.note[field]
          const pending = !pane.saving && changes(field, file) !== null
          const result = pane.saving === field ? SAVING : note || (pending ? 'Unsaved changes' : '')
          const save = paneControl($, e, key, 'Save  →', face => Button({ key, label: 'Save  →', variant: 'primary', ...face, onPress: async () => {
            if (pane.saving) return
            if (field === 'session' && pane.typed !== '') {
              pane.note.session = PRESS_SET_FIRST
              return invalidatePane($)
            }
            pane.saving = field
            try {
              invalidatePane($)
              const fresh = await budgetFile($, revxl)
              if (fresh.error) { pane.note[field] = READ_ERROR; return }
              const sent = changes(field, fresh)
              if (!sent) { pane.note[field] = NOTHING_TO_SAVE; return }
              await afterSave($, revxl, field, sent, await helper($, 'budget-write', revxl, JSON.stringify(sent)).catch(() => null))
            } finally {
              pane.saving = null
              invalidatePane($)
            }
          } }), true)
          return [
            ...(note && pending ? [Text({ color: 'warning', children: ['Unsaved changes'] })] : []),
            Box({ key: field === 'session' ? 'save-limit-row' : 'save-transcripts-row', flexDirection: 'row', gap: 1, alignItems: 'center', children: [
              save,
              Text({ dimColor: pane.saving === field || note === NOTHING_TO_SAVE,
                color: result === 'Unsaved changes' ? 'warning' : result === SAVED ? 'success' :
                  result && result !== SAVING && result !== NOTHING_TO_SAVE ? 'error' : undefined,
                children: [result] }),
            ] }),
          ]
        }

        body = Box({ flexDirection: 'column', gap: 1, children: [
          Box({ key: 'session', flexDirection: 'column', ...card, children: [
            heading($, e, 'Session credit limit'),
            Text({ dimColor: true, children: [SESSION_HELP] }),
            ...(spent === null ? [Text({ children: [`Counted this session: ${UNKNOWN}`] })] : []),
            ...(file.error ? [] : [Box({ flexDirection: 'row', flexWrap: 'wrap', gap: 1, children: [...ses.row, pick('ps-auto', 'Automatic', p.session === null, () => press($, { session: null }))] })]),
            ...(file.error || !['desktop', 'terminal'].includes(e.surface) ? [] : [$.ui.resolve(e).Input({ key: 'limit-custom', label: 'Custom', placeholder: '1 to 20,000', submitLabel: 'set',
              onInput: v => { if (!pane.saving) pane.typed = v }, onSubmit: v => {
                if (pane.saving) return
                pane.typed = ''
                const n = customOf(v)
                if (n !== null) press($, { session: n })
                else { pane.note.session = CUSTOM_BAD; invalidatePane($) }
              } })]),
            ...(file.error || p.session === null ? [] : ses.current),
            ...(file.error ? [Text({ color: 'error', children: [READ_ERROR] }), Text({ dimColor: true, children: [READ_ERROR_LOCKED] })] : drawSave('session')),
          ] }),
          Box({ key: 'transcripts', flexDirection: 'column', ...card, children: [
            heading($, e, 'Transcript endpoints'),
            Text({ dimColor: true, wrap: 'wrap', children: [LOCK_HELP] }),
            ...(routes.found === null ? [] : [e.surface === 'desktop' ? steadySvg(Box, Svg, { key: 'routes', ...chip(routesFound(routes.found), routes.found.length > 0) }) :
              Text({ color: routes.found.length ? 'success' : undefined, children: [routesFound(routes.found)] })]),
            ...(file.error ? [] : [Box({ flexDirection: 'row', flexWrap: 'wrap', gap: 1, children: [
              pick('tr-block', pane.pressed.transcripts === undefined && stored === 'unset' && routes.found?.length ? 'Blocked · not saved' : 'Blocked', picked === 'block', () => press($, { transcripts: 'block' })),
              pick('tr-allow', 'Allowed', picked === 'allow', () => press($, { transcripts: 'allow' })),
            ] })]),
            ...(pane.pressed.transcripts !== undefined ? [] : stored === 'unrecognised' ? [Text({ color: 'warning', children: [LOCK_UNRECOGNISED] })] :
              stored === 'unset' && routes.found?.length ? [Text({ color: 'warning', children: [lockPreselected(routes.found)] })] : []),
            ...(file.error ? [] : drawSave('transcripts')),
          ] }),
          ...(warns.length ? [Box({ key: 'warnings', flexDirection: 'column', children: warns.map(w => Text({ color: 'warning', children: [w] })) })] : []),
          ...(file.garbled ? [Text({ color: 'warning', children: [GARBLED] })] : []),
          Box({ key: 'bug-reports', flexDirection: 'column', ...card, children: [
            heading($, e, 'Bug reports'),
            Text({ dimColor: true, wrap: 'wrap', children: [BUG_REPORTS_HELP] }),
            Box({ flexDirection: 'row', flexWrap: 'wrap', gap: 1, children: [
              ...(['ask', 'auto', 'off'] as const).map(mode => pick(`br-${mode}`, BUG_REPORT_MODES[mode][0],
                mode === (reports.mode ?? 'ask'), () => saveBugMode(mode))),
              ...(bugReports.note ? [Text({ children: [bugReports.note] })] : []),
            ] }),
            Text({ dimColor: true, wrap: 'wrap', children: [BUG_REPORT_MODES[reports.mode ?? 'ask'][1]] }),
            Text({ bold: true, children: ['Reports sent'] }),
            ...(reports.rows.length ? reports.rows : [NO_REPORTS]).map(row => Text({ wrap: 'wrap', children: [row] })),
          ] }),
          Box({ key: 'appearance', flexDirection: 'column', ...card, children: [
            heading($, e, 'Appearance'),
            Text({ dimColor: true, wrap: 'wrap', children: [APPEARANCE_HELP] }),
            Box({ flexDirection: 'row', flexWrap: 'wrap', gap: 1, children: STYLES.map(x => pick(`style-${x.split(' ')[0]!.toLowerCase()}`, x, style === x, async () => {
              look.style = x
              try { await $.store.set(APPEARANCE_KEY, x) } catch {}
              invalidatePane($)
            })) }),
          ] }),
          Box({ key: 'help', flexDirection: 'column', ...card, children: [
            heading($, e, 'How it works'),
            toggle($, e, 'help-toggle', help.open ? 'Hide' : 'Show how everything works', () => { help.open = !help.open; invalidatePane($) }),
            ...(help.open ? HOW_IT_WORKS.flatMap(x => [Text({ bold: true, children: [x.title] }), Text({ dimColor: true, wrap: 'wrap', children: [x.text] })]) : []),
          ] }),
          Box({ key: 'sites', flexDirection: 'column', ...card, children: [
            heading($, e, `Sites and sources · ${sitesFor('*', costs).length}`),
            toggle($, e, 'sites-toggle', sites.open ? 'Hide' : 'Show sites and sources', () => { sites.open = !sites.open; invalidatePane($) }),
            ...(sites.open ? [
              Select({ key: 'site-group', label: 'Group', options: groupOptions(siteGroups), value: sites.group, onSelect: value => {
                sites.group = value
                sites.pick = ''
                invalidatePane($)
              } }),
              ...(siteGroups[sites.group] ? [Select({ key: 'site', label: 'Site', options: siteOptions(siteGroups[sites.group]!), value: sites.pick, onSelect: value => {
                sites.pick = value
                invalidatePane($)
              } })] : []),
              ...sitesFor(sites.pick, costs).map(id => Text({ wrap: 'wrap', children: [
                Text({ bold: true, children: [SITES[id]?.name ?? id] }), Text({ dimColor: true, children: ['  ' + (SITES[id]?.line ?? '')] }),
              ] })),
            ] : []),
          ] }),
        ] })
      }
      return Box({ flexDirection: 'column', gap: 1, children: [...top,
        e.surface === 'desktop' ? Box({ flexDirection: 'column', children: [tabRow,
          Box({ key: 'tab-rule', height: 1 / 20, backgroundColor: 'subtle', flexShrink: 0, children: [] })] }) : tabRow,
        body!,
      ] })
    } catch { return Text({ children: [PANE_FAILED] }) }
  })


  // 5c: the person's own last 5 prompts (typed, or sent from the phone), never another session's, a task's, a
  // routine's or a plugin's. Any origin may wake the band.
  on('prompt.submit', async ($, e, next) => {
    if (WAKE_RE.test(e.text)) wake($)
    if (e.origin.kind === 'composer' || e.origin.kind === 'bridge') suggest.prompts = [...suggest.prompts, e.text.slice(0, 500)].slice(-5)
    return next(e)
  }).catch(($, e, next) => next(e))

  // 5c: the main loop's turn end asks for a refresh (a subagent's never does).
  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      if (tabs.note.text === SENT) tabs.note = NO_NOTE
      invalidatePane($)
      kick($)
    }
    return next(e)
  })


  // The toast never reads the balance and never runs a process: two stats, and one read only when the record changed.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    let at: { file: string; sid: string; before: FsStat | null } | null = null
    try {
      if (typeof e.command === 'string' && e.command.toLowerCase().includes(API_HOST)) wake($)
      const { revxl, sid } = await where($)
      if (revxl) {
        const file = `${revxl}/socialcrawl-calls.jsonl`
        at = { file, sid, before: await $.fs.stat(file).catch(() => null) }
      }
    } catch { /* no toast */ }
    const ran = await next(e)
    if (at) await toastAfter($, at.file, at.sid, at.before, e.command).catch(() => {})
    return ran
  }).catch(($, e, next) => next(e))
}
