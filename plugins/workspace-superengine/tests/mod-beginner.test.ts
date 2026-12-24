import { test, expect } from 'claude-code/testing'
import { mergeSeen, modeIn, nextHint, seenOf, sessionOf, verbosityOf, wsKey } from '../hooks/mod/logic'
import { HOME, LEASE_PATH, MD, ROOT, SID, SID2, SET_UP, SURFACES, T0, band, fewzhun, handoff, item, label, pane, record, sessionJson, snapshot, start, typed, world } from './mod-world'
import { BEGINNER, GLOSSARY, MODE } from '../hooks/mod/words'
import { lampsAlt, lampsSlim } from '../hooks/mod/lib'
import type { Counts } from '../hooks/mod/lib'

// Step 6c: beginner mode. Standard mode is held by the existing suites; these tests cover what beginner mode adds.

test('verbosityOf: only the value beginner, in any case, gives beginner; the last verbosity line wins; a comment and spaces are dropped', () => {
  expect(verbosityOf('layout: 2\nverbosity: beginner\n')).toBe('beginner')
  expect(verbosityOf('verbosity: standard\n')).toBe('standard')
  expect(verbosityOf('layout: 2\n')).toBe('standard')                              // absent key
  expect(verbosityOf(null)).toBe('standard')                                       // absent file
  expect(verbosityOf('verbosity: beginner   # plain words\r\n')).toBe('beginner')  // a trailing comment, CRLF
  expect(verbosityOf('verbosity:beginner')).toBe('beginner')
  // pass 12: any case, as the session-start hook hands the raw value to the skills
  for (const cased of ['verbosity: Beginner', 'verbosity: BEGINNER', 'verbosity: bEgInNeR  # mixed\n']) expect(verbosityOf(cased)).toBe('beginner')
  for (const other of ['verbosity: beginner mode', 'verbosity: Standard', 'verbosity: "beginner"', 'verbosity: beginners', 'verbosity:', ' verbosity: beginner'])
    expect(verbosityOf(other)).toBe('standard')                                    // a value with other text, or not the key
  expect(verbosityOf('verbosity: beginner\nverbosity: standard\n')).toBe('standard')  // two lines: the last wins
  expect(verbosityOf('verbosity: standard\nverbosity: beginner\n')).toBe('beginner')
})

// ---- D: the wording table, held to docs/beginner-voice.md ----

/** Every string in a wording object; a function is called with 1, 2 and 12. */
const strings = (x: unknown): string[] => typeof x === 'string' ? [x]
  : typeof x === 'function' ? [1, 2, 12].flatMap(n => strings((x as (n: number) => unknown)(n)))
  : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []
const GLOSS_TEXT = Object.values(GLOSSARY).flatMap(e => [e.term, e.plain, e.picture])
const words = (sentence: string) => sentence.split(/\s+/).filter(Boolean).length

test('D4: every beginner string keeps to the beginner voice: no sentence over 18 words, plain verbs, no dashes, handoff not hand-off', () => {
  const own = [...strings(BEGINNER), ...strings(MODE)]
  expect(own.length).toBeGreaterThan(40)
  for (const s of [...own, ...GLOSS_TEXT]) {
    expect(s).not.toMatch(/[\u2013\u2014]/)
    expect(s).not.toMatch(/\b(instantiat|demonstrat|persist|consum)/i)
    expect(s).not.toMatch(/hand-off/i)
  }
  // the glossary is a copy, so only the strings written here are held to the length rule
  for (const s of own.filter(x => !GLOSS_TEXT.includes(x)))
    for (const sentence of s.split(/(?<=[.?!])\s+/)) if (words(sentence) > 18) throw new Error(`over 18 words: ${sentence}`)
})

test('D2: the glossary copy holds the six entries the mod uses, in order, entry 58 flagged to check before publish', () => {
  expect(Object.values(GLOSSARY).map(e => [e.term, e.check])).toEqual([['Workspace', false], ['Session', false], ['Session start / closeout', false],
    ['Handoff file', false], ['Side session', true], ['Pane', false]])
  for (const e of Object.values(GLOSSARY)) for (const t of [e.plain, e.picture]) expect(t.length).toBeGreaterThan(10)
  // the tour takes the glossary's own lines
  expect(BEGINNER.tour.map(step => step.filter(t => GLOSS_TEXT.includes(t)))).toEqual([[GLOSSARY.workspace.plain], [GLOSSARY.session.plain], [GLOSSARY.handoff.plain], []])
})

// ---- B: the band ----

test('nextHint: every branch, in order of precedence', () => {
  const x = { missed: true, approve: 2 as number | null, closed: true, prompts: 0, tasks: 3 as number | null }
  expect(nextHint(x)).toBe('Next: a past session was left open. Press Closeout, then Catch up past sessions.')
  x.missed = false
  expect(nextHint(x)).toBe('Next: 2 things are waiting for your OK. Ask Claude to show them.')
  expect(nextHint({ ...x, approve: 1 })).toBe('Next: 1 thing is waiting for your OK. Ask Claude to show it.')
  for (const approve of [0, null]) expect(nextHint({ ...x, approve })).toBe('Next: this session is saved. You can close it, or keep going.')
  x.approve = null
  x.closed = false
  expect(nextHint(x)).toBe('Next: you have 3 tasks to do. Ask Claude what to do first.')
  expect(nextHint({ ...x, tasks: 1 })).toBe('Next: you have 1 task to do. Ask Claude what to do first.')
  for (const tasks of [0, null]) expect(nextHint({ ...x, tasks })).toBe('Next: tell Claude what you want to work on.')
  x.prompts = 2
  expect(nextHint(x)).toBe('Next: keep going. Press Closeout when you are done, so your work is saved.')
})

