import { test, expect } from 'claude-code/testing'
import { RECORDS_LINE } from '../hooks/mod/logic'
import { SESSIONS } from '../hooks/mod/words'
import { CLI, CLI_JSON, HOME, LEASE_PATH, MD, ROOT, SET_UP, SID, SID2, SNAP_PATH, SURFACES, T0, VOCAB, VOCAB_PATH, band, fewzhun, handoff, helperOut,
  item, label, norm, pane, record, sessionJson, snapshot, start, typed, world } from './mod-world'
import type { Run } from './mod-world'

// Engine tests for hooks/mod/register.tsx: the mod's hooks run in the real engine (2.1.332 on PATH), every $ call it
// makes is answered by the world in mod-world.ts. `session.version` is stubbed at 2.1.341, the mod's gate, unless a test says otherwise.

const TABS = ['Workspace', 'Tasks', 'Approve', 'Fewzhun', 'Health', 'Settings']
const NO_FEWZHUN = 'Fewzhun not detected yet (open a new session after installing it)'
const ctx = (w: any) => w.submits.at(-1)?.context as string[] | undefined
const total = (c: string[] | undefined) => (c ?? []).reduce((n, b) => n + b.length, 0)
const ours = async (ui: any) => !!(await ui.find({ key: 'wse-band' }))
const lower = async (ui: any) => expect(await ui.find({ type: 'Text', text: 'lower band' })).toBeTruthy()
const MINE = `${ROOT}/sessions/2026-12-11-a1b2c3d4.md`

test('1. Fewzhun absent: every tab draws on every surface, Approve and Fewzhun say so in one line, a prompt adds nothing', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, [VOCAB_PATH]: VOCAB } })
  await start($, clock)
  for (const surface of SURFACES) {
    const ui = await pane($, surface)
    for (const tab of TABS) {
      await ui.press({ key: `tab-${tab}` })
      expect(await ui.drawn()).toBeTruthy()
    }
    await ui.press({ key: 'tab-Fewzhun' })
    expect(await ui.find({ type: 'Text', text: NO_FEWZHUN })).toBeTruthy()
    // Suggestions are for everyone (Joe 12.24.26): without Fewzhun the Approve tab holds them, and says nothing of Fewzhun.
    await ui.press({ key: 'tab-Approve' })
    await clock.settle()
    expect(await ui.find({ type: 'Text', text: NO_FEWZHUN })).toBeFalsy()
    expect(await ui.find({ type: 'Text', text: 'Checking...' })).toBeTruthy()
    expect(await ui.find({ type: 'Button', key: 'brain-Feed' })).toBeFalsy()
    expect(await label(ui, 'tab-Approve')).toBe('Approve')
    // B3 + R1: no count without Fewzhun: "?" (never 0) and why
    if (surface === 'desktop') expect(String((await ui.findAll({ type: 'Svg' }))[1]?.props.alt)).toMatch(/^To approve: not known yet, Fewzhun not detected yet\./)
    else expect(await ui.find({ type: 'Text', text: 'To approve: ? waiting · Fewzhun not detected yet' })).toBeTruthy()
    await ui.press({ key: 'tab-Health' })
    expect(await ui.find({ type: 'Text', text: /^Fewzhun terms  Not detected yet/ })).toBeTruthy()
    await ui.unmount()
    const b = await band($, surface)
    // D2: no handoff here either, so no tasks lamp: close alone still draws
    if (surface === 'desktop') expect(String((await b.find({ type: 'Svg' }))?.props.alt)).toBe('tasks not known yet, 0 to close out.')
    else {
      const t = JSON.stringify(await b.drawn())
      expect(t).not.toContain('to approve')
      expect(t).not.toContain(' tasks · ')
      expect(t).toContain(' 0 to close out ')
    }
    await b.unmount()
  }
  await typed($, 'fix the hook and the reel')
  expect(ctx(w)).toBeUndefined()
  // the only thing it ever starts: the plugin's own list of suggestions, when the tab is opened
  expect([...new Set(w.runs.map(r => r.argv.slice(4).join(' ')))]).toEqual(['suggestions list - --json'])
})

test('2. below MIN_VERSION: no command, the band is next(e), the prompt untouched, nothing written', async ($, on) => {
  const { w, clock } = world(on, { version: '2.1.340', files: { ...SET_UP, ...fewzhun('0.2.2'), [VOCAB_PATH]: VOCAB } })
  await start($, clock)
  expect(w.commands).toEqual([])
  for (const surface of SURFACES) {
    const ui = await band($, surface)
    expect(await ours(ui)).toBe(false)
    await lower(ui)
    await ui.unmount()
  }
  await typed($, 'what did we decide last session about the hook')
  expect(ctx(w)).toBeUndefined()
  await clock.advance(60_000)
  expect(w.writes).toEqual([])
  expect(w.runs).toEqual([])
})

test('3. a foreign workspace: the band is next(e) and the prompt is untouched', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, [`${ROOT}/firm.config.json`]: '{}', ...fewzhun('0.2.2'), [VOCAB_PATH]: VOCAB } })
  await start($, clock)
  for (const surface of SURFACES) {
    const ui = await band($, surface)
    expect(await ours(ui)).toBe(false)
    await lower(ui)
    await ui.unmount()
  }
  await typed($, 'what did we decide last session about the hook')
  expect(ctx(w)).toBeUndefined()
  expect(w.runs).toEqual([])
})

test('4. not set up: no band (B6), the pane keeps Set up; an old layout: one quiet row; both run <name>:workspace-super-setup', async ($, on) => {
  const { w, clock } = world(on)
  await start($, clock)
  for (const surface of SURFACES) {
    const ui = await band($, surface)
    expect(await ours(ui)).toBe(false)
    expect(await ui.find({ type: 'Text', text: 'This folder is not set up as a workspace yet.' })).toBeFalsy()
    expect(await ui.findAll({ type: 'Button' })).toHaveLength(0)
    await lower(ui)
    await ui.unmount()
    const p = await pane($, surface)
    expect(await p.find({ type: 'Text', text: 'Not set up yet' })).toBeTruthy()
    expect(await label(p, 'ws-setup')).toBe('Set up')
    await p.press({ key: 'ws-setup' })
    await p.unmount()
  }
  Object.assign(w.files, { [`${ROOT}/CLAUDE.md`]: '#', [`${ROOT}/.claude/rules/overrides.md`]: '#', [`${ROOT}/.claude/workspace.yml`]: 'layout: 1\n' })
  await clock.advance(30_000)
  for (const surface of SURFACES) {
    const ui = await band($, surface)
    expect(await ui.find({ type: 'Text', text: 'This workspace needs a quick upgrade.' })).toBeTruthy()
    expect((await ui.findAll({ type: 'Button' })).map((b: any) => [b.key, b.props.label])).toEqual([['band-setup', 'Upgrade'], ['band-open', 'Workspace']])
    await ui.press({ key: 'band-setup' })
    await ui.unmount()
  }
  expect(w.ran).toEqual(Array(6).fill('workspace-superengine:workspace-super-setup'))
})

for (const name of ['workspace-superengine', 'wse-test'])
  test(`5. band Closeout, then Close out, runs ${name}:session-closeout; with a closed record, Closeout then Close out and continue runs ${name}:session-continue`, async ($, on) => {
    const { w, clock } = world(on, { name, files: { ...SET_UP } })
    await start($, clock)
    for (const surface of SURFACES) {
      const ui = await band($, surface)
      expect(await label(ui, 'band-closeout')).toBe('Closeout')
      await ui.press({ key: 'band-closeout' })
      await ui.press({ key: 'band-save-btn' })
      expect(await label(ui, 'band-closeout')).toBe('Closeout')   // the pick closed the row
      await ui.unmount()
    }
    await clock.settle()
    expect(w.session(SID, `${HOME}/.claude/${name}/mod`).closeout_pressed).toBe(true)   // B17: under the plugin's own name
    w.files[MINE] = record('closed')
    await clock.advance(30_000)
    for (const surface of SURFACES) {
      const ui = await band($, surface)
      expect(await label(ui, 'band-closeout')).toBe('Closeout')     // 12.14: a closed record no longer turns it into Continue
      await ui.press({ key: 'band-closeout' })
      await ui.press({ key: 'band-cont-btn' })
      await ui.unmount()
    }
    expect(w.ran).toEqual([...Array(3).fill(`${name}:session-closeout`), ...Array(3).fill(`${name}:session-continue`)])
    expect(w.toasts).toEqual([])
  })

