import type { Register, EngineInterface, Timer } from 'claude-code'
import {
  cockpit, act, fill, openSends, mayReadSend, sendsReadBy, sendBrief, normPath, folderKey, videosDir, reelNames, masterCandidates, probeOf, parseJson, isRecord, ok, missing, unreadable,
  CONFIG, PLATFORM, FOLDERS, JSON_FILES, STAGES, stepOf, SENDS, BOARDS, BOARD_NAME, LABELS, TOGGLE, BATON_UNREAD,
  reelOf, clip, WORKING_FILE, MASTER,
  filesIn, type Read, type Entry, type Input, type ReelIn, type Probe, type View, type ActionId, type BoardId,
} from './logic'

// Module state. `$` is never stored; helpers receiving it are declared at the top level for the mod loader.
// ponytail: a hot reload or worker respawn drops it (the picked reel, the one autostart); move to $.state if that matters.
let picked: string | undefined   // the reel Switch reel picked: shown while it still exists
let autoOpened = false           // the pane opened itself already in this module's life
let toastQueue = Promise.resolve()   // serialize timer/turn checks so one Send version toasts once
let drawn: string | undefined   // the view as of the last check: a change redraws the open pane and band
let pressed: { phrase: string; reel?: string } | undefined   // what Go last put in the chat, until its reply starts
let going: { at: number; reel?: string } | undefined          // a running reply that Go (or a go on a waiting Send) started
let waiting = false             // Claude is asking the user something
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
// hub_rows' answer per version of the files it reads.
const olderCuts = new Map<string, Promise<BoardId[]>>()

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

/** The seven-step stepper on its own dark card (so it reads in a light theme too): checks on the steps done, a ring on
 *  the current one (pulsing when animated), white rings with no reel; an open optional step (Colour) is dashed. */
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
        : `<circle cx="${x}" cy="16" r="8" fill="${idle ? L.ink : L.card}" stroke="${idle ? L.ink : L.muted}" stroke-width="2"${s.optional ? ' stroke-dasharray="3 3"' : ''}/>`
    return body + `<text x="${x}" y="40" text-anchor="middle" font-family="${FONT}" font-size="9.5" fill="${i === v.cur ? L.ink : L.muted}"${i === v.cur ? ' font-weight="700"' : ''}>${esc(s.short)}</text>`
  }).join('')
  return svg(400, 48, `<rect x="0" y="0" width="400" height="48" rx="12" fill="${L.card}"/>` + track + dots)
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
/** One thing to do. `go`: nothing is made yet, so Go asks Claude to make it. `made`: something of Claude's waits for the
 *  user (any of `files` is there): the words say look at it and the main button opens it; its `go` shows only when the
 *  panel itself can play or show the thing. */
type Todo = {
  head: string; sub: string; go: Words; previews: readonly Find[]
  made?: { files: readonly (readonly [folder: string, match: RegExp])[]; head: string; sub: string; go?: Words }
}

// A render still being written is never a preview.
const CUT: Find = ['work/renders', /^(?!.*\.partial\.mp4$)master-.*\.mp4$/i, '▶ Play the cut', 'play']
const PREVIEW: Find = ['renders', /^(?!.*\.partial\.mp4$).* preview 720p - .*\.mp4$/i, 'Watch the preview', 'open']
const FINAL: Find = ['renders', MASTER, 'Watch it', 'open']
/** The mix, and a preview made after it: the only versions that have the sound. */
const MIX: Find = ['sound', /^final\.mp4$/i, '▶ Play with your sound', 'play']
const MIXED_PREVIEW: Find = ['renders', PREVIEW[1], MIX[2], 'play']
/** Colour is optional, so it is never the next step: its picture is offered beside whatever is. */
const COLOURS: Find = ['grade', /^choices\.jpg$/i, 'See your colour choices', 'open']

