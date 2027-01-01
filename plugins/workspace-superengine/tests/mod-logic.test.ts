import { test, expect } from 'claude-code/testing'
import { LOOP_APPROVED, MIN_VERSION, PARTS, RECORDS_LINE, agoText, asksAboutEarlierWork, clip, countsOf, fallbackLine,
  fewzhunCan, graphResultOf, isRunner, leaseAction, matchTerms, newTerms, parseHandoff, parseRecord, promptPlan,
  sessionFile, setupState, validSid, versionAtLeast, wsKey, healthRows, leaseOf, notClosedOut, openItems,
  paneListOf, pendingOf, pressOf, sessionOf, settledOf, suggestionsOf, withVerbosity, snapshotOf, sweepOf, cliJsonCandidates, fitBlocks, isWork, modRoot,
  tasksLine, validName, unsafeSetupRoot, usableTerm, vocabTerms } from '../hooks/mod/logic'
import type { SetupInput } from '../hooks/mod/logic'
import { approveSub, footOf, lampColors, lampsAlt, lampsSlim, pairCards, tasksSub } from '../hooks/mod/lib'
import type { Counts } from '../hooks/mod/lib'

test('version gate: 2.1.341 and later; older or unreadable is off', () => {
  expect(MIN_VERSION).toBe('2.1.341')
  for (const v of ['2.1.341', '2.1.342', '2.1.341-dev', '2.1.400-dev.20261211.t1', '2.2.0', '3.0.0']) expect(versionAtLeast(v, MIN_VERSION)).toBe(true)
  for (const v of ['2.1.340', '2.1.332', '2.0.999', '', undefined, 'dev', '2.1']) expect(versionAtLeast(v, MIN_VERSION)).toBe(false)
})

test('R4 wsKey: the last 40 sanitised chars, then - and an FNV-1a hash of the whole root; punctuation and script never collide', () => {
  expect(wsKey('C:\\Users\\Pat\\My WS')).toBe('c__users_pat_my_ws-0bb45e7e')
  expect(wsKey('/home/pat/ws')).toBe('_home_pat_ws-d26a7a46')
  expect(wsKey('C:\\ws')).toBe('c__ws-e8ff260f')
  expect(wsKey('C:/Ws')).toBe(wsKey('C:\\ws'))                  // slashes and case are the same root
  expect(wsKey('a')).toBe('a-e40c292c')                         // the published FNV-1a 32-bit vectors
  expect(wsKey('foobar')).toBe('foobar-bf9cf968')
  const long = 'C:/' + 'a'.repeat(200)
  expect(wsKey(long)).toBe('a'.repeat(40) + '-e878ffdd')
  expect(wsKey(long).length).toBe(49)
  // roots differing only in punctuation, or in script with the same length, get different keys
  const keys = ['C:/a-b', 'C:/a_b', 'C:/a.b'].map(wsKey)
  expect(new Set(keys).size).toBe(3)
  expect(wsKey('C:/日本')).not.toBe(wsKey('C:/中国'))
  expect(wsKey('C:/日本')).toBe('c____-3302c954')
})

test('wsKey: a trailing slash (or several) names the same workspace', () => {
  expect(wsKey('C:/Work/Proj/')).toBe(wsKey('C:/Work/Proj'))
  expect(wsKey('C:\\Work\\Proj\\\\')).toBe(wsKey('C:/Work/Proj'))
  expect(wsKey('/srv/work/ws/')).toBe(wsKey('/srv/work/ws'))
  expect(wsKey('C:\\ws\\')).toBe('c__ws-e8ff260f')
})

test('R2 unsafeSetupRoot: the home folder or a drive root, by normalised lowercase path with trailing slashes removed', () => {
  for (const [root, home] of [['C:/Users/pat', 'C:\\Users\\pat'], ['c:\\users\\PAT\\', 'C:/Users/pat/'], ['C:/', null], ['C:', 'C:/Users/pat'], ['d:\\', null],
    ['/', '/home/pat'], ['/home/pat/', '/home/pat']] as const) expect(unsafeSetupRoot(root, home)).toBe(true)
  for (const [root, home] of [['C:/ws', 'C:\\Users\\pat'], ['C:/Users/pat/ws', 'C:/Users/pat'], ['C:/Users', 'C:/Users/pat'], ['/home/pat/ws', null],
    ['/home/pat', ''], ['C:/ab', null]] as const) expect(unsafeSetupRoot(root, home)).toBe(false)
})

const WSE = 'workspace-superengine'

test('sessionFile and validSid: <home>/.claude/<plugin name>/mod/sessions/<sid>.json; unsafe ids refused', () => {
  expect(sessionFile('C:\\Users\\pat\\', 'cdd3c1cf-955d-4c5a', WSE)).toBe('C:/Users/pat/.claude/workspace-superengine/mod/sessions/cdd3c1cf-955d-4c5a.json')
  expect(sessionFile('/home/pat', 'abc_1', WSE)).toBe('/home/pat/.claude/workspace-superengine/mod/sessions/abc_1.json')
  for (const bad of ['', '../x', 'a/b', 'a\\b', '.hidden', '-x', 'x'.repeat(129)]) {
    expect(validSid(bad)).toBe(false)
    expect(sessionFile('C:/Users/pat', bad, WSE)).toBe(null)
  }
  expect(validSid('x'.repeat(128))).toBe(true)
  expect(validSid(null)).toBe(false)
  expect(sessionFile(null, 'abc', WSE)).toBe(null)
  expect(sessionFile('', 'abc', WSE)).toBe(null)
})

test('B17: the data root is named by the plugin, so a test build never shares the real plugin files', () => {
  expect(modRoot('C:\\Users\\pat', WSE)).toBe('C:/Users/pat/.claude/workspace-superengine/mod')
  expect(modRoot('C:\\Users\\pat', 'wse-test')).toBe('C:/Users/pat/.claude/wse-test/mod')
  expect(sessionFile('/home/pat', 'abc', 'wse-test')).toBe('/home/pat/.claude/wse-test/mod/sessions/abc.json')
  for (const bad of ['', '..', 'a/b', 'a.b', 'a b', '../x']) {
    expect(validName(bad)).toBe(false)
    expect(modRoot('/home/pat', bad)).toBe(null)
  }
})

// Written by scripts/build_handoff.py on a temp fixture (12.11.26): three summaries, one archived 45 days back.
const REAL = [
  '<!-- wsse:handoff:start -->', '# Handoff', '',
  'Built by build_handoff.py on 2026-12-12 from 3 summaries (sessions/ and sessions/archive/). Edit the summaries, not this part; text outside the two markers is kept.',
  '', '## Do first (every open P0)', '',
  '- [ ] OI-a1b2c3d4-1 (P0) Fix the guard (it blocks reads) (new today; Main work (part 2), a1b2c3d4)', '',
  '## Top session: Main work (part 2) (a1b2c3d4, 2026-12-12)', '',
  '- [ ] OI-a1b2c3d4-2 (P1) Delete the fixture folder (new today)',
  '- [ ] OI-a1b2c3d4-3 (P2) Tidy the notes (new today)', '',
  '## Side session: Side job (e5f6a7b8, 2026-12-10)', '',
  '- [ ] OI-e5f6a7b8-1 (P1) Write the README row (open 2 days)', '',
  '## Stale (open more than 30 days)', '',
  '- [ ] OI-c9d0e1f2-1 (P2) Old idea (open 45 days; Earlier work, c9d0e1f2)',
  '<!-- wsse:handoff:end -->', ''].join('\n')

test('parseHandoff: a real generated handoff, every item, ages, P0 and stale', () => {
  const h = parseHandoff(REAL)
  expect(h.state).toBe('ok')
  expect(h.builtFrom).toBe(3)
  expect(h.items).toEqual([
    { id: 'OI-a1b2c3d4-1', pri: 'P0', text: 'Fix the guard (it blocks reads)', age: 'new today', stale: false },
    { id: 'OI-a1b2c3d4-2', pri: 'P1', text: 'Delete the fixture folder', age: 'new today', stale: false },
    { id: 'OI-a1b2c3d4-3', pri: 'P2', text: 'Tidy the notes', age: 'new today', stale: false },
    { id: 'OI-e5f6a7b8-1', pri: 'P1', text: 'Write the README row', age: 'open 2 days', stale: false },
    { id: 'OI-c9d0e1f2-1', pri: 'P2', text: 'Old idea', age: 'open 45 days', stale: true },
  ])
  // CRLF and text outside the markers change nothing
  expect(parseHandoff('Owner note\r\n- [ ] OI-zzzzzzzz-9 (P0) outside\r\n' + REAL.replace(/\n/g, '\r\n') + 'Below\r\n')).toEqual(h)
})

