import type { Register, EngineInterface, Timer } from 'claude-code'
import {
  cockpit, act, fill, openSends, mayReadSend, sendsReadBy, sendBrief, normPath, folderKey, videosDir, reelNames, masterCandidates, probeOf, parseJson, isRecord, ok, missing, unreadable,
  CONFIG, PLATFORM, FOLDERS, JSON_FILES, STAGES, stepOf, SENDS, BOARDS, BOARD_NAME, LABELS, TOGGLE, BATON_UNREAD,
  reelOf, clip, WORKING_FILE, MASTER,
  type Read, type Entry, type Input, type ReelIn, type Probe, type View, type ActionId,
} from './logic'

// Module state. `$` is never stored; helpers receiving it are declared at the top level for the mod loader.
// ponytail: a hot reload or worker respawn drops it (the picked reel, the one autostart); move to $.state if that matters.
let picked: string | undefined   // the reel Switch reel picked: shown while it still exists
let autoOpened = false           // the pane opened itself already in this module's life
let toastQueue = Promise.resolve()   // serialize timer/turn checks so one Send version toasts once
let drawn: string | undefined   // the view as of the last check: a change redraws the open pane and band
let turnAt: number | undefined  // when the main reply now running began
let more = false                // the panel's More options is open
let playing: { return: (v: never) => unknown } | undefined   // the preview now sounding

const PANE = 'ed-cockpit'
const COLOUR_STEP = 3
const TITLE = 'Editor Cockpit'
const OURS = 'editor-superengine'
// Lantern (the shared build signature): near-black cards, hairlines, one coral. Hex only inside Svg markup.
const L = { card: '#111113', line: '#26262B', ink: '#F3F2EF', muted: '#8C8C93', faint: '#3A3A40', acc: '#FF5A3C' }
const FONT = "Geist, 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"
// Parsed reads by path, kept while the file's mtime is unchanged. ponytail: never evicted; a few paths per reel.
const cache = new Map<string, { mtimeMs: number; value: Read<unknown> }>()
// ffprobe's answer per `<path>|<mtimeMs>`: each master candidate is probed at most once per version.
const probes = new Map<string, Probe>()

/** A settled engine call: its value, missing (the engine's ENOENT / ENOTDIR), or unreadable with the reason. */
const settle = <T>(p: Promise<T>): Promise<Read<T>> => p.then(v => ok(v), (x: unknown) => {
  const why = String((x as Error)?.message ?? x)
  return /\bENO(ENT|TDIR)\b/.test(why) ? missing<T>() : unreadable<T>(why)
})
const why = (x: unknown) => String((x as Error)?.message ?? x)