// 6: a reload starts the module over; the tests after 6a are that reload, reading what 6a wrote.
let carried: string | undefined
test("6a. Details writes to THIS session's file only", async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, [`${MD}/sessions/${SID2}.json`]: sessionJson({ ts: 0 }, SID2) } })
  await start($, clock)
  const b = await band($, 'terminal')
  expect(await label(b, 'band-details')).toBe('Details')
  await b.press({ key: 'band-details' })
  // B18: the file holds the new value right after the press, before any other press could write it
  await clock.settle()
  expect(w.session()?.details).toBe(true)
  expect(await label(b, 'band-details')).toBe('Minimize')
  await b.unmount()
  const p = await pane($, 'desktop')
  await p.press({ key: 'tab-Settings' })
  expect(await label(p, 'details-toggle')).toBe('Details: on')
  await p.unmount()
  await clock.settle()
  expect(w.session()).toMatchObject({ session_id: SID, workspace: ROOT, details: true })
  expect(JSON.parse(w.files[`${MD}/sessions/${SID2}.json`]!)).toMatchObject({ details: false })
  expect(w.writes.every(p => p === `${MD}/sessions/${SID}.json`)).toBe(true)
  carried = w.files[`${MD}/sessions/${SID}.json`]
})

// SID2's file is one an older build wrote: it still holds `timeouts`, `search_off` and `graph_look`, and must read cleanly.
for (const [sid, details] of [[SID, true], [SID2, false]] as const)
  test(`6b. after a reload, session ${sid.slice(0, 8)} reads back its own Details (${details})`, async ($, on) => {
    expect(carried).toBeTruthy()
    const old = sessionJson({ timeouts: 2, search_off: true, graph_look: 'B' }, SID2)
    const { clock } = world(on, { sid, files: { ...SET_UP, [`${MD}/sessions/${SID}.json`]: carried!, [`${MD}/sessions/${SID2}.json`]: old } })
    await start($, clock)
    for (const surface of SURFACES) {
      const b = await band($, surface)
      expect(await label(b, 'band-details')).toBe(details ? 'Minimize' : 'Details')
      await b.unmount()
      const p = await pane($, surface)
      await p.press({ key: 'tab-Settings' })
      expect(await p.drawn()).toBeTruthy()
      expect(await label(p, 'details-toggle')).toBe(`Details: ${details ? 'on' : 'off'}`)
      await p.unmount()
    }
  })

test('7. lamps: 3 items (1 P0) and approve_n 2 show 2 / 3 / 0, then 1 to close out after a typed prompt', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), [`${ROOT}/handoff.md`]: handoff([item(1, 'P0'), item(2), item(3)]), ...snapshot(2) } })
  await start($, clock)
  const check = async (close: number) => {
    for (const surface of SURFACES) {
      const ui = await band($, surface)
      if (surface === 'desktop') expect(String((await ui.find({ type: 'Svg' }))?.props.alt)).toBe(`2 to approve, 3 tasks open, ${close} to close out.`)
      else {
        const t = JSON.stringify(await ui.drawn())
        for (const part of [' 2 to approve · ', ' 3 tasks · ', ` ${close} to close out `]) expect(t).toContain(part)
      }
      await ui.unmount()
    }
  }
  await check(0)
  await typed($, 'start work')
  await clock.settle()
  await check(1)
  expect(w.session().prompts).toBe(1)
})

test('8. typed (composer, bridge): a shown term adds nothing; a new term goes to the pointer once per session; no process starts', async ($, on) => {
  const { w, clock } = world(on, {
    files: { ...SET_UP, ...fewzhun('0.2.2'), [VOCAB_PATH]: VOCAB, [`${MD}/sessions/${SID}.json`]: sessionJson({ shown_terms: ['reel'] }) } })
  await start($, clock)
  await typed($, 'about the reel')
  expect(ctx(w)).toBeUndefined()
  await typed($, 'fix the opener', 'composer')
  expect(ctx(w)).toEqual(['Fewzhun may know: hook'])
  await typed($, 'the hook again', 'bridge')
  expect(ctx(w)).toBeUndefined()
  await typed($, 'what did we decide last session about the CTA', 'bridge')
  expect(ctx(w)).toEqual([RECORDS_LINE, 'Fewzhun may know: call to action'])
  await clock.settle()
  expect(w.session()).toMatchObject({ prompts: 4, shown_terms: ['reel', 'hook', 'call to action'] })
  // no tick has come yet, so every process would have come from a prompt: there is none
  expect(w.runs).toEqual([])
})

test('8b. B10 + C6: two, then three new terms each go whole into one pointer line after the records line, all marked; no process starts', async ($, on) => {
  const vocab = JSON.stringify({ version: 1, terms: ['alpha', 'beta', 'gamma', 'delta', 'epsilon'].map(t => ({ id: t, term: t, aliases: [] })) })
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), [VOCAB_PATH]: vocab } })
  await start($, clock)
  await typed($, 'what did we decide last session about alpha and beta')
  expect(ctx(w)).toEqual([RECORDS_LINE, 'Fewzhun may know: alpha, beta'])
  expect(total(ctx(w))).toBeLessThanOrEqual(1000)
  await typed($, 'now gamma, delta and epsilon')
  expect(ctx(w)).toEqual(['Fewzhun may know: gamma, delta, epsilon'])
  await clock.settle()
  expect(w.session()).toMatchObject({ prompts: 2, shown_terms: ['alpha', 'beta', 'gamma', 'delta', 'epsilon'] })
  // a term already shown adds nothing
  await typed($, 'alpha again')
  expect(ctx(w)).toBeUndefined()
  expect(w.runs).toEqual([])
})

const FIVE = JSON.stringify({ version: 1, terms: ['alpha', 'beta', 'gamma', 'delta', 'epsilon'].map(t => ({ id: t, term: t, aliases: [] })) })

test('8c. a new term behind three already-shown ones is still offered: with alpha, beta and gamma shown, delta goes to the pointer', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), [VOCAB_PATH]: FIVE,
    [`${MD}/sessions/${SID}.json`]: sessionJson({ shown_terms: ['alpha', 'beta', 'gamma'] }) } })
  await start($, clock)
  await typed($, 'alpha, beta, gamma and now delta')
  expect(ctx(w)).toEqual(['Fewzhun may know: delta'])
  await clock.settle()
  expect(w.session()).toMatchObject({ prompts: 1, shown_terms: ['alpha', 'beta', 'gamma', 'delta'] })
  expect(w.runs).toEqual([])
})

test('8d. five new terms in one prompt: the first three in prompt order; the next prompt that names the other two offers them', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), [VOCAB_PATH]: FIVE } })
  await start($, clock)
  await typed($, 'epsilon, gamma, alpha, delta and beta')
  expect(ctx(w)).toEqual(['Fewzhun may know: epsilon, gamma, alpha'])
  await clock.settle()
  await typed($, 'again: epsilon, gamma, alpha, delta and beta')
  expect(ctx(w)).toEqual(['Fewzhun may know: delta, beta'])
  await clock.settle()
  expect(w.session()).toMatchObject({ prompts: 2, shown_terms: ['epsilon', 'gamma', 'alpha', 'delta', 'beta'] })
  expect(w.runs).toEqual([])
})

test('9. scheduled-trigger, peer, sdk, plugin, task-notification and no origin: untouched, no process, no write', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), [VOCAB_PATH]: VOCAB } })
  await start($, clock)
  for (const kind of ['scheduled-trigger', 'peer', 'sdk', 'plugin', 'task-notification', null]) {
    await typed($, 'what did we decide last session about the hook', kind)
    expect(w.submits.at(-1).text).toBe('what did we decide last session about the hook')
    expect(ctx(w)).toBeUndefined()
  }
  await clock.settle()
  expect(w.runs).toEqual([])
  expect(w.writes).toEqual([])
})

test('10. faults: vocab or cli.json corrupt; session file unwritable: nothing added or thrown', async ($, on) => {
  const vocab = JSON.stringify({ version: 1, terms: ['alpha', 'beta'].map(t => ({ id: t, term: t, aliases: [] })) })
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), [VOCAB_PATH]: vocab } })
  await start($, clock)
  w.files[VOCAB_PATH] = '{"version":1,"terms":['
  await clock.advance(30_000)
  await typed($, 'about alpha')
  expect(ctx(w)).toBeUndefined()
  w.files[VOCAB_PATH] = vocab
  w.files[CLI_JSON] = '{"cli":'
  await clock.advance(30_000)
  await typed($, 'about alpha')
  expect(ctx(w)).toBeUndefined()
  w.files[CLI_JSON] = fewzhun('0.2.2')[CLI_JSON]!
  await clock.advance(30_000)
  w.writeFails = true
  await typed($, 'hello there')
  expect(ctx(w)).toBeUndefined()
  // An unwritable session file is invisible: the prompt goes on and the pointer still comes.
  await typed($, 'about alpha')
  expect(ctx(w)).toEqual(['Fewzhun may know: alpha'])
  await clock.advance(30_000)
  expect(w.toasts).toEqual([])
})

test('13. records line: added in a set-up workspace, nothing in a folder that is not set up', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP } })
  await start($, clock)
  await typed($, 'what did we decide last session')
  expect(ctx(w)).toEqual([RECORDS_LINE])
  delete w.files[`${ROOT}/CLAUDE.md`]
  await clock.advance(30_000)
  await typed($, 'what did we decide last session')
  expect(ctx(w)).toBeUndefined()
})

