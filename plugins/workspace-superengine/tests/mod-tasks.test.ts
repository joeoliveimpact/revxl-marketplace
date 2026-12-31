import { test, expect } from 'claude-code/testing'
import { freshAges, onlyPresses, parseHandoff, trackerListOf, trackerOf, wsKey } from '../hooks/mod/logic'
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
function desk(on: any, o: { tasks?: number[]; yml?: string; answer?: () => Run; hold?: (clock: any) => Promise<void>; files?: Record<string, string>; undo?: boolean; promptHold?: () => Promise<unknown> } = {}) {
  let open = o.tasks ?? [1, 2, 3]
  const all = [...open], text = () => handoff(open.map(n => item(n)))
  const files = { ...SET_UP, ...HELD, [HAND]: text(), ...(o.yml ? { [`${ROOT}/.claude/workspace.yml`]: o.yml } : {}), ...(o.files ?? {}) }
  const made = world(on, { files, ...(o.promptHold ? { promptHold: o.promptHold } : {}), run: async argv => {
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
const TRELLO = yml('tracker:\n  status: configured\n  name: Trello   # the app\n  project: Bakery\n')
const saved = (n: number, o: Record<string, unknown> = {}) => JSON.stringify({ v: 1, name: 'Trello', place: 'Bakery board', read_at: new Date(T0 - 2 * 3_600_000).toISOString(), total: n,
  items: Array.from({ length: Math.min(n, 50) }, (_, i) => ({ id: `card-${i + 1}`, title: `Card ${i + 1}`, pri: i ? '' : 'High', due: i ? '' : '2027-01-05' })), ...o })

for (const surface of SURFACES)
  test(`${surface}: a connected app's open tasks show above the notes' own, with how old the list is and what is left out`, async ($, on) => {
    const { clock } = desk(on, { yml: TRELLO, files: { [LIST]: saved(7) } })
    await start($, clock)
    const ui = await openTab($, clock, surface)
    expect(await ui.drawn()).toBeTruthy()
    const cards = (await ui.findAll({ type: 'Box' })).map((b: any) => String(b.key)).filter((k: string) => /^(tracker-card-|task-OI-)/.test(k))
    expect(cards).toEqual([1, 2, 3, 4, 5].map(i => `tracker-card-${i}`).concat([1, 2, 3].map(n => `task-${id(n)}`)))
    expect(await has(ui, 'Read 2 hr ago \u00b7 Bakery board')).toBe(true)
    expect(await has(ui, 'card-1 \u00b7 High \u00b7 2027-01-05')).toBe(true)
    expect(await has(ui, '2 more in Trello')).toBe(true)
    expect(await label(ui, 'tracker-connect')).toBeUndefined()
    await ui.unmount()
  })

test('the app\'s buttons go through the chat: Start sends the task, Done and Refresh run the skill, and the pane changes nothing itself', async ($, on) => {
  const { w, clock, did } = desk(on, { yml: TRELLO, files: { [LIST]: saved(2, { items: [{ id: 'card-1', title: 'Say "hi"\nthen stop' }, { id: 'card-2', title: 'Two' }] }) } })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  await ui.press({ key: 'tracker-start-card-1' })
  await clock.settle()
  expect(w.submits.map((e: any) => e.text)).toEqual([TR.startText("Say 'hi' then stop", 'card-1', 'Trello')])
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
  expect(await has(ui, 'TASKS OPEN \u00b7 3') || (await ui.findAll({ type: 'Svg' })).some((s: any) => s.props.alt === 'Tasks open \u00b7 3')).toBe(true)
  await ui.press({ key: 'tracker-connect' })
  await clock.settle()
  expect([w.ran, w.ranArgs, w.toasts]).toEqual([['workspace-superengine:task-tracker'], ['connect'], [W.sent]])
  await ui.unmount()
})

test('the list\'s file name is the one scripts/tracker_tasks.py --selftest expects, emoji and accent included', () => {
  expect(wsKey('C:\\ws')).toBe(WSKEY)
  expect(wsKey('C:/Users/Pat/Caf\u00e9 \u{1F35E}')).toBe('c__users_pat_caf____-e46280eb')
})

test('which tracker is on: build_handoff.py\'s rule, and a list with bad rows', () => {
  expect(trackerOf(TRELLO)).toBe('Trello')
  expect(trackerOf(TRELLO.replace(/\n/g, '\r\n'))).toBe('Trello')
  expect(trackerOf('linear:\n  # note\n  status: configured\n  tracking: on\n  projects:\n    - name: x\n')).toBe('Linear')
  expect(trackerOf('jira:\n  tracking: Yes\n')).toBe('Jira')
  expect(trackerOf('linear:\n  status: configured\ntracker:\n  status: "configured"\n  name: "Google Sheets"\n')).toBe('Google Sheets')
  expect(trackerOf('tracker:\n  status: configured\n')).toBe('Tracker')
  for (const t of [null, '', 'linear:\n  status: unset\n', 'tracker:\n  status: declined\n  name: Trello\n', 'other:\n  status: configured\n']) expect(trackerOf(t)).toBe(null)
  const got = trackerListOf(JSON.parse(saved(1, { items: [{ id: 'a b', title: 'bad id' }, { id: 'ok-1', title: '' }, 'x', { id: 'ok-2', title: 'Good' }] })), 'trello')
  expect(got?.items.map(i => i.id)).toEqual(['ok-2'])
  for (const bad of [null, [], { v: 2, name: 'Trello', items: [] }, { v: 1, name: 'Trello' }]) expect(trackerListOf(bad, 'Trello')).toBe(null)
})
