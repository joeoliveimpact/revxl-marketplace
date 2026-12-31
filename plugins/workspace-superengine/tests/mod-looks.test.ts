import { test, expect } from 'claude-code/testing'
import { LEASE_PATH, ROOT, SET_UP, SNAP_PATH, SURFACES, T0, band, fewzhun, handoff, item, label, pane, record, snapshot, start, typed, world } from './mod-world'
import type { Surface } from './mod-world'
import { detailStrip } from '../hooks/mod/lib'
import { SESSIONS } from '../hooks/mod/words'
import type { Counts } from '../hooks/mod/lib'

// The 49 locked look tests (wse-looks-locked-12.12.26/tests/looks.test.ts), carried over to real data: each state is
// seeded as files the mod reads (the handoff, the snapshot, session records) instead of the preview's sample buttons.
// Every tab in every state must draw on every surface: one refused element blanks the whole pane.
// `ui.drawn()` rejects with the refusal when the surface could not draw the tree, so every step awaits it.

const TABS = ['Workspace', 'Tasks', 'Approve', 'Fewzhun', 'Health', 'Settings']
const MINE = `${ROOT}/sessions/2026-12-11-a1b2c3d4.md`
const OTHER = `${ROOT}/sessions/2026-12-10-e5f6a7b8.md`
const GRAPH_IDLE = 'Opens a map of your whole brain in the browser on your computer. A big one can take a little while.'

type Seed = { approve: number; tasks: number; prompts?: number; closed?: boolean; missed?: boolean }
const SEEDS: Record<string, Seed> = {
  fresh: { approve: 0, tasks: 5 },
  clear: { approve: 0, tasks: 0 },
  mid: { approve: 3, tasks: 5, prompts: 1 },
  busy: { approve: 12, tasks: 14, prompts: 3 },
  after: { approve: 3, tasks: 5, closed: true },
  missed: { approve: 3, tasks: 5, missed: true },
}
/** Prompts only go up in a session, so the states are seeded in this order. */
const ORDER = ['fresh', 'clear', 'mid', 'busy', 'after', 'missed']

/** A set-up workspace with Fewzhun 0.2.2; another live window holds the lease, so this one never rewrites the snapshot. */
function looks(on: any) {
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'),
    [LEASE_PATH]: JSON.stringify({ owner: 'z9z9z9z9-other', expires: T0 + 864e6 }) } })
  let prompts = 0
  const seed = async ($: any, name: string) => {
    const s = SEEDS[name]!
    w.files[`${ROOT}/handoff.md`] = handoff(Array.from({ length: s.tasks }, (_, i) => item(i + 1, i === 0 ? 'P0' : 'P1')))
    Object.assign(w.files, snapshot(s.approve))
    // B4: a closeout is written now, after every prompt so far; B8: the missed session was last updated days ago.
    if (s.closed) w.files[MINE] = record('closed', 'Main work', new Date(clock.now()).toISOString()); else delete w.files[MINE]
    if (s.missed) w.files[OTHER] = record('in-progress', 'Side job', '2026-12-09T10:00:00Z'); else delete w.files[OTHER]
    for (; prompts < (s.prompts ?? 0); prompts++) await typed($, 'go on')
    // R6: the other summaries are read again only every 10th tick, so the missed state waits for one.
    await clock.advance(s.missed ? 10 * 30_000 : 30_000)
  }
  return { w, clock, seed }
}
const engine = async ($: any, on: any) => {
  const l = looks(on)
  await start($, l.clock)
  return l
}
async function drawn(ui: any, surface: Surface) {
  expect(await ui.drawn()).toBeTruthy()
  const svgs = await ui.findAll({ type: 'Svg' })
  if (surface === 'desktop') for (const s of svgs) expect(String(s.props.source).length).toBeLessThan(131072)
  else expect(svgs.length).toBe(0)
}