test('14. lease: the other session holds it; when it expires this one takes it and, from its next tick, alone writes the snapshot', async ($, on) => {
  const ledger = ['BACKGROUND PROCESS LEDGER', 'Workspace:   C:/ws', '', 'STOPPABLE: 1 (about 10 MB)', 'CONSENT TOKEN: abc', ''].join('\n')
  const { w, clock } = world(on, {
    files: { ...SET_UP, ...fewzhun('0.2.2'), [VOCAB_PATH]: VOCAB, [`${MD}/sessions/${SID2}.json`]: sessionJson({ ts: T0 }, SID2),
      [LEASE_PATH]: JSON.stringify({ owner: SID2, expires: T0 + 90_000 }) },
    run: argv => argv.includes('pending') ? { exitCode: 0, stdout: JSON.stringify({ pending: [{ id: 'a' }, { id: 'b' }], owner: [] }), stderr: '' }
      : argv.includes('list') ? { exitCode: 0, stdout: ledger, stderr: '' } : { exitCode: 0, stdout: '', stderr: '' } })
  await start($, clock)
  const snaps = () => w.writes.filter(p => p === SNAP_PATH).length
  const health = async (word: string) => {
    const ui = await pane($, 'terminal')
    await ui.press({ key: 'tab-Health' })
    expect(await ui.find({ type: 'Text', text: new RegExp(`^Background checks  ${word}`) })).toBeTruthy()
    await ui.unmount()
  }
  await clock.advance(60_000)                  // two ticks: the other session's lease stands
  expect(JSON.parse(w.files[LEASE_PATH]!).owner).toBe(SID2)
  expect(snaps()).toBe(0)
  await health('Running in another session')
  await clock.advance(30_000)                  // T0 + 90 s: expired, taken; not the runner until the read-back
  expect(JSON.parse(w.files[LEASE_PATH]!).owner).toBe(SID)
  expect(snaps()).toBe(0)
  await clock.advance(30_000)                  // read back as ours: the runner's first tick
  expect(snaps()).toBe(1)
  expect(JSON.parse(w.files[SNAP_PATH]!)).toMatchObject({ v: 1, approve_n: 2, sweep: { live: 1, degraded: false } })
  const sweep = w.runs.find(r => r.argv.includes('process-ledger'))!
  expect(sweep.argv.slice(0, 3)).toEqual(['cmd.exe', '/d', '/c'])
  expect(sweep.argv[3]!.endsWith('\\hooks\\run-hook.cmd')).toBe(true)
  expect(sweep.argv.slice(4)).toEqual(['process-ledger', 'list'])
  expect(sweep.init).toMatchObject({ cwd: ROOT, env: { CLAUDE_PROJECT_DIR: ROOT } })
  await health('Running in this window')
  const b = await band($, 'desktop')
  expect(String((await b.find({ type: 'Svg' }))?.props.alt)).toMatch(/^2 to approve/)
  await b.unmount()
  await clock.advance(9 * 30_000)              // runner ticks 2..10: no work
  expect(snaps()).toBe(1)
  await clock.advance(30_000)                  // the 11th runner tick
  expect(snaps()).toBe(2)
  // The other session, simulated by the files: it would read our unexpired lease and wait, so exactly one runner.
  expect(JSON.parse(w.files[LEASE_PATH]!).owner).toBe(SID)
  expect(JSON.parse(w.files[LEASE_PATH]!).expires).toBeGreaterThan(clock.now())
  // Two runner passes with Fewzhun 0.2.2 and a usable vocabulary: the helper ran prune once and nothing else.
  expect(w.runs.filter(r => norm(r.argv[1] ?? '').endsWith('/hooks/mod/helper.mjs')).map(r => r.argv[2])).toEqual(['prune'])
})

test('14b. two full runner passes with Fewzhun 0.2.2 and a usable vocabulary start exactly: prune, pending, suggestions, process list; then pending, suggestions, process list; nothing else', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), [VOCAB_PATH]: VOCAB } })
  await start($, clock)
  await clock.advance(60_000)                  // the runner's first tick: the first pass
  await clock.advance(10 * 30_000)             // the 11th runner tick: the second pass
  await clock.settle()
  const helper = w.runs[0]?.argv[1] ?? ''
  expect(norm(helper).endsWith('/hooks/mod/helper.mjs')).toBe(true)
  const runHook = `${norm(helper).slice(0, -'/mod/helper.mjs'.length)}/run-hook.cmd`.replace(/\//g, '\\')
  const prune = ['node', helper, 'prune', '--dir', `${MD}/sessions`, '--days', '7', '--keep', SID]
  const pending = ['node', CLI, 'approvals', 'pending', '--json']
  const list = ['cmd.exe', '/d', '/c', runHook, 'process-ledger', 'list']
  const suggest = ['cmd.exe', '/d', '/c', runHook, 'suggestions', 'list', '-', '--json']
  expect(w.runs.map(r => r.argv)).toEqual([prune, pending, suggest, list, pending, suggest, list])
  for (const r of w.runs.slice(1)) expect(r.init).toMatchObject({ cwd: ROOT })
})

test('15. R1: below Fewzhun 0.2.5 the Approve tab has one line about its notes; nothing of Fewzhun is listed or decided', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), ...snapshot(4) } })
  await start($, clock)
  for (const surface of SURFACES) {
    const ui = await pane($, surface)
    await ui.press({ key: 'tab-Approve' })
    expect(await label(ui, 'tab-Approve')).toBe('Approve 4')
    expect(await ui.find({ type: 'Text', text: 'For now, you approve Fewzhun notes in the chat. 4 waiting.' })).toBeTruthy()
    await ui.unmount()
  }
  // the pane part starts at 0.2.5 (its S18 fixes): 0.2.4 keeps the one line
  w.files[CLI_JSON] = fewzhun('0.2.4')[CLI_JSON]!
  await clock.advance(30_000)
  for (const surface of SURFACES) {
    const ui = await pane($, surface)
    await ui.press({ key: 'tab-Approve' })
    expect(await ui.drawn()).toBeTruthy()
    expect(await label(ui, 'tab-Approve')).toBe('Approve 4')
    expect(await ui.find({ type: 'Text', text: 'For now, you approve Fewzhun notes in the chat. 4 waiting.' })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: 'Nothing waiting.' })).toBeFalsy()
    await ui.unmount()
  }
  expect(w.runs.filter(r => r.argv.includes('approvals'))).toEqual([])
  expect(w.runs.some(r => r.argv.includes('decide'))).toBe(false)
})

test('15c. R1: the Approve tab says nothing about waiting while the count is unknown, and "Nothing waiting." only for a real 0', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), [LEASE_PATH]: JSON.stringify({ owner: SID2, expires: T0 + 864e6 }) } })
  await start($, clock)
  const line = async (want: string) => {
    for (const surface of SURFACES) {
      const ui = await pane($, surface)
      await ui.press({ key: 'tab-Approve' })
      expect(await ui.find({ type: 'Text', text: want })).toBeTruthy()
      await ui.unmount()
    }
  }
  await line('For now, you approve Fewzhun notes in the chat.')              // no snapshot: not known, so no "waiting" words
  Object.assign(w.files, snapshot(0))
  await clock.advance(30_000)
  await line('For now, you approve Fewzhun notes in the chat. Nothing waiting.')
})

test('15b. C3 and C4: the Approve tab shows a number only from a Fewzhun that reports pending counts and a count above zero; an old Fewzhun reads "Needs a Fewzhun update"', async ($, on) => {
  // Another live window holds the lease, so this one never rewrites the seeded snapshot.
  const { w, clock } = world(on, { files: { ...SET_UP, ...snapshot(4), [LEASE_PATH]: JSON.stringify({ owner: SID2, expires: T0 + 864e6 }) } })
  await start($, clock)
  const sub = async (ui: any, surface: string) => surface === 'desktop'
    ? String((await ui.findAll({ type: 'Svg' }))[1]?.props.alt)
    : JSON.stringify(await ui.find({ type: 'Text', text: /^To approve: / }))
  const check = async (tab: string, line: RegExp) => {
    for (const surface of SURFACES) {
      const ui = await pane($, surface)
      expect(await label(ui, 'tab-Approve')).toBe(tab)
      expect(await sub(ui, surface)).toMatch(line)
      await ui.unmount()
    }
  }
  await check('Approve', /Fewzhun not detected yet/)                        // C4: no Fewzhun, a snapshot of 4
  Object.assign(w.files, fewzhun('0.2.1'))
  await clock.advance(30_000)
  await check('Approve', /Needs a Fewzhun update/)                          // C4 + C3: too old to report counts
  for (const [n, tab, line] of [[null, 'Approve', /checking\.\.\./], [0, 'Approve', /nothing waiting/], [4, 'Approve 4', /waiting on you/]] as const) {
    Object.assign(w.files, fewzhun('0.2.2'), snapshot(n))
    await clock.advance(30_000)
    await check(tab, line)
  }
  expect(JSON.parse(w.files[SNAP_PATH]!).approve_n).toBe(4)               // the seed was never rewritten
})

