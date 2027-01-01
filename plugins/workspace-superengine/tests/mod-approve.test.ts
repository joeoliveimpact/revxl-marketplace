import { test, expect } from 'claude-code/testing'
import { APPROVE as W } from '../hooks/mod/words'
import { CLI, LEASE_PATH, ROOT, SET_UP, SID, SID2, SNAP_PATH, SURFACES, T0, band, fewzhun, label, pane, start, world } from './mod-world'
import type { Run } from './mod-world'

// The Approve tab (hooks/mod/approve.ts): suggestions for everyone, Fewzhun's cards from 0.2.5. The scripts and Fewzhun's
// CLI are answered here; scripts/suggestions.py --selftest and Fewzhun's own contract tests cover the other side.

const SG = (n: number, o: Record<string, unknown> = {}) => ({ id: `SG-a1b2c3d4-${n}`, kind: 'rule', how: 'said', line: `Line ${n}`, sha: `${n}`.repeat(16), sessions: 1, first: '2026-12-01', everywhere: true, ...o })
const NOTE = (n: number, o: Record<string, unknown> = {}) => ({ kind: 'note', id: `note-${n}`, sha: 's', nonce: `nonce-${n}`, spoke: 'x', title: `Note ${n}`, what: `Body ${n}\n${'word '.repeat(200)}end ${n}`, why: 'wsse:a1b2c3d4@2026-12-01', ...o })
const HELD = { [LEASE_PATH]: JSON.stringify({ owner: SID2, expires: T0 + 864e6 }) }   // another window is the runner
const out = (o: unknown, exitCode = 0): Run => ({ exitCode, stdout: JSON.stringify(o) + '\n', stderr: '' })

/** A small stand-in for suggestions.py and Fewzhun's CLI that keeps state, so a press changes the next list. */
function desk(on: any, o: { suggest?: any[]; notes?: any[]; canApprove?: boolean; files?: Record<string, string>; settle?: () => Run; signed?: boolean; decide?: () => Run; version?: string } = {}) {
  const st = { suggest: [...(o.suggest ?? [])], notes: [...(o.notes ?? [])], canApprove: o.canApprove ?? false, card: null as string | null, long: {} as Record<string, boolean> }
  const files = { ...SET_UP, ...HELD, ...(o.version ? fewzhun(o.version) : {}), ...(o.files ?? {}) }
  const made = world(on, { files, run: argv => {
    const a = argv.join(' ')
    if (a.includes('suggestions list')) return out({ ok: true, items: st.suggest, long: st.long })
    if (a.includes('suggestions settle')) {
      if (o.settle) return o.settle()
      st.suggest = st.suggest.filter(x => !argv.includes(x.id))
      return out({ ok: true, answer: 'yes' })
    }
    if (a.includes('suggestions undo')) { st.suggest = [...(o.suggest ?? [])].filter(x => argv.includes(x.id) || st.suggest.includes(x)); return out({ ok: true, undone: true }) }
    if (a.includes('approvals open')) return o.signed ? out({ ok: false, error: 'signed', exit: 2 }, 2)
      : out({ items: [...st.notes, ...(st.card ? [{ kind: 'pane_approver', id: st.card, nonce: null, title: 'Pane approvals for Pat', what: 'The whole card', why: 'the pane asked' }] : [])], approved_suggestions: [], pane_can_approve: st.canApprove, pane_keys_dir: 'k', session_rule: 'r' })
    if (a.includes('approvals add-pane')) { st.card = 'pane-0123456789ab'; return out({ ok: true, registered: false, change: st.card, show: 's', ask: { questions: [] } }) }
    if (a.includes('approvals decide')) { if (o.decide) return o.decide(); st.notes = st.notes.filter(x => !argv.includes(x.nonce)); return out({ ok: true, kind: 'note', id: 'x', decision: 'approve', row: {} }) }
    return { exitCode: 0, stdout: '', stderr: '' }
  } })
  return { ...made, st, did: (what: string) => made.w.runs.filter(r => r.argv.join(' ').includes(what)) }
}
const openTab = async ($: any, clock: any, surface: any) => { const ui = await pane($, surface); await ui.press({ key: 'tab-Approve' }); await clock.settle(); return ui }
const has = async (ui: any, text: string | RegExp) => !!(await ui.find({ type: 'Text', text }))
/** Presses "Turn on" and waits until Claude was sent the card. The key's fingerprint (crypto.subtle) is made off the mock
 *  clock, so one settle() can come back before add-pane ran when the computer is slow. */