for (const surface of SURFACES) {
  for (const tab of TABS)
    test(`${surface} pane draws: ${tab}, every seeded state`, async ($, on) => {
      const { seed } = await engine($, on)
      const ui = await pane($, surface)
      await ui.press({ key: `tab-${tab}` })
      for (const s of ORDER) {
        await seed($, s)
        await drawn(ui, surface)
        expect((await ui.findAll({})).length).toBeGreaterThan(8)
        expect((await ui.find({ type: 'Button', key: `tab-${tab}` }))?.props.variant).toBe('primary')
      }
      await ui.unmount()
    })

  // Pane scroll rule: every pane Svg has a fixed width and height and sits alone in a Box of ceil(h / 20) rows.
  if (surface === 'desktop')
    test('desktop pane: every Svg is held in a Box of rows (scroll rule)', async ($, on) => {
      const { seed } = await engine($, on)
      const ui = await pane($, surface)
      for (const tab of TABS) {
        await ui.press({ key: `tab-${tab}` })
        await seed($, 'busy')
        await drawn(ui, surface)
        // the drawn switches in Settings have their own size and Box: mod-crockpot K13a
        const svgs = (await ui.findAll({ type: 'Svg' })).filter((x: any) => !/^(on|off)$/.test(x.props.alt))
        const holds = (await ui.findAll({ type: 'Box' })).filter((b: any) => String(b.key).endsWith('-hold'))
        expect(svgs.length).toBeGreaterThan(0)
        expect(holds.length).toBe(svgs.length)
        for (const [i, s] of svgs.entries()) {
          expect(s.props.width).toBe(340)
          expect(typeof s.props.height).toBe('number')
          expect(holds[i]!.props.height).toBe(Math.ceil(Number(s.props.height) / 20))
          expect(holds[i]!.props.overflow).toBe('hidden')
        }
      }
      await ui.unmount()
    })

  test(`${surface} pane: Fewzhun sub-tabs`, async ($, on) => {
    await engine($, on)
    const ui = await pane($, surface)
    await ui.press({ key: 'tab-Fewzhun' })
    for (const [b, line] of [['Feed', /^Coming with a Fewzhun update\.$/], ['Audit', /^Coming with a Fewzhun update\.$/], ['Graph', /^Opens a map of your whole brain in the browser on your computer\. A big one can take a little while\.$/],
      ['Memory', /^Coming with a Fewzhun update\.$/]] as const) {
      await ui.press({ key: `brain-${b}` })
      await drawn(ui, surface)
      expect(await ui.find({ type: 'Text', text: line })).toBeTruthy()
      expect((await ui.find({ type: 'Button', key: `brain-${b}` }))?.props.variant).toBe('primary')
    }
    await ui.unmount()
  })

  test(`${surface} pane: Settings, How it works shown and hidden, Band details picks`, async ($, on) => {
    await engine($, on)
    const ui = await pane($, surface)
    await ui.press({ key: 'tab-Settings' })
    if ((await label(ui, 'help-toggle')) === 'Hide') await ui.press({ key: 'help-toggle' })
    await drawn(ui, surface)
    expect(await ui.find({ type: 'Text', text: /A lamp turns green at zero/ })).toBeFalsy()
    await ui.press({ key: 'help-toggle' })
    await drawn(ui, surface)
    // C5: true with two lamps or three
    expect(await ui.find({ type: 'Text', text: 'The lamps count what needs you: things to approve, open tasks and work to close out. A lamp turns green at zero.' })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /three lamps/ })).toBeFalsy()
    for (const t of [/A lamp turns green at zero/, /short handoff/, /Continue starts the next session/])
      expect(await ui.find({ type: 'Text', text: t })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /^Graph look/ })).toBeFalsy()
    for (const gone of [/one-press sweep/, /until you press Approve/]) expect(await ui.find({ type: 'Text', text: gone })).toBeFalsy()
    expect(await label(ui, 'help-toggle')).toBe('Hide')
    await ui.press({ key: 'help-toggle' })
    await drawn(ui, surface)
    expect(await ui.find({ type: 'Text', text: /A lamp turns green at zero/ })).toBeFalsy()
    expect(await ui.find({ type: 'Button', key: 'style-rows' })).toBeFalsy()
    for (const want of ['Details: on', 'Details: off']) {
      await ui.press({ key: 'details-toggle' })
      await drawn(ui, surface)
      expect(await label(ui, 'details-toggle')).toBe(want)
    }
    await ui.unmount()
  })

  test(`${surface} pane: Settings has no Graph look section and still has Band details`, async ($, on) => {
    await engine($, on)
    const ui = await pane($, surface)
    await ui.press({ key: 'tab-Settings' })
    await drawn(ui, surface)
    expect(await ui.find({ key: 'graph-look' })).toBeFalsy()
    expect(await ui.find({ key: 'band-details' })).toBeTruthy()
    if (surface === 'desktop') {
      const heads = (await ui.findAll({ type: 'Svg' })).map((s: any) => String(s.props.alt))
      expect(heads).toContain('Band details')
      expect(heads).not.toContain('Graph look')
    } else {
      expect(await ui.find({ type: 'Text', text: 'BAND DETAILS' })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: 'GRAPH LOOK' })).toBeFalsy()
    }
    expect(await ui.find({ type: 'Button', key: 'details-toggle' })).toBeTruthy()
    expect((await ui.findAll({ type: 'Button' })).filter((b: any) => String(b.key).startsWith('graph-'))).toHaveLength(0)
    expect(await ui.find({ type: 'Text', text: /graph/i })).toBeFalsy()
    await ui.unmount()
  })

  test(`${surface} pane: the Sessions card (Close out, Continue, Catch up on one line), handoff in Next up, Tasks and Approve`, async ($, on) => {
    const { w, seed } = await engine($, on)
    const ui = await pane($, surface)
    await seed($, 'mid')
    await ui.press({ key: 'tab-Workspace' })
    expect(await ui.find({ key: 'sessions' })).toBeTruthy()
    if (surface !== 'desktop') expect(await ui.find({ type: 'Text', text: 'SESSIONS' })).toBeTruthy()
    // 12.30 (Joe: "fat and clunky"): one row of three short buttons and one line, nothing else in the card
    const shape = async () => (await ui.find({ key: 'sessions' })).children.slice(1).map((n: any) => (n.type === 'Box' ? n.children.map((b: any) => b.props.label) : n.type))
    expect(await shape()).toEqual([['Close out', 'Continue', 'Catch up'], 'Text'])
    expect((await ui.find({ type: 'Text', text: SESSIONS.pane.line }))?.props.dimColor).toBe(true)
    expect(await ui.find({ type: 'Text', text: SESSIONS.missed })).toBeFalsy()
    expect((await ui.find({ type: 'Button', key: 'ws-catchup-btn' }))?.props.variant).not.toBe('primary')
    await ui.press({ key: 'ws-save-btn' })
    await drawn(ui, surface)
    expect(w.ran.at(-1)).toBe('workspace-superengine:session-closeout')
    await seed($, 'after')
    await drawn(ui, surface)
    await ui.press({ key: 'ws-cont-btn' })
    expect(w.ran.at(-1)).toBe('workspace-superengine:session-continue')
    // 12.30 (Joe: "floating all by itself"): the button and the text it opens are inside the Next up card
    expect(subtree(await ui.find({ key: 'next' })).some(n => n.props?.key === 'handoff')).toBe(true)
    await ui.press({ key: 'handoff' })
    await drawn(ui, surface)
    expect(subtree(await ui.find({ key: 'next' })).some(n => n.type === 'Markdown')).toBe(true)
    expect(await label(ui, 'handoff')).toBe('Hide handoff')
    expect(await ui.find({ type: 'Markdown', text: /OI-a1b2c3d4-1 \(P0\) Task 1/ })).toBeTruthy()
    await ui.press({ key: 'handoff' })
    expect(await ui.find({ type: 'Markdown' })).toBeFalsy()

    await seed($, 'missed')
    await drawn(ui, surface)
    expect((await ui.find({ type: 'Text', text: SESSIONS.missed }))?.props.color).toBe('warning')
    expect(await shape()).toEqual([['Close out', 'Continue', 'Catch up'], 'Text'])     // the line changes; the card doesn't grow
    expect(await ui.find({ type: 'Text', text: SESSIONS.pane.line })).toBeFalsy()
    expect((await ui.find({ type: 'Button', key: 'ws-catchup-btn' }))?.props.variant).toBe('primary')
    for (const gone of ['ws-closeout', 'sweep']) expect(await ui.find({ type: 'Button', key: gone })).toBeFalsy()
    await ui.press({ key: 'ws-catchup-btn' })
    expect(w.ran.at(-1)).toBe('workspace-superengine:session-cold-takeover')

    await ui.press({ key: 'tab-Approve' })
    expect(await label(ui, 'tab-Approve')).toBe('Approve 3')
    expect(await ui.find({ type: 'Text', text: 'For now, you approve Fewzhun notes in the chat. 3 waiting.' })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'approve-0' })).toBeFalsy()

    await ui.press({ key: 'tab-Tasks' })
    await drawn(ui, surface)
    expect(await ui.find({ type: 'Text', text: 'Task 1' })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: 'P0 · new today' })).toBeTruthy()
    for (const key of ['board', 'add-task']) expect(await ui.find({ type: 'Button', key })).toBeFalsy()
    expect(await ui.find({ type: 'Text', text: /more in the handoff/ })).toBeFalsy()
    await ui.unmount()
  })

  test(`${surface} pane: the Graph sub-tab is a Graph section holding one button and its dim idle line, no drawing; no graph file is read (B2)`, async ($, on) => {
    const { w } = await engine($, on)
    const ui = await pane($, surface)
    await ui.press({ key: 'tab-Fewzhun' })
    await ui.press({ key: 'brain-Graph' })
    await drawn(ui, surface)
    // the section, drawn like Feed, Audit and Memory (the sub-tab button shares its key, so it is left out)
    const sections = subtree(await ui.drawn()).filter(n => n.props?.key === 'brain-Graph' && n.type !== 'Button')
    expect(sections).toHaveLength(1)
    const inside = subtree(sections[0])
    expect(inside.filter(n => n.type === 'Button').map(n => [n.props.key, n.props.label])).toEqual([['graph-open', 'Open the full graph']])
    // the one Svg inside on desktop is the section's own heading, as on every section; nothing else is drawn
    expect(inside.filter(n => n.type === 'Svg').map(n => n.props.alt)).toEqual(surface === 'desktop' ? ['Graph'] : [])
    const line = await ui.find({ type: 'Text', text: GRAPH_IDLE })
    expect(line?.props.dimColor).toBe(true)
    expect(JSON.stringify(sections[0])).toContain(GRAPH_IDLE)
    expect((await ui.findAll({ type: 'Svg' })).filter((x: any) => /^Graph of this workspace/.test(String(x.props.alt)) || /<animate/.test(String(x.props.source)))).toHaveLength(0)
    expect((await ui.findAll({ type: 'Button' })).filter((b: any) => /^linked-|^full-graph$|^graph-/.test(String(b.key))).map((b: any) => b.key)).toEqual(['graph-open'])
    expect(w.reads.filter((p: string) => /graph\.json$/.test(p))).toEqual([])
    expect(w.runs.filter((r: any) => r.argv.includes('graph'))).toEqual([])   // drawing it starts nothing
    await ui.unmount()
  })

  test(`${surface} band: every seeded state, other bands kept`, async ($, on) => {
    const { seed } = await engine($, on)
    const ui = await band($, surface)
    for (const s of ORDER) {
      await seed($, s)
      await drawn(ui, surface)
      expect(await ui.findAll({ type: 'Button' })).toHaveLength(3)
      expect(await ui.find({ type: 'Text', text: /lower band/ })).toBeTruthy()
      expect(await label(ui, 'band-closeout')).toBe('Closeout')
      // the open row draws in every state: plain buttons; Catch up's line takes the warning colour only while a past
      // session was left open (12.14 even columns)
      await ui.press({ key: 'band-closeout' })
      await drawn(ui, surface)
      expect(await ui.findAll({ type: 'Button' })).toHaveLength(6)
      for (const k of ['save', 'cont', 'catchup']) expect((await ui.find({ type: 'Button', key: `band-${k}-btn` }))?.props.plain).toBe(true)
      const sub = await ui.find({ type: 'Text', text: s === 'missed' ? SESSIONS.catchup.subMissed : SESSIONS.catchup.sub })
      expect(sub?.props.color === 'warning').toBe(s === 'missed')
      await ui.press({ key: 'band-closeout' })
      expect(await ui.findAll({ type: 'Button' })).toHaveLength(3)
    }
    await ui.unmount()
  })

  test(`${surface} band: Closeout opens three choices in the box; Close out runs closeout, Close out and continue runs continue, Catch up runs the takeover; a pick closes the row`, async ($, on) => {
    const { w, clock, seed } = await engine($, on)
    await seed($, 'mid')
    const ui = await band($, surface)
    expect(await ui.find({ key: 'band-choices' })).toBeFalsy()
    await ui.press({ key: 'band-closeout' })
    await drawn(ui, surface)
    expect(await label(ui, 'band-closeout')).toBe('Closeout ▴')
    const frame = await ui.find({ key: 'wse-frame' })
    expect(frame.children.map((n: any) => n.key ?? n.props?.key).slice(0, 2)).toEqual(['wse-band', 'band-close-row'])   // inside the box, under the row
    // desktop: a hairline picture first, as the Details strip has; then the choices
    const closeRow = await ui.find({ key: 'band-close-row' })
    expect(closeRow.children.map((n: any) => n.type)).toEqual(surface === 'desktop' ? ['Svg', 'Box'] : ['Box'])
    const choices = await ui.find({ key: 'band-choices' })
    expect(choices.props.flexWrap).toBe('nowrap')
    expect(choices.children.map((n: any) => [n.key ?? n.props?.key, n.children.map((c: any) => c.type)])).toEqual(
      ['band-save', 'band-cont', 'band-catchup'].map(k => [k, ['Button', 'Box']]))
    // even columns: each grows from zero width, so all three take the same share
    for (const c of choices.children) expect(c.props).toMatchObject({ flexGrow: 1, flexShrink: 1, width: 0 })
    for (const [k, c] of [['save', SESSIONS.save], ['cont', SESSIONS.cont], ['catchup', SESSIONS.catchup]] as const) {
      expect(await label(ui, `band-${k}-btn`)).toBe(c.label)
      expect((await ui.find({ type: 'Text', text: c.sub }))?.props.dimColor).toBe(true)
    }
    expect((await ui.find({ type: 'Button', key: 'band-catchup-btn' }))?.props.plain).toBe(true)
    await ui.press({ key: 'band-save-btn' })
    await clock.settle()
    expect(w.ran).toEqual(['workspace-superengine:session-closeout'])
    expect(w.session().closeout_pressed).toBe(true)
    expect(await ui.find({ key: 'band-choices' })).toBeFalsy()
    expect(await label(ui, 'band-closeout')).toBe('Closeout')
    await ui.press({ key: 'band-closeout' })
    await ui.press({ key: 'band-cont-btn' })
    expect(await ui.find({ key: 'band-choices' })).toBeFalsy()
    await ui.press({ key: 'band-closeout' })
    await ui.press({ key: 'band-catchup-btn' })
    expect(await ui.find({ key: 'band-choices' })).toBeFalsy()
    expect(w.ran).toEqual(['workspace-superengine:session-closeout', 'workspace-superengine:session-continue', 'workspace-superengine:session-cold-takeover'])
    await ui.unmount()
  })
}

