// Pure data layer for the Editor Cockpit: no engine calls, no I/O. register.ts lists the reel folders, reads the few
// JSON files the stage rules need, runs ffprobe on a master candidate, and passes it all in with $.clock.now();
// everything below turns that into the view the pane, the band and the status line draw.

// ---------------------------------------------------------------- reads ------

/** One file or folder read: what it held, that it is not there, or that it could not be read (and why). */
export type Read<T> = { status: 'ok'; value: T } | { status: 'missing' } | { status: 'unreadable'; reason: string }
export const ok = <T>(value: T): Read<T> => ({ status: 'ok', value })
export const missing = <T>(): Read<T> => ({ status: 'missing' })
export const unreadable = <T>(reason: string): Read<T> => ({ status: 'unreadable', reason })

/** A text read parsed as JSON; text that does not parse is unreadable, never an empty object. */
export function parseJson<T>(r: Read<string>): Read<T> {
  if (r.status !== 'ok') return r
  try { return ok(JSON.parse(r.value) as T) } catch { return unreadable('not valid JSON') }
}

/** A directory entry as $.fs.list gives it (FsEntry fits): size and mtimeMs are a file's own, 0 for a folder. */
export type Entry = { name: string; kind: string; size: number; mtimeMs: number; isLink?: boolean }

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

// ---------------------------------------------------------------- paths ------

/** Backslashes to `/`, a Git Bash `/c/...` to `C:/...`, no trailing slash. */
export function normPath(p: string): string {
  // ponytail: a one-letter top folder (`/c/...`) is read as a drive; a real Linux `/c/` path would be misread.
  return p.replace(/\\/g, '/').replace(/^\/([a-zA-Z])(?=\/|$)/, (_, d: string) => `${d.toUpperCase()}:`)
    .replace(/(?<!^)\/+$/, '')
}

/** A folder as the store keys it: normalised and lower case (Windows paths ignore case). */
export const folderKey = (p: string) => normPath(p).toLowerCase()

/** The home folder: HOME, else USERPROFILE (stock Windows sets only the second). */
export function homeDir(env: { HOME?: string; USERPROFILE?: string }): string | undefined {
  const h = env.HOME || env.USERPROFILE
  return h ? normPath(h) : undefined
}

/** Fixed paths under the workspace root (the editor's scripts hardcode the `editor` folder for both). */
export const CONFIG = 'editor/editor.config.json'
export const PLATFORM = 'editor/.platform.json'

/** The videos folder, relative to the workspace: `paths.videos`, else `videos`. An absolute path, one with `:`, or one
 *  with an empty, `.` or `..` segment falls back to `videos` (board_sync.py's workspace_paths refuses the same). */
export function videosDir(config: Read<unknown>): string {
  const v = config.status === 'ok' && isRecord(config.value) && isRecord(config.value.paths) ? config.value.paths.videos : undefined
  if (typeof v !== 'string' || !v) return 'videos'
  // Read as board_sync.py reads it (PurePosixPath): empty and `.` segments drop out.
  const p = v.replace(/\\/g, '/'), segs = p.split('/').filter(s => s !== '' && s !== '.')
  return p.startsWith('/') || p.includes(':') || segs.includes('..') || !segs.length ? 'videos' : segs.join('/')
}

// ---------------------------------------------------------------- reels ------

// board_server.py's REEL: its first character already rules out a leading dot.
const REEL = /^[A-Za-z0-9_][A-Za-z0-9_. -]{0,119}$/
export const isReelName = (n: string) => REEL.test(n) && !/[. ]$/.test(n)

/** The reels: real folders (not links) directly in the videos folder whose names a board can open. */
export function reelNames(videos: Read<Entry[]>): string[] {
  return videos.status !== 'ok' ? []
    : videos.value.filter(x => x.kind === 'dir' && !x.isLink && isReelName(x.name)).map(x => x.name).sort()
}

/** The folders of a reel the stage rules and its activity look in; `root` is the reel folder itself. */
export type Folder = 'root' | 'raw' | 'work' | 'renders' | 'sound' | 'motion/review'
export const FOLDERS: readonly Folder[] = ['root', 'raw', 'work', 'renders', 'sound', 'motion/review']
export type Probe = 'video' | 'novideo' | 'unknown'
/** One reel as register.ts gathered it: its folder listings, the reel-root JSON files the rules read (missing when not
 *  listed), and ffprobe's answer per master candidate in renders/ (by file name). */
export type ReelIn = { name: string; lists: Record<Exclude<Folder, 'motion/review'>, Read<Entry[]>> & Partial<Record<'motion/review', Read<Entry[]>>>; json: Record<string, Read<unknown>>; probe: Record<string, Probe> }

// Atomic writes leave `*.tmp`, state backups `*.prev`: never an artifact, never activity.
const IGNORED = /\.(tmp|prev)$/i
/** A reel folder's files as the rules see them: files only, *.tmp and *.prev left out. */
export const filesIn = (r: ReelIn, f: Folder): Entry[] => {
  const l = r.lists[f]
  return l?.status === 'ok' ? l.value.filter(x => x.kind === 'file' && !IGNORED.test(x.name)) : []
}

