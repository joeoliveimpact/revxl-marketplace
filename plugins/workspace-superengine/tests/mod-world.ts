// The world beneath the workspace-superengine mod in its engine tests: files in memory, a fake child process, a mock
// clock, no network and no real fs. Paths are compared with forward slashes. Shared by mod.test.ts and mod-looks.test.ts.
import { mock } from 'claude-code/testing'

export const T0 = Date.UTC(2026, 11, 11, 12)
export const HOME = 'C:/Users/pat'
export const ROOT = 'C:/ws'
export const LOCAL = 'C:/Users/pat/AppData/Local'
export const SID = 'a1b2c3d4-0000-4000-8000-000000000001'
export const SID2 = 'e5f6a7b8-0000-4000-8000-000000000002'
export const MD = `${HOME}/.claude/workspace-superengine/mod`
export const CLI = 'C:/fz/cli/fewzhun.mjs'
export const CLI_JSON = `${LOCAL}/revxl/fewzhun-superengine/cli.json`
export const WSKEY = 'c__ws-e8ff260f'
export const PLUGIN = 'workspace-superengine'
export const BAND = { hasSurvey: false, isWorking: false, maxRows: 12, bodyColumns: 80, scroll: { offset: 0, bodyRows: 12 }, view: {} }
export const PANE = { title: 'Workspace', isFocused: true, bodyColumns: 48, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} }
export const SURFACES = ['desktop', 'terminal', 'mobile'] as const
export type Surface = (typeof SURFACES)[number]

export type Run = { exitCode: number; stdout: string; stderr: string } | 'reject'
export type Opts = {
  /** What `$.session.version()` answers; the gate is 2.1.341. */
  version?: string
  /** plugin.json's name. */
  name?: string
  sid?: string
  files?: Record<string, string>
  /** The answer to each `$.process.run`; absent, exit 0 with no output. */
  run?: (argv: string[], init: any) => Run | Promise<Run>
  writeFails?: boolean
  /** How long (mock clock ms) a read of this path takes before it answers; absent, at once. */
  readHold?: (path: string) => number
  /** What `$.session.root()` answers; absent, `C:\ws`. */
  root?: string
  /** True: `$.session.root()` is refused this time (a failed read). */
  rootFails?: () => boolean
  /** What a submitted prompt waits for before it enters, as the engine waits for a running turn; absent, nothing. */
  promptHold?: () => Promise<unknown>
  /** The connected tools `$.tool.list` answers; absent, none. */
  tools?: () => { name: string; description?: string }[]
  /** The answer of a connector's tool: its text, or null for a failed call. */
  mcp?: (server: string, tool: string, args: any) => string | null | Promise<string | null>
}

/** A set-up workspace (layout 2) with the given extra files. */
export const SET_UP: Record<string, string> = {
  [`${ROOT}/CLAUDE.md`]: '# ws\n',
  [`${ROOT}/.claude/rules/overrides.md`]: '# rules\n',
  [`${ROOT}/.claude/workspace.yml`]: 'layout: 2\nset_up_by: workspace-superengine\n',
}
/** cli.json and the CLI file it names (B13: a cli.json whose CLI is gone is not Fewzhun). */
export const fewzhun = (version: string) => ({ [CLI_JSON]: JSON.stringify({ cli: CLI, version, written_at: '2026-12-11T00:00:00Z' }), [CLI]: '// fewzhun\n' })
export const handoff = (lines: string[], built = 0) => ['# Handoff', '<!-- wsse:handoff:start -->', '# Handoff', '',
  `Built by build_handoff.py on 2026-12-11 from ${built} summaries (sessions/ and sessions/archive/).`, '', ...lines, '<!-- wsse:handoff:end -->', ''].join('\n')
