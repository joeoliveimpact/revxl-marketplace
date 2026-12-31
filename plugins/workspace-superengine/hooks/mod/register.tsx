import type { Register, EngineInterface } from 'claude-code'

import { lampsSlim, detailStrip, sessionCard, pairCards, eyebrow, footOf, approveSub, tasksN, tasksSub, plural, TOGGLE, toggleArt } from './lib'
import { HOURS, guard as crockGuard, readFleet, registerCrockpot, saveSettings, settings as crockSettings, stopHere, track as crockTrack, view as crockView } from './crockpot'
import type { Here } from './crockpot'
import { LOOP_APPROVED, MIN_VERSION, agoText, clip, countsOf, fewzhunCan, fitBlocks, healthRows,
  isWork, mergeSeen, modeIn, nextHint, notClosedOut, openItems, promptPlan, seenOf, tasksLine, unsafeSetupRoot, versionAtLeast, vocabTerms, HANDOFF_START, HANDOFF_END } from './logic'
import type { GraphResult, Handoff, Lease, Mode, PastSummary, Seen, Session, SessionRecord, Setup, Snapshot, TrackerCfg, TrackerList } from './logic'
import { connectedApps, ctxOf, detectFewzhun, linearProjects, liveOthers, matchProject, openGraph, pendingCount, pruneSessions, pullTracker, readHandoff,
  readRecords, readSeen, readSession, readSetup, readSnapshot, readTracker, readVocab, sweepStatus, tickLease, writeMode, writeSeen, writeSession, writeSnapshot } from './io'
import { approveBody, lists, pullPane, pullSuggestions, toFile } from './approve'
import { notesFoot, tasks, tasksBody, trackerBody, whereCard } from './tasks'
import type { Ctx, Found } from './io'
import { BEGINNER, CROCKPOT, GLOSSARY, MODE, SESSIONS, TRACKER } from './words'

// workspace-superengine mod: the band above the prompt, the Workspace pane (/workspace), a 30 s tick (heartbeat, one
// background runner per workspace through a lease) and, on each typed prompt, a pointer to Fewzhun for a new term.
// refresh() reads everything into `snap`; the render hooks draw from `snap` alone and never read a file.
// ponytail: module variables; a hot reload starts them over and the next session.start or tick reads them again.

type Api = EngineInterface
const PANE = { id: 'wse-workspace', title: 'Workspace' }
const TABS = ['Workspace', 'Tasks', 'Approve', 'Fewzhun', 'Health', 'Settings'] as const
type Tab = (typeof TABS)[number]
const BRAIN_TABS = ['Feed', 'Audit', 'Graph', 'Memory'] as const
type BrainTab = (typeof BRAIN_TABS)[number]
const STEPS = ['Start', 'Working', 'Closeout', 'Continue']
// Pane scroll rule (~/.claude/mod-design-kit/pane-scroll-svg-rule.md): a plain-image Svg in a Pane gets a fixed size and
// sits alone in a Box of rows, or Desktop's redraw on each wheel tick makes the pane jump back. Desktop draws a pane row
// 20 px tall; 340 px fits a docked pane. Every pane drawing is 400 px wide in its own frame, drawn here at 340.
const ROW_PX = 20, PANE_PX = 340
const steadySvg = (Box: any, Svg: any, key: string, d: { source: string; alt: string }, w: number, h: number) => {
  const height = Math.round((h * PANE_PX) / w)
  return Box({ key: `${key}-hold`, height: Math.ceil(height / ROW_PX), overflow: 'hidden', flexShrink: 0,
    children: [Svg({ ...d, width: PANE_PX, height })] })
}

const HELP = [
  'The lamps count what needs you: things to approve, open tasks and work to close out. A lamp turns green at zero.',
  'Closeout saves a summary of this session and a short handoff.',
  'Continue starts the next session with the summary and handoff loaded.',
]
const NO_FEWZHUN = 'Fewzhun not detected yet (open a new session after installing it)'
const DID_NOT_START = 'That did not start. Try again.'
const GRAPH_UPDATE = 'The full graph needs a Fewzhun update.'
type GraphState = 'idle' | 'working' | GraphResult
const GRAPH_LINES: Record<GraphState, string> = {
  idle: 'Opens a map of your whole brain in the browser on your computer. A big one can take a little while.',
  working: 'Building the page. Your browser opens when it is ready.',
  opened: 'Opened in the browser on your computer.',
  none: 'No graph yet.',
  failed: 'The graph could not be opened here.',
}

type Snap = {
  /** `asked`: the verbosity setting in workspace.yml; `mode`: what is drawn (modeIn); `hasYml`: workspace.yml exists. */
  name: string; c: Ctx; now: number; setup: Setup; asked: Mode; mode: Mode; hasYml: boolean; handoff: Handoff; handoffText: string | null; summaries: number
  record: SessionRecord; others: PastSummary[]; session: Session; snapshot: Snapshot | null
  fewzhun: { cli: string; version: string } | null; vocab: unknown; live: string[]
  lease: Lease | null; runner: boolean
  /** The one system this workspace keeps its tasks in: a task app (`tracker`, with its open tasks as last read), or the
   *  session notes (`noApp`); neither: nobody has picked, so the pane asks and the session notes' tasks show. */
  tracker: TrackerCfg | null; trackerList: TrackerList | null; noApp: boolean
  /** Beginner mode's first-time help for this workspace; read only in beginner mode, never lowered. */
  seen: Seen
}
let snap: Snap | null = null
/** The task apps connected in this session, for the first-run question; null: still looking, or not needed. */
let found: Found | null = null
/** Looking for them: the apps seen last time (two looks must agree, connectors can arrive late), when to look again and
 *  whether that is over; `read`: when this window last read the app. */
const seek = { last: '', at: 0, wait: 2, done: false, busy: false, read: 0 }
let active = false
const timers = { pulling: false, started: false, runnerTicks: 0, ticking: false, working: false, ticks: 0 }
/** R8: typed work prompts that came before the first read landed, and the time of the last; refresh counts them. */
const early = { n: 0, ts: 0 }
/** `graph`: the Graph button's state; not saved, so it starts at idle on each module load. */
const view = { tab: 'Workspace' as Tab, brain: 'Feed' as BrainTab, help: false, handoffOpen: false, graph: 'idle' as GraphState,
  /** Beginner mode: the band's ? lines; the glossary list in Settings; the tour's step; whether this session (`sid`)
   *  shows the glossary lines on first use, decided at its first beginner pane draw. */
  bandHelp: false, words: false, tourStep: 0, intro: { sid: '', show: false },
  /** 12.14 (Joe, option A): the band's Closeout press opens the row of session choices; a second press closes it. */
  closeOpen: false }