// ---------------------------------------------------------------- stages -----

export type BoardId = 'cut' | 'tweak' | 'beatmap' | 'sketches' | 'motionreview' | 'sound' | 'grade'
  | 'captions' | 'cover' | 'trials'   // a Send, no screen of their own in the pane (not in BOARDS)
/** The seven fixed board buttons, in order (Cockpit spec, H-R29): never read from boards.json. */
export const BOARDS: readonly BoardId[] = ['cut', 'tweak', 'beatmap', 'sketches', 'motionreview', 'sound', 'grade']
export const BOARD_NAME: Readonly<Record<BoardId, string>> = {
  cut: 'Cut Board', tweak: 'Tweak Board', beatmap: "What's on screen", sketches: 'Sketches', motionreview: 'Motion review', sound: 'Sound Board', grade: 'Grade Board',
  captions: 'Look Picker', cover: 'Cover Picker', trials: 'Trial reels',
}

/** A stage's done rule. `in` or its optional `or`: a file in that reel folder whose name matches (`video`: also size > 0 and ffprobe did
 *  not say "no video"). `applied`: at least one reel-relative output is as new as the matched file.
 *  `json`: that reel-root JSON parses to an object that passes `when`, or its JSON `or` does.
 *  `notOlderThan`: its file is at least as new as the named reel-relative review, if present.
 *  An unreadable primary JSON or an unknown absence blocks the alternative. `never`: no artifact. */
export type Rule =
  | { in: Folder; match: RegExp; video?: true; applied?: readonly string[]; or?: { in: Folder; match: RegExp; after?: string } }
  | { json: string; when: (v: Record<string, unknown>) => boolean; notOlderThan?: string;
      or?: { json: string; when: (v: Record<string, unknown>) => boolean } }
  | { never: true }

export type ActionId = 'start' | 'next' | 'hub' | 'switch' | 'record' | BoardId | 'master' | 'post' | 'send' | 'cockpit'

/** One thing to do. A step of the seven holds one or more parts, each with its own done rule. */
export type Part = {
  name: string; step: number   // the index in STEP_NAMES this part belongs to
  rule: Rule; action: ActionId; board?: BoardId
  optional?: true      // Colour: never the main move, never blocks what follows, drawn dashed
  again?: string       // the words when a re-cut (a new cut list) means this part needs another look
  head: string; sub: string   // the hero card in your turn at this part (the head's last word is drawn in coral)
  baton?: string       // the status line's words when the part has no board
}
export type Stage = { name: string; short: string; optional?: true; board?: BoardId; parts: readonly Part[] }

/** The ruled final master: `renders/<Reel> Master - MM.DD.YY.mp4` (H-S15a-4). Only files directly in renders/ count. */
export const MASTER = /^.+ master - \d{2}\.\d{2}\.\d{2}\.mp4$/i

const sentWithoutScenes = (s: Record<string, unknown>): boolean => s.sent_at != null && Array.isArray(s.beats)
  && s.beats.every(b => isRecord(b) && b.scene == null)

const motionApproved = (s: Record<string, unknown>): boolean => Array.isArray(s.sections)
  && s.sections.length > 0 && s.sections.every(section => isRecord(section) && section.leave === true)

const motionNone = (s: Record<string, unknown>): boolean => s.none === true && Array.isArray(s.sections)
  && s.sections.length === 0

/** The seven steps, the one list every screen uses (boards/beat-map/top-strip.js has the same names). */
export const STEP_NAMES: readonly string[] = ['Record', 'Cut', 'Listen', 'Colour', "What's on screen", 'Sound', 'Finish']
const STEP_SHORT = ['Record', 'Cut', 'Listen', 'Colour', 'Screen', 'Sound', 'Finish']

