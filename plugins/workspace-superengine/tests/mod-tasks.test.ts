import { test, expect } from 'claude-code/testing'
import { freshAges, onlyPresses, parseHandoff, answerOf, appsOf, byWeight, isReadTool, projectFor, trackerDeclined, trackerListOf, trackerOf, withBlock, wsKey } from '../hooks/mod/logic'
import { TASKS as W, TRACKER as TR } from '../hooks/mod/words'
import { HOME, LEASE_PATH, ROOT, SET_UP, SID, SID2, SURFACES, T0, WSKEY, band, handoff, item, label, pane, start, world } from './mod-world'
import type { Run } from './mod-world'

// The Tasks tab (hooks/mod/tasks.ts; Joe, 12.30.26): Start sends a task to the chat, Done ticks it off, Undo brings it
// back, and the ages keep up with the calendar. The script is answered here; scripts/suggestions.py --selftest covers it.

const HAND = `${ROOT}/handoff.md`
const HELD = { [LEASE_PATH]: JSON.stringify({ owner: SID2, expires: T0 + 864e6 }) }   // another window is the runner
const out = (o: unknown): Run => ({ exitCode: 0, stdout: JSON.stringify(o) + '\n', stderr: '' })
const id = (n: number) => `OI-a1b2c3d4-${n}`

/** A workspace with tasks and a stand-in for suggestions.py that writes handoff.md again, as the real one does. */
function desk(on: any, o: { tasks?: number[]; yml?: string; answer?: () => Run; hold?: (clock: any) => Promise<void>; files?: Record<string, string>; undo?: boolean; promptHold?: () => Promise<unknown>; tools?: any; mcp?: any } = {}) {
  let open = o.tasks ?? [1, 2, 3]
  const all = [...open], text = () => handoff(open.map(n => item(n)))
  const files = { ...SET_UP, ...HELD, [HAND]: text(), ...(o.yml ? { [`${ROOT}/.claude/workspace.yml`]: o.yml } : {}), ...(o.files ?? {}) }
  const made = world(on, { files, ...(o.promptHold ? { promptHold: o.promptHold } : {}), tools: o.tools, mcp: o.mcp, run: async argv => {
    const at = argv.indexOf('suggestions'), cmd = argv[at + 1]
    if (at < 0 || (cmd !== 'done' && cmd !== 'notdone')) return { exitCode: 0, stdout: '', stderr: '' }
    if (o.hold) await o.hold(made.clock)
    if (o.answer) return o.answer()
    open = all.filter(n => (id(n) === argv[at + 3] ? cmd === 'notdone' : open.includes(n)))
    made.w.files[HAND] = text()
    return out({ ok: true, id: argv[at + 3], done: cmd === 'done', undo: cmd === 'done' && o.undo !== false })
  } })
  return { ...made, did: () => made.w.runs.map(r => r.argv.slice(r.argv.indexOf('suggestions'))).filter(a => a[1] === 'done' || a[1] === 'notdone') }
}
const openTab = async ($: any, clock: any, surface: any) => { const ui = await pane($, surface); await ui.press({ key: 'tab-Tasks' }); await clock.settle(); return ui }
const has = async (ui: any, text: string | RegExp) => !!(await ui.find({ type: 'Text', text }))

for (const surface of SURFACES)
  test(`${surface}: each task is its own framed card, Start and Done under its text, with its priority and age; at most five, and no intro in standard mode`, async ($, on) => {
    const { clock } = desk(on, { tasks: [1, 2, 3, 4, 5, 6] })
    await start($, clock)
    const ui = await openTab($, clock, surface)
    expect(await ui.drawn()).toBeTruthy()
    for (const n of [1, 5]) {
      const box = await ui.find({ key: `task-${id(n)}` })
      expect(box.children.map((c: any) => c.type)).toEqual(['Text', 'Box'])             // the text, then one slim line
      expect(box.props.borderStyle).toBe('round')
      expect(box.children[1].children.map((c: any) => c.type)).toEqual(['Button', 'Button', 'Text'])
      expect(await label(ui, `task-start-${id(n)}`)).toBe('Start')
      expect(await label(ui, `task-done-${id(n)}`)).toBe('Done')
    }
    expect(await label(ui, `task-done-${id(6)}`)).toBeUndefined()
    expect(await has(ui, '1 more in the handoff')).toBe(true)
    expect(await has(ui, W.intro)).toBe(false)
    await ui.unmount()
  })

test('Start: one prompt with the task and its id goes to the chat, and it counts as work in this session', async ($, on) => {
  const { w, clock, did } = desk(on)
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  await clock.advance(5_000)
  await ui.press({ key: `task-start-${id(2)}` })
  await clock.settle()
  expect(w.submits.map((e: any) => e.text)).toEqual([W.startText('Task 2', id(2))])
  expect(w.submits[0].origin).toMatchObject({ kind: 'plugin' })
  expect(w.submits[0].origin.asUser).toBeUndefined()            // these are not words the person typed
  expect(w.toasts).toEqual([W.sent])
  expect(w.session()).toMatchObject({ prompts: 1, last_prompt_ts: T0 + 5_000 })
  expect(did()).toEqual([])                                     // starting is not finishing
  const b = await band($, 'terminal')
  expect(JSON.stringify(await b.drawn(), (k, v) => (k === 'handle' ? undefined : v))).toContain(' 1 to close out ')
  await b.unmount()
  await ui.unmount()
})

test('Start while Claude is working: that button says Queued, and Done, Undo and other Starts still work', async ($, on) => {
  let free = () => {}
  const idle = new Promise<void>(r => { free = r })
  const { w, clock, did } = desk(on, { promptHold: () => idle })     // the engine waits for idle
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  await ui.press({ key: `task-start-${id(1)}` })
  expect(await label(ui, `task-start-${id(1)}`)).toBe('Queued')
  expect(await label(ui, `task-done-${id(1)}`)).toBe('Done')
  await ui.press({ key: `task-start-${id(1)}` })                // a second press sends nothing more
  await ui.press({ key: `task-start-${id(3)}` })
  await ui.press({ key: `task-done-${id(2)}` })
  await clock.settle()
  expect(did()).toHaveLength(1)
  expect(await label(ui, 'task-undo')).toBe('Undo')
  expect(w.toasts).toEqual([])
  free()
  for (let i = 0; i < 20 && w.toasts.length < 2; i++) { await Promise.resolve(); await clock.settle() }
  expect(w.submits.map((e: any) => e.text)).toEqual([W.startText('Task 1', id(1)), W.startText('Task 3', id(3))])
  expect(w.toasts).toEqual([W.sent, W.sent])
  expect(await label(ui, `task-start-${id(1)}`)).toBe('Start')
  await ui.unmount()
})

test('Done on a task other notes had closed already: it leaves the list, with no Undo to offer', async ($, on) => {
  const { clock } = desk(on, { undo: false })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  await ui.press({ key: `task-done-${id(1)}` })
  await clock.settle()
  expect(await has(ui, 'Done: "Task 1"')).toBe(true)
  expect(await label(ui, 'task-undo')).toBeUndefined()
  await ui.unmount()
})