const YML = `${ROOT}/.claude/workspace.yml`
const BEGIN = 'layout: 2\nset_up_by: workspace-superengine\nverbosity: beginner\n'
/** A set-up workspace with Fewzhun 0.2.2, 3 to approve and 5 tasks (1 P0); another window holds the lease. */
function beginnerWorld(on: any, o: { yml?: string; files?: Record<string, string>; root?: string } = {}) {
  return world(on, { ...(o.root ? { root: o.root } : {}), files: { ...SET_UP, [YML]: o.yml ?? BEGIN, ...fewzhun('0.2.2'), ...snapshot(3),
    [`${ROOT}/handoff.md`]: handoff(Array.from({ length: 5 }, (_, i) => item(i + 1, i ? 'P1' : 'P0'))),
    [LEASE_PATH]: JSON.stringify({ owner: 'z9z9z9z9-other', expires: T0 + 864e6 }), ...(o.files ?? {}) } })
}
const texts = async (ui: any) => JSON.stringify(await ui.drawn())

for (const surface of SURFACES)
  test(`${surface} band, beginner: plain lamps, ?, the Next row inside the box, and its four help lines`, async ($, on) => {
    const { clock } = beginnerWorld(on)
    await start($, clock)
    const ui = await band($, surface)
    expect(await ui.drawn()).toBeTruthy()
    expect((await ui.findAll({ type: 'Button' })).map((b: any) => [b.key, b.props.label])).toEqual([['band-closeout', 'Closeout'], ['band-help', '?'],
      ['band-details', 'Details'], ['band-open', 'Workspace']])
    if (surface === 'desktop') {
      const svg = await ui.find({ type: 'Svg' })
      expect(svg?.props.alt).toBe('3 waiting for your OK, 5 tasks to do, 0 to save.')
      expect(String(svg?.props.source)).toContain('tasks to do')
      expect(String(svg?.props.source)).not.toContain('to approve')
    } else {
      const t = await texts(ui)
      for (const part of [' 3 waiting for your OK · ', ' 5 tasks to do · ', ' 0 to save ']) expect(t).toContain(part)
      for (const old of ['to approve', 'to close out']) expect(t).not.toContain(old)
    }
    const frame = JSON.stringify((await ui.find({ key: 'wse-frame' }))?.children)
    expect(frame).toContain('Next: 3 things are waiting for your OK. Ask Claude to show them.')
    expect((await ui.find({ type: 'Text', text: /^Next: / }))?.props.dimColor).toBe(true)
    for (const h of ['Waiting for your OK: things Claude thinks are worth keeping. They need your yes first.',
      'Tasks to do: open items from your handoff, the note your last session left.', 'To save: work from this session that Closeout has not saved yet.']) {
      expect(await ui.find({ type: 'Text', text: h })).toBeFalsy()
    }
    await ui.press({ key: 'band-help' })
    expect(await ui.drawn()).toBeTruthy()
    expect(await label(ui, 'band-help')).toBe('Hide help')
    // pass 12: every help line in full, in order, right after the Next row
    const open = (await ui.find({ key: 'wse-frame' }))?.children ?? []
    expect(open.slice(2).map((n: any) => [n.type, n.children?.[0]])).toEqual([
      'Waiting for your OK: things Claude thinks are worth keeping. They need your yes first.',
      'Tasks to do: open items from your handoff, the note your last session left.',
      'To save: work from this session that Closeout has not saved yet.',
      'Words like session and handoff are explained in Workspace, under Settings.'].map(t => ['Text', t]))
    await ui.press({ key: 'band-help' })
    expect(await label(ui, 'band-help')).toBe('?')
    expect(await ui.find({ type: 'Text', text: /^To save: / })).toBeFalsy()
    // Details still opens and closes, closed by default
    await ui.press({ key: 'band-details' })
    expect(await ui.drawn()).toBeTruthy()
    expect(await label(ui, 'band-details')).toBe('Minimize')
    await ui.press({ key: 'band-details' })
    expect(await ui.find({ type: 'Text', text: 'lower band' })).toBeTruthy()
    await ui.unmount()
  })

test('beginner band: the Next row follows the state; the old-layout band and no-band folders are the same in both modes', async ($, on) => {
  const { w, clock } = beginnerWorld(on, { files: snapshot(0) })
  await start($, clock)
  const next = async () => {
    const ui = await band($, 'terminal')
    const t = (await ui.find({ type: 'Text', text: /^Next: / }))?.children?.[0] ?? null
    await ui.unmount()
    return t
  }
  expect(await next()).toBe('Next: you have 5 tasks to do. Ask Claude what to do first.')
  await typed($, 'start work')
  await clock.settle()
  expect(await next()).toBe('Next: keep going. Press Closeout when you are done, so your work is saved.')
  w.files[`${ROOT}/sessions/2026-12-11-a1b2c3d4.md`] = record('closed', 'Main work', new Date(clock.now()).toISOString())
  await clock.advance(30_000)
  expect(await next()).toBe('Next: this session is saved. You can close it, or keep going.')
  Object.assign(w.files, snapshot(1))
  await clock.advance(30_000)
  expect(await next()).toBe('Next: 1 thing is waiting for your OK. Ask Claude to show it.')
  w.files[`${ROOT}/sessions/2026-12-08-e5f6a7b8.md`] = record('in-progress', 'Side job', '2026-12-09T10:00:00Z')
  await clock.advance(10 * 30_000)
  expect(await next()).toBe('Next: a past session was left open. Press Closeout, then Catch up past sessions.')
  // the old layout: the one Upgrade row, no ? and no Next row
  w.files[YML] = 'layout: 1\nverbosity: beginner\n'
  await clock.advance(30_000)
  for (const surface of SURFACES) {
    const ui = await band($, surface)
    expect((await ui.findAll({ type: 'Button' })).map((b: any) => b.props.label)).toEqual(['Upgrade', 'Workspace'])
    expect(await ui.find({ type: 'Text', text: /^Next: / })).toBeFalsy()
    await ui.unmount()
  }
  // not set up, foreign: no band
  for (const change of [() => { delete w.files[`${ROOT}/CLAUDE.md`] }, () => { w.files[`${ROOT}/CLAUDE.md`] = '#'; w.files[`${ROOT}/firm.config.json`] = '{}' }]) {
    change()
    await clock.advance(30_000)
    for (const surface of SURFACES) {
      const ui = await band($, surface)
      expect(await ui.find({ key: 'wse-frame' })).toBeFalsy()
      expect(await ui.find({ type: 'Text', text: 'lower band' })).toBeTruthy()
      await ui.unmount()
    }
  }
})