/** A pane tab or Fewzhun sub-tab press: a finished Graph result goes back to idle; a run in flight keeps working. */
const graphBackToIdle = () => { if (view.graph !== 'working') view.graph = 'idle' }

/** The mod runs only on a Claude Code at least MIN_VERSION; older (or unreadable), it does nothing. */
async function isActive($: Api): Promise<boolean> {
  try {
    const v = await $.session.version()
    return versionAtLeast(v.base ?? v.version, MIN_VERSION)
  } catch { return false }
}

/** The plugin's name from its manifest, so a test build under another name runs its own skills. */
async function nameOf($: Api): Promise<string> {
  try {
    const n = JSON.parse(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`)).name
    if (typeof n === 'string' && n) return n
  } catch { /* the engine's name below */ }
  return $.plugin.name
}

/** Re-reads everything into `snap`, then asks for a redraw. This session's own file is read once, at the first refresh.
 *  R6: the other summaries are read at the first refresh and with `scan` (session start, every 10th tick), else kept. */
async function refresh($: Api, scan = false) {
  const name = snap?.name ?? await nameOf($)
  const c = await ctxOf($, name)
  const now = await $.clock.now()
  const fewzhun = await detectFewzhun($, c.home)
  const [{ setup, mode: asked, hasYml, tracker, noApp }, hand, recs, snapshot, vocab, live] = await Promise.all([
    readSetup($, c.root), readHandoff($, c.root, now), readRecords($, c.root, c.sid, scan || !snap), readSnapshot($, c), readVocab($, c.root),
    liveOthers($, c, now)])
  const session = snap && snap.c.sid === c.sid ? snap.session : await readSession($, c)
  const mode = modeIn(asked, setup, c.root, c.home)
  const trackerList = await readTracker($, c, tracker)
  const seen = mode === 'beginner' ? await readSeen($, c) : seenOf(null)
  // R8: a snapshot over 10 minutes old reads as unknown.
  snap = { name, c, now, setup, asked, mode, hasYml, handoff: hand.handoff, handoffText: hand.text, summaries: recs.summaries,
    record: recs.record, others: recs.others ?? snap?.others ?? [], session, snapshot: snapshot && now - snapshot.ts <= 600_000 ? snapshot : null,
    fewzhun, vocab, live, tracker, trackerList, noApp, lease: snap?.lease ?? null, runner: snap?.runner ?? false,
    seen: snap && snap.c.root === c.root ? mergeSeen(snap.seen, seen) : seen }
  // Crockpot's settings and the other sessions' warming and spend, for the band (only where Crockpot works).
  if (crockHere() && c.md) await readFleet($, c.md, c.sid, now).catch(() => {})
  void crockTrack($)
  // R8: typed work prompts that beat the first read are counted now (never in a foreign workspace, D4).
  if (early.n) {
    const n = early.n
    early.n = 0
    if (setup !== 'foreign') void saveSession($, { prompts: snap.session.prompts + n, last_prompt_ts: early.ts })
  }
  void $.ui.invalidate('ui.render')
}

/** What Crockpot works from: null while the mod is off here or where no band draws (a foreign folder, one not set up,
 *  the home folder or a drive root), so it never warms where nothing would show it. */
function crockHere(): Here | null {
  const s = snap
  if (!active || !s || !s.c.md || s.setup === 'foreign' || s.setup === 'not-set-up' || unsafeSetupRoot(s.c.root, s.c.home)) return null
  return { md: s.c.md, home: s.c.home, sid: s.c.sid, prompts: s.session.prompts, lastOwnerAt: s.session.last_prompt_ts, closed: facts(s).k.closed, beginner: s.mode === 'beginner' }
}

/** Changes this session's file (whole) and redraws. */
async function saveSession($: Api, change: Partial<Session>) {
  if (!snap) return
  snap.session = { ...snap.session, ...change }
  void $.ui.invalidate('ui.render')
  await writeSession($, snap.c, snap.session).catch(() => false)
}

/** Raises this workspace's first-time help state in memory, then in its file (read, merge, write). */
function saveSeen($: Api, change: Partial<Seen>) {
  if (!snap) return
  snap.seen = mergeSeen(snap.seen, change)
  void writeSeen($, snap.c, change).catch(() => false)
}

/** One part of the tick; its failure leaves the rest. */
const step = (_part: string, fn: () => Promise<unknown>) => fn().then(() => undefined, () => undefined)

/** Every 30 s: the heartbeat, the lease, a refresh. A tick that comes while the last one is still running returns at
 *  once (B14). R3: the runner's work (its first tick, then every 10th) is started here and not awaited, under its own
 *  flag, so a long pass never delays the heartbeat or the lease; a second pass never starts while one runs. R8: with
 *  nothing loaded yet, the tick retries the read. */
async function tick($: Api) {
  if (timers.ticking) return
  timers.ticking = true
  try { await (snap ? tickBody($) : refresh($)) } finally { timers.ticking = false }
}

async function tickBody($: Api) {
  if (!snap) return
  const now = await $.clock.now()
  timers.ticks += 1
  await step('heartbeat', () => saveSession($, { ts: now }))
  let runner = false
  await step('lease', async () => {
    const t = await tickLease($, snap!.c, now)
    runner = t.runner
    snap!.lease = t.lease
    snap!.runner = t.runner
  })
  timers.runnerTicks = runner ? timers.runnerTicks + 1 : 0
  // The task app: every window for itself, not only the runner, which can be a window still on an older version
  // (seen live 12.31.26). Read every 5 minutes, and by the runner first, so the others find it done.
  if (at(snap).setup === 'ok' && !seek.busy) {
    const app = snap, age = now - (Date.parse(app.trackerList?.readAt ?? '') || 0)
    const go = !app.tracker ? !app.noApp && !seek.done && timers.ticks >= seek.at && (() => look($, app))
      : age >= (runner ? 300_000 : 420_000) && now - seek.read >= 300_000 && (async () => { seek.read = now; if (await pullTracker($, app.c, app.tracker!, app.trackerList)) await refresh($) })
    if (go) { seek.busy = true; void go().catch(() => {}).then(() => { seek.busy = false }) }
  }
  // R2: runner work only in a set-up workspace (ok or an old layout).
  const s = snap
  if (runner && timers.runnerTicks % 10 === 1 && !timers.working && (s.setup === 'ok' || s.setup === 'old-layout')) {
    timers.working = true
    const done = () => { timers.working = false }
    void runnerWork($, s, now, timers.runnerTicks === 1).then(done, done)
  }
  await step('refresh', () => refresh($, timers.ticks % 10 === 0))
  // The open tab keeps itself current; while the pane's own question waits in the chat, every tick looks for the answer.
  if (view.tab === 'Approve' && (lists.reg === 'asking' || timers.ticks % 2 === 0)) void pullLists($).catch(() => {})
}

/** Nobody has picked a task system yet: which apps are connected, and with Linear its projects, the one named as this
 *  workspace is first. It only finds; the pane asks (Joe, 12.31.26). */
async function look($: Api, s: Snap) {
  const apps = await connectedApps($), key = apps.join()
  if (key !== seek.last || !key) {
    seek.last = key
    seek.at = timers.ticks + (key || timers.ticks < 10 ? 1 : 10)      // none for 5 minutes: every 5 minutes
    if (key || timers.ticks < 4) return
    found = { apps, projects: [], match: null }                        // none after 2 minutes: said so, and still looking
  } else {
    const linear = apps.includes('Linear') ? await linearProjects($) : { projects: [], sure: false }
    found = { apps, projects: linear?.projects ?? [], match: linear?.sure ? await matchProject($, s.c.root, linear.projects) : null }
    if (linear) seek.done = true
    else { seek.wait = Math.min(seek.wait * 2, 40); seek.at = timers.ticks + seek.wait }      // Linear didn't answer: later
  }
  void $.ui.invalidate('ui.render')
}

/** The runner's work: prune on its first tick, then the pending count, the process status, the snapshot. */
async function runnerWork($: Api, s: Snap, now: number, firstTick: boolean) {
  if (firstTick) await step('prune', () => pruneSessions($, s.c, now))
  const fz = s.fewzhun
  let approve_n: number | null = null
  let approve_owner = 0         // how many of approve_n are owner items, answered in chat
  let approve_file = 0          // approved, not moved in yet
  let approve_checked = false   // D3: asked; with approve_n null, Fewzhun gave no usable count
  let sweep: Snapshot['sweep'] = null
  await step('pending', async () => {
    if (!fz || !fewzhunCan(fz, 'pending')) return
    approve_checked = true
    const p = await pendingCount($, fz.cli, s.c.root)
    approve_n = p?.n ?? null
    approve_owner = p?.owner ?? 0
    approve_file = p?.file ?? 0
  })
  // The suggestions of this workspace's notes, counted once for every window (approve.ts lists them for its own tab).
  let suggest_n: number | null = null
  await step('suggest', async () => { if (at(s).setup === 'ok') suggest_n = (await pullSuggestions($, s.c.root, now))?.items.length ?? null })
  await step('sweep', async () => { sweep = await sweepStatus($, s.c.root) })
  await step('snapshot', () => writeSnapshot($, s.c, { v: 1, ts: now, approve_n, approve_owner, approve_file, approve_checked, suggest_n, sweep }))
  // Unreachable until the owner's go flips LOOP_APPROVED.
  await step('loop', async () => { if (LOOP_APPROVED && fz) await $.process.run(['node', fz.cli, 'loop'], { cwd: s.c.root, timeoutMs: 60000 }) })
}

/** Starts a skill; true when it was queued. A failure toasts. */
function run($: Api, command: string, args?: string) {
  return $.command.run({ command, ...(args ? { args } : {}) }).then(() => true, () => { $.ui.toast(DID_NOT_START); return false })
}
const skill = (s: string) => `${snap?.name ?? ''}:${s}`
function closeoutOrContinue($: Api, closed: boolean) {
  // Beginner mode: the first three presses of each, per workspace, also say what the press does.
  const s = snap, n = s ? (closed ? s.seen.cont : s.seen.closeout) : 3
  if (s && s.mode === 'beginner' && n < 3) {
    $.ui.toast(closed ? BEGINNER.toastContinue : BEGINNER.toastCloseout, { timeoutMs: 8000 })
    saveSeen($, closed ? { cont: n + 1 } : { closeout: n + 1 })
  }
  if (closed) return run($, skill('session-continue'))
  void saveSession($, { closeout_pressed: true })
  return run($, skill('session-closeout'))
}
/** What the three session choices do (12.14, Joe: A plus C), in the band's Closeout row and the pane's Sessions card. */
type Choice = 'save' | 'cont' | 'catchup'
const choose = ($: Api, key: Choice) => (key === 'catchup' ? run($, skill('session-cold-takeover')) : closeoutOrContinue($, key === 'cont'))
/** The band's row (12.14, Joe: "even columns"): three equal columns of plain buttons like the band's own, each over its
 *  line; a missed session shows as Catch up's line in the warning colour. */
function bandChoices($: Api, ui: { Box: any; Text: any; Button: any }, missed: boolean, after: () => void) {
  const { Box, Text, Button } = ui
  const one = (key: Choice, sub: string, warn = false) => Box({ key: `band-${key}`, flexDirection: 'column', flexGrow: 1, flexShrink: 1, width: 0, children: [
    Button({ key: `band-${key}-btn`, label: SESSIONS[key].label, plain: true, onPress: () => { after(); void choose($, key) } }),
    // One cell in, so the line starts under the plain button's words and not under its padding.
    Box({ paddingLeft: 1, children: [Text({ ...(warn ? { color: 'warning' } : { dimColor: true }), wrap: 'wrap', children: [sub] })] }),
  ] })
  return Box({ key: 'band-choices', flexDirection: 'row', flexWrap: 'nowrap', gap: 2, children: [one('save', SESSIONS.save.sub), one('cont', SESSIONS.cont.sub),
    one('catchup', missed ? SESSIONS.catchup.subMissed : SESSIONS.catchup.sub, missed)] })
}
/** The Graph button: Fewzhun builds the page and opens the browser itself. A press while one is working does nothing,
 *  so there is never a second process. Never throws. */
async function pressGraph($: Api, cli: string, root: string) {
  if (view.graph === 'working') return
  view.graph = 'working'
  let r: GraphResult = 'failed'
  try {
    $.ui.invalidate('ui.render')
    r = await openGraph($, cli, root)
  } catch { /* failed */ }
  view.graph = r
  try { $.ui.invalidate('ui.render') } catch { /* the next refresh draws it */ }
}

/** Opens the pane; true when the open resolved. */
function open($: Api) {
  return $.ui.open({ ...PANE, focus: true }).then(() => true, () => false)
}

/** Where the Approve tab works: this workspace, this session, the Fewzhun here. */
/** The home folder and a drive root count as not set up here (R2), so nothing is listed or offered there. */
const at = (s: Snap) => ({ root: s.c.root, sid: s.c.sid, setup: unsafeSetupRoot(s.c.root, s.c.home) ? 'not-set-up' as const : s.setup, fz: s.fewzhun, name: s.name, now: s.now, file: toFile(s.snapshot) })
/** The Approve tab's lists, read when it opens and once a minute while it is open; one read at a time. */
async function pullLists($: Api) {
  const s = snap
  if (!s || timers.pulling || lists.busy) return
  timers.pulling = true
  try {
    if (at(s).setup === 'ok') await pullSuggestions($, s.c.root, s.now)
    await pullPane($, at(s))
  } finally { timers.pulling = false }
  void $.ui.invalidate('ui.render')
}
/** What waits, each count from whichever is newer: this window's own list or the runner's snapshot. */
const waitingOf = (s: Snap) => {
  const ts = s.snapshot?.ts ?? 0
  return { suggest: lists.suggest && lists.suggestAt >= ts ? lists.suggest.items.length : s.snapshot?.suggest_n ?? null,
    notes: lists.pane && !lists.pane.signed && lists.paneAt >= ts ? lists.pane.items.length : s.snapshot?.approve_n ?? null }
}

/** The task app that holds this workspace's tasks, where the pane works; null: the session notes do. */
const appOf = (s: Snap) => (at(s).setup === 'ok' ? s.tracker : null)
/** The lamps and the facts beside them, from `snap`. */
function facts(s: Snap) {
  const w = waitingOf(s), app = appOf(s)
  const k = countsOf({ app: app && { name: app.name, list: s.trackerList }, approveN: w.notes, suggestN: w.suggest, approveChecked: s.snapshot?.approve_checked === true, fewzhun: !!s.fewzhun,
    fewzhunOld: !!s.fewzhun && !fewzhunCan(s.fewzhun, 'pending'), setup: s.setup, handoff: s.handoff, record: s.record, session: s.session })
  return { k, side: s.live.length, saved: agoText(s.now, s.record.updated) }
}

/** The generated part of handoff.md, or null when there is none. */
function generated(text: string | null): string | null {
  if (text === null) return null
  const a = text.indexOf(HANDOFF_START), b = text.indexOf(HANDOFF_END)
  return a < 0 || b < a ? null : text.slice(a + HANDOFF_START.length, b).trim() || null
}

export const register: Register = on => {
  // Crockpot (keep-warm): its turn, compaction, resume and model-switch hooks; the guard runs in prompt.submit below.
  registerCrockpot(on, { here: crockHere })

  on('session.start', async ($, e, nxt) => {
    const r = await nxt(e)
    try {
      active = await isActive($)
      if (!active) return r
      await $.command.register({ name: 'workspace', description: 'Open the Workspace pane.' }).catch(() => {})
      // B15: the first read is started, not awaited; the band and pane draw their not-ready state until it lands.
      void refresh($, true).catch(() => {})
      if (!timers.started) {
        timers.started = true
        $.clock.every(30_000, () => void tick($).catch(() => {}))
      }
    } catch { /* the session goes on without the mod */ }
    return r
  })

  on('command.run', { command: 'workspace' }, async $ => {
    return { text: (await open($)) ? 'Opened the Workspace pane.' : 'Could not open the Workspace pane.' }
  })

  // The band: the lamps, Closeout (Continue once a closeout is written), Workspace and Details. Terminal and phone: one text line.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, nxt) => {
    const below = await nxt(e)
    const s = snap
    // B6: no band in a folder that is not set up, as in a foreign one; the pane keeps its Setup line and button.
    if (e.props.hasSurvey || !active || !s || s.setup === 'foreign' || s.setup === 'not-set-up') return below
    // R2: no band in the home folder or a drive root, whatever the layout, so Upgrade is never offered there.
    if (unsafeSetupRoot(s.c.root, s.c.home)) return below
    const { Box, Text, Button } = $.ui.resolve(e)
    const desk = e.surface === 'desktop'
    // 12.12 resize rule (ponytail): the lead (lamps or message) may shrink, down to about 180 px on desktop; the buttons
    // never shrink and stay pinned right; below that floor the button group wraps to its own line, still right-aligned.
    // 12.14: Box widths count cells, not px (the old `minWidth: 180` was 180 cells, wider than any window, so the buttons
    // always wrapped). The lamps Box gets the drawing's own width in cells, so lamps and buttons share one line.
    // ponytail: COL_PX is a guess at Desktop's cell width; measure on screen if the lamps look cut or padded.
    const COL_PX = 8
    const bandRow = (lead: unknown, leadKey: string, buttons: unknown[], leadPx = 0) => Box({ key: 'wse-band', flexDirection: 'row', flexWrap: 'wrap', columnGap: 2, rowGap: 0, alignItems: 'center', children: [
      Box({ key: leadKey, flexShrink: 1, ...(desk && leadPx ? { width: Math.ceil(leadPx / COL_PX), minWidth: Math.min(Math.ceil(leadPx / COL_PX), Math.ceil(180 / COL_PX)) } : {}), children: [lead] as never }),
      Box({ key: 'buttons', flexDirection: 'row', flexGrow: 1, flexShrink: 0, justifyContent: 'flex-end', alignItems: 'center', gap: 2, children: buttons as never }),
    ] })
    if (s.setup === 'old-layout') {
      const row = bandRow(Text({ dimColor: true, wrap: 'wrap', children: ['This workspace needs a quick upgrade.'] }), 'message', [
        Button({ key: 'band-setup', plain: true, label: 'Upgrade', onPress: () => void run($, skill('workspace-super-setup')) }),
        Button({ key: 'band-open', plain: true, label: 'Workspace', hotkey: 'w', onPress: () => void open($) }),
      ])
      // 12.12: the same rounded box as the full band.
      const framed = Box({ key: 'wse-frame', flexDirection: 'column', borderStyle: 'round', borderColor: 'claude', paddingX: 1, children: [row] })
      return Box({ flexDirection: 'column', children: [framed, below] })
    }
    const { k, side, saved } = facts(s)
    // Beginner mode draws the same lamps with plain labels, plus ?, a Next row and its help lines.
    const beg = s.mode === 'beginner', B = BEGINNER
    // B3: no approve lamp while its count is unknown; D2: the same for the tasks lamp.
    // Crockpot: its lamp comes after the others the whole time it is on (Joe 12.22); off, the band is as before.
    const cv = crockView(beg)
    // No Fewzhun and nothing suggested: no approve lamp, so the band stays as slim as it was.
    const kb = !s.fewzhun && k.approve === 0 ? { ...k, approve: null } : k
    const lamps = desk ? lampsSlim(kb, beg ? B.lamps : undefined, cv.show ? { tone: cv.tone, short: cv.short, alt: `${cv.lead}${cv.rest}.` } : undefined) : null
    const lead = desk && lamps
      ? $.ui.resolve(e).Svg(lamps)
      : Text({ children: [
          ...(kb.approve === null ? [] : [Text({ color: kb.approve ? 'claude' : 'success', children: ['●'] }), beg ? ` ${kb.approve} ${B.lamps.approve} · ` : ` ${kb.approve} to approve · `]),
          ...(k.tasks === null ? [] : [Text({ ...(k.tasks ? {} : { color: 'success' }), children: ['●'] }),
            ` ${tasksN(k)} ${beg ? (k.tasks === 1 ? B.lamps.task : B.lamps.tasks) : k.tasks === 1 ? 'task' : 'tasks'} · `]),
          Text({ color: k.close ? 'warning' : 'success', children: ['●'] }), beg ? ` ${k.close} ${B.lamps.close} ` : ` ${k.close} to close out `,
        ] })
    const leadAll = !cv.show || desk ? lead
      : Box({ key: 'lamps-crock', flexDirection: 'row', children: [lead, Text({ children: [
          Text({ ...(cv.tone === 'on' ? { color: 'claude' } : cv.tone === 'stopped' ? { color: 'warning' } : { dimColor: true }), children: ['●'] }),
          ` ${cv.lead}${cv.rest} `] })] as never })
    // One slim row of plain buttons; Details opens a short strip under it, Minimize closes it.
    const details = s.session.details
    const missed = !!notClosedOut(s.others, s.live, s.now)
    // 12.14 (Joe, option A): Closeout opens the row of session choices under the band; a pick closes it again.
    const toggleClose = (open: boolean) => { view.closeOpen = open; void $.ui.invalidate('ui.render') }
    const row = bandRow(leadAll, 'lamps', [
      Button({ key: 'band-closeout', plain: true, label: view.closeOpen ? 'Closeout ▴' : 'Closeout', hotkey: 'c', onPress: () => toggleClose(!view.closeOpen) }),
      ...(beg ? [Button({ key: 'band-help', plain: true, label: view.bandHelp ? B.helpClose : B.helpOpen, onPress: () => {
        view.bandHelp = !view.bandHelp
        void $.ui.invalidate('ui.render')
      } })] : []),
      Button({ key: 'band-details', plain: true, label: details ? 'Minimize' : 'Details', onPress: () => void saveSession($, { details: !details }) }),
      // Last, with the same gap as the others (Joe's look, round 6; it was set apart 12.22): by his screenshot the extra gap also pushed the
      // buttons onto a second line beside four lamps.
      Button({ key: 'band-open', plain: true, label: 'Workspace', hotkey: 'w', onPress: () => void open($) }),
    ], lamps?.width ?? 0)
    // The hairline above the columns, as the Details strip draws its own (desktop only; a Box has no one-sided border).
    const hair = desk ? [$.ui.resolve(e).Svg({ source: '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="2" viewBox="0 0 720 2" preserveAspectRatio="none"><line x1="0" y1="1" x2="720" y2="1" stroke="#F3F2EF" stroke-opacity=".14"/></svg>', alt: '' })] : []
    const choices = view.closeOpen ? [Box({ key: 'band-close-row', flexDirection: 'column', children: [...hair,
      bandChoices($, { Box, Text, Button }, missed, () => toggleClose(false))] })] : []
    const foot = footOf(k)
    const strip = !details ? [] : desk
      ? [$.ui.resolve(e).Svg(detailStrip(k, side, saved))]
      : [Text({ dimColor: true, wrap: 'wrap', children: [`${STEPS[k.step]} · ${side} side running · saved ${saved}`] }),
         Text({ color: foot.tone, wrap: 'wrap', children: [foot.text] })]
    // 12.12: the band sits in its own rounded box (ARREX pattern), so it reads apart from the bands around it.
    const help = !beg ? [] : [
      Text({ dimColor: true, wrap: 'wrap', children: [nextHint({ missed, approve: k.approve,
        closed: k.closed, prompts: s.session.prompts, tasks: k.tasks, more: k.more })] }),
      ...(view.bandHelp ? B.help(k.app).map(t => Text({ wrap: 'wrap', children: [t] })) : []),
    ]
    const framed = Box({ key: 'wse-frame', flexDirection: 'column', gap: (details || view.closeOpen) && desk ? 1 : 0, borderStyle: 'round', borderColor: 'claude', paddingX: 1,
      children: [row, ...choices, ...help, ...strip] })
    return Box({ flexDirection: 'column', children: [framed, below] })
  })

  on('ui.render', { component: 'Pane', requestId: 'wse-workspace' }, async ($, e) => {
    const { Box, Text, Button, Markdown } = $.ui.resolve(e)
    const s = snap
    if (!s) return Text({ dimColor: true, children: ['Loading...'] })
    const Svg = e.surface === 'desktop' ? $.ui.resolve(e).Svg : null
    const redraw = () => $.ui.invalidate('ui.render')
    const { k, side, saved } = facts(s)
    const card = { borderStyle: 'round', borderColor: 'subtle', paddingX: 1 } as const
    const head = (label: string) => (Svg ? steadySvg(Box, Svg, `head-${label}`, eyebrow(label), 400, 16) : Text({ bold: true, children: [label.toUpperCase()] }))
    const section = (key: string, label: string, children: unknown[]) => Box({ key, flexDirection: 'column', ...card, children: [head(label), ...children] as never })
    const row = (children: unknown[]) => Box({ flexDirection: 'row', flexWrap: 'wrap', gap: 1, children: children as never })
    const pair = (label: string, value: string) => Box({ flexDirection: 'row', justifyContent: 'space-between', children: [Text({ dimColor: true, children: [label] }), Text({ children: [value] })] })
    // An on/off setting: a drawn switch on desktop, "Name: on" elsewhere. The label names it either way.
    const toggle = (key: string, name: string, isOn: boolean, press: () => unknown) => Button({ key, label: `${name}: ${isOn ? 'on' : 'off'}`, plain: true, onPress: () => void press(),
      ...(Svg ? { children: [Box({ flexDirection: 'row', alignItems: 'center', gap: 1, children: [
        Box({ height: TOGGLE.height / ROW_PX, width: 5, overflow: 'hidden', flexShrink: 0, children: [Svg({ ...toggleArt(isOn), ...TOGGLE })] }),
        Text({ bold: true, children: [name] })] })] as never } : {}) })
    const dim = (t: string) => Text({ dimColor: true, wrap: 'wrap', children: [t] })
    const foot = footOf(k)
    const fz = s.fewzhun
    const approveN = waitingOf(s).notes
    const items = openItems(s.handoff), cfg = appOf(s)
    const unsafe = unsafeSetupRoot(s.c.root, s.c.home)
    const setupButton = () => Button({ key: 'ws-setup', label: s.setup === 'old-layout' ? 'Upgrade' : 'Set up', onPress: () => void run($, skill('workspace-super-setup')) })

    // ---- The cards: one wide session card, then To approve and Tasks open side by side.
    const top = Svg
      ? [steadySvg(Box, Svg, 'card-session', sessionCard(k, side, saved), 400, 136), steadySvg(Box, Svg, 'card-pair', pairCards(k), 400, 100)]
      : [
          Box({ key: 'c1', flexDirection: 'column', ...card, children: [
            Text({ bold: true, children: [`This session: ${plural(k.close, 'note', 'notes')} to close out`] }),
            Text({ children: [`Side sessions: ${side} running`] }),
            Text({ children: STEPS.flatMap((st, i) => [
              ...(i ? [Text({ dimColor: true, children: [' › '] })] : []),
              Text({ ...(i < k.step ? { color: 'success' } : i === k.step ? { color: 'claude', bold: true } : { dimColor: true }), children: [st] }),
            ]) }),
            Text({ color: foot.tone, children: [foot.text] }),
          ] }),
          Box({ key: 'c2', flexDirection: 'column', ...card, children: [Text({ children: [`To approve: ${k.approve ?? '?'} waiting · ${approveSub(k)}`] })] }),
          Box({ key: 'c3', flexDirection: 'column', ...card, children: [Text({ children: [`Tasks open: ${tasksN(k)} ${k.tasks === 1 ? 'task' : 'tasks'} · ${tasksSub(k)}`] })] }),
        ]

    // ---- The tab row: Buttons, the active one primary. C4: the number on Approve is what waits: the suggestions,
    // plus the notes of a Fewzhun that reports pending counts.
    const notesN = fz && fewzhunCan(fz, 'pending') && typeof approveN === 'number' && Number.isFinite(approveN) ? approveN : 0
    const tabN = notesN + (waitingOf(s).suggest ?? 0) || null
    // Beginner mode: Approve only while something waits, Fewzhun and Health only after Show more; a tab no longer
    // offered falls back to Workspace.
    const beg = s.mode === 'beginner', B = BEGINNER
    const tabs = !beg ? TABS : TABS.filter(t => (t === 'Approve' ? tabN !== null || at(s).file > 0 : t === 'Fewzhun' || t === 'Health' ? s.session.more : true))
    if (!tabs.includes(view.tab)) view.tab = 'Workspace'
    // E4: a session counts once, at its first beginner pane draw; the glossary lines show in a workspace's first three.
    if (beg && view.intro.sid !== s.c.sid) {
      view.intro = { sid: s.c.sid, show: s.seen.intro < 3 }
      saveSeen($, { intro: s.seen.intro + 1 })
    }
    const firstUse = (key: keyof typeof GLOSSARY) => (beg && view.intro.show ? [dim(GLOSSARY[key].plain)] : [])
    // E2: the tour, one card above the tabs, until Got it or Skip.
    const endTour = () => { saveSeen($, { tour: true }); view.tourStep = 0; redraw() }
    const last = view.tourStep >= B.tour.length - 1
    const tour = !beg || s.seen.tour ? [] : [Box({ key: 'tour', flexDirection: 'column', ...card, children: [
      ...(B.tour[view.tourStep] ?? []).map(t => Text({ wrap: 'wrap', children: [t] })),
      row([
        Button({ key: 'tour-next', label: last ? B.tourDone : B.tourNext, variant: 'primary', onPress: () => {
          if (last) endTour()
          else { view.tourStep += 1; redraw() }
        } }),
        Button({ key: 'tour-skip', label: B.tourSkip, onPress: endTour }),
      ]),
    ] })]
    const tabRow = Box({ key: 'tabs', flexDirection: 'row', flexWrap: 'wrap', gap: 1, children: tabs.map(t =>
      Button({ key: `tab-${t}`, label: t === 'Approve' && tabN !== null ? `Approve ${tabN}` : t, variant: view.tab === t ? 'primary' : 'secondary', onPress: () => {
        view.tab = t
        tasks.last = null
        graphBackToIdle()
        if (t === 'Approve') { lists.done = null; void pullLists($).catch(() => {}) }
        redraw()
      } })) })

    // B1: an old layout or no generated handoff shows one line in place of the list, never "nothing open".
    const listLine = tasksLine(s.setup, s.handoff)
    // Which one system holds the tasks: an app (`cfg`), else the session notes. Nobody picked yet: the question, on top
    // of the two tabs that show tasks, once the tour is out of the way.
    // Buttons only where the notes can take a tick: a set-up workspace, not the home folder or a drive root.
    const tasksAt = at(s).setup !== 'ok' ? null : { root: s.c.root, sid: s.c.sid, open: s.handoff.items.length, reread: () => refresh($),
      worked: async () => { if (snap) await saveSession($, { prompts: snap.session.prompts + 1, last_prompt_ts: await $.clock.now() }) } }
    const app = { c: s.c, cfg, list: s.trackerList, found, ask: (args: string) => run($, skill('task-tracker'), args) }
    const kit = { row, dim, card, redraw, beginner: beg }
    const where = tasksAt && !cfg && !s.noApp && !tour.length ? [whereCard($, { Box, Text, Button }, kit, tasksAt, app)] : []
    const body = (): unknown[] => {
      if (view.tab === 'Workspace') {
        const gen = generated(s.handoffText)
        const shown = gen === null ? null : clip(gen, 20000)
        return [
          ...where,
          // 12.14 (Joe, option C), slimmed 12.30: one Sessions card, the band's three choices side by side over one line,
          // which turns into the missed-session line, with Catch up as the primary button, while one was left open.
          ...(() => {
            const missed = !!notClosedOut(s.others, s.live, s.now)
            return [section('sessions', SESSIONS.title, [
              row((['save', 'cont', 'catchup'] as const).map(key => Button({ key: `ws-${key}-btn`, label: SESSIONS.pane[key],
                ...(missed && key === 'catchup' ? { variant: 'primary' as const } : {}), onPress: () => void choose($, key) }))),
              missed ? Text({ color: 'warning', wrap: 'wrap', children: [SESSIONS.missed] }) : dim(SESSIONS.pane.line),
            ])]
          })(),
          section('ws', s.c.root.replace(/\/+$/, '').split('/').pop() || s.c.root, [
            pair('This session', s.record.title ?? s.c.sid.slice(0, 8)),
            ...firstUse('session'),
            pair('Side sessions', `${side} running`),
            ...firstUse('side'),
            pair('Last saved', saved),
            // R2: no button in a foreign folder, the home folder or a drive root.
            pair('Setup', s.setup === 'ok' ? 'Set up' : s.setup === 'foreign' ? 'Managed by another system' : unsafe ? 'Not a workspace folder'
              : s.setup === 'old-layout' ? 'Needs a quick upgrade' : 'Not set up yet'),
            ...(s.setup === 'ok' || s.setup === 'foreign' || unsafe ? [] : [row([setupButton()])]),
          ]),
          // 12.30 (Joe: "Handoff is just floating"): the handoff is this same list, whole, so its button closes the card.
          // With a task app the list is the app's; the handoff would be a second one, so it isn't offered here.
          cfg ? section('next', 'Next up', [
            ...(s.trackerList?.items ?? []).slice(0, 5).map((x, i) => Text({ wrap: 'wrap', children: [`${i + 1}. ${x.title}`] })),
            dim(!s.trackerList ? TRACKER.unread(cfg.name) : s.trackerList.items.length ? TRACKER.from(cfg.name, agoText(s.now, s.trackerList.readAt)) : TRACKER.none),
          ]) : section('next', 'Next up', [
            ...(listLine ? [dim(listLine)] : items.length ? items.slice(0, 5).map((x, i) => Text({ wrap: 'wrap', children: [`${i + 1}. ${x.text}`] })) : [dim('Nothing open.')]),
            ...firstUse('handoff'),
            row([Button({ key: 'handoff', label: view.handoffOpen ? 'Hide handoff' : 'Open handoff', onPress: () => { view.handoffOpen = !view.handoffOpen; redraw() } })]),
            ...(view.handoffOpen ? [shown === null ? dim('No handoff yet.') : Markdown ? Markdown({ key: 'handoff-text', text: shown }) : Text({ wrap: 'wrap', children: [shown] })] : []),
          ]),
        ]
      }
      if (view.tab === 'Tasks') {
        const more = items.length - 5
        // Joe, 12.31.26: "we should have one or the other". The app's tasks, or the session notes', never both.
        if (tasksAt && cfg) return [section('tracker', TRACKER.title(cfg.name, s.trackerList?.total ?? null, s.trackerList?.more),
          trackerBody($, { Box, Text, Button }, { ...kit, ago: t => agoText(s.now, t) }, tasksAt, app, cfg))]
        return [
          ...where,
          section('tasks', k.tasks === null ? 'Tasks open' : `Tasks open · ${k.tasks}`, [
            ...(listLine ? [dim(listLine)] : tasksBody($, { Box, Text, Button }, kit, tasksAt, items)),
            ...(listLine || items.length ? [] : [dim('No open tasks.')]),
            ...(!listLine && more > 0 ? [dim(`${more} more in the handoff`)] : []),
            ...(tasksAt && s.noApp ? [notesFoot($, { Box, Text, Button }, kit, app)] : []),
          ]),
        ]
      }
      if (view.tab === 'Approve') {
        const n = typeof approveN === 'number' && Number.isFinite(approveN) ? approveN : null
        // Owner items (a setting, an import, a build) are in the count but answered in chat; said only with a known count.
        const owner = n === null ? 0 : s.snapshot?.approve_owner ?? 0
        const ownerLine = owner > 0 ? [`${owner === 1 ? '1 of these is' : `${owner} of these are`} answered in chat, not here: a setting, an import or a build. Ask Claude what is waiting for your approval.`] : []
        // R1: Fewzhun's cards and buttons from 0.2.5 on (its S18 fixes); before that one line, and an unknown count says
        // nothing about waiting.
        const chatLines = fewzhunCan(fz, 'pane') ? null
          : [`For now, you approve Fewzhun notes in the chat.${n === null ? '' : n > 0 ? ` ${n} waiting.` : ' Nothing waiting.'}`, ...ownerLine]
        return approveBody($, { Box, Text, Button }, { section, row, dim, card, redraw, beginner: beg }, at(s), chatLines)
      }
      if (view.tab === 'Fewzhun') {
        if (!fz) return [section('fewzhun', 'Fewzhun', [dim(NO_FEWZHUN)])]
        const brainRow = row(BRAIN_TABS.map(b => Button({ key: `brain-${b}`, label: b, variant: view.brain === b ? 'primary' : 'secondary', onPress: () => { view.brain = b; graphBackToIdle(); redraw() } })))
        // B2: no drawing and no graph file read; Graph's button has Fewzhun build the full page and open the browser.
        const graph = !fewzhunCan(fz, 'graph') ? [dim(GRAPH_UPDATE)] : [
          Button({ key: 'graph-open', label: view.graph === 'working' ? 'Opening...' : 'Open the full graph', onPress: () => void pressGraph($, fz.cli, s.c.root) }),
          dim(GRAPH_LINES[view.graph]),
        ]
        return [brainRow, section(`brain-${view.brain}`, view.brain, view.brain === 'Graph' ? graph : [dim('Coming with a Fewzhun update.')])]
      }
      if (view.tab === 'Health') return [section('health', 'Health', healthRows({ handoff: s.handoff, summaries: s.summaries, runner: s.runner,
        lease: s.lease, sid: s.c.sid, nowMs: s.now, sweep: s.snapshot?.sweep ?? null, fewzhun: fz, vocab: vocabTerms(s.vocab).length > 0,
        setup: s.setup })
        .map(h => Text({ wrap: 'wrap', children: [`${h.what}  `, Text({ ...(h.tone === 'plain' ? {} : { color: h.tone }), bold: true, children: [h.word] }),
          ...(h.more ? [Text({ dimColor: true, children: [` · ${h.more}`] })] : [])] })))]
      // Settings. Mode, both modes: one press changes the setting (Joe, 12.22: it re-asked and needed a typed Y). Only where
      // setup is offered: a set-up or old layout, not the home folder or a drive root.
      // Pass 12b: the line and button tell the setting (`asked`); an old layout with beginner set still draws standard.
      // Pass 12c: only with a workspace.yml; an old layout with Checkpoint.md alone has no setting for the skill to change.
      const setBeg = s.asked === 'beginner'
      return [
        ...((s.setup === 'ok' || s.setup === 'old-layout') && !unsafe && s.hasYml ? [section('mode', MODE.title, [
          Text({ wrap: 'wrap', children: [!setBeg ? MODE.standardOn : beg ? B.modeOn : B.modeOnOld] }),
          row([Button({ key: 'mode-toggle', label: setBeg ? B.toStandard : MODE.toBeginner, onPress: () => {
            const to: Mode = setBeg ? 'standard' : 'beginner'
            void writeMode($, s.c.root, to).then(ok => { $.ui.toast(ok ? MODE.now[to] : MODE.failed); return ok ? refresh($) : undefined }).catch(() => {})
          } })]),
        ])] : []),
        ...(!beg ? [] : [
          section('more-tabs', B.moreTitle, [
            dim(B.moreLine),
            row([Button({ key: 'more-toggle', label: s.session.more ? B.moreHide : B.moreShow, onPress: () => void saveSession($, { more: !s.session.more }) })]),
          ]),
          section('words', B.wordsTitle, [
            row([Button({ key: 'words-toggle', label: view.words ? B.wordsHide : B.wordsShow, onPress: () => { view.words = !view.words; redraw() } })]),
            ...(!view.words ? [] : Object.values(GLOSSARY).map((g, i) => Box({ key: `word-${i}`, flexDirection: 'column', children: [
              Text({ bold: true, wrap: 'wrap', children: [g.term] }), Text({ wrap: 'wrap', children: [g.plain] }), dim(g.picture)] }))),
          ]),
        ]),
        // Crockpot, for every session on this computer (Joe 12.22 and 12.23). Only where it works.
        ...(!crockHere() ? [] : [(() => {
          const cw = beg ? CROCKPOT.beginner : CROCKPOT.standard, cv = crockView(beg), c = crockSettings
          return section('crockpot', CROCKPOT.settingsTitle, [
            row([toggle('crockpot-toggle', CROCKPOT.name, c.on, () => saveSettings($, { on: !c.on }))]),
            Text({ wrap: 'wrap', children: [c.on ? cw.settingsOn : cw.settingsOff] }),
            ...(!c.on ? [] : [
              row([toggle('crockpot-smart', cw.smart, c.smart, () => saveSettings($, { smart: !c.smart }))]),
              dim(c.smart ? cw.smartOn : cw.smartOff),
              row(HOURS.map(h => Button({ key: `crockpot-hours-${h}`, label: cw.hour(h), variant: c.hours === h ? 'primary' : 'secondary', onPress: () => void saveSettings($, { hours: h }) }))),
              dim(cw.hours(c.hours)),
              // Here and not on the band, whose buttons must fit beside the lamps (Joe's look, 12.23).
              ...(cv.warmingHere ? [row([Button({ key: 'crockpot-stop', label: cw.stopButton, onPress: () => void stopHere($).catch(() => {}) })])] : []),
              ...(cv.reason ? [dim(cw.stoppedHere(cv.reason))] : cv.tone === 'idle' ? [dim(`${cv.lead}${cv.rest}.`)] : []),
              dim(cw.note),
            ]),
          ])
        })()]),
        section('band-details', 'Band details', [
          row([toggle('details-toggle', 'Details', s.session.details, () => saveSession($, { details: !s.session.details }))]),
        ]),
        section('help', 'How it works', [
          Button({ key: 'help-toggle', label: view.help ? 'Hide' : 'Show', onPress: () => { view.help = !view.help; redraw() } }),
          ...(view.help ? HELP.map(x => Text({ wrap: 'wrap', children: [x] })) : []),
        ]),
      ]
    }

    return Box({ flexDirection: 'column', gap: 1, children: [...top, ...tour, tabRow, ...body()] as never })
  })

  // On a typed prompt (composer or bridge): the records line when it asks about earlier work, and a pointer to Fewzhun
  // for the terms it names for the first time this session. Never more than 1,000 characters in all; anything else goes on untouched.
  on('prompt.submit', async ($, e, nxt) => {
    // Crockpot's cold-send guard, before anything is counted: a dropped prompt is not work.
    const cold = await crockGuard($, e as { text?: unknown; origin?: { kind?: string } })
    if (cold) return cold
    // R8: a typed work prompt that comes before the first read landed adds nothing, and is counted once the read lands.
    if (active && !snap && isWork((e as { origin?: { kind?: string } }).origin?.kind, e.text)) {
      const r = await nxt(e)
      try {
        if (!r.drop) {
          const now = await $.clock.now(), s = snap as Snap | null   // the first read may have landed meanwhile
          if (!s) { early.n += 1; early.ts = now }
          else if (s.setup !== 'foreign') void saveSession($, { prompts: s.session.prompts + 1, last_prompt_ts: now })
        }
      } catch { /* the prompt went on */ }
      return r
    }
    let out = e
    let mark: string[] | null = null
    try {
      const s = snap
      const kind = (e as { origin?: { kind?: string } }).origin?.kind
      // D4: a foreign workspace (like below the gate) writes nothing: no bump, no marks.
      if (!active || !s || !isWork(kind, e.text) || s.setup === 'foreign') return nxt(e)
      const plan = promptPlan({ kind, text: e.text, setup: s.setup, fewzhun: s.fewzhun, vocab: s.vocab, session: s.session })
      mark = plan.mark
      // B10 + C6: one 1,000-character cap: the records line, then the pointer.
      const blocks = fitBlocks({ records: plan.records, mayKnow: plan.mayKnow })
      if (blocks.length) out = { ...e, context: [...(e.context ?? []), ...blocks] }
    } catch { out = e }
    const r = await nxt(out)
    // B12: the prompt count, its time (B4) and the marks are saved only once the prompt entered (no drop).
    try {
      if (mark && !r.drop && snap) {
        const now = await $.clock.now(), shown = snap.session.shown_terms
        void saveSession($, { prompts: snap.session.prompts + 1, last_prompt_ts: now, shown_terms: [...shown, ...mark.filter(t => !shown.includes(t))] })
      }
    } catch { /* the prompt went on; the count waits for the next one */ }
    return r
  }).catch(($, e, nxt) => nxt(e))
}