test('parseHandoff: a repeated id counts once; only - and * lines; open 1 day', () => {
  const h = parseHandoff(['<!-- wsse:handoff:start -->', '- [ ] OI-aaaaaaaa-1 (P1) one (open 1 day)', '* [ ] OI-aaaaaaaa-1 (P1) again',
    '  - [ ] OI-bbbbbbbb-1 (P1) indented', '1. OI-cccccccc-1 numbered', '+ OI-dddddddd-1 plus', '<!-- wsse:handoff:end -->'].join('\n'))
  expect(h.items).toEqual([{ id: 'OI-aaaaaaaa-1', pri: 'P1', text: 'one', age: 'open 1 day', stale: false }])
})

test('parseHandoff: missing, empty, damaged, by hand', () => {
  expect(parseHandoff(null)).toEqual({ state: 'missing', builtFrom: null, items: [] })
  // the super-setup template, and a generated "No open items."
  expect(parseHandoff('<!-- wsse:handoff:start -->\r\nEmpty for now. Claude fills this in at the end of your first work session.\r\n<!-- wsse:handoff:end -->\r\n'))
    .toEqual({ state: 'empty', builtFrom: null, items: [] })
  expect(parseHandoff('<!-- wsse:handoff:start -->\n# Handoff\n\nBuilt by build_handoff.py on 2026-12-12 from 2 summaries (x).\n\nNo open items.\n<!-- wsse:handoff:end -->'))
    .toEqual({ state: 'empty', builtFrom: 2, items: [] })
  // A3: no markers at all = no generated part yet (empty), not damaged
  expect(parseHandoff('# handoff\n- [ ] OI-aaaaaaaa-1 (P0) no markers\n')).toEqual({ state: 'empty', builtFrom: null, items: [] })
  expect(parseHandoff('')).toEqual({ state: 'empty', builtFrom: null, items: [] })
  const damaged = { state: 'damaged', builtFrom: null, items: [] }
  expect(parseHandoff('<!-- wsse:handoff:start -->\nno end\n')).toEqual(damaged)
  expect(parseHandoff('no start\n<!-- wsse:handoff:end -->\n')).toEqual(damaged)
  expect(parseHandoff('<!-- wsse:handoff:end -->\n<!-- wsse:handoff:start -->\n')).toEqual(damaged)
  expect(parseHandoff(REAL + REAL)).toEqual(damaged)
  const hand = parseHandoff(['<!-- wsse:handoff:start -->', 'Generated by hand by Claude: Python could not run. The next closeout with Python rebuilds it.',
    '- [ ] OI-f8f8f8f8-2 (P0) Urgent one', '- [ ] OI-f8f8f8f8-1 (P1) Real item', '- [ ] OI-f8f8f8f8-3 No priority given', '<!-- wsse:handoff:end -->'].join('\n'))
  expect(hand).toEqual({ state: 'by-hand', builtFrom: null, items: [
    { id: 'OI-f8f8f8f8-2', pri: 'P0', text: 'Urgent one', age: '', stale: false },
    { id: 'OI-f8f8f8f8-1', pri: 'P1', text: 'Real item', age: '', stale: false },
    { id: 'OI-f8f8f8f8-3', pri: 'P2', text: 'No priority given', age: '', stale: false },
  ] })
})

test('parseHandoff: item text is cut to 200 characters (A4)', () => {
  const long = 'x'.repeat(250), pair = 'y'.repeat(199) + '\u{1F600}' + 'z'
  const h = parseHandoff(['<!-- wsse:handoff:start -->', `- [ ] OI-aaaaaaaa-1 (P1) ${long} (new today)`, `- [ ] OI-aaaaaaaa-2 (P1) ${pair}`,
    '- [ ] OI-aaaaaaaa-3 (P1) short (open 3 days)', '<!-- wsse:handoff:end -->'].join('\n'))
  expect(h.items[0]!.text).toBe('x'.repeat(200))
  expect(h.items[0]!.age).toBe('new today')
  expect(h.items[1]!.text).toBe('y'.repeat(199))
  expect(h.items[2]!.text).toBe('short')
})

test('parseRecord: status, title, updated from the frontmatter only', () => {
  const rec = ['---', 'format: 1', 'session_id: 02402379-b754', 'title: "Plan 10: Step 2 record"', 'status: closed', 'updated: 2026-12-08T09:10:00Z',
    'transcript: none', '---', '## Open items', 'status: in-progress'].join('\r\n')
  expect(parseRecord(rec)).toEqual({ status: 'closed', title: 'Plan 10: Step 2 record', updated: '2026-12-08T09:10:00Z' })
  expect(parseRecord('\uFEFF---\nstatus: in-progress\ntitle: bare title\n---\n').status).toBe('in-progress')
  expect(parseRecord('\uFEFF---\nstatus: in-progress\ntitle: bare title\n---\n').title).toBe('bare title')
  expect(parseRecord('---\nstatus: done\n---\n')).toEqual({ status: null, title: null, updated: null })
  expect(parseRecord('no frontmatter\nstatus: closed\n')).toEqual({ status: null, title: null, updated: null })
  expect(parseRecord(null)).toEqual({ status: null, title: null, updated: null })
})

const SET: SetupInput = { hasClaudeMd: true, hasOverrides: true, hasRulesMd: false, workspaceYml: 'layout: 2\nset_up_by: workspace-superengine\n',
  hasCheckpoint: false, hasFirmConfig: false, ghlFileCount: 0 }

test('setupState: each state, by the session-start hook rules', () => {
  expect(setupState(SET)).toBe('ok')
  expect(setupState({ ...SET, workspaceYml: 'layout: "2"\r\n' })).toBe('ok')
  expect(setupState({ ...SET, workspaceYml: 'layout: 3 # newer\n' })).toBe('ok')
  // foreign
  expect(setupState({ ...SET, hasFirmConfig: true })).toBe('foreign')
  expect(setupState({ ...SET, ghlFileCount: 2, workspaceYml: 'layout: 2\n' })).toBe('foreign')
  expect(setupState({ ...SET, ghlFileCount: 2, workspaceYml: null })).toBe('foreign')
  expect(setupState({ ...SET, ghlFileCount: 3, workspaceYml: 'layout: 2\nscaffolded_by: workspace-superengine 0.12\n' })).toBe('ok')
  expect(setupState({ ...SET, ghlFileCount: 1, workspaceYml: 'layout: 2\n' })).toBe('ok')
  expect(setupState({ ...SET, ghlFileCount: 2, hasFirmConfig: true })).toBe('foreign')
  // not set up
  expect(setupState({ ...SET, hasClaudeMd: false })).toBe('not-set-up')
  expect(setupState({ ...SET, hasOverrides: false })).toBe('not-set-up')
  expect(setupState({ ...SET, hasOverrides: false, hasRulesMd: true })).toBe('ok')
  expect(setupState({ ...SET, hasClaudeMd: false, hasOverrides: false, workspaceYml: null })).toBe('not-set-up')
  // old layout
  expect(setupState({ ...SET, workspaceYml: 'verbosity: standard\n' })).toBe('old-layout')
  expect(setupState({ ...SET, workspaceYml: 'layout: 1\n' })).toBe('old-layout')
  expect(setupState({ ...SET, workspaceYml: '  layout: 2\n' })).toBe('old-layout')   // the hook reads only a line starting "layout:"
  expect(setupState({ ...SET, workspaceYml: null, hasCheckpoint: true })).toBe('old-layout')
  // A2: scaffolded but no workspace.yml (no layout) and no Checkpoint.md: the hook stays silent, so foreign
  expect(setupState({ ...SET, workspaceYml: null })).toBe('foreign')
  expect(setupState({ ...SET, hasOverrides: false, hasRulesMd: true, workspaceYml: null })).toBe('foreign')
  // ...but the scaffold check comes first, and Checkpoint.md alone is an old layout
  expect(setupState({ ...SET, hasClaudeMd: false, workspaceYml: null })).toBe('not-set-up')
  expect(setupState({ ...SET, workspaceYml: null, hasCheckpoint: true })).toBe('old-layout')
})

const H3 = parseHandoff(['<!-- wsse:handoff:start -->', '- [ ] OI-aaaaaaaa-1 (P0) a (new today)', '- [ ] OI-aaaaaaaa-2 (P1) b (new today)',
  '- [ ] OI-aaaaaaaa-3 (P2) c (new today)', '<!-- wsse:handoff:end -->'].join('\n'))