test('beginner band: an unknown count draws no lamp and no number, never 0, as in standard mode', async ($, on) => {
  const { clock } = world(on, { files: { ...SET_UP, [YML]: BEGIN } })
  await start($, clock)
  for (const surface of SURFACES) {
    const ui = await band($, surface)
    // pass 12: the alt says the tasks count is not known, as standard's does
    if (surface === 'desktop') expect((await ui.find({ type: 'Svg' }))?.props.alt).toBe('tasks not known yet, 0 to save.')
    else {
      const t = await texts(ui)
      expect(t).not.toContain('waiting for your OK')
      expect(t).not.toContain('to do · ')
    }
    expect((await ui.find({ type: 'Text', text: /^Next: / }))?.children?.[0]).toBe('Next: tell Claude what you want to work on.')
    await ui.unmount()
  }
})

// ---- C: the pane ----

const tabsOf = async (ui: any) => (await ui.findAll({ type: 'Button' })).filter((b: any) => String(b.key).startsWith('tab-')).map((b: any) => b.props.label)
const ALL = ['Workspace', 'Tasks', 'Approve 3', 'Fewzhun', 'Health', 'Settings']

for (const surface of SURFACES)
  test(`${surface} pane, beginner: Workspace, Tasks, Approve (something waits), Settings; Show more adds Fewzhun and Health; every tab draws`, async ($, on) => {
    const { w, clock } = beginnerWorld(on)
    await start($, clock)
    const ui = await pane($, surface)
    await ui.press({ key: 'tour-skip' })
    expect(await tabsOf(ui)).toEqual(['Workspace', 'Tasks', 'Approve 3', 'Settings'])
    for (const t of ['Workspace', 'Tasks', 'Approve', 'Settings']) {
      await ui.press({ key: `tab-${t}` })
      expect(await ui.drawn()).toBeTruthy()
      expect((await ui.find({ type: 'Button', key: `tab-${t}` }))?.props.variant).toBe('primary')
    }
    expect(await ui.find({ type: 'Text', text: 'Shows the Fewzhun and Health tabs.' })).toBeTruthy()
    expect(await label(ui, 'more-toggle')).toBe('Show more')
    await ui.press({ key: 'more-toggle' })
    await clock.settle()
    expect(w.session().more).toBe(true)
    expect(await label(ui, 'more-toggle')).toBe('Show less')
    expect(await tabsOf(ui)).toEqual(ALL)
    for (const t of ['Fewzhun', 'Health']) {
      await ui.press({ key: `tab-${t}` })
      expect(await ui.drawn()).toBeTruthy()
    }
    await ui.press({ key: 'tab-Settings' })
    await ui.press({ key: 'more-toggle' })
    await clock.settle()
    expect(w.session().more).toBe(false)
    expect(await tabsOf(ui)).toEqual(['Workspace', 'Tasks', 'Approve 3', 'Settings'])
    await ui.unmount()
  })

for (const surface of SURFACES)
  test(`${surface} pane: Settings opens with the Mode section in both modes; beginner adds More tabs and What the words mean`, async ($, on) => {
    const { w, clock } = beginnerWorld(on, { yml: 'layout: 2\nset_up_by: workspace-superengine\n' })
    await start($, clock)
    const ui = await pane($, surface)
    await ui.press({ key: 'tab-Settings' })
    const keys = async () => (await ui.findAll({})).map((n: any) => n.key).filter((k: any) => ['mode', 'more-tabs', 'words', 'band-details', 'help'].includes(k))
    expect(await keys()).toEqual(['mode', 'band-details', 'help'])
    expect(await ui.find({ type: 'Text', text: 'Standard mode is on.' })).toBeTruthy()
    expect(await label(ui, 'mode-toggle')).toBe('Switch to Beginner')
    w.files[YML] = BEGIN
    await clock.advance(30_000)
    await ui.press({ key: 'tour-skip' })
    await ui.press({ key: 'tab-Settings' })
    expect(await ui.drawn()).toBeTruthy()
    expect(await keys()).toEqual(['mode', 'more-tabs', 'words', 'band-details', 'help'])
    expect(await ui.find({ type: 'Text', text: 'Beginner mode is on. It uses plain words and shows extra help.' })).toBeTruthy()
    expect(await label(ui, 'mode-toggle')).toBe('Switch to Standard')
    if (surface === 'desktop') {
      const heads = (await ui.findAll({ type: 'Svg' })).map((x: any) => String(x.props.alt))
      for (const h of ['Mode', 'More tabs', 'What the words mean', 'Band details']) expect(heads).toContain(h)
    } else for (const h of ['MODE', 'MORE TABS', 'WHAT THE WORDS MEAN', 'BAND DETAILS']) expect(await ui.find({ type: 'Text', text: h })).toBeTruthy()
    await ui.unmount()
  })