// The hub may change entries: each rule is one small data entry. hub_rows.py reads this block as text.
export const PARTS: readonly Part[] = [
  { name: 'Record', step: 0, rule: { in: 'raw', match: /\.(mp4|mov|m4v|mkv)$/i, or: { in: 'root', match: /^RAW\.mp4$/ } }, action: 'record',
    head: 'Record your take', sub: "Put the recording in this reel's raw folder.", baton: 'record' },
  { name: 'Cut', step: 1, rule: { in: 'work', match: /^(cuts|edl)\.json$/ }, action: 'cut', board: 'cut',
    head: 'Review the cut', sub: 'Pick the takes on the Cut Board, then press Send.' },
  { name: 'Listen', step: 2, rule: { in: 'root', match: /^tweak-selection\.json$/, applied: ['work/cuts.json', 'work/edl.json'], or: { in: 'root', match: /^beat-map\.state\.json$/, after: 'work/cuts.json' } }, action: 'tweak', board: 'tweak',
    head: 'Listen to the cut', sub: 'Play it on the Tweak Board, then press Send.', again: 'Listen to the cut again.' },
  { name: 'Colour', step: 3, rule: { in: 'root', match: /^grade-(choice|selection)\.json$/ }, action: 'grade', board: 'grade', optional: true,
    head: 'Pick a colour', sub: 'Optional: pick a colour in chat or on the Grade Board.' },
  { name: 'Pick the pictures', step: 4, rule: { json: 'beat-map.state.json', when: s => s.sent_at != null }, action: 'beatmap', board: 'beatmap',
    head: "Check what's on screen", sub: 'Claude picks a picture for each line. Change any, then press Send.', again: 'Check your pictures again.' },
  { name: 'Opening look', step: 4, rule: { json: 'sketches.state.json', when: s => !!s.locked_at, or: { json: 'beat-map.state.json', when: sentWithoutScenes } }, action: 'sketches', board: 'sketches',
    head: 'Pick the opening look', sub: 'Pick one on the Sketches board and press Lock this look.' },
  { name: 'Watch it move', step: 4, rule: { json: 'motion-review-selection.json', when: motionApproved, notOlderThan: 'motion/review/review.json', or: { json: 'motion-review-selection.json', when: motionNone } }, action: 'motionreview', board: 'motionreview',
    head: 'Watch it move', sub: 'Claude builds your graphics. Watch them on the Motion review board, then press Send.', again: 'Watch your graphics again.' },
  { name: 'Sound', step: 5, rule: { in: 'root', match: /^sound-selection\.json$/, or: { in: 'sound', match: /^final\.mp4$/ } }, action: 'sound', board: 'sound',
    head: 'Check the sound', sub: 'Play it on the Sound Board, then press Send.', again: 'Check the sound again.' },
  { name: 'Final video', step: 6, rule: { in: 'renders', match: MASTER, video: true }, action: 'master',
    head: 'Make the final video', sub: 'Everything is checked. Claude can make the final video.', baton: 'render the master', again: 'Make your final video again.' },
  { name: 'Post', step: 6, rule: { json: 'reel-done.json', when: s => s.done === true }, action: 'post',
    head: 'Post the reel', sub: 'The final video is ready. Write the caption and post it.', baton: 'post' },
]

export const STAGES: readonly Stage[] = STEP_NAMES.map((name, i) => {
  const own = PARTS.filter(p => p.step === i), board = own.find(p => p.board)?.board
  return { name, short: STEP_SHORT[i]!, parts: own, ...(board ? { board } : {}), ...(own.every(p => p.optional) ? { optional: true as const } : {}) }
})
/** The step a board belongs to (What's on screen has three boards; captions sit there, cover and trials in Finish). */
export const stepOf = (b: BoardId): number =>
  PARTS.find(p => p.board === b)?.step ?? (b === 'captions' ? 4 : b === 'cover' || b === 'trials' ? 6 : -1)

/** The reel-root marker the hub's "This one is posted" button (or Claude) writes: {done, date, link?, note?}. */
export const DONE_FILE = 'reel-done.json'
/** The reel-root note that something is being made: {what, started, beat} (ms). _shared/working.py writes it and
 *  rewrites `beat` while it runs; a beat older than WORKING_MS means the writer is gone. */
export const WORKING_FILE = 'working.json'
export const WORKING_MS = 120_000

/** The reel-root JSON files the rules read: register.ts reads these, and only when the reel folder lists them. */
export const JSON_FILES: readonly string[] = [...new Set(PARTS.flatMap(s =>
  'json' in s.rule ? [s.rule.json, ...(s.rule.or ? [s.rule.or.json] : [])] : []).concat(WORKING_FILE, 'sound-selection.json'))]

/** The files in renders/ ffprobe is asked about: a master by name, more than 0 bytes. */
export const masterCandidates = (r: ReelIn): Entry[] => filesIn(r, 'renders').filter(x => MASTER.test(x.name) && x.size > 0)

/** ffprobe's answer: output naming a video stream = video; ran fine with none = novideo; failed = unknown. */
export const probeOf = (r: { exitCode: number; stdout: string }): Probe =>
  /video/.test(r.stdout) ? 'video' : r.exitCode === 0 ? 'novideo' : 'unknown'

export function isDone(rule: Rule, r: ReelIn): boolean {
  if ('never' in rule) return false
  if ('json' in rule) {
    const j = r.json[rule.json]
    if (!j || j.status === 'unreadable') return false
    if (j.status === 'missing' && (r.lists.root.status !== 'ok'
      || r.lists.root.value.some(x => x.name === rule.json))) return false
    const reviewFolder = rule.notOlderThan?.slice(0, rule.notOlderThan.lastIndexOf('/')) as Folder | undefined
    const fresh = !rule.notOlderThan || (mtimeAt(r, rule.json) !== undefined
      && !!reviewFolder && r.lists[reviewFolder]?.status !== 'unreadable'
      && mtimeAt(r, rule.json)! >= (mtimeAt(r, rule.notOlderThan) ?? -Infinity))
    return (j.status === 'ok' && isRecord(j.value) && rule.when(j.value) && fresh) || !!rule.or && isDone(rule.or, r)
  }
  // `or` stands in only when the rule has no file at all: an ear pass still waiting on its recut stays open, and a
  // reel signed off without the Tweak Board is past it once its Beat Map is built from this cut (no older than `after`).
  const found = filesIn(r, rule.in).filter(x => rule.match.test(x.name))
  return found.some(x => (!rule.applied || rule.applied.some(p => (mtimeAt(r, p) ?? -Infinity) >= x.mtimeMs))
    && (!rule.video || (x.size > 0 && r.probe[x.name] !== 'novideo')))
    || !found.length && !!rule.or && filesIn(r, rule.or.in).some(x => rule.or!.match.test(x.name)
      && (!rule.or!.after || x.mtimeMs >= (mtimeAt(r, rule.or!.after) ?? Infinity)))
}