const NOREC = { status: null, title: null, updated: null } as const

test('countsOf: suggestions count for everyone, on top of the notes; null only while neither is known', () => {
  const of = (fewzhun: boolean, approveN: number | null, suggestN: number | null) => countsOf({ fewzhun, approveN, suggestN, handoff: H3, record: NOREC, session: sessionOf(null, 's', 'w') }).approve
  expect([of(false, null, null), of(false, null, 0), of(false, null, 2), of(true, null, 0), of(true, null, 2), of(true, 3, null), of(true, 3, 2), of(true, 0, 0)])
    .toEqual([null, 0, 2, null, 2, 3, 5, 0])
})

test('countsOf: approve, tasks, waits, close and step', () => {
  const s0 = { prompts: 0, closeout_pressed: false, last_prompt_ts: 0 }
  const no = { approveChecked: false, tasksWhy: null }
  expect(countsOf({ approveN: 2, fewzhun: true, handoff: H3, record: NOREC, session: s0 }))
    .toEqual({ ...no, approve: 2, fewzhun: true, fewzhunOld: false, tasks: 3, waits: 1, close: 0, closed: false, step: 0 })
  expect(countsOf({ approveN: null, fewzhun: true, handoff: H3, record: NOREC, session: { ...s0, prompts: 1 } }))
    .toEqual({ ...no, approve: null, fewzhun: true, fewzhunOld: false, tasks: 3, waits: 1, close: 1, closed: false, step: 1 })
  // D2: no handoff file = the task count is not known
  expect(countsOf({ approveN: 0, fewzhun: true, handoff: parseHandoff(null), record: { ...NOREC, status: 'in-progress' }, session: { ...s0, prompts: 4, closeout_pressed: true } }))
    .toEqual({ ...no, approve: 0, fewzhun: true, fewzhunOld: false, tasks: null, tasksWhy: 'no-handoff', waits: 0, close: 1, closed: false, step: 2 })
  expect(countsOf({ approveN: 1, fewzhun: true, handoff: H3, record: { ...NOREC, status: 'closed' }, session: { ...s0, prompts: 4, closeout_pressed: true } }))
    .toEqual({ ...no, approve: 1, fewzhun: true, fewzhunOld: false, tasks: 3, waits: 1, close: 0, closed: true, step: 3 })
})

test('D2: the task count is null (no lamp, "?" on the card) for an old layout, no generated handoff or a damaged one', () => {
  const s0 = { prompts: 1, closeout_pressed: false, last_prompt_ts: 0 }
  const c = (setup: 'ok' | 'old-layout' | undefined, handoff: ReturnType<typeof parseHandoff>) =>
    countsOf({ approveN: null, fewzhun: false, setup, handoff, record: NOREC, session: s0 })
  const damaged = parseHandoff('<!-- wsse:handoff:end -->\n<!-- wsse:handoff:start -->')
  const generatedNone = parseHandoff('<!-- wsse:handoff:start -->\nBuilt by build_handoff.py on 2026-12-12 from 2 summaries (x).\nNo open items.\n<!-- wsse:handoff:end -->')
  expect(c('old-layout', H3)).toMatchObject({ tasks: null, tasksWhy: 'old-layout' })
  expect(c('ok', parseHandoff(null))).toMatchObject({ tasks: null, tasksWhy: 'no-handoff' })
  expect(c('ok', parseHandoff('<!-- wsse:handoff:start -->\nEmpty for now.\n<!-- wsse:handoff:end -->'))).toMatchObject({ tasks: null, tasksWhy: 'no-handoff' })
  expect(c('ok', damaged)).toMatchObject({ tasks: null, tasksWhy: 'damaged' })
  // known counts: a generated handoff, even one with no open items (green at zero), and setup absent = ok
  expect(c('ok', H3)).toMatchObject({ tasks: 3, tasksWhy: null })
  expect(c(undefined, H3)).toMatchObject({ tasks: 3, tasksWhy: null })
  expect(c('ok', generatedNone)).toMatchObject({ tasks: 0, tasksWhy: null })
  // the drawing: no tasks lamp, "tasks not known yet" in the alts, "?" and the reason on the card
  const k = c('old-layout', H3)
  expect(lampColors(k)).not.toHaveProperty('tasks')
  expect(lampsAlt(k)).toBe('tasks not known yet, 1 to close out.')
  expect(lampsSlim(k).source).not.toContain('task')
  for (const [setup, h, why] of [['old-layout', H3, 'after the upgrade'], ['ok', parseHandoff(null), 'no handoff yet'], ['ok', damaged, 'handoff needs repair']] as const) {
    const kk = c(setup, h)
    expect(tasksSub(kk)).toBe(why)
    const card = pairCards(kk)
    expect(card.alt).toBe(`To approve: not known yet, Fewzhun not detected yet. Tasks open: not known yet, ${why}.`)
    expect(card.source).toContain('>?<tspan')
    expect(card.source).not.toContain('null')
  }
  expect(tasksSub(c('ok', H3))).toBe('1 to do first')
})

test('D3: the snapshot records that the count was asked for; asked with no count reads "Fewzhun gave no count here"', () => {
  const s0 = { prompts: 0, closeout_pressed: false, last_prompt_ts: 0 }
  const k = (approveN: number | null, approveChecked?: boolean, fewzhun = true) =>
    countsOf({ approveN, approveChecked, fewzhun, handoff: H3, record: NOREC, session: s0 })
  expect(approveSub(k(null))).toBe('checking...')                      // before the first attempt
  expect(approveSub(k(null, false))).toBe('checking...')
  expect(approveSub(k(null, true))).toBe('Fewzhun gave no count here')
  expect(pairCards(k(null, true)).alt).toMatch(/^To approve: not known yet, Fewzhun gave no count here\./)
  expect(approveSub(k(2, true))).toBe('waiting on you')
  expect(approveSub(k(null, true, false))).toBe('Fewzhun not detected yet')
  expect(k(null, true, false).approveChecked).toBe(false)
  expect(approveSub(countsOf({ approveN: null, approveChecked: true, fewzhun: true, fewzhunOld: true, handoff: H3, record: NOREC, session: s0 })))
    .toBe('Needs a Fewzhun update')
  // an older snapshot file without the field reads as not asked
  expect(snapshotOf({ v: 1, ts: 1, approve_n: null, sweep: null })!.approve_checked).toBe(false)
  expect(snapshotOf({ v: 1, ts: 1, approve_n: null, approve_checked: true, sweep: null })!.approve_checked).toBe(true)
  expect(snapshotOf({ v: 1, ts: 1, approve_n: null, approve_checked: 'yes', sweep: null })!.approve_checked).toBe(false)
})

test('D5: lampsSlim, the drawing and its width, has no approve lamp while its count is null and no tasks lamp while that count is null', () => {
  const k = (approve: number | null, tasks: number | null): Counts =>
    ({ approve, approveChecked: false, fewzhun: approve !== null, fewzhunOld: false, tasks, tasksWhy: tasks === null ? 'no-handoff' : null, waits: 0, close: 1, closed: false, step: 1 })
  const dots = (d: { source: string }) => (d.source.match(/r="4"/g) ?? []).length
  const svgWidth = (d: { source: string }) => Number(/^<svg [^>]*width="(\d+)"/.exec(d.source)?.[1])
  const all = lampsSlim(k(0, 2)), noApprove = lampsSlim(k(null, 2)), noTasks = lampsSlim(k(0, null)), closeOnly = lampsSlim(k(null, null))
  expect([dots(all), dots(noApprove), dots(noTasks), dots(closeOnly)]).toEqual([3, 2, 2, 1])
  expect(noApprove.source).not.toContain('to approve')
  expect(noTasks.source).not.toContain('task')
  // the width shrinks by the lamp left out, and the markup says the same width
  expect([all.width, noApprove.width, noTasks.width, closeOnly.width]).toEqual([317, 215, 215, 113])
  for (const d of [all, noApprove, noTasks, closeOnly]) expect(svgWidth(d)).toBe(d.width)
  // Joe's look, round 8: with four lamps his line holds 54 cells of 8 px beside the buttons; 6 tasks fitted, 44 did not
  const crock = { tone: 'on' as const, short: 'Crockpot', alt: '' }
  for (const more of [{ tasks: 6 }, { tasks: 44 }, { tasks: 144 }, { tasks: 999, approve: 12 }, { tasks: 200, more: true }])
    expect(Math.ceil(lampsSlim({ ...k(6, 6), ...more }, undefined, crock).width / 8)).toBeLessThanOrEqual(54)
  // every lamp left out but close: the band still draws, with its alt
  expect(closeOnly.source).toContain('to close out')
  expect(closeOnly.alt).toBe('tasks not known yet, 1 to close out.')
})