test('desktop: the approve count from the snapshot sets the band lamps, the cards and the tab label', async ($, on) => {
  const { w, clock, seed } = await engine($, on)
  await seed($, 'mid')
  const pn = await pane($, 'desktop')
  const ui = await band($, 'desktop')
  const alts = async (m: any) => (await m.findAll({ type: 'Svg' })).map((s: any) => String(s.props.alt)).join(' | ')
  expect(await alts(ui)).toMatch(/^3 to approve, 5 tasks open, 1 to close out/)
  Object.assign(w.files, snapshot(2))
  await clock.advance(30_000)
  expect(await alts(ui)).toMatch(/^2 to approve/)
  expect(await alts(pn)).toMatch(/To approve: 2 waiting/)
  expect(await label(pn, 'tab-Approve')).toBe('Approve 2')
  await ui.unmount()
  await pn.unmount()
})

test('desktop: All clear turns every lamp green; Busy keeps coral and amber, open tasks ink white', async ($, on) => {
  const { seed } = await engine($, on)
  const ui = await band($, 'desktop')
  // The slim band: the second small dot is the tasks lamp.
  const tasksDot = (src: string) => [...src.matchAll(/<circle cx="\d+" cy="11" r="4" fill="(#[0-9A-F]+)"\/>/g)].map(m => m[1])[1]
  await seed($, 'clear')
  const clear = String((await ui.find({ type: 'Svg' }))?.props.source)
  expect(clear).not.toContain('#FF5A3C')
  expect(clear).not.toContain('#F5B14C')
  expect(tasksDot(clear)).toBe('#62D69A')
  await seed($, 'busy')
  const busy = String((await ui.find({ type: 'Svg' }))?.props.source)
  expect(busy).toContain('#FF5A3C')
  expect(busy).toContain('#F5B14C')
  expect(tasksDot(busy)).toBe('#F3F2EF')
  expect(String((await ui.find({ type: 'Svg' }))?.props.alt)).toMatch(/^12 to approve, 14 tasks open, 1 to close out/)
  await ui.unmount()
})