// ---------------------------------------------------------------- sends ------

/** The Send files (H-UI-2; Beat Map and Sketches added by H-S15a-7), flat at the reel root, each its board's;
 *  `downstream` (relative to the reel) is what Claude makes from it: a Send older than its newest downstream file has
 *  been acted on. A Send with no downstream file stays open until its ack. */
export const SENDS: readonly { file: string; board: BoardId; downstream: readonly string[] }[] = [
  { file: 'cut-selection.json', board: 'cut', downstream: ['work/cuts.json', 'work/edl.json'] },
  { file: 'tweak-selection.json', board: 'tweak', downstream: ['work/cuts.json', 'work/edl.json'] },   // a re-cut
  { file: 'beat-map-selection.json', board: 'beatmap', downstream: ['sketches.state.json'] },   // reel-canvas-build beat-map.md
  { file: 'motion-review-selection.json', board: 'motionreview', downstream: ['motion/review/review.json'] },
  { file: 'sketches-selection.json', board: 'sketches', downstream: [] },
  { file: 'sound-selection.json', board: 'sound', downstream: ['sound/placement.json'] },   // the bake, then the mix (see mixed)
  { file: 'grade-selection.json', board: 'grade', downstream: ['grade.json'] },
  { file: 'look-picker-selection.json', board: 'captions', downstream: ['work/captions.json'] },
  { file: 'cover-picker-selection.json', board: 'cover', downstream: ['cover.json'] },
  { file: 'trials-selection.json', board: 'trials', downstream: [] },
]
export type OpenSend = { file: string; board: BoardId; mtimeMs: number }

const mtimeAt = (r: ReelIn, rel: string): number | undefined => {
  const i = rel.lastIndexOf('/'), f = (i < 0 ? 'root' : rel.slice(0, i)) as Folder, n = i < 0 ? rel : rel.slice(i + 1)
  return filesIn(r, f).find(x => x.name === n)?.mtimeMs
}

/** A Send this old is retired once the reel has moved past it: a later board's Send, or a finished render. Younger
 *  Sends never retire this way, so a render or a later board can't hide one just made. Grade is out of the order:
 *  it is offered early, so only its grade.json or a render settles it. */
export const RETIRE_MS = 2 * 86_400_000
const ORDER: readonly BoardId[] = ['cut', 'tweak', 'beatmap', 'sketches', 'motionreview', 'sound']

function movedPast(r: ReelIn, board: BoardId): number {
  const i = ORDER.indexOf(board)
  const later = i < 0 ? [] : SENDS.filter(s => ORDER.indexOf(s.board) > i).map(s => mtimeAt(r, s.file) ?? -Infinity)
  const renders = filesIn(r, 'renders').filter(x => /\.mp4$/i.test(x.name) && !/\.partial\.mp4$/i.test(x.name) && x.size > 0)
  return Math.max(-Infinity, ...later, ...renders.map(x => x.mtimeMs))
}

/** The sound Send asked for nothing: no effects and no music. */
function noSound(r: ReelIn): boolean {
  const j = r.json['sound-selection.json']
  return j?.status === 'ok' && isRecord(j.value) && Array.isArray(j.value.cues) && !j.value.cues.length
    && !(isRecord(j.value.bed) && j.value.bed.file)
}

/** An old Send is history, not a job: the sound and picks may have been mixed or used somewhere else. A week after it
 *  was made, or a day after it was read, it stops waiting, unless a mix was started for it and died. */
const SETTLES: readonly BoardId[] = ['sound', 'captions', 'cover', 'trials']
const READ_MS = 86_400_000
function settled(r: ReelIn, file: string, at: number, acked: Record<string, unknown>, now?: number): boolean {
  const ack = acked[`${r.name}/${file}`], read = typeof ack === 'number' && at <= ack
  if (now === undefined || now - at <= (read ? READ_MS : IDLE_MS)) return false
  const j = r.json[WORKING_FILE], note = j?.status === 'ok' && isRecord(j.value) ? j.value : undefined
  return !(file === 'sound-selection.json' && note?.what === 'Mixing the sound' && typeof note.started === 'number' && note.started >= at)
}

/** A mix was made from the Send of `at`: the finished file is newer, and the bake (which dates itself by the Send it
 *  used) did not use an older one. */
function mixed(r: ReelIn, at: number): boolean {
  return (mtimeAt(r, 'sound/final.mp4') ?? -Infinity) >= at && (mtimeAt(r, 'sound/placement.json') ?? Infinity) >= at
}