const pressTurnOn = async (ui: any, clock: any, w: any) => {
  const sent = w.ran.length
  await ui.press({ key: 'fz-on-btn' })
  for (let i = 0; i < 400 && w.ran.length === sent; i++) { await new Promise(r => setTimeout(r, 5)); await clock.settle() }
  expect(w.ran.length).toBe(sent + 1)
}

for (const surface of SURFACES)
  test(`${surface}: suggestions show without Fewzhun: the guess, the exact line, where it goes, three buttons, at most three cards`, async ($, on) => {
    const { clock } = desk(on, { suggest: [SG(1), SG(2, { kind: 'memory', how: 'seen', sessions: 3 }), SG(3, { kind: 'skill', how: 'seen', sessions: 2, everywhere: false }), SG(4), SG(5)] })
    await start($, clock)
    const ui = await openTab($, clock, surface)
    expect(await ui.drawn()).toBeTruthy()
    expect(await label(ui, 'tab-Approve')).toBe('Approve 5')
    for (const t of ['Looks like a rule', 'Line 1', 'You said it. A yes adds this line to CLAUDE.md, under "My rules".', 'Looks like a memory',
      'It came up in 3 sessions. A yes adds this line to CLAUDE.md, under "Things to remember".', 'Looks like a skill', 'It came up in 2 sessions. A yes starts a helper that drafts it for you.', '2 more waiting']) expect(await has(ui, t)).toBe(true)
    expect(await has(ui, 'Line 4')).toBe(false)
    expect(await label(ui, 'sg-here-SG-a1b2c3d4-1')).toBe('This workspace')
    expect(await label(ui, 'sg-all-SG-a1b2c3d4-1')).toBe('Everywhere')
    expect(await label(ui, 'sg-no-SG-a1b2c3d4-1')).toBe('No')
    expect(await label(ui, 'sg-all-SG-a1b2c3d4-3')).toBeUndefined()   // a workspace that hides client names
    expect(await has(ui, /Fewzhun/)).toBe(false)
    await ui.unmount()
  })

test('the card highlights where Claude thinks it belongs and says why; the buttons stay in place, and either one can be pressed', async ($, on) => {
  const { clock, did } = desk(on, { suggest: [SG(1, { place: 'everywhere' }), SG(2, { place: 'workspace' }), SG(3, { place: 'everywhere', everywhere: false })] })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  const lit = async (n: number) => (await ui.findAll({ type: 'Button' })).filter((b: any) => new RegExp(`^sg-(here|all|no)-SG-a1b2c3d4-${n}$`).test(String(b.key))).map((b: any) => [b.props.label, b.props.variant === 'primary'])
  expect(await lit(1)).toEqual([['This workspace', false], ['Everywhere', true], ['No', false]])
  expect(await lit(2)).toEqual([['This workspace', true], ['Everywhere', false], ['No', false]])
  expect(await lit(3)).toEqual([['This workspace', true], ['No', false]])          // client names are hidden here: one place, nothing to suggest
  expect(await ui.findAll({ type: 'Text', text: W.place.everywhere })).toHaveLength(1)
  expect(await ui.findAll({ type: 'Text', text: W.place.workspace })).toHaveLength(1)
  await ui.press({ key: 'sg-here-SG-a1b2c3d4-1' })
  await clock.settle()
  expect(did('suggestions settle')[0]!.argv.slice(-1)).toEqual(['workspace'])
  await ui.unmount()
})