test('B3: the approve count is null (no lamp) when Fewzhun is not detected, whatever the snapshot says, or while unknown', () => {
  const s0 = { prompts: 0, closeout_pressed: false, last_prompt_ts: 0 }
  expect(countsOf({ approveN: 2, fewzhun: false, handoff: H3, record: NOREC, session: s0 }).approve).toBe(null)
  expect(countsOf({ approveN: null, fewzhun: true, handoff: H3, record: NOREC, session: s0 }).approve).toBe(null)
  const k = (approve: number | null, fewzhun: boolean, fewzhunOld = false): Counts =>
    ({ approve, approveChecked: false, fewzhun, fewzhunOld, tasks: 2, tasksWhy: null, waits: 0, close: 1, closed: false, step: 1 })
  // no approve lamp, no green for an unknown
  expect(lampColors(k(null, false))).not.toHaveProperty('approve')
  expect(lampColors(k(0, true)).approve).toBe('#62D69A')
  expect(lampsAlt(k(null, true))).toBe('2 tasks open, 1 to close out.')
  expect(lampsAlt(k(3, true))).toBe('3 to approve, 2 tasks open, 1 to close out.')
  expect(lampsSlim(k(null, false)).source).not.toContain('to approve')
  expect(lampsSlim(k(null, false)).source.match(/r="4"/g)).toHaveLength(2)
  expect(lampsSlim(k(0, true)).source).toContain('to approve')
  // R1: the To approve card: "?" (alt "not known yet") with a sub line saying why
  expect(approveSub(k(null, false))).toBe('Fewzhun not detected yet')
  expect(approveSub(k(null, true))).toBe('checking...')
  expect(approveSub(k(0, true))).toBe('nothing waiting')
  expect(approveSub(k(2, true))).toBe('waiting on you')
  expect(pairCards(k(null, false)).alt).toMatch(/^To approve: not known yet, Fewzhun not detected yet\./)
  expect(pairCards(k(null, true)).alt).toMatch(/^To approve: not known yet, checking\.\.\./)
  expect(pairCards(k(null, true)).source).not.toContain('null')
  // R1: an unknown count draws "?" like the Tasks card, never 0; a known 0 still draws 0
  expect(pairCards(k(null, true)).source).toContain('>?<tspan font-size="12" fill="#8C8C93"> waiting</tspan>')
  expect(pairCards(k(null, false)).source).not.toContain('>0<tspan font-size="12" fill="#8C8C93"> waiting')
  expect(pairCards(k(0, true)).source).toContain('>0<tspan font-size="12" fill="#8C8C93"> waiting</tspan>')
  expect(pairCards(k(0, true)).alt).toMatch(/^To approve: 0 waiting, nothing waiting\./)
})

test('C3: a detected Fewzhun older than 0.2.2 reads "Needs a Fewzhun update", never "checking..."', () => {
  const s0 = { prompts: 0, closeout_pressed: false, last_prompt_ts: 0 }
  const old = countsOf({ approveN: null, fewzhun: true, fewzhunOld: true, handoff: H3, record: NOREC, session: s0 })
  expect(old).toMatchObject({ approve: null, fewzhun: true, fewzhunOld: true })
  expect(approveSub(old)).toBe('Needs a Fewzhun update')
  expect(pairCards(old).alt).toMatch(/^To approve: not known yet, Needs a Fewzhun update\./)
  // not detected: never "old"; 0.2.2 or newer with no count yet: still "checking..."
  expect(countsOf({ approveN: null, fewzhun: false, fewzhunOld: true, handoff: H3, record: NOREC, session: s0 }).fewzhunOld).toBe(false)
  expect(approveSub(countsOf({ approveN: null, fewzhun: true, fewzhunOld: false, handoff: H3, record: NOREC, session: s0 }))).toBe('checking...')
})

test('B4: closed only while no typed prompt came after the record was updated', () => {
  const updated = '2026-12-11T11:56:00Z', at = Date.parse(updated)
  const closedRec = { ...NOREC, status: 'closed' as const, updated }
  const c = (last_prompt_ts: number, record = closedRec) =>
    countsOf({ approveN: 0, fewzhun: true, handoff: H3, record, session: { prompts: 3, closeout_pressed: true, last_prompt_ts } })
  expect(c(at - 60_000)).toMatchObject({ closed: true, close: 0, step: 3 })
  expect(c(at)).toMatchObject({ closed: true, close: 0 })
  expect(c(at + 60_000)).toMatchObject({ closed: false, close: 1, step: 2 })
  expect(c(0)).toMatchObject({ closed: true })
  // an unreadable time leaves the status as it is
  expect(c(at + 60_000, { ...closedRec, updated: 'garbage' })).toMatchObject({ closed: true })
  // R9: the closed line claims no age
  expect(footOf(c(at - 60_000))).toEqual({ text: 'Closeout written', tone: 'success' })
})

test('agoText', () => {
  const now = Date.UTC(2026, 11, 11, 12, 0, 0)
  expect(agoText(now, now - 30_000)).toBe('just now')
  expect(agoText(now, now + 60_000)).toBe('just now')
  expect(agoText(now, now - 4 * 60_000)).toBe('4 min ago')
  expect(agoText(now, '2026-12-11T10:00:00Z')).toBe('2 hr ago')
  expect(agoText(now, now - 25 * 3_600_000)).toBe('1 day ago')
  expect(agoText(now, '2026-12-08T09:10:00Z')).toBe('3 days ago')
  expect(agoText(now, null)).toBe('not yet')
  expect(agoText(now, 'garbage')).toBe('not yet')
})

test('lease table: take, renew, wait; runner only on its own unexpired lease', () => {
  const now = 1_000_000
  const rows: [unknown, 'take' | 'renew' | 'wait', boolean][] = [
    [null, 'take', false],
    [{ owner: 'other' }, 'take', false],                       // unreadable
    ['garbage', 'take', false],
    [{ owner: 'other', expires: now - 1 }, 'take', false],     // expired
    [{ owner: 'other', expires: now }, 'take', false],
    [{ owner: 'other', expires: now + 1 }, 'wait', false],
    [{ owner: 'me', expires: now + 90_000 }, 'renew', true],
    [{ owner: 'me', expires: now - 1 }, 'renew', false],
  ]
  for (const [lease, act, runner] of rows) {
    expect(leaseAction(lease, 'me', now)).toBe(act)
    expect(isRunner(lease, 'me', now)).toBe(runner)
  }
})

test('fewzhunCan: parts by version; loop stays off', () => {
  expect(PARTS).toEqual({ pointer: '0.2.2', pending: '0.2.2', pane: '0.2.5', labels: '0.2.3', graph: '0.2.2' })
  expect(LOOP_APPROVED).toBe(false)
  expect(fewzhunCan(null, 'graph')).toBe(false)
  expect(fewzhunCan({ version: '0.2.1' }, 'graph')).toBe(false)
  expect(fewzhunCan({ version: '0.2.2' }, 'graph')).toBe(true)
  expect(fewzhunCan({ version: '0.3.0' }, 'graph')).toBe(true)
  expect(fewzhunCan(null, 'pointer')).toBe(false)
  expect(fewzhunCan({ version: '0.2.1' }, 'pointer')).toBe(false)
  expect(fewzhunCan({ version: '0.2.2' }, 'pointer')).toBe(true)
  expect(fewzhunCan({ version: '0.2.2' }, 'pending')).toBe(true)
  expect(fewzhunCan({ version: '0.2.2' }, 'pane')).toBe(false)
  expect(fewzhunCan({ version: '0.2.4' }, 'pane')).toBe(false)
  expect(fewzhunCan({ version: '0.2.5' }, 'pane')).toBe(true)
  expect(fewzhunCan({ version: '0.2.3' }, 'labels')).toBe(true)
  expect(fewzhunCan({ version: 'x' }, 'pointer')).toBe(false)
})

test('graphResultOf: 0 opened, 1 no graph yet, anything else failed', () => {
  expect([0, 1, 2, 3, -1].map(graphResultOf)).toEqual(['opened', 'none', 'failed', 'failed', 'failed'])
})