// ---- Desktop drawings (Svg is drawn on the desktop surface only)
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#8217;')
const svg = (w: number, h: number, body: string, defs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`

/** Hero card (Look A): eyebrow, headline with its last word in coral, sub lines, lamp glow. */
function hero(v: View) {
  const sp = v.head.lastIndexOf(' '), h = 92 + v.sub.length * 16
  return svg(400, h, `<rect x="1" y="1" width="398" height="${h - 2}" rx="20" fill="${L.card}" stroke="${L.line}"/>`
    + `<rect x="1" y="1" width="398" height="${h - 2}" rx="20" fill="url(#lamp)"/>`
    + `<text x="22" y="30" font-family="${FONT}" font-size="10" letter-spacing="2.2" fill="${L.muted}">${esc(v.eyebrow)}</text>`
    + `<text x="22" y="64" font-family="${FONT}" font-size="25" font-weight="300" letter-spacing="-0.5" fill="${L.ink}">${esc(v.head.slice(0, sp + 1))}<tspan font-weight="600" fill="${L.acc}">${esc(v.head.slice(sp + 1))}</tspan></text>`
    + v.sub.map((l, i) => `<text x="22" y="${90 + i * 16}" font-family="${FONT}" font-size="12" fill="${L.muted}">${esc(l)}</text>`).join(''),
  `<radialGradient id="lamp" cx="85%" cy="0%" r="70%"><stop offset="0" stop-color="${L.acc}" stop-opacity=".22"/><stop offset="1" stop-color="${L.acc}" stop-opacity="0"/></radialGradient>`)
}

/** The nine-stage stepper: checks on the stages done, a ring on the current one (pulsing when animated), white rings
 *  with no reel; an open optional stage (Grade) is dashed. */
function stepper(v: View, animate: boolean) {
  const n = STAGES.length, pad = 22, step = (400 - pad * 2) / (n - 1), idle = v.cur < 0
  const track = `<line x1="${pad}" y1="16" x2="${400 - pad}" y2="16" stroke="${idle ? L.ink : L.faint}" stroke-opacity="${idle ? 0.5 : 1}" stroke-width="2"/>`
    + (v.cur > 0 ? `<line x1="${pad}" y1="16" x2="${pad + step * v.cur}" y2="16" stroke="${L.acc}" stroke-width="2"/>` : '')
  const dots = STAGES.map((s, i) => {
    const x = pad + step * i
    const body = v.done[i]
      ? `<circle cx="${x}" cy="16" r="8" fill="${L.acc}"/><path d="M${x - 3.5} 16 l2.5 2.5 l4.5 -5" stroke="${L.card}" stroke-width="2" fill="none" stroke-linecap="round"/>`
      : i === v.cur
        ? `<circle cx="${x}" cy="16" r="8" fill="${L.card}" stroke="${L.acc}" stroke-width="2"/><circle cx="${x}" cy="16" r="3.5" fill="${L.acc}">${animate ? '<animate attributeName="r" values="2.5;5;2.5" dur="1.6s" repeatCount="indefinite"/>' : ''}</circle>`
        : `<circle cx="${x}" cy="16" r="8" fill="${idle ? L.ink : L.card}" stroke="${idle ? L.ink : L.faint}" stroke-width="2"${s.optional ? ' stroke-dasharray="3 3"' : ''}/>`
    return body + `<text x="${x}" y="40" text-anchor="middle" font-family="${FONT}" font-size="9.5" fill="${i === v.cur ? L.ink : L.muted}"${i === v.cur ? ' font-weight="700"' : ''}>${esc(s.short)}</text>`
  }).join('')
  return svg(400, 48, track + dots)
}

/** The band's one-line stepper (desktop). */
function pill(v: View) {
  const w = 230
  return svg(w, 22, `<rect x="1" y="1" width="${w - 2}" height="20" rx="10" fill="${L.card}" stroke="${L.line}"/>`
    + `<circle cx="13" cy="11" r="4" fill="${v.cur < 0 ? L.muted : L.acc}"/>`
    + `<text x="24" y="15" font-family="${FONT}" font-size="11" font-weight="600" fill="${L.ink}">${esc(v.pill)}</text>`)
}

/** The text stepper off Desktop: ■ done, ◐ current, □ the rest. */
const glyphs = (v: View) => STAGES.map((_, i) => (v.done[i] ? '■' : i === v.cur ? '◐' : '□')).join('')

// ---- the side panel's own data ("Quick check"): per thing to do, what to play or look at and what Go says. The step
// list is logic.ts's; this is keyed by the action of the step's next part. In this file, not a second module: the
// repo's headless node tests load register.ts beside logic.ts only.

/** `play`: sound only, from the panel, with a Stop. `open`: the computer's own player or picture viewer. */
type How = 'play' | 'open'
type Find = readonly [folder: string, match: RegExp, label: string, how: How]
type Words = readonly [label: string, phrase: string]
type Todo = { previews: readonly Find[]; start: Words; ready?: Words }   // ready: Go's words once there is a preview

// A render still being written is never a preview.
const CUT: Find = ['work/renders', /^(?!.*\.partial\.mp4$)master-.*\.mp4$/i, '▶ Play the cut', 'play']
const PREVIEW: Find = ['renders', /^(?!.*\.partial\.mp4$).* preview 720p - .*\.mp4$/i, 'Watch the preview', 'open']
const FINAL: Find = ['renders', MASTER, 'Watch it', 'open']
/** Colour is optional, so it is never the next step: its picture is offered beside whatever is. */
const COLOURS: Find = ['grade', /^choices\.jpg$/i, 'See your colour choices', 'open']

const both = (go: string, phrase: string, ready: string, readyPhrase = phrase): Pick<Todo, 'start' | 'ready'> =>
  ({ start: [go, phrase], ready: [ready, readyPhrase] })

const PANEL: Readonly<Partial<Record<ActionId, Todo>>> = {
  start: { previews: [], start: ['Start a reel', 'Start a new reel in the editor'] },
  record: { previews: [], start: ['Go: check my setup', "I'm about to record <reel>"] },
  cut: { previews: [CUT], ...both('Go: make my cut', 'Go ahead with the cut for <reel>', 'Go: use this cut') },
  tweak: { previews: [CUT], ...both('Go: let me hear it', 'Go ahead with the cut for <reel>', 'Go: it sounds right', 'The cut for <reel> sounds right. Go ahead.') },
  grade: { previews: [COLOURS], start: ['Go: show me colours', 'Grade <reel>'] },
  beatmap: { previews: [], start: ['Go: choose my pictures', "Go ahead with what's on screen for <reel>"] },
  sketches: { previews: [], start: ['Go: pick the look for me', 'Go ahead with the opening look for <reel>'] },
  motionreview: { previews: [['motion/review', /\.mp4$/i, 'Watch the graphics', 'open'], PREVIEW],
    ...both('Go: build my graphics', 'Go ahead with the graphics for <reel>', 'Go: they look right') },
  // The mix itself ends the sound step, so only the cut can be heard here: Go never says "use this sound".
  sound: { previews: [CUT], start: ['Go: add my sound', 'Go ahead with the sound for <reel>'] },
  master: { previews: [PREVIEW, ['sound', /^final\.mp4$/i, '▶ Play the mix', 'play']], start: ['Go: make my final video', 'Render the master for <reel>'] },
  post: { previews: [FINAL], start: ['Go: write my caption', 'Write the post caption for <reel>'] },
}

type Preview = { file: string; label: string; how: How; mtimeMs: number }

/** The first rule with a file wins; of its files, the newest. `lists`: a reel folder's listing by relative path. */
function previewOf(finds: readonly Find[], lists: Readonly<Record<string, readonly Entry[]>>): Preview | undefined {
  for (const [folder, re, label, how] of finds) {
    const hit = (lists[folder] ?? []).filter(x => x.kind === 'file' && x.size > 0 && re.test(x.name)).sort((a, b) => b.mtimeMs - a.mtimeMs)[0]
    if (hit) return { file: `${folder}/${hit.name}`, label, how, mtimeMs: hit.mtimeMs }
  }
  return undefined
}

/** Go's button words and the message it puts in the chat. */
function goOf(id: ActionId, reel: string | undefined, hasPreview: boolean): { label: string; phrase: string } | undefined {
  const t = PANEL[id]
  if (!t) return undefined
  const [label, phrase] = (hasPreview && t.ready) || t.start
  return { label, phrase: fill(phrase, reel) }
}

/** The hero's small print in lines that fit it: a drawing's text never wraps by itself. */
const wrap = (line: string): string[] => line.match(/.{1,54}(?=\s|$)|\S+/g)?.map(l => l.trim()) ?? []

function soFar(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`} so far`
}

// ---- reads

/** The engine calls the loader makes, as closures each hook spells on its own `$`: the loader never holds `$`. */
type Io = {
  cwd: () => Promise<string>
  now: () => Promise<number>
  stat: (path: string) => Promise<{ mtimeMs: number }>
  read: (path: string) => Promise<string>
  list: (path: string) => Promise<Entry[]>
  store: (key: string) => Promise<unknown>
  run?: (argv: string[]) => Promise<{ exitCode: number; stdout: string }>   // ffprobe: given only on a refresh, never on a draw
}

/** cockpit()'s input. Every file failure becomes missing or unreadable, never a throw (only a failed cwd throws);
 *  a file is read through the mtime cache. With `io.run`, each new master candidate is ffprobed once. */
async function load(io: Io): Promise<{ root: string; vdir: string; input: Input }> {
  const root = normPath(await io.cwd())
  const now = await io.now()
  /** One file through the mtime cache: the stat decides, the read runs only on a miss; a failed read is not kept. */
  const file = async <T>(path: string, parse: (r: Read<string>) => Read<T>): Promise<Read<T>> => {
    const st = await settle(io.stat(path))
    if (st.status !== 'ok') return st
    const hit = cache.get(path)
    if (hit && hit.mtimeMs === st.value.mtimeMs) return hit.value as Read<T>
    const text = await settle(io.read(path))
    if (text.status !== 'ok') return text
    const value = parse(text)
    cache.set(path, { mtimeMs: st.value.mtimeMs, value })
    return value
  }
  const config = await file(`${root}/${CONFIG}`, parseJson)   // missing or broken: defaults, never an error card
  const vdir = `${root}/${videosDir(config)}`
  const videos = await settle(io.list(vdir))
  let ffprobe: string | undefined
  if (io.run) {
    const p = await file(`${root}/${PLATFORM}`, parseJson)
    const tools = p.status === 'ok' && isRecord(p.value) && isRecord(p.value.tools) ? p.value.tools : {}
    ffprobe = typeof tools.ffprobe === 'string' && tools.ffprobe ? tools.ffprobe : undefined
  }
  // ponytail: four listings per reel on every draw; cache them by folder if a workspace grows past a few dozen reels.
  const reels = await Promise.all(reelNames(videos).map(async (name): Promise<ReelIn> => {
    const dir = `${vdir}/${name}`
    const got = await Promise.all(FOLDERS.map(f => settle(io.list(f === 'root' ? dir : `${dir}/${f}`))))
    const lists = Object.fromEntries(FOLDERS.map((f, i) => [f, got[i]!])) as ReelIn['lists']
    const listed = (n: string) => lists.root.status === 'ok' && lists.root.value.some(x => x.name === n && x.kind === 'file')
    const json = Object.fromEntries(await Promise.all(JSON_FILES.map(async n =>
      [n, listed(n) ? await file(`${dir}/${n}`, parseJson) : missing()] as const)))
    const r: ReelIn = { name, lists, json, probe: {} }
    for (const x of masterCandidates(r)) {
      const path = `${dir}/renders/${x.name}`, key = `${path}|${x.mtimeMs}`
      if (io.run && ffprobe && !probes.has(key)) {
        const argv = [ffprobe, '-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', path]
        probes.set(key, await io.run(argv).then(probeOf, () => 'unknown' as const))
      }
      r.probe[x.name] = probes.get(key) ?? 'unknown'   // not probed (no ffprobe, or a draw before any refresh): by existence
    }
    return r
  }))
  // ponytail: a store that cannot be read counts as empty (no baseline: nothing open; no acks).
  const base = await io.store('editorBaseline').catch(() => undefined)
  const acked = await io.store('editorAcked').catch(() => undefined)
  const b = isRecord(base) ? base[folderKey(root)] : undefined
  return { root, vdir, input: { now, videos, reels, baseline: typeof b === 'number' ? b : undefined,
    acked: isRecord(acked) ? acked : {}, configFound: config.status !== 'missing' } }
}

/** What the panel shows now: the view, the step's preview (and the colour picture while colour is open), and since
 *  when Claude has been working. */
async function panelNow(io: Io) {
  const { root, vdir, input } = await load(io)
  const v = cockpit(input, picked)
  const id: ActionId = v.state === 'claude' ? v.board ?? v.main : v.main
  const finds = v.state === 'done' ? PANEL.post!.previews : PANEL[id]?.previews ?? []
  const lists: Record<string, Entry[]> = {}
  if (v.reel) for (const folder of new Set([...finds, COLOURS].map(f => f[0]))) {
    const l = await settle(io.list(`${vdir}/${v.reel}/${folder}`))
    if (l.status === 'ok') lists[folder] = l.value
  }
  const preview = previewOf(finds, lists)
  const colours = v.state !== 'done' && !v.done[COLOUR_STEP] ? previewOf([COLOURS], lists) : undefined
  // The reel's working note says since when; else the reply in progress.
  const note = input.reels.find(r => r.name === v.reel)?.json[WORKING_FILE]
  const noted = v.state === 'working' && note?.status === 'ok' && isRecord(note.value) ? note.value.started : undefined
  const since = typeof noted === 'number' ? noted : turnAt
  const working = v.state === 'working' || turnAt !== undefined
  return { root, vdir, input, v, id, preview, colours, working, since }
}

const stop = () => {
  const p = playing
  playing = undefined
  void Promise.resolve(p?.return(undefined as never)).catch(() => {})
}

/** The one place a preview sounds. Today a hidden player on this computer: ffplay beside the editor's ffmpeg, else a
 *  Mac's afplay. Should the app prove to play clips itself, this body is what changes ($.audio.play). */
async function play($: EngineInterface, root: string, file: string) {
  const p = parseJson(await settle($.fs.read(`${root}/${PLATFORM}`)))
  const ffmpeg = p.status === 'ok' && isRecord(p.value) && isRecord(p.value.tools) ? p.value.tools.ffmpeg : undefined
  const ffplay = typeof ffmpeg === 'string' ? ffmpeg.replace(/ffmpeg(\.exe)?$/i, 'ffplay$1') : ''
  const argv = ffplay && await $.fs.stat(ffplay).then(() => true, () => false)
    ? [ffplay, '-nodisp', '-autoexit', '-nostats', '-loglevel', 'error', file] : ['afplay', file]
  const failed = () => $.ui.toast("Couldn't play it here. Open the board to hear it.")
  try {
    stop()   // here, with no await before "playing" is set: two quick presses can't leave one sounding with no Stop
    const run = $.process.spawn({ argv })
    playing = run
    let said = ''
    for await (const piece of run) said += piece.text
    if (said.trim() && playing === run) failed()
  } catch { failed() }
}

/** Video and pictures: the computer's own player or viewer. No shell, so a folder name is never read as a command. */
async function openFile($: EngineInterface, file: string) {
  const argv = /^[A-Za-z]:/.test(file) ? ['explorer.exe', file.replace(/\//g, '\\')] : ['open', file]
  await $.process.run(argv, { timeoutMs: 15_000 }).catch(() => $.ui.toast("Couldn't open it. Open the board to see it."))
}

/** A refresh: load with ffprobe on (new masters are probed here, never on a draw); the one-line state comes back. */
async function repin(io: Io, log: (what: string, x: unknown) => void): Promise<{ line: string; input?: Input }> {
  try {
    const { input } = await load(io)
    return { line: cockpit(input, picked).baton, input }
  } catch (x) {
    log('refresh', x)
    return { line: BATON_UNREAD }
  }
}

/** Reads for background checks and prompt context: no processes, UI actions or writes. */
const sendIo = ($: EngineInterface): Io => ({
  cwd: () => $.session.cwd(), now: () => $.clock.now(), stat: p => $.fs.stat(p), read: p => $.fs.read(p),
  list: p => $.fs.list(p), store: k => $.store.get(k),
})

const pending = (input: Input) => input.reels.flatMap(r => openSends(r, input.baseline, input.acked, input.now).map(s => ({ ...s, reel: r.name })))
const sendPhrase = (s: { reel: string; board: keyof typeof BOARD_NAME }) => fill(LABELS.send.phrase!, s.reel, BOARD_NAME[s.board])

/** An optional session-presence record, never a skill input. */
async function heartbeat($: EngineInterface) {
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  if (!home) return
  const id = await $.session.id()
  const version = JSON.parse(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`)).version
  const ts = new Date(await $.clock.now()).toISOString().replace(/\.\d{3}Z$/, 'Z')
  await $.fs.write(`${normPath(home)}/.claude/revxl/heartbeat/${OURS}/${id}.json`, JSON.stringify({
    v: 1, plugin: OURS, version, pane_command: '/editor', session_id: id, ts,
  }))
}