const PANEL: Readonly<Partial<Record<ActionId, Todo>>> = {
  start: { head: '', sub: '', previews: [], go: ['Start a reel', 'Start a new reel in the editor'] },
  record: { head: 'Record your take', sub: "Put the recording in this reel's raw folder.", previews: [],
    go: ['Go: check my setup', "I'm about to record <reel>"] },
  cut: { head: 'Make your cut', sub: 'Ask Claude to cut your recording.', previews: [CUT],
    go: ['Go: make my cut', 'Go ahead with the cut for <reel>'],
    made: { files: [['root', /^cut-board\.config\.json$/]], head: 'Your takes are ready', sub: 'Look at them, pick the ones you like, then press Send.' } },
  tweak: { head: 'Listen to your cut', sub: 'Ask Claude to get your cut ready to hear.', previews: [CUT],
    go: ['Go: let me hear it', 'Go ahead with the cut for <reel>'],
    made: { files: [['work/renders', CUT[1]], ['root', /^tweak-board\.config\.json$/]], head: 'Listen to your cut',
      sub: 'Happy with how it sounds? Press Go. To change it, open Listen.', go: ['Go: it sounds right', 'The cut for <reel> sounds right. Go ahead.'] } },
  beatmap: { head: 'Choose your pictures', sub: 'Ask Claude to pick a picture for each line.', previews: [],
    go: ['Go: choose my pictures', "Go ahead with what's on screen for <reel>"],
    made: { files: [['root', /^beat-map\.config\.json$/]], head: 'Your pictures are ready', sub: 'Claude picked one for each line. Look, change any you like, then press Send.' } },
  sketches: { head: 'Pick the opening look', sub: 'Ask Claude for a few opening looks.', previews: [],
    go: ['Go: pick the look for me', 'Go ahead with the opening look for <reel>'],
    made: { files: [['root', /^sketches\.state\.json$/]], head: 'Your opening looks are ready', sub: 'Look at them and pick one.' } },
  motionreview: { head: 'Make your graphics', sub: 'Ask Claude to build your graphics.', previews: [],
    go: ['Go: build my graphics', 'Go ahead with the graphics for <reel>'],
    made: { files: [['motion/review', /^review\.json$/]], head: 'Your graphics are ready', sub: 'Watch them move, then press Send.' } },
  // The mix itself ends the sound step, so there is rarely one to hear here; the plain cut is never offered in its place.
  sound: { head: 'Add your sound', sub: 'Ask Claude to add effects and music.', previews: [MIX, MIXED_PREVIEW],
    go: ['Go: add my sound', 'Go ahead with the sound for <reel>'],
    made: { files: [['root', /^config\.json$/]], head: 'Your sounds are ready', sub: 'Listen on the sound screen, then press Send.' } },
  master: { head: 'Make your final video', sub: 'Watch the preview first, if there is one. Then press Go.', previews: [PREVIEW, MIX],
    go: ['Go: make my final video', 'Render the master for <reel>'] },
  post: { head: 'Write your caption', sub: 'Your final video is ready.', previews: [FINAL],
    go: ['Write my caption', 'Write the post caption for <reel>'] },
}

type Preview = { file: string; label: string; how: How; mtimeMs: number }

/** The newest file any of the rules matches. `lists`: a reel folder's listing by relative path. */
function previewOf(finds: readonly Find[], lists: Readonly<Record<string, readonly Entry[]>>): Preview | undefined {
  return finds.flatMap(([folder, re, label, how]) => (lists[folder] ?? []).filter(x => x.kind === 'file' && x.size > 0 && re.test(x.name))
    .map(x => ({ file: `${folder}/${x.name}`, label, how, mtimeMs: x.mtimeMs }))).sort((a, b) => b.mtimeMs - a.mtimeMs)[0]
}

// Screens made from an older cut: the hub's ids for them, and the words it tells the user to type for a fresh one
// (boards/hub/hub.js STALE).
const HUB_ID: Readonly<Record<string, BoardId>> = { 'beat-map': 'beatmap', 'tweak-board': 'tweak', 'sound-board': 'sound' }
const FRESH: Readonly<Partial<Record<BoardId, string>>> = { beatmap: "update What's on screen for the new cut",
  tweak: 'rebuild the Tweak Board for the new cut', sound: 'rebuild the Sound Board for the new cut' }

// Screens are called by their step; the three inside What's on screen by the hub's short names.
const SCREEN: Readonly<Partial<Record<BoardId, string>>> = { beatmap: 'Pictures', sketches: 'Opening look', motionreview: 'Watch it move', captions: 'Captions', cover: 'Cover', trials: 'Trial reels' }
const stepName = (b: BoardId) => STAGES[stepOf(b)]!.name
const screenName = (b: BoardId) => SCREEN[b] ?? stepName(b)
const openLabel = (b: BoardId, old: boolean) => `Open ${stepName(b)}${old ? ' (older cut)' : ''}`
const stepWords = (line: string) => BOARDS.reduce((t, b) => t.replaceAll(BOARD_NAME[b], stepName(b)), line)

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
  exec?: (argv: string[]) => Promise<{ exitCode: number; stdout: string }>  // the older-cut check, with `plugin`
  plugin?: string
}