test('notes that hold only presses, from a window nobody typed in, are no session left open', async ($, on) => {
  const notes = (transcript: string, lines: string[]) => ['---', 'format: 1', `session_id: ${SID2}`, 'status: in-progress', 'updated: 2026-12-09T10:00:00Z', `transcript: ${transcript}`, '---', '',
    '## Decisions', '- none', '## Open items', ...lines, ''].join('\n')
  const tick = `- closes: ${id(1)}: done, ticked off in the Workspace pane`
  expect(onlyPresses(notes('none', [tick]))).toBe(true)
  expect(onlyPresses(notes('none', ['- none', '## Suggestions', '- settled: SG-a1b2c3d4-1: no']))).toBe(true)
  expect(onlyPresses(notes('none', [tick, '- [ ] OI-e5f6a7b8-1 (P1) Real work']))).toBe(false)
  expect(onlyPresses(notes('C:/Users/pat/.claude/projects/x/y.jsonl', [tick]))).toBe(false)        // there is a chat to catch up on
  expect(onlyPresses(null)).toBe(false)
  const past = `${ROOT}/sessions/2026-12-09-e5f6a7b8.md`
  const { w, clock } = desk(on, { files: { [past]: notes('none', [tick]) } })
  await start($, clock)
  const ui = await pane($, 'terminal')
  expect((await ui.find({ type: 'Button', key: 'ws-catchup-btn' }))?.props.variant).not.toBe('primary')
  w.files[past] = notes('none', [tick, '- [ ] OI-e5f6a7b8-1 (P1) Real work'])
  await clock.advance(10 * 30_000)
  expect((await ui.find({ type: 'Button', key: 'ws-catchup-btn' }))?.props.variant).toBe('primary')
  await ui.unmount()
})

test('Start that does not enter says so and counts nothing', async ($, on) => {
  const { w, clock } = desk(on)
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  w.dropPrompts = true
  await ui.press({ key: `task-start-${id(1)}` })
  await clock.settle()
  expect(w.toasts).toEqual([W.notSent])
  expect(w.session()?.prompts ?? 0).toBe(0)
  expect(await label(ui, `task-start-${id(1)}`)).toBe('Start')
  await ui.unmount()
})

test('Done: the script ticks it off in this session\'s notes, the task leaves the list and the count at once, Undo brings it back', async ($, on) => {
  const { w, clock, did } = desk(on)
  await start($, clock)
  const ui = await openTab($, clock, 'terminal')
  await ui.press({ key: `task-done-${id(1)}` })
  await clock.settle()
  expect(did()).toEqual([['suggestions', 'done', '-', id(1), '--session', SID]])
  expect(w.runs.at(-1)!.init).toMatchObject({ cwd: ROOT, env: { CLAUDE_PROJECT_DIR: ROOT } })
  expect(await has(ui, 'Done: "Task 1"')).toBe(true)
  expect(await label(ui, `task-done-${id(1)}`)).toBeUndefined()
  expect(await has(ui, 'TASKS OPEN · 2')).toBe(true)
  expect(w.submits).toEqual([])                                 // code writes it: Claude is not asked
  await ui.press({ key: 'task-undo' })
  await clock.settle()
  expect(did().at(-1)).toEqual(['suggestions', 'notdone', '-', id(1), '--session', SID])
  expect(w.toasts).toEqual(['Back on your list: "Task 1"'])
  expect(await ui.find({ key: 'task-last' })).toBeFalsy()
  expect(await label(ui, 'task-undo')).toBeUndefined()
  expect(await label(ui, `task-done-${id(1)}`)).toBe('Done')
  expect(await has(ui, 'TASKS OPEN · 3')).toBe(true)
  await ui.press({ key: `task-done-${id(1)}` })
  await clock.settle()
  expect(await ui.find({ key: 'task-last' })).toBeTruthy()
  await ui.press({ key: 'tab-Tasks' })                          // the ticked card goes once a tab is pressed
  expect(await ui.find({ key: 'task-last' })).toBeFalsy()
  await ui.unmount()
})

for (const n of [1, 3, 5])
  test(`Done on task ${n} of 5: its card stays in its own place with Undo, also after the 30 s ticks (Joe's look, round 5)`, async ($, on) => {
    const { clock } = desk(on, { tasks: [1, 2, 3, 4, 5, 6] })
    await start($, clock)
    const ui = await openTab($, clock, 'desktop')
    const cards = async () => (await ui.findAll({ type: 'Box' })).map((b: any) => String(b.key)).filter((k: string) => /^task-(last|OI-)/.test(k))
    const want = [1, 2, 3, 4, 5].map(i => (i === n ? 'task-last' : `task-${id(i)}`)).concat(`task-${id(6)}`)
    await ui.press({ key: `task-done-${id(n)}` })
    await clock.settle()
    expect(await cards()).toEqual(want)
    await clock.advance(90_000)
    await clock.settle()
    expect(await cards()).toEqual(want)
    const last = await ui.find({ key: 'task-last' })
    expect(last.props.borderStyle).toBe('round')
    expect(last.children[1].children[0].props.label).toBe('Undo')
    await ui.unmount()
  })

test('a refused or failed Done says why and keeps the task; a second press while one is saving does nothing', async ($, on) => {
  const answers: Run[] = [out({ ok: false, reason: "That task isn't in the session notes any more." }), 'reject', { exitCode: 127, stdout: '', stderr: '' }]
  const { w, clock, did } = desk(on, { answer: () => answers.shift()!, hold: c => c.sleep(1_000) })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  for (const [i, want] of ["That task isn't in the session notes any more.", W.failed, W.noScript].entries()) {
    await ui.press({ key: `task-done-${id(1)}` })
    expect(await label(ui, `task-done-${id(1)}`)).toBe(W.saving)
    await ui.press({ key: `task-done-${id(2)}` })
    await clock.advance(1_000)
    await clock.settle()
    expect(did()).toHaveLength(i + 1)
    expect(w.toasts.at(-1)).toBe(want)
    expect(await label(ui, `task-done-${id(1)}`)).toBe('Done')
    expect(await has(ui, /^Done: /)).toBe(false)
  }
  expect(w.submits).toEqual([])
  await ui.unmount()
})

test('beginner mode adds one line on what the buttons do; the last task done leaves "No open tasks." and Undo', async ($, on) => {
  const { clock } = desk(on, { tasks: [1], yml: 'layout: 2\nset_up_by: workspace-superengine\nverbosity: beginner\n' })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  expect(await has(ui, W.intro)).toBe(true)
  await ui.press({ key: `task-done-${id(1)}` })
  await clock.settle()
  expect(await has(ui, 'No open tasks.')).toBe(true)
  expect(await label(ui, 'task-undo')).toBe('Undo')
  await ui.unmount()
})

test('an old layout has no task buttons: its one line stays', async ($, on) => {
  const { clock } = desk(on, { yml: 'layout: 1\n' })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  expect(await has(ui, 'Tasks show here after the upgrade.')).toBe(true)
  expect((await ui.findAll({ type: 'Button' })).filter((b: any) => String(b.key).startsWith('task-'))).toEqual([])
  await ui.unmount()
})