test('cliJsonCandidates: LOCALAPPDATA, ~/AppData/Local, XDG_DATA_HOME, ~/Library/Application Support, ~/.local/share, in that order (A11)', () => {
  const tail = '/revxl/fewzhun-superengine/cli.json'
  expect(cliJsonCandidates({ LOCALAPPDATA: 'C:\\Users\\pat\\AppData\\Local\\', XDG_DATA_HOME: '/x/data', home: '/home/pat/' }))
    .toEqual([`C:/Users/pat/AppData/Local${tail}`, `/home/pat/AppData/Local${tail}`, `/x/data${tail}`, `/home/pat/Library/Application Support${tail}`, `/home/pat/.local/share${tail}`])
  expect(cliJsonCandidates({ home: '/h' })).toEqual([`/h/AppData/Local${tail}`, `/h/Library/Application Support${tail}`, `/h/.local/share${tail}`])
  expect(cliJsonCandidates({ LOCALAPPDATA: null, XDG_DATA_HOME: '', home: null })).toEqual([])
  expect(cliJsonCandidates({})).toEqual([])
})

const VOCAB = { version: 1, terms: [
  { id: 'hook', term: 'hook', aliases: ['opener'] },
  { id: 'content_strategy', term: 'content strategy', aliases: ['cs plan'] },
  { id: 'cta', term: 'call to action', aliases: ['CTA'] },
  { id: 'reel', term: 'reel', aliases: [] },
  { id: 'bad' },
] }

test('matchTerms: whole token, any case, aliases to canonical, prompt order, unique, every match (promptPlan cuts to 3)', () => {
  expect(matchTerms('Fix the Opener, then the CONTENT STRATEGY', VOCAB)).toEqual(['hook', 'content strategy'])
  expect(matchTerms('a cta and a hook and the hook again', VOCAB)).toEqual(['call to action', 'hook'])
  expect(matchTerms('hooks, hook-contrarian, hook_x, rehook', VOCAB)).toEqual([])
  expect(matchTerms('reel, hook, cs plan, cta', VOCAB)).toEqual(['reel', 'hook', 'content strategy', 'call to action'])
  expect(matchTerms('content\n strategy', VOCAB)).toEqual(['content strategy'])
  for (const bad of [null, undefined, 'x', {}, { version: 2, terms: [{ id: 'hook', term: 'hook', aliases: [] }] }, { version: '1', terms: [{ id: 'hook', term: 'hook', aliases: [] }] },
    { version: 1, terms: 'no' }]) expect(matchTerms('hook', bad)).toEqual([])
  // R5: a vocabulary with no version is valid too (what Fewzhun accepts)
  expect(matchTerms('the hook', { terms: [{ id: 'hook', term: 'hook', aliases: [] }] })).toEqual(['hook'])
})

test('R5: vocabTerms and usableTerm share one rule with matchTerms', () => {
  for (const ok of ['hook', 'v'.repeat(80), 'call to action', ' a-b']) expect(usableTerm(ok)).toBe(true)
  for (const bad of ['', '   ', 'w'.repeat(81), '-x', ' --help', 'line\nbreak', 'tab\there', 'bell\u0007', 'del\u007f', 3, null]) expect(usableTerm(bad)).toBe(false)
  const terms = [{ id: 'd', term: '-dash', aliases: [] }, { id: 'n', term: 'two\nlines', aliases: [] }, { id: 'l', term: 'w'.repeat(81), aliases: [] },
    { id: 'none' }, { id: 'h', term: 'hook', aliases: ['opener'] }, { id: 'r', term: 'reel', aliases: [] }]
  expect(vocabTerms({ version: 1, terms }).map(t => t.term)).toEqual(['hook', 'reel'])
  expect(vocabTerms({ terms }).map(t => t.term)).toEqual(['hook', 'reel'])
  for (const bad of [null, 'x', {}, { version: 2, terms }, { version: '1', terms }, { version: 1, terms: 'no' }]) expect(vocabTerms(bad)).toEqual([])
  // the same rule decides what a prompt matches
  expect(matchTerms('-dash two lines hook', { version: 1, terms })).toEqual(['hook'])
})

test('matchTerms: a term starting with - never comes back, by itself or by an alias (A9)', () => {
  const v = { version: 1, terms: [{ id: 'h', term: '--help', aliases: ['helpme'] }, { id: 'v', term: ' -v', aliases: [] }, { id: 'r', term: 'reel', aliases: ['-reel'] }] }
  expect(matchTerms('--help -v helpme reel', v)).toEqual(['reel'])
  expect(matchTerms('about -reel', v)).toEqual(['reel'])   // an alias maps to its term, and the term is what is pointed to
  expect(matchTerms('-v and reel', v)).toEqual(['reel'])
})

test('matchTerms: a term longer than 80 characters is ignored (B10)', () => {
  const long = 'w'.repeat(81), edge = 'v'.repeat(80)
  const v = { version: 1, terms: [{ id: 'l', term: long, aliases: ['longone'] }, { id: 'e', term: edge, aliases: [] }, { id: 'r', term: 'reel', aliases: [] }] }
  expect(matchTerms(`${long} longone ${edge} reel`, v)).toEqual([edge, 'reel'])
})

test('newTerms: matched minus shown', () => {
  expect(newTerms(['a', 'b', 'c'], ['b'])).toEqual(['a', 'c'])
  expect(newTerms(['a'], ['a'])).toEqual([])
})

test('clip at 999, 1000, 1001, on a line end, never inside a surrogate pair', () => {
  expect(clip('a'.repeat(999))).toBe('a'.repeat(999))
  expect(clip('a'.repeat(1000))).toBe('a'.repeat(1000))
  expect(clip('a'.repeat(1001))).toBe('a'.repeat(1000))
  // A8: a line end counts only in the last 200 characters before the limit
  expect(clip('a'.repeat(850) + '\n' + 'b'.repeat(600))).toBe('a'.repeat(850))
  expect(clip('a'.repeat(800) + '\n' + 'b'.repeat(600))).toBe('a'.repeat(800))
  expect(clip('a'.repeat(799) + '\n' + 'b'.repeat(600))).toBe('a'.repeat(799) + '\n' + 'b'.repeat(200))
  expect(clip('x'.repeat(10) + '\n' + 'y'.repeat(2000))).toBe('x'.repeat(10) + '\n' + 'y'.repeat(989))
  expect(clip('a'.repeat(500) + '\n' + '\u{1F600}'.repeat(300))).toBe('a'.repeat(500) + '\n' + '\u{1F600}'.repeat(249))
  const pair = 'a'.repeat(999) + '\u{1F600}' + 'z'
  expect(pair.length).toBe(1002)
  expect(clip(pair)).toBe('a'.repeat(999))
  expect(clip('a'.repeat(998) + '\u{1F600}' + 'z')).toBe('a'.repeat(998) + '\u{1F600}')
  expect(clip('abcdef', 4)).toBe('abcd')
})

test('asksAboutEarlierWork and the records line', () => {
  expect(RECORDS_LINE).toBe('Before saying what happened in an earlier session, start the records-check agent (Haiku); answer when it reports.')
  for (const t of ['what did we decide last session', 'In the previous conversation you said', 'did we already ship it?', 'Where did we leave off',
    'pick up where we stopped', 'remember when we', 'the prior week', 'the last session'])
    expect(asksAboutEarlierWork(t)).toBe(true)
  for (const t of ['fix the session file', 'last one wins', 'what do we do now', 'a new session']) expect(asksAboutEarlierWork(t)).toBe(false)
  // R9: the bare "yesterday" and "last time" no longer fire it
  for (const t of ['like yesterday', 'the build failed yesterday', 'same as last time', 'it worked last time', 'earlier time']) expect(asksAboutEarlierWork(t)).toBe(false)
})

test('fallbackLine; R8: any run of whitespace in a term is one space', () => {
  expect(fallbackLine(['hook', 'reel'])).toBe('Fewzhun may know: hook, reel')
  expect(fallbackLine(['call  to  action', 'reel'])).toBe('Fewzhun may know: call to action, reel')
})

test('the pointer line: a tab, a non-breaking space or doubled spaces in a term become one space; a term holding a line break is ignored', () => {
  expect(fallbackLine(['call\tto', 'open loop', 'hook  line'])).toBe('Fewzhun may know: call to, open loop, hook line')
  expect(fitBlocks({ records: false, mayKnow: ['call\tto', 'open loop', 'hook  line'] })).toEqual(['Fewzhun may know: call to, open loop, hook line'])
  // through the prompt: the vocabulary's terms as they come
  const vocab = { version: 1, terms: [{ id: 'a', term: 'open loop', aliases: [] }, { id: 'b', term: 'hook  line', aliases: [] },
    { id: 'c', term: 'line\nbreak', aliases: [] }, { id: 'd', term: 'cr\r\nterm', aliases: [] }] }
  const plan = promptPlan({ kind: 'composer', text: 'the open loop, the hook line, the line break and the cr term', setup: 'ok', fewzhun: { version: '0.2.2' },
    vocab, session: { shown_terms: [] } })
  expect(plan.mayKnow).toEqual(['open loop', 'hook  line'])
  const line = fitBlocks({ records: false, mayKnow: plan.mayKnow })
  expect(line).toEqual(['Fewzhun may know: open loop, hook line'])
  expect(line.join('')).not.toMatch(/[\t\n\r ]|  /)
  expect(vocabTerms(vocab).map(t => t.id)).toEqual(['a', 'b'])
})