test('desktop band: Details opens the strip, Minimize closes it, the band stays one 22 px line', async ($, on) => {
  await engine($, on)
  const ui = await band($, 'desktop')
  const svgs = async () => (await ui.findAll({ type: 'Svg' })).map((s: any) => String(s.props.source))
  expect(await svgs()).toHaveLength(1)
  expect((await svgs())[0]).toContain('height="22"')
  expect(await label(ui, 'band-details')).toBe('Details')
  await ui.press({ key: 'band-details' })
  expect(await svgs()).toHaveLength(2)
  expect((await svgs())[1]).toContain('height="64"')
  expect(await label(ui, 'band-details')).toBe('Minimize')
  await ui.press({ key: 'band-details' })
  expect(await svgs()).toHaveLength(1)
  await ui.unmount()
})

// ---- 12.12: the Details strip on ponytail's 720 x 64 frame, and the band's rounded box.
const K = (o: Partial<Counts> = {}): Counts => ({ approve: 3, approveChecked: true, fewzhun: true, fewzhunOld: false, tasks: 5, tasksWhy: null,
  waits: 1, close: 1, closed: false, step: 1, ...o })
/** The strip's texts in order: label, value and sub line of each column. */
const texts = (src: string) => [...src.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map(m => m[1])

test('12.12 Details strip: a 720 x 64 frame, a hairline, four columns of label, bold value and sub line, the step bar in the session column', () => {
  const d = detailStrip(K(), 2, '4 min ago')
  expect(d.source).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="720" height="64" viewBox="0 0 720 64">/)
  expect(d.source).toContain('<line x1="0" y1="0.5" x2="720" y2="0.5" stroke="#F3F2EF" stroke-opacity=".14"/>')
  // three faint dividers between the four even columns
  expect([...d.source.matchAll(/<line x1="(\d+)" y1="14" x2="\1" y2="62" /g)].map(m => m[1])).toEqual(['180', '360', '540'])
  expect(texts(d.source)).toEqual(['session', 'Working', '2 side · saved 4 min ago', 'close out', '1 note', 'not saved if you quit',
    'to approve', '3 waiting', 'waiting on you', 'tasks', '5 open', '1 to do first'])
  expect(d.source.match(/font-size="16" fill="#F3F2EF" font-weight="600"/g)).toHaveLength(4)
  // the step bar: done green, now coral, to come faint
  expect([...d.source.matchAll(/<rect x="(\d+)" y="38" width="11" height="4" rx="2" fill="(#[0-9A-F]+)"\/>/g)].map(m => `${m[1]} ${m[2]}`))
    .toEqual(['108 #62D69A', '122 #FF5A3C', '136 #34343A', '150 #34343A'])
  expect(d.alt).toBe('Step Working. 2 side sessions running, saved 4 min ago. Quitting the app will not save these. To approve: 3 waiting, waiting on you. Tasks open: 5 tasks, 1 to do first.')
})