for (const yml of [BEGIN, 'layout: 2\nset_up_by: workspace-superengine\n'])
  test(`the Mode button: one press changes the setting, no chat, no second yes (${yml.includes('beginner') ? 'beginner' : 'standard'})`, async ($, on) => {
    const { w, clock } = beginnerWorld(on, { yml, files: { [`${MD}/seen/c__ws-e8ff260f.json`]: JSON.stringify({ v: 1, tour: true }) } })
    await start($, clock)
    const ui = await pane($, 'desktop')
    await ui.press({ key: 'tab-Settings' })
    await ui.press({ key: 'mode-toggle' })
    await clock.settle()
    const was = yml.includes('beginner')
    expect(w.ran).toEqual([])
    expect(w.runs).toEqual([])
    expect(w.toasts).toEqual([was ? 'Standard mode is on.' : 'Beginner mode is on.'])
    expect(w.files[YML]).toBe(was ? yml.replace('verbosity: beginner', 'verbosity: standard') : `${yml}verbosity: beginner\n`)
    expect(await label(ui, 'mode-toggle')).toBe(was ? 'Switch to Beginner' : 'Switch to Standard')   // drawn at once, not at the next tick
    await ui.press({ key: 'mode-toggle' })
    await clock.settle()
    expect(w.files[YML]).toBe(was ? yml : `${yml}verbosity: standard\n`)                               // and back
    w.writeFails = true
    await ui.press({ key: 'mode-toggle' })
    await clock.settle()
    expect(w.toasts.at(-1)).toBe('That could not be saved. Try again.')
    await ui.unmount()
  })

for (const surface of SURFACES)
  test(`${surface} pane: What the words mean lists every glossary entry, the term bold, its plain line, its picture dim`, async ($, on) => {
    const { clock } = beginnerWorld(on, { files: { [`${MD}/seen/c__ws-e8ff260f.json`]: JSON.stringify({ v: 1, tour: true }) } })
    await start($, clock)
    const ui = await pane($, surface)
    await ui.press({ key: 'tab-Settings' })
    expect(await ui.find({ type: 'Text', text: GLOSSARY.pane.plain })).toBeFalsy()
    await ui.press({ key: 'words-toggle' })
    expect(await ui.drawn()).toBeTruthy()
    expect(await label(ui, 'words-toggle')).toBe('Hide')
    const shown = []
    for (let i = 0; ; i++) {
      const box = await ui.find({ key: `word-${i}` })
      if (!box) break
      const [t, p, pic] = box.children
      expect(t.props.bold).toBe(true)
      expect(pic.props.dimColor).toBe(true)
      shown.push({ term: t.children[0], plain: p.children[0], picture: pic.children[0] })
    }
    expect(shown).toEqual(Object.values(GLOSSARY).map(({ term, plain, picture }) => ({ term, plain, picture })))
    await ui.press({ key: 'words-toggle' })
    expect(await ui.find({ key: 'word-0' })).toBeFalsy()
    await ui.unmount()
  })

test('a flip in workspace.yml between two ticks changes the band and the tab row, both ways, with no reload; an open tab that goes falls back to Workspace', async ($, on) => {
  const { w, clock } = beginnerWorld(on, { yml: 'layout: 2\nset_up_by: workspace-superengine\n',
    files: { [`${MD}/seen/c__ws-e8ff260f.json`]: JSON.stringify({ v: 1, tour: true }) } })
  await start($, clock)
  const b = await band($, 'terminal')
  const p = await pane($, 'terminal')
  const state = async () => [(await b.findAll({ type: 'Button' })).length, await tabsOf(p), (await p.find({ type: 'Button', key: `tab-Workspace` }))?.props.variant]
  expect(await state()).toEqual([3, ALL, 'primary'])
  await p.press({ key: 'tab-Health' })
  w.files[YML] = 'layout: 2\nverbosity: beginner # flipped\n'
  await clock.advance(30_000)
  expect(await state()).toEqual([4, ['Workspace', 'Tasks', 'Approve 3', 'Settings'], 'primary'])   // Health went: back to Workspace
  await p.press({ key: 'tab-Approve' })
  Object.assign(w.files, snapshot(0))
  await clock.advance(30_000)
  expect(await state()).toEqual([4, ['Workspace', 'Tasks', 'Settings'], 'primary'])                 // nothing waits: Approve goes
  w.files[YML] = 'layout: 2\nverbosity: standard\n'
  await clock.advance(30_000)
  expect(await state()).toEqual([3, ['Workspace', 'Tasks', 'Approve', 'Fewzhun', 'Health', 'Settings'], 'primary'])
  expect(await b.find({ type: 'Text', text: /^Next: / })).toBeFalsy()
  await b.unmount()
  await p.unmount()
})

// ---- E: first-time help ----

const SEEN = `${MD}/seen/${wsKey(ROOT)}.json`
const seenFile = (w: any) => JSON.parse(w.files[SEEN] ?? 'null')

test('seenOf and mergeSeen: missing or corrupt reads as zero and false; tour is OR-ed, every count the larger', () => {
  const zero = { v: 1, tour: false, closeout: 0, cont: 0, intro: 0 }
  for (const bad of [null, 'x', [], 7, { tour: 'yes', closeout: 'many', cont: null, intro: NaN }]) expect(seenOf(bad)).toEqual(zero)
  expect(seenOf({ v: 1, tour: true, closeout: 2, cont: 1, intro: 3, extra: 1 })).toEqual({ v: 1, tour: true, closeout: 2, cont: 1, intro: 3 })
  const stored = { v: 1 as const, tour: true, closeout: 5, cont: 0, intro: 2 }
  expect(mergeSeen(stored, { tour: false, closeout: 2, cont: 1 })).toEqual({ v: 1, tour: true, closeout: 5, cont: 1, intro: 2 })
  expect(mergeSeen(zero as any, { tour: true })).toMatchObject({ tour: true })
})