test('one press on This workspace settles that card with its fingerprint, says what was added; Undo takes it back and the card returns', async ($, on) => {
  const { w, clock, did } = desk(on, { suggest: [SG(1), SG(2)] })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  await ui.press({ key: 'sg-here-SG-a1b2c3d4-1' })
  await clock.settle()
  expect(did('suggestions settle').map(r => r.argv.slice(4))).toEqual([['suggestions', 'settle', '-', 'SG-a1b2c3d4-1', 'yes', '--session', SID, '--sha', '1'.repeat(16), '--kind', 'rule', '--where', 'workspace']])
  expect(did('suggestions settle')[0]!.init).toMatchObject({ cwd: ROOT, env: { CLAUDE_PROJECT_DIR: ROOT } })
  expect(await has(ui, 'Added to this workspace: "Line 1"')).toBe(true)
  expect(await label(ui, 'tab-Approve')).toBe('Approve 1')
  expect(w.ran).toEqual([])                                     // code writes it: Claude is not asked
  await ui.press({ key: 'sg-undo' })
  await clock.settle()
  expect(did('suggestions undo').map(r => r.argv.slice(4))).toEqual([['suggestions', 'undo', '-', 'SG-a1b2c3d4-1', '--session', SID]])
  expect(await has(ui, W.undone)).toBe(true)
  expect(await label(ui, 'sg-undo')).toBeUndefined()
  // Joe, 12.30.26: "it didn't come back into the panel". It does, with its buttons.
  expect(await label(ui, 'tab-Approve')).toBe('Approve 2')
  expect(await label(ui, 'sg-here-SG-a1b2c3d4-1')).toBe('This workspace')
  await ui.unmount()
})

test('Make it a: another kind is what gets settled; Everywhere and No pass their answer; a skill starts the builder with its id and place', async ($, on) => {
  const { w, clock, did } = desk(on, { suggest: [SG(1), SG(2), SG(3, { kind: 'skill' })] })
  await start($, clock)
  const ui = await openTab($, clock, 'terminal')
  await ui.press({ key: 'sg-as-memory-SG-a1b2c3d4-1' })
  expect(await has(ui, 'Looks like a memory')).toBe(true)
  await ui.press({ key: 'sg-all-SG-a1b2c3d4-1' })
  await clock.settle()
  await ui.press({ key: 'sg-no-SG-a1b2c3d4-2' })
  await clock.settle()
  expect(await has(ui, 'Not kept: "Line 2"')).toBe(true)
  await ui.press({ key: 'sg-here-SG-a1b2c3d4-3' })
  await clock.settle()
  expect(did('suggestions settle').map(r => r.argv.slice(7).filter(x => !['--session', SID, '--sha'].includes(x)).join(' ')))
    .toEqual([`SG-a1b2c3d4-1 yes ${'1'.repeat(16)} --kind memory --where everywhere`, `SG-a1b2c3d4-2 no ${'2'.repeat(16)}`, `SG-a1b2c3d4-3 yes ${'3'.repeat(16)} --kind skill --where workspace`])
  expect([w.ran, w.ranArgs]).toEqual([['workspace-superengine:build-suggested-skill'], ['SG-a1b2c3d4-3 workspace']])
  expect(await has(ui, W.building)).toBe(true)
  expect(await has(ui, W.none)).toBe(true)
  await ui.unmount()
})

test('a refused or failed answer says why, keeps the card and adds nothing', async ($, on) => {
  const answers: Run[] = [out({ ok: false, reason: 'That suggestion changed since it was shown. Look at it again first.' }), 'reject', { exitCode: 0, stdout: '', stderr: '' }]
  const { w, clock } = desk(on, { suggest: [SG(1)], settle: () => answers.shift()! })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  for (const want of ['That suggestion changed since it was shown. Look at it again first.', W.failed, W.failed]) {
    await ui.press({ key: 'sg-here-SG-a1b2c3d4-1' })
    await clock.settle()
    expect(w.toasts.at(-1)).toBe(want)
    expect(await has(ui, 'Line 1')).toBe(true)
    expect(await has(ui, /^Added/)).toBe(false)
  }
  await ui.unmount()
})