/** What the person picked on one cut: a later cut list makes such a Send old news (the render would refuse it). */
const OF_ONE_CUT: readonly BoardId[] = ['beatmap', 'motionreview', 'sound']
/** motion_review.py writes its "no graphics" note to the Send's file: it is never the person's Send. */
const isNote = (r: ReelIn, file: string): boolean => {
  const j = r.json[file]
  return file === 'motion-review-selection.json' && j?.status === 'ok' && isRecord(j.value) && motionNone(j.value)
}

/** A Send is open when it is newer than the workspace's baseline, than its ack (`acked['<reel>/<file>']`: it was read)
 *  and than its newest downstream file, and (given `now`) is not retired. No baseline yet: nothing is open. Newest first. */
export function openSends(r: ReelIn, baseline: number | undefined, acked: Record<string, unknown>, now?: number): OpenSend[] {
  if (baseline === undefined) return []
  return SENDS.flatMap(s => {
    const at = mtimeAt(r, s.file)
    if (at === undefined || at <= baseline || isNote(r, s.file)) return []
    if (OF_ONE_CUT.includes(s.board) && (mtimeAt(r, 'work/cuts.json') ?? -Infinity) > at) return []
    const ack = acked[`${r.name}/${s.file}`], read = typeof ack === 'number' && at <= ack
    const down = Math.max(-Infinity, ...s.downstream.map(d => mtimeAt(r, d) ?? -Infinity))
    // Read is not done for the sound: it takes the bake and the mix (a bake dates itself by the Send it used), a
    // final video made since, or a Send that asked for no sound and was read.
    const used = s.board !== 'sound' ? read || at <= down
      : mixed(r, at) || masterCandidates(r).some(x => x.mtimeMs >= at) || read && noSound(r)
    if (used || SETTLES.includes(s.board) && settled(r, s.file, at, acked, now) || (now !== undefined && now - at > RETIRE_MS && movedPast(r, s.board) > at)) return []
    return [{ file: s.file, board: s.board, mtimeMs: at }]
  }).sort((a, b) => b.mtimeMs - a.mtimeMs)
}

// A shell command marks a Send only when it runs one of the editor's own consumer scripts on the exact path that
// script takes. A wrong mark hides something just made; a missed one leaves a harmless reminder: unsure = no mark.
/** Script -> the Send it reads, and the option naming the reel folder ('' = the first argument is the Send file). */
const CONSUMERS: Readonly<Record<string, readonly [string, string]>> = {
  'selection_to_edl.py': ['cut-selection.json', ''], 'tweaks_to_edl.py': ['tweak-selection.json', ''],
  'bake.py': ['sound-selection.json', '--reel'], 'grade_from_selection.py': ['grade-selection.json', '--reel-dir'],
}
/** Cheap test made before any file is touched. */
export const mayReadSend = (command: string) => /(selection_to_edl|tweaks_to_edl|grade_from_selection|bake)\.py/.test(command)