export const item = (n: number, pri = 'P1', text = `Task ${n}`) => `- [ ] OI-a1b2c3d4-${n} (${pri}) ${text} (new today)`
export const record = (status: string, title = 'Main work', updated = '2026-12-11T11:56:00Z') =>
  ['---', 'format: 1', `session_id: ${SID}`, `title: ${title}`, `status: ${status}`, `updated: ${updated}`, '---', '## Open items', ''].join('\n')
export const sessionJson = (o: Record<string, unknown>, sid = SID) => JSON.stringify({ v: 1, session_id: sid, workspace: ROOT, ts: 0, details: false,
  prompts: 0, shown_terms: [], closeout_pressed: false, ...o })
export const VOCAB = JSON.stringify({ version: 1, terms: [{ id: 'hook', term: 'hook', aliases: ['opener'] }, { id: 'reel', term: 'reel', aliases: [] },
  { id: 'cta', term: 'call to action', aliases: ['CTA'] }] })
export const VOCAB_PATH = `${ROOT}/.claude/revxl/fewzhun-terms.json`
export const SNAP_PATH = `${MD}/workspaces/${WSKEY}.json`
export const LEASE_PATH = `${MD}/leases/${WSKEY}.json`
export const snapshot = (approve_n: number | null, sweep: unknown = null) => ({ [SNAP_PATH]: JSON.stringify({ v: 1, ts: T0, approve_n, sweep }) })
export const helperOut =(o: unknown) => ({ exitCode: 0, stdout: JSON.stringify(o) + '\n', stderr: '' })
export const norm = (p: string) => p.replace(/\\/g, '/')