let tourSeen: string | undefined
for (const surface of SURFACES)
  test(`${surface} pane: the tour shows four steps above the tabs, Next then Got it; Got it writes tour true and it goes`, async ($, on) => {
    const { w, clock } = beginnerWorld(on)
    await start($, clock)
    const ui = await pane($, surface)
    const steps: string[][] = []
    for (let i = 0; i < 4; i++) {
      expect(await ui.drawn()).toBeTruthy()
      const card = await ui.find({ key: 'tour' })
      steps.push(card.children.filter((n: any) => n.type === 'Text').map((n: any) => n.children[0]))
      expect(await label(ui, 'tour-next')).toBe(i === 3 ? 'Got it' : 'Next')
      expect(await label(ui, 'tour-skip')).toBe('Skip')
      if (i < 3) await ui.press({ key: 'tour-next' })
    }
    expect(steps).toEqual([
      ['Welcome. This is your workspace.', GLOSSARY.workspace.plain],
      ['You work in sessions.', GLOSSARY.session.plain, 'When you finish, press Closeout. It saves what you did.'],
      ['Closeout leaves a handoff.', GLOSSARY.handoff.plain],
      ['Stuck? Press ? on the band above the message box. To turn this extra help off, open Settings here.']])
    // above the tabs: the card comes before the tab row in the pane's column
    const order = (await ui.drawn()).children.map((n: any) => n.props?.key)
    expect(order.indexOf('tour')).toBe(order.indexOf('tabs') - 1)
    expect(w.files[SEEN] === undefined || seenFile(w).tour === false).toBe(true)
    await ui.press({ key: 'tour-next' })
    await clock.settle()
    expect(seenFile(w).tour).toBe(true)
    expect(await ui.find({ key: 'tour' })).toBeFalsy()
    await clock.advance(30_000)
    expect(await ui.find({ key: 'tour' })).toBeFalsy()
    await ui.unmount()
    tourSeen = w.files[SEEN]
  })

test('Skip ends the tour at any step and writes tour true', async ($, on) => {
  const { w, clock } = beginnerWorld(on)
  await start($, clock)
  const ui = await pane($, 'terminal')
  await ui.press({ key: 'tour-next' })
  await ui.press({ key: 'tour-skip' })
  await clock.settle()
  expect(seenFile(w).tour).toBe(true)
  expect(await ui.find({ key: 'tour' })).toBeFalsy()
  await ui.unmount()
})

test('the tour is not shown again in a new session of the same workspace', async ($, on) => {
  expect(tourSeen).toBeTruthy()
  const { clock } = world(on, { sid: SID2, files: { ...SET_UP, [YML]: BEGIN, [SEEN]: tourSeen! } })
  await start($, clock)
  const ui = await pane($, 'desktop')
  expect(await ui.drawn()).toBeTruthy()
  expect(await ui.find({ key: 'tour' })).toBeFalsy()
  await ui.unmount()
})

test('the tour is shown in another workspace, which has its own seen file', async ($, on) => {
  const ROOT2 = 'C:/ws2'
  const { w, clock } = world(on, { sid: SID2, root: 'C:\\ws2', files: { [`${ROOT2}/CLAUDE.md`]: '#', [`${ROOT2}/.claude/rules/overrides.md`]: '#',
    [`${ROOT2}/.claude/workspace.yml`]: BEGIN, [SEEN]: tourSeen! } })
  await start($, clock)
  const ui = await pane($, 'desktop')
  expect(await ui.find({ key: 'tour' })).toBeTruthy()
  await ui.press({ key: 'tour-skip' })
  await clock.settle()
  expect(JSON.parse(w.files[`${MD}/seen/${wsKey(ROOT2)}.json`]!).tour).toBe(true)
  await ui.unmount()
})

test('first presses: Close out and Close out and continue each toast three times per workspace, then never; the press itself is as before', async ($, on) => {
  const { w, clock } = beginnerWorld(on, { files: { [SEEN]: JSON.stringify({ v: 1, tour: true }) } })
  await start($, clock)
  const ui = await band($, 'terminal')
  const pick = async (key: string) => { await ui.press({ key: 'band-closeout' }); await ui.press({ key }) }
  for (let i = 0; i < 4; i++) await pick('band-save-btn')
  await clock.settle()
  expect(w.toasts).toEqual(Array(3).fill('Closeout saves what you did in this session, so the next one can pick it up.'))
  expect(w.ran).toEqual(Array(4).fill('workspace-superengine:session-closeout'))
  expect(seenFile(w)).toMatchObject({ closeout: 3, cont: 0 })
  for (let i = 0; i < 4; i++) await pick('band-cont-btn')
  await clock.settle()
  expect(w.ran.slice(4)).toEqual(Array(4).fill('workspace-superengine:session-continue'))
  expect(w.toasts.slice(3)).toEqual(Array(3).fill('Continue saves this session and gets the next one ready for you.'))
  expect(w.toastOpts).toEqual(Array(6).fill({ timeoutMs: 8000 }))   // pass 12: each stays 8 s
  expect(seenFile(w)).toMatchObject({ closeout: 3, cont: 3 })
  await ui.unmount()
  tourSeen = w.files[SEEN]
})

test('first presses: the count survives a new session, and a larger stored count is never lowered', async ($, on) => {
  // a new session reads closeout 3: no toast at all
  const a = beginnerWorld(on, { files: { [SEEN]: tourSeen! } })
  await start($, a.clock)
  const p = await pane($, 'desktop')
  await p.press({ key: 'ws-save-btn' })
  await a.clock.settle()
  expect(a.w.toasts).toEqual([])
  expect(a.w.ran).toEqual(['workspace-superengine:session-closeout'])
  // another session raised closeout to 9 after this one read 3: a press here writes the larger, never 3 or 4
  a.w.files[SEEN] = JSON.stringify({ v: 1, tour: true, closeout: 9, cont: 1, intro: 0 })
  await p.press({ key: 'ws-save-btn' })
  await a.clock.settle()
  expect(seenFile(a.w)).toMatchObject({ closeout: 9, cont: 1 })
  await p.unmount()
})