test('16. cli.json is found in the next folder when LOCALAPPDATA has none (A11)', async ($, on) => {
  const { clock } = world(on, { files: { ...SET_UP, [`${HOME}/.local/share/revxl/fewzhun-superengine/cli.json`]: fewzhun('0.2.2')[CLI_JSON]!, [CLI]: '// fewzhun\n' } })
  await start($, clock)
  const ui = await pane($, 'terminal')
  await ui.press({ key: 'tab-Approve' })
  expect(await ui.find({ type: 'Text', text: NO_FEWZHUN })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /^For now, you approve Fewzhun notes in the chat\./ })).toBeTruthy()
  await ui.unmount()
})

test("17. old session files: the runner's first tick starts one helper prune, 7 days, keeping this session's file (A13)", async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP } })
  const prunes = () => w.runs.filter(r => r.argv.includes('prune'))
  await start($, clock)
  await clock.advance(30_000)                  // takes the lease; not the runner until the read-back
  expect(prunes()).toEqual([])
  await clock.advance(30_000)                  // the runner's first tick
  expect(prunes()).toHaveLength(1)
  const p = prunes()[0]!
  expect(p.argv[0]).toBe('node')
  expect(p.argv[1]!.replace(/\\/g, '/').endsWith('/hooks/mod/helper.mjs')).toBe(true)
  expect(p.argv.slice(2)).toEqual(['prune', '--dir', `${MD}/sessions`, '--days', '7', '--keep', SID])
  expect(p.init?.timeoutMs).toBe(10000)
})

// 'ok' runs first and records what the band and pane draw; a rejecting or failing prune must draw the same.
let drawnOk: string | undefined
for (const mode of ['ok', 'reject', 'exit'] as const)
  test(`17. a prune that ${mode === 'ok' ? 'succeeds' : mode === 'reject' ? 'rejects' : 'exits 1'} throws nothing and changes nothing visible`, async ($, on) => {
    const { w, clock } = world(on, { files: { ...SET_UP },
      run: argv => !argv.includes('prune') ? { exitCode: 0, stdout: '', stderr: '' } : mode === 'reject' ? 'reject'
        : mode === 'exit' ? { exitCode: 1, stdout: '', stderr: 'boom' } : helperOut({ ok: true, removed: 1 }) })
    await start($, clock)
    await clock.advance(60_000)                // the runner's first tick
    expect(w.runs.filter(r => r.argv.includes('prune'))).toHaveLength(1)
    expect(w.files[SNAP_PATH]).toBeDefined()   // the rest of the runner's tick still ran
    expect(w.toasts).toEqual([])
    const drawn: unknown[] = []
    for (const surface of SURFACES) {
      for (const mount of [band, pane]) {
        const ui = await mount($, surface)
        drawn.push(await ui.drawn())
        await ui.unmount()
      }
    }
    const text = JSON.stringify(drawn, (k, v) => k === 'handle' ? undefined : v)   // press handles differ per mount
    if (mode === 'ok') drawnOk = text
    else expect(text).toBe(drawnOk)
  })

// B18: the testing kit has no skip (claude-code/testing exports test, describe, expect and mock; a test's options are
// plugins, timeoutMs and options only), so the three placeholders that passed with empty bodies are gone. Not tested:
//   15. cards drawn from a stubbed 0.2.3 listing: the test cannot reach the mod module to stub it (its own import of io.ts
//       is a separate instance);
//   15. a pane decision counted as one approvals.jsonl row: needs real Fewzhun 0.2.3, not shipped;
//   15. labels written from the pane read by tune: needs real Fewzhun 0.2.3, not shipped.

const OTHER = `${ROOT}/sessions/2026-12-10-e5f6a7b8.md`
/** 12.14: the Sessions card always holds Catch up; a missed session adds the warning line and makes Catch up primary. */
const missed = async (ui: any) => {
  const line = await ui.find({ type: 'Text', text: SESSIONS.missed })
  if (line) expect(line.props.color).toBe('warning')
  expect(await label(ui, 'ws-catchup-btn')).toBe(SESSIONS.catchup.label)
  expect((await ui.find({ type: 'Button', key: 'ws-catchup-btn' }))?.props.variant === 'primary').toBe(!!line)
  return !!line
}

test('20. B4: a typed prompt after the closeout brings back 1 to close out; the button reads Closeout throughout', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, [MINE]: record('closed', 'Main work', '2026-12-11T11:56:00Z') } })
  await start($, clock)
  let ui = await band($, 'terminal')
  expect(await label(ui, 'band-closeout')).toBe('Closeout')
  expect(JSON.stringify(await ui.drawn())).toContain(' 0 to close out ')
  await ui.unmount()
  await typed($, 'one more change')
  await clock.settle()
  expect(w.session()).toMatchObject({ prompts: 1, last_prompt_ts: T0 })
  ui = await band($, 'terminal')
  expect(await label(ui, 'band-closeout')).toBe('Closeout')
  expect(JSON.stringify(await ui.drawn())).toContain(' 1 to close out ')
  await ui.unmount()
})

test('21. B5: a typed / command is not work: no count, no marks, nothing added, no process', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), [VOCAB_PATH]: VOCAB } })
  await start($, clock)
  for (const text of ['/compact the hook', '/workspace what did we decide last session']) {
    await typed($, text)
    expect(ctx(w)).toBeUndefined()
  }
  await clock.settle()
  expect(w.runs).toEqual([])
  expect(w.session()?.prompts ?? 0).toBe(0)
  expect(w.session()?.shown_terms ?? []).toEqual([])
})

test('22. B12: a dropped prompt saves no count and no marks; the same term is offered on the next prompt', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), [VOCAB_PATH]: VOCAB } })
  await start($, clock)
  w.dropPrompts = true
  await typed($, 'the hook').catch(() => undefined)
  await clock.settle()
  expect(w.session()?.prompts ?? 0).toBe(0)
  expect(w.session()?.shown_terms ?? []).toEqual([])
  w.dropPrompts = false
  await typed($, 'the hook')
  expect(ctx(w)).toEqual(['Fewzhun may know: hook'])
  await clock.settle()
  expect(w.session()).toMatchObject({ prompts: 1, shown_terms: ['hook'] })
})

test('23. B13: a cli.json naming a CLI file that is gone is not Fewzhun', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, [CLI_JSON]: fewzhun('0.2.2')[CLI_JSON]!, [VOCAB_PATH]: VOCAB } })
  await start($, clock)
  const ui = await pane($, 'terminal')
  await ui.press({ key: 'tab-Fewzhun' })
  expect(await ui.find({ type: 'Text', text: NO_FEWZHUN })).toBeTruthy()
  await ui.unmount()
  await typed($, 'the hook')
  expect(ctx(w)).toBeUndefined()
  expect(w.runs).toEqual([])
})

test('24. R3: a long runner pass never delays the heartbeat or the lease, and a second pass never starts while one runs', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP },
    run: async argv => { if (argv.includes('prune')) await clock.sleep(320_000); return helperOut({ ok: true, removed: 0 }) } })
  const beats = () => w.writes.filter(p => p === `${MD}/sessions/${SID}.json`).length
  const sweeps = () => w.runs.filter(r => r.argv.includes('process-ledger')).length
  await start($, clock)
  await clock.advance(60_000)                  // the runner's first tick: its prune takes 320 s (until 380 s)
  const before = beats()
  await clock.advance(30_000)                  // a tick while the pass runs: the heartbeat and the lease go on
  expect(beats()).toBe(before + 1)
  await clock.advance(270_000)                 // 360 s: the 11th runner tick comes while the first pass still runs
  expect(beats()).toBe(before + 10)
  expect(JSON.parse(w.files[LEASE_PATH]!)).toMatchObject({ owner: SID })
  expect(JSON.parse(w.files[LEASE_PATH]!).expires).toBeGreaterThan(clock.now())
  expect(sweeps()).toBe(0)                     // the first pass has not reached its sweep; no second pass started
  await clock.advance(30_000)                  // 390 s: the first pass finished at 380 s
  expect(sweeps()).toBe(1)
  expect(w.runs.filter(r => r.argv.includes('prune'))).toHaveLength(1)
  await clock.advance(300_000)                 // 690 s: the 21st runner tick starts the next pass
  expect(sweeps()).toBe(2)
})