test('Details strip: an unknown approve count draws "?", never "0 waiting"; its sub line says why; the alt says not known yet', () => {
  for (const [k, sub] of [[K({ approve: null, fewzhun: false, approveChecked: false }), 'Fewzhun not detected yet'],
    [K({ approve: null, approveChecked: false }), 'checking...'], [K({ approve: null }), 'Fewzhun gave no count here'],
    [K({ approve: null, fewzhunOld: true }), 'Needs a Fewzhun update']] as const) {
    const d = detailStrip(k, 0, 'not yet')
    expect(texts(d.source).slice(6, 9)).toEqual(['to approve', '?', sub])
    expect(d.source).not.toContain('waiting')
    expect(d.alt).toContain(`To approve: not known yet, ${sub}.`)
    expect(d.alt).not.toMatch(/\b0 waiting|\bnull\b/)
  }
  expect(texts(detailStrip(K({ approve: 0 }), 0, 'not yet').source).slice(6, 9)).toEqual(['to approve', '0 waiting', 'nothing waiting'])
})

test('Details strip: an unknown tasks count draws "?", never "0 open"; its sub line says why; the alt says not known yet', () => {
  for (const [why, sub] of [['old-layout', 'after the upgrade'], ['no-handoff', 'no handoff yet'], ['damaged', 'handoff needs repair']] as const) {
    const d = detailStrip(K({ tasks: null, tasksWhy: why }), 0, 'not yet')
    expect(texts(d.source).slice(9, 12)).toEqual(['tasks', '?', sub])
    expect(d.source).not.toMatch(/\d open/)
    expect(d.alt).toMatch(new RegExp(`Tasks open: not known yet, ${sub}\\.$`))
    expect(d.alt).not.toMatch(/\b0 tasks|\bnull\b/)
  }
  expect(texts(detailStrip(K({ tasks: 0, waits: 0 }), 0, 'not yet').source).slice(9, 12)).toEqual(['tasks', '0 open', 'nothing urgent'])
})