test('freshAges: the days since handoff.md was built are added to every age, and nothing else changes', () => {
  const DAY = 864e5
  const text = ['Mine: - [ ] OI-a1b2c3d4-9 (P1) outside (new today)', handoff(['## Do first (every open P0)', '',
    '- [ ] OI-a1b2c3d4-1 (P0) Fix (open 2 days) it (new today; Main (part 2), a1b2c3d4)', '- [ ] OI-a1b2c3d4-2 (P1) Two (open 1 day)', '- [ ] OI-a1b2c3d4-3 (P2) Three (open 29 days)',
    '- [ ] OI-a1b2c3d4-4 (P2) No age here', '- a note (new today)'])].join('\n')      // built 2026-12-11, T0's day
  const ages = (t: string | null) => parseHandoff(t).items.map(i => i.age)
  expect(freshAges(text, T0)).toBe(text)
  expect(freshAges(text, T0 - 3 * DAY)).toBe(text)                                    // a clock that runs behind
  expect(ages(freshAges(text, T0 + DAY))).toEqual(['open 1 day', 'open 2 days', 'open 30 days', ''])
  expect(ages(freshAges(text, T0 + 18 * DAY))).toEqual(['open 18 days', 'open 19 days', 'open 47 days', ''])
  const later = freshAges(text, T0 + 18 * DAY)!
  expect(later).toContain('OI-a1b2c3d4-1 (P0) Fix (open 2 days) it (open 18 days; Main (part 2), a1b2c3d4)')
  expect(later).toContain('OI-a1b2c3d4-9 (P1) outside (new today)')
  expect(later).toContain('- a note (new today)')
  expect(later).toContain('Built by build_handoff.py on 2026-12-11 from')
  const crlf = text.replace(/\n/g, '\r\n')
  expect(freshAges(crlf, T0 + 18 * DAY)).toBe(later.replace(/\n/g, '\r\n'))
  // UTC days, as the script counts: one minute past midnight is the next day
  expect(ages(freshAges(text, Date.UTC(2026, 11, 12, 0, 1)))[0]).toBe('open 1 day')
  for (const t of [null, '', '# mine\n', '<!-- wsse:handoff:end -->\n<!-- wsse:handoff:start -->', '<!-- wsse:handoff:start -->\nGenerated by hand by Claude: Python could not run.\n- [ ] OI-a1b2c3d4-1 (P0) x\n<!-- wsse:handoff:end -->'])
    expect(freshAges(t, T0 + 18 * DAY)).toBe(t)
})

test('the Tasks tab and the opened handoff show the same age, days after the last closeout', async ($, on) => {
  const { w, clock } = desk(on, { tasks: [1] })
  w.files[HAND] = w.files[HAND]!.replace('on 2026-12-11', 'on 2026-11-23')
  await start($, clock)
  const ui = await openTab($, clock, 'terminal')
  expect(await has(ui, 'P1 · open 18 days')).toBe(true)
  await ui.press({ key: 'tab-Workspace' })
  await ui.press({ key: 'handoff' })
  expect(await ui.find({ type: 'Markdown', text: /Task 1 \(open 18 days\)/ })).toBeTruthy()
  await ui.unmount()
})

// ---- The connected task app (skills/task-tracker; Joe, 12.31.26) ----

const LIST = `${HOME}/.claude/workspace-superengine/tracker/${WSKEY}.json`
const yml = (block: string) => `layout: 2\nset_up_by: workspace-superengine\n${block}`
const YML = `${ROOT}/.claude/workspace.yml`
const NAMED = yml('workspace_name: Bakery\n')
const ticks = async (clock: any, n: number) => { for (let i = 0; i < n; i++) { await clock.advance(30_000); await clock.settle() } }
/** The first-run question's buttons, in order. */
const choices = async (ui: any) => (await ui.findAll({ type: 'Button' })).filter((b: any) => String(b.key).startsWith('tracker-')).map((b: any) => [b.key, b.props.label])
const TRELLO = yml('tracker:\n  status: configured\n  name: Trello   # the app\n  project: Bakery\n  tracking: read\n')
const saved = (n: number, o: Record<string, unknown> = {}) => JSON.stringify({ v: 1, name: 'Trello', place: 'Bakery board', for: 'Bakery', read_at: new Date(T0 - 2 * 3_600_000).toISOString(), total: n,
  items: Array.from({ length: Math.min(n, 50) }, (_, i) => ({ id: `card-${i + 1}`, title: `Card ${i + 1}`, pri: i ? '' : 'High', due: i ? '' : '2027-01-05' })), ...o })

for (const surface of SURFACES)
  test(`${surface}: with an app picked, only its tasks show and count: the tab, Next up, the tile, the band; the session notes' tasks nowhere`, async ($, on) => {
    const { w, clock } = desk(on, { yml: TRELLO, files: { [LIST]: saved(7) } })
    await start($, clock)
    const ui = await openTab($, clock, surface)
    expect(await ui.drawn()).toBeTruthy()
    const cards = async () => (await ui.findAll({ type: 'Box' })).map((b: any) => String(b.key)).filter((k: string) => /^(tracker-card-|task-OI-|tasks$|tracker-where)/.test(k))
    expect(await cards()).toEqual([1, 2, 3, 4, 5].map(i => `tracker-card-${i}`))
    expect(await has(ui, 'Read 2 hr ago \u00b7 Bakery board')).toBe(true)
    expect(await has(ui, 'card-1 \u00b7 High \u00b7 2027-01-05')).toBe(true)
    expect(await has(ui, '2 more in Trello')).toBe(true)
    const said = async (u: any) => JSON.stringify(await u.drawn(), (k, v) => (k === 'handle' ? undefined : v))
    expect(await said(ui)).toContain(surface === 'desktop' ? 'Tasks open: 7 tasks, in Trello.' : 'Tasks open: 7 tasks \u00b7 in Trello')
    await ui.press({ key: 'tab-Workspace' })
    expect(await has(ui, '1. Card 1')).toBe(true)
    expect(await has(ui, '5. Card 5')).toBe(true)
    expect(await has(ui, TR.from('Trello', '2 hr ago'))).toBe(true)
    expect(await said(ui)).not.toMatch(/Task [123]\b/)
    expect(await label(ui, 'handoff')).toBeUndefined()            // the handoff would be a second list
    await ui.unmount()
    const b = await band($, surface), line = await said(b)
    expect(line).toContain(surface === 'desktop' ? '7 tasks open' : ' 7 tasks ')
    expect(line).not.toContain('3 tasks')
    await b.unmount()
    // more than were read: said in every count
    w.files[LIST] = saved(50, { total: 200, more: true })
    await clock.advance(30_000)
    await clock.settle()
    const b2 = await band($, surface)
    expect(await said(b2)).toContain(surface === 'desktop' ? '200+ tasks open' : ' 200+ tasks ')
    await b2.unmount()
  })