test('25. B15: session.start returns before the first read lands; the band draws only what is beneath, the pane says Loading...', async ($, on) => {
  const { clock } = world(on, { files: { ...SET_UP }, readHold: p => (p.endsWith('/handoff.md') ? 10_000 : 0) })
  let started = false
  void $.session.start({ surface: 'terminal', isInteractive: true, cwd: ROOT } as any).then(() => { started = true })
  await clock.settle()
  expect(started).toBe(true)
  const b = await band($, 'terminal')
  expect(await ours(b)).toBe(false)
  await lower(b)
  const p = await pane($, 'terminal')
  expect(await p.find({ type: 'Text', text: 'Loading...' })).toBeTruthy()
  await clock.advance(10_000)
  expect(await ours(b)).toBe(true)
  expect(await p.find({ type: 'Text', text: 'Loading...' })).toBeFalsy()
  await b.unmount()
  await p.unmount()
})

test('26. B16: another session file modified over 90 s ago is skipped unread; a fresh one is read and counted', async ($, on) => {
  const SID3 = 'c3c3c3c3-0000-4000-8000-000000000003'
  const stale = `${MD}/sessions/${SID2}.json`, fresh = `${MD}/sessions/${SID3}.json`
  const { w, clock } = world(on, { files: { ...SET_UP, [stale]: sessionJson({ ts: T0 }, SID2), [fresh]: sessionJson({ ts: T0 }, SID3) } })
  w.mtimes[stale] = T0 - 91_000
  await start($, clock)
  expect(w.reads).not.toContain(stale)
  expect(w.reads).toContain(fresh)
  const ui = await pane($, 'terminal')
  expect(await ui.find({ type: 'Text', text: '1 running' })).toBeTruthy()
  await ui.unmount()
})

test('27. B17: under the name wse-test the session file and the prune folder are its own', async ($, on) => {
  const TMD = `${HOME}/.claude/wse-test/mod`
  const { w, clock } = world(on, { name: 'wse-test', files: { ...SET_UP } })
  await start($, clock)
  const b = await band($, 'terminal')
  await b.press({ key: 'band-details' })
  await b.unmount()
  await clock.advance(60_000)
  expect(w.session(SID, TMD)).toMatchObject({ details: true })
  expect(w.session()).toBeUndefined()
  expect(w.writes.every(p => p.startsWith(`${TMD}/`))).toBe(true)
  expect(w.runs.find(r => r.argv.includes('prune'))!.argv.slice(2, 4)).toEqual(['prune', '--dir'])
  expect(w.runs.find(r => r.argv.includes('prune'))!.argv[4]).toBe(`${TMD}/sessions`)
})

test('28. B7: /workspace says it opened the pane only when it did', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP } })
  await start($, clock)
  expect(JSON.stringify(await $.command.run({ command: 'workspace' } as any))).toContain('Opened the Workspace pane.')
  w.openFails = true
  const r = JSON.stringify(await $.command.run({ command: 'workspace' } as any))
  expect(r).toContain('Could not open the Workspace pane.')
  expect(r).not.toContain('Opened')
})

test('29. B1: an old layout says tasks show after the upgrade; with no handoff nothing claims there is nothing open', async ($, on) => {
  const { w, clock } = world(on, { files: { [`${ROOT}/CLAUDE.md`]: '#', [`${ROOT}/.claude/rules/overrides.md`]: '#', [`${ROOT}/.claude/workspace.yml`]: 'layout: 1\n' } })
  await start($, clock)
  const check = async (line: string, health: RegExp) => {
    for (const surface of SURFACES) {
      const ui = await pane($, surface)
      for (const tab of ['Workspace', 'Tasks']) {
        await ui.press({ key: `tab-${tab}` })
        expect(await ui.find({ type: 'Text', text: line })).toBeTruthy()
        for (const gone of ['Nothing open.', 'No open tasks.']) expect(await ui.find({ type: 'Text', text: gone })).toBeFalsy()
      }
      await ui.press({ key: 'tab-Health' })
      expect(await ui.find({ type: 'Text', text: health })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: /^Handoff  Fresh/ })).toBeFalsy()
      await ui.unmount()
    }
  }
  await check('Tasks show here after the upgrade.', /^Handoff  Missing/)
  Object.assign(w.files, SET_UP)
  await clock.advance(30_000)
  await check('No handoff yet.', /^Handoff  Missing/)
  w.files[`${ROOT}/handoff.md`] = '<!-- wsse:handoff:start -->\nEmpty for now.\n<!-- wsse:handoff:end -->\n'
  await clock.advance(30_000)
  await check('No handoff yet.', /^Handoff  Nothing generated yet$/)
})

test('30. B8: an in-progress record updated under 24 hours ago is not missed; one over 24 hours old is: the warning line, Catch up primary', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, [OTHER]: record('in-progress', 'Side job', '2026-12-11T10:00:00Z') } })
  await start($, clock)
  let ui = await pane($, 'terminal')
  expect(await missed(ui)).toBe(false)
  await ui.unmount()
  w.files[OTHER] = record('in-progress', 'Side job', '2026-12-10T11:00:00Z')
  await clock.advance(30_000)                  // R6: the other summaries are kept between scans, so not seen yet
  ui = await pane($, 'terminal')
  expect(await missed(ui)).toBe(false)
  await ui.unmount()
  await clock.advance(9 * 30_000)              // the 10th tick scans them again
  ui = await pane($, 'terminal')
  expect(await missed(ui)).toBe(true)
  expect(await ui.find({ type: 'Text', text: 'SESSIONS' })).toBeTruthy()
  await ui.press({ key: 'ws-catchup-btn' })
  expect(w.ran).toEqual(['workspace-superengine:session-cold-takeover'])
  await ui.unmount()
})

test('30b. R6: an older unclosed summary behind newer ones (closed, recent, live) is still missed; only the newest 10 are read', async ($, on) => {
  const SID3 = 'c3c3c3c3-0000-4000-8000-000000000003'
  const sum = (day: string, id8: string) => `${ROOT}/sessions/2026-12-${day}-${id8}.md`
  const { w, clock } = world(on, { files: { ...SET_UP,
    [sum('11', 'aaaaaaaa')]: record('closed', 'Newest, closed', '2026-12-11T11:00:00Z'),
    [sum('11', '99999999')]: record('in-progress', 'Recent', '2026-12-11T10:00:00Z'),
    [sum('11', 'c3c3c3c3')]: record('in-progress', 'Live', '2026-12-09T10:00:00Z'),
    [`${MD}/sessions/${SID3}.json`]: sessionJson({ ts: T0 }, SID3),
    [OTHER]: record('in-progress', 'Side job', '2026-12-09T09:00:00Z') } })
  await start($, clock)
  const ui = await pane($, 'terminal')
  expect(await missed(ui)).toBe(true)
  await ui.unmount()
  // eleven newer closed summaries push it out of the newest 10: not missed, and the 11th newest is never read
  for (let i = 0; i < 11; i++) w.files[sum('11', `d${String(i).padStart(7, '0')}`)] = record('closed', `Closed ${i}`, '2026-12-11T11:00:00Z')
  await clock.advance(10 * 30_000)
  const p = await pane($, 'terminal')
  expect(await missed(p)).toBe(false)
  expect(w.reads.filter(r => r === OTHER)).toHaveLength(1)
  await p.unmount()
})

for (const where of ['a foreign workspace', 'below MIN_VERSION'] as const)
  test(`31. D4: in ${where} a typed prompt writes nothing: no session-file write, no count, no marks`, async ($, on) => {
    const { w, clock } = world(on, { ...(where === 'below MIN_VERSION' ? { version: '2.1.340' } : {}),
      files: { ...SET_UP, ...(where === 'a foreign workspace' ? { [`${ROOT}/firm.config.json`]: '{}' } : {}), ...fewzhun('0.2.2'), [VOCAB_PATH]: VOCAB } })
    await start($, clock)
    for (const kind of ['composer', 'bridge']) {
      await typed($, 'fix the hook', kind)
      await typed($, 'nothing the vocabulary knows', kind)
    }
    await clock.settle()                       // before the first tick: any write here came from a prompt
    expect(w.writes).toEqual([])
    expect(w.session()).toBeUndefined()
    expect(w.runs).toEqual([])
  })