test('Details strip: a written closeout reads "written", claiming no age', () => {
  const t = texts(detailStrip(K({ closed: true, close: 0, step: 3 }), 0, 'just now').source)
  expect(t.slice(3, 6)).toEqual(['close out', '0 notes', 'written'])
  expect(detailStrip(K({ closed: true, close: 0, step: 3 }), 0, 'just now').source).not.toContain('written just now')
})

/** Every element of a drawn tree, the element itself first. */
const subtree = (n: any): any[] => (n && typeof n === 'object' ? [n, ...(Array.isArray(n.children) ? n.children.flatMap(subtree) : [])] : [])
/** The bands beneath ours (`next(e)`, drawn as a `{ type: "engine" }` stand-in) sit after the box, never inside it:
 *  the column around the box holds exactly the box, then the stand-in. */
async function bandsBeneathOutside(ui: any) {
  const all = subtree(await ui.drawn())
  const frame = all.find(n => n.props?.key === 'wse-frame')
  expect(frame).toBeTruthy()
  expect(subtree(frame).filter(n => n.type === 'engine')).toHaveLength(0)
  const outer = all.filter(n => Array.isArray(n.children) && n.children.includes(frame))
  expect(outer).toHaveLength(1)
  expect(outer[0].children.map((c: any) => (c.type === 'engine' ? 'engine' : c.props?.key))).toEqual(['wse-frame', 'engine'])
}