test('beginner mode with an app picked: the Next line counts its tasks, and ? says where they are; not read yet, no count is made up', async ($, on) => {
  const { w, clock } = desk(on, { yml: TRELLO.replace('layout: 2', 'layout: 2\nverbosity: beginner'), files: { [LIST]: saved(7) } })
  await start($, clock)
  const b = await band($, 'desktop')
  expect(await has(b, 'Next: you have 7 tasks to do. Ask Claude what to do first.')).toBe(true)
  await b.press({ key: 'band-help' })
  expect(await has(b, 'Tasks to do: your open tasks in Trello.')).toBe(true)
  await b.press({ key: 'band-help' })
  delete w.files[LIST]
  await clock.advance(30_000)
  await clock.settle()
  expect(await has(b, 'Next: tell Claude what you want to work on.')).toBe(true)      // not the notes' 3
  await b.unmount()
  const ui = await pane($, 'terminal')
  expect(await has(ui, 'Tasks open: ? tasks \u00b7 not read yet, in Trello')).toBe(true)
  expect(await has(ui, TR.unread('Trello'))).toBe(true)
  await ui.unmount()
})

test('the app\'s buttons go through the chat: Start sends the task, Done and Refresh run the skill, and the pane changes nothing itself', async ($, on) => {
  const { w, clock, did } = desk(on, { yml: TRELLO, files: { [LIST]: saved(2, { items: [{ id: 'card-1', title: 'Say "hi"\nthen stop' }, { id: 'card-2', title: 'Two' }] }) } })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  await ui.press({ key: 'tracker-start-card-1' })
  await clock.settle()
  expect(w.submits.map((e: any) => e.text)).toEqual([TR.startText("Say 'hi' then stop", 'card-1', 'Trello', false)])
  expect(w.session()).toMatchObject({ prompts: 1 })
  await ui.press({ key: 'tracker-done-card-2' })
  await clock.settle()
  await ui.press({ key: 'tracker-refresh' })
  await clock.settle()
  expect(w.ran).toEqual(['workspace-superengine:task-tracker', 'workspace-superengine:task-tracker'])
  expect(w.ranArgs).toEqual(['done card-2', 'refresh'])
  expect(did()).toEqual([])
  expect(await has(ui, 'Two')).toBe(true)                      // it stays until Claude has read the app again
  w.files[LIST] = saved(1, { items: [{ id: 'card-1', title: 'One left' }] })
  await clock.advance(30_000)
  await clock.settle()
  expect(await has(ui, 'Two')).toBe(false)
  expect(await has(ui, 'One left')).toBe(true)
  await ui.unmount()
})

test('connected with no list yet, an empty app, another app\'s old list, and no app at all', async ($, on) => {
  const { w, clock } = desk(on, { yml: TRELLO })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  expect(await has(ui, TR.unread('Trello'))).toBe(true)
  w.files[LIST] = saved(0)
  await clock.advance(30_000)
  await clock.settle()
  expect(await has(ui, TR.none)).toBe(true)
  w.files[LIST] = saved(2, { name: 'Notion' })
  await clock.advance(30_000)
  await clock.settle()
  expect(await has(ui, TR.unread('Trello'))).toBe(true)
  w.files[`${ROOT}/.claude/workspace.yml`] = yml('linear:\n  status: unset\n')
  await clock.advance(30_000)
  await clock.settle()
  expect(await ui.find({ key: 'tracker-refresh' })).toBeFalsy()
  expect(await has(ui, TR.where)).toBe(true)                      // nobody has picked now, so it asks
  expect(await has(ui, 'TASKS OPEN \u00b7 3') || (await ui.findAll({ type: 'Svg' })).some((s: any) => s.props.alt === 'Tasks open \u00b7 3')).toBe(true)
  await ui.press({ key: 'tracker-connect' })
  await clock.settle()
  expect([w.ran, w.ranArgs, w.toasts]).toEqual([['workspace-superengine:task-tracker'], ['connect change'], [W.sent]])
  await ui.unmount()
})

test('the list\'s file name is the one scripts/tracker_tasks.py --selftest expects, emoji and accent included', () => {
  expect(wsKey('C:\\ws')).toBe(WSKEY)
  expect(wsKey('C:/Users/Pat/Caf\u00e9 \u{1F35E}')).toBe('c__users_pat_caf____-e46280eb')
})

test('which app is on: build_handoff.py\'s rule, and a list with bad rows', () => {
  const name = (y: string | null) => trackerOf(y)?.name ?? null
  expect(name(TRELLO)).toBe('Trello')
  expect(name(TRELLO.replace(/\n/g, '\r\n'))).toBe('Trello')
  expect(trackerOf('linear:\n  # note\n  status: configured\n  tracking: on\n  projects:\n    - name: x\n')).toMatchObject({ name: 'Linear', tracking: 'on' })
  expect(name('jira:\n  tracking: Yes\n')).toBe('Jira')
  expect(name('linear:\n  status: configured\ntracker:\n  status: "configured"\n  name: "Google Sheets"\n')).toBe('Google Sheets')
  expect(name('tracker:\n  status: configured\n')).toBe('Tracker')
  for (const y of [null, '', 'linear:\n  status: unset\n', 'tracker:\n  status: declined\n  name: Trello\n', 'linear:\n  tracking: read\n', 'other:\n  status: configured\n']) expect(trackerOf(y)).toBe(null)
  const cfg = trackerOf(TRELLO)!
  const got = trackerListOf(JSON.parse(saved(1, { items: [{ id: 'a b', title: 'bad id' }, { id: 'ok-1', title: '' }, 'x', { id: 'ok-2', title: 'Good' }, { id: 'ok-2', title: 'Twice' }] })), cfg)
  expect(got?.items.map(i => i.title)).toEqual(['Good'])
  for (const bad of [null, [], { v: 2, name: 'Trello', items: [] }, { v: 1, name: 'Trello' }, { ...JSON.parse(saved(1)), for: 'another-board' }]) expect(trackerListOf(bad, cfg)).toBe(null)
})

// What Linear's own connector lists and answers (the shapes seen live, 12.31.26).
const PROJ = '95ebfb4b-153a-4759-a655-f7df57431fa3', TEAM = '38656347-5e7f-4841-a091-726ec5e5809e', OTHER = '11111111-2222-4333-8444-555555555555'
const LINEAR = ['ListIssues', 'ListTeams', 'ListProjects', 'UpdateIssue'].map(n => ({ name: `mcp__1002552e-71e0__${n}` }))
const project = (id: string, name: string) => ({ id, name, leadTeam: { id: TEAM, name: 'Bakery' } })
const issues = (n: number, more = false) => JSON.stringify({ page: { offset: 0, count: n, hasMore: more }, issues: Array.from({ length: n }, (_, i) =>
  ({ id: `u${i}`, identifier: `BAK-${i + 1}`, title: `Issue ${i + 1}`, priority: i ? 'No priority' : 'Urgent', dueDate: null })) })
const linear = (projects: unknown[], n = 2, more = false) => (_s: string, tool: string) => (tool === 'ListProjects' ? JSON.stringify({ projects }) : tool === 'ListIssues' ? issues(n, more) : null)
const runner = { files: { [LEASE_PATH]: '{}' } }        // no other window holds the lease: this one does the shared work