export function world(on: any, o: Opts = {}) {
  const files: Record<string, string> = { ...(o.files ?? {}) }
  const clock = mock.clock(on, { now: T0 })
  const w = {
    files,
    /** Each file's modified time; a seeded file was written at T0, a write sets the clock's time. */
    mtimes: {} as Record<string, number>,
    mcps: [] as [string, string, any][],
    runs: [] as { argv: string[]; init: any }[], commands: [] as string[], ran: [] as string[], ranArgs: [] as string[],
    /** `$.store`, the plugin's own key-value store. */
    store: {} as Record<string, any>, opens: [] as unknown[], toasts: [] as string[],
    /** Each toast's options, in order with `toasts`: `timeoutMs`, `place`, `key`, `priority` as given. */
    toastOpts: [] as Record<string, unknown>[],
    writes: [] as string[], reads: [] as string[], submits: [] as any[], writeFails: o.writeFails ?? false, dropPrompts: false, openFails: false,
    session: (sid = o.sid ?? SID, md = MD) => { const t = files[`${md}/sessions/${sid}.json`]; return t === undefined ? undefined : JSON.parse(t) },
  }
  const env: Record<string, string> = { USERPROFILE: 'C:\\Users\\pat', HOME: '/c/Users/pat', LOCALAPPDATA: 'C:\\Users\\pat\\AppData\\Local', OS: 'Windows_NT' }
  on('env.get', ($: any, e: any) => ({ value: env[e.name] }))
  on('session.version', () => ({ value: { version: o.version ?? '2.1.341', base: o.version ?? '2.1.341' } }))
  on('session.id', () => ({ value: o.sid ?? SID }))
  on('session.root', () => (o.rootFails?.() ? { deny: 'no root yet' } : { value: o.root ?? 'C:\\ws' }))
  on('fs.read', async ($: any, e: any) => {
    const p = norm(e.path)
    if (p.endsWith('/.claude-plugin/plugin.json')) return { value: JSON.stringify({ name: o.name ?? PLUGIN, version: '0.17.0' }) }
    w.reads.push(p)
    const hold = o.readHold?.(p) ?? 0
    if (hold) await clock.sleep(hold)
    return files[p] === undefined ? { deny: `ENOENT: ${p}` } : { value: files[p] }
  })
  on('fs.write', ($: any, e: any) => {
    const p = norm(e.path)
    if (w.writeFails) return { deny: `EACCES: ${p}` }
    w.writes.push(p)
    files[p] = e.text
    w.mtimes[p] = clock.now()
    return { value: undefined }
  })
  on('fs.exists', ($: any, e: any) => ({ value: files[norm(e.path)] !== undefined }))
  on('fs.list', ($: any, e: any) => {
    const d = norm(e.path).replace(/\/$/, '')
    const kids = [...new Set(Object.keys(files).filter(k => k.startsWith(`${d}/`)).map(k => k.slice(d.length + 1).split('/')[0]!))]
    if (!kids.length) return { deny: `ENOENT: ${d}` }
    return { value: kids.map(name => ({ name, kind: files[`${d}/${name}`] !== undefined ? 'file' : 'dir', size: 0, mtimeMs: w.mtimes[`${d}/${name}`] ?? T0, isLink: false })) }
  })
  on('process.run', async ($: any, e: any) => {
    w.runs.push({ argv: [...e.argv], init: e.init })
    const r = o.run ? await o.run([...e.argv], e.init) : { exitCode: 0, stdout: '', stderr: '' }
    if (r === 'reject') throw new Error('spawn node ENOENT')
    return { value: r }
  })
  on('tool.list', () => ({ value: (o.tools?.() ?? []).map(t => ({ description: '', mcp: true, ...t })) }))
  on('mcp.call', async ($: any, e: any) => {
    w.mcps.push([e.server, e.tool, e.args])
    const text = await o.mcp?.(e.server, e.tool, e.args) ?? null
    return { value: text === null ? { content: [{ type: 'text', text: 'no' }], isError: true } : { content: [{ type: 'text', text }], isError: false } }
  })
  on('command.register', ($: any, e: any) => { w.commands.push(e.name); return { value: { command: e.name } } })
  on('store.get', ($: any, e: any) => ({ value: w.store[e.key] }))
  on('store.set', ($: any, e: any) => { w.store[e.key] = JSON.parse(JSON.stringify(e.value)); return { value: undefined } })
  on('command.run', ($: any, e: any) => { w.ran.push(e.command); w.ranArgs.push(e.args ?? ''); return { text: '' } })
  on('ui.open', ($: any, e: any) => { w.opens.push(e); return w.openFails ? { deny: 'no pane here' } : { value: { isPlaced: true } } })
  on('ui.toast', ($: any, e: any) => {
    w.toasts.push(e.text)
    const { text: _t, ...opts } = e
    w.toastOpts.push(opts)
    return { value: undefined }
  })
  on('ui.invalidate', ($: any, e: any, next: any) => next(e))
  on('session.start', ($: any, e: any) => ({ cwd: e.cwd }))
  on('prompt.submit', async ($: any, e: any) => { await o.promptHold?.(); w.submits.push(e); return w.dropPrompts ? { drop: 'stopped beneath' } : { text: e.text, context: e.context } })
  // Another plugin's band beneath ours: it must survive in every case.
  on('ui.render', { component: 'AbovePrompt' }, ($$: any, e: any) => {
    const { Box, Text } = $$.ui.resolve(e)
    return Box({ key: 'lower-band', children: [Text({ children: ['lower band'] })] })
  })
  return { w, clock }
}

export const start = async ($: any, clock: any) => {
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: ROOT } as any)
  await clock.settle()
}
export const pane = ($: any, surface: Surface) => $.ui.mount({ plugin: PLUGIN, surface, component: 'Pane', requestId: 'wse-workspace', props: PANE as any })
export const band = ($: any, surface: Surface) => $.ui.mount({ plugin: PLUGIN, surface, component: 'AbovePrompt', props: BAND as any })
export const label = async (ui: any, key: string) => (await ui.find({ type: 'Button', key }))?.props.label
export const typed = ($: any, text: string, kind: string | null = 'composer') =>
  $.prompt.submit({ text, wait: false, ...(kind === null ? {} : { origin: { kind } }) } as any)