for (const surface of SURFACES)
  test(`${surface} band: the 12.12 rounded box holds the band and the open Details; other bands stay outside it`, async ($, on) => {
    const { seed } = await engine($, on)
    await seed($, 'mid')
    const ui = await band($, surface)
    const frame = async () => {
      const f = await ui.find({ key: 'wse-frame' })
      return { props: f?.props ?? {}, inner: JSON.stringify(f?.children ?? null) }
    }
    let f = await frame()
    expect(f.props).toMatchObject({ flexDirection: 'column', gap: 0, borderStyle: 'round', borderColor: 'claude', paddingX: 1 })
    expect(f.inner).toContain('wse-band')
    await bandsBeneathOutside(ui)
    expect(await ui.find({ type: 'Text', text: 'lower band' })).toBeTruthy()
    await ui.press({ key: 'band-details' })
    await drawn(ui, surface)
    f = await frame()
    expect(f.props.gap).toBe(surface === 'desktop' ? 1 : 0)
    // the strip (desktop) or its two Text lines (terminal, phone) sit inside the box
    if (surface === 'desktop') expect(f.inner).toContain('Step Working. 0 side sessions running')
    else for (const line of ['Working · 0 side running · saved ', 'Quitting the app will not save these']) expect(f.inner).toContain(line)
    await bandsBeneathOutside(ui)
    await ui.unmount()
  })

test('the band box: present for ok and old-layout, absent where no band draws', async ($, on) => {
  const { w, clock } = world(on)
  await start($, clock)
  const box = async () => {
    const out: unknown[] = []
    for (const surface of SURFACES) {
      const ui = await band($, surface)
      const f = await ui.find({ key: 'wse-frame' })
      out.push(f ? [f.props.borderStyle, f.props.borderColor, f.props.paddingX] : null)
      if (f) await bandsBeneathOutside(ui)
      expect(await ui.find({ type: 'Text', text: 'lower band' })).toBeTruthy()
      await ui.unmount()
    }
    return out
  }
  expect(await box()).toEqual([null, null, null])                                   // not set up: no band, no box
  Object.assign(w.files, { [`${ROOT}/CLAUDE.md`]: '#', [`${ROOT}/.claude/rules/overrides.md`]: '#', [`${ROOT}/.claude/workspace.yml`]: 'layout: 1\n' })
  await clock.advance(30_000)
  expect(await box()).toEqual(Array(3).fill(['round', 'claude', 1]))               // old layout: the one-row band, boxed
  Object.assign(w.files, SET_UP)
  await clock.advance(30_000)
  expect(await box()).toEqual(Array(3).fill(['round', 'claude', 1]))               // set up
  w.files[`${ROOT}/firm.config.json`] = '{}'
  await clock.advance(30_000)
  expect(await box()).toEqual([null, null, null])                                   // foreign: no band, no box
})