test('B10: one 1,000-character cap over every block; no empty block', () => {
  const rec = RECORDS_LINE, fall = fallbackLine(['reel'])
  expect(fitBlocks({ records: true, mayKnow: ['reel'] })).toEqual([rec, fall])
  expect(fitBlocks({ records: false, mayKnow: [] })).toEqual([])
  expect(fitBlocks({ records: true, mayKnow: [] })).toEqual([rec])
})

test('C6: records line, then the pointer; the pointer never cut mid-word', () => {
  const total = (b: string[]) => b.reduce((n, x) => n + x.length, 0)
  const rec = RECORDS_LINE
  const all = fitBlocks({ records: true, mayKnow: ['reel', 'cta'] })
  expect(all).toEqual([rec, 'Fewzhun may know: reel, cta'])
  expect(total(all)).toBeLessThanOrEqual(1000)
  // the pointer: terms drop from its end until it fits; with none left, no pointer
  expect(fitBlocks({ records: false, mayKnow: ['alpha', 'beta'] }, 'Fewzhun may know: alpha, be'.length)).toEqual(['Fewzhun may know: alpha'])
  expect(fitBlocks({ records: false, mayKnow: ['alpha'] }, 'Fewzhun may know: alp'.length)).toEqual([])
  const t80 = ['a', 'b', 'c'].map(c => c.repeat(80))
  const tight = fitBlocks({ records: true, mayKnow: t80 }, rec.length + fallbackLine(t80.slice(0, 2)).length + 5)
  expect(tight).toEqual([rec, fallbackLine(t80.slice(0, 2))])
  for (const b of tight) expect(b.endsWith('a'.repeat(80)) || b.endsWith('b'.repeat(80)) || b === rec).toBe(true)
})

const FZ = { version: '0.2.2' }
const plan = (o: Partial<Parameters<typeof promptPlan>[0]>) => promptPlan({ kind: 'composer', text: 'work on the hook and the reel',
  setup: 'ok', fewzhun: FZ, vocab: VOCAB, session: { shown_terms: [] }, ...o })
const NOTHING = { records: false, mayKnow: [], mark: [] }

test('promptPlan truth table, row by row', () => {
  // not typed -> nothing at all
  for (const kind of ['scheduled-trigger', 'peer', 'sdk', 'plugin', 'task-notification', 'unclassified', undefined])
    expect(plan({ kind, text: 'what did we do last session with the hook' })).toEqual(NOTHING)
  // foreign -> nothing at all
  expect(plan({ setup: 'foreign', text: 'last session hook' })).toEqual(NOTHING)
  // B5: a typed `/` command is not work -> nothing at all
  for (const kind of ['composer', 'bridge']) {
    expect(plan({ kind, text: '/workspace the hook, what did we do last session' })).toEqual(NOTHING)
    expect(isWork(kind, '/compact')).toBe(false)
    expect(isWork(kind, 'fix the hook / reel')).toBe(true)
  }
  expect(isWork('sdk', 'hello')).toBe(false)
  expect(isWork(undefined, 'hello')).toBe(false)
  // typed: composer and bridge -> every new term goes to the pointer, all marked
  for (const kind of ['composer', 'bridge'])
    expect(plan({ kind })).toEqual({ records: false, mayKnow: ['hook', 'reel'], mark: ['hook', 'reel'] })
  // three new terms: all three in the pointer, all marked; a fourth match is past the limit of 3
  const three = { records: false, mayKnow: ['hook', 'reel', 'call to action'], mark: ['hook', 'reel', 'call to action'] }
  expect(plan({ text: 'the hook, the reel and a CTA' })).toEqual(three)
  expect(plan({ text: 'the hook, the reel, a CTA and the content strategy' })).toEqual(three)
  expect(fitBlocks({ records: false, mayKnow: three.mayKnow })).toEqual(['Fewzhun may know: hook, reel, call to action'])
  // records only when set up and asking about earlier work
  expect(plan({ text: 'what did we decide last session' })).toEqual({ ...NOTHING, records: true })
  expect(plan({ setup: 'not-set-up', text: 'what did we decide last session' })).toEqual(NOTHING)
  expect(plan({ setup: 'old-layout', text: 'what did we decide last session about the hook' }))
    .toEqual({ records: false, mayKnow: ['hook'], mark: ['hook'] })
  // Fewzhun not detected, or too old -> no Fewzhun part
  expect(plan({ fewzhun: null })).toEqual(NOTHING)
  expect(plan({ fewzhun: { version: '0.2.1' } })).toEqual(NOTHING)
  expect(plan({ fewzhun: null, text: 'last session the hook' })).toEqual({ ...NOTHING, records: true })
  // no new terms -> no Fewzhun part
  expect(plan({ session: { shown_terms: ['hook', 'reel'] } })).toEqual(NOTHING)
  expect(plan({ text: 'nothing known here' })).toEqual(NOTHING)
  expect(plan({ vocab: null })).toEqual(NOTHING)
  // a shown term adds nothing; the other new one still goes to the pointer
  expect(plan({ session: { shown_terms: ['hook'] } })).toEqual({ records: false, mayKnow: ['reel'], mark: ['reel'] })
})

test('promptPlan: shown terms come off first, then the cut to 3 new ones, in prompt order', () => {
  const v = { version: 1, terms: ['alpha', 'beta', 'gamma', 'delta', 'epsilon'].map(t => ({ id: t, term: t, aliases: [] })) }
  const p = (text: string, shown: string[]) => plan({ text, vocab: v, session: { shown_terms: shown } })
  // a new term behind three already-shown ones is still offered
  expect(p('alpha, beta, gamma and now delta', ['alpha', 'beta', 'gamma'])).toEqual({ records: false, mayKnow: ['delta'], mark: ['delta'] })
  // five new terms: the first three in prompt order; once those are shown, the same prompt offers the other two
  const text = 'epsilon, gamma, alpha, delta and beta'
  expect(p(text, [])).toEqual({ records: false, mayKnow: ['epsilon', 'gamma', 'alpha'], mark: ['epsilon', 'gamma', 'alpha'] })
  expect(p(text, ['epsilon', 'gamma', 'alpha'])).toEqual({ records: false, mayKnow: ['delta', 'beta'], mark: ['delta', 'beta'] })
})

test("sessionOf: every field typed, else its default; id and workspace are the caller's; an old file's extra fields are dropped", () => {
  const d = { v: 1, session_id: 's', workspace: 'C:/ws', ts: 0, details: false, prompts: 0, shown_terms: [],
    closeout_pressed: false, last_prompt_ts: 0, more: false }
  for (const bad of [null, 'x', [], 7]) expect(sessionOf(bad, 's', 'C:/ws')).toEqual(d)
  // an older session file still holding `timeouts`, `search_off` and `graph_look` reads cleanly, without them
  expect(sessionOf({ session_id: 'other', workspace: 'D:/x', ts: 5, details: true, graph_look: 'B', prompts: 2, shown_terms: ['a', 3],
    timeouts: 1, search_off: true, closeout_pressed: true, last_prompt_ts: 77 }, 's', 'C:/ws'))
    .toEqual({ ...d, ts: 5, details: true, prompts: 2, shown_terms: ['a'], closeout_pressed: true, last_prompt_ts: 77 })
  expect(sessionOf({ details: 'yes', prompts: 'many', last_prompt_ts: 'x' }, 's', 'C:/ws')).toEqual(d)
})