export function sendsReadBy(command: string, root: string, videos: string, reels: readonly string[]): { reel: string; file: string }[] {
  if (command.includes('<<')) return []   // a heredoc's lines are text, not commands
  // The editor's Python is a quoted `$(...)` with quotes inside it; redirections like 2>&1 are not separators.
  const text = command.replace(/"\$\(H=[\s\S]*?\/venv\/(?:Scripts\/python\.exe|bin\/python)"/g, 'python')
    .replace(/\\\r?\n/g, ' ').replace(/\d?>&\d/g, ' ').trim()
  const parts: { words: string[]; sep: string }[] = [{ words: [], sep: '' }]
  for (const t of text.match(/&&|\|\||[;|&\n]|(?:"[^"]*"|'[^']*'|[^\s;|&"'])+/g) ?? []) {
    if (/^(&&|\|\||[;|&\n])$/.test(t)) { parts[parts.length - 1]!.sep = t; parts.push({ words: [], sep: '' }) }
    else parts[parts.length - 1]!.words.push(t.replace(/["']/g, '').replace(/\\/g, '/'))
  }
  const windows = /^[A-Za-z]:\//.test(root), key = (p: string) => (windows ? p.toLowerCase() : p)
  return parts.flatMap(({ words }, i) => {
    const comment = words.findIndex(w => w.startsWith('#')), w = comment < 0 ? words : words.slice(0, comment)
    const at = w.findIndex(x => Object.hasOwn(CONSUMERS, x.slice(x.lastIndexOf('/') + 1)))
    // The script must be what Python runs, and nothing after it may hide its failure (only `&&` keeps the status).
    if (at < 1 || !/(^|\/)(py|python[0-9.]*)(\.exe)?$/i.test(w[0]!) || !w.slice(1, at).every(x => /^(-[IBuE3]|-X|utf8)$/.test(x))
      || parts.slice(i).some(p => p.sep !== '' && p.sep !== '&&')) return []
    const script = w[at]!.slice(w[at]!.lastIndexOf('/') + 1), [file, option] = CONSUMERS[script]!, args = w.slice(at + 1)
    if (args.some(x => x === '-h' || x === '--help' || x === '--apply')) return []
    const j = option ? args.findIndex(x => x === option || x.startsWith(option + '=')) : 0
    const given = j < 0 ? undefined : !option ? args[0] : args[j] === option ? args[j + 1] : args[j]!.slice(option.length + 1)
    if (!given || given.startsWith('-')) return []
    let path = normPath(given.replace(/^(\.\/)+/, ''))
    if (!/^([A-Za-z]:)?\//.test(path)) {
      if (parts.slice(0, i).some(p => /^(cd|pushd|set-location)$/i.test(p.words[0] ?? ''))) return []   // relative to where?
      path = `${root}/${path}`
    }
    return reels.filter(reel => key(path) === key(option ? `${videos}/${reel}` : `${videos}/${reel}/${file}`))
      .map(reel => ({ reel, file }))
  })
}

/** The prompt's Send lines: the newest few, then a count, so a workspace's history never floods every prompt. */
export const BRIEF_MAX = 3
export function sendBrief(sends: readonly (OpenSend & { reel: string })[]): string {
  if (!sends.length) return ''
  const sorted = [...sends].sort((a, b) => b.mtimeMs - a.mtimeMs), more = sorted.length - BRIEF_MAX
  return [
    'Open editor Sends. Nothing is acted on without the person\'s next message. Wait for their explicit go-ahead.',
    ...sorted.slice(0, BRIEF_MAX).map(s => `${BOARD_NAME[s.board]} Send for ${s.reel}: "${fill(LABELS.send.phrase!, s.reel, BOARD_NAME[s.board])}"`),
    ...(more > 0 ? [`Plus ${more} older open Send${more > 1 ? 's' : ''}, not listed.`] : []),
  ].join('\n')
}

// ---------------------------------------------------------------- reel -------

export const IDLE_MS = 7 * 86_400_000

export type Reel = {
  name: string
  activity?: number    // the newest file mtime in the reel, raw/, work/ and renders/ (none = no activity)
  idle: boolean        // no activity in the last 7 days
  past: boolean[]      // per PARTS: its own rule holds, or later proof shows the reel is beyond it
  done: boolean[]      // per STAGES
  cur: number          // the first step not done, Colour skipped; the last step once the reel is finished
  part: number         // the PARTS index to do next
  finished: boolean    // marked posted (DONE_FILE)
  again: boolean       // the part to do was done on an earlier cut
  working?: string     // what Claude is making right now
  sends: OpenSend[]
  unread: boolean      // a listing or a JSON the rules read could not be read
}

/** The newest file a rule names, whichever side of it holds. */
function proofAt(rule: Rule, r: ReelIn): number {
  if ('never' in rule) return -Infinity
  // A file that only could have proved it does not date the step: the Beat Map rebuilt for a new cut is not a new look.
  if ('json' in rule) return rule.or && !isDone({ ...rule, or: undefined }, r) && isDone(rule.or, r)
    ? proofAt(rule.or, r) : mtimeAt(r, rule.json) ?? -Infinity
  return Math.max(-Infinity, ...[rule, ...(rule.or ? [rule.or] : [])].flatMap(x =>
    filesIn(r, x.in).filter(e => x.match.test(e.name)).map(e => e.mtimeMs)))
}

const CUT = PARTS.findIndex(p => p.name === 'Cut'), LOOK = PARTS.findIndex(p => p.board === 'sketches')
const SOUND = PARTS.findIndex(p => p.board === 'sound'), FINAL = PARTS.findIndex(p => p.action === 'master')

/** Past the cut, a step is done only on the current cut: its own file is no older than the cut list (a cut list saved
 *  again with nothing changed keeps its date: gaps.py, takes.py). Later proof: a finished part means the ones before it
 *  are past (approved in chat, or finished outside the boards), and there the proof must be no older than the last cut
 *  or ear-pass Send either. Colour and the opening look are a look, not a cut; a posted reel stays as it is.
 *  Colour is optional and offered early: never proof, never filled in. */
export function progress(r: ReelIn, now?: number, acked: Record<string, unknown> = {}): Pick<Reel, 'past' | 'done' | 'cur' | 'part' | 'finished' | 'again'> {
  const own = PARTS.map(p => isDone(p.rule, r))
  const finished = own[own.length - 1]!
  const listAt = mtimeAt(r, 'work/cuts.json') ?? mtimeAt(r, 'work/edl.json') ?? -Infinity
  const picked = mtimeAt(r, 'cut-selection.json') ?? -Infinity, soundAt = mtimeAt(r, 'sound-selection.json')
  if (!finished && soundAt !== undefined) {
    const old = settled(r, 'sound-selection.json', soundAt, acked, now)
    own[SOUND] = old || noSound(r) || mixed(r, soundAt) || own[FINAL]! && proofAt(PARTS[FINAL]!.rule, r) >= soundAt
    own[FINAL] &&= old || proofAt(PARTS[FINAL]!.rule, r) >= soundAt   // made before the latest sound choices
  }
  const none = r.json['motion-review-selection.json']
  const changed = PARTS.map((p, i) => {
    if (finished || i <= CUT || p.optional || !p.again) return false
    const at = proofAt(p.rule, r), sent = p.board && mtimeAt(r, SENDS.find(s => s.board === p.board)!.file)
    if (p.board === 'tweak') {   // the ear pass is what made a newer cut: only a new Cut Board Send asks to listen again
      if (picked > at && listAt >= picked) own[i] = false
    } else if (at < listAt && !(p.board === 'motionreview' && none?.status === 'ok' && isRecord(none.value) && motionNone(none.value))) {
      own[i] = false
    }
    const last = sent ?? (at > -Infinity ? at : undefined)   // what was made for this step
    return last !== undefined && last < listAt
  })
  const cutAt = Math.max(-Infinity, ...[mtimeAt(r, 'work/cuts.json') ?? mtimeAt(r, 'work/edl.json'),
    mtimeAt(r, 'cut-selection.json'), mtimeAt(r, 'tweak-selection.json')].filter((t): t is number => t !== undefined))
  const current = PARTS.map(p => proofAt(p.rule, r) >= cutAt)
  const past = PARTS.map((p, i) => own[i]! || !p.optional && (finished
    || PARTS.some((q, j) => j > i && own[j] && !q.optional && (i <= CUT || current[j]!))))
  // The opening look is a part only when Claude drew one to pick (a full-motion reel with no saved style).
  const hasLooks = r.lists.root.status !== 'ok' || r.lists.root.value.some(x => x.name === 'sketches.state.json')
  const due = (i: number) => !past[i] && !(i === LOOK && !hasLooks)
  const done = STAGES.map((s, i) => PARTS.every((p, j) => p.step !== i || (s.optional ? past[j]! : !due(j))))
  const open = STAGES.findIndex((s, i) => !s.optional && !done[i])
  const cur = open < 0 ? STAGES.length - 1 : open
  const next = PARTS.findIndex((p, j) => p.step === cur && due(j)), part = next < 0 ? PARTS.length - 1 : next
  return { past, done, cur, part, finished, again: !past[part] && changed[part]! }
}

export function workingOn(r: ReelIn, now: number): string | undefined {
  const j = r.json[WORKING_FILE]
  if (j?.status !== 'ok' || !isRecord(j.value)) return
  const { what, beat } = j.value
  return typeof what === 'string' && what && typeof beat === 'number' && now - beat < WORKING_MS ? what : undefined
}

export function reelOf(r: ReelIn, now: number, baseline: number | undefined, acked: Record<string, unknown>): Reel {
  // Marking it posted (or saving the hub's layout) is not working on it.
  const times = FOLDERS.flatMap(f => filesIn(r, f).filter(x => x.name !== DONE_FILE && x.name !== 'hub.state.json').map(x => x.mtimeMs))
  const activity = times.length ? Math.max(...times) : undefined
  return {
    name: r.name, activity, idle: activity === undefined || now - activity > IDLE_MS, ...progress(r, now, acked), working: workingOn(r, now),
    sends: openSends(r, baseline, acked, now),
    unread: [...Object.values(r.lists), ...Object.values(r.json)].some(x => x.status === 'unreadable'),
  }
}

// ---------------------------------------------------------------- labels -----

/** Action id -> button label and the phrase it sends as the person's own message (`<reel>`, `<board>` filled in).
 *  Frozen wording. No phrase: the pane acts itself
 *  (Switch reel asks, Cockpit opens the pane). Labels 22 characters at most, "Create" never "Make", no long dashes. */
export const LABELS: Readonly<Record<ActionId, { label: string; phrase?: string }>> = {
  start: { label: 'Start a reel', phrase: 'Start a new reel in the editor' },
  next: { label: "What's next?", phrase: "What's next in editing <reel>?" },
  hub: { label: 'Editor hub', phrase: 'Open my editor hub' },
  switch: { label: 'Switch reel' },
  record: { label: 'Check my setup', phrase: "I'm about to record <reel>" },
  cut: { label: 'Open Cut Board', phrase: 'Open my Cut Board for <reel>' },
  tweak: { label: 'Open Tweak Board', phrase: 'Open my Tweak Board for <reel>' },
  beatmap: { label: "Open What's on screen", phrase: "Open What's on screen for <reel>" },
  sketches: { label: 'Open Sketches', phrase: 'Open my Sketches for <reel>' },
  motionreview: { label: 'Open Motion review', phrase: 'Open my Motion review for <reel>' },
  sound: { label: 'Open Sound Board', phrase: 'Open my Sound Board for <reel>' },
  grade: { label: 'Open Grade Board', phrase: 'Grade <reel>' },   // chat first; the board: the hub tab, or by name
  captions: { label: 'Open Look Picker', phrase: 'Open my Look Picker for <reel>' },
  cover: { label: 'Open Cover Picker', phrase: 'Open my Cover Picker for <reel>' },
  trials: { label: 'Open Trial reels', phrase: 'Open my Trial reels for <reel>' },
  master: { label: 'Render the master', phrase: 'Render the master for <reel>' },
  post: { label: 'Write my caption', phrase: 'Write the post caption for <reel>' },
  send: { label: 'Use my Send', phrase: 'Go ahead with my <board> Send for <reel>' },
  cockpit: { label: 'Cockpit' },
}
/** The pane footer's autostart toggle (store only, no phrase). */
export const TOGGLE = { off: "Don't auto-open here", on: 'Auto-open here' } as const

/** A phrase with its slots filled; with no reel, " <reel>" and " for <reel>" drop out. */
export function fill(phrase: string, reel?: string, board?: string): string {
  const p = board ? phrase.replace(/<board>/g, () => board) : phrase
  return reel ? p.replace(/<reel>/g, () => reel) : p.replace(/ (for )?<reel>/g, '')
}

/** An action as a button: its label and its filled phrase (the Send's board for `send`). */
export function act(id: ActionId, v: { reel?: string; send?: OpenSend }): { label: string; phrase?: string } {
  const a = LABELS[id]
  return a.phrase ? { label: a.label, phrase: fill(a.phrase, v.reel, v.send && BOARD_NAME[v.send.board]) } : { label: a.label }
}

// ---------------------------------------------------------------- view -------

export type Input = {
  now: number
  videos: Read<Entry[]>   // the videos folder's listing
  reels: ReelIn[]
  baseline?: number       // $.store editorBaseline for this workspace
  acked: Record<string, unknown>   // $.store editorAcked
  configFound: boolean    // editor/editor.config.json is there (autostart)
}

export type View = {
  state: 'nothing' | 'yours' | 'claude' | 'working' | 'done'   // claude: a Send waits for the person's go
  reel?: string
  done: boolean[]
  cur: number              // the current step, -1 with no reel
  board?: BoardId          // the next part's board
  send?: OpenSend          // the newest open Send
  main: ActionId
  eyebrow: string; head: string; sub: string[]
  baton: string
  pill: string             // the band's one-line stepper words
  alt: string              // the stepper's words
  latest: string[]         // Switch reel: 3 reels, open ones first, newest activity first
}

export const BATON_NONE = 'Editor: no reel in progress'
export const BATON_UNREAD = "Editor: couldn't read your reels"

/** A name for one line: at most `max` characters, "..." on the end when cut. */
export const clip = (s: string, max = 24) => (s.length <= max ? s : `${s.slice(0, max - 3)}...`)

/** Nothing in the edit, Claude is working, your turn (with or without a Send waiting for your go), or done. The current
 *  reel is the one Switch reel picked while it still exists, else the newest reel that is not idle (an unfinished one
 *  before a finished one), else none. */
export function cockpit(input: Input, picked?: string): View {
  const reels = input.reels.map(r => reelOf(r, input.now, input.baseline, input.acked))
  const byActivity = [...reels].sort((a, b) => Number(a.finished) - Number(b.finished)
    || (b.activity ?? -1) - (a.activity ?? -1) || a.name.localeCompare(b.name))
  const latest = byActivity.slice(0, 3).map(r => r.name)
  const cur = reels.find(r => r.name === picked) ?? byActivity.find(r => !r.idle)
  if (!cur) {
    const bad = input.videos.status === 'unreadable'
    return { state: 'nothing', done: STAGES.map(() => false), cur: -1, main: 'start', latest,
      eyebrow: 'EDITOR', head: 'Nothing in the edit',
      sub: bad ? ["I couldn't read your videos folder.", 'It may still be syncing.'] : ['Drop a recording in and Claude starts the cut.'],
      baton: bad ? BATON_UNREAD : BATON_NONE, pill: 'No reel in the edit', alt: 'No reel in progress' }
  }
  const stage = STAGES[cur.cur]!, part = PARTS[cur.part]!, board = part.board, send = cur.sends[0], name = clip(cur.name)
  const doneNames = STAGES.filter((_, i) => cur.done[i]).map(s => s.name)
  const alt = `Editing progress: ${doneNames.length ? `${doneNames.join(', ')} done; ` : ''}${cur.finished ? 'finished' : `now ${stage.name}`}`
  const note = cur.unread ? ["Some files couldn't be read (may be syncing)."] : []
  const base = { reel: cur.name, done: cur.done, cur: cur.cur, board, latest, alt }
  if (cur.working) return { ...base, state: 'working', main: 'next', eyebrow: `${name} · CLAUDE IS WORKING`, head: cur.working,
    sub: ['Nothing for you to do right now.', ...note], baton: `Claude is working: ${cur.working} (${cur.name})`,
    pill: `${name} · Claude is working` }
  if (send && !cur.finished) {
    const b = BOARD_NAME[send.board]
    return { ...base, state: 'claude', send, main: 'send', eyebrow: `${name} · YOUR TURN`, head: `${b} sent`,
      sub: ['Type go and Claude picks it up.', 'Nothing happens until then.', ...note],
      baton: `Your turn: go for your ${b} Send (${cur.name})`, pill: `${name} · ${b} sent` }
  }
  if (cur.finished) return { ...base, board: undefined, state: 'done', main: 'start', eyebrow: `${name} · DONE`, head: 'This reel is done',
    sub: ['Start the next one when you like.', ...note], baton: `Done (${cur.name})`, pill: `${name} · done` }
  return { ...base, state: 'yours', main: part.action, eyebrow: `${name} · YOUR TURN`,
    head: cur.again ? 'Your cut changed' : part.head, sub: [cur.again ? part.again! : part.sub, ...note],
    baton: `Your turn: ${board ? BOARD_NAME[board] : part.baton} (${cur.name})`, pill: `${name} · ${stage.short} · your turn` }
}