/** `paths.editor`, else `editor`; undefined for a path that leaves the workspace. */
function editorDir(config: Read<unknown>): string | undefined {
  const paths = config.status === 'ok' && isRecord(config.value) && isRecord(config.value.paths) ? config.value.paths : {}
  const rel = typeof paths.editor === 'string' && paths.editor ? paths.editor.replace(/\\/g, '/') : 'editor'
  const parts = rel.split('/').filter(s => s !== '' && s !== '.')
  return rel.startsWith('/') || rel.includes(':') || parts.includes('..') || !parts.length ? undefined : parts.join('/')
}

/** A board server cut off by a restart leaves .board-server.json behind (a clean stop removes it). Start it again as
 *  this module's child, so it ends with the session; the script itself reuses a server that is already running. */
async function restoreBoards($: EngineInterface) {
  const root = normPath(await $.session.cwd())
  const editor = editorDir(parseJson(await settle($.fs.read(`${root}/${CONFIG}`))))
  if (!editor) return
  const left = await $.fs.stat(`${root}/${editor}/.board-server.json`)   // not there: nothing was cut off
  // Its time is the last moment a board page was open (the server renews it): older than that, start nothing.
  if ((await $.clock.now()) - left.mtimeMs > 4 * 3_600_000) return
  const state = (JSON.parse(await $.fs.read(`${root}/${PLATFORM}`)) as { state_folder?: unknown }).state_folder
  if (typeof state !== 'string' || !state) return
  const windows = normPath(state) + '/venv/Scripts/python.exe'
  const python = await $.fs.stat(windows).then(() => windows, () => normPath(state) + '/venv/bin/python')
  const argv = [python, '-X', 'utf8', '-I', `${$.plugin.root}/skills/editor-doctor/scripts/board_server.py`,
    '--root', root, '--grace', '14400']
  for await (const _ of $.process.spawn({ argv })) { /* the loop is the server's life */ }
}