test('first run: the pane asks once, the Linear project with this workspace\'s name is the first choice, and nothing is connected before a press', async ($, on) => {
  const before = yml('workspace_name: "The Bakery"\nlinear:\n  status: unset\n  team: ""\n')
  const { w, clock } = desk(on, { ...runner, yml: before, tools: () => LINEAR, mcp: linear([project(OTHER, 'Website'), project(PROJ, 'The Bakery!')], 50, true) })
  await start($, clock)
  const ui = await pane($, 'desktop')
  expect(await has(ui, TR.where)).toBe(true)
  expect(await has(ui, TR.looking)).toBe(true)
  await ticks(clock, 6)
  expect([w.files[YML], w.mcps.map(c => c[1])]).toEqual([before, ['ListProjects']])      // found, not connected, not read
  expect(await has(ui, TR.looking)).toBe(false)
  expect(await choices(ui)).toEqual([[`tracker-use-${PROJ}`, 'Linear: The Bakery!'], ['tracker-linear', TR.linearOther], ['tracker-notes', TR.notes], ['tracker-connect', TR.another]])
  expect((await ui.find({ type: 'Button', key: `tracker-use-${PROJ}` })).props.variant).toBe('primary')
  expect(await has(ui, '1. Task 1')).toBe(true)                   // until then the session notes' tasks show
  await ui.press({ key: 'tab-Tasks' })
  expect(await has(ui, TR.where)).toBe(true)
  await ui.press({ key: 'tab-Settings' })
  expect(await has(ui, TR.where)).toBe(false)
  await ui.press({ key: 'tab-Tasks' })
  await ui.press({ key: `tracker-use-${PROJ}` })
  await clock.settle()
  // picking it is also the yes to keeping it updated
  expect(w.files[YML]).toBe(yml(`workspace_name: "The Bakery"\nlinear:\n  status: configured\n  team: 'Bakery'\n  team_id: '${TEAM}'\n  project: 'The Bakery!'\n  project_id: '${PROJ}'\n  tracking: 'on'\n`))
  expect(trackerOf(w.files[YML]!)).toMatchObject({ key: 'linear', tracking: 'on', projectId: PROJ })
  expect(await has(ui, TR.where)).toBe(false)
  expect(await has(ui, 'Issue 1')).toBe(true)
  expect(await has(ui, 'BAK-1 \u00b7 Urgent')).toBe(true)
  expect(await has(ui, 'More in Linear')).toBe(true)
  expect(await has(ui, 'Task 1')).toBe(false)
  expect(w.mcps.filter(c => c[1] === 'ListIssues')[0]).toMatchObject(['1002552e-71e0', 'ListIssues', { view: { type: 'Project', projectId: PROJ } }])
  expect(w.mcps.every(c => isReadTool(c[1]))).toBe(true)
  // the notes' three open tasks would be out of sight: Claude offers them once, in the chat
  expect([w.ran, w.ranArgs, w.submits]).toEqual([['workspace-superengine:task-tracker'], ['leftover'], []])
  expect(w.toasts).toEqual([TR.saved, TR.bring('Linear')])
  await ui.press({ key: 'tracker-start-BAK-2' })
  await clock.settle()
  expect(w.submits[0].text).toContain('Mark it started there.')
  await ticks(clock, 8)
  expect(await has(ui, TR.where)).toBe(false)
  expect(w.ranArgs).toEqual(['leftover'])
  await ui.unmount()
})

test('first run, "Just my session notes": noted, never asked again, no app is looked for, and Change stays', async ($, on) => {
  const { w, clock } = desk(on, { ...runner, tools: () => LINEAR, mcp: linear([project(PROJ, 'Bakery')]) })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  await ui.press({ key: 'tracker-notes' })                        // also before the apps are found
  await clock.settle()
  expect(w.files[YML]).toBe(`${SET_UP[YML]}\ntracker:\n  status: declined\n`)
  const seen = w.mcps.length
  await ticks(clock, 12)
  expect(w.mcps).toHaveLength(seen)
  expect(await has(ui, TR.where)).toBe(false)
  expect(await has(ui, TR.notesOn)).toBe(true)
  expect(await label(ui, `task-done-${id(1)}`)).toBe('Done')
  expect([w.ran, w.toasts]).toEqual([[], [TR.saved]])
  await ui.press({ key: 'tracker-change' })
  await clock.settle()
  expect(w.ranArgs).toEqual(['connect change'])
  await ui.unmount()
})

test('first run, an answer that is already there: a press in a window that has not seen it changes nothing and says so', async ($, on) => {
  const { w, clock } = desk(on, { ...runner, yml: NAMED, tools: () => LINEAR, mcp: linear([project(PROJ, 'Bakery')]) })
  await start($, clock)
  await ticks(clock, 4)
  const ui = await openTab($, clock, 'desktop')
  const notes = `${NAMED}tracker:\n  status: declined\n`
  for (const [i, first] of [TRELLO, notes].entries()) {           // another window, or the chat, was first
    w.files[YML] = NAMED
    await ticks(clock, 1)
    w.files[YML] = first
    await ui.press({ key: `tracker-use-${PROJ}` })
    await clock.settle()
    expect([w.files[YML], w.toasts, w.ran]).toEqual([first, Array(i + 1).fill(TR.already), []])
    expect(await has(ui, TR.where)).toBe(false)
  }
  await ui.unmount()
})

test('first run, a settings file that can not be written: said, and still asked', async ($, on) => {
  const { w, clock } = desk(on, { yml: NAMED })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  w.writeFails = true
  await ui.press({ key: 'tracker-notes' })
  await clock.settle()
  expect([w.files[YML], w.toasts]).toEqual([NAMED, [TR.notSaved]])
  expect(await has(ui, TR.where)).toBe(true)
  await ui.unmount()
})

test('who is not asked: a tracker already on (also a whole team, or one that was only shown), a no from before, an old layout; beginner mode asks after the tour', async ($, on) => {
  const { w, clock } = desk(on, { yml: yml('linear:\n  status: configured\n  tracking: on\n  scope: team\n  projects:\n    - name: x\n') })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  for (const y of [w.files[YML]!, TRELLO, yml('linear:\n  tracking: on\n'), yml('linear:\n  status: declined\n'), 'layout: 1\n']) {
    w.files[YML] = y
    await ticks(clock, 1)
    expect(await has(ui, TR.where)).toBe(false)
  }
  w.files[YML] = yml('verbosity: beginner\n')
  await ticks(clock, 1)
  expect([!!(await ui.find({ key: 'tour' })), await has(ui, TR.where)]).toEqual([true, false])
  await ui.press({ key: 'tour-skip' })
  await clock.settle()
  expect(await has(ui, TR.where)).toBe(true)
  await ui.unmount()
})

test('the app is read again every 5 minutes and on Refresh, by one window, without Claude; no answer keeps the last list', async ($, on) => {
  let n = 2, down = false
  const { w, clock } = desk(on, { ...runner, yml: yml(`linear:\n  status: configured\n  project: Bakery\n  project_id: ${PROJ}\n  tracking: read\n`), tools: () => LINEAR,
    mcp: (_s: string, tool: string) => (down || tool !== 'ListIssues' ? null : issues(n)) })
  await start($, clock)
  for (let i = 0; i < 3; i++) { await clock.advance(30_000); await clock.settle() }
  const ui = await openTab($, clock, 'desktop'), reads = () => w.mcps.length
  expect(await has(ui, 'Issue 2')).toBe(true)
  const first = reads()
  n = 1
  await ui.press({ key: 'tracker-refresh' })
  await clock.settle()
  expect([reads(), await has(ui, 'Issue 2'), w.ran]).toEqual([first + 1, false, []])
  n = 3
  for (let i = 0; i < 11; i++) { await clock.advance(30_000); await clock.settle() }
  expect(await has(ui, 'Issue 3')).toBe(true)
  expect(reads()).toBeLessThanOrEqual(first + 3)
  down = true
  await ui.press({ key: 'tracker-refresh' })
  await clock.settle()
  expect(await has(ui, 'Issue 3')).toBe(true)
  expect(w.ranArgs).toEqual(['refresh'])                        // the pane couldn't, so Claude is asked
  await ui.unmount()
})