test('32. D2: an unknown task count is never drawn as zero: no tasks lamp, "?" on the card, a heading with no number', async ($, on) => {
  const { w, clock } = world(on, { files: { [`${ROOT}/CLAUDE.md`]: '#', [`${ROOT}/.claude/rules/overrides.md`]: '#', [`${ROOT}/.claude/workspace.yml`]: 'layout: 2\n',
    [`${ROOT}/handoff.md`]: handoff([item(1, 'P0'), item(2)]) } })
  await start($, clock)
  const check = async (why: string | null) => {
    for (const surface of SURFACES) {
      const ui = await pane($, surface)
      await ui.press({ key: 'tab-Tasks' })
      const tree = JSON.stringify(await ui.drawn(), (k, v) => k === 'handle' ? undefined : v)
      if (surface === 'desktop') {
        const card = String((await ui.findAll({ type: 'Svg' }))[1]?.props.alt)
        expect(card).toMatch(why ? new RegExp(`Tasks open: not known yet, ${why}\\.$`) : /Tasks open: 2 tasks, 1 to do first\.$/)
        const heads = (await ui.findAll({ type: 'Svg' })).map((s: any) => String(s.props.alt))
        expect(heads).toContain(why ? 'Tasks open' : 'Tasks open · 2')
      } else {
        expect(await ui.find({ type: 'Text', text: why ? `Tasks open: ? tasks · ${why}` : 'Tasks open: 2 tasks · 1 to do first' })).toBeTruthy()
        expect(await ui.find({ type: 'Text', text: why ? 'TASKS OPEN' : 'TASKS OPEN · 2' })).toBeTruthy()
      }
      expect(tree).not.toContain('0 tasks')
      await ui.unmount()
      const b = await band($, surface)
      if (why === 'after the upgrade') expect(JSON.stringify(await b.drawn())).not.toMatch(/tasks/)   // the one quiet upgrade row
      else if (surface === 'desktop') expect(String((await b.find({ type: 'Svg' }))?.props.alt)).toBe(why ? 'tasks not known yet, 0 to close out.' : '2 tasks open, 0 to close out.')
      else expect(JSON.stringify(await b.drawn()).includes(' 2 tasks · ')).toBe(!why)
      await b.unmount()
    }
  }
  await check(null)                                                       // a generated handoff: the count is known
  w.files[`${ROOT}/handoff.md`] = '<!-- wsse:handoff:end -->\n<!-- wsse:handoff:start -->\n'
  await clock.advance(30_000)
  await check('handoff needs repair')
  delete w.files[`${ROOT}/handoff.md`]
  await clock.advance(30_000)
  await check('no handoff yet')
  w.files[`${ROOT}/handoff.md`] = handoff([item(1, 'P0'), item(2)])
  w.files[`${ROOT}/.claude/workspace.yml`] = 'layout: 1\n'
  await clock.advance(30_000)
  await check('after the upgrade')
})

test('33. D3: before the first ask "checking..."; the runner asked and got no count: the snapshot says so and the card reads "Fewzhun gave no count here"', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2') },
    run: argv => argv.includes('pending') ? { exitCode: 1, stdout: '', stderr: 'no' } : { exitCode: 0, stdout: '', stderr: '' } })
  await start($, clock)
  const sub = async (line: RegExp) => {
    for (const surface of SURFACES) {
      const ui = await pane($, surface)
      expect(surface === 'desktop' ? String((await ui.findAll({ type: 'Svg' }))[1]?.props.alt)
        : JSON.stringify(await ui.find({ type: 'Text', text: /^To approve: / }))).toMatch(line)
      await ui.unmount()
    }
  }
  await sub(/To approve: (not known yet,|\? waiting ·) checking\.\.\./)   // no snapshot yet: not asked; R1: "?", never 0
  await clock.advance(60_000)                                             // the runner's first tick asks
  expect(w.runs.filter(r => r.argv.includes('pending'))).toHaveLength(1)
  expect(JSON.parse(w.files[SNAP_PATH]!)).toMatchObject({ approve_n: null, approve_checked: true })
  await sub(/To approve: (not known yet,|\? waiting ·) Fewzhun gave no count here/)
})

for (const [where, files] of [['a foreign workspace', { ...SET_UP, [`${ROOT}/firm.config.json`]: '{}' }], ['a folder that is not set up', {}]] as const)
  test(`34. R2: in ${where} the runner starts no process and writes no snapshot; the heartbeat and the lease go on`, async ($, on) => {
    const { w, clock } = world(on, { files: { ...files, ...fewzhun('0.2.2'), [VOCAB_PATH]: VOCAB } })
    await start($, clock)
    await clock.advance(11 * 30_000)           // two runner passes would have come
    expect(w.runs).toEqual([])
    expect(w.files[SNAP_PATH]).toBeUndefined()
    expect(w.session().ts).toBe(clock.now())
    expect(JSON.parse(w.files[LEASE_PATH]!)).toMatchObject({ owner: SID })
  })

for (const [where, o, line] of [['a foreign folder', { files: { ...SET_UP, [`${ROOT}/firm.config.json`]: '{}' } }, 'Managed by another system'],
  ['the home folder', { root: 'C:\\Users\\pat' }, 'Not a workspace folder'], ['a drive root', { root: 'C:\\' }, 'Not a workspace folder']] as const)
  test(`35. R2: in ${where} the Setup line reads "${line}" with no button`, async ($, on) => {
    const { w, clock } = world(on, o)
    await start($, clock)
    for (const surface of SURFACES) {
      const ui = await pane($, surface)
      expect(await ui.find({ type: 'Text', text: line })).toBeTruthy()
      expect(await ui.find({ type: 'Button', key: 'ws-setup' })).toBeFalsy()
      await ui.unmount()
    }
    expect(w.ran).toEqual([])
  })

test('37. R8: a snapshot over 10 minutes old reads as unknown: no approve count anywhere, processes not checked', async ($, on) => {
  const snap = (ts: number) => ({ [SNAP_PATH]: JSON.stringify({ v: 1, ts, approve_n: 4, approve_checked: true, sweep: { live: 2, degraded: false } }) })
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), ...snap(T0 - 10 * 60_000 - 1), [LEASE_PATH]: JSON.stringify({ owner: SID2, expires: T0 + 864e6 }) } })
  await start($, clock)
  const check = async (card: string, tab: string, processes: RegExp, lamp: boolean) => {
    const ui = await pane($, 'terminal')
    expect(await ui.find({ type: 'Text', text: card })).toBeTruthy()
    expect(await label(ui, 'tab-Approve')).toBe(tab)
    await ui.press({ key: 'tab-Health' })
    expect(await ui.find({ type: 'Text', text: processes })).toBeTruthy()
    await ui.unmount()
    const b = await band($, 'terminal')
    expect(JSON.stringify(await b.drawn()).includes(' 4 to approve · ')).toBe(lamp)
    await b.unmount()
  }
  await check('To approve: ? waiting · checking...', 'Approve', /^Background processes  Not checked yet/, false)
  Object.assign(w.files, snap(T0))             // a fresh one
  await clock.advance(30_000)
  await check('To approve: 4 waiting · waiting on you', 'Approve 4', /^Background processes  2 running/, true)
})

test('38. R8: a typed prompt that comes before the first read lands is counted once it lands', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP }, readHold: p => (p.endsWith('/handoff.md') ? 10_000 : 0) })
  await start($, clock)
  await typed($, 'start work')
  expect(ctx(w)).toBeUndefined()
  await clock.settle()
  expect(w.session()?.prompts ?? 0).toBe(0)
  await clock.advance(10_000)                  // the read lands
  await clock.settle()
  expect(w.session()).toMatchObject({ prompts: 1, last_prompt_ts: T0 })
  const b = await band($, 'terminal')
  expect(JSON.stringify(await b.drawn())).toContain(' 1 to close out ')
  await b.unmount()
})

test('39. R8: a failed first read is retried by the next tick', async ($, on) => {
  let fails = 1
  const { clock } = world(on, { files: { ...SET_UP }, rootFails: () => fails-- > 0 })
  await start($, clock)
  const p = await pane($, 'terminal')
  expect(await p.find({ type: 'Text', text: 'Loading...' })).toBeTruthy()
  await clock.advance(30_000)
  expect(await p.find({ type: 'Text', text: 'Loading...' })).toBeFalsy()
  await p.unmount()
  const b = await band($, 'terminal')
  expect(await ours(b)).toBe(true)
  await b.unmount()
})

for (const [where, root, at] of [['the home folder', 'C:\\Users\\pat', HOME], ['a drive root', 'C:\\', 'C:']] as const)
  test(`40. R2: in ${where} an old layout or a set-up shape draws no band and no Upgrade button; the rest is untouched`, async ($, on) => {
    const shape = (layout: number) => ({ [`${at}/CLAUDE.md`]: '#', [`${at}/.claude/rules/overrides.md`]: '#', [`${at}/.claude/workspace.yml`]: `layout: ${layout}\nset_up_by: workspace-superengine\n` })
    const { w, clock } = world(on, { root, files: shape(1) })
    await start($, clock)
    for (const layout of [1, 2]) {
      Object.assign(w.files, shape(layout))
      await clock.advance(30_000)
      // the shape really reads as an old layout (layout 1) or set up (layout 2)
      const p = await pane($, 'terminal')
      await p.press({ key: 'tab-Tasks' })
      expect(!!(await p.find({ type: 'Text', text: 'Tasks show here after the upgrade.' }))).toBe(layout === 1)
      await p.press({ key: 'tab-Health' })
      expect(await p.find({ type: 'Text', text: /^Background checks  Off in this folder/ })).toBeFalsy()
      await p.unmount()
      for (const surface of SURFACES) {
        const ui = await band($, surface)
        expect(await ours(ui)).toBe(false)
        expect(await ui.find({ key: 'wse-frame' })).toBeFalsy()
        expect(await ui.findAll({ type: 'Button' })).toHaveLength(0)
        expect(await ui.find({ type: 'Text', text: 'This workspace needs a quick upgrade.' })).toBeFalsy()
        await lower(ui)
        await ui.unmount()
      }
    }
    expect(w.ran).toEqual([])
  })

