import { test, expect, mock } from 'claude-code/testing'
import { LABELS, BOARD_NAME, BOARDS, STAGES, SENDS, TOGGLE, fill, folderKey } from '../hooks/mod/logic'
import { NOW, DAY, ROOT, f, json, reel, walk, WALK, list, CONFIG_FILE, REEL_018, REEL_020, type Tree } from './fixtures/reels'
import { MERGED_REEL, mergedReel } from './fixtures/merged-reel'

// The mod drawn and run through the engine; the test's hooks beneath it stand for the disk, the store, the clock, the
// dialog, the opener and another plugin's band.
const PLUGIN = 'editor-superengine'
const SURFACES = ['terminal', 'desktop'] as const
const PANE = { title: 'Editor Cockpit', isFocused: true, bodyColumns: 48, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} }
const BAND = { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 10 }, view: {} }
const KEY = folderKey(ROOT)
const START = { cwd: ROOT, surface: 'terminal', isInteractive: true } as any
const FFPROBE = 'C:/Tools/ffprobe.exe'
const PLATFORM: Tree = { 'editor/.platform.json': { at: NOW - 30 * DAY, text: JSON.stringify({ schema: 1, tools: { ffprobe: FFPROBE } }) } }
const turn = (extra: object = {}) => ({ answer: 'Done.', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer', ...extra }) as any
const typed = (command: string) => ({ command, args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } }) as any

type Opts = {
  busy?: string[]                  // folders (relative to the root) whose listing is refused, as a syncing folder is
  cwdFails?: boolean               // $.session.cwd() refused: the forced failure
  root?: string
  open?: 'placed' | 'unplaced' | 'refused'
  pick?: (options: string[]) => string | null   // the dialog's answer; null = dismissed
  probe?: (argv: string[]) => { exitCode: number; stdout: string } | 'refuse'
  refuseRegister?: boolean
  env?: Record<string, string>
  failHeartbeat?: 'id' | 'env' | 'version' | 'write'
  refuseAck?: boolean
  refuseSnapshot?: boolean
}

function world(on: any, tree: Tree, o: Opts = {}) {
  const root = o.root ?? ROOT
  const seen = { redraws: 0, submits: [] as any[], status: [] as (string | undefined)[], store: new Map<string, unknown>(), sets: [] as string[],
    opens: [] as any[], asks: [] as { question: string; header: string; options: string[] }[], runs: [] as string[][], reads: [] as string[],
    spawns: [] as string[][], writes: [] as string[], writeTexts: [] as string[], lists: [] as string[], logs: [] as any[], toasts: [] as string[], registers: [] as any[], clock: undefined as any }
  const gone = { deny: 'ENOENT: no such file or directory' }, busy = { deny: 'EBUSY: resource busy or locked' }
  // The engine hands fs hooks the OS's own spelling (backslashes on Windows): looked up relative to the root.
  const rel = (e: any): string | undefined => {
    const p = String(e.path).replace(/\\/g, '/')
    return p.startsWith(`${root}/`) ? p.slice(root.length + 1) : undefined
  }
  seen.clock = mock.clock(on, { now: NOW })
  on('session.cwd', async () => (o.cwdFails ? { deny: 'forced failure' } : { value: root }))
  on('session.id', async () => o.failHeartbeat === 'id' ? { deny: 'refused' } : { value: 'session-1' })
  on('env.get', async ($: any, e: any) => o.failHeartbeat === 'env' ? { deny: 'refused' }
    : { value: (o.env ?? { USERPROFILE: 'C:/Users/user', HOME: '/home/user' })[e.name] })
  on('store.get', async ($: any, e: any) => ({ value: seen.store.get(e.key) }))
  on('store.set', async ($: any, e: any) => {
    if (o.refuseAck && e.key === 'editorAcked') return { deny: 'refused' }
    seen.sets.push(e.key); seen.store.set(e.key, JSON.parse(JSON.stringify(e.value))); return { value: undefined }
  })
  on('ui.status', async ($: any, e: any) => { seen.status.push(e.text); return { value: undefined } })
  on('ui.invalidate', async ($: any, e: any, next: any) => { seen.redraws++; return next(e) })
  on('session.start', async ($: any, e: any) => ({ cwd: e.cwd }))
  on('turn.complete', async ($: any, e: any) => ({ text: e.answer }))
  on('command.register', async ($: any, e: any) => { seen.registers.push(e); return o.refuseRegister ? { deny: 'refused' } : { value: { command: e.name } } })
  on('ui.open', async ($: any, e: any) => {
    seen.opens.push(e)
    return o.open === 'refused' ? { deny: 'refused' } : { value: o.open === 'unplaced' ? { isPlaced: false, reason: 'too narrow' } : { isPlaced: true } }
  })
  on('tool.call', { tool: 'AskUserQuestion' }, async ($: any, e: any) => {
    const q = e.questions[0], options = q.options.map((x: any) => x.label)
    seen.asks.push({ question: q.question, header: q.header, options })
    const a = (o.pick ?? (() => null))(options)
    return a === null ? { deny: 'dismissed' } : { result: { questions: e.questions, answers: { [q.question]: a } } }
  })
  on('fs.stat', async ($: any, e: any) => {
    const r = rel(e), v = r === undefined ? undefined : tree[r]
    if (v && !r!.endsWith('/')) return { value: { kind: 'file', size: v.size ?? 1000, mtimeMs: v.at ?? NOW, isLink: false } }
    return r !== undefined && list(tree, r) ? { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false } } : gone
  })
  on('fs.read', async ($: any, e: any) => {
    if (String(e.path).replace(/\\/g, '/').endsWith('/.claude-plugin/plugin.json'))
      return o.failHeartbeat === 'version' ? { value: '{bad json' } : { value: '{"version":"0.1.0"}' }
    const r = rel(e), v = r === undefined ? undefined : tree[r]
    seen.reads.push(r ?? String(e.path))
    return !v ? gone : v.busy ? busy : { value: v.text ?? '' }
  })
  on('fs.list', async ($: any, e: any) => {
    const r = rel(e)
    seen.lists.push(r ?? String(e.path))
    if (r !== undefined && o.busy?.includes(r)) return busy
    const l = r === undefined ? undefined : list(tree, r)
    return l ? { value: l } : r !== undefined && tree[r] ? { deny: 'ENOTDIR: not a directory' } : gone
  })
  on('fs.write', async ($: any, e: any) => {
    seen.writes.push(String(e.path)); seen.writeTexts.push(e.text)
    return o.failHeartbeat === 'write' || o.refuseSnapshot && String(e.path).endsWith('cockpit-state.json')
      ? { deny: 'refused' } : { value: undefined }
  })
  on('process.run', async ($: any, e: any) => {
    seen.runs.push([...e.argv])
    const a = o.probe ? o.probe(e.argv) : { exitCode: 0, stdout: 'video\n' }
    return a === 'refuse' ? { deny: 'spawn failed' } : { value: { ...a, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('prompt.submit', async ($: any, e: any) => { seen.submits.push(e); return { text: e.text } })
  on('turn.start', async ($: any, e: any) => ({ turnId: e.turnId }))
  on('session.state', async ($: any, e: any) => ({ status: e.status }))
  on('process.spawn', async function* ($: any, e: any) { seen.spawns.push([...e.argv]); return { value: { code: 0, signal: null } } } as any)
  on('ui.toast', async ($: any, e: any) => { seen.toasts.push(e.text); return { value: undefined } })
  on('ui.log', async ($: any, e: any) => { seen.logs.push(e); return { value: undefined } })
  // Another plugin's band, beneath ours.
  on('ui.render', { component: 'AbovePrompt' }, async ($: any, e: any) => {
    const { Box, Text }: any = $.ui.resolve(e)
    return Box({ key: 'other-band', children: [Text({ children: ['other plugin band'] })] })
  })
  return seen
}

const mount = ($: any, surface: (typeof SURFACES)[number]) =>
  $.ui.mount({ plugin: PLUGIN, surface, component: 'Pane', requestId: 'ed-cockpit', props: PANE as any })
const band = ($: any, surface: (typeof SURFACES)[number], props: object = BAND) =>
  $.ui.mount({ plugin: PLUGIN, surface, component: 'AbovePrompt', props: props as any })
const sent = (seen: any) => seen.submits.map((s: any) => ({ text: s.text, asUser: s.origin?.asUser }))
const labelsOf = async (ui: any) => (await ui.findAll({ type: 'Button' })).map((b: any) => b.props.label)
/** What the panel's Go may put in the chat, besides LABELS' phrases. */
const GO = ["I'm about to record <reel>", 'Start a new reel in the editor', 'Go ahead with the cut for <reel>', 'The cut for <reel> sounds right. Go ahead.',
  'Grade <reel>', "Go ahead with what's on screen for <reel>", 'Go ahead with the opening look for <reel>', 'Go ahead with the graphics for <reel>',
  'Go ahead with the sound for <reel>', 'Render the master for <reel>', 'Write the post caption for <reel>']
/** Every phrase a button may send: LABELS' and the panel's Go phrases, filled with each reel (or none) and board. */
const phrases = (tree: Tree) => {
  const reels = (list(tree, 'videos') ?? []).filter(x => x.kind === 'dir').map(x => x.name)
  const all = [...Object.values(LABELS).map(a => a.phrase), ...GO]
  return new Set(all.flatMap(phrase => (phrase ? [undefined, ...reels].flatMap(r =>
    [undefined, ...Object.values(BOARD_NAME)].map(b => fill(phrase, r, b))) : [])))
}

const SENT: Tree = { ...walk(5), ...reel('r5', { 'sound-selection.json': f(0.5) }) }
const BASELINE = NOW - 3 * DAY
// The Beat Map sent (sent_at set), its sketches.state.json not yet written: Claude's move (H-S15a-7).
const SENT_BEATS: Tree = { ...walk(4), ...reel('r4', { 'beat-map-selection.json': f(0.5) }) }
/** name, disk, world options, a baseline already in the store, whether a reel is in progress. */
const STATES: [string, Tree, Opts, number | undefined, boolean][] = [
  ['nothing in the edit', CONFIG_FILE, {}, undefined, false],
  ['no config, no videos folder', {}, {}, undefined, false],
  ['only idle reels (REEL-018/020 shapes)', { ...CONFIG_FILE, ...REEL_018, ...REEL_020 }, {}, undefined, false],
  ...WALK.map((w, i): [string, Tree, Opts, undefined, boolean] => [`your turn at ${STAGES[w[2]]!.name}`, walk(i), {}, undefined, true]),
  ["Claude's move", SENT, {}, BASELINE, true],
  ["Claude's move, Beat Map Send", SENT_BEATS, {}, BASELINE, true],
  ['unreadable videos folder', CONFIG_FILE, { busy: ['videos'] }, undefined, false],
  ['unreadable state file', { ...walk(3), ...reel('r3', { 'beat-map.state.json': f(1, { busy: true }) }) }, {}, undefined, true],
  ['unreadable reel subfolder', walk(2), { busy: ['videos/r2/work'] }, undefined, true],
  ['broken config', { 'editor/editor.config.json': { at: NOW, text: '{oops' }, ...reel('r1', WALK[1]![1]) }, {}, undefined, true],
]

// The draw sweep: one refused element blanks the whole pane, so every state draws on both surfaces.
for (const [name, tree, o, base, busyReel] of STATES)
  for (const surface of SURFACES)
    test(`${surface} sweep, ${name}: pane and band draw, nothing refused`, async ($, on) => {
      const seen = world(on, tree, o)
      if (base !== undefined) seen.store.set('editorBaseline', { [KEY]: base })
      const ui = await mount($, surface)
      await ui.drawn()   // rejects if the surface refused the tree
      expect(await ui.find({ key: 'cockpit-error' })).toBeUndefined()
      expect(String((await ui.find({ key: 'main' }))?.props.label)).toMatch(/^(Go: |Start a reel|Open |Write my caption)/)
      expect(await ui.findAll({ type: 'Svg' })).toHaveLength(surface === 'desktop' ? 1 : 0)   // hero card; the stepper is under More
      expect((await ui.findAll({ type: 'Button' })).filter((b: any) => b.props.variant === 'primary').map((b: any) => b.key)).toEqual(['main'])
      const strip = await band($, surface)
      await strip.drawn()
      expect(await strip.find({ key: 'other-band' })).toBeDefined()
      expect(!!(await strip.find({ key: 'ed-band' }))).toBe(busyReel)
      expect(await strip.findAll({ type: 'Svg' })).toHaveLength(busyReel && surface === 'desktop' ? 1 : 0)
    })

for (const surface of SURFACES)
  test(`${surface}: a forced failure draws the error card; its What's next? submits as the user; the throw is logged`, async ($, on) => {
    const seen = world(on, walk(5), { cwdFails: true })
    const ui = await mount($, surface)
    await ui.drawn()
    const card = await ui.find({ key: 'cockpit-error' })
    expect(card?.props).toMatchObject({ borderStyle: 'round', borderColor: 'error' })
    await ui.press({ key: 'error-next' })
    expect(sent(seen)).toEqual([{ text: "What's next in editing?", asUser: true }])
    expect(seen.logs.some(l => /cockpit draw: .*forced failure/.test(l.text) && l.to === 'debug')).toBe(true)
    const strip = await band($, surface)
    expect(await strip.find({ key: 'ed-band' })).toBeUndefined()
    expect(await strip.find({ key: 'other-band' })).toBeDefined()
  })

// Every button: one phrase from LABELS as the person's own message, or the pane opened (Cockpit), or one question
// (Switch reel), or a store write only (the autostart toggle).
for (const [name, tree, o, base] of STATES)
  test(`every button, ${name}: each press does exactly one thing`, async ($, on) => {
    const seen = world(on, tree, o)
    if (base !== undefined) seen.store.set('editorBaseline', { [KEY]: base })
    const allowed = phrases(tree)
    const pane = await mount($, 'desktop')
    await pane.press({ key: 'more' })   // every control the panel has, shown
    for (const [ui, isBand] of [[pane, false], [await band($, 'desktop'), true]] as const) {
      for (const b of await ui.findAll({ type: 'Button' })) {
        if (b.key === 'more') continue
        const before = [seen.submits.length, seen.opens.length, seen.asks.length, seen.sets.length]
        await ui.press({ key: b.key! })
        const d = [seen.submits.length, seen.opens.length, seen.asks.length, seen.sets.length].map((n, i) => n - before[i]!)
        if (['play', 'stop', 'look', 'colours', 'posted'].includes(b.key!)) expect(d).toEqual([0, 0, 0, 0])
        else if (b.key === 'switch') expect(d).toEqual([0, 0, 1, 0])
        else if (b.key === 'autostart') expect(d).toEqual([0, 0, 0, 1])
        else if (b.key === 'band-cockpit') {
          expect(d).toEqual([0, 1, 0, 0])
          expect(seen.opens.at(-1)).toMatchObject({ id: 'ed-cockpit', title: 'Editor Cockpit', focus: true })
        } else {
          expect([b.key, ...d]).toEqual([b.key, 1, 0, 0, 0])
          const s = seen.submits.at(-1)
          expect(allowed.has(s.text)).toBe(true)
          expect(s.origin?.asUser).toBe(true)
        }
        if (!isBand) expect(b.key).not.toBe('band-cockpit')
      }
    }
    expect(seen.writes.filter(p => !/reel-done\.json$/.test(p))).toEqual([])
  })

// Colours: Box and Text take theme keys only; Lantern hex lives only inside Svg markup (an Svg is neither).
test('colour rule: no Box or Text color, borderColor or backgroundColor is hex, in every state, pane and band, both surfaces', async ($, on) => {
  const tree: Tree = {}, o: Opts = {}
  const seen = world(on, tree, o)   // one world, its disk and options swapped per state
  const bad: string[] = [], keys = new Set<unknown>()
  const uis = await Promise.all(SURFACES.flatMap(s => [mount($, s), band($, s)]))
  for (const [name, t, so, base] of STATES) {
    for (const k of Object.keys(tree)) delete tree[k]
    for (const k of Object.keys(o)) delete (o as any)[k]
    Object.assign(tree, t), Object.assign(o, so)
    seen.store.clear()
    if (base !== undefined) seen.store.set('editorBaseline', { [KEY]: base })
    for (const ui of uis) {
      await ui.redraw()
      await ui.drawn()
      for (const el of [...await ui.findAll({ type: 'Box' }), ...await ui.findAll({ type: 'Text' })])
        for (const p of ['color', 'borderColor', 'backgroundColor']) {
          keys.add(el.props[p])
          if (/^#/.test(String(el.props[p] ?? ''))) bad.push(`${name}, ${ui.surface}: ${el.type} ${el.key ?? ''} ${p}=${el.props[p]}`)
        }
    }
  }
  expect(bad).toEqual([])
  for (const k of ['subtle', 'claude']) expect(keys.has(k)).toBe(true)   // the walk reached the coloured elements
})

test('pane layout: status, step, Go, Change, Open board; More options adds the quick buttons, stepper and boards in subtle boxes, the toggle last', async ($, on) => {
  world(on, walk(5))
  const ui = await mount($, 'terminal')
  expect((await ui.find({ key: 'main' }))?.props).toMatchObject({ label: 'Go: add my sound', variant: 'primary' })
  expect((await ui.find({ key: 'board' }))?.props.label).toBe('Open Sound')
  await ui.press({ key: 'more' })
  expect((await ui.find({ key: 'quick' }))?.children.map((c: any) => c.key ?? c.props?.key)).toEqual(['hub', 'next', 'switch'])
  for (const key of ['progress', 'boards']) expect((await ui.find({ key }))?.props).toMatchObject({ borderStyle: 'round', borderColor: 'subtle' })
  expect((await ui.find({ key: 'progress' }))?.text).toContain('■■■□■◐□ Sound')
  const boards = await Promise.all(['cut', 'tweak', 'beatmap', 'sketches', 'sound', 'grade'].map(async b => (await ui.find({ key: `board-${b}` }))?.props.label))
  expect(boards).toEqual(['Cut ✓', 'Listen ✓', 'Pictures ✓', 'Opening look ✓', 'Sound ●', 'Colour'])
  expect((await ui.find({ key: 'hero' }))?.text).toContain('STEP 6 OF 7 · SOUND')
})

test('desktop: the hero card and the stepper are Svg; the stepper dashes Grade, escapes text, and the hero holds its height', async ($, on) => {
  const seen = world(on, walk(6))
  const ui = await mount($, 'desktop')
  await ui.press({ key: 'more' })
  const [heroSvg, step] = await ui.findAll({ type: 'Svg' })
  expect(heroSvg!.props.source).toContain('Make your final <tspan font-weight="600" fill="#FF5A3C">video</tspan>')
  expect(heroSvg!.props.source).toContain('url(#lamp)')
  expect(step!.props.alt).toBe('Editing progress: Record, Cut, Listen, What\'s on screen, Sound done; now Finish')
  expect(step!.props.source).toContain('stroke-dasharray="3 3"')
  expect(step!.props.isInteractive).toBe(true)
  expect(heroSvg!.props.source).toContain('STEP 7 OF 7 · FINISH')
  expect(heroSvg!.props.width).toBe(340)
  expect((await ui.find({ key: 'hero' }))?.props.height).toBe(Math.ceil((heroSvg!.props.height as number) / 20))
  await ui.press({ key: 'main' })
  expect(sent(seen)).toEqual([{ text: 'Render the master for r6', asUser: true }])
})

test("Claude's move: the main button is Use my Send; the hero says the board's Send is in", async ($, on) => {
  const seen = world(on, SENT)
  seen.store.set('editorBaseline', { [KEY]: BASELINE })
  const ui = await mount($, 'terminal')
  expect((await ui.find({ key: 'main' }))?.props.label).toBe('Go: use my Send')
  expect((await ui.find({ key: 'status' }))?.text).toContain('Your turn')
  expect((await ui.find({ key: 'hero' }))?.text).toContain('Your Send is ready')
  await ui.press({ key: 'main' })
  expect(sent(seen)).toEqual([{ text: 'Go ahead with my Sound Board Send for r5', asUser: true }])
})

// ---- Switch reel
const FOUR: Tree = { ...CONFIG_FILE, ...reel('a', { 'raw/x.mp4': f(1) }), ...reel('b', { 'raw/x.mp4': f(2) }), ...reel('c', { 'raw/x.mp4': f(3) }),
  ...reel('d', { 'raw/x.mp4': f(4) }), ...reel('z', { 'raw/x.mp4': f(20) }) }

test('Switch reel: asks from the press with the 3 latest reels + Editor hub; a pick refreshes, re-pins the baton and redraws', async ($, on) => {
  const seen = world(on, FOUR, { pick: () => 'b' })
  const ui = await mount($, 'terminal')
  expect((await ui.find({ key: 'status' }))?.text).toContain('Your turna')
  await ui.press({ key: 'more' })
  await ui.press({ key: 'switch' })
  expect(seen.asks).toEqual([{ question: 'Which reel do you want to work on?', header: 'Editor', options: ['a', 'b', 'c', 'Editor hub'] }])
  expect((await ui.find({ key: 'status' }))?.text).toContain('Your turnb')
  expect(seen.submits).toEqual([])
  const strip = await band($, 'terminal')
  expect((await strip.find({ key: 'ed-band' }))?.text).toContain('b · Cut · your turn')
})

test('Switch reel: an idle reel can be picked; Editor hub sends the hub phrase; free text and a dismissal do nothing', async ($, on) => {
  let answer: string | null = 'Editor hub'
  const seen = world(on, { ...CONFIG_FILE, ...REEL_018, ...REEL_020 }, { pick: () => answer })
  const ui = await mount($, 'terminal')
  await ui.press({ key: 'more' })
  await ui.press({ key: 'switch' })
  expect(seen.asks[0]!.options).toEqual(['reel-020', 'reel-018', 'Editor hub'])
  expect(sent(seen)).toEqual([{ text: 'Open my editor hub', asUser: true }])
  answer = 'make it shorter'
  await ui.press({ key: 'switch' })
  answer = null
  await ui.press({ key: 'switch' })
  expect(seen.submits).toHaveLength(1)
  expect(seen.logs.some(l => /switch reel: .*dismissed/.test(l.text) && l.to === 'debug')).toBe(true)
  expect((await ui.find({ key: 'main' }))?.props.label).toBe('Start a reel')
  answer = 'reel-018'
  await ui.press({ key: 'switch' })
  expect((await ui.find({ key: 'status' }))?.text).toContain('reel-018')
  expect((await ui.find({ key: 'hero' }))?.text).toContain('OLDER REEL')   // picked, and nobody has touched it: no go
  expect(await ui.find({ key: 'main' })).toBeUndefined()
})

test('Switch reel with no reels offers only Editor hub (the engine pads the rest); a padded answer does nothing', async ($, on) => {
  const seen = world(on, CONFIG_FILE, { pick: options => options.find(x => x !== 'Editor hub') ?? null })
  const ui = await mount($, 'terminal')
  await ui.press({ key: 'more' })
  await ui.press({ key: 'switch' })
  expect(seen.asks[0]!.options[0]).toBe('Editor hub')
  expect(seen.asks[0]!.options.filter(x => x !== 'Editor hub' && x !== 'Yes' && x !== 'No')).toEqual([])
  expect(seen.submits).toEqual([])
})

// ---- the band
for (const surface of SURFACES) {
  test(`${surface}: band with a reel in progress: our row first, What's next?, Open <board>, Cockpit; another band beneath, untouched`, async ($, on) => {
    const seen = world(on, walk(5))
    const ui = await band($, surface)
    const column = await ui.find({ type: 'Box' })
    expect(column?.props.flexDirection).toBe('column')
    // Drawn order, at any depth: the runtime now stacks each plugin's band itself, so ours may sit one Box deeper.
    // next(e) comes back as an 'engine' placeholder where `below` is placed: our row must come before it.
    const keys = (n: any): string[] => !n || typeof n !== 'object' ? [] :
      [n.type === 'engine' ? 'below' : n.key ?? n.props?.key, ...(n.children ?? []).flatMap(keys)]
    expect(keys(column).filter(k => k === 'ed-band' || k === 'below' || k === 'other-band')).toEqual(['ed-band', 'below', 'other-band'])
    expect((await ui.find({ key: 'other-band' }))?.text).toBe('other plugin band')
    expect(await labelsOf(ui)).toEqual(["What's next?", 'Open Sound', 'Cockpit'])
    expect(await ui.find({ text: 'Editing progress' })).toBeDefined()
    if (surface === 'desktop') expect((await ui.find({ type: 'Svg' }))?.props).toMatchObject({ width: 230, alt: 'Editing progress: Record, Cut, Listen, What\'s on screen done; now Sound' })
    else expect((await ui.find({ key: 'ed-progress' }))?.text).toContain('■■■□■◐□ r5 · Sound · your turn')
    await ui.press({ key: 'band-next' })
    await ui.press({ key: 'band-board' })
    await ui.press({ key: 'band-cockpit' })
    expect(sent(seen)).toEqual([{ text: "What's next in editing r5?", asUser: true }, { text: 'Open my Sound Board for r5', asUser: true }])
    expect(seen.opens.map(x => [x.id, x.title, x.focus])).toEqual([['ed-cockpit', 'Editor Cockpit', true]])
  })

  test(`${surface}: band at Record has no board button; nothing in the edit leaves only the band beneath; a survey too`, async ($, on) => {
    world(on, walk(0))
    expect(await labelsOf(await band($, surface))).toEqual(["What's next?", 'Cockpit'])
    const survey = await band($, surface, { ...BAND, hasSurvey: true })
    expect(await survey.find({ key: 'ed-band' })).toBeUndefined()
    expect(await survey.find({ key: 'other-band' })).toBeDefined()
  })
}

test('band with nothing in the edit: the other band alone', async ($, on) => {
  world(on, { ...CONFIG_FILE, ...REEL_018 })
  const ui = await band($, 'desktop')
  expect(await ui.find({ key: 'ed-band' })).toBeUndefined()
  const d: any = await ui.drawn()
  expect(d.key ?? d.props?.key).toBe('other-band')
})

test('band: a refused Cockpit open toasts and is logged', async ($, on) => {
  const seen = world(on, walk(5), { open: 'refused' })
  const ui = await band($, 'terminal')
  await ui.press({ key: 'band-cockpit' })
  expect(seen.toasts).toEqual(['Editor Cockpit could not open'])
  expect(seen.logs.some(l => l.text.startsWith('editor-superengine: band open:'))).toBe(true)
})

// ---- /editor
test('/editor: registered at session start; running it opens the pane focused and says so', async ($, on) => {
  const seen = world(on, walk(5))
  await $.session.start(START)
  expect(seen.registers.map(r => [r.name, r.description])).toEqual([['editor', 'Open the Editor Cockpit']])
  seen.opens.length = 0
  const out: any = await $.command.run(typed('editor'))
  expect(seen.opens.map(x => [x.id, x.title, x.focus])).toEqual([['ed-cockpit', 'Editor Cockpit', true]])
  expect(out.text).toBe('Opened the Editor Cockpit.')
  expect(seen.submits).toEqual([])
})

test("/editor: opened but not placed says it couldn't be shown here, with the baton", async ($, on) => {
  world(on, walk(5), { open: 'unplaced' })
  const out: any = await $.command.run(typed('editor'))
  expect(out.text).toBe("The Editor Cockpit couldn't be shown here. Your turn: Sound (r5)")
})

test('/editor: a refused open toasts and says it could not open', async ($, on) => {
  const seen = world(on, walk(5), { open: 'refused' })
  const out: any = await $.command.run(typed('editor'))
  expect(out.text).toBe('The Editor Cockpit could not open.')
  expect(seen.toasts).toEqual(['Editor Cockpit could not open'])
})

test('/editor: a refused registration is logged to debug; the session start goes on', async ($, on) => {
  const seen = world(on, walk(5), { refuseRegister: true })
  await $.session.start(START)
  expect(seen.logs.some(l => l.text.startsWith('editor-superengine: /editor not registered:') && l.to === 'debug')).toBe(true)
  expect(seen.status).toEqual([])
})

// ---- no status line (EDITSPR-200): the state lives in the pane and band, which follow the disk by themselves
test('no status line is ever set, and a file written outside the chat redraws the open view', async ($, on) => {
  const tree: Tree = { ...walk(5) }
  const seen = world(on, tree)
  await $.session.start(START)
  await seen.clock.advance(6000)
  const before = seen.redraws
  await seen.clock.advance(6000)
  expect(seen.redraws).toBe(before)   // nothing changed: nothing redrawn
  Object.assign(tree, reel('r5', { 'sound-selection.json': { at: NOW + 30_000, size: 10 } }))
  await seen.clock.advance(3000)
  expect(seen.redraws).toBe(before + 1)
  await $.turn.complete(turn())
  expect(seen.status).toEqual([])
})

// ---- the store and its two disk exports: heartbeat and the hub's Send snapshot
const snapshots = (seen: { writes: string[]; writeTexts: string[] }) => seen.writes.flatMap((p, i) =>
  p.replace(/\\/g, '/').endsWith('/hub/cockpit-state.json') ? [JSON.parse(seen.writeTexts[i]!)] : [])
const heartbeats = (seen: { writes: string[] }) => seen.writes.map(p => p.replace(/\\/g, '/')).filter(p => !p.endsWith('/hub/cockpit-state.json'))

test('store: baseline once, autostart, toast and ack only; disk writes are heartbeat and Send snapshot only', async ($, on) => {
  const seen = world(on, { ...FOUR, ...reel('c', { 'sound-selection.json': { at: NOW + 1, size: 10 } }) }, { pick: () => 'c' })
  on('tool.call', { tool: 'Read' }, () => ({ result: {} }))
  await $.session.start(START)
  await seen.clock.advance(3000)
  await $.session.start(START)
  await seen.clock.advance(0)
  await $.turn.complete(turn())
  expect(seen.store.get('editorBaseline')).toEqual({ [KEY]: NOW })
  const ui = await mount($, 'desktop')
  await ui.press({ key: 'more' })
  for (const b of await ui.findAll({ type: 'Button' })) if (b.key !== 'more') await ui.press({ key: b.key! })
  const strip = await band($, 'desktop')
  for (const b of await strip.findAll({ type: 'Button' })) await strip.press({ key: b.key! })
  await $.command.run(typed('editor'))
  await $.tool.call({ tool: 'Read', file_path: `${ROOT}/videos/c/sound-selection.json` })
  expect([...new Set(seen.sets)].sort()).toEqual(['autostartOff', 'editorAcked', 'editorBaseline', 'editorToasted'])
  expect(seen.sets.filter(k => k === 'editorBaseline')).toHaveLength(1)
  expect(seen.store.get('editorAcked')).toEqual({ 'c/sound-selection.json': NOW + 1 })
  expect(heartbeats(seen)).toEqual(Array(2).fill('C:/Users/user/.claude/revxl/heartbeat/editor-superengine/session-1.json'))
  expect(snapshots(seen)).toEqual([
    { baseline: NOW, acked: {} }, { baseline: NOW, acked: {} },
    { baseline: NOW, acked: { 'c/sound-selection.json': NOW + 1 } },
  ])
})

test('snapshot: existing baseline and acks exported on every session start, to the configured editor folder', async ($, on) => {
  const seen = world(on, { 'editor/editor.config.json': json(1, { paths: { editor: 'local/boards' } }) })
  seen.store.set('editorBaseline', { [KEY]: NOW - DAY, elsewhere: 10 })
  seen.store.set('editorAcked', { 'old/grade-selection.json': 20 })
  await $.session.start(START)
  await $.session.start(START)
  expect(seen.writes.map(p => p.replace(/\\/g, '/'))).toEqual(Array(2).fill(`${ROOT}/local/boards/hub/cockpit-state.json`))
  expect(snapshots(seen)).toEqual(Array(2).fill({ baseline: NOW - DAY, acked: { 'old/grade-selection.json': 20 } }))
})

test('snapshot: write refusal is silent at session start and on acknowledgement; Read still succeeds', async ($, on) => {
  const seen = world(on, SENT, { refuseSnapshot: true })
  on('tool.call', { tool: 'Read' }, () => ({ result: { content: 'read successfully' } }))
  await $.session.start(START)
  expect(await $.tool.call({ tool: 'Read', file_path: `${ROOT}/videos/r5/sound-selection.json` }))
    .toEqual({ result: { content: 'read successfully' } })
  expect(seen.store.get('editorAcked')).toEqual({ 'r5/sound-selection.json': NOW - DAY / 2 })
  expect(snapshots(seen)).toHaveLength(2)
  expect(seen.logs).toEqual([])
  expect(seen.toasts).toEqual([])
})

// ---- S15b: every-turn briefing, heartbeat, toast and Read acknowledgement
test('H-UI-11: a merged reel Send opens, toasts once, briefs the next prompt, and closes on a main-agent Read', async ($, on) => {
  const tree = mergedReel(), seen = world(on, tree)
  on('tool.call', { tool: 'Read' }, () => ({ result: {} }))
  await $.session.start(START)
  Object.assign(tree, reel(MERGED_REEL, { 'sound-selection.json': { at: NOW + 1, size: 10 } }))
  const ui = await mount($, 'terminal')
  expect((await ui.find({ key: 'main' }))?.props.label).toBe('Go: use my Send')
  await seen.clock.advance(3000)
  expect(seen.toasts).toEqual(['Your Sound Send for Reel 3 is in. Type go.'])
  await seen.clock.advance(3000)
  await $.turn.complete(turn())
  expect(seen.toasts).toHaveLength(1)
  expect(seen.store.get('editorToasted')).toEqual([`Reel 3/sound-selection.json@${NOW + 1}`])
  await $.prompt.submit({ text: 'hi' })
  const brief = seen.submits.at(-1).context.join('\n')
  expect(brief).toContain('Sound Board Send for Reel 3')
  expect(brief).toContain('Go ahead with my Sound Board Send for Reel 3')
  expect(brief).toContain("Nothing is acted on without the person's next message.")
  await $.tool.call({ tool: 'Read', file_path: `${ROOT}/videos/Reel 3/sound-selection.json` })
  expect(seen.store.get('editorAcked')).toEqual({ 'Reel 3/sound-selection.json': NOW + 1 })
  await ui.redraw()
  expect((await ui.find({ key: 'main' }))?.props.label).toBe('Go: use my Send')   // read is not mixed
  Object.assign(tree, reel(MERGED_REEL, { 'sound/placement.json': { at: NOW + 1, size: 10 }, 'sound/final.mp4': { at: NOW + 2, size: 10 } }))
  await ui.redraw()
  expect((await ui.find({ key: 'main' }))?.props.label).toBe('Go: make my final video')   // the old one has the old sound
  await $.prompt.submit({ text: 'hi again' })
  expect(seen.submits.at(-1).context ?? []).toEqual([])
  expect(seen.submits.map(s => s.text)).toEqual(['hi', 'hi again'])
  expect(seen.asks).toEqual([])
})

test('briefing: every board on every reel, unpicked ones too, an untouched one not; existing context survives', {
  plugins: [{ name: 'other-context', tier: 'prepend', register(on) {
    on('prompt.submit', async ($, e, next) => next({ ...e, context: [...(e.context ?? []), 'other context'] }))
  } }],
}, async ($, on) => {
  const sendsAt = (days: number) => Object.fromEntries(SENDS.map(s => [s.file, f(days)]))
  const tree = { ...SENT, ...reel('unpicked', sendsAt(5)), ...reel('idle', sendsAt(20)) }
  const seen = world(on, tree)
  seen.store.set('editorBaseline', { [KEY]: NOW - 30 * DAY })
  await $.prompt.submit({ text: 'hi' })
  const contexts = seen.submits.at(-1).context
  expect(contexts).toContain('other context')
  const brief = contexts.join('\n')
  // The newest three, then a count: the rest stay open in the Cockpit but never flood the prompt.
  expect(brief.match(/Go ahead with my /g)).toHaveLength(3)
  expect(brief).toMatch(/Plus \d+ older open Sends, not listed\./)
  expect(brief).not.toContain('for idle')
  expect(seen.store.has('editorAcked')).toBe(false)
  // A repeat submit must get a fresh briefing without accumulating last turn's context.
  await $.prompt.submit({ text: 'next turn' })
  expect(seen.submits.at(-1).context).toEqual(contexts)
  expect(seen.asks).toEqual([])
})

for (const [name, tree, opts] of [
  ['no baseline', SENT, {}], ['no open Sends', walk(0), {}], ['unreadable workspace', SENT, { cwdFails: true }],
] as [string, Tree, Opts][])
  test(`briefing: ${name} passes the prompt through unchanged`, async ($, on) => {
    const seen = world(on, tree, opts)
    await $.prompt.submit({ text: 'hi' })
    expect(seen.submits.at(-1).context).toBeUndefined()
    expect(seen.submits.at(-1).text).toBe('hi')
  })

for (const [name, env, home] of [
  ['USERPROFILE first', { USERPROFILE: 'C:\\Users\\user', HOME: '/home/other' }, 'C:/Users/user'],
  ['HOME fallback', { HOME: '/home/user' }, '/home/user'],
] as [string, Record<string, string>, string][])
  test(`heartbeat: ${name}; one deferred write with manifest version and ISO seconds`, async ($, on) => {
    const seen = world(on, CONFIG_FILE, { env })
    await $.session.start(START)
    await seen.clock.advance(0)
    const writes = heartbeats(seen)
    // Windows resolves an absolute POSIX HOME against its current drive; USERPROFILE stays exact.
    expect(home.startsWith('/') ? writes.map(p => p.replace(/^[A-Za-z]:/, '')) : writes)
      .toEqual([`${home}/.claude/revxl/heartbeat/editor-superengine/session-1.json`])
    expect(JSON.parse(seen.writeTexts[seen.writes.findIndex(p => p.replace(/\\/g, '/').includes('/heartbeat/'))]!)).toEqual({ v: 1, plugin: PLUGIN, version: '0.1.0', pane_command: '/editor',
      session_id: 'session-1', ts: '2026-11-04T12:00:00Z' })
  })

for (const failure of ['id', 'env', 'version', 'write', 'no home'] as const)
  test(`heartbeat: ${failure} failure is silently skipped`, async ($, on) => {
    const seen = world(on, CONFIG_FILE, failure === 'no home' ? { env: {} } : { failHeartbeat: failure })
    await $.session.start(START)
    await seen.clock.advance(0)
    expect(heartbeats(seen)).toHaveLength(failure === 'write' ? 1 : 0)
    expect(seen.logs).toEqual([])
    expect(seen.toasts).toEqual([])
  })

for (const s of SENDS)
  test(`toast and ack: ${s.board}, next tick deduplicates; a new mtime reopens and toasts again`, async ($, on) => {
    const tree = { ...CONFIG_FILE, ...reel('send-reel', { [s.file]: { at: NOW + 1, size: 10 } }) }
    const seen = world(on, tree)
    on('tool.call', { tool: 'Read' }, () => ({ result: {} }))
    await $.session.start({ ...START, surface: null, isInteractive: false })
    await $.turn.complete(turn())
    expect(seen.toasts).toHaveLength(1)
    await seen.clock.advance(3000)
    expect(seen.toasts).toHaveLength(1)
    await $.tool.call({ tool: 'Read', file_path: `${ROOT}/videos/send-reel/${s.file}` })
    expect(seen.store.get('editorAcked')).toEqual({ [`send-reel/${s.file}`]: NOW + 1 })
    Object.assign(tree, reel('send-reel', { [s.file]: { at: NOW + 2, size: 10 } }))
    await Promise.all([$.turn.complete(turn()), seen.clock.advance(3000)])
    expect(seen.toasts).toHaveLength(2)
    await $.prompt.submit({ text: 'hi' })
    expect(seen.submits.at(-1).context.join('\n')).toContain(`Go ahead with my ${BOARD_NAME[s.board]} Send for send-reel`)
    expect(seen.asks).toEqual([])
  })

test('toast polling: restart cancels the previous timer; a persisted toast key stays deduplicated', async ($, on) => {
  const seen = world(on, SENT)
  seen.store.set('editorBaseline', { [KEY]: BASELINE })
  seen.store.set('editorToasted', [`r5/sound-selection.json@${NOW - DAY / 2}`])
  await $.session.start(START)
  await $.session.start(START)
  seen.lists.length = 0
  await seen.clock.advance(3000)
  expect(seen.lists.filter(p => p === 'videos')).toHaveLength(1)
  expect(seen.toasts).toEqual([])
})

test('ack: Windows separators and case use the canonical reel key and preserve existing acks', async ($, on) => {
  const seen = world(on, SENT)
  seen.store.set('editorAcked', { 'other/grade-selection.json': 10 })
  on('tool.call', { tool: 'Read' }, () => ({ result: {} }))
  await $.tool.call({ tool: 'Read', file_path: `${ROOT}/videos/r5/sound-selection.json`.toUpperCase().replace(/\//g, '\\') })
  expect(seen.store.get('editorAcked')).toEqual({ 'other/grade-selection.json': 10, 'r5/sound-selection.json': NOW - DAY / 2 })
})

test('ack: concurrent Reads preserve both acknowledgements on every host', async ($, on) => {
  const tree = { ...SENT, ...reel('r5', { 'grade-selection.json': f(1) }) }
  const seen = world(on, tree)
  on('tool.call', { tool: 'Read' }, () => ({ result: {} }))
  await Promise.all(['sound', 'grade'].map(board => $.tool.call({ tool: 'Read', file_path: `${ROOT}/videos/r5/${board}-selection.json` })))
  expect(seen.store.get('editorAcked')).toEqual({ 'r5/sound-selection.json': NOW - DAY / 2, 'r5/grade-selection.json': NOW - DAY })
})

for (const [name, path, agentId, denied] of [
  ['subagent', `${ROOT}/videos/r5/sound-selection.json`, 'agent-1', false],
  ['denied Read', `${ROOT}/videos/r5/sound-selection.json`, undefined, true],
  ['nested file', `${ROOT}/videos/r5/sound/sound-selection.json`, undefined, false],
  ['other workspace', 'D:/other/videos/r5/sound-selection.json', undefined, false],
  ['sibling videos prefix', `${ROOT}/videos-other/r5/sound-selection.json`, undefined, false],
  ['unknown Send', `${ROOT}/videos/r5/selection.json`, undefined, false],
  ['missing Send', `${ROOT}/videos/r5/grade-selection.json`, undefined, false],
] as const)
  test(`ack: ${name} does not acknowledge anything`, async ($, on) => {
    const seen = world(on, SENT)
    on('tool.call', { tool: 'Read' }, () => denied ? { deny: 'refused' } : { result: {} })
    await $.tool.call({ tool: 'Read', file_path: path, ...(agentId ? { agentId } : {}) } as any).catch(() => {})
    expect(seen.store.has('editorAcked')).toBe(false)
  })

test('ack: a consumer script in the shell marks a Send for the main chat, never for a helper (subagent)', async ($, on) => {
  const seen = world(on, SENT)
  on('tool.call', { tool: 'Bash' }, () => ({ result: {} }))
  const command = 'python -I x/bake.py --reel videos/r5'
  await $.tool.call({ tool: 'Bash', command, agentId: 'agent-1' } as any)
  expect(seen.store.has('editorAcked')).toBe(false)
  await $.tool.call({ tool: 'Bash', command } as any)
  expect(Object.keys(seen.store.get('editorAcked') as object)).toEqual(['r5/sound-selection.json'])
})

test('ack: custom videos folder', async ($, on) => {
  const tree = { 'editor/editor.config.json': { text: '{"paths":{"videos":"media/reels"}}' },
    ...reel('custom', { 'grade-selection.json': f(1) }, 'media/reels') }
  const seen = world(on, tree)
  on('tool.call', { tool: 'Read' }, () => ({ result: { content: 'read successfully' } }))
  await $.tool.call({ tool: 'Read', file_path: `${ROOT}/media/reels/custom/grade-selection.json` })
  expect(seen.store.get('editorAcked')).toEqual({ 'custom/grade-selection.json': NOW - DAY })
})

test('ack: failed bookkeeping preserves the Read result', async ($, on) => {
  const seen = world(on, SENT, { refuseAck: true })
  on('tool.call', { tool: 'Read' }, () => ({ result: { content: 'read successfully' } }))
  expect(await $.tool.call({ tool: 'Read', file_path: `${ROOT}/videos/r5/sound-selection.json` })).toEqual({ result: { content: 'read successfully' } })
  expect(seen.store.has('editorAcked')).toBe(false)
})

test('the baseline keeps other workspaces and is set per workspace', async ($, on) => {
  const seen = world(on, walk(5))
  seen.store.set('editorBaseline', { 'd:/other': 5 })
  await $.session.start(START)
  expect(seen.store.get('editorBaseline')).toEqual({ 'd:/other': 5, [KEY]: NOW })
})

// ---- autostart
const opened = (seen: any) => seen.opens.map((x: any) => [x.id, x.title, x.focus])
test('autostart: an editor workspace opens the pane unfocused at session start, once per module life', async ($, on) => {
  const seen = world(on, walk(5))
  await $.session.start(START)
  await $.session.start(START)
  expect(opened(seen)).toEqual([['ed-cockpit', 'Editor Cockpit', undefined]])
})

test('autostart: Claude Code Desktop (isInteractive false, surface null) still opens', async ($, on) => {
  const seen = world(on, walk(5))
  await $.session.start({ cwd: ROOT, surface: null, isInteractive: false } as any)
  expect(opened(seen)).toEqual([['ed-cockpit', 'Editor Cockpit', undefined]])
})

for (const [name, tree, off] of [['no editor config', reel('r1', WALK[1]![1]), undefined], ['switched off here', walk(5), [KEY]]] as const)
  test(`autostart: stays shut with ${name}`, async ($, on) => {
    const seen = world(on, tree)
    if (off) seen.store.set('autostartOff', off)
    await $.session.start(START)
    expect(seen.opens).toEqual([])
  })

test('autostart: a refused open is only logged', async ($, on) => {
  const seen = world(on, walk(5), { open: 'refused' })
  await $.session.start(START)
  expect(seen.logs.some(l => l.text.startsWith('editor-superengine: autostart:') && l.to === 'debug')).toBe(true)
})

test('the footer toggle saves this folder to autostartOff and takes it out again; a session there then stays shut', async ($, on) => {
  const seen = world(on, walk(5))
  seen.store.set('autostartOff', ['d:/elsewhere'])
  const ui = await mount($, 'terminal')
  await ui.press({ key: 'more' })
  expect((await ui.find({ key: 'autostart' }))?.props.label).toBe(TOGGLE.off)
  await ui.press({ key: 'autostart' })
  expect(seen.store.get('autostartOff')).toEqual(['d:/elsewhere', KEY])
  expect((await ui.find({ key: 'autostart' }))?.props.label).toBe(TOGGLE.on)
  await $.session.start(START)
  expect(seen.opens).toEqual([])
  await ui.press({ key: 'autostart' })
  expect(seen.store.get('autostartOff')).toEqual(['d:/elsewhere'])
  expect((await ui.find({ key: 'autostart' }))?.props.label).toBe(TOGGLE.off)
  expect(seen.submits).toEqual([])
})

test('the footer toggle is hidden where autostart never fires (no config), unless already switched off', async ($, on) => {
  const seen = world(on, reel('r1', WALK[1]![1]))
  const ui = await mount($, 'terminal')
  await ui.press({ key: 'more' })
  expect(await ui.find({ key: 'autostart' })).toBeUndefined()
  seen.store.set('autostartOff', [KEY])
  await ui.redraw()
  expect((await ui.find({ key: 'autostart' }))?.props.label).toBe(TOGGLE.on)
})

// ---- the master's ffprobe
const R7_MASTER = `${ROOT}/videos/r7/renders/r7 Master - 11.03.26.mp4`
const ARGV = [FFPROBE, '-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', R7_MASTER]

test('ffprobe: run on a refresh only, once per path and mtime, with the exact argv; never on a draw', async ($, on) => {
  const tree: Tree = { ...walk(7), ...PLATFORM }
  const seen = world(on, tree)
  const ui = await mount($, 'desktop')   // a draw before any refresh: no run, the master counts by existence
  expect(seen.runs).toEqual([])
  expect((await ui.find({ key: 'main' }))?.props.label).toBe('Write my caption')
  await $.session.start(START)
  expect(seen.runs).toEqual([ARGV])
  await $.turn.complete(turn())
  await $.command.run(typed('editor'))
  await ui.redraw()
  await band($, 'desktop')
  expect(seen.runs).toHaveLength(1)
  tree['videos/r7/renders/r7 Master - 11.03.26.mp4'] = f(0.5)   // re-rendered
  await $.turn.complete(turn())
  expect(seen.runs).toHaveLength(2)
})

const PROBES: [string, Opts['probe'], Tree, string][] = [
  ['a video stream', () => ({ exitCode: 0, stdout: 'video\n' }), PLATFORM, 'Your turn: post (r7)'],
  ['no video stream', () => ({ exitCode: 0, stdout: '' }), PLATFORM, 'Your turn: render the master (r7)'],
  ['an ffprobe error', () => ({ exitCode: 1, stdout: '' }), PLATFORM, 'Your turn: post (r7)'],
  ['ffprobe will not start', () => 'refuse', PLATFORM, 'Your turn: post (r7)'],
  ['no .platform.json', () => ({ exitCode: 0, stdout: '' }), {}, 'Your turn: post (r7)'],
  ['no ffprobe in .platform.json', () => ({ exitCode: 0, stdout: '' }), { 'editor/.platform.json': { text: '{"tools":{"ffprobe":null}}' } }, 'Your turn: post (r7)'],
]
for (const [name, probe, extra, line] of PROBES)
  test(`ffprobe, ${name}: "${line}"`, async ($, on) => {
    const seen = world(on, { ...walk(7), ...extra }, { probe })
    await $.session.start(START)
    expect(seen.runs).toHaveLength(Object.keys(extra).length && name !== 'no ffprobe in .platform.json' ? 1 : 0)
    const ui = await mount($, 'terminal')
    expect((await ui.find({ key: 'main' }))?.props.label).toBe(line.includes('master') ? 'Go: make my final video' : 'Write my caption')
  })

test('REEL-018 shape: its ruled-name master is probed; mastered and .mov files are not', async ($, on) => {
  const seen = world(on, { ...CONFIG_FILE, ...REEL_018, ...PLATFORM })
  await $.session.start(START)
  expect(seen.runs.map(r => r.at(-1))).toEqual([`${ROOT}/videos/reel-018/renders/REEL-018 Master - 10.07.26.mp4`])
})

// ---- the mtime cache
test('voice-only reel: no sketches advances to Sound, and the final mix advances to Master', async ($, on) => {
  const tree = walk(4)
  delete tree['videos/r4/sketches.state.json']
  // Voice only: the sent Beat Map completes Look; motion_review.py none explicitly completes Motion (F1).
  Object.assign(tree, reel('r4', {
    'beat-map.state.json': json(2, { sent_at: '2026-11-02T10:00:00Z', beats: [{ id: 'b_001', scene: null }] }),
    'motion-review-selection.json': json(1.5, { none: true, sections: [], sent_at: '2026-11-03T00:00:00Z' }),
  }))
  const seen = world(on, tree)
  await $.session.start(START)
  const ui = await mount($, 'terminal')
  expect((await ui.find({ key: 'board' }))?.props.label).toBe('Open Sound')
  Object.assign(tree, reel('r4', { 'sound/final.mp4': f(0.5) }))
  await ui.redraw()
  expect(seen.lists).toContain('videos/r4/sound')
  expect((await ui.find({ key: 'main' }))?.props.label).toBe('Go: make my final video')
})

test('an unreadable sketches file keeps Look open', async ($, on) => {
  const tree = { ...walk(4), ...reel('r4', { 'sketches.state.json': f(1, { busy: true }) }) }
  world(on, tree)
  await $.session.start(START)
  const ui = await mount($, 'terminal')
  expect((await ui.find({ key: 'hero' }))?.text).toContain('Your opening looks are ready')
})

test('a newer Tweak Send keeps Ear pass current until its EDL is applied', async ($, on) => {
  const tree = { ...walk(3), ...reel('r3', { 'tweak-selection.json': f(1), 'work/cuts.json': f(2) }) }
  world(on, tree)
  await $.session.start(START)
  const ui = await mount($, 'terminal')
  expect((await ui.find({ key: 'board' }))?.props.label).toBe('Open Listen')
  Object.assign(tree, reel('r3', { 'work/edl.json': f(1) }))
  await ui.redraw()
  expect((await ui.find({ key: 'hero' }))?.text).toContain('Choose your pictures')
})

test('a state JSON is read once while its mtime holds, and again once it changes; a failed read is not kept', async ($, on) => {
  const path = 'videos/r4/beat-map.state.json'
  const tree: Tree = { ...walk(4) }
  const seen = world(on, tree)
  const ui = await mount($, 'terminal')
  await ui.redraw()
  expect(seen.reads.filter(p => p === path)).toHaveLength(1)
  tree[path] = { ...json(0.5, { sent_at: 'again' }), busy: true }
  await ui.redraw()
  expect((await ui.find({ key: 'hero' }))?.text).toContain('Choose your pictures')   // refused: not done this draw
  delete tree[path]!.busy
  await ui.redraw()
  expect(seen.reads.filter(p => p === path)).toHaveLength(3)
  expect((await ui.find({ key: 'hero' }))?.text).toContain('Your opening looks are ready')
})

// ---- the side panel, "Quick check": whose turn, the step's preview, one Go, everything else under More options.
// The tools sit under the workspace only so the test's disk can see them.
const TOOLS: Tree = { 'editor/.platform.json': { at: NOW - 30 * DAY,
    text: JSON.stringify({ state_folder: `${ROOT}/state`, tools: { ffmpeg: `${ROOT}/tools/ffmpeg.exe` } }) },
  'tools/ffmpeg.exe': f(30), 'tools/ffplay.exe': f(30), 'state/venv/Scripts/python.exe': f(30) }
const shown = async (ui: any) => (await ui.find({ key: 'cockpit' }))?.children.map((c: any) => c.key ?? c.props?.key)
const textOf = async (ui: any, key: string) => (await ui.find({ key }))?.text ?? ''
const labelOf = async (ui: any, key: string) => (await ui.find({ key }))?.props.label
const slashed = (a: string[]) => a.map(x => x.replace(/\\/g, '/'))
const LISTEN: Tree = { ...walk(2), ...reel('r2', { 'work/renders/master-100x.mp4': f(1), 'work/renders/master-115x.partial.mp4': f(0.1) }) }

for (const surface of SURFACES)
  test(`${surface} panel, your turn: status, step, Play and Stop, one Go, Change something, Open the step, More options`, async ($, on) => {
    const seen = world(on, { ...LISTEN, ...TOOLS })
    const ui = await mount($, surface)
    expect(await shown(ui)).toEqual(['status', 'hero', 'preview', 'main-act', 'change-act', 'open-act', 'more-act'])
    expect(await textOf(ui, 'status')).toContain('Your turn')
    expect(await textOf(ui, 'status')).toContain('r2')
    if (surface === 'terminal') expect(await textOf(ui, 'hero')).toContain('STEP 3 OF 7 · LISTEN')
    expect((await ui.find({ key: 'main' }))?.props).toMatchObject({ label: 'Go: it sounds right', variant: 'primary' })
    expect(await labelOf(ui, 'play')).toBe('▶ Play the cut')
    expect(await labelOf(ui, 'board')).toBe('Open Listen')
    expect(seen.submits).toEqual([])   // nothing goes to the chat by itself
    await ui.press({ key: 'play' })
    expect(seen.spawns.map(slashed)).toEqual([[`${ROOT}/tools/ffplay.exe`, '-nodisp', '-autoexit', '-nostats', '-loglevel', 'error', `${ROOT}/videos/r2/work/renders/master-100x.mp4`]])
    await ui.press({ key: 'stop' })
    expect(seen.submits).toEqual([])
    await ui.press({ key: 'main' })
    await ui.press({ key: 'board' })
    expect(sent(seen)).toEqual([{ text: 'The cut for r2 sounds right. Go ahead.', asUser: true }, { text: 'Open my Tweak Board for r2', asUser: true }])
    await ui.input({ key: 'change', text: 'music quieter' })
    expect(sent(seen).at(-1)).toEqual({ text: 'For r2, at the Listen step, please change this: music quieter', asUser: true })
  })

test("panel: without the editor's player, Play uses the Mac's afplay", async ($, on) => {
  const seen = world(on, LISTEN)
  const ui = await mount($, 'terminal')
  await ui.press({ key: 'play' })
  expect(seen.spawns.map(a => a[0])).toEqual(['afplay'])
})

// What is really next: [screen, the reel before anything is made, the file that says it is made, the step's name, the
// words before (Go), the board's message].
const MADE: [string, Tree, string, string, string, string][] = [
  ['the Cut Board', walk(1), 'videos/r1/cut-board.config.json', 'Cut', 'Go: make my cut', 'Open my Cut Board for r1'],
  ['the pictures', walk(3), 'videos/r3/beat-map.config.json', "What's on screen", 'Go: choose my pictures', "Open What's on screen for r3"],
  ['the Sound Board', walk(5), 'videos/r5/config.json', 'Sound', 'Go: add my sound', 'Open my Sound Board for r5'],
]
for (const [what, before, made, step, go, open] of MADE)
  test(`panel, ${what}: Go asks Claude to make it; once made, the main button opens it and no Go is offered`, async ($, on) => {
    const tree: Tree = { ...before }
    const seen = world(on, tree)
    const ui = await mount($, 'terminal')
    expect(await labelOf(ui, 'main')).toBe(go)
    expect(await labelOf(ui, 'board')).toBe(`Open ${step}`)
    tree[made] = f(0.5)
    await ui.redraw()
    expect(await labelOf(ui, 'main')).toBe(`Open ${step}`)
    expect(await ui.find({ key: 'board' })).toBeUndefined()
    expect((await ui.findAll({ type: 'Button' })).map((b: any) => b.props.label).filter((l: string) => /^Go/.test(l))).toEqual([])
    expect(await textOf(ui, 'hero')).toMatch(/ready/)
    await ui.press({ key: 'main' })
    expect(sent(seen)).toEqual([{ text: open, asUser: true }])
  })

test('panel, graphics made: the main button opens What\'s on screen to watch them', async ($, on) => {
  const tree: Tree = { ...walk(4), ...reel('r4', { 'sketches.state.json': json(2, { locked_at: 'x' }), 'motion/review/review.json': json(1, { cards: [] }) }) }
  const seen = world(on, tree)
  const ui = await mount($, 'terminal')
  expect(await labelOf(ui, 'main')).toBe("Open What's on screen")
  expect(await textOf(ui, 'hero')).toContain('Your graphics are ready')
  await ui.press({ key: 'main' })
  expect(sent(seen)).toEqual([{ text: 'Open my Motion review for r4', asUser: true }])
})

test('panel, the Sound step: with no version with the sound it says so and never offers the plain cut', async ($, on) => {
  world(on, { ...walk(5), ...reel('r5', { 'work/renders/master-100x.mp4': f(1), 'renders/r5 Preview 720p - 11.03.26.mp4': f(1) }) })
  const ui = await mount($, 'terminal')
  for (const key of ['play', 'look']) expect(await ui.find({ key })).toBeUndefined()
  expect(await textOf(ui, 'hero')).toContain('No version with your sound yet.')
})

test('panel, a Sound Send waiting: the draft mix is what plays', async ($, on) => {
  const seen = world(on, { ...walk(6), ...reel('r6', { 'work/renders/master-100x.mp4': f(1), 'sound/final.mp4': f(0.6), 'sound-selection.json': f(0.5) }), ...TOOLS })
  seen.store.set('editorBaseline', { [KEY]: BASELINE })
  const ui = await mount($, 'terminal')
  expect(await labelOf(ui, 'main')).toBe('Go: use my Send')
  expect(await labelOf(ui, 'play')).toBe('▶ Play with your sound')
  await ui.press({ key: 'play' })
  expect(slashed(seen.spawns[0]!).at(-1)).toBe(`${ROOT}/videos/r6/sound/final.mp4`)
})

test("panel, Finish: the newer of the preview and the mix, in the computer's player or the panel", async ($, on) => {
  const tree: Tree = { ...walk(6), ...reel('r6', { 'renders/r6 Preview 720p - 11.03.26.mp4': f(0.5), 'sound/final.mp4': f(1) }) }
  const seen = world(on, tree)
  const ui = await mount($, 'terminal')
  expect(await labelOf(ui, 'main')).toBe('Go: make my final video')
  await ui.press({ key: 'look' })
  expect(slashed(seen.runs.at(-1)!)).toEqual(['explorer.exe', `${ROOT}/videos/r6/renders/r6 Preview 720p - 11.03.26.mp4`])
  tree['videos/r6/sound/final.mp4'] = f(0.1)
  await ui.redraw()
  expect(await labelOf(ui, 'play')).toBe('▶ Play with your sound')
})

test('panel, a final video: Write my caption is the main button; This one is posted sits under More options and writes the hub\'s marker', async ($, on) => {
  const tree: Tree = { ...walk(7) }
  const seen = world(on, tree)
  const ui = await mount($, 'terminal')
  expect(await labelOf(ui, 'main')).toBe('Write my caption')
  expect(await ui.find({ key: 'posted' })).toBeUndefined()
  await ui.press({ key: 'more' })
  expect(await labelOf(ui, 'posted')).toBe('This one is posted')
  await ui.press({ key: 'posted' })
  expect(seen.writes.map(p => p.replace(/\\/g, '/'))).toEqual([`${ROOT}/videos/r7/reel-done.json`])
  expect(JSON.parse(seen.writeTexts[0]!)).toEqual({ done: true, date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), link: '', note: '' })
  tree['videos/r7/reel-done.json'] = json(0, { done: true })
  await ui.redraw()
  expect(await textOf(ui, 'status')).toContain('Done')
  expect(await labelOf(ui, 'posted')).toBe('Reopen this reel')
  await ui.press({ key: 'posted' })
  expect(JSON.parse(seen.writeTexts[1]!)).toEqual({ done: false })
  expect(seen.submits).toEqual([])
})

test('panel, a screen made from an older cut: the hub\'s own check says so, Go asks for a fresh one, and opening it says older', async ($, on) => {
  const tree: Tree = { ...walk(5), ...reel('r5', { 'work/cuts.json': f(3), 'config.json': f(2) }), ...TOOLS }
  const seen = world(on, tree, { probe: argv => ({ exitCode: 0, stdout: argv.includes('-c') ? '["sound-board"]\n' : 'video\n' }) })
  const ui = await mount($, 'terminal')
  expect(await textOf(ui, 'hero')).toContain('Your cut changed')
  expect(await textOf(ui, 'hero')).toContain('older cut')
  expect(await labelOf(ui, 'main')).toBe('Go: update it for the new cut')
  expect(await labelOf(ui, 'board')).toBe('Open Sound (older cut)')
  await ui.press({ key: 'main' })
  expect(sent(seen)).toEqual([{ text: 'rebuild the Sound Board for the new cut of r5', asUser: true }])
  await ui.press({ key: 'more' })
  expect(await labelOf(ui, 'board-sound')).toBe('Sound ● (older cut)')
  expect(await labelOf(await band($, 'terminal'), 'band-board')).toBe('Open Sound (older cut)')
  const checks = seen.runs.filter(a => a.includes('-c'))
  expect(checks).toHaveLength(1)   // once per version of the files, however often it redraws
  expect(slashed(checks[0]!)[0]).toBe(`${ROOT}/state/venv/Scripts/python.exe`)
  expect(checks[0]!.join(' ')).toContain('hub_rows.stale_boards')
})

test('panel, no preview yet: no Play row; More options holds every control the old pane had', async ($, on) => {
  const seen = world(on, walk(5))
  const ui = await mount($, 'terminal')
  expect(await ui.find({ key: 'preview' })).toBeUndefined()
  for (const key of ['hub', 'switch', 'progress', 'boards', 'autostart']) expect(await ui.find({ key })).toBeUndefined()
  await ui.press({ key: 'more' })
  expect(await shown(ui)).toEqual(['status', 'hero', 'main-act', 'change-act', 'open-act', 'more-act', 'quick', 'progress', 'boards', 'autostart-act'])
  for (const key of ['hub', 'next', 'switch', 'autostart', ...BOARDS.map(b => `board-${b}`)]) expect(await ui.find({ key })).toBeDefined()
  await ui.press({ key: 'more' })
  expect(await ui.find({ key: 'boards' })).toBeUndefined()
  expect(seen.submits).toEqual([])
})

test("desktop panel: the step's small print wraps inside the card instead of running off it", async ($, on) => {
  world(on, { ...walk(3), ...reel('r3', { 'beat-map.config.json': f(1) }) })
  const ui = await mount($, 'desktop')
  const source = String((await ui.find({ type: 'Svg' }))?.props.source)
  const lines = [...source.matchAll(/font-size="12"[^>]*>([^<]*)</g)].map(m => m[1]!)
  expect(lines.length).toBeGreaterThan(1)
  expect(lines.every(l => l.length <= 60)).toBe(true)   // &#8217; counts as one mark, not five
  expect(lines.join(' ')).toContain('then press Send.')
})

test('the step dots sit on their own dark card, so their words read in a light theme too', async ($, on) => {
  world(on, walk(5))
  const ui = await mount($, 'desktop')
  await ui.press({ key: 'more' })
  const step = String((await ui.findAll({ type: 'Svg' }))[1]!.props.source)
  expect(step).toMatch(/^<svg[^>]*><rect [^>]*fill="#111113"/)
})

// Claude is working: only the reel's working note, or a reply this panel's Go (or a Send) started.
const reply = async ($: any, text: string) => $.turn.start({ text, turnId: 't' } as any)

test('panel, working: not from a chat of the user\'s own; from a reply Go started; back when it ends', async ($, on) => {
  const seen = world(on, walk(5))
  const ui = await mount($, 'terminal')
  await reply($, 'what is the weather')
  await ui.redraw()
  expect(await textOf(ui, 'status')).toContain('Your turn')
  await $.turn.complete(turn())
  await ui.press({ key: 'main' })
  await reply($, seen.submits.at(-1).text)
  await seen.clock.advance(70_000)
  await ui.redraw()
  expect(await textOf(ui, 'status')).toContain('Claude is working')
  expect(await textOf(ui, 'sofar')).toContain('1 min 10 s so far')
  expect(await ui.find({ key: 'main' })).toBeUndefined()
  expect((await (await band($, 'terminal')).find({ key: 'ed-band' }))?.text).toContain('Claude is working')
  await $.turn.complete(turn())
  await ui.redraw()
  expect(await textOf(ui, 'status')).toContain('Your turn')
  expect(await ui.find({ key: 'sofar' })).toBeUndefined()
})

test("panel, working: the word go on a waiting Send counts; go with no Send does not", async ($, on) => {
  const seen = world(on, SENT)
  const ui = await mount($, 'terminal')
  await reply($, 'go')   // no baseline: nothing is waiting
  await ui.redraw()
  expect(await textOf(ui, 'status')).toContain('Your turn')
  seen.store.set('editorBaseline', { [KEY]: BASELINE })
  await $.turn.complete(turn({ reason: 'abort' }))
  await reply($, 'go')
  await ui.redraw()
  expect(await textOf(ui, 'status')).toContain('Claude is working')
})

test("panel, working: the reel's working note says what is being made and since when", async ($, on) => {
  world(on, { ...walk(5), ...reel('r5', { 'working.json': json(0, { what: 'Making your preview', started: NOW - 40_000, beat: NOW }) }) })
  const ui = await mount($, 'terminal')
  expect(await textOf(ui, 'status')).toContain('Claude is working')
  expect(await textOf(ui, 'hero')).toContain('Making your preview')
  expect(await textOf(ui, 'sofar')).toContain('40 s so far')
})

test("panel, working belongs to the reel Go was pressed on: the other reel keeps its own turn", async ($, on) => {
  const tree: Tree = { ...walk(5), ...reel('other', { 'raw/take1.mp4': f(3) }) }
  let pick = 'other'
  const seen = world(on, tree, { pick: () => pick })
  const ui = await mount($, 'terminal')
  expect(await textOf(ui, 'status')).toContain('r5')
  await ui.press({ key: 'main' })
  await reply($, seen.submits.at(-1).text)
  await ui.press({ key: 'more' })
  await ui.press({ key: 'switch' })
  expect(await textOf(ui, 'status')).toContain('Your turnother')
  expect(await ui.find({ key: 'sofar' })).toBeUndefined()
  expect(await ui.find({ key: 'main' })).toBeDefined()
  expect((await (await band($, 'terminal')).find({ key: 'ed-band' }))?.text).not.toContain('Claude is working')
  pick = 'r5'
  await ui.press({ key: 'switch' })
  expect(await textOf(ui, 'status')).toContain('Claude is working')
})

test("panel, a Send made from an older cut: no go for it, the fresh screen is asked for instead", async ($, on) => {
  const tree: Tree = { ...walk(6), ...reel('r6', { 'work/cuts.json': f(3), 'config.json': f(2), 'sound-selection.json': f(0.5) }), ...TOOLS }
  const seen = world(on, tree, { probe: argv => ({ exitCode: 0, stdout: argv.includes('-c') ? '["sound-board"]\n' : 'video\n' }) })
  seen.store.set('editorBaseline', { [KEY]: BASELINE })
  const ui = await mount($, 'terminal')
  expect(await textOf(ui, 'hero')).toContain('Your cut changed')
  expect(await labelOf(ui, 'main')).toBe('Go: update it for the new cut')
  await ui.press({ key: 'main' })
  expect(sent(seen)).toEqual([{ text: 'rebuild the Sound Board for the new cut of r6', asUser: true }])
})

test("panel, a typed go that names a reel belongs to that reel, not to the newest Send", async ($, on) => {
  const tree: Tree = { ...CONFIG_FILE,
    ...reel('Pricing', { 'raw/a.mp4': f(2), 'work/cuts.json': f(2), 'cut-selection.json': f(0.2) }),
    ...reel('Pricing v2', { 'raw/a.mp4': f(1), 'work/cuts.json': f(1), 'tweak-selection.json': f(0.1) }) }
  let pick = 'Pricing'
  const seen = world(on, tree, { pick: () => pick })
  seen.store.set('editorBaseline', { [KEY]: BASELINE })
  const ui = await mount($, 'terminal')
  await ui.press({ key: 'more' })
  const show = async (name: string) => { pick = name; await ui.press({ key: 'switch' }); return textOf(ui, 'status') }
  await reply($, 'Go ahead with my Cut Board Send for Pricing')
  expect(await show('Pricing')).toContain('Claude is working')
  expect(await show('Pricing v2')).toContain('Your turn')
  await $.turn.complete(turn())
  await reply($, 'go ahead for Pricing v2 please')
  expect(await show('Pricing v2')).toContain('Claude is working')
  expect(await show('Pricing')).toContain('Your turn')
  await $.turn.complete(turn())
  // a go for a reel with nothing waiting starts nothing on any other reel
  tree['videos/Old one/raw/a.mp4'] = f(1)
  await reply($, 'go ahead with my Sound Board Send for Old one')
  for (const name of ['Pricing', 'Pricing v2']) expect(await show(name)).toContain('Your turn')
})

test('panel, an older reel picked on purpose claims no turn and offers no go; it can still be opened or marked posted', async ($, on) => {
  const tree: Tree = { ...CONFIG_FILE, ...reel('fresh', { 'raw/a.mp4': f(1) }),
    ...reel('resting', { 'raw/a.mp4': f(30), 'work/cuts.json': f(30), 'tweak-selection.json': f(20) }) }
  const seen = world(on, tree, { pick: () => 'resting' })
  seen.store.set('editorBaseline', { [KEY]: NOW - 60 * DAY })
  const ui = await mount($, 'terminal')
  await ui.press({ key: 'more' })
  await ui.press({ key: 'switch' })
  const status = await textOf(ui, 'status')
  expect(status).toContain('resting')
  for (const word of ['Your turn', 'Claude is working', 'Done']) expect(status).not.toContain(word)
  expect(await textOf(ui, 'hero')).toContain('OLDER REEL')
  expect((await ui.findAll({ type: 'Button' })).map((b: any) => b.props.label).filter((l: string) => /^Go/.test(l))).toEqual([])
  for (const key of ['main', 'change']) expect(await ui.find({ key })).toBeUndefined()
  expect(await ui.find({ key: 'board' })).toBeDefined()
  expect(await labelOf(ui, 'posted')).toBe('This one is posted')
  expect(await (await band($, 'terminal')).find({ key: 'ed-band' })).toBeUndefined()
  await seen.clock.advance(3000)
  expect(seen.toasts).toEqual([])
  expect(seen.submits).toEqual([])
})

test('panel, never "working" while Claude is asking the user something', async ($, on) => {
  world(on, { ...walk(5), ...reel('r5', { 'working.json': json(0, { what: 'Making your preview', started: NOW - 40_000, beat: NOW }) }) })
  const ui = await mount($, 'terminal')
  await $.session.state({ status: 'waiting', waitingFor: 'input needed' } as any)
  await ui.redraw()
  expect(await textOf(ui, 'status')).toContain('Your turn')
  expect(await textOf(ui, 'hero')).toContain('Claude has a question')
  expect(await ui.find({ key: 'sofar' })).toBeUndefined()
  await $.session.state({ status: 'busy' } as any)
  await ui.redraw()
  expect(await textOf(ui, 'status')).toContain('Claude is working')
})

test('panel, Done: Start a reel, Write my caption, Watch it, and the other reels', async ($, on) => {
  const tree: Tree = { ...walk(7), ...reel('r7', { 'reel-done.json': json(0.5, { done: true }) }) }
  const seen = world(on, tree)
  const ui = await mount($, 'terminal')
  expect(await textOf(ui, 'status')).toContain('Done')
  expect(await labelOf(ui, 'main')).toBe('Start a reel')
  await ui.press({ key: 'caption' })
  expect(sent(seen)).toEqual([{ text: 'Write the post caption for r7', asUser: true }])
  await ui.press({ key: 'look' })
  expect(slashed(seen.runs.at(-1)!)).toEqual(['explorer.exe', `${ROOT}/videos/r7/renders/r7 Master - 11.03.26.mp4`])
})

test('panel, a Send waiting: Go names it and nothing is sent until the press', async ($, on) => {
  const seen = world(on, SENT)
  seen.store.set('editorBaseline', { [KEY]: BASELINE })
  const ui = await mount($, 'terminal')
  expect(await textOf(ui, 'status')).toContain('Your turn')
  expect(await labelOf(ui, 'main')).toBe('Go: use my Send')
  expect(seen.submits).toEqual([])
})

test('panel: a new preview file redraws it by itself, with no reply from Claude', async ($, on) => {
  const tree: Tree = { ...walk(5) }
  const seen = world(on, tree)
  await $.session.start(START)
  await seen.clock.advance(3100)
  const before = seen.redraws
  await seen.clock.advance(3100)
  expect(seen.redraws).toBe(before)
  Object.assign(tree, reel('r5', { 'config.json': f(0) }))
  await seen.clock.advance(3100)
  expect(seen.redraws).toBeGreaterThan(before)
})