test('a long Linear list: up to four pages are read, the urgent one on the last page comes first, and the count says there is more', async ($, on) => {
  const page = (skip: number) => JSON.stringify({ page: { hasMore: true }, issues: Array.from({ length: 50 }, (_, i) => ({ identifier: `BAK-${skip + i}`, title: `Issue ${skip + i}`, priority: skip + i === 199 ? 'Urgent' : 'No priority' })) })
  const { w, clock } = desk(on, { ...runner, yml: yml(`linear:\n  status: configured\n  project_id: ${PROJ}\n  tracking: read\n`), tools: () => LINEAR, mcp: (_s: string, _t: string, a: any) => page(a.skip ?? 0) })
  await start($, clock)
  for (let i = 0; i < 3; i++) { await clock.advance(30_000); await clock.settle() }
  expect(w.mcps.map(c => c[2].skip ?? 0)).toEqual([0, 50, 100, 150])
  const kept = JSON.parse(w.files[LIST]!)
  expect([kept.items[0].id, kept.items.length, kept.total, kept.more]).toEqual(['BAK-199', 50, 200, true])
})

test('first run with no project of that name: Linear opens its list in the pane, Back closes it, and one press picks', async ($, on) => {
  const { w, clock } = desk(on, { ...runner, tasks: [], tools: () => LINEAR, mcp: linear([project(OTHER, 'Website'), project(PROJ, 'Orders')]) })
  await start($, clock)
  await ticks(clock, 3)
  const ui = await openTab($, clock, 'desktop')
  const first = [['tracker-linear', TR.linear], ['tracker-notes', TR.notes], ['tracker-connect', TR.another]]
  expect(await choices(ui)).toEqual(first)
  await ui.press({ key: 'tracker-linear' })
  expect(await has(ui, TR.which)).toBe(true)
  expect(await choices(ui)).toEqual([[`tracker-use-${OTHER}`, 'Website'], [`tracker-use-${PROJ}`, 'Orders'], ['tracker-connect-linear', TR.notListed], ['tracker-back', TR.back]])
  await ui.press({ key: 'tracker-connect-linear' })               // "connect Linear" could take the very one they passed over
  await clock.settle()
  expect([w.ranArgs, w.toasts]).toEqual([['connect change Linear'], [W.sent]])
  w.ran.length = w.toasts.length = 0
  await ui.press({ key: 'tracker-back' })
  expect(await choices(ui)).toEqual(first)
  await ui.press({ key: 'tracker-linear' })
  await ui.press({ key: `tracker-use-${PROJ}` })
  await clock.settle()
  expect(w.files[YML]).toContain(`  project: 'Orders'\n  project_id: '${PROJ}'\n  tracking: 'on'\n`)
  expect(await has(ui, 'Issue 1')).toBe(true)
  expect([w.ran, w.toasts]).toEqual([[], [TR.saved]])             // nothing open in the notes: nothing to offer
  await ui.unmount()
})

test('first run with another app, or none: an app is set up in the chat; with none it says so within minutes, keeps looking, and finds one that comes later', async ($, on) => {
  const trello = Array.from({ length: 4 }, (_, i) => ({ name: `mcp__t__t${i}`, description: 'A Trello card.' }))
  let tools: any[] = []
  const { w, clock } = desk(on, { ...runner, tools: () => tools })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  expect(await has(ui, TR.looking)).toBe(true)
  await ticks(clock, 5)
  expect(await has(ui, TR.looking)).toBe(false)
  expect(await choices(ui)).toEqual([['tracker-notes', TR.notes], ['tracker-connect', TR.another]])
  tools = trello
  await ticks(clock, 12)
  expect(await choices(ui)).toEqual([['tracker-app-Trello', 'Trello'], ['tracker-notes', TR.notes], ['tracker-connect', TR.another]])
  await ui.press({ key: 'tracker-app-Trello' })
  await clock.settle()
  expect([w.ranArgs, w.files[YML]]).toEqual([['connect Trello'], SET_UP[YML]])
  await ui.unmount()
})

test('another app: the pane reads it by itself only through a saved read, and never with a tool that changes something', async ($, on) => {
  const read = { server: 'trello', tool: 'get_board_cards', args: { board: 'b1' }, list: 'result.cards', id: 'key', title: 'name', pri: '', due: 'due' }
  const { w, clock } = desk(on, { ...runner, yml: TRELLO, files: { [LEASE_PATH]: '{}', [LIST]: saved(1, { read }) },
    mcp: () => JSON.stringify({ result: { cards: [{ key: 'c-9', name: 'From the board', due: '2027-01-09' }] } }) })
  await start($, clock)
  for (let i = 0; i < 3; i++) { await clock.advance(30_000); await clock.settle() }
  const ui = await openTab($, clock, 'desktop')
  expect(w.mcps[0]).toEqual(['trello', 'get_board_cards', { board: 'b1' }])
  expect(await has(ui, 'From the board')).toBe(true)
  expect(JSON.parse(w.files[LIST]!).read).toEqual(read)
  const n = w.mcps.length
  w.files[LIST] = saved(1, { read: { ...read, tool: 'delete_card' } })
  for (let i = 0; i < 12; i++) { await clock.advance(30_000); await clock.settle() }
  expect(w.mcps).toHaveLength(n)
  await ui.unmount()
})