/** Export the current workspace's Send state for hub_rows, with one write; failures never interrupt editing. */
async function exportCockpit($: EngineInterface) {
  try {
    const root = normPath(await $.session.cwd())
    const editor = editorDir(parseJson(await settle($.fs.read(`${root}/${CONFIG}`))))
    if (!editor) return
    const baselines = await $.store.get('editorBaseline'), acked = await $.store.get('editorAcked')
    const baseline = isRecord(baselines) ? baselines[folderKey(root)] : undefined
    await $.fs.write(`${root}/${editor}/hub/cockpit-state.json`, JSON.stringify({
      baseline: typeof baseline === 'number' ? baseline : null, acked: isRecord(acked) ? acked : {},
    }))
  } catch { /* The Cockpit store remains authoritative if the export is unavailable. */ }
}

/** A successful main-agent Read acknowledges only a known Send directly under a real reel. */
async function ack($: EngineInterface, filePath: string) {
  const root = normPath(await $.session.cwd())
  const config = parseJson(await settle($.fs.read(`${root}/${CONFIG}`)))
  const videos = `${root}/${videosDir(config)}`
  const key = (p: string) => /^[A-Za-z]:\//.test(root) ? p.toLowerCase() : p
  const path = key(normPath(filePath)), prefix = `${key(videos)}/`
  if (!path.startsWith(prefix)) return
  const parts = path.slice(prefix.length).split('/')
  if (parts.length !== 2) return
  const send = SENDS.find(s => key(s.file) === parts[1])
  if (!send) return
  const name = reelNames(await settle($.fs.list(videos))).find(n => key(n) === parts[0])
  if (!name) return
  const stat = await $.fs.stat(`${videos}/${name}/${send.file}`)
  if (stat.kind !== 'file' || stat.isLink) return
  const old = await $.store.get('editorAcked'), map = isRecord(old) ? old : {}
  await $.store.set('editorAcked', { ...map, [`${name}/${send.file}`]: stat.mtimeMs })
  await exportCockpit($)
}