for (const [where, files] of [['a foreign folder', { ...SET_UP, [`${ROOT}/firm.config.json`]: '{}' }], ['a folder not set up', {}]] as const)
  test(`41. R2: in ${where} the Health row reads "Background checks  Off in this folder" (plain), never "Running in this window"`, async ($, on) => {
    const { w, clock } = world(on, { files })
    await start($, clock)
    await clock.advance(60_000)                  // takes the lease, then reads it back: this window holds it
    expect(JSON.parse(w.files[LEASE_PATH]!).owner).toBe(SID)
    for (const surface of SURFACES) {
      const ui = await pane($, surface)
      await ui.press({ key: 'tab-Health' })
      const row = await ui.find({ type: 'Text', text: /^Background checks  / })
      expect(row?.text).toBe('Background checks  Off in this folder')
      expect(await ui.find({ type: 'Text', text: 'Off in this folder' })).toBeTruthy()
      expect((await ui.find({ type: 'Text', text: 'Off in this folder' }))?.props.color).toBeUndefined()
      expect(await ui.find({ type: 'Text', text: /Running in this window/ })).toBeFalsy()
      await ui.unmount()
    }
  })

test('41b. the Fewzhun terms row reads "Ready" only when the vocabulary holds a usable term; one that parses but holds none reads "No vocabulary yet"', async ($, on) => {
  const unusable = [{ id: 'l', term: 'w'.repeat(81), aliases: [] }, { id: 'd', term: '-dash', aliases: ['dash'] }]
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), [VOCAB_PATH]: JSON.stringify({ version: 1, terms: unusable }) } })
  await start($, clock)
  const row = async (word: string, never: string) => {
    for (const surface of SURFACES) {
      const ui = await pane($, surface)
      await ui.press({ key: 'tab-Health' })
      expect((await ui.find({ type: 'Text', text: /^Fewzhun terms  / }))?.text).toMatch(new RegExp(`^Fewzhun terms  ${word}`))
      expect(await ui.find({ type: 'Text', text: never })).toBeFalsy()
      await ui.unmount()
    }
  }
  await row('No vocabulary yet', 'Ready')
  w.files[VOCAB_PATH] = JSON.stringify({ version: 1, terms: [...unusable, { id: 'hook', term: 'hook', aliases: [] }] })
  await clock.advance(30_000)
  await row('Ready', 'No vocabulary yet')
})

test('42. R1: Fewzhun detected and the approve count unknown: the Approve body is exactly "For now, you approve Fewzhun notes in the chat." and says nothing about waiting', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), [LEASE_PATH]: JSON.stringify({ owner: SID2, expires: T0 + 864e6 }) } })
  await start($, clock)
  await clock.advance(30_000)
  expect(w.files[SNAP_PATH]).toBeUndefined()   // no count was ever written
  for (const surface of SURFACES) {
    const ui = await pane($, surface)
    await ui.press({ key: 'tab-Approve' })
    expect(await label(ui, 'tab-Approve')).toBe('Approve')
    const body = await ui.find({ key: 'approve' })
    expect(body).toBeTruthy()
    const lines = (await ui.findAll({ type: 'Text', text: /you approve/ })).map((t: any) => t.text)
    expect(lines).toEqual(['For now, you approve Fewzhun notes in the chat.'])
    expect(JSON.stringify(body)).toContain('For now, you approve Fewzhun notes in the chat.')
    expect(JSON.stringify(body)).not.toMatch(/waiting/i)
    await ui.unmount()
  }
})

// Piece C: "to approve" counts both of Fewzhun's lists, pending and owner; owner items are answered in chat.
const OWNER_TAIL = ' answered in chat, not here: a setting, an import or a build. Ask Claude what is waiting for your approval.'
for (const [pending, owner, line] of [[2, 1, `1 of these is${OWNER_TAIL}`], [1, 2, `2 of these are${OWNER_TAIL}`], [3, 0, null]] as const)
  test(`43. C: ${pending} pending and ${owner} owner items count as 3 everywhere; the Approve tab ${line ? 'adds the owner line' : 'has no owner line'}`, async ($, on) => {
    const out = JSON.stringify({ pending: Array.from({ length: pending }, (_, i) => ({ id: `p${i}` })), owner: Array.from({ length: owner }, (_, i) => ({ id: `o${i}` })), no_id: 0, no_spoke: 0 })
    const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2') },
      run: argv => argv.includes('pending') ? { exitCode: 0, stdout: out, stderr: '' } : { exitCode: 0, stdout: '', stderr: '' } })
    await start($, clock)
    await clock.advance(60_000)                // the runner's first tick asks
    expect(JSON.parse(w.files[SNAP_PATH]!)).toMatchObject({ approve_n: 3, approve_owner: owner, approve_checked: true })
    for (const surface of SURFACES) {
      const ui = await pane($, surface)
      await ui.press({ key: 'tab-Approve' })
      expect(await label(ui, 'tab-Approve')).toBe('Approve 3')
      expect(await ui.find({ type: 'Text', text: 'For now, you approve Fewzhun notes in the chat. 3 waiting.' })).toBeTruthy()
      const lines = (await ui.findAll({ type: 'Text', text: /answered in chat/ })).map((t: any) => [t.text, t.props.dimColor])
      expect(lines).toEqual(line ? [[line, true]] : [])
      if (line) expect(JSON.stringify(await ui.find({ key: 'approve' }))).toContain(line)
      await ui.unmount()
      const b = await band($, surface)
      if (surface === 'desktop') expect(String((await b.find({ type: 'Svg' }))?.props.alt)).toMatch(/^3 to approve/)
      else expect(JSON.stringify(await b.drawn())).toContain(' 3 to approve · ')
      await b.unmount()
    }
  })

test('44. C: with the count unknown there is never an owner line: no snapshot, a stale one, Fewzhun gave no count', async ($, on) => {
  const seed = (o: Record<string, unknown>) => ({ [SNAP_PATH]: JSON.stringify({ v: 1, ts: T0, approve_checked: true, sweep: null, ...o }) })
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2'), [LEASE_PATH]: JSON.stringify({ owner: SID2, expires: T0 + 864e6 }) } })
  await start($, clock)
  const none = async () => {
    for (const surface of SURFACES) {
      const ui = await pane($, surface)
      await ui.press({ key: 'tab-Approve' })
      expect(await label(ui, 'tab-Approve')).toBe('Approve')
      expect(await ui.find({ type: 'Text', text: 'For now, you approve Fewzhun notes in the chat.' })).toBeTruthy()
      expect(await ui.find({ type: 'Text', text: /answered in chat/ })).toBeFalsy()
      await ui.unmount()
    }
  }
  await none()                                                            // no snapshot
  Object.assign(w.files, seed({ ts: T0 - 10 * 60_000 - 1, approve_n: 3, approve_owner: 1 }))
  await clock.advance(30_000)
  await none()                                                            // stale: over 10 minutes old
  Object.assign(w.files, seed({ ts: clock.now(), approve_n: null, approve_owner: 2 }))
  await clock.advance(30_000)
  await none()                                                            // asked, no count
  Object.assign(w.files, seed({ ts: clock.now(), approve_n: 3, approve_owner: 1 }))
  await clock.advance(30_000)                                             // the same file with a known count: the line shows
  const ui = await pane($, 'terminal')
  await ui.press({ key: 'tab-Approve' })
  expect(await ui.find({ type: 'Text', text: `1 of these is${OWNER_TAIL}` })).toBeTruthy()
  await ui.unmount()
})

test('44b. C: the runner asked and Fewzhun gave no count: the snapshot holds approve_owner 0 and no owner line is drawn', async ($, on) => {
  const { w, clock } = world(on, { files: { ...SET_UP, ...fewzhun('0.2.2') },
    run: argv => argv.includes('pending') ? { exitCode: 3, stdout: JSON.stringify({ pending: [1], owner: [1, 2] }), stderr: '' } : { exitCode: 0, stdout: '', stderr: '' } })
  await start($, clock)
  await clock.advance(60_000)
  expect(JSON.parse(w.files[SNAP_PATH]!)).toMatchObject({ approve_n: null, approve_owner: 0, approve_checked: true })
  for (const surface of SURFACES) {
    const ui = await pane($, surface)
    await ui.press({ key: 'tab-Approve' })
    expect(await ui.find({ type: 'Text', text: /answered in chat/ })).toBeFalsy()
    await ui.unmount()
  }
})