test('first presses: a stored count of 1 with another session raising it meanwhile: the merge keeps the larger', async ($, on) => {
  const { w, clock } = beginnerWorld(on, { files: { [SEEN]: JSON.stringify({ v: 1, tour: true, closeout: 1 }) } })
  await start($, clock)
  w.files[SEEN] = JSON.stringify({ v: 1, tour: true, closeout: 5 })   // written by another session after this one read 1
  const ui = await band($, 'terminal')
  await ui.press({ key: 'band-closeout' })
  await ui.press({ key: 'band-save-btn' })                             // shows its hint (memory read 1), writes 2
  await clock.settle()
  expect(w.toasts).toHaveLength(1)
  expect(seenFile(w).closeout).toBe(5)
  await ui.unmount()
})

const lines = [GLOSSARY.session.plain, GLOSSARY.side.plain, GLOSSARY.handoff.plain]
for (const [intro, shows] of [[0, true], [2, true], [3, false]] as const)
  test(`first use: with ${intro} earlier beginner sessions the Workspace tab ${shows ? 'shows' : 'does not show'} the glossary lines; the session counts once`, async ($, on) => {
    const { w, clock } = beginnerWorld(on, { files: { [SEEN]: JSON.stringify({ v: 1, tour: true, intro }) } })
    await start($, clock)
    for (const surface of SURFACES) {
      const ui = await pane($, surface)
      expect(await ui.drawn()).toBeTruthy()
      const ws = await ui.find({ key: 'ws' })
      const dims = ws.children.filter((n: any) => n.type === 'Text' && n.props.dimColor).map((n: any) => n.children[0])
      expect(dims).toEqual(shows ? lines.slice(0, 2) : [])
      // each line sits right under its row: This session, then Side sessions
      if (shows) {
        const at = (t: string) => ws.children.findIndex((n: any) => JSON.stringify(n).includes(t))
        expect(at(GLOSSARY.session.plain)).toBe(at('This session') + 1)
        expect(at(GLOSSARY.side.plain)).toBe(at('Side sessions') + 1)
      }
      expect(!!(await ui.find({ type: 'Text', text: GLOSSARY.handoff.plain }))).toBe(shows)
      await ui.unmount()
      await clock.advance(30_000)
    }
    await clock.settle()
    expect(seenFile(w).intro).toBe(intro + 1)
  })

test('standard mode: no tour, no first-use lines, no hint toasts, and the seen file is neither read nor written', async ($, on) => {
  const { w, clock } = beginnerWorld(on, { yml: 'layout: 2\nset_up_by: workspace-superengine\n' })
  await start($, clock)
  const ui = await pane($, 'desktop')
  expect(await ui.find({ key: 'tour' })).toBeFalsy()
  for (const t of lines) expect(await ui.find({ type: 'Text', text: t })).toBeFalsy()
  await ui.press({ key: 'ws-save-btn' })
  await ui.press({ key: 'ws-cont-btn' })
  await clock.advance(60_000)
  expect(w.toasts).toEqual([])
  expect(w.reads.filter((r: string) => r.includes('/seen/'))).toEqual([])
  expect(w.writes.filter((r: string) => r.includes('/seen/'))).toEqual([])
  await ui.unmount()
})

// ---- pass 12: beginner mode only in a real workspace; the Mode section only where setup is offered ----

test('pass 12 modeIn: beginner only with layout ok and not the home folder or a drive root; standard everywhere else', () => {
  expect(modeIn('beginner', 'ok', 'C:/ws', HOME)).toBe('beginner')
  expect(modeIn('standard', 'ok', 'C:/ws', HOME)).toBe('standard')
  for (const setup of ['foreign', 'not-set-up', 'old-layout'] as const) expect(modeIn('beginner', setup, 'C:/ws', HOME)).toBe('standard')
  for (const root of [HOME, 'C:/', 'C:', '/', 'c:\\users\\pat\\']) expect(modeIn('beginner', 'ok', root, HOME)).toBe('standard')
})

const shape = (at: string, layout: number, v: string) => ({ [`${at}/CLAUDE.md`]: '#', [`${at}/.claude/rules/overrides.md`]: '#',
  [`${at}/.claude/workspace.yml`]: `layout: ${layout}\nset_up_by: workspace-superengine\nverbosity: ${v}\n` })
/** Where, the session root (absent: C:\ws), the folder the files sit in, its files for a verbosity, Mode section shown. */
type Place = [string, string | undefined, string, (v: string) => Record<string, string>, boolean]
const PLACES: Place[] = [
  ['a foreign folder', undefined, ROOT, v => ({ ...shape(ROOT, 2, v), [`${ROOT}/firm.config.json`]: '{}' }), false],
  ['a folder not set up', undefined, ROOT, v => ({ [YML]: `layout: 2\nverbosity: ${v}\n` }), false],
  ['an old layout', undefined, ROOT, v => shape(ROOT, 1, v), true],
  ['the home folder', 'C:\\Users\\pat', HOME, v => shape(HOME, 2, v), false],
  ['a drive root', 'C:\\', 'C:', v => shape('C:', 2, v), false],
]
/** Another window holds each place's lease, so nothing here changes between ticks. */
const placeWorld = (on: any, [, root, at, files]: Place, v: string) => world(on, { ...(root ? { root } : {}),
  files: { ...files(v), [`${MD}/leases/${wsKey(at)}.json`]: JSON.stringify({ owner: 'z9z9z9z9-other', expires: T0 + 864e6 }) } })