test('snapshotOf and leaseOf', () => {
  expect(snapshotOf({ v: 1, ts: 9, approve_n: 2, approve_owner: 1, approve_file: 3, approve_checked: true, suggest_n: 2, sweep: { live: 1, degraded: true } }))
    .toEqual({ v: 1, ts: 9, approve_n: 2, approve_owner: 1, approve_file: 3, approve_checked: true, suggest_n: 2, sweep: { live: 1, degraded: true } })
  expect(snapshotOf({ v: 1, approve_n: -1, sweep: 'x' })).toEqual({ v: 1, ts: 0, approve_n: null, approve_owner: 0, approve_file: 0, approve_checked: false, suggest_n: null, sweep: null })
  // a file written before approve_owner existed reads it as 0
  expect(snapshotOf({ v: 1, ts: 9, approve_n: 4, approve_checked: true, sweep: null })!.approve_owner).toBe(0)
  // clamped: never negative, never above approve_n, 0 with no count; an unreadable value is 0
  for (const [n, owner, want] of [[3, -2, 0], [3, 5, 3], [3, 2, 2], [0, 1, 0], [null, 2, 0], [3, 'x', 0], [3, Infinity, 0]] as const)
    expect(snapshotOf({ v: 1, ts: 9, approve_n: n, approve_owner: owner, sweep: null })!.approve_owner).toBe(want)
  expect(snapshotOf({ v: 2 })).toBe(null)
  expect(snapshotOf(null)).toBe(null)
  expect(leaseOf({ owner: 'a', expires: 5, more: 1 })).toEqual({ owner: 'a', expires: 5 })
  expect(leaseOf({ owner: 'a' })).toBe(null)
})

test('pendingOf and sweepOf', () => {
  expect(pendingOf(0, JSON.stringify({ pending: [{ id: 1 }, { id: 2 }], owner: [] }, null, 2))).toEqual({ n: 2, owner: 0, file: 0 })
  // both lists count; owner absent or not a list is 0
  expect(pendingOf(0, JSON.stringify({ pending: [{ id: 1 }, { id: 2 }], owner: [{ id: 3 }], no_id: 0, no_spoke: 0 }))).toEqual({ n: 3, owner: 1, file: 0 })
  expect(pendingOf(0, JSON.stringify({ pending: [], owner: [], approved_waiting: 4 }))).toEqual({ n: 0, owner: 0, file: 4 })   // 0.2.5: approved, not moved in
  expect(pendingOf(0, JSON.stringify({ pending: [], owner: [], approved_waiting: 'x' }))).toEqual({ n: 0, owner: 0, file: 0 })
  expect(pendingOf(0, JSON.stringify({ pending: [], owner: [{ id: 1 }, { id: 2 }] }))).toEqual({ n: 2, owner: 2, file: 0 })
  expect(pendingOf(0, JSON.stringify({ pending: [{ id: 1 }] }))).toEqual({ n: 1, owner: 0, file: 0 })
  expect(pendingOf(0, JSON.stringify({ pending: [{ id: 1 }], owner: 'x' }))).toEqual({ n: 1, owner: 0, file: 0 })
  expect(pendingOf(0, JSON.stringify({ pending: [{ id: 1 }], owner: { a: 1 } }))).toEqual({ n: 1, owner: 0, file: 0 })
  // pending not a list, a non-zero exit (even with good output), not JSON: no count
  for (const [c, out] of [[1, '{"pending":[]}'], [2, '{"pending":[],"owner":[1]}'], [0, '{"ok":false,"error":"x","exit":3}'], [0, '{"pending":3,"owner":[1]}'],
    [0, '{"pending":null,"owner":[]}'], [0, 'nope'], [0, '']] as const) expect(pendingOf(c, out)).toBe(null)
  const list = (stop: number, more = '') => ['BACKGROUND PROCESS LEDGER', 'Workspace:   C:/ws', more, `STOPPABLE: ${stop} (about 12 MB)`, 'CONSENT TOKEN: abc'].join('\n')
  expect(sweepOf(0, list(0))).toEqual({ live: 0, degraded: false })
  expect(sweepOf(0, list(2, '! DEGRADED (last 24h): something'))).toEqual({ live: 2, degraded: true })
  expect(sweepOf(0, list(1).replace(/\n/g, '\r\n'))).toEqual({ live: 1, degraded: false })
  expect(sweepOf(2, 'PROCESS LEDGER UNAVAILABLE\nreason\n')).toBe(null)
  expect(sweepOf(0, 'PROCESS LEDGER UNAVAILABLE\nSTOPPABLE: 0\n')).toBe(null)
  expect(sweepOf(0, 'BACKGROUND PROCESS LEDGER\nno count\n')).toBe(null)
})

test('paneListOf (Fewzhun 0.2.5 open --channel pane) and pressOf: the text whole, null nonces kept, exit 2 = signed, anything else unreadable = null', () => {
  const long = 'x'.repeat(5000)
  expect(paneListOf(0, JSON.stringify({ items: [{ id: 'a', kind: 'note', nonce: 'n1', title: 'A', what: long, why: 'wsse:1', sha: 's', path: 'p' },
    { id: 'pane-1', kind: 'pane_approver', nonce: null, title: 'P', what: 'w', why: null }, { title: 'no id' }], pane_can_approve: true, approved_suggestions: [], pane_keys_dir: 'k', card: 1 })))
    .toEqual({ signed: false, canApprove: true, items: [{ id: 'a', kind: 'note', nonce: 'n1', title: 'A', what: long, why: 'wsse:1' },
      { id: 'pane-1', kind: 'pane_approver', nonce: null, title: 'P', what: 'w', why: null }] })
  expect(paneListOf(2, '{"ok":false}')).toEqual({ items: [], canApprove: false, signed: true })
  for (const [c, out] of [[1, '{"items":[]}'], [3, ''], [0, 'x'], [0, '{"items":{}}']] as const) expect(paneListOf(c, out)).toBe(null)
  expect(pressOf('{"ok":true,"kind":"note","id":"a","decision":"approve","row":{}}')).toEqual({ ok: true, reason: '' })
  expect(pressOf('{"ok":false,"reason":"already decided"}')).toEqual({ ok: false, reason: 'already decided' })
  expect(pressOf('boom')).toEqual({ ok: false, reason: '' })
})

test('suggestionsOf and settledOf: only whole items; a broken answer is no list', () => {
  const good = { id: 'SG-a1b2c3d4-1', kind: 'rule', how: 'said', line: 'No prices', sha: '0123456789abcdef', sessions: 1, first: '2026-12-01', everywhere: true }
  expect(suggestionsOf(0, JSON.stringify({ ok: true, items: [good, { ...good, sha: 'x' }, { ...good, id: 'SG-1' }, { ...good, kind: 'poem' }, { ...good, line: '' }], long: { workspace: true } })))
    .toEqual({ items: [{ id: good.id, kind: 'rule', how: 'said', line: 'No prices', sha: good.sha, sessions: 1, everywhere: true, place: 'workspace' }], long: { workspace: true, everywhere: false } })
  // where it belongs: everywhere only when said so and offered; anything else is this workspace
  const place = (o: object) => suggestionsOf(0, JSON.stringify({ ok: true, items: [{ ...good, ...o }] }))!.items[0]!.place
  expect([place({ place: 'everywhere' }), place({ place: 'everywhere', everywhere: false }), place({ place: 'moon' }), place({ place: 'workspace' })]).toEqual(['everywhere', 'workspace', 'workspace', 'workspace'])
  for (const [c, out] of [[0, ''], [0, '{"ok":false,"reason":"r"}'], [1, '{"ok":true,"items":[]}'], [0, 'null']] as const) expect(suggestionsOf(c, out)).toBe(null)
  expect(settledOf('note\r\n{"ok": true, "answer": "yes"}\r\n')).toEqual({ ok: true, reason: '', undo: false })
  expect(settledOf('{"ok": true, "undo": true}')).toEqual({ ok: true, reason: '', undo: true })
  expect(settledOf('{"ok": false, "reason": "changed"}')).toEqual({ ok: false, reason: 'changed', undo: false })
  expect(settledOf('')).toEqual({ ok: false, reason: '', undo: false })
})

test('withVerbosity: only the top-level verbosity value changes; comments, quotes, CRLF and nested keys stay', () => {
  expect(withVerbosity('layout: 2\nverbosity: standard   # how chatty\nx:\n  verbosity: 1\n', 'beginner')).toBe('layout: 2\nverbosity: beginner   # how chatty\nx:\n  verbosity: 1\n')
  expect(withVerbosity('verbosity: "standard"\r\nlayout: 2\r\n', 'beginner')).toBe('verbosity: beginner\r\nlayout: 2\r\n')
  expect(withVerbosity('verbosity:\nlayout: 2\n', 'beginner')).toBe('verbosity: beginner\nlayout: 2\n')
  expect(withVerbosity('layout: 2\r\nx:\r\n  verbosity: 1', 'standard')).toBe('layout: 2\r\nx:\r\n  verbosity: 1\r\nverbosity: standard\r\n')
})