/** The same mark for a Send the shell consumed: the editor's own script, run on that reel. */
async function ackShell($: EngineInterface, command: string) {
  const root = normPath(await $.session.cwd())
  const videos = `${root}/${videosDir(parseJson(await settle($.fs.read(`${root}/${CONFIG}`))))}`
  for (const { reel, file } of sendsReadBy(command, root, videos, reelNames(await settle($.fs.list(videos))))) {
    await ack($, `${videos}/${reel}/${file}`).catch(() => {})
  }
}

/** Kept at the top level so the mod loader can follow every use of `$`. */
async function checkSends($: EngineInterface) {
  toastQueue = toastQueue.then(async () => {
    const { input, v, preview, colours, working } = await panelNow(sendIo($))
    // Redraw when the view or a preview file changed, so files written outside the chat show up; and while Claude is
    // working, so the time so far moves.
    const view = JSON.stringify([v, preview, colours])
    if (working || drawn !== undefined && view !== drawn) $.ui.invalidate('ui.render')
    drawn = view
    const sends = pending(input)
    const old = await $.store.get('editorToasted')
    const toasted = new Set(Array.isArray(old) ? old.filter((x): x is string => typeof x === 'string') : [])
    for (const s of sends) {
      const id = `${s.reel}/${s.file}@${s.mtimeMs}`
      if (toasted.has(id)) continue
      toasted.add(id)
      await $.store.set('editorToasted', [...toasted])
      $.ui.toast(`${BOARD_NAME[s.board]} Send for ${s.reel}. Say "${sendPhrase(s)}".`)
    }
  }).catch(() => {})
  await toastQueue
}