for (const place of PLACES)
  test(`pass 12: in ${place[0]}, verbosity: beginner draws exactly what standard draws, starts nothing, never reads or writes the seen file`, async ($, on) => {
    const { w, clock } = placeWorld(on, place, 'standard')
    await start($, clock)
    await clock.advance(30_000)
    const draw = async () => {
      const out: unknown[] = []
      for (const surface of SURFACES) {
        const b = await band($, surface)
        out.push(await b.drawn())
        await b.unmount()
        const p = await pane($, surface)
        for (const t of ['Workspace', 'Tasks', 'Approve', 'Fewzhun', 'Health', 'Settings']) {
          await p.press({ key: `tab-${t}` })
          out.push(await p.drawn())
        }
        await p.unmount()
      }
      return JSON.stringify(out).replace(/"handle":\d+/g, '"handle":0')   // a press handle is new on every draw
    }
    const standard = await draw()
    Object.assign(w.files, place[3]('beginner'))
    const n = w.reads.length
    await clock.advance(30_000)
    expect(w.reads.slice(n).some(r => r.endsWith('/.claude/workspace.yml'))).toBe(true)   // the beginner file was read
    // pass 12b: an old layout's Mode line and button tell the beginner setting (3 surfaces); all else draws as standard
    let drawn = await draw()
    if (place[0] === 'an old layout') {
      for (const [b, s] of [[BEGINNER.modeOnOld, MODE.standardOn], [BEGINNER.toStandard, MODE.toBeginner]] as [string, string][]) {
        expect(drawn.split(b).length - 1).toBe(3)
        drawn = drawn.replaceAll(b, s)
      }
    }
    expect(drawn).toBe(standard)
    await clock.advance(30_000)
    expect(w.reads.filter(r => r.includes('/seen/'))).toEqual([])
    expect(w.writes.filter(r => r.includes('/seen/'))).toEqual([])
    expect(w.ran).toEqual([])
    expect(w.runs).toEqual([])
    expect(w.toasts).toEqual([])
  })

for (const place of [...PLACES, ['a set-up workspace', undefined, ROOT, (v: string) => shape(ROOT, 2, v), true] as Place])
  test(`pass 12: in ${place[0]} the Settings tab ${place[4] ? 'has' : 'has no'} Mode section, in either verbosity`, async ($, on) => {
    const { w, clock } = placeWorld(on, place, 'standard')
    await start($, clock)
    for (const v of ['standard', 'beginner']) {
      Object.assign(w.files, place[3](v))
      await clock.advance(30_000)
      for (const surface of SURFACES) {
        const ui = await pane($, surface)
        await ui.press({ key: 'tab-Settings' })
        expect(await ui.drawn()).toBeTruthy()
        const keys = (await ui.findAll({})).map((x: any) => x.key).filter((k: any) => ['mode', 'more-tabs', 'words', 'band-details', 'help'].includes(k))
        const beginnerHere = v === 'beginner' && place[0] === 'a set-up workspace'
        expect(keys).toEqual(!place[4] ? ['band-details', 'help'] : beginnerHere ? ['mode', 'more-tabs', 'words', 'band-details', 'help'] : ['mode', 'band-details', 'help'])
        expect(!!(await ui.find({ type: 'Button', key: 'mode-toggle' }))).toBe(place[4])
        await ui.unmount()
      }
    }
  })

// pass 12b: the Mode section tells the setting, not what is drawn
const OLD_YML: [string, string, string, string][] = [
  ['beginner', 'layout: 1\nset_up_by: workspace-superengine\nverbosity: beginner\n', BEGINNER.modeOnOld, BEGINNER.toStandard],
  ['standard', 'layout: 1\nset_up_by: workspace-superengine\nverbosity: standard\n', MODE.standardOn, MODE.toBeginner],
  ['no verbosity key', 'layout: 1\nset_up_by: workspace-superengine\n', MODE.standardOn, MODE.toBeginner],
]
for (const surface of SURFACES)
  test(`pass 12b: ${surface} pane, old layout: the Mode line and button follow the verbosity setting (beginner, standard, no key)`, async ($, on) => {
    const { w, clock } = placeWorld(on, PLACES.find(p => p[0] === 'an old layout')!, 'standard')
    await start($, clock)
    for (const [, yml, line, button] of OLD_YML) {
      w.files[YML] = yml
      await clock.advance(30_000)
      const ui = await pane($, surface)
      await ui.press({ key: 'tab-Settings' })
      expect(await ui.drawn()).toBeTruthy()
      const lines = [MODE.standardOn, BEGINNER.modeOn, BEGINNER.modeOnOld]
      for (const l of lines) expect(!!(await ui.find({ type: 'Text', text: l }))).toBe(l === line)
      expect(await label(ui, 'mode-toggle')).toBe(button)
      await ui.unmount()
    }
  })

// pass 12c: an old layout with Checkpoint.md and no workspace.yml has no setting to change, so no Mode section
const NO_YML: Place = ['an old layout with no workspace.yml', undefined, ROOT,
  () => ({ [`${ROOT}/CLAUDE.md`]: '#', [`${ROOT}/.claude/rules/overrides.md`]: '#', [`${ROOT}/Checkpoint.md`]: '# Checkpoint\n' }), false]
for (const surface of SURFACES)
  test(`pass 12c: ${surface} pane, an old layout with no workspace.yml draws Settings with no Mode section; once the file exists it shows`, async ($, on) => {
    const { w, clock } = placeWorld(on, NO_YML, 'standard')
    await start($, clock)
    const keys = async (ui: any) => (await ui.findAll({})).map((x: any) => x.key).filter((k: any) => ['mode', 'more-tabs', 'words', 'band-details', 'help'].includes(k))
    let ui = await pane($, surface)
    expect(await ui.find({ type: 'Text', text: 'Needs a quick upgrade' })).toBeTruthy()   // the old layout, not foreign
    await ui.press({ key: 'tab-Settings' })
    expect(await ui.drawn()).toBeTruthy()
    expect(await keys(ui)).toEqual(['band-details', 'help'])
    expect(await ui.find({ type: 'Button', key: 'mode-toggle' })).toBeFalsy()
    await ui.unmount()
    w.files[YML] = 'layout: 1\nset_up_by: workspace-superengine\n'
    await clock.advance(30_000)
    ui = await pane($, surface)
    await ui.press({ key: 'tab-Settings' })
    expect(await keys(ui)).toEqual(['mode', 'band-details', 'help'])
    expect(await label(ui, 'mode-toggle')).toBe(MODE.toBeginner)
    await ui.unmount()
  })