test('R6 notClosedOut (B8: in progress, updated over 24 hours ago, not live): the first such summary in the list, and openItems', () => {
  const now = Date.UTC(2026, 11, 11, 12)
  const p = (id8: string, status: 'closed' | 'in-progress' | null, updated: string | null = '2026-12-10T11:00:00Z') => ({ id8, status, title: null, updated })
  const old = p('e5f6a7b8', 'in-progress')
  expect(notClosedOut([old], [], now)).toEqual(old)
  expect(notClosedOut([p('e5f6a7b8', 'in-progress', '2026-12-10T13:00:00Z')], [], now)).toBe(null)   // 23 hours
  expect(notClosedOut([p('e5f6a7b8', 'in-progress', null)], [], now)).toBe(null)
  expect(notClosedOut([p('e5f6a7b8', 'in-progress', 'garbage')], [], now)).toBe(null)
  expect(notClosedOut([old], ['e5f6a7b8-0000'], now)).toBe(null)                                      // live
  expect(notClosedOut([p('e5f6a7b8', 'closed')], [], now)).toBe(null)
  expect(notClosedOut([], [], now)).toBe(null)
  expect(notClosedOut(null, [], now)).toBe(null)
  // an older qualifying summary behind newer ones that do not qualify (closed, recent, live) is still found
  const behind = p('c9d0e1f2', 'in-progress', '2026-12-09T08:00:00Z')
  expect(notClosedOut([p('11111111', 'closed', '2026-12-11T11:00:00Z'), p('22222222', 'in-progress', '2026-12-11T10:00:00Z'),
    p('33333333', 'in-progress'), behind], ['33333333-0000'], now)).toEqual(behind)
  expect(openItems(H3).map(i => i.id)).toEqual(['OI-aaaaaaaa-1', 'OI-aaaaaaaa-2', 'OI-aaaaaaaa-3'])
  const h = parseHandoff(['<!-- wsse:handoff:start -->', '- [ ] OI-x-1 (P1) a', '- [ ] OI-x-2 (P0) b', '- [ ] OI-x-3 (P2) c', '- [ ] OI-x-4 (P0) d', '<!-- wsse:handoff:end -->'].join('\n'))
  expect(openItems(h).map(i => i.text)).toEqual(['b', 'd', 'a', 'c'])
})

test('B1: Next up and Tasks show one line for an old layout or no generated handoff, never "nothing open"', () => {
  expect(tasksLine('old-layout', H3)).toBe('Tasks show here after the upgrade.')
  expect(tasksLine('old-layout', parseHandoff(null))).toBe('Tasks show here after the upgrade.')
  expect(tasksLine('ok', parseHandoff('<!-- wsse:handoff:end -->\n<!-- wsse:handoff:start -->'))).toBe('The handoff file is damaged. Ask Claude to repair it.')
  expect(tasksLine('ok', parseHandoff(null))).toBe('No handoff yet.')
  expect(tasksLine('ok', parseHandoff('<!-- wsse:handoff:start -->\nEmpty for now.\n<!-- wsse:handoff:end -->'))).toBe('No handoff yet.')
  expect(tasksLine('ok', parseHandoff('# no markers\n'))).toBe('No handoff yet.')
  // a generated handoff: the list (or its own "none" line when it really has none)
  expect(tasksLine('ok', H3)).toBe(null)
  expect(tasksLine('ok', parseHandoff('<!-- wsse:handoff:start -->\nBuilt by build_handoff.py on 2026-12-12 from 2 summaries (x).\nNo open items.\n<!-- wsse:handoff:end -->'))).toBe(null)
})

test('healthRows: handoff, background checks, background processes, Fewzhun terms', () => {
  const base = { handoff: parseHandoff(REAL), summaries: 3, runner: false, lease: null, sid: 'me', nowMs: 1000, sweep: null, fewzhun: null, vocab: true }
  const rows = (o: Record<string, unknown>) => healthRows({ ...base, ...o } as never)
  const words = (o: Record<string, unknown>) => rows(o).map(r => r.word)
  expect(words({})).toEqual(['Fresh', 'Starting', 'Not checked yet', 'Not detected yet'])
  expect(rows({}).map(r => r.what)).toEqual(['Handoff', 'Background checks', 'Background processes', 'Fewzhun terms'])
  // B1: the handoff row by state; green Fresh only for a generated handoff whose count matches
  const hand = (o: Record<string, unknown>) => { const r = rows(o)[0]!; return [r.word, r.tone] }
  expect(hand({})).toEqual(['Fresh', 'success'])
  expect(hand({ summaries: 4 })).toEqual(['Out of date', 'warning'])
  expect(hand({ handoff: parseHandoff(null) })).toEqual(['Missing', 'plain'])
  expect(hand({ handoff: parseHandoff('<!-- wsse:handoff:end -->\n<!-- wsse:handoff:start -->') })).toEqual(['Needs repair', 'warning'])
  expect(hand({ handoff: parseHandoff('<!-- wsse:handoff:start -->\nEmpty for now.\n<!-- wsse:handoff:end -->') })).toEqual(['Nothing generated yet', 'plain'])
  expect(hand({ handoff: parseHandoff('# no markers\n') })).toEqual(['Nothing generated yet', 'plain'])
  expect(hand({ handoff: parseHandoff('<!-- wsse:handoff:start -->\nGenerated by hand by Claude.\n- [ ] OI-x-1 (P1) a\n<!-- wsse:handoff:end -->') }))
    .toEqual(['Written by hand', 'plain'])
  // R9: a generated handoff whose build count is not known is "Generated", never a green "Fresh"
  expect(hand({ handoff: parseHandoff('<!-- wsse:handoff:start -->\n- [ ] OI-x-1 (P1) a\n<!-- wsse:handoff:end -->') })).toEqual(['Generated', 'plain'])
  expect(words({ runner: true })[1]).toBe('Running in this window')
  expect(words({ lease: { owner: 'other', expires: 2000 } })[1]).toBe('Running in another session')
  expect(words({ lease: { owner: 'other', expires: 1000 } })[1]).toBe('Starting')
  // R2: no runner work in a foreign folder or one not set up, so the row never says it runs there
  for (const setup of ['foreign', 'not-set-up'])
    for (const o of [{ runner: true }, { lease: { owner: 'other', expires: 2000 } }, {}])
      expect([rows({ ...o, setup })[1]!.word, rows({ ...o, setup })[1]!.tone]).toEqual(['Off in this folder', 'plain'])
  for (const setup of ['ok', 'old-layout']) expect(words({ runner: true, setup })[1]).toBe('Running in this window')
  expect(words({ sweep: { live: 0, degraded: false } })[2]).toBe('None')
  expect(words({ sweep: { live: 2, degraded: true } })[2]).toBe('2 running')
  // the Fewzhun terms row: its four states, whole
  expect(rows({ fewzhun: null })[3]).toEqual({ what: 'Fewzhun terms', word: 'Not detected yet', tone: 'warning', more: '' })
  expect(rows({ fewzhun: { version: '0.2.1' } })[3]).toEqual({ what: 'Fewzhun terms', word: 'Needs a Fewzhun update', tone: 'warning', more: '' })
  expect(rows({ fewzhun: { version: '0.2.2' }, vocab: false })[3]).toEqual({ what: 'Fewzhun terms', word: 'No vocabulary yet', tone: 'plain', more: '' })
  for (const version of ['0.2.2', '0.2.3'])
    expect(rows({ fewzhun: { version }, vocab: true })[3]).toEqual({ what: 'Fewzhun terms', word: 'Ready', tone: 'success', more: 'Claude is pointed to Fewzhun when you type one' })
})

test('healthRows E1: a generated handoff with no open items is Fresh or Out of date, never Nothing generated yet', () => {
  const none = parseHandoff('<!-- wsse:handoff:start -->\nBuilt by build_handoff.py on 2026-12-12 from 2 summaries (x).\nNo open items.\n<!-- wsse:handoff:end -->')
  const base = { summaries: 2, runner: false, lease: null, sid: 'me', nowMs: 1000, sweep: null, fewzhun: null, vocab: true }
  const hand = (o: Record<string, unknown>) => { const r = healthRows({ ...base, ...o } as never)[0]!; return [r.word, r.tone] }
  expect(hand({ handoff: none })).toEqual(['Fresh', 'success'])
  expect(hand({ handoff: none, summaries: 3 })).toEqual(['Out of date', 'warning'])
  expect(hand({ handoff: parseHandoff('# no markers\n') })).toEqual(['Nothing generated yet', 'plain'])
})