test('terminal and mobile band: the tasks dot is plain while tasks are open, success at zero', async ($, on) => {
  const { seed } = await engine($, on)
  const dots = async (ui: any) => (await ui.findAll({ type: 'Text', text: /^●$/ })).map((t: any) => t.props.color)
  await seed($, 'clear')
  for (const surface of ['terminal', 'mobile'] as const) {
    const ui = await band($, surface)
    expect(await dots(ui)).toEqual(['success', 'success', 'success'])
    await ui.unmount()
  }
  await seed($, 'busy')
  for (const surface of ['terminal', 'mobile'] as const) {
    const ui = await band($, surface)
    expect((await dots(ui))[1]).toBeUndefined()
    await ui.unmount()
  }
})

test('band and Open Workspace open the pane', async ($, on) => {
  const { w } = await engine($, on)
  const ui = await band($, 'desktop')
  await ui.press({ key: 'band-open' })
  expect(w.opens).toEqual([{ id: 'wse-workspace', title: 'Workspace', focus: true }])
  await ui.unmount()
})

// ---- pass 12: the band resizes like ponytail (ported from the look preview's resize test) ----
const keyOf = (n: any) => n?.key ?? n?.props?.key
for (const verbosity of ['standard', 'beginner'] as const)
  for (const surface of SURFACES)
    test(`${surface} band, ${verbosity}: on resize the lamps shrink and the buttons stay pinned right, wrapping as a group; the old-layout row too`, async ($, on) => {
      const yml = `${ROOT}/.claude/workspace.yml`
      const { w, clock } = world(on, { files: { ...SET_UP, [yml]: `layout: 2\nset_up_by: workspace-superengine\nverbosity: ${verbosity}\n` } })
      await start($, clock)
      const check = async (lead: string, buttons: string[]) => {
        const ui = await band($, surface)
        expect(await ui.drawn()).toBeTruthy()
        const row: any = await ui.find({ key: 'wse-band' })
        expect(row.props).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', columnGap: 2, rowGap: 0, alignItems: 'center' })
        expect(row.children.map(keyOf)).toEqual([lead, 'buttons'])          // no spacer
        const box: any = await ui.find({ key: lead })
        expect(box.props.flexShrink).toBe(1)
        // 12.14: on desktop the lamps Box is the drawing's own width in 8 px cells, its floor that or 180 px (23 cells), whichever is less
        const svg: any = lead === 'lamps' && surface === 'desktop' ? await ui.find({ type: 'Svg' }) : null
        const cells = svg ? Math.ceil(Number(svg.props.width) / 8) : undefined
        if (svg) expect(cells).toBeGreaterThan(0)
        expect(box.props.width).toBe(cells)
        expect(box.props.minWidth).toBe(cells === undefined ? undefined : Math.min(cells, Math.ceil(180 / 8)))
        const group: any = await ui.find({ key: 'buttons' })
        expect(group.props).toMatchObject({ flexDirection: 'row', flexGrow: 1, flexShrink: 0, justifyContent: 'flex-end', alignItems: 'center', gap: 2 })
        expect(group.children.map(keyOf)).toEqual(buttons)
        expect((await ui.findAll({ type: 'Button' })).length).toBe(buttons.filter(k => k !== 'band-gap').length)
        await ui.unmount()
      }
      await check('lamps', verbosity === 'beginner' ? ['band-closeout', 'band-help', 'band-details', 'band-gap', 'band-open'] : ['band-closeout', 'band-details', 'band-gap', 'band-open'])
      w.files[yml] = `layout: 1\nverbosity: ${verbosity}\n`
      await clock.advance(30_000)
      await check('message', ['band-setup', 'band-open'])
    })