// pass 12c: the first-press help follows the drawn mode, not the setting. The old-layout band has no Closeout button
// (Upgrade and Workspace only), so only the pane's button can be pressed there.
test('pass 12c: an old layout with verbosity: beginner: the pane Close out and Close out and continue press as in standard, no toast, the seen file neither read nor written', async ($, on) => {
  const { w, clock } = placeWorld(on, PLACES.find(p => p[0] === 'an old layout')!, 'beginner')
  await start($, clock)
  const b = await band($, 'terminal')
  expect((await b.findAll({ type: 'Button' })).map((x: any) => x.props.label)).toEqual(['Upgrade', 'Workspace'])
  await b.unmount()
  const ui = await pane($, 'terminal')
  expect(await label(ui, 'ws-save-btn')).toBe('Close out')
  await ui.press({ key: 'ws-save-btn' })
  await clock.settle()
  expect(w.session().closeout_pressed).toBe(true)
  expect(await label(ui, 'ws-cont-btn')).toBe('Close out and continue')
  await ui.press({ key: 'ws-cont-btn' })
  await clock.settle()
  expect(w.ran).toEqual(['workspace-superengine:session-closeout', 'workspace-superengine:session-continue'])
  expect(w.toasts).toEqual([])
  expect(w.reads.filter(r => r.includes('/seen/'))).toEqual([])
  expect(w.writes.filter(r => r.includes('/seen/'))).toEqual([])
  await ui.unmount()
})

test('pass 12: the fourth ? line points to Settings, and its What the words mean section is there in beginner mode', async ($, on) => {
  const { clock } = beginnerWorld(on, { files: { [SEEN]: JSON.stringify({ v: 1, tour: true }) } })
  await start($, clock)
  const b = await band($, 'terminal')
  await b.press({ key: 'band-help' })
  expect(await b.find({ type: 'Text', text: 'Words like session and handoff are explained in Workspace, under Settings.' })).toBeTruthy()
  await b.unmount()
  const p = await pane($, 'terminal')
  await p.press({ key: 'tab-Settings' })
  const words = await p.find({ key: 'words' })
  expect(JSON.stringify(words)).toContain('WHAT THE WORDS MEAN')
  await p.press({ key: 'words-toggle' })
  expect(await p.find({ key: 'word-0' })).toBeTruthy()
  await p.unmount()
})

// ---- pass 12: the test gaps ----

test('pass 12: a session file holding more: true is read back: Fewzhun and Health show with no press', async ($, on) => {
  expect(sessionOf({ more: true }, SID, ROOT).more).toBe(true)
  const { clock } = beginnerWorld(on, { files: { [SEEN]: JSON.stringify({ v: 1, tour: true }), [`${MD}/sessions/${SID}.json`]: sessionJson({ more: true }) } })
  await start($, clock)
  const ui = await pane($, 'terminal')
  expect(await tabsOf(ui)).toEqual(ALL)
  await ui.press({ key: 'tab-Settings' })
  expect(await label(ui, 'more-toggle')).toBe('Show less')
  await ui.unmount()
})

test('pass 12: the glossary pin: the six entries exactly as copied on 12.12.26 (update this pin on purpose with any GLOSSARY change)', () => {
  expect(GLOSSARY).toEqual({
    workspace: { term: 'Workspace', plain: 'The folder Claude lives in and learns from: your notes, rules and files.',
      picture: 'Because it is all in one place, Claude can read it and pick up where you left off. "The folder is the AI."', check: false },
    session: { term: 'Session', plain: 'One working conversation with Claude, start to finish.',
      picture: 'Short sessions with a clean ending beat one endless chat.', check: false },
    startCloseout: { term: 'Session start / closeout',
      plain: 'Two short commands that open and close a session on purpose. Start reads where you left off. Closeout writes it down for next time.',
      picture: 'Skip start and it still works; it just walks in with no memory of yesterday.', check: false },
    handoff: { term: 'Handoff file', plain: 'The note closeout leaves for your next session: what got done, what is next.',
      picture: 'Seeing "open handoff" is not an error. It is your next session\'s to-do list.', check: false },
    side: { term: 'Side session', plain: 'A separate session your main session starts to take on one task. It runs on its own and reports back when it finishes.',
      picture: 'You can open it and talk to it like any other session.', check: true },
    pane: { term: 'Pane', plain: 'A panel inside the app window, beside the chat: a file, a browser, a terminal.',
      picture: 'Like a pane of glass in a window.', check: false },
  })
  expect(Object.keys(GLOSSARY)).toEqual(['workspace', 'session', 'startCloseout', 'handoff', 'side', 'pane'])
})

test('pass 12: the beginner lamps alt says an unknown tasks count as standard does, in the same place', () => {
  const k = (o: Partial<Counts>): Counts => ({ approve: 3, approveChecked: true, fewzhun: true, fewzhunOld: false, tasks: 5, tasksWhy: null,
    waits: 0, close: 1, closed: false, step: 1, ...o })
  for (const [c, std, beg] of [
    [k({}), '3 to approve, 5 tasks open, 1 to close out.', '3 waiting for your OK, 5 tasks to do, 1 to save.'],
    [k({ tasks: null }), '3 to approve, tasks not known yet, 1 to close out.', '3 waiting for your OK, tasks not known yet, 1 to save.'],
    [k({ approve: null, tasks: null, close: 0 }), 'tasks not known yet, 0 to close out.', 'tasks not known yet, 0 to save.'],
    [k({ approve: null, tasks: 1 }), '1 task open, 1 to close out.', '1 task to do, 1 to save.'],
  ] as const) {
    expect(lampsSlim(c).alt).toBe(std)
    expect(lampsAlt(c)).toBe(std)
    expect(lampsSlim(c, BEGINNER.lamps).alt).toBe(beg)
  }
})