test('the band: no approve lamp without Fewzhun and nothing suggested; with suggestions it counts them, also from the runner\'s snapshot alone', async ($, on) => {
  const { w, clock } = desk(on, {})
  await start($, clock)
  const alt = async () => { const b = await band($, 'desktop'); const t = String((await b.find({ type: 'Svg' }))?.props.alt); await b.unmount(); return t }
  expect(await alt()).toBe('tasks not known yet, 0 to close out.')
  w.files[SNAP_PATH] = JSON.stringify({ v: 1, ts: clock.now(), approve_n: null, approve_checked: false, suggest_n: 0, sweep: null })
  await clock.advance(30_000)
  expect(await alt()).toBe('tasks not known yet, 0 to close out.')
  w.files[SNAP_PATH] = JSON.stringify({ v: 1, ts: clock.now(), approve_n: null, approve_checked: false, suggest_n: 2, sweep: null })
  await clock.advance(30_000)
  expect(await alt()).toBe('2 to approve, tasks not known yet, 0 to close out.')
})

test('an old layout lists nothing and says when suggestions start', async ($, on) => {
  const { clock, did } = desk(on, { files: { [`${ROOT}/.claude/workspace.yml`]: 'layout: 1\n' }, suggest: [SG(1)] })
  await start($, clock)
  const ui = await openTab($, clock, 'terminal')
  expect(await has(ui, W.afterUpgrade)).toBe(true)
  expect(did('suggestions')).toEqual([])
  await ui.unmount()
})

for (const surface of SURFACES)
  test(`${surface}: Fewzhun 0.2.5: each card shows its whole text; no Approve button before the pane is turned on; a card without a nonce goes to the chat`, async ($, on) => {
    const { w, clock } = desk(on, { version: '0.2.5', notes: [NOTE(1), NOTE(2, { kind: 'config_change', nonce: null, id: 'cfg-1', title: 'A setting' })] })
    await start($, clock)
    const ui = await openTab($, clock, surface)
    expect(await ui.drawn()).toBeTruthy()
    expect(await has(ui, NOTE(1).what)).toBe(true)
    expect(await label(ui, 'fz-yes-note-1')).toBeUndefined()
    expect(await label(ui, 'fz-on-btn')).toBe('Turn on')
    expect(await label(ui, 'fz-chat-cfg-1')).toBe('Ask me in the chat')
    await ui.press({ key: 'fz-chat-cfg-1' })
    await clock.settle()
    expect(w.ran).toEqual(['fewzhun-superengine:fewzhun-approve'])
    expect(w.ranArgs[0]).toContain('cfg-1')
    await ui.unmount()
  })

test('Turn on: only the key\'s fingerprint goes to add-pane, Claude is sent the one card, and the buttons come when the answer is in', async ($, on) => {
  const { w, clock, st, did } = desk(on, { version: '0.2.5', notes: [NOTE(1), NOTE(2)] })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  await pressTurnOn(ui, clock, w)
  const add = did('approvals add-pane')
  expect(add.map(r => r.argv)).toEqual([['node', CLI, 'approvals', 'add-pane', '--session', 'wsse-pane', '--json']])
  const key = w.store.pane.key
  expect(key).toMatch(/^[0-9a-f]{64}$/)
  expect(add[0]!.init.stdin).toMatch(/^[0-9a-f]{64}$/)
  expect(add[0]!.init.stdin).not.toBe(key)                      // the fingerprint, never the key
  expect([w.ran, w.ranArgs[0]!.includes('pane-0123456789ab')]).toEqual([['fewzhun-superengine:fewzhun-approve'], true])
  expect(await has(ui, W.asking)).toBe(true)
  await clock.advance(30_000)                                   // still waiting in the chat: no second card is opened
  await clock.advance(30_000)
  expect(did('approvals add-pane')).toHaveLength(1)
  expect(await label(ui, 'fz-yes-note-1')).toBeUndefined()
  st.card = null; st.canApprove = true                          // the owner approved
  await clock.advance(30_000)
  await clock.settle()
  expect(await label(ui, 'fz-yes-note-1')).toBe('Approve')
  await ui.press({ key: 'fz-yes-note-1' })
  await clock.settle()
  await ui.press({ key: 'fz-no-note-2' })
  await clock.settle()
  expect(did('approvals decide').map(r => [r.argv.slice(3), r.init.stdin])).toEqual([
    [['decide', 'nonce-1', 'approve', '--session', 'wsse-pane', '--json'], key], [['decide', 'nonce-2', 'reject', '--session', 'wsse-pane', '--json'], key]])
  expect(w.runs.some(r => r.argv.includes(key))).toBe(false)    // never on a command line
  expect(w.toasts).toEqual(['Approved.', 'Rejected.'])
  expect(await has(ui, '1 note approved. It counts once Claude files it.')).toBe(true)
  await ui.press({ key: 'fz-file-btn' })
  await clock.settle()
  expect(w.ran.at(-1)).toBe('fewzhun-superengine:fewzhun-approve')
  await ui.unmount()
})