// Piece D: the Graph button has Fewzhun build the full graph page and open the browser; only the exit code is read.
const GRAPH_ARGV = ['node', CLI, 'graph', 'view', '--open']
const GRAPH_LINE = {
  idle: 'Opens a map of your whole brain in the browser on your computer. A big one can take a little while.',
  working: 'Building the page. Your browser opens when it is ready.',
  opened: 'Opened in the browser on your computer.',
  none: 'No graph yet.',
  failed: 'The graph could not be opened here.',
}
const OK: Run = { exitCode: 0, stdout: '', stderr: '' }
/** Fewzhun 0.2.2; another live window holds the lease, so no runner work starts a process. */
const graphWorld = (on: any, graph: (argv: string[]) => Run | Promise<Run>, version = '0.2.2') =>
  world(on, { files: { ...SET_UP, ...fewzhun(version), [LEASE_PATH]: JSON.stringify({ owner: SID2, expires: T0 + 864e6 }) },
    run: argv => argv.includes('graph') ? graph(argv) : OK })
const toGraph = async (ui: any) => { await ui.press({ key: 'tab-Fewzhun' }); await ui.press({ key: 'brain-Graph' }) }
const graphLine = async (ui: any, line: string) => {
  const t = await ui.find({ type: 'Text', text: line })
  expect(t?.props.dimColor).toBe(true)
  expect(JSON.stringify(await ui.find({ key: 'brain-Graph', type: 'Box' }))).toContain(line)
}

for (const [what, res, line] of [['exit 0', OK, GRAPH_LINE.opened], ['exit 1', { exitCode: 1, stdout: '', stderr: '' }, GRAPH_LINE.none],
  ['exit 3', { exitCode: 3, stdout: '', stderr: 'x' }, GRAPH_LINE.failed], ['a rejected run', 'reject', GRAPH_LINE.failed]] as const)
  test(`45. D: each Graph press runs "graph view --open" once in the workspace and nothing else; ${what} shows "${line}"`, async ($, on) => {
    const { w, clock } = graphWorld(on, () => res)
    await start($, clock)
    for (const surface of SURFACES) {
      const ui = await pane($, surface)
      await toGraph(ui)
      const before = w.runs.length
      await ui.press({ key: 'graph-open' })
      await clock.settle()
      const runs = w.runs.slice(before)
      expect(runs.map(r => r.argv)).toEqual([GRAPH_ARGV])
      expect(runs[0]!.init).toMatchObject({ cwd: ROOT, timeoutMs: 120000 })
      expect(runs[0]!.argv).not.toContain('--json')
      expect(await label(ui, 'graph-open')).toBe('Open the full graph')
      await graphLine(ui, line)
      expect(await ui.find({ type: 'Text', text: GRAPH_LINE.idle })).toBeFalsy()
      await ui.unmount()
    }
    expect(w.runs.map(r => r.argv)).toEqual(Array(3).fill(GRAPH_ARGV))   // the three presses, and no other process at all
    expect(w.toasts).toEqual([])
  })

for (const [what, res, line] of [
  ['exit 0 with text on stdout and stderr', { exitCode: 0, stdout: 'Wrote C:/ws/graph.html\nOpening the browser\n', stderr: 'warning: 3 nodes have no links\n' }, GRAPH_LINE.opened],
  ['exit 1 with text on stdout and stderr', { exitCode: 1, stdout: 'No graph yet. Run an ingest first.\n', stderr: 'error: the brain is empty\n' }, GRAPH_LINE.none]] as const)
  test(`45b. D: only the exit code is read; ${what} shows "${line}"`, async ($, on) => {
    const { w, clock } = graphWorld(on, () => res)
    await start($, clock)
    for (const surface of SURFACES) {
      const ui = await pane($, surface)
      await toGraph(ui)
      await ui.press({ key: 'graph-open' })
      await clock.settle()
      await graphLine(ui, line)
      await ui.unmount()
    }
    expect(w.runs.map(r => r.argv)).toEqual(Array(3).fill(GRAPH_ARGV))
    expect(w.toasts).toEqual([])
  })

test('46. D: while the first run is pending a second press starts no second run, and the button reads "Opening..." over the working line', async ($, on) => {
  let release: (r: Run) => void = () => {}
  const { w, clock } = graphWorld(on, () => new Promise<Run>(res => { release = res }))
  await start($, clock)
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await pane($, surface)
    await toGraph(ui)
    const before = w.runs.length
    await ui.press({ key: 'graph-open' })
    await clock.settle()
    expect(w.runs.length).toBe(before + 1)
    expect(await label(ui, 'graph-open')).toBe('Opening...')
    await graphLine(ui, GRAPH_LINE.working)
    await ui.press({ key: 'graph-open' })      // ignored: one is working
    await clock.settle()
    expect(w.runs.length).toBe(before + 1)
    expect(await label(ui, 'graph-open')).toBe('Opening...')
    await graphLine(ui, GRAPH_LINE.working)
    release(OK)
    await clock.settle()
    expect(await label(ui, 'graph-open')).toBe('Open the full graph')
    await graphLine(ui, GRAPH_LINE.opened)
    await ui.unmount()
  }
  expect(w.runs.map(r => r.argv)).toEqual([GRAPH_ARGV, GRAPH_ARGV])     // once per surface: a press after it finished runs again
})

test('46b. D: a pane tab or Fewzhun sub-tab press puts a finished Graph result back to the idle line', async ($, on) => {
  const { w, clock } = graphWorld(on, () => OK)
  await start($, clock)
  for (const surface of SURFACES) {
    const ui = await pane($, surface)
    await toGraph(ui)
    await graphLine(ui, GRAPH_LINE.idle)       // a pane opened after an earlier press: the earlier result is gone
    await ui.press({ key: 'graph-open' })
    await clock.settle()
    await graphLine(ui, GRAPH_LINE.opened)
    await ui.press({ key: 'tab-Workspace' })
    await ui.press({ key: 'tab-Fewzhun' })     // back: the sub-tab is still Graph
    await graphLine(ui, GRAPH_LINE.idle)
    expect(await ui.find({ type: 'Text', text: GRAPH_LINE.opened })).toBeFalsy()
    await ui.press({ key: 'graph-open' })
    await clock.settle()
    await graphLine(ui, GRAPH_LINE.opened)
    await ui.press({ key: 'brain-Feed' })
    await ui.press({ key: 'brain-Graph' })
    await graphLine(ui, GRAPH_LINE.idle)
    expect(await ui.find({ type: 'Text', text: GRAPH_LINE.opened })).toBeFalsy()
    await ui.unmount()
  }
  expect(w.runs.map(r => r.argv)).toEqual(Array(6).fill(GRAPH_ARGV))
})

test('46c. D: a tab or sub-tab press while a run is pending keeps "Opening..." and the working line; the result still lands', async ($, on) => {
  let release: (r: Run) => void = () => {}
  const { w, clock } = graphWorld(on, () => new Promise<Run>(res => { release = res }))
  await start($, clock)
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await pane($, surface)
    await toGraph(ui)
    await ui.press({ key: 'graph-open' })
    await clock.settle()
    await graphLine(ui, GRAPH_LINE.working)
    await ui.press({ key: 'tab-Health' })
    await ui.press({ key: 'tab-Fewzhun' })
    await ui.press({ key: 'brain-Audit' })
    await ui.press({ key: 'brain-Graph' })
    expect(await label(ui, 'graph-open')).toBe('Opening...')
    await graphLine(ui, GRAPH_LINE.working)
    release(OK)
    await clock.settle()
    expect(await label(ui, 'graph-open')).toBe('Open the full graph')
    await graphLine(ui, GRAPH_LINE.opened)
    await ui.unmount()
  }
  expect(w.runs.map(r => r.argv)).toEqual([GRAPH_ARGV, GRAPH_ARGV])
})

test('47. D: Fewzhun 0.2.1 shows the update line and no button; with no Fewzhun the tab reads as before', async ($, on) => {
  const { w, clock } = graphWorld(on, () => OK, '0.2.1')
  await start($, clock)
  for (const surface of SURFACES) {
    const ui = await pane($, surface)
    await toGraph(ui)
    await graphLine(ui, 'The full graph needs a Fewzhun update.')
    expect(await ui.find({ type: 'Button', key: 'graph-open' })).toBeFalsy()
    expect(await ui.find({ type: 'Text', text: GRAPH_LINE.idle })).toBeFalsy()
    await ui.unmount()
  }
  delete w.files[CLI_JSON]
  await clock.advance(30_000)
  for (const surface of SURFACES) {
    const ui = await pane($, surface)
    await ui.press({ key: 'tab-Fewzhun' })
    expect(await ui.find({ type: 'Text', text: NO_FEWZHUN })).toBeTruthy()
    for (const key of ['brain-Graph', 'graph-open']) expect(await ui.find({ type: 'Button', key })).toBeFalsy()
    await ui.unmount()
  }
  expect(w.runs).toEqual([])
})