test('what is connected, which project, what a read answers, and the settings file\'s other lines', () => {
  const of = (server: string, n: number, d: string) => Array.from({ length: n }, (_, i) => ({ name: `mcp__${server}__tool_${i}`, description: d }))
  expect(appsOf([...LINEAR, ...of('x1', 5, 'Works with a Trello board.')])).toEqual(['Linear', 'Trello'])
  expect(appsOf([{ name: 'mcp__aperture__Linear_ListIssues' }, { name: 'mcp__aperture__Linear_ListTeams' }])).toEqual(['Linear'])
  expect(appsOf([{ name: 'mcp__aperture__GitHub_list_issues' }, { name: 'mcp__gh__ListIssues' }, ...of('gw', 9, 'Runs a tool.'), { name: 'mcp__gw__find', description: 'Trello, Notion, Asana' }, { name: 'Read' }])).toEqual([])
  const ps = [{ id: PROJ, name: 'The Bakery', team: '', teamId: '' }, { id: OTHER, name: 'Site', team: '', teamId: '' }]
  expect(projectFor(ps, null, 'C:/work/the-bakery/')?.id).toBe(PROJ)
  expect(projectFor(ps, 'workspace_name: "Site"\n', 'C:/work/x')?.id).toBe(OTHER)
  expect(projectFor(ps, 'workspace_name: "Site"\n', 'C:/work/the-bakery')).toBe(null)          // two could be meant
  expect(projectFor(ps, 'workspace_name: ""\n', 'C:/work/bakery')).toBe(null)
  const it = (id: string, pri: string, due = '') => ({ id, title: id, pri, due })
  expect(byWeight([it('a', ''), it('b', 'Low'), it('c', 'Urgent', '2027-02-01'), it('d', 'High'), it('e', 'Urgent', '2027-01-01'), it('f', ''), it('g', 'Urgent'), it('a', '')]).map(x => x.id)).toEqual(['e', 'c', 'g', 'd', 'b', 'a', 'f'])
  const r = { server: 's', tool: 'list', args: {}, list: 'issues', id: 'id', title: 't', pri: '', due: '' }
  for (const bad of ['', 'Sorry', '{}', '{"issues":{}}', '{"issues":[{"x":1}]}']) expect(answerOf(bad, r)).toBe(null)
  expect(answerOf('{"issues":[]}', r)).toEqual({ items: [], more: false })
  for (const x of ['ListIssues', 'Linear_ListIssues', 'notion-search', 'get_board_cards']) expect(isReadTool(x)).toBe(true)
  for (const x of ['UpdateIssue', 'COMPOSIO_MULTI_EXECUTE_TOOL', 'get_or_create_card', '', 'issues', 'rename_list', 'duplicate_list', 'toggle_list_item', 'mark_read', 'find_and_replace', 'fetch', 'query', 'graphql_query', 'snooze_list']) expect(isReadTool(x)).toBe(false)
  const y = 'a: 1\r\nlinear:\r\n  status: unset   # note\r\n  team: ""\r\n\r\n# Privacy\r\nprivacy:\r\n  x: false\r\n'
  expect(withBlock(y, 'linear', { status: 'configured', project: 'A "b": c' })).toBe('a: 1\r\nlinear:\r\n  status: configured\r\n  project: \'A "b": c\'\r\n  team: ""\r\n\r\n# Privacy\r\nprivacy:\r\n  x: false\r\n')
  expect(withBlock('a: 1\n\n', 'tracker', { status: 'declined' })).toBe('a: 1\n\ntracker:\n  status: declined\n')
})

// ---- The second cold review, 12.31.26: each of these was wrong once ----


test('Linear was disconnected: the pane does not look for it or ask again', async ($, on) => {
  const off = yml(`workspace_name: Bakery\nlinear:\n  status: unset\n  project_id: ${PROJ}\ntracker:\n  status: declined\n`)
  const { w, clock } = desk(on, { ...runner, yml: off, tools: () => LINEAR, mcp: linear([project(PROJ, 'Bakery')]) })
  await start($, clock)
  await ticks(clock, 8)
  expect([w.files[YML], w.mcps]).toEqual([off, []])
  const ui = await openTab($, clock, 'desktop')
  expect(await has(ui, TR.where)).toBe(false)
  await ui.unmount()
})

test('Change asks Claude for another one, never for the same find again', async ($, on) => {
  const { w, clock } = desk(on, { yml: TRELLO, files: { [LIST]: saved(1) } })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  await ui.press({ key: 'tracker-change' })
  await clock.settle()
  expect(w.ranArgs).toEqual(['connect change'])
  await ui.unmount()
})

test('names with an apostrophe or a hash match only themselves', () => {
  const p = (id: string, name: string) => ({ id, name, team: '', teamId: '' })
  const joe = [p(OTHER, 'Joe'), p(PROJ, "Joe's Gym")]
  for (const y of [`workspace_name: "Joe's Gym"\n`, `workspace_name: 'Joe''s Gym'\n`, `workspace_name: Joe's Gym  # mine\n`]) expect(projectFor(joe, y, 'C:/x')?.id).toBe(PROJ)
  expect(projectFor([p(OTHER, 'Acme')], 'workspace_name: "Acme #2"\n', 'C:/x')).toBe(null)
  expect(projectFor([p(OTHER, 'C')], 'workspace_name: "C#"\n', 'C:/x')).toBe(null)
})

test('a list for another board is not shown, nor read under the new board\'s name', async ($, on) => {
  const read = { server: 'trello', tool: 'get_board_cards', args: { board: 'A' }, list: 'cards', id: 'key', title: 'name', pri: '', due: '' }
  const { w, clock } = desk(on, { ...runner, yml: yml('tracker:\n  status: configured\n  name: Trello\n  project: Client B board\n  project_id: B\n  tracking: read\n'),
    files: { [LEASE_PATH]: '{}', [LIST]: saved(1, { for: 'A', read }) }, mcp: () => '{"cards":[{"key":"a-1","name":"For client A"}]}' })
  await start($, clock)
  await ticks(clock, 4)
  const ui = await openTab($, clock, 'desktop')
  expect(w.mcps).toEqual([])
  expect(await has(ui, TR.unread('Trello'))).toBe(true)
  const { for: _f, ...noPlace } = JSON.parse(saved(1))
  w.files[LIST] = JSON.stringify(noPlace)
  await ticks(clock, 1)
  expect(await has(ui, 'Card 1')).toBe(false)
  await ui.unmount()
})

test('two Linear accounts with a project of the same name: neither comes first; both are in the list', async ($, on) => {
  const two = [...LINEAR, ...LINEAR.map(t => ({ name: t.name.replace('1002552e-71e0', 'client') }))]
  const { w, clock } = desk(on, { ...runner, yml: NAMED, tools: () => two, mcp: (s: string, tool: string) => (tool === 'ListProjects' ? JSON.stringify({ projects: [project(s === 'client' ? OTHER : PROJ, 'Bakery')] }) : null) })
  await start($, clock)
  await ticks(clock, 6)
  expect(w.files[YML]).toBe(NAMED)
  const ui = await openTab($, clock, 'desktop')
  expect((await choices(ui))[0]).toEqual(['tracker-linear', TR.linear])
  await ui.press({ key: 'tracker-linear' })
  expect([await label(ui, `tracker-use-${PROJ}`), await label(ui, `tracker-use-${OTHER}`)]).toEqual(['Bakery', 'Bakery'])
  await ui.unmount()
})

test('one Linear of two did not answer, so the name may be there twice: no project comes first', async ($, on) => {
  const tools: any[] = [...LINEAR, ...LINEAR.map(t => ({ name: t.name.replace('1002552e-71e0', 'client') }))]
  const { w, clock } = desk(on, { ...runner, yml: NAMED, tools: () => tools, mcp: (s: string, tool: string) => (s !== 'client' && tool === 'ListProjects' ? JSON.stringify({ projects: [project(PROJ, 'Bakery')] }) : null) })
  await start($, clock)
  await ticks(clock, 6)
  expect(w.files[YML]).toBe(NAMED)
  const ui = await openTab($, clock, 'desktop')
  expect((await choices(ui))[0]).toEqual(['tracker-linear', TR.linear])
  await ui.unmount()
})