export const register: Register = on => {
  let sendTimer: Timer | undefined
  // Serialize concurrent Reads so a store read-modify-write cannot lose acknowledgement keys.
  let ackQueue = Promise.resolve()

  on('session.start', async ($, e, next) => {
    const r = await next(e)
    $.clock.after(0, () => void heartbeat($).catch(() => {}))
    sendTimer?.cancel()
    const log = (what: string, x: unknown) => $.ui.log(`${OURS}: ${what}: ${why(x)}`, { to: 'debug' })
    await $.command.register({ name: 'editor', description: 'Open the Editor Cockpit' }).catch(x => log('/editor not registered', x))
    let here: string | undefined
    try {
      // The Send baseline: set once, at the first session start in this workspace, never moved.
      here = folderKey(await $.session.cwd())
      const b = await $.store.get('editorBaseline'), map = isRecord(b) ? b : {}
      if (typeof map[here] !== 'number') await $.store.set('editorBaseline', { ...map, [here]: await $.clock.now() })
    } catch (x) {
      log('baseline', x)
    }
    await exportCockpit($)
    void restoreBoards($).catch(() => {})   // no editor setup or nothing to restore: silent
    sendTimer = $.clock.every(3000, () => void checkSends($))
    const io: Io = { cwd: () => $.session.cwd(), now: () => $.clock.now(), stat: p => $.fs.stat(p), read: p => $.fs.read(p),
      list: p => $.fs.list(p), store: k => $.store.get(k), run: argv => $.process.run(argv, { timeoutMs: 15_000 }) }
    const { input } = await repin(io, log)
    // Autostart: unfocused, at most once, only in an editor workspace not switched off. Never gated on isInteractive
    // or surface: Claude Code Desktop starts sessions with isInteractive false and surface null.
    try {
      const off = await $.store.get('autostartOff')
      if (!autoOpened && input?.configFound && here !== undefined && !(Array.isArray(off) && off.includes(here))) {
        autoOpened = true
        await $.ui.open({ id: PANE, title: TITLE })
      }
    } catch (x) {
      log('autostart', x)
    }
    return r
  })

  on('prompt.submit', async ($, e, next) => {
    let brief = ''
    try {
      brief = sendBrief(pending((await load(sendIo($))).input))
    } catch { /* An unavailable workspace must not block the person's prompt. */ }
    return next(brief ? { ...e, context: [...(e.context ?? []), brief] } : e)
  })

  // Registered before Read: the headless proof keeps the last tool.call hook.
  for (const tool of ['Bash', 'PowerShell'] as const) on('tool.call', { tool }, async ($, e, next) => {
    const r = await next(e)
    const command = String((e as { command?: unknown }).command ?? '')
    if (!e.agentId && !('deny' in r) && !(r as { isError?: boolean }).isError && mayReadSend(command)) {
      ackQueue = ackQueue.then(() => ackShell($, command)).catch(() => {})
      await ackQueue
    }
    return r
  })

  on('tool.call', { tool: 'Read' }, async ($, e, next) => {
    const r = await next(e)
    if (!e.agentId && !('deny' in r)) {   // a helper that only looks must never hide a new Send
      ackQueue = ackQueue.then(() => ack($, e.file_path)).catch(() => {})
      await ackQueue
    }
    return r
  })

  // /editor: answers its own command (no next), so it opens the pane as the person's own ask.
  on('command.run', { command: 'editor' }, async $ => {
    const log = (what: string, x: unknown) => $.ui.log(`${OURS}: ${what}: ${why(x)}`, { to: 'debug' })
    const io: Io = { cwd: () => $.session.cwd(), now: () => $.clock.now(), stat: p => $.fs.stat(p), read: p => $.fs.read(p),
      list: p => $.fs.list(p), store: k => $.store.get(k), run: argv => $.process.run(argv, { timeoutMs: 15_000 }) }
    const { line } = await repin(io, log)
    try {
      const opened = await $.ui.open({ id: PANE, title: TITLE, focus: true })
      return { text: opened.isPlaced ? 'Opened the Editor Cockpit.' : `The Editor Cockpit couldn't be shown here. ${line}` }
    } catch (x) {
      log('/editor open', x)
      $.ui.toast('Editor Cockpit could not open')
      return { text: 'The Editor Cockpit could not open.' }
    }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      turnAt = await $.clock.now()
      $.ui.invalidate('ui.render')
    }
    return next(e)
  })

  // Main loop only. A skill may have written files: pin the baton again, then the band and the pane redraw.
  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined && turnAt !== undefined) {
      turnAt = undefined
      $.ui.invalidate('ui.render')
    }
    if (e.agentId === undefined && e.reason === 'answer') {
      const log = (what: string, x: unknown) => $.ui.log(`${OURS}: ${what}: ${why(x)}`, { to: 'debug' })
      const io: Io = { cwd: () => $.session.cwd(), now: () => $.clock.now(), stat: p => $.fs.stat(p), read: p => $.fs.read(p),
        list: p => $.fs.list(p), store: k => $.store.get(k), run: argv => $.process.run(argv, { timeoutMs: 15_000 }) }
      await repin(io, log)
      await checkSends($)
      $.ui.invalidate('ui.render')
    }
    return next(e)
  })

  // The band: shown only while a reel is in progress, our row first, other plugins' bands beneath it untouched.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const below = await next(e)
    if ((e as any).props?.hasSurvey) return below
    const log = (what: string, x: unknown) => $.ui.log(`${OURS}: band ${what}: ${why(x)}`, { to: 'debug' })
    const io: Io = { cwd: () => $.session.cwd(), now: () => $.clock.now(), stat: p => $.fs.stat(p), read: p => $.fs.read(p),
      list: p => $.fs.list(p), store: k => $.store.get(k) }
    let v: View
    try { v = cockpit((await load(io)).input, picked) } catch (x) { log('read', x); return below }
    if (v.state === 'nothing') return below
    const { Box, Text, Button, Svg }: any = $.ui.resolve(e)
    const say = (text?: string) => { if (text) void $.prompt.submit({ text, asUser: true }).catch(x => log('press', x)) }
    const shownPill = turnAt === undefined ? v : { ...v, pill: `${clip(v.reel!)} · Claude is working` }
    const progress = Box({ key: 'ed-progress', flexDirection: 'column', children: [
      Text({ bold: true, children: ['Editing progress'] }),
      e.surface === 'desktop' ? Svg({ alt: v.alt, width: 230, source: pill(shownPill) })
        : Text({ children: [Text({ color: 'claude', children: [glyphs(v)] }), ` ${shownPill.pill}`] })] })
    const row = Box({ key: 'ed-band', flexDirection: 'row', flexWrap: 'wrap', columnGap: 1, children: [
      progress,
      Button({ key: 'band-next', label: LABELS.next.label, onPress: () => say(act('next', v).phrase) }),
      ...(v.board ? [Button({ key: 'band-board', label: LABELS[v.board].label, onPress: () => say(act(v.board!, v).phrase) })] : []),
      Button({ key: 'band-cockpit', label: LABELS.cockpit.label, onPress: () => void $.ui.open({ id: PANE, title: TITLE, focus: true }).catch(x => {
        log('open', x)
        $.ui.toast('Editor Cockpit could not open')
      }) }),
    ] })
    return Box({ flexDirection: 'column', children: below ? [row, below] : [row] })
  })

  // The pane, "Quick check": whose turn it is, the step's preview, one Go, and everything else under More options.
  // The whole body sits in one try; the catch draws the error card.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Svg, Input }: any = $.ui.resolve(e)   // Svg: drawn on the desktop surface only
    const log = (what: string, x: unknown) => $.ui.log(`${OURS}: cockpit ${what}: ${why(x)}`, { to: 'debug' })
    const say = (text?: string) => {
      if (!text) return
      stop()
      void $.prompt.submit({ text, asUser: true }).catch(x => log('press', x))
    }
    try {
      const io: Io = { cwd: () => $.session.cwd(), now: () => $.clock.now(), stat: p => $.fs.stat(p), read: p => $.fs.read(p),
        list: p => $.fs.list(p), store: k => $.store.get(k) }
      const { root, vdir, input, v, id, preview, colours, working, since } = await panelNow(io)
      const desk = e.surface === 'desktop', here = folderKey(root)
      const offNow = await $.store.get('autostartOff').then(x => Array.isArray(x) && x.includes(here), () => false)

      const button = (key: string, id: ActionId, label = act(id, v).label, primary = false) =>
        Button({ key, label, ...(primary ? { variant: 'primary' } : {}), onPress: () => say(act(id, v).phrase) })
      const row = (key: string, children: unknown[]) => Box({ key, flexDirection: 'row', flexWrap: 'wrap', columnGap: 1, children })
      const card = (key: string, title: string, child: unknown) =>
        Box({ key, flexDirection: 'column', borderStyle: 'round', borderColor: 'subtle', paddingX: 1, children: [Text({ bold: true, children: [title] }), child] })
      // Switch reel asks straight from the press: the 3 latest reels + Editor hub. Free "Other" text is ignored.
      const switchReel = () => void (async () => {
        const answer = (await $.ui.ask('Which reel do you want to work on?', { header: 'Editor', options: [...v.latest, LABELS.hub.label] })).trim()
        if (v.latest.includes(answer)) {
          picked = answer
          stop()
          const io2: Io = { ...io, run: argv => $.process.run(argv, { timeoutMs: 15_000 }) }
          await repin(io2, log)
          $.ui.invalidate('ui.render')
        } else if (answer === LABELS.hub.label) say(act('hub', v).phrase)
      })().catch(x => log('switch reel', x))   // dismissed, or a -p run

      // The three status words, and whose reel it is.
      const done = v.state === 'done' && !working
      const status = Box({ key: 'status', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 2, children: [
        Text({ bold: true, color: working ? 'suggestion' : done ? 'success' : 'claude', children: [working ? 'Claude is working' : done ? 'Done' : 'Your turn'] }),
        ...(v.reel ? [Text({ dimColor: true, children: [clip(v.reel, 40)] })] : [])] })
      const name = v.cur < 0 ? '' : STAGES[v.cur]!.name
      const card1 = {
        eyebrow: done ? 'ALL STEPS FINISHED' : v.cur < 0 ? 'EDITOR' : `STEP ${v.cur + 1} OF ${STAGES.length} · ${name.toUpperCase()}`,
        // With no working note the mod only knows a reply is running, not what it makes.
        head: working && v.state !== 'working' ? 'Working on your request' : clip(v.head, 30),
        sub: (working && v.state !== 'working' ? ['Nothing for you to do right now.'] : v.sub).flatMap(wrap),
      }
      // ponytail: Svg text does not wrap; 340 px wide fits a 360 px panel. Its Box holds the height so the wheel can't jump.
      const high = Math.ceil((92 + card1.sub.length * 16) * 340 / 400)
      const heroCard = desk
        ? Box({ key: 'hero', height: Math.ceil(high / 20), overflow: 'hidden', flexShrink: 0,
          children: [Svg({ alt: `${card1.eyebrow}: ${card1.head}. ${card1.sub.join(' ')}`, source: hero(card1), width: 340, height: high })] })
        : Box({ key: 'hero', flexDirection: 'column', borderStyle: 'round', borderColor: 'subtle', paddingX: 1, children: [
          Text({ dimColor: true, children: [card1.eyebrow] }), Text({ bold: true, children: [card1.head] }),
          ...card1.sub.map(l => Text({ dimColor: true, children: [l] }))] })

      const file = preview && `${vdir}/${v.reel}/${preview.file}`
      const top: unknown[] = []
      if (working) {
        if (since !== undefined) top.push(Box({ key: 'sofar', flexDirection: 'row', children: [Text({ bold: true, children: [soFar(input.now - since)] })] }))
      } else {
        if (preview?.how === 'play') top.push(row('preview', [
          Button({ key: 'play', label: preview.label, onPress: () => void play($, root, file!).catch(x => log('play', x)) }),
          Button({ key: 'stop', label: 'Stop', onPress: stop })]))
        if (preview?.how === 'open') top.push(row('preview', [
          Button({ key: 'look', label: preview.label, onPress: () => void openFile($, file!).catch(x => log('open', x)) })]))
        if (colours) top.push(row('colour-act', [Button({ key: 'colours', label: colours.label,
          onPress: () => void openFile($, `${vdir}/${v.reel}/${colours.file}`).catch(x => log('open', x)) })]))
        const go = v.state === 'claude' ? { label: 'Go: use my Send', phrase: act('send', v).phrase }
          : goOf(v.state === 'done' ? 'start' : id, v.reel, !!preview)
        if (go) top.push(row('main-act', [Button({ key: 'main', label: go.label, variant: 'primary', onPress: () => say(go.phrase) })]))
        if (v.reel && !done) top.push(Box({ key: 'change-act', flexDirection: 'column', children: [Input({ key: 'change', value: '',
          placeholder: 'Change something? Type it here', submitLabel: 'send', onSubmit: (text: string) => {
            if (text.trim()) say(`For ${v.reel}, at the ${name} step, please change this: ${text.trim()}`)
          } })] }))
        if (v.board) top.push(row('open-act', [button('board', v.board)]))
        if (done) {
          top.push(row('done-act', [button('caption', 'post')]))
          const others = input.reels.filter(r => r.name !== v.reel).map(r => reelOf(r, input.now, input.baseline, input.acked))
            .sort((x, y) => (y.activity ?? -1) - (x.activity ?? -1)).slice(0, 3)
          if (others.length) top.push(card('recent', 'Your recent reels', Box({ flexDirection: 'column', children: others.map(r =>
            Text({ children: [`${clip(r.name)}  `, Text({ dimColor: true, children: [r.finished ? 'Done' : r.working ? 'Claude is working' : `Your turn · ${STAGES[r.cur]!.name}`] })] })) })))
        }
      }

      // Everything else the pane has, one press away.
      const extra: unknown[] = []
      if (more) {
        extra.push(row('quick', [button('hub', 'hub'), button('next', 'next'), Button({ key: 'switch', label: LABELS.switch.label, onPress: switchReel })]))
        extra.push(card('progress', 'Editing progress', desk ? Svg({ alt: v.alt, source: stepper(v, true), isInteractive: true })
          : Text({ children: [Text({ color: 'claude', children: [glyphs(v)] }), v.cur < 0 ? '' : ` ${name}`] })))
        // Each board marked: ✓ its step done, ● the current step's board.
        extra.push(card('boards', 'Boards', row('board-row', BOARDS.map(b => {
          const i = stepOf(b)
          return button(`board-${b}`, b, `${BOARD_NAME[b]}${v.done[i] ? ' ✓' : v.board === b ? ' ●' : ''}`)
        }))))
        if (input.configFound || offNow) extra.push(row('autostart-act', [Button({ key: 'autostart', label: offNow ? TOGGLE.on : TOGGLE.off,
          onPress: () => void (async () => {
            const x = await $.store.get('autostartOff'), rest = (Array.isArray(x) ? x : []).filter(f => f !== here)
            await $.store.set('autostartOff', offNow ? rest : [...rest, here])
            $.ui.invalidate('ui.render')
          })().catch(x => log('autostart', x)) })]))
      }
      const toggleMore = row('more-act', [Button({ key: 'more', label: more ? 'Fewer options' : 'More options', onPress: () => {
        more = !more
        $.ui.invalidate('ui.render')
      } })])

      return Box({ key: 'cockpit', flexDirection: 'column', rowGap: 1, children: [status, heroCard, ...top, toggleMore, ...extra] })
    } catch (x) {
      log('draw', x)
      return Box({ key: 'cockpit-error', flexDirection: 'column', borderStyle: 'round', borderColor: 'error', paddingX: 1, children: [
        Text({ bold: true, children: ['Something went wrong drawing your Editor Cockpit'] }),
        Box({ key: 'error-act', flexDirection: 'row', children: [Button({ key: 'error-next', label: LABELS.next.label, variant: 'primary',
          onPress: () => say(act('next', {}).phrase) })] }),
      ] })
    }
  })
}