for (const mode of ['standard', 'beginner'])
  test(`${mode}: notes approved before this window opened still show File them now; pressing it starts Fewzhun's skill and the old count is not shown again`, async ($, on) => {
    const { w, clock } = desk(on, { version: '0.2.5', files: { [`${ROOT}/.claude/workspace.yml`]: `layout: 2\nverbosity: ${mode}\n` } })
    w.files[SNAP_PATH] = JSON.stringify({ v: 1, ts: clock.now(), approve_n: 0, approve_file: 6, approve_checked: true, suggest_n: 0, sweep: null })
    await start($, clock)
    const ui = await openTab($, clock, 'desktop')
    expect(await has(ui, '6 notes approved. They count once Claude files them.')).toBe(true)
    await ui.press({ key: 'fz-file-btn' })
    await clock.settle()
    expect(w.ran.at(-1)).toBe('fewzhun-superengine:fewzhun-approve')
    expect(await label(ui, 'fz-file-btn')).toBeUndefined()
    await ui.unmount()
  })

test('the owner says no to the pane: it says so and offers again; a later refused press turns the buttons off with Fewzhun\'s reason', async ($, on) => {
  const { w, clock, st } = desk(on, { version: '0.2.5', notes: [NOTE(1)], decide: () => out({ ok: false, reason: 'this pane key is not registered' }, 1) })
  await start($, clock)
  const ui = await openTab($, clock, 'terminal')
  await pressTurnOn(ui, clock, w)
  st.card = null
  await clock.advance(30_000)
  await clock.settle()
  expect(await has(ui, W.refused)).toBe(true)
  expect(await label(ui, 'fz-on-btn')).toBe('Turn on')
  await pressTurnOn(ui, clock, w)
  st.card = null; st.canApprove = true
  await clock.advance(30_000)
  await clock.settle()
  await ui.press({ key: 'fz-yes-note-1' })
  await clock.settle()
  expect(w.toasts.at(-1)).toBe('this pane key is not registered')
  expect(await label(ui, 'fz-yes-note-1')).toBeUndefined()
  expect(await has(ui, 'this pane key is not registered')).toBe(true)
  await ui.unmount()
})

test('a pane allowed before has its buttons at once in a new session; signed approvals get one line and no button', async ($, on) => {
  const { w, clock } = desk(on, { version: '0.2.5', notes: [NOTE(1)], canApprove: true })
  w.store.pane = { key: 'a'.repeat(64), ok: { 'c__ws-e8ff260f': true } }
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  expect(await label(ui, 'fz-yes-note-1')).toBe('Approve')
  expect(w.runs.some(r => r.argv.includes('add-pane'))).toBe(false)
  await ui.unmount()
})

test('signed approvals: one line, nothing to press', async ($, on) => {
  const { clock } = desk(on, { version: '0.2.5', signed: true })
  await start($, clock)
  const ui = await openTab($, clock, 'desktop')
  expect(await has(ui, W.signed)).toBe(true)
  expect(await label(ui, 'fz-on-btn')).toBeUndefined()
  await ui.unmount()
})