/** The editor's own Python, as .platform.json places it. */
async function editorPython(io: Io, root: string): Promise<string | undefined> {
  const p = parseJson(await settle(io.read(`${root}/${PLATFORM}`)))
  const state = p.status === 'ok' && isRecord(p.value) ? p.value.state_folder : undefined
  if (typeof state !== 'string' || !state) return undefined
  const windows = normPath(state) + '/venv/Scripts/python.exe'
  return io.stat(windows).then(() => windows, () => normPath(state) + '/venv/bin/python')
}

const OLDER_PY = 'import json,sys;sys.path.insert(0,sys.argv[1]);from pathlib import Path;import hub_rows;'
  + 'print(json.dumps(hub_rows.stale_boards(Path(sys.argv[2]))))'

/** The screens made from an older cut, by the hub's own rule (hub_rows.stale_boards), asked once per version of the
 *  files it reads. Unknown (no editor Python, a failed run) is none, and asked again next time. */
function olderCut(io: Io, root: string, dir: string, r: ReelIn | undefined): Promise<BoardId[]> {
  const cuts = r && filesIn(r, 'work').find(x => x.name === 'cuts.json')
  const built = r ? filesIn(r, 'root').filter(x => /^(beat-map\.state|beat-map-selection|config|tweak-board\.config)\.json$/.test(x.name)) : []
  const { exec, plugin } = io
  if (!cuts || !built.length || !exec || !plugin) return Promise.resolve([])
  const key = `${dir}|${[cuts, ...built].map(x => x.mtimeMs).join()}`
  let hit = olderCuts.get(key)
  if (!hit) {
    hit = (async () => {
      const python = await editorPython(io, root)
      if (!python) throw new Error('no editor Python')
      const got = await exec([python, '-X', 'utf8', '-I', '-B', '-c', OLDER_PY, `${plugin}/skills/editor-doctor/scripts`, dir])
      if (got.exitCode !== 0) throw new Error('older-cut check failed')
      return (JSON.parse(got.stdout) as string[]).flatMap(n => HUB_ID[n] ?? [])
    })().catch(() => { olderCuts.delete(key); return [] })
    olderCuts.set(key, hit)
  }
  return hit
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

/** A typed go: the Send it is for. One that names a reel ("... for <reel>") is that reel's and no other's, waiting or
 *  not; a bare go is the newest Send's. */
function goFor<T extends { reel: string; mtimeMs: number }>(text: string, reels: readonly string[], sends: readonly T[]): T | undefined {
  const named = [...reels].sort((a, b) => b.length - a.length)
    .find(n => new RegExp(`\\bfor ${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(text))
  return [...sends].filter(s => named === undefined || s.reel === named).sort((a, b) => b.mtimeMs - a.mtimeMs)[0]
}

/** Since when Go's own reply has run for this reel. A Go with no reel yet (Start a reel) is whatever reel shows. */
const goSince = (reel: string | undefined) => going && (going.reel === undefined || going.reel === reel) ? going.at : undefined

/** The hub's "Older reels": nobody has touched it for a week and it is not posted. It claims no turn and offers no go. */
const isResting = (r: ReelIn | undefined, input: Input) => {
  const reel = r && reelOf(r, input.now, input.baseline, input.acked)
  return !!reel && reel.idle && !reel.finished && !reel.working
}

/** What the panel shows now: the view, what is really next, what can be played or shown, the screens made from an
 *  older cut, and whether Claude is working. */
async function panelNow(io: Io) {
  const { root, vdir, input } = await load(io)
  const v = cockpit(input, picked)
  const id: ActionId = v.state === 'claude' ? v.send!.board : v.state === 'done' ? 'post' : v.main
  const todo = PANEL[id]
  const reel = input.reels.find(r => r.name === v.reel)
  const lists: Record<string, Entry[]> = {}
  if (reel) {
    for (const [folder, l] of Object.entries(reel.lists)) if (l.status === 'ok') lists[folder] = l.value
    for (const folder of new Set(['work/renders', 'grade', ...(todo?.previews ?? []).map(f => f[0])])) {
      const l = await settle(io.list(`${vdir}/${v.reel}/${folder}`))
      if (l.status === 'ok') lists[folder] = l.value
    }
  }
  // No mix, no version with the sound: a preview alone is the voice only.
  const preview = !todo || id === 'sound' && !previewOf([MIX], lists) ? undefined : previewOf(todo.previews, lists)
  const colours = v.state !== 'done' && !v.done[COLOUR_STEP] ? previewOf([COLOURS], lists) : undefined
  const made = !!todo?.made?.files.some(([folder, re]) => (lists[folder] ?? []).some(x => x.kind === 'file' && re.test(x.name)))
  const older = v.reel ? await olderCut(io, root, `${vdir}/${v.reel}`, reel) : []
  // Working: the reel's working note, or a reply Go (or a go on a Send) started. Never while Claude asks something.
  const note = reel?.json[WORKING_FILE]
  const noted = v.state === 'working' && note?.status === 'ok' && isRecord(note.value) ? note.value.started : undefined
  const since = typeof noted === 'number' ? noted : goSince(v.reel)
  const busy = v.state === 'working' || goSince(v.reel) !== undefined
  const resting = !busy && isResting(reel, input)
  return { root, vdir, input, v, id, todo, made, preview, colours, older, since, resting, working: busy && !waiting, asking: busy && waiting }
}

const stop = () => {
  const p = playing
  playing = undefined
  void Promise.resolve(p?.return(undefined as never)).catch(() => {})
}

/** The one place a preview sounds: a hidden player on this computer, ffplay beside the editor's ffmpeg, else a Mac's
 *  afplay (heard from a real panel on Windows, 12.31.26). */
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
/** The same reads, plus the older-cut check. */
const panelIo = ($: EngineInterface): Io => ({ ...sendIo($), plugin: $.plugin.root, exec: argv => $.process.run(argv, { timeoutMs: 15_000 }) })

/** "This one is posted" and "Reopen this reel": the marker the hub writes (boards/hub/hub.js markPosted). */
async function markPosted($: EngineInterface, file: string, done: boolean) {
  const now = new Date(await $.clock.now()), two = (n: number) => String(n).padStart(2, '0')
  const date = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
  await $.fs.write(file, JSON.stringify(done ? { done, date, link: '', note: '' } : { done }))
}

const pending = (input: Input) => input.reels.flatMap(r => openSends(r, input.baseline, input.acked, input.now).map(s => ({ ...s, reel: r.name })))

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
  const python = await editorPython(sendIo($), root)
  if (!python) return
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
    const { input, v, made, preview, colours, older, working } = await panelNow(panelIo($))
    // Redraw when the view or a preview file changed, so files written outside the chat show up; and while Claude is
    // working, so the time so far moves.
    const view = JSON.stringify([v, made, preview, colours, older])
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
      $.ui.toast(`Your ${screenName(s.board)} Send for ${s.reel} is in. Type go.`)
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
      return { text: opened.isPlaced ? 'Opened the Editor Cockpit.' : `The Editor Cockpit couldn't be shown here. ${stepWords(line)}` }
    } catch (x) {
      log('/editor open', x)
      $.ui.toast('Editor Cockpit could not open')
      return { text: 'The Editor Cockpit could not open.' }
    }
  })

  // "Claude is working" counts only a reply this panel's Go started, or a go typed on a waiting Send.
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      const byGo = e.text === pressed?.phrase ? pressed : undefined
      const sent = !byGo && /^go\b/i.test(e.text.trim())
        ? await load(sendIo($)).then(x => goFor(e.text, x.input.reels.map(r => r.name), pending(x.input)), () => undefined) : undefined
      if (byGo || sent) {
        pressed = undefined
        going = { at: await $.clock.now(), reel: byGo ? byGo.reel : sent!.reel }
        $.ui.invalidate('ui.render')
      }
    }
    return next(e)
  })

  on('session.state', async ($, e, next) => {
    waiting = e.status === 'waiting'
    $.ui.invalidate('ui.render')
    return next(e)
  })

  // Main loop only. A skill may have written files: pin the baton again, then the band and the pane redraw.
  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined && going !== undefined) {
      going = undefined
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
    let v: View, older: BoardId[], resting = false
    try {
      const io = panelIo($), { root, vdir, input } = await load(io)
      v = cockpit(input, picked)
      const reel = input.reels.find(r => r.name === v.reel)
      resting = goSince(v.reel) === undefined && isResting(reel, input)
      older = v.reel ? await olderCut(io, root, `${vdir}/${v.reel}`, reel) : []
    } catch (x) { log('read', x); return below }
    if (v.state === 'nothing' || resting) return below
    const { Box, Text, Button, Svg }: any = $.ui.resolve(e)
    const say = (text?: string) => { if (text) void $.prompt.submit({ text, asUser: true }).catch(x => log('press', x)) }
    const busy = v.state === 'working' || goSince(v.reel) !== undefined
    const shownPill = busy ? { ...v, pill: `${clip(v.reel!)} · ${waiting ? 'your turn' : 'Claude is working'}` } : v
    const progress = Box({ key: 'ed-progress', flexDirection: 'column', children: [
      Text({ bold: true, children: ['Editing progress'] }),
      e.surface === 'desktop' ? Svg({ alt: v.alt, width: 230, source: pill(shownPill) })
        : Text({ children: [Text({ color: 'claude', children: [glyphs(v)] }), ` ${shownPill.pill}`] })] })
    const row = Box({ key: 'ed-band', flexDirection: 'row', flexWrap: 'wrap', columnGap: 1, children: [
      progress,
      Button({ key: 'band-next', label: LABELS.next.label, onPress: () => say(act('next', v).phrase) }),
      ...(v.board ? [Button({ key: 'band-board', label: openLabel(v.board, older.includes(v.board)), onPress: () => say(act(v.board!, v).phrase) })] : []),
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
      const io = panelIo($)
      const { root, vdir, input, v, todo, made, preview, colours, older, working, asking, since, resting } = await panelNow(io)
      const desk = e.surface === 'desktop', here = folderKey(root)
      const offNow = await $.store.get('autostartOff').then(x => Array.isArray(x) && x.includes(here), () => false)

      const button = (key: string, id: ActionId, label = act(id, v).label, primary = false) =>
        Button({ key, label, ...(primary ? { variant: 'primary' } : {}), onPress: () => say(act(id, v).phrase) })
      // The main button. What Go puts in the chat is remembered, so its reply counts as "Claude is working".
      const main = (label: string, phrase: string) => row('main-act', [Button({ key: 'main', label, variant: 'primary', onPress: () => {
        pressed = { phrase, reel: v.reel }
        say(phrase)
      } })])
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
      const done = v.state === 'done' && !working && !asking
      const status = Box({ key: 'status', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 2, children: [
        ...(resting ? [] : [Text({ bold: true, color: working ? 'suggestion' : done ? 'success' : 'claude', children: [working ? 'Claude is working' : done ? 'Done' : 'Your turn'] })]),
        ...(v.reel ? [Text({ dimColor: true, children: [clip(v.reel, 40)] })] : [])] })
      const name = v.cur < 0 ? '' : STAGES[v.cur]!.name
      // What is really next: the words, and the main button (a message to Claude, or the screen that waits).
      // A Send made from an older cut gets no go either: the fresh screen is asked for first.
      const next = v.state === 'claude' ? v.send!.board : v.board
      const stale = next && older.includes(next) ? next : undefined
      const yours: { head: string; sub: string[]; go?: { label: string; phrase: string }; open?: BoardId } =
        stale ? { head: 'Your cut changed', sub: ['This was made from an older cut. Update it first.'],
          go: { label: 'Go: update it for the new cut', phrase: `${FRESH[stale]} of ${v.reel}` } }
        : v.state === 'claude' ? { head: 'Your Send is ready', sub: ['Press Go and Claude picks it up.', 'Nothing happens until then.'],
          go: { label: 'Go: use my Send', phrase: act('send', v).phrase! } }
        : v.state !== 'yours' || !todo ? { head: v.head, sub: v.sub,
          go: { label: PANEL.start!.go[0], phrase: PANEL.start!.go[1] } }
        : (() => {
          const at = made ? todo.made! : todo
          const words = made ? preview && todo.made!.go : todo.go
          return { head: at.head, sub: [at.sub, ...v.sub.slice(1)], go: words && { label: words[0], phrase: fill(words[1], v.reel) },
            open: words ? undefined : v.board }
        })()
      // The sound step, or a Sound Send waiting, with nothing that has the sound in it.
      if ((v.state === 'claude' ? v.send!.board === 'sound' : v.state === 'yours' && v.main === 'sound') && !preview && !stale)
        yours.sub = [...yours.sub, 'No version with your sound yet.']
      if (resting) Object.assign(yours, { head: 'Resting for a while', sub: ['Open it to pick it up, or mark it posted.'], go: undefined, open: undefined })
      const card1 = {
        eyebrow: resting ? 'OLDER REEL' : done ? 'ALL STEPS FINISHED' : v.cur < 0 ? 'EDITOR' : `STEP ${v.cur + 1} OF ${STAGES.length} · ${name.toUpperCase()}`,
        // With no working note the mod only knows Go's reply is running, not what it makes.
        head: asking ? 'Claude has a question' : clip(working ? v.state === 'working' ? v.head : 'Working on your reel' : yours.head, 30),
        sub: (asking ? ['Answer it in the chat.'] : working ? ['Nothing for you to do right now.'] : yours.sub).flatMap(wrap),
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
      } else if (!asking) {
        if (preview?.how === 'play') top.push(row('preview', [
          Button({ key: 'play', label: preview.label, onPress: () => void play($, root, file!).catch(x => log('play', x)) }),
          Button({ key: 'stop', label: 'Stop', onPress: stop })]))
        if (preview?.how === 'open') top.push(row('preview', [
          Button({ key: 'look', label: preview.label, onPress: () => void openFile($, file!).catch(x => log('open', x)) })]))
        if (colours) top.push(row('colour-act', [Button({ key: 'colours', label: colours.label,
          onPress: () => void openFile($, `${vdir}/${v.reel}/${colours.file}`).catch(x => log('open', x)) })]))
        if (yours.go) top.push(main(yours.go.label, yours.go.phrase))
        else if (yours.open) top.push(row('main-act', [button('main', yours.open, openLabel(yours.open, false), true)]))
        if (v.reel && !done && !resting) top.push(Box({ key: 'change-act', flexDirection: 'column', children: [Input({ key: 'change', value: '',
          placeholder: 'Change something? Type it here', submitLabel: 'send', onSubmit: (text: string) => {
            if (text.trim()) say(`For ${v.reel}, at the ${name} step, please change this: ${text.trim()}`)
          } })] }))
        // The step's screen, unless the main button already opens it. A Send waiting: the screen it came from.
        const beside = v.state === 'claude' ? v.send!.board : yours.open ? undefined : v.board
        if (beside) top.push(row('open-act', [button('board', beside, openLabel(beside, older.includes(beside)))]))
        if (done) {
          top.push(row('done-act', [button('caption', 'post')]))
          const others = input.reels.filter(r => r.name !== v.reel).map(r => reelOf(r, input.now, input.baseline, input.acked))
            .sort((x, y) => (y.activity ?? -1) - (x.activity ?? -1)).slice(0, 3)
          if (others.length) top.push(card('recent', 'Your recent reels', Box({ flexDirection: 'column', children: others.map(r =>
            Text({ children: [`${clip(r.name)}  `, Text({ dimColor: true, children: [r.finished ? 'Done' : r.working ? 'Claude is working' : r.idle ? 'Older reel' : `Your turn · ${STAGES[r.cur]!.name}`] })] })) })))
        }
      }

      // Everything else the pane has, one press away.
      const extra: unknown[] = []
      if (more) {
        extra.push(row('quick', [button('hub', 'hub'), button('next', 'next'), Button({ key: 'switch', label: LABELS.switch.label, onPress: switchReel })]))
        extra.push(card('progress', 'Editing progress', desk ? Svg({ alt: v.alt, source: stepper(v, true), isInteractive: true })
          : Text({ children: [Text({ color: 'claude', children: [glyphs(v)] }), v.cur < 0 ? '' : ` ${name}`] })))
        // Each board marked: ✓ its step done, ● the current step's board.
        extra.push(card('boards', 'Screens', row('board-row', BOARDS.map(b =>
          button(`board-${b}`, b, `${screenName(b)}${v.done[stepOf(b)] ? ' ✓' : v.board === b ? ' ●' : ''}${older.includes(b) ? ' (older cut)' : ''}`)))))
        if (v.state === 'done' || resting || v.state === 'yours' && v.main === 'post') extra.push(row('posted-act', [Button({ key: 'posted',
          label: v.state === 'done' ? 'Reopen this reel' : 'This one is posted',
          onPress: () => void (async () => {
            await markPosted($, `${vdir}/${v.reel}/reel-done.json`, v.state !== 'done')
            picked = v.reel   // stay on it, so Done (and Reopen) show
            $.ui.invalidate('ui.render')
          })().catch(() => $.ui.toast("Couldn't save that. Try it in the hub.")) })]))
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