test('a second app that arrives between the two looks is offered too', async ($, on) => {
  let n = 0
  const trello = Array.from({ length: 4 }, (_, i) => ({ name: `mcp__t__t${i}`, description: 'A Trello card.' }))
  const { w, clock } = desk(on, { ...runner, yml: NAMED, tools: () => (n++ ? [...LINEAR, ...trello] : LINEAR), mcp: linear([project(PROJ, 'Bakery')]) })
  await start($, clock)
  await ticks(clock, 6)
  expect(w.files[YML]).toBe(NAMED)
  const ui = await openTab($, clock, 'desktop')
  expect((await choices(ui)).map(c => c[1])).toEqual(['Linear: Bakery', TR.linearOther, 'Trello', TR.notes, TR.another])
  await ui.unmount()
})

test('an empty answer from one account: the other is asked before "nothing open" is believed', async ($, on) => {
  const two = [...LINEAR, ...LINEAR.map(t => ({ name: t.name.replace('1002552e-71e0', 'client') }))]
  const { w, clock } = desk(on, { ...runner, yml: yml(`linear:\n  status: configured\n  project_id: ${PROJ}\n  tracking: read\n`), tools: () => two, mcp: (s: string) => issues(s === 'client' ? 3 : 0) })
  await start($, clock)
  await ticks(clock, 3)
  expect(JSON.parse(w.files[LIST]!).total).toBe(3)
})

test('a window that does not do the shared work (the one that does can be on an older version): it finds and reads by itself, without extra calls', async ($, on) => {
  const { w, clock } = desk(on, { yml: NAMED, tools: () => LINEAR, mcp: linear([project(PROJ, 'Bakery')]) })      // another window holds the lease
  await start($, clock)
  await ticks(clock, 4)
  const ui = await openTab($, clock, 'desktop')
  await ui.press({ key: `tracker-use-${PROJ}` })
  await clock.settle()
  await ui.unmount()
  expect(w.files[YML]).toContain(PROJ)
  expect(JSON.parse(w.files[LIST]!).total).toBe(2)
  await ticks(clock, 28)
  expect(w.mcps.filter(c => c[1] === 'ListProjects')).toHaveLength(1)
  const reads = w.mcps.filter(c => c[1] === 'ListIssues').length
  expect(reads).toBeGreaterThan(1)
  expect(reads).toBeLessThan(5)                                   // 16 minutes, one read in 7
  w.files[LIST] = JSON.stringify({ ...JSON.parse(w.files[LIST]!), read_at: new Date(clock.now()).toISOString() })      // another window just read it
  await ticks(clock, 10)
  expect(w.mcps.filter(c => c[1] === 'ListIssues')).toHaveLength(reads)
})

test('Linear did not answer at first: it is asked again, less and less often, and then found', async ($, on) => {
  let down = true
  const up = linear([project(PROJ, 'Bakery')])
  const { w, clock } = desk(on, { ...runner, yml: NAMED, tools: () => LINEAR, mcp: (s: string, tool: string) => (down ? null : up(s, tool)) })
  await start($, clock)
  await ticks(clock, 20)
  const asked = w.mcps.length
  expect(asked).toBeGreaterThan(1)
  expect(asked).toBeLessThan(6)
  const ui = await openTab($, clock, 'desktop')
  expect(await choices(ui)).toEqual([['tracker-linear', TR.linear], ['tracker-notes', TR.notes], ['tracker-connect', TR.another]])
  await ui.press({ key: 'tracker-linear' })                       // no list to open: Claude sets it up in the chat
  await clock.settle()
  expect(w.ranArgs).toEqual(['connect Linear'])
  down = false
  await ticks(clock, 41)
  expect((await choices(ui))[0]).toEqual([`tracker-use-${PROJ}`, 'Linear: Bakery'])
  await ui.unmount()
})

test('a later page that fails leaves the whole last list', async ($, on) => {
  let bad = false
  const page = (skip: number) => JSON.stringify({ page: { hasMore: !skip }, issues: Array.from({ length: skip ? 1 : 50 }, (_, i) => ({ identifier: `BAK-${skip + i + 1}`, title: `Issue ${skip + i + 1}`, priority: skip ? 'Urgent' : 'Low' })) })
  const { w, clock } = desk(on, { ...runner, yml: yml(`linear:\n  status: configured\n  project_id: ${PROJ}\n  tracking: read\n`), tools: () => LINEAR, mcp: (_s: string, _t: string, a: any) => (bad && a.skip ? null : page(a.skip ?? 0)) })
  await start($, clock)
  await ticks(clock, 3)
  const before = w.files[LIST]
  expect(JSON.parse(before!)).toMatchObject({ total: 51, more: false })
  expect(JSON.parse(before!).items[0].id).toBe('BAK-51')
  bad = true
  await ticks(clock, 11)
  expect(w.files[LIST]).toBe(before)
})

test('workspace.yml in less common shapes stays whole', () => {
  expect(withBlock('linear:\n  status: unset\n\n# note\n  team: ""\n\n# Privacy\nz: 1\n', 'linear', { status: 'configured' })).toBe('linear:\n  status: configured\n\n# note\n  team: ""\n\n# Privacy\nz: 1\n')
  // what someone filled in stays, a nested `tracking:` does not win, and the block's own indent is kept
  const full = 'linear:\n    tracking: off\n    scope: team\n    sync:\n        tracking: off\n    projects:   # mine\n        - name: x\n          id: 1\nz: 1\n'
  const got = withBlock(full, 'linear', { status: 'configured', project_id: 'p', tracking: 'on' })
  expect(got).toBe("linear:\n    status: configured\n    project_id: 'p'\n    tracking: 'on'\n    scope: team\n    sync:\n        tracking: off\n    projects:   # mine\n        - name: x\n          id: 1\nz: 1\n")
  expect(trackerOf(got)).toMatchObject({ tracking: 'on', projectId: 'p', scope: 'team' })
  expect(withBlock('linear:\n  project:\n    name: x\n    # note\n  status:\n  - a\n  team: t\n', 'linear', { status: 'configured', project: 'p' })).toBe("linear:\n  status: configured\n  project: 'p'\n    # note\n  team: t\n")
  expect(trackerDeclined(withBlock('tracker:\n      status: unset\n      name: x\nz: 1\n', 'tracker', { status: 'declined' }))).toBe(true)
  for (const y of ["linear:\n  status: 'configured\n", 'linear:\n  status: "configured\n']) expect(trackerOf(y)?.name).toBe('Linear')      // as Python reads it
  for (const name of [`#1 "Big"`, `Joe's`, 'null', 'yes', 'a: b', 'back\\slash'])
    expect(trackerOf(withBlock('a: 1\n', 'linear', { status: 'configured', project: name }))?.project).toBe(name)
  expect(trackerOf('linear:\n  status: configured\n  tracking: off\n')?.tracking).toBe('read')
})

test('ids that are too long are left out, not cut into one; control characters never reach the pane', () => {
  const r = { server: 's', tool: 'list', args: {}, list: 'x', id: 'id', title: 't', pri: '', due: '' }, long = 'a'.repeat(90)
  expect(answerOf(JSON.stringify({ x: [{ id: `${long}1`, t: 'one' }, { id: `${long}2`, t: 'two' }, { id: 'ok', t: 'A\u001b[31mred\u0007' }] }), r)?.items).toEqual([{ id: 'ok', title: 'A [31mred', pri: '', due: '' }])
})
