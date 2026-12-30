// Pure helpers of the SocialCrawl mod (0.4.0, slices 5a–5d, 6a and 3g). No `$` here: register.tsx reads, this file decides.
// Every rule that names the guard mirrors credit-guard.mjs (G) at the line given, so the band never
// disagrees with what the guard enforces.

/** The guard's session id (G:318), applied to `$.session.id()`. */
export function sidOf(id: unknown): string {
  return String(id || 'nosession').replace(/[^a-z0-9_-]/gi, '')
}

/** The guard's revxl folder (G:319-320): SC_REVXL_HOME as given (never trimmed) when it holds more than spaces, else <home>/.claude/revxl. */
export function revxlOf(override: string | undefined, home: string | undefined): string | null {
  if (override && override.trim()) return override
  return home ? `${home}/.claude/revxl` : null
}

/** A call-record line (G:482-485): ts, sid, paths, worst, committed, decision, kind, limit, balance, balanceAt, routine. */
export type Rec = { sid?: unknown; ts?: unknown; paths?: unknown; worst?: unknown; committed?: unknown; decision?: unknown; kind?: unknown; limit?: unknown; balance?: unknown; routine?: unknown }

/** Call decisions written by credit-guard.mjs logCall: pass and deny; 706f39d and earlier wrote allow for counted calls. */
export const CALL_DECISIONS = ['pass', 'deny', 'allow'] as const

/** Only guard call lines count; settlement and future record kinds are passed over. */
export const isCall = (rec: Rec): boolean => CALL_DECISIONS.some(d => d === rec.decision)

/** This sid's newest call line: walks back from the end, skipping a line that doesn't parse (a partial last line). */
export function newestFor(jsonl: string, sid: string): Rec | null {
  const lines = jsonl.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const o: unknown = JSON.parse(lines[i] ?? '')
      if (o && typeof o === 'object' && (o as Rec).sid === sid && isCall(o as Rec)) return o as Rec
    } catch { /* not a whole line */ }
  }
  return null
}

/** This sid's newest valid ledger settlement, independent of the call readers. */
export function settleFor(jsonl: string, sid: string): { usage: number; committed: number; was: number } | null {
  const lines = jsonl.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const o = JSON.parse(lines[i] ?? '') as Record<string, unknown> | null
      if (o?.sid === sid && o.decision === 'settle' && o.kind === 'give-back' &&
        isNum(o.usage) && o.usage >= 0 && isNum(o.committed) && o.committed >= 0 && isNum(o.was) && o.was >= 0) {
        return { usage: o.usage, committed: o.committed, was: o.was }
      }
    } catch { /* not a whole line */ }
  }
  return null
}

/** Positive state Usage proves a ledger read even when the counted total did not change. */
export function usageFor(stateText: string | null, settle: ReturnType<typeof settleFor>): number | null {
  const usage = parseBudget(stateText).usage
  if (isNum(usage) && usage > 0) return usage
  return settle ? (isNum(usage) && usage >= 0 ? usage : settle.usage) : null
}

/** Calls still counted at their full hold, when the state records a whole nonnegative count. */
export function fullOf(stateText: string | null): number | null {
  const full = parseBudget(stateText).full
  return Number.isInteger(full) && (full as number) >= 0 ? full as number : null
}

export const UNKNOWN = 'not checked yet'
export const usageWords = (usage: number | null): string => usage === null ? `Usage: ${UNKNOWN}` : `Usage ${fmt(usage)} cr`
export const USAGE_LINE = (usage: number | null): string => usage === null ? 'Usage: none read yet' : `Usage: ${fmt(usage)} cr read from the ledger so far`

/** The budget file's bytes as G:326 reads them: FF FE is UTF-16LE, else UTF-8 with one EF BB BF dropped. */
export function decodeBytes(base64: string): string {
  const bin = atob(base64)
  if (bin.charCodeAt(0) === 0xff && bin.charCodeAt(1) === 0xfe) {
    let s = ''
    for (let i = 2; i + 1 < bin.length; i += 2) s += String.fromCharCode(bin.charCodeAt(i) | (bin.charCodeAt(i + 1) << 8))
    return s
  }
  const start = bin.charCodeAt(0) === 0xef && bin.charCodeAt(1) === 0xbb && bin.charCodeAt(2) === 0xbf ? 3 : 0
  const bytes = new Uint8Array(bin.length - start)
  for (let i = start; i < bin.length; i++) bytes[i - start] = bin.charCodeAt(i)
  return new TextDecoder('utf-8').decode(bytes)
}

/** The budget file's object (G:1204-1205): garbled JSON, an array, a string or null is no budget. Never throws. */
export function parseBudget(text: string | null): Record<string, unknown> {
  try {
    const o: unknown = JSON.parse(text ?? '')
    if (o && typeof o === 'object' && !Array.isArray(o)) return o as Record<string, unknown>
  } catch { /* no budget */ }
  return {}
}

/** G:1207: a budget number counts only as a whole number from 1 to 20,000. */
export const isBudget = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 20000

/** A missing state file means no spending yet. An invalid total is unknown. */
export function spentOf(stateText: string | null): number | null {
  if (stateText === null) return 0
  const spent = parseBudget(stateText).spent
  return typeof spent === 'number' && Number.isInteger(spent) && spent >= 0 ? spent : null
}

/** The limit the guard applied, from this sid's newest line: a whole number of 1 or more, else null. */
export function recordLimit(last: Rec | null): number | null {
  const l = last && isCall(last) ? last.limit : null
  return Number.isInteger(l) && (l as number) >= 1 ? (l as number) : null
}

/** The guard's automatic cap: a quarter of a usable whole balance, up to 500; otherwise 500. */
export const autoOf = (balance: unknown): number => (typeof balance === 'number' && Number.isFinite(balance) && balance >= 0) ? Math.min(500, Math.floor(Math.floor(balance) / 4)) : 500

/** A saved budget wins; Automatic trusts a call's limit only when its own balance gives that cap. */
export function limitOf(budget: unknown, last: Rec | null): number | null {
  if (isBudget(budget)) return budget
  const limit = recordLimit(last)
  return limit === autoOf(last?.balance) ? limit : null
}

export type Tone = 'success' | 'warning' | 'error'
export type Band = { gauge: string; text: string; warn: string; tone: Tone }
export const DETAILS_LABEL = { closed: 'Details', open: 'Compact' } as const
export const BAND_MODE_KEY = 'band-mode'
export const BAND_MODES = { auto: 'Auto', on: 'Always on', off: 'Off' } as const
export const WAKE_RE = /\bsocial[\s-]?crawl\b/i

/** The band's one row: a 10-cell gauge, this session's spending, and one spending warning. */
export function bandOf(spent: number | null, limit: number | null, last: Rec | null): Band {
  const filled = limit && spent !== null ? Math.min(10, Math.round((spent / limit) * 10)) : 0
  const gauge = '█'.repeat(filled) + '░'.repeat(10 - filled)
  const text = spent === null ? UNKNOWN : limit ? `${Math.max(0, limit - spent)} cr left of ${limit}` : `${spent} cr counted this session · automatic cap`
  if (last && isCall(last) && last.decision === 'deny') return { gauge, text, warn: ` · ⚠ last call refused: ${refusalShort(last.kind)}`, tone: 'error' }
  const left = limit && spent !== null ? limit - spent : 0
  if (limit && left > 0 && left <= Math.max(1, Math.floor(limit * 0.1))) return { gauge, text, warn: ` · ⚠ ${left} cr left`, tone: 'warning' }
  return { gauge, text, warn: '', tone: 'success' }
}

/** The toast for a counted call: `SocialCrawl: <paths> · counted <worst> cr · <committed> / <limit> cr this session`. */
export function toastOf(r: Rec): string {
  const paths = Array.isArray(r.paths) ? r.paths.join(', ') : ''
  const limit = r.limit === null || r.limit === undefined ? '' : ` / ${String(r.limit)}`
  return `SocialCrawl: ${paths} · counted ${String(r.worst)} cr · ${String(r.committed)}${limit} cr this session`
}

/** What the helper printed: only its single JSON line counts; anything else is a failure of the helper. */
export type HelperOut = { ok: true; balance: number } | { ok: false; reason: string }
export function parseHelper(exitCode: number, stdout: string): HelperOut {
  const line = stdout.trim()
  if (exitCode !== 0 || line === '' || line.includes('\n')) return { ok: false, reason: 'helper' }
  try {
    const o = JSON.parse(line) as { ok?: unknown; balance?: unknown; reason?: unknown }
    if (o.ok === true && typeof o.balance === 'number' && Number.isFinite(o.balance)) return { ok: true, balance: o.balance }
    if (o.ok === false && typeof o.reason === 'string') return { ok: false, reason: o.reason }
  } catch { /* not JSON */ }
  return { ok: false, reason: 'helper' }
}

/** 4210 as 4,210. */
export function fmt(n: number): string {
  const [whole = '', frac] = String(n).split('.')
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac === undefined ? '' : `.${frac}`)
}

/** How long: `N min` (< 60), `N h` (< 48 h), else `N days`. */
export function spanOf(ms: number): string {
  const min = Math.floor(ms / 60_000)
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  return h < 48 ? `${h} h` : `${Math.floor(h / 24)} days`
}

/** How long ago: `just now` (< 1 min), else `N min ago`, `N h ago` or `N days ago`. */
export function ageOf(ms: number): string {
  return ms < 60_000 ? 'just now' : `${spanOf(ms)} ago`
}

export const STALE_MS = 30 * 60_000

/** The newest good balance read: the balance, and when the mod got it. */
export type Snap = { balance: number; at: number }

/**
 * The status line (D35): `SC Total Balance: <n> cr (<age>)`, plus ` · ⚠ <warning>` when one applies (stale wins over D10).
 * `fail` is the latest read's failure (null when it succeeded or none has finished). Undefined clears the line.
 */
export function statusOf(snap: Snap | null, fail: string | null, now: number, budget: Record<string, unknown>): string | undefined {
  if (!snap) return fail === null || fail === 'no-key' ? undefined : 'SC Total Balance: unavailable · ⚠ last check failed'
  const age = ageOf(now - snap.at)
  let warn = ''
  if (now - snap.at > STALE_MS) warn = `not updated for ${spanOf(now - snap.at)}`
  else {
    const over: number[] = []
    if (isBudget(budget.sessionBudget) && budget.sessionBudget > snap.balance) over.push(budget.sessionBudget)
    if (over.length) warn = `your ${Math.max(...over)} cr limit is above it`
  }
  return `SC Total Balance: ${fmt(snap.balance)} cr (${age})${warn ? ` · ⚠ ${warn}` : ''}`
}

// ---- The Settings tab (5a-ii, M5: mobile keeps presets; other surfaces also draw Custom).

export const SESSION_PRESETS = [250, 500, 1000, 2000]
export const SESSION_HELP = "The most one session, or one run with no person at the prompt, may spend, as the guard counts it. Automatic = a quarter of your account balance as the guard first read it this session, up to 500; 500 while the guard has no balance it can use."
export const GARBLED = "The settings file couldn't be read; saving will replace it."
export const READ_ERROR = "The settings file couldn't be read just now. Close and reopen this pane to try again."
export const READ_ERROR_LOCKED = "The limit and the transcript setting can't be changed here until it can be read."
export const NOTHING_TO_SAVE = 'Nothing to save: the file already holds this.'
export const PRESS_SET_FIRST = 'Press set beside the Custom box first, then Save.'
export const SAVING = 'Saving…'
export const PANE_FAILED = "SocialCrawl couldn't draw this pane. Close and reopen it."
export const SAVED = 'Saved. Every open session uses it from its next paid call.'
export const BUG_REPORTS_HELP = 'When something fails, this plugin can send a short report to Joe Olive at Engine For Impact, who built it (not to SocialCrawl). A report holds what you asked for, the command Claude ran and the error it gave, the skill and step that failed, a short summary, the time, the plugin and its version, and your name and RevXL client id if they are set. Keys in formats we recognize are removed before it is sent, but a name or folder path inside an error message is not. Your RevXL key is used to sign the report in, and is not part of the report. Claude is told to leave out your notes, contacts, private messages and file contents.'
export const BUG_REPORTS_NOT_SAVED = 'Not saved. Press your choice again.'
export const NO_REPORTS = 'No reports sent yet.'
export const BUG_REPORT_MODES = {
  ask: ['Ask each time', 'Ask each time: you see every report before it goes, and choose Send or Skip.'],
  auto: ['Automatic', 'Automatic: reports go without asking, with the same scrub.'],
  off: ['Off', 'Off: nothing is sent; a copy stays on this computer.'],
} as const

export function sentRows(jsonl: string): string[] {
  const rows: string[] = []
  for (const line of jsonl.split('\n').reverse()) {
    const row = objOf(line)
    if (!row || typeof row.ts !== 'string' || typeof row.plugin !== 'string' || typeof row.summary !== 'string') continue
    const time = Date.parse(row.ts)
    if (!Number.isFinite(time)) continue
    const utc = new Date(time).toISOString().slice(0, 16).replace('T', ' ')
    const text = shown(`${utc} UTC · ${row.plugin} · ${row.summary}`)
    rows.push(Array.from(text).slice(0, 120).join(''))
    if (rows.length === 5) break
  }
  return rows
}
export const OWNER = 'socialcrawl-budget-pane'
export const CUSTOM_BAD = 'A custom limit is a whole number from 1 to 20,000.'
export const LOCK_HELP = "Paid transcripts cost far more than free captions. Blocked stops them before they run; Allowed lets them run and counts a single transcript at one unit's price, a floor, so one that bills many units is counted low; a batch is counted at its ceiling."
export const lockPreselected = (routes: string[]): string => `Not saved yet, so paid transcripts still run until you press Save. Blocked is picked for you because ${routes.some(r => r !== 'groq') ? 'a transcript tool was found on this computer' : 'a Groq key is set'}.`
export const LOCK_UNRECOGNISED = "The saved transcript setting is unrecognised, so transcripts are blocked. Save to fix it."
export const SAVE_BUSY = 'Settings are being saved in another window. Press Save again.'
export function routesFound(routes: string[]): string {
  const tools = routes.filter(r => r === 'yt-dlp' || r === 'whisper')
  const groq = routes.includes('groq')
  return tools.length ? `Found on this computer: ${tools.join(', ')}${groq ? '; a Groq key is set' : ''}` : groq ? 'A Groq key is set' : 'No free transcript tool found on this computer'
}

/** Custom accepts digits or grouped thousands, within G's budget range. */
export function customOf(text: string): number | null {
  const s = text.trim()
  const n = Number(s.replace(/,/g, ''))
  return /^(?:\d+|\d{1,3}(,\d{3})+)$/.test(s) && isBudget(n) ? n : null
}

export type Lock = 'block' | 'allow'

/** The transcript lock mirrors G's transcript-locked check, including a file that is not an object. */
export function storedLock(b: Record<string, unknown>, garbled: boolean): 'block' | 'allow' | 'unset' | 'unrecognised' | 'unreadable' {
  if (garbled) return 'unreadable'
  if (!Object.prototype.hasOwnProperty.call(b, 'transcripts')) return 'unset'
  if (b.transcripts === 'block') return 'block'
  return typeof b.transcripts === 'string' && /^allow$/.test(b.transcripts) ? 'allow' : 'unrecognised'
}

/** The helper's single routes line: known labels only, once each, in the helper's order. */
export function parseRoutes(exitCode: number, stdout: string): string[] | null {
  const line = stdout.trim()
  if (exitCode !== 0 || !line || line.includes('\n')) return null
  try {
    const o = JSON.parse(line) as { ok?: unknown; routes?: unknown }
    const routes = o.routes
    if (o.ok === true && Array.isArray(routes)) return ['yt-dlp', 'whisper', 'groq'].filter(x => routes.includes(x))
  } catch { /* not a routes answer */ }
  return null
}

/** A press wins; an unset lock preselects Blocked only when a free route was found. */
export function lockPick(pressed: Lock | undefined, stored: ReturnType<typeof storedLock>, routes: string[] | null): Lock {
  return pressed ?? (stored === 'allow' || (stored === 'unset' && !routes?.length) ? 'allow' : 'block')
}

/** Save fixes an unrecognised value or a route preselection; H supplies block for a fresh unreadable file. */
export function lockToSend(pressed: Lock | undefined, stored: ReturnType<typeof storedLock>, routes: string[] | null): Lock | undefined {
  const want = lockPick(pressed, stored, routes)
  return (pressed !== undefined && stored !== want) || (pressed === undefined && (stored === 'unrecognised' || (stored === 'unset' && !!routes?.length))) ? want : undefined
}

export const STYLES = ['Chips', 'Lantern rows', 'Cards'] as const
export type Style = (typeof STYLES)[number]
export const APPEARANCE_KEY = 'appearance'
export const APPEARANCE_HELP = 'How the Lookups and Suggested buttons are drawn. Changes at once; no Save needed.'
export const styleOf = (v: unknown): Style => STYLES.find(x => x === v) ?? 'Lantern rows'

export const HOW_IT_WORKS: readonly { title: string; text: string }[] = [
  { title: 'The band', text: "The band above the prompt shows the credits left of your session limit, or the credits counted so far when no limit is known yet. Usage sits beside it once the guard has read some. The Open SocialCrawl button opens this pane." },
  { title: 'What the limit counts', text: "Before a call runs the guard holds its counted price against the session total, and a call the guard refuses holds nothing. Usage is what SocialCrawl's ledger shows charged on the endpoints this session called while those calls were open, so it can include other spending on the account." },
  { title: 'When credits come back', text: "No sooner than about two minutes after a call returns, and only once the ledger shows a charge on that endpoint this session, the guard can swap a finished call's hold for what was charged; until then the band can read high, a call with no charge there keeps its hold until one appears, and a ledger read can also push the total up. A call that fails, is interrupted, runs in the background, or is piped or chained keeps its hold and can count its hold and its charge together for the rest of the session; nothing comes back without a key, or after three failed ledger reads in a row. A charge the vendor records more than about 2 minutes after its call returns can be counted late, or not at all, so the band can also read low." },
  { title: 'Lookups', text: 'Press a call to see what it does and what it needs. Fill in its box, then press Run: your priced pick goes into the chat as your own message. A call that needs nothing runs as soon as you press Run.' },
  { title: 'Combos', text: "Research packages on the Lookups tab, of one or more calls. Press one to see what it does and say what it's about, then press Run: Claude asks for anything missing and shows the price before it runs." },
  { title: 'Suggested', text: "A few picks based on your brand notes, your last few prompts and this session's calls. After you first open this tab it refreshes as the session goes on, and each refresh is one small model call that reads them." },
  { title: 'Round-up', text: "This session's calls and the files they saved. Summarize asks Claude to write up what was pulled and to make no new calls." },
  { title: 'Session credit limit', text: "The most a new call may take the session's total to: the holds still counted plus Usage. A call whose counted price would take the total past it is refused before it runs, and if a ledger read lifts the total past it, every call the guard counts above 0 is refused." },
  { title: 'Transcript endpoints', text: "Blocked refuses transcript calls before they run, and the guard refuses any call whose address is written in an odd encoding. Allowed lets them run and counts a single transcript at one unit's price, a floor, so one that bills many units is counted low; a batch is counted at its ceiling." },
  { title: 'Appearance', text: 'How the buttons on Lookups and Suggested are drawn. It changes nothing about what they do or cost.' },
  { title: 'More options', text: "Each section's More options lists the rest of its platforms' calls, and More platforms lists every other site's calls. Press one, add a handle, link or phrase if you have one, then press Run: Claude makes that one call and asks you for anything else it needs. Calls under \"Price depends on the request\" can't run from here, and neither can transcript calls while they're blocked." },
]

/** The budget file's object, or null when its text is garbled JSON, an array, a string or null. */
export function objOf(text: string): Record<string, unknown> | null {
  try {
    const o: unknown = JSON.parse(text)
    if (o && typeof o === 'object' && !Array.isArray(o)) return o as Record<string, unknown>
  } catch { /* garbled */ }
  return null
}

/** One budget choice. `session` null is Automatic (no sessionBudget key, D32). */
export type Choice = { session: number | null }

/** The file's choice as the guard reads it (G:1207-1214): a number that isn't valid is unset. Any other key, an old
 *  routines block included, is never read (D55). */
export function choiceOf(b: Record<string, unknown>): Choice {
  return { session: isBudget(b.sessionBudget) ? b.sessionBudget : null }
}

/** The helper's argument: sessionBudget when the pending choice differs from the file (always when the file is
 *  garbled, so the fresh file gets the owned key), or null when nothing differs. */
export function changesOf(p: Choice, saved: Choice, garbled: boolean, lock?: Lock): Record<string, unknown> | null {
  const sent: Record<string, unknown> = {}
  if (garbled || p.session !== saved.session) sent.sessionBudget = p.session
  if (lock !== undefined) sent.transcripts = lock
  return Object.keys(sent).length ? sent : null
}

/** The read-back: the file holds what was sent (sessionBudget gone for Automatic). */
export function holds(b: Record<string, unknown>, sent: Record<string, unknown>): boolean {
  return !('sessionBudget' in sent && (sent.sessionBudget === null ? 'sessionBudget' in b : b.sessionBudget !== sent.sessionBudget)) &&
    !('transcripts' in sent && b.transcripts !== sent.transcripts)
}

/** The helper's line after a save: ok only as its single JSON line with ok true; anything else is a failure. */
export function parseWrite(exitCode: number, stdout: string): { ok: true } | { ok: false; reason: string } {
  const line = stdout.trim()
  if (exitCode !== 0 || line === '' || line.includes('\n')) return { ok: false, reason: 'helper' }
  try {
    const o = JSON.parse(line) as { ok?: unknown; reason?: unknown }
    if (o.ok === true) return { ok: true }
    if (o.ok === false && typeof o.reason === 'string') return { ok: false, reason: o.reason }
  } catch { /* not JSON */ }
  return { ok: false, reason: 'helper' }
}

const WHY: Record<string, string> = {
  invalid: 'the helper refused that choice. Pick again and press Save.',
  write: "the settings file couldn't be written. Press Save again.",
  readback: "the settings file didn't read back as chosen. Press Save again.",
  helper: "the save helper didn't give a usable answer. Press Save again.",
}
export const notSaved = (reason: string) => Object.prototype.hasOwnProperty.call(WHY, reason) ? `Not saved: ${WHY[reason]}` : 'Not saved. Press Save again.'
export const aboveBalance = (balance: number) => `⚠ This is above your ${fmt(balance)} cr balance.`
export const belowSpent = (spent: number) => `⚠ This session has already counted ${fmt(spent)} cr; a limit this low stops further counted calls in this session.`

/** The D10 and below-spent warnings for a pending choice, in the pane's order. */
export function warningsOf(p: Choice, balance: number | null, spent: number | null): string[] {
  const out: string[] = []
  if (balance !== null && p.session !== null && p.session > balance) out.push(aboveBalance(balance))
  if (spent !== null && p.session !== null && p.session <= spent) out.push(belowSpent(spent))
  return out
}

// ---- The Endpoints and Combos tabs (5b, D22, D42, D43). A press is the person's pick of one priced call or package,
// sent as their prompt. Prices come from costs.json `range`, never `credits` (price.mjs:8-12); register.tsx reads the
// JSON files with $.fs.read and hands the parsed objects here.

/** What the first box of a call holds, and so which parameter it fills. */
export type Kind = 'handle' | 'url' | 'query' | 'region' | 'none' | 'channel' | 'company' | 'ad' | 'urls' | 'keyword' | 'input' | 'text' | 'endpoint'
/** `what` is the drawer's plain line; `ask` and `eg` are its box's label and example; `also` is a second required box. */
export type Endpoint = { group: string; call: string; name: string; kind: Kind; what: string; ask: string; eg: string; also?: { param: string; ask: string; eg: string } }

const ep = (group: string, call: string, name: string, kind: Kind, what: string, ask = '', eg = '', also?: Endpoint['also']): Endpoint =>
  ({ group, call, name, kind, what, ask, eg, ...(also ? { also } : {}) })
/** The 44 featured calls, in group order. The wording was reviewed by the owner (0.5.1). */
export const ENDPOINTS: readonly Endpoint[] = [
  ep('Instagram', 'GET instagram/profile/posts', 'Profile posts', 'handle', 'The latest public posts from one Instagram account, about a dozen, with captions, dates, likes and comment counts.',
    'Instagram handle', '@nike'),
  ep('Instagram', 'GET instagram/profile', 'Profile', 'handle', "One Instagram account at a glance: followers, following, number of posts, bio, links and whether it's verified.",
    'Instagram handle', '@nike'),
  ep('Instagram', 'GET instagram/post/comments', 'Post comments', 'url', 'The first page of comments on one Instagram post or reel, most liked first, with who wrote them.',
    'Instagram post or reel link', 'https://www.instagram.com/p/DXidPIVDU6M/'),
  ep('Instagram', 'GET instagram/search/profiles', 'Search profiles', 'query', 'Finds up to 20 Instagram accounts whose name matches your words. You get names and links, not follower counts.',
    'Word or phrase', 'yoga'),
  ep('TikTok', 'GET tiktok/user/audience', 'Audience', 'handle', "Which countries a TikTok creator's followers are in, from a sample of them. Adds age and gender when TikTok publishes them.",
    'TikTok handle', '@charlidamelio'),
  ep('TikTok', 'GET tiktok/post/comments', 'Post comments', 'url', "The first page of comments on one TikTok video, with likes and reply counts. The replies themselves aren't included.",
    'TikTok video link', 'https://www.tiktok.com/@nike/video/…'),
  ep('TikTok', 'GET tiktok/search/users', 'Search users', 'query', 'Finds up to 30 TikTok accounts that match your words, with follower, video and like counts.',
    'Word or phrase', 'cooking'),
  ep('TikTok', 'GET tiktok/trending', 'Trending feed', 'region', 'About 13 videos popular on TikTok right now, with views and likes. The country only nudges the feed; most of it is worldwide.',
    'Country code (US if left empty)', 'GB'),
  ep('TikTok', 'GET tiktok/ads/top', 'Top ads', 'none', "TikTok's best-performing ads in the US over the last 30 days, with click rates. Up to 20 ads, at 1 credit per ad, 10 at least."),
  ep('YouTube', 'GET youtube/video/comments', 'Video comments', 'url', 'The first page of comments on one YouTube video, with likes, reply counts and dates.',
    'YouTube video link', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
  ep('YouTube', 'GET youtube/shorts/trending', 'Trending Shorts', 'none', 'The Shorts trending on YouTube right now, about 70, with views, likes and the channel behind each.'),
  ep('YouTube', 'GET youtube/channel', 'Channel', 'channel', 'One YouTube channel at a glance: subscribers, total views, number of videos and description.',
    'Channel handle or link', '@MrBeast'),
  ep('YouTube', 'GET youtube/channel/videos', 'Channel videos', 'handle', "The latest full-length videos on one YouTube channel, about 50, with views and likes. Shorts aren't included.",
    'Channel handle', '@MrBeast'),
  ep('LinkedIn', 'GET linkedin/profile', 'Profile', 'url', 'One person on LinkedIn: headline, location, followers, About text and current job.',
    'LinkedIn profile link', 'https://www.linkedin.com/in/williamhgates/'),
  ep('LinkedIn', 'GET linkedin/profile/complete', 'Full profile', 'url', "One person's full LinkedIn background: work history, education, skills and recommendations. No follower count.",
    'LinkedIn profile link', 'https://www.linkedin.com/in/williamhgates/'),
  ep('Facebook ads', 'GET facebook/adlibrary/search/companies', 'Find advertisers', 'query', "Finds companies by name in Facebook's public ad library, with each page's ID, followers and verified badge. Use it to pick the right company, then see its ads.",
    'Company or brand name', 'Nike'),
  ep('Facebook ads', 'GET facebook/adlibrary/company/ads', "Advertiser's ads", 'company', 'The ads one company is running now, up to 30, from the public library of Facebook and Instagram ads: picture or video, headline, button and link.',
    'Company name or page ID', 'Nike'),
  ep('Facebook ads', 'GET facebook/adlibrary/ad', 'One ad', 'ad', "One ad from Facebook's public ad library: its video, headline, button, link and dates.",
    'Ad library link or ad ID', '1702938977100376'),
  ep('Reddit', 'GET reddit/omni-search', 'Search threads', 'query', 'Searches all of Reddit for threads about a topic, with their top comments and which subreddits talk about it.',
    'Topic', 'best mechanical keyboard'),
  ep('Search', 'GET google/search', 'Google search', 'query', 'The first ten Google results for a search: title, link and snippet.',
    'Search phrase', 'best restaurants in London'),
  ep('Search', 'GET bing/search', 'Bing search', 'query', "Bing's first page of results, as seen in the US, plus related searches and People Also Ask questions.",
    'Search phrase', 'best running shoes'),
  ep('Search', 'GET duckduckgo/search', 'DuckDuckGo search', 'query', "DuckDuckGo's first page of results, as seen in the US: title, link and snippet. A second view beside Google's.",
    'Search phrase', 'best running shoes'),
  ep('Search', 'GET tavily/search', 'Web search (Tavily)', 'query', 'A web search by Tavily, which understands full sentences. You get ranked web pages, not a written answer.',
    'Search phrase or question', 'how do coaches use AI with clients'),
  ep('Search', 'GET perplexity/research', 'Research (Perplexity)', 'query', 'A written answer to your question, researched on the live web by Perplexity, with its sources.',
    'Your question', "What were this week's biggest AI releases?"),
  ep('Search', 'GET search/news', 'Search news', 'query', 'News from the last week on a topic, from Google News, US edition: headline, publisher, link and time. End with "last month" or "past year" to look further back.',
    'News topic', 'samsung galaxy launch'),
  ep('Search', 'GET search/forums', 'Search forums', 'query', 'What people say about a topic on Reddit and Hacker News together, with top comments.',
    'Topic', 'airpods pro 3 battery'),
  ep('Search', 'GET search/everywhere', 'Search everywhere', 'query', 'One search across up to 18 places, including Reddit, X, YouTube, TikTok, Instagram, Threads, LinkedIn, Pinterest, Quora and news, in one ranked list of up to 40.',
    'Topic', 'AI for small business'),
  ep('Prism', 'GET prism/creators', 'Find creators', 'query', 'Searches TikTok, Instagram and YouTube for creators who post about a topic. You get up to 20, scored, with why each one fits. Spends up to the cap shown.',
    'Topic', 'home espresso'),
  ep('Prism', 'GET prism/discover', 'Discover across platforms', 'query', 'Searches YouTube, Reddit, TikTok, X, Threads and news for posts about a topic and keeps up to 50 that fit. You get posts, not creators. Spends up to the cap shown.',
    'Topic', 'electric cars'),
  ep('Prism', 'GET prism/creator-card', 'Creator card', 'handle', 'Looks up one handle on TikTok, Instagram, YouTube and X: followers, bio and verified badge on each.',
    'Handle', '@mrbeast'),
  ep('Prism', 'GET prism/comments', 'All comments on a post', 'url', 'Up to about 1,000 comments on one post on TikTok, YouTube, Instagram, Facebook, Reddit, X, Threads, LinkedIn or Hacker News. Not every site includes replies.',
    'Post or video link', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
  ep('Prism', 'GET prism/lookup', 'Look up a post URL', 'url', 'Paste a link to one post, video or product and get its details. Works on 15 sites, including TikTok, Instagram, YouTube, X, LinkedIn, Reddit and Amazon. Not for profile links.',
    'Post, video or product link', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
  ep('Prism', 'POST prism/post-stats', 'Post stats (URL list)', 'urls', 'Views, likes, comments and shares for up to 100 posts at once, from different platforms together. You pay per link.',
    'Post links, with a space between each', 'https://… https://…'),
  ep('Web scraping', 'GET web/scrape', 'Scrape a page', 'url', 'The clean text of one web page, without the menus and clutter.',
    'Page link', 'https://example.com/about'),
  ep('Web scraping', 'GET web/map', "Map a site's pages", 'url', "A list of the pages on one website: addresses and titles, not what's on them.",
    'Website link', 'https://example.com'),
  ep('Web scraping', 'GET web/extract', 'Extract data from a page', 'url', 'Pulls the facts you name out of one web page.',
    'Page link', 'https://example.com/pricing', { param: 'prompt', ask: 'What to pull out', eg: 'plan names and prices' }),
  ep('Web scraping', 'GET web/search', 'Search the web', 'query', "Searches the web from the US and gives you each page's title, link and description.",
    'Search phrase', 'best CRM for coaches'),
  ep('Mentions', 'GET content_analysis/summary', 'Mention summary', 'keyword', 'How often a brand is mentioned on web pages (news, blogs, forums, shops), which sites mention it most, and how positive or negative it is.',
    'Brand or term', 'Nike'),
  ep('Mentions', 'GET content_analysis/sentiment', 'Sentiment breakdown', 'keyword', 'How mentions of a brand on web pages feel: positive, negative or neutral, plus emotions like anger and happiness. An estimate.',
    'Brand or term', 'Nike'),
  ep('Mentions', 'GET content_analysis/phrase-trends', 'Mentions over time', 'keyword', 'How many times web pages mention a brand, and how positive they are, month by month from a date you pick.',
    'Brand or term', 'Nike', { param: 'date_from', ask: 'Start date (year-month-day)', eg: '2026-01-01' }),
  ep('Tools', 'GET utility/plan', 'Find the right call', 'query', 'Say what you want to do and get the SocialCrawl calls to make, in order, with prices. It only plans; nothing is run.',
    'The job, in your own words', 'Track mentions of Acme on TikTok and Reddit'),
  ep('Tools', 'GET utility/estimate', 'Estimate a cost', 'endpoint', 'What one SocialCrawl call would cost, before you make it.',
    "The call's name", 'youtube/shorts/trending'),
  ep('Tools', 'GET utility/resolve', 'Identify a link', 'input', 'What a link is, and which SocialCrawl calls work with it. For a handle, put the site first, like tiktok:nike.',
    'Link, or site and handle', 'https://www.tiktok.com/@charlidamelio'),
  ep('Tools', 'GET utility/ai-detection', 'AI-written text check', 'text', 'How likely it is that AI wrote a passage, judged from about its first 1,000 characters. An estimate, not proof. Needs at least 8 words.',
    'Text to check', 'Paste a post, comment or paragraph'),
]

/** One drawer box: where its text is kept, its label and its example. An `optional` one may stay empty. */
export type Field = { id: string; ask: string; eg: string; optional?: boolean }
/** A call's boxes. The id names the group and the kind, so a handle typed for one Instagram call is there for the next. */
export const fieldsOf = (e: Endpoint): Field[] => e.kind === 'none' ? [] : [{ id: `${e.group}:${e.kind}`, ask: e.ask, eg: e.eg, optional: e.kind === 'region' },
  ...(e.also ? [{ id: `${e.group}:${e.also.param}`, ask: e.also.ask, eg: e.also.eg }] : [])]
/** Boxes that only ever hold a handle, a date or a country code stay one line; every other box can take a long prompt. */
const ONE_LINE = /^(?:@\S+|\d{4}-\d\d-\d\d|[A-Z]{2})$/
/** How many lines tall a desktop box is for what it holds: 2 when empty, one more as the text wraps, 8 at most (then it
 *  scrolls). `width` is the list's, in px. Undefined for a one-line box. */
export function boxRows(f: Field, text: string, width: number): number | undefined {
  if (ONE_LINE.test(f.eg)) return undefined
  // shortcut: 8 px a character is an estimate, not a measurement; too few rows only means the box scrolls.
  const perLine = Math.max(16, Math.floor((width - 48) / 8))
  const lines = text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0)
  return Math.min(8, Math.max(2, lines))
}
export const MORE_ASK = 'Handle, link or phrase (optional)'
export const MORE_HINT = 'Claude asks you for anything else this call needs.'
export const COMBO_HINT = 'Claude asks for anything missing and shows the price before it runs.'
export const PHONE_HINT = 'Press Run and Claude asks you for it in the chat.'
export const SENT = 'Sent to the chat.'

/** The API host, from pieces: in a post-stats body the guard reads it as a call outside the URL word (G:1000-1001). */
export const API_HOST = 'social' + 'crawl.dev'
const BASE = `https://www.${API_HOST}/v1/`
export const fillIn = (asks: readonly string[]) => `Fill in: ${asks.join(' and ')}.`
export const BAD_DATE = 'Write the start date as year-month-day, like 2026-01-01.'
export const FUTURE_DATE = "The start date can't be in the future."
/** Added to a capped Prism prompt: a long run answers with its id first, and reading it afterwards is free. */
export const RUN_WAIT = ' A long search can answer with a run that is still going: then read its status_url until it finishes, which is free.'
export const LIMIT_REACHED = "This session's credit limit is used up, so this can't run from here. Raise the limit in Settings."
/** Undefined uses the catalogue price. Null means this capped lookup has no credits left. */
export function capOf(call: string, limit: number | null, spent: number | null) {
  if (call !== 'GET prism/creators' && call !== 'GET prism/discover') return undefined
  const fallback = limit === null || spent === null
  const n = fallback ? 500 : Math.floor(limit - spent)
  if (n < 1) return null
  const price = `up to ${fmt(n)} cr`
  return { n, price, label: fallback ? price + ' · default cap' : price }
}

export const NO_PRICE = "This call has no listed price, so it can't be run from here."
export const NO_POST_STATS = "Post stats can't take that URL from here. Ask Claude in the chat."
export const BUSY = 'One click at a time: wait for the queued one.'

const pathOf = (call: string) => call.slice(call.indexOf(' ') + 1)
/** A call's Button key and its -o file's name: the path with "-" for "/". */
export const slugOf = (call: string) => pathOf(call).replace(/\//g, '-')

/** A price from a range: `N cr` when flat, else `lo–hi cr`. */
export const priceOf = (range: readonly [number, number]) => (range[0] === range[1] ? `${range[1]} cr` : `${range[0]}–${range[1]} cr`)

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** costs.json's `range` for a "VERB path" key; null when the entry is missing or its range isn't two numbers. */
export function rangeIn(costs: unknown, call: string): [number, number] | null {
  const e = costs && typeof costs === 'object' ? (costs as Record<string, unknown>)[call] : undefined
  const r = e && typeof e === 'object' ? (e as { range?: unknown }).range : undefined
  return Array.isArray(r) && r.length === 2 && isNum(r[0]) && isNum(r[1]) ? [r[0], r[1]] : null
}

export const METERED = ' · varies'
export const TRANSCRIPT_LOCKED = "Transcript calls are blocked right now (see Settings), so this call can't run from here."
export const STARTS_CHARGES: readonly string[] = ['PATCH web/monitors/{monitor_id}']
export const DEPENDS_HELP = "Ask Claude for these; the pane can't price them, and the guard counts some of them at 0, so have Claude state the price first."
export const plural = (n: number, one: string, many = `${one}s`) => n === 1 ? one : many

const costObject = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}

/** The displayed price covers options that can raise the guard's count; it varies exactly when the shown ends differ. */
export function rowPrice(costs: unknown, call: string): string | null {
  const r = rangeIn(costs, call)
  if (!r) return null
  const c = costObject(costs)
  const options = costObject(c._conditional)[call]
  const raised = Array.isArray(options) ? options.map(o => costObject(o).credits).filter(isNum) : []
  const span: [number, number] = [r[0], Math.max(r[1], ...raised)]
  if (span[0] === 0 && span[1] === 0) return 'free'
  return priceOf(span) + (span[0] !== span[1] ? METERED : '')
}

export const SECTIONS = [
  { label: 'Social', short: 'Social', key: 'sub-social' },
  { label: 'Search', short: 'Search', key: 'sub-search' },
  { label: 'Prism', short: 'Prism', key: 'sub-prism' },
  { label: 'Web scraping', short: 'Web', key: 'sub-web' },
  { label: 'Mentions', short: 'Mentions', key: 'sub-mentions' },
  { label: 'Tools', short: 'Tools', key: 'sub-tools' },
  { label: 'Combos', short: 'Combos', key: 'sub-combos' },
  { label: 'More platforms', short: 'More', key: 'sub-more' },
] as const

export const GROUP_HELP: Record<(typeof SECTIONS)[number]['key'], string> = {
  'sub-social': 'Public profiles, posts and comments, by platform. Press a call to see what it does and what it needs.',
  'sub-search': 'Search engines, news and forums. Press a call, type your search, then press Run.',
  'sub-prism': 'Finds and sizes up creators and posts across platforms. Find creators and Discover stop at the cap shown on their row.',
  'sub-web': 'Reads web pages and searches the web. Press a call, fill in what it asks for, then press Run.',
  'sub-mentions': 'Who talks about a brand, product or category online, and how that changes over time.',
  'sub-tools': 'Helper calls. The first three are free.',
  'sub-combos': 'A combo is a research package of one or more calls. Press one to see what it does; Claude asks for anything missing and shows the price first.',
  'sub-more': 'Pick a platform, then press a call. Claude asks you for anything it still needs.',
}

export const GROUP_PLATFORMS: Record<string, readonly string[]> = {
  Instagram: ['instagram'], TikTok: ['tiktok', 'tiktokshop'], YouTube: ['youtube'], LinkedIn: ['linkedin'],
  'Facebook ads': ['facebook'], Reddit: ['reddit'],
  Search: ['google', 'bing', 'duckduckgo', 'tavily', 'perplexity', 'search'], Prism: ['prism'],
  'Web scraping': ['web'], Mentions: ['content_analysis'], Tools: ['utility'],
}
export type MoreRow = { call: string; platform: string; name: string; price: string | null; kind: 'priced' | 'free' | 'unpriced'; metered: boolean; transcript: boolean; key: string }

/** First-sentence names retain questions and the quickstart's opening words. */
export function callName(desc: unknown, platform: string): string {
  const full = typeof desc === 'string' ? desc : ''
  const first = full.split(/(?<=\?) |\. /)[0]!.replace(/\.$/, '')
  const own = platform.replace(/_/g, ' ').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const tidy = first.replace(/^(?:Get(?! started\b)|List|Fetch|Retrieve) /i, '')
    .replace(new RegExp(`^(?:(?:a|an|the) )?${own}(?:'s)?(?: +|$)`, 'i'), '')
  const name = tidy ? tidy[0]!.toUpperCase() + tidy.slice(1) : full
  return shown(name)
}

/** The transcript lock's path rule, including the guard's slash normalization for brief-check. */
export const isTranscriptRow = (path: string) => path.includes('transcript') || path.replace(/\/+/g, '/').replace(/^\/|\/$/g, '') === 'prism/brief-check'

/** Runtime order and verb-bearing keys preserve distinct GET/POST routes with the same path. */
export function moreOf(costs: unknown, platforms: readonly string[]): MoreRow[] {
  return Object.entries(costObject(costs)).flatMap(([call, entry]) => {
    if (call.startsWith('_') || !/^[A-Z]+ \S+$/.test(call) || ENDPOINTS.some(e => e.call === call)) return []
    const path = pathOf(call), platform = path.split('/')[0]!
    if (!platforms.includes(platform)) return []
    const r = rangeIn(costs, call), data = costObject(entry)
    const kind: MoreRow['kind'] = r === null || (r[0] === 0 && r[1] === 0 && STARTS_CHARGES.includes(call)) ? 'unpriced' : r[0] === 0 && r[1] === 0 ? 'free' : 'priced'
    return [{ call, platform, name: callName(data.desc, platform), kind,
      price: kind === 'unpriced' ? null : kind === 'free' ? 'free' : rowPrice(costs, call), metered: data.metered === true,
      transcript: isTranscriptRow(path), key: `more-${call.split(' ')[0]!.toLowerCase()}-${slugOf(call)}` }]
  })
}

export const SITES: Record<string, { name: string; line: string }> = {
  "airbnb": {
    "name": "Airbnb",
    "line": "Search vacation rentals by destination and read a listing, its availability calendar and guest reviews."
  },
  "aliexpress": {
    "name": "AliExpress",
    "line": "AliExpress product listings: look up products with prices, customer reviews, shipping fees and delivery times, hot products and promotions."
  },
  "amazon": {
    "name": "Amazon",
    "line": "Amazon products: look up a product's price and details, customer reviews, the sellers offering it, ranked category lists and current deals."
  },
  "apartments": {
    "name": "Apartments.com",
    "line": "Search apartment rentals and look up an individual building."
  },
  "app_store": {
    "name": "App Store",
    "line": "Apple's App Store: search apps, read an app's details and user reviews, and see the store's free, paid and grossing charts."
  },
  "apple_maps": {
    "name": "Apple Maps",
    "line": "Search for places within a map area or look up places by their map identifiers."
  },
  "apple_music": {
    "name": "Apple Music",
    "line": "Apple Music: search songs, albums and artists, look up an artist, album or track, and see a country's Apple Music charts."
  },
  "baidu": {
    "name": "Baidu",
    "line": "Read web search results for a query on Baidu."
  },
  "bestbuy": {
    "name": "Best Buy",
    "line": "Look up an electronics retailer’s product details from a product link."
  },
  "bing": {
    "name": "Bing",
    "line": "Read web, image, video and shopping results, compare product offers, check domain rankings and get search suggestions."
  },
  "bluesky": {
    "name": "Bluesky",
    "line": "Bluesky profiles and posts: look up a user's profile and follower count, their posts, one post with its replies, or search posts by keyword."
  },
  "booking": {
    "name": "Booking.com",
    "line": "Search for places to stay and read property details, room rates and guest reviews."
  },
  "content_analysis": {
    "name": "Mention tracking",
    "line": "Mention tracking across the web: find news, blog, shop and forum pages that mention a keyword, with sentiment and mention volume over time."
  },
  "douyin": {
    "name": "Douyin",
    "line": "Douyin, short-form video in mainland China: search videos and creators, read video comments, and see the live hot-search board."
  },
  "duckduckgo": {
    "name": "DuckDuckGo",
    "line": "Read web, image, news and video results, look up instant answers and search suggestions, and check a domain’s ranking."
  },
  "ebay": {
    "name": "eBay",
    "line": "eBay listings: search listings by keyword and look up one listing's price, condition, units sold and seller."
  },
  "economy": {
    "name": "Economy",
    "line": "Spending data: household and travel spending by country, US federal spending and contract awards, and a US importer's suppliers."
  },
  "etsy": {
    "name": "Etsy",
    "line": "Etsy listings: look up a listing's price and details, the products in an Etsy shop, similar listings, and search suggestions."
  },
  "facebook": {
    "name": "Facebook",
    "line": "Facebook pages, groups and posts: look up page posts and comments, group posts, Marketplace listings, events, and ads in the Ad Library."
  },
  "finance": {
    "name": "Markets",
    "line": "Market data: look up quotes for stocks, ETFs, indices, currency and crypto pairs, plus price history, company financial statements and news."
  },
  "g2": {
    "name": "G2",
    "line": "G2 software listings: look up a software product, its written reviews, the products in a category, and the company that sells it."
  },
  "gab": {
    "name": "Gab",
    "line": "Search social posts and read account profiles, posts and their comments."
  },
  "github": {
    "name": "GitHub",
    "line": "GitHub users and repositories: look up a profile, a repository's README, releases and issues, or search issues and pull requests."
  },
  "goodreads": {
    "name": "Goodreads",
    "line": "Find books, authors, editions and series, browse reading lists and quotes, and read reviews and their comments."
  },
  "google": {
    "name": "Google",
    "line": "Google: web search results, local business profiles and their reviews, hotels, advertisers' ads, and keyword search volume by country."
  },
  "google_news": {
    "name": "Google News",
    "line": "Google News: see what is being reported about a topic, with each article's headline, outlet, link and publish time."
  },
  "google_play": {
    "name": "Google Play",
    "line": "Google Play's app store: search apps, read an app's details and user reviews, and see the store charts."
  },
  "google_shopping": {
    "name": "Google Shopping",
    "line": "Google Shopping: search products, see the sellers offering one and their prices, read reviews from several retailers, and see price history."
  },
  "google_trends": {
    "name": "Google Trends",
    "line": "Google Trends: see how search interest in keywords changes over time, related rising searches, and what a country is searching for now."
  },
  "gumtree": {
    "name": "Gumtree",
    "line": "Gumtree UK classified ads: search listings, look up an ad and its seller, and see the searches trending on Gumtree."
  },
  "hackernews": {
    "name": "Hacker News",
    "line": "Hacker News: search stories and comments, read a story's whole comment thread, and look up a user's profile."
  },
  "hm": {
    "name": "H&M",
    "line": "H&M products, stores and suppliers: search products with prices, colours and sizes, list stores in a country, and see a product's factories."
  },
  "home_depot": {
    "name": "Home Depot",
    "line": "Home Depot products: search items, look up price, stock and details, read customer reviews, and find stores near a US ZIP code."
  },
  "homes": {
    "name": "Homes.com",
    "line": "Look up a home and read its property listing."
  },
  "idealo": {
    "name": "Idealo",
    "line": "Search Italian price comparisons and read shops’ offers for a product."
  },
  "ikea": {
    "name": "IKEA",
    "line": "Search the home furnishings catalogue for matching products."
  },
  "instagram": {
    "name": "Instagram",
    "line": "Instagram accounts and posts: look up profiles, posts and reels with likes and views, comments, followers, hashtags and trending reels."
  },
  "jobs": {
    "name": "Job listings",
    "line": "Job listings from LinkedIn, Indeed, Bing and Xing: search openings, look up one job, and see salary ranges for a job title and country."
  },
  "kick": {
    "name": "Kick",
    "line": "Kick clips: when you already have a clip's link, look up its title, views, length, category and channel."
  },
  "klarna": {
    "name": "Klarna",
    "line": "Klarna shopping: look up products, the prices different shops offer, user and expert reviews, price history and buying guides."
  },
  "kohls": {
    "name": "Kohl's",
    "line": "Kohl's products: search items with prices, read customer reviews and buyer questions, and find stores near a location."
  },
  "komi": {
    "name": "Komi",
    "line": "Komi bio-link pages: look up the links a creator lists on their Komi page, with titles, URLs and their bio."
  },
  "kroger": {
    "name": "Kroger",
    "line": "Search the grocery catalogue for matching products."
  },
  "kwai": {
    "name": "Kwai",
    "line": "Kwai users and posts: look up a user's follower and like counts, their posts, and a post's video, views and music."
  },
  "linkbio": {
    "name": "Linkbio",
    "line": "Linkbio, a link-in-bio service: look up the links behind a creator's bio link, with titles and URLs."
  },
  "linkedin": {
    "name": "LinkedIn",
    "line": "LinkedIn members and companies: look up a person's profile and work history, company pages, posts and comments, jobs and ads."
  },
  "linkme": {
    "name": "Linkme",
    "line": "Linkme bio-link pages: look up the links a creator shows on their page, in the order they chose, with titles and URLs."
  },
  "linktree": {
    "name": "Linktree",
    "line": "Linktree pages: look up the links behind a creator's bio link, with titles and URLs, in the order the creator set them."
  },
  "naver": {
    "name": "Naver",
    "line": "Naver, Korean web search: look up its blogs, news, Q&A, community cafes, local places and Korean keyword search trends."
  },
  "npm": {
    "name": "npm",
    "line": "Search the JavaScript package registry and read details for a package version."
  },
  "on_page": {
    "name": "On-page SEO",
    "line": "On-page SEO audit: check one web page's title, meta tags, headings, HTTPS, broken links and page timing."
  },
  "perplexity": {
    "name": "Perplexity",
    "line": "Perplexity: ask a research question about the live web and get a written answer with the web pages it cited."
  },
  "pillar": {
    "name": "Pillar",
    "line": "Pillar bio-link pages: look up the links a creator lists on their Pillar page, with titles, URLs and their bio."
  },
  "pinterest": {
    "name": "Pinterest",
    "line": "Pinterest: search pins, look up a pin or a user's boards, see how often a link was saved, and see a country's Pinterest Trends."
  },
  "polymarket": {
    "name": "Polymarket",
    "line": "Polymarket prediction markets: see what people are willing to bet will happen on a topic, like whether a launch or a regulation lands."
  },
  "prism": {
    "name": "Prism (combined reports)",
    "line": "Combined reports that pull several sites into one answer, such as a brand's reputation, a product's reviews across stores, or a creator check."
  },
  "producthunt": {
    "name": "Product Hunt",
    "line": "Product Hunt's current launches: see the products it is featuring now, each with name, tagline, link and maker, narrowed by topic."
  },
  "pypi": {
    "name": "PyPI",
    "line": "Look up a project release in the Python package index."
  },
  "quora": {
    "name": "Quora",
    "line": "Quora: search questions, answers, Spaces, topics and profiles by keyword."
  },
  "realtor": {
    "name": "Realtor.com",
    "line": "Search real estate listings and look up a home’s property details."
  },
  "reddit": {
    "name": "Reddit",
    "line": "Reddit communities (subreddits): search posts and comments, read a post's full comment thread, find communities on a topic, and look up users."
  },
  "redfin": {
    "name": "Redfin",
    "line": "Search real estate listings and read a home’s price and tax history."
  },
  "rumble": {
    "name": "Rumble",
    "line": "Rumble videos: search videos, list a channel's videos, and look up a video's views, likes and comments."
  },
  "search": {
    "name": "Social search",
    "line": "Social search: run one search across many sites at once, such as Reddit, YouTube, TikTok and Instagram, or search for creators and news."
  },
  "sephora": {
    "name": "Sephora",
    "line": "Sephora products: search items, look up price, ingredients and reviews, browse brands, and check stock at stores nearby."
  },
  "snapchat": {
    "name": "Snapchat",
    "line": "Snapchat profiles: check that a public account exists and see its display name, bio and subscriber count, plus comments on a Spotlight snap."
  },
  "soundcloud": {
    "name": "SoundCloud",
    "line": "Look up a track on the audio sharing service and read its details."
  },
  "spotify": {
    "name": "Spotify",
    "line": "Spotify music and podcasts: look up artists, tracks and albums, search playlists, and list a podcast's episodes."
  },
  "sprouts": {
    "name": "Sprouts",
    "line": "Search the grocery catalogue or look up a product by its link."
  },
  "stackoverflow": {
    "name": "Stack Overflow",
    "line": "Search programming questions and read a question with its answers and comments."
  },
  "steam": {
    "name": "Steam",
    "line": "Search the game store and look up an app by its store identifier."
  },
  "target": {
    "name": "Target",
    "line": "Target products: look up an item's price, rating and details, read customer reviews, browse categories, and find stores nearby."
  },
  "tavily": {
    "name": "Tavily",
    "line": "Tavily web search: search the web with an optional written answer, pull clean text from pages, and map or crawl a website."
  },
  "telegram": {
    "name": "Telegram",
    "line": "Telegram public channels and groups: look up a channel's profile and subscriber count, and its recent posts with views and reactions."
  },
  "threads": {
    "name": "Threads",
    "line": "Threads profiles and posts: look up a user's profile and recent posts, a post's replies, or search posts and users by keyword."
  },
  "tiktok": {
    "name": "TikTok",
    "line": "TikTok videos and accounts: look up profiles, videos with views and likes, comments, sounds, hashtags, trending videos and ads."
  },
  "tiktokshop": {
    "name": "TikTok Shop",
    "line": "TikTok Shop products: search products, read reviews, see a shop's products or a creator's showcase, and see units sold and estimated sales by market."
  },
  "tripadvisor": {
    "name": "TripAdvisor",
    "line": "Tripadvisor: search hotels, restaurants, attractions and cruises in a destination, and read traveler reviews of each."
  },
  "trustpilot": {
    "name": "Trustpilot",
    "line": "Trustpilot business reviews: find a company and read its customer reviews, which lean toward service, delivery, refund and support issues."
  },
  "truthsocial": {
    "name": "Truth Social",
    "line": "Truth Social profiles and posts: look up a user's profile and follower count, their recent posts, and one post's details."
  },
  "twitch": {
    "name": "Twitch",
    "line": "Twitch streamers: look up a streamer's profile, their videos and upcoming stream schedule, or one clip's details."
  },
  "twitter": {
    "name": "X (Twitter)",
    "line": "X (Twitter) accounts and posts: look up profiles, tweets and their replies, followers and communities, or search tweets and users."
  },
  "us_congress_trades": {
    "name": "US Congress trades",
    "line": "US Congress stock trades: see the trades members of Congress have disclosed, by politician, stock, party or state."
  },
  "utility": {
    "name": "Tools",
    "line": "Tools about the data service itself: list what can be looked up, find the right lookup for a task, identify a link, or explain a failed request."
  },
  "walmart": {
    "name": "Walmart",
    "line": "Walmart products: search items, look up price and details, read customer reviews, browse categories, and see every seller offering a product."
  },
  "wayfair": {
    "name": "Wayfair",
    "line": "Wayfair products: search items, look up price, stock, colour and size options and shipping estimate, and read customer reviews."
  },
  "web": {
    "name": "Web pages",
    "line": "Web pages: read a public page as clean content, search the web, list a site's pages, pull structured data from a page, or crawl a site."
  },
  "weibo": {
    "name": "Weibo",
    "line": "Search accounts and posts, read profiles, posts, comments and replies, and see which searches are trending."
  },
  "wikipedia": {
    "name": "Wikipedia",
    "line": "Search the encyclopedia and read an article as plain text."
  },
  "xiaohongshu": {
    "name": "Xiaohongshu (RedNote)",
    "line": "Xiaohongshu notes and creators: search notes, look up a creator and their notes, read note comments, and see the hot search board."
  },
  "yahoo": {
    "name": "Yahoo",
    "line": "Read web search results for a query on Yahoo."
  },
  "yandex": {
    "name": "Yandex",
    "line": "Read web and image search results for a query on Yandex."
  },
  "yelp": {
    "name": "Yelp",
    "line": "Yelp businesses: search businesses by term and location, look up a business's rating and details, and read customer reviews."
  },
  "youtube": {
    "name": "YouTube",
    "line": "YouTube channels and videos: look up a channel, its videos and Shorts, a video's views, comments and transcript, and trending videos."
  },
  "zillow": {
    "name": "Zillow",
    "line": "Search home listings, look up addresses and regions, and read a property’s price and tax history."
  }
}

export const MORE_GROUPS: Record<string, readonly string[]> = {
  'Social & video': ['bluesky', 'douyin', 'gab', 'kick', 'kwai', 'pinterest', 'rumble', 'snapchat', 'telegram', 'threads', 'truthsocial', 'twitch', 'twitter', 'weibo', 'xiaohongshu'],
  'Shopping': ['aliexpress', 'amazon', 'bestbuy', 'ebay', 'etsy', 'google_shopping', 'gumtree', 'hm', 'home_depot', 'idealo', 'ikea', 'klarna', 'kohls', 'kroger', 'sephora', 'sprouts', 'target', 'tiktokshop', 'walmart', 'wayfair'],
  'Property': ['apartments', 'homes', 'realtor', 'redfin', 'zillow'],
  'Travel & places': ['airbnb', 'apple_maps', 'booking', 'tripadvisor'],
  'Reviews & apps': ['app_store', 'google_play', 'g2', 'trustpilot', 'yelp', 'producthunt'],
  'Search & trends': ['baidu', 'yahoo', 'yandex', 'google_news', 'google_trends', 'naver', 'quora', 'wikipedia'],
  'Dev & tech': ['github', 'hackernews', 'npm', 'pypi', 'stackoverflow'],
  'Music, games & books': ['apple_music', 'spotify', 'soundcloud', 'steam', 'goodreads'],
  'Jobs & money': ['jobs', 'economy', 'finance', 'polymarket', 'us_congress_trades'],
  'Links & pages': ['linkbio', 'linktree', 'linkme', 'komi', 'pillar', 'on_page'],
}

const platformIds = (costs: unknown) => Object.keys(costObject(costObject(costs)._platforms))
export const siteName = (id: string) => SITES[id]?.name ?? id
export const otherPlatforms = (costs: unknown): string[] => platformIds(costs)
  .filter(p => !Object.values(GROUP_PLATFORMS).some(ps => ps.includes(p))).sort((a, b) => siteName(a).localeCompare(siteName(b)))
export function platformGroups(costs: unknown, includeFeatured = false): Record<string, string[]> {
  const others = otherPlatforms(costs)
  const groups: Record<string, string[]> = {}
  if (includeFeatured) {
    const featured = platformIds(costs).filter(id => !others.includes(id)).sort((a, b) => siteName(a).localeCompare(siteName(b)))
    if (featured.length) groups.Featured = featured
  }
  for (const [name, ids] of Object.entries(MORE_GROUPS)) {
    const members = others.filter(id => ids.includes(id))
    if (members.length) groups[name] = members
  }
  const assigned = new Set(Object.values(groups).flat())
  const remaining = others.filter(id => !assigned.has(id))
  if (remaining.length) groups.Other = remaining
  return groups
}
export const groupOptions = (groups: Record<string, string[]>) => [{ value: '', label: 'Choose a group…' },
  ...Object.entries(groups).map(([value, ids]) => ({ value, label: `${value} · ${ids.length}` }))]
export const platformOptions = (costs: unknown, ids: readonly string[]) => [{ value: '', label: 'Choose a platform…' },
  ...ids.map(p => ({ value: p, label: `${siteName(p)} · ${moreOf(costs, [p]).length}` }))]

export const SITE_FAMILIES: Record<string, { name: string; ids: readonly string[] }> = {
  google: { name: 'Google (search, news, trends, shopping)', ids: ['google', 'google_news', 'google_trends', 'google_shopping'] },
  linktree: { name: 'Link-in-bio pages', ids: ['linktree', 'linkbio', 'linkme', 'komi', 'pillar'] },
}
export function siteOptions(ids: readonly string[]) {
  return [{ value: '', label: 'Choose a site…' }, { value: '*', label: 'Full list' },
    ...ids.map(id => ({ value: id, label: SITE_FAMILIES[id]?.name ?? siteName(id) })).sort((a, b) => a.label.localeCompare(b.label))]
}
export function sitesFor(value: string, costs: unknown): string[] {
  const ids = platformIds(costs)
  if (value === '*') return ids.sort((a, b) => siteName(a).localeCompare(siteName(b)))
  const family = SITE_FAMILIES[value]
  return family ? family.ids.filter(p => ids.includes(p)) : value && ids.includes(value) ? [value] : []
}

/** The prompt for a call whose needs Claude looks up: every More row, and a featured call run from a phone with an empty
 *  box. `cap` is the most a capped Prism call may spend. */
export function moreText(row: { call: string; key: string; price: string }, typed: string, cap?: number): string {
  const t = shown(typed.trim()).replace(/"/g, "'")
  const file = row.key.replace(/[^a-z0-9-]/g, '')
  return `[SocialCrawl launcher] My pick from the Lookups tab, priced ${row.price}: make exactly one SocialCrawl call to ${row.call}. ` +
    (t ? `I typed "${t}" for it.` : 'I typed nothing for it.') + (cap === undefined ? '' : ` Send max_credits=${cap}.`) +
    (row.call === 'GET search/news' ? ' Send time_range=week unless I named another period.' : '') +
    ` Read what this call needs in the socialcrawl skill's reference for that platform, ask me for anything missing, then use one plain curl in the Bash tool with the API key header from the socialcrawl skill, save the reply with -o /tmp/sc-${file}.json, then summarise it.` + (cap === undefined ? '' : RUN_WAIT)
}

/** URL-encoded, with ' as %27 too (the guard's plain URL holds no '). */
const enc = (s: string) => encodeURIComponent(s).replace(/'/g, '%27')

/** A real calendar day, written year-month-day. */
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s)

/** A news search and the period typed at its end ("electric cars, last month"), as the vendor's time_range. With none
 *  typed, a week: the vendor's own default is one day, which finds little on most topics. "last month" and "past year"
 *  need no comma. "today", "this week" and "last day" do, or an "in" or "from": "USA Today" and "NBC This Week" are topics. */
export function newsOf(t: string): { query: string; range: string } {
  const m = /^(.*?[^\s,–—-])(\s*,\s*|\s+[–—-]\s+|\s+)((?:from|in|over|for|during|since)\s+)?(?:the\s+)?(?:(last|past|this)\s+(day|week|month|year)|today)[\s.?!]*$/i.exec(t)
  const apart = m && (/[,–—-]/.test(m[2]!) || m[3])
  const plain = m && /^(?:last|past)$/i.test(m[4] ?? '') && !/^day$/i.test(m[5]!)
  if (!m || !(apart || plain) || /(?:^|\s)(?:the|a|an|in|from|over|for|during|since|to|vs\.?|versus|than|of|and|or)$/i.test(m[1]!)) return { query: t, range: 'week' }
  return { query: m[1]!, range: (m[5] ?? 'day').toLowerCase() }
}

/** What a press asks for: the call's full URL (and post-stats' JSON body), or the note saying what to fill in. */
export function requestOf(e: Endpoint, first: string, second = '', now?: number): { url: string; body?: string } | { note: string } {
  const url = BASE + pathOf(e.call)
  if (e.kind === 'none') return { url }
  const link = /^http/i.test(first.trim()), also = second.trim()
  const t = e.kind === 'handle' || (e.kind === 'channel' && !link) ? first.trim().replace(/^@/, '') : first.trim() || (e.kind === 'region' ? 'US' : '')
  const missing = [...(t ? [] : [e.ask]), ...(e.also && !also ? [e.also.ask] : [])]
  if (missing.length) return { note: fillIn(missing) }
  if (e.also?.param === 'date_from' && !isDay(also)) return { note: BAD_DATE }
  if (e.also?.param === 'date_from' && now !== undefined && also > dayOf(new Date(now))) return { note: FUTURE_DATE }
  const flat = (v: string) => v.replace(/\s*\n\s*/g, ' ')   // a tall box can hold line breaks; a search is one line
  if (e.call === 'GET search/news') {
    const n = newsOf(flat(t))
    return { url: `${url}?query=${enc(n.query)}&time_range=${n.range}` }
  }
  const one = (param: string, v: string) => ({ url: `${url}?${param}=${enc(flat(v))}${e.also ? `&${e.also.param}=${enc(flat(also))}` : ''}` })
  if (e.kind === 'channel') return one(link ? 'url' : 'handle', t)
  if (e.kind === 'company') return /^\d+$/.test(t) ? one('pageId', t) : one('companyName', t)
  if (e.kind === 'ad') return /^\d+$/.test(t) ? one('id', t) : one('url', t)
  if (e.kind === 'urls') {
    // The guard's plain -d body can't hold ' or ", nor the API host. An @ is fine in it: every TikTok link has one.
    const urls = t.split(/[\s,]+/).filter(Boolean)
    return urls.length <= 100 && urls.every(u => /^https?:\/\//i.test(u) && !/['"]/.test(u) && !u.toLowerCase().includes(API_HOST)) ? { url, body: JSON.stringify({ urls }) } : { note: NO_POST_STATS }
  }
  return one(e.kind === 'endpoint' ? 'id' : e.kind, t)
}

/** The Endpoints pick, as the prompt it submits (one line). */
export function endpointText(e: Endpoint, price: string, req: { url: string; body?: string }, capped = false): string {
  return `[SocialCrawl launcher] My pick from the Lookups tab, priced ${price}: make exactly one SocialCrawl call, ` +
    `${e.call.slice(0, e.call.indexOf(' '))} ${req.url}${req.body ? ` with body ${req.body}` : ''}. Use one plain curl in the Bash tool ` +
    `with the API key header from the socialcrawl skill, save the reply with -o /tmp/sc-${slugOf(e.call)}.json, then summarise it.` + (capped ? RUN_WAIT : '')
}

/** The pane's own words for each packages.json option, by `row:id`: a short name, what it does, and its box's label and
 *  example (none when it needs nothing). packages.json's longer label still goes in the prompt. */
export const COMBO_WORDS: Record<string, readonly [name: string, what: string, ask?: string, eg?: string]> = {
  'website:web-scrape': ['Read one web page', 'Gets the text of one web page, for sites that block a normal free read.',
    'Page link', 'https://example.com/pricing'],
  'website:site-teardown': ['Whole website teardown', 'Reads up to about 60 pages of a website (services, pricing, about) and lists every offer, price and claim, with the page each came from.',
    'Website link', 'https://example.com'],
  'competitor_offer:link-in-bio-recon': ['Offers behind a bio link', "Follows the link in someone's Instagram bio, such as a Linktree page, and maps what they sell, from free items up to the main offer.",
    'Instagram handle', '@nike'],
  'competitor_offer:site-teardown': ['Competitor website teardown', "Reads up to about 60 pages of a competitor's website and lists every offer, price and claim, with the page each came from.",
    "Competitor's website link", 'https://example.com'],
  'answer_with_sources:cited-answer': ['Answer with sources', "A written answer to your question from the live web, by Perplexity, with its sources. Tavily's web results can be added as a second opinion.",
    'Your question', 'What do business coaches charge per month?'],
  'answer_with_sources:news-pulse': ['Recent news catch-up', "What news sites published lately about a brand, product or topic, newest first, with each outlet and link. Uses Tavily's news search.",
    'Brand, product or topic', 'electric cars'],
  'answer_with_sources:search-news': ['News from several countries', 'News articles on a topic from Google News and Bing News, in the countries you name. Covers the last week unless you ask for another period.',
    'News topic and countries', 'electric cars, in the US and UK'],
  'answer_with_sources:prism-answers': ['Three AI answers compared', 'Asks Perplexity, Grok and Tavily the same question and shows their answers side by side, where they agree and the sources they used.',
    'Your question', 'What do business coaches charge per month?'],
  'people_saying:search-forums': ['Reddit and Hacker News threads', 'What people say about a topic on Reddit and Hacker News, with top comments. Korean topics also search Naver.',
    'Topic', 'airpods pro 3 battery'],
  'people_saying:search-everywhere': ['Search everywhere', 'One search across up to 18 places, including Reddit, X, YouTube, TikTok, Instagram, Threads, LinkedIn, Pinterest, Quora and news, in one ranked list of up to 40.',
    'Topic', 'AI for small business'],
  'people_saying:voice-of-customer': ['Voice of customer quotes', "Real quotes about a niche's problems, wants and objections, from a search of up to 18 places and the comments under 3 to 5 of the posts it finds.",
    'Niche or product', 'online fitness coaching'],
  'people_saying:share-of-voice': ['Share of voice, 2 to 5 brands', 'Compares how much 2 to 5 brands are talked about on web pages and social platforms, and how people feel about each.',
    '2 to 5 brands, with commas', 'Nike, Adidas, Puma'],
  'people_saying:campaign-tracker': ['Launch or campaign results', 'Web mentions of a launch before, during and after it, likes and views on social platforms, and who spread it most.',
    'Hashtag or campaign phrase', '#ShareACoke'],
  'people_saying:crisis-radar': ['Crisis check', 'Whether web mentions of a brand jumped on the last full day, and how negative they were. One check, not ongoing monitoring.',
    'Brand name', 'Nike'],
  'who_is:prism-creator-card': ['One handle across platforms', 'Looks up one handle on TikTok, Instagram, YouTube and X, and on Threads, Bluesky or Truth Social if you ask: followers, bio and verified badge on each.',
    'Handle', '@mrbeast'],
  'who_is:audience-demographics': ['TikTok audience makeup', "Which countries a TikTok creator's followers are in, from a sample, plus age and gender when TikTok publishes them. TikTok only.",
    'TikTok handle', '@charlidamelio'],
  'who_is:earned-media': ['Press coverage', 'Where a brand or person has been covered: news sites, Hacker News and other web pages, with the outlets that mention them most.',
    'Brand or person', 'Patagonia'],
  'who_is:creator-vetting': ['Creator background check', 'Checks one TikTok, YouTube or Instagram creator before a deal: engagement, low-quality commenters, posting rhythm, and controversy in news, Reddit and Hacker News.',
    "Creator's handle and platform", '@mrbeast on YouTube'],
  'who_is:audience-overlap': ['Shared TikTok audience', 'How many of the same people comment on two TikTok creators, from a sample. TikTok only.',
    'Two TikTok handles', '@nike @adidas'],
  'person_background:linkedin-profile': ['LinkedIn profile', 'One person on LinkedIn: headline, location, followers, About text and current job.',
    'LinkedIn profile link', 'https://www.linkedin.com/in/williamhgates/'],
  'person_background:linkedin-profile-complete': ['Full LinkedIn profile', "One person's full LinkedIn background: work history, education, skills and recommendations. No follower count.",
    'LinkedIn profile link', 'https://www.linkedin.com/in/williamhgates/'],
  'person_background:prism-adverse-screen': ['Risky-post screen', "Reads a person's recent public posts on LinkedIn, X, Facebook, Instagram, Threads or TikTok and flags risky ones, each with its link, for you to review.",
    'Profile link', 'https://www.instagram.com/yourname/'],
  'find_creators:search-creators': ['Find creators in a niche', 'Searches account names on TikTok, Threads and Instagram for your niche words. Ranked by how well they match, followers and verified badge.',
    'Niche', 'home espresso'],
  'find_creators:instagram-search-profiles': ['Instagram accounts by keyword', 'Finds Instagram accounts whose name matches your words.',
    'Word or phrase', 'yoga'],
  'find_creators:tiktok-search-users': ['TikTok accounts by keyword', 'Finds TikTok accounts that match your words, with follower, video and like counts.',
    'Word or phrase', 'cooking'],
  'find_creators:search-then-size': ['Find creators, then size them', 'Searches account names on TikTok, Threads and Instagram for your niche words, then checks 3 to 5 of them on TikTok, Instagram, YouTube and X for size.',
    'Niche', 'home espresso'],
  'buyers_leads:lead-discovery': ['People leaving a competitor', 'Public posts from people looking for an alternative to a competitor, on Reddit, Hacker News and other web pages, best leads first.',
    "Competitor's name", 'Kajabi'],
  'buyers_leads:prism-comment-leads': ['Buyers in TikTok comments', 'Searches TikTok for a keyword, opens the busiest posts and lists the commenters who sound ready to buy. TikTok only.',
    'Keyword', 'meal prep'],
  'reviews_reputation:trustpilot-reviews': ['Trustpilot reviews', "One company's newest reviews on Trustpilot, 20 at a time, each marked with how it feels and the problem it raises.",
    "Company's website", 'www.nike.com'],
  'reviews_reputation:g2-reviews': ['G2 software reviews', "One software product's reviews on G2, each marked with how it feels and the problem it raises.",
    'G2 product name or link', 'postman'],
  'reviews_reputation:prism-product-reviews': ['Product reviews from shops', 'Reviews of one product on Amazon and Google Shopping, with ratings and the main pros and cons. Trustpilot, which rates the company, can be added.',
    'Product name', 'airpods pro 3'],
  'reviews_reputation:reputation-report': ['Reputation report', 'What Trustpilot, the app stores and web pages say about a brand, blended into one score with the main praise and complaints. Adds Google Business for a local business.',
    'Brand name', 'Nike'],
  'trending:tiktok-trending': ['Trending on TikTok', 'About 13 videos popular on TikTok right now, with views and likes. The country only nudges the feed; most of it is worldwide.',
    'Country code', 'GB'],
  'trending:tiktok-hashtags-popular': ['Trending TikTok hashtags', "The top 3 hashtags on TikTok's own trending list, overall or in one industry, over the last 7, 30 or 90 days. All industries together gives about 45.",
    'Industry', 'beauty'],
  'trending:instagram-reels-trending': ['Trending Instagram reels', "A small batch of reels from Instagram's public trending page, with like and comment counts."],
  'trending:youtube-shorts-trending': ['Trending YouTube Shorts', 'The Shorts trending on YouTube right now, about 70, with views, likes and the channel behind each.'],
  'trending:google-trends-trending-rising': ['Google Trends, now and rising', 'What people in one country are searching for on Google right now, plus the searches rising fastest around your topic.',
    'Topic', 'matcha'],
  'competitor_ads:ad-library-recon': ["Competitor's Facebook ads", "Finds a company in Facebook's public ad library, pulls the ads it's running now and breaks down up to five: hook, offer, button and link.",
    'Company or brand name', 'Nike'],
  'competitor_ads:tiktok-ads-top': ["TikTok's top ads", "TikTok's best-performing ads in one country, with click rates. Every advertiser, not one brand.",
    'Country code', 'GB'],
  'own_account_health:prism-creator-card': ['Your profile across platforms', 'Looks up your own handle on TikTok, Instagram, YouTube and X, and on Threads, Bluesky or Truth Social if you ask: followers, bio and verified badge on each.',
    'Your handle', '@yourname'],
  'own_account_health:instagram-profile-posts': ['Your best Instagram posts', 'Your recent Instagram posts, ranked by likes and comments.',
    'Your Instagram handle', '@yourname'],
  'own_account_health:prism-post-stats': ['Stats for your posts', 'Views, likes, comments and shares for up to 100 of your posts at once, from different platforms together. You pay per link.',
    'Post links, with a space between each', 'https://… https://…'],
  'audience_questions:quora-search-answers': ['Quora questions and answers', 'Questions people ask about a topic on Quora, and a separate search for answers written about it. Up to 10 of each per search.',
    'Topic', 'starting a coaching business'],
  'audience_questions:search-forums': ['Reddit and forum questions', 'Threads about a topic on Reddit and Hacker News, with top comments, to see what people ask. Korean topics also search Naver.',
    'Topic', 'starting a coaching business'],
  'audience_questions:audience-questions': ['Questions your audience asks', 'Collects real questions about a topic from Reddit and YouTube and groups them by what people want to know.',
    'Topic', 'starting a coaching business'],
  'carousel_text:instagram-profile-posts-then-media-screen-text': ['Words on Instagram carousels', "Finds the best-performing carousels among one Instagram account's latest 12 to 24 posts and reads the words on their slides.",
    'Instagram handle', '@nike'],
  'ai_visibility:ai-visibility-audit': ['Do AI tools mention you?', "Asks Perplexity and Grok the questions your buyers would ask, and shows how often they name you and any rivals you list. It doesn't check ChatGPT.",
    'Your brand name', 'Acme Coaching'],
  'dev_radar:dev-radar': ['Software tool radar', "What's new, what's broken and what people complain about in a software tool, from Hacker News and GitHub.",
    'Tool or topic', 'n8n'],
}

/** One Combos option: its Button key `row:id` (an id can sit in two rows), its packages.json row and id, its curated
 *  id (or null), its `quote.low–ceiling` price (or null), and the pane's words for it. */
export type Combo = { key: string; row: string; id: string; label: string; curated: string | null; price: string | null; name: string; what: string; fields: Field[] }

/** packages.json's rows in file order, each with its header and options; a curated option is priced from its workflow. */
export function combosOf(packages: unknown, curated: unknown): { row: string; header: string; options: Combo[] }[] {
  const rows = packages && typeof packages === 'object' ? (packages as { rows?: unknown }).rows : undefined
  const flows = curated && typeof curated === 'object' ? (curated as { workflows?: unknown }).workflows : undefined
  const flow = (id: string) => (Array.isArray(flows) ? flows.find((w: unknown) => (w as { id?: unknown } | null)?.id === id) : undefined) as Record<string, unknown> | undefined
  const price = (o: Record<string, unknown> | undefined) => {
    const low = (o?.quote as { low?: unknown } | undefined)?.low
    return isNum(low) && isNum(o?.ceiling) ? priceOf([low, o.ceiling]) : null
  }
  return (Array.isArray(rows) ? rows : []).map((r: Record<string, unknown>) => {
    const row = String(r.id)
    const options = (Array.isArray(r.options) ? r.options : []).map((o: Record<string, unknown>) => {
      const cur = typeof o.curated === 'string' ? o.curated : null
      const key = `${row}:${String(o.id)}`, label = String(o.label)
      const [name = label, what = '', ask, eg = ''] = Object.prototype.hasOwnProperty.call(COMBO_WORDS, key) ? COMBO_WORDS[key]! : []
      return { key, row, id: String(o.id), label, curated: cur, price: price(cur ? flow(cur) : o), name, what,
        fields: ask ? [{ id: `combo:${ask}`, ask, eg, optional: true }] : [] }
    })
    return { row, header: row.charAt(0).toUpperCase() + row.slice(1).replace(/_/g, ' '), options }
  })
}

/** The Combos pick, as the prompt it submits (one line), with what was typed for it. */
export function comboText(c: Pick<Combo, 'label' | 'row' | 'id' | 'curated' | 'fields'> & { price: string }, typed = ''): string {
  const t = shown(typed.trim()).replace(/"/g, "'")
  return `[SocialCrawl launcher] My pick from Combos on the Lookups tab, priced ${c.price}: run the research-plays option "${c.label}" ` +
    `(packages.json row ${c.row}, option ${c.id}${c.curated ? `, curated ${c.curated}` : ''}). ` + (t && c.fields[0] ? `${c.fields[0].ask}: "${t}". ` : '') +
    `Ask me only for what it can't run without, show the price gate, then run it.`
}

// ---- The Suggested tab (5c, D45/D46). Haiku reads the brand's business-config.md, the person's last prompts and this
// session's call paths, and answers ids. Only an id that is a real Endpoints or Combos button key is kept, and a press
// runs that button's own text: Haiku's words reach a dim Text and nothing else.

/** One suggestion: a button key and a one-line reason. */
export type Suggestion = { id: string; why: string }

/** The allowed ids: the Endpoints keys from ENDPOINTS and the Combos keys from the rows the Combos tab draws. */
export function allowOf(combos: readonly { options: readonly Combo[] }[]): Set<string> {
  return new Set([...ENDPOINTS.map(x => slugOf(x.call)), ...combos.flatMap(r => r.options.map(o => o.key))])
}

/** Every allowed id with its name and price, for the system text. */
export function choicesOf(costs: unknown, combos: readonly { options: readonly Combo[] }[]): { id: string; name: string; price: string }[] {
  return [
    ...ENDPOINTS.map(x => {
      const r = rangeIn(costs, x.call)
      return { id: slugOf(x.call), name: `${x.group} ${x.name}`, price: r ? priceOf(r) : 'no price' }
    }),
    ...combos.flatMap(r => r.options).map(o => ({ id: o.key, name: o.label, price: o.price ?? 'no price' })),
  ]
}

/** A reason made safe to draw: control characters, format and direction characters and line breaks become spaces; one line of at most 120 characters. */
export const whyOf = (v: unknown) => shown(typeof v === 'string' ? v : '').replace(/ {2,}/g, ' ').trim().slice(0, 120)

/** Haiku's reply as suggestions: one JSON line each, kept only when its id is in `ok` exactly (no trimming, no case
 *  folding); a repeat or a line that isn't JSON is skipped; the first 6. */
export function picksOf(reply: string, ok: ReadonlySet<string>): Suggestion[] {
  const out: Suggestion[] = []
  for (const l of reply.split('\n')) {
    let o: { id?: unknown; why?: unknown } | null
    try { o = JSON.parse(l) } catch { continue }
    const id = o?.id
    if (typeof id === 'string' && ok.has(id) && !out.some(p => p.id === id)) out.push({ id, why: whyOf(o?.why) })
    if (out.length === 6) break
  }
  return out
}

/** The `handle:` directly inside the top-level `user:` block of a workspace config, or null; a handle under any other
 *  key is never read. */
export function userHandle(yml: string): string | null {
  let inUser = false
  for (const l of yml.split(/\r?\n/)) {
    if (/^\s*(#|$)/.test(l)) continue
    if (/^\S/.test(l)) inUser = /^user:\s*(#.*)?$/.test(l)
    else if (inUser) {
      const m = /^\s+handle:\s*(["']?)([^"'\n]*?)\1\s*(#.*)?$/.exec(l)
      if (m) return m[2]!.trim() || null
    }
  }
  return null
}

/** A brand's folder name: lowercase letters and digits only (`My Brand` is `mybrand`). */
export const brandSlug = (handle: string) => handle.toLowerCase().replace(/[^a-z0-9]/g, '')

/** This sid's call paths from the call record, newest first, at most 20: the paths alone, never a line's other fields. */
export function pathsFor(jsonl: string, sid: string): string[] {
  const out: string[] = []
  for (const l of jsonl.split('\n')) {
    try {
      const o = JSON.parse(l) as Rec
      if (o && isCall(o) && o.sid === sid && Array.isArray(o.paths)) for (const p of o.paths) if (typeof p === 'string') out.push(p)
    } catch { /* not a whole line */ }
  }
  return out.slice(-20).reverse()
}

/** The system text: the reply's shape and the allowed ids with their names and prices. */
export function systemOf(choices: readonly { id: string; name: string; price: string }[]): string {
  return 'You suggest the next SocialCrawl research step for a person, from their brand, their recent requests and the calls ' +
    'they already made. Reply with 3 to 6 lines and nothing else, each one JSON object: {"id":"<an id from the list>","why":"<one ' +
    'short reason>"}. Use only ids from this list, copied exactly (id | name | price):\n' + choices.map(c => `${c.id} | ${c.name} | ${c.price}`).join('\n')
}

/** The request after the brand block: the recent prompts, oldest first, and this session's call paths, newest first. */
export function askOf(prompts: readonly string[], paths: readonly string[]): string {
  const list = (xs: readonly string[]) => (xs.length ? xs.map(x => `- ${x}`).join('\n') : '- none yet')
  return `The person's recent requests, oldest first:\n${list(prompts)}\n\nSocialCrawl calls made this session, newest first:\n${list(paths)}`
}

/** A completion's tokens: its four usage counts summed (a count that isn't a number is 0). */
export function usageOf(u: unknown): number {
  const o = (u && typeof u === 'object' ? u : {}) as Record<string, unknown>
  return ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'].reduce((n, k) => {
    const v = o[k]
    return n + (isNum(v) ? v : 0)
  }, 0)
}

export const LOADING = 'Finding suggestions…'
export const NO_NEW = 'No new suggestions'
export const notRefreshed = (why: string) => `Couldn't refresh: ${shown(why)}`
export const tokensLine = (n: number) => `Suggestions used ${fmt(n)} model tokens this session (not credits)`

// ---- The Round-up tab (5d, D47). This session's calls and the last routine come from the call record (D58: the
// guard writes `routine` on every line); the saved files from the Bash command of a counted call; the total is the Settings tab's own. The
// credits are the guard's quotes (`worst`, G:483), never the charge. register.tsx reads; this file decides.

/** A call-record line with its `ts`, or null when it isn't a JSON object with a string sid. */
type Line = Rec & { sid: string; ts?: unknown }
function lineOf(l: string): Line | null {
  try {
    const o: unknown = JSON.parse(l)
    return o && typeof o === 'object' && typeof (o as Rec).sid === 'string' && isCall(o as Rec) ? (o as Line) : null
  } catch {
    return null
  }
}

const pad = (n: number) => String(n).padStart(2, '0')
/** A record `ts` (UTC) as local `HH:MM`; `--:--` when it isn't a time. */
function hhmm(ts: unknown): string {
  const d = new Date(String(ts))
  return Number.isNaN(d.getTime()) ? '--:--' : `${pad(d.getHours())}:${pad(d.getMinutes())}`
}
/** A day on this computer's own calendar, as `YYYY-MM-DD`. */
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** A record `ts` as local `YYYY-MM-DD HH:MM`. */
const whenOf = (ts: unknown) => {
  const d = new Date(String(ts))
  return Number.isNaN(d.getTime()) ? 'an unknown time' : `${dayOf(d)} ${hhmm(ts)}`
}
const counted = (r: Rec) => isCall(r) && r.decision !== 'deny'

/** The record's text written since it was `size` bytes (R2-1): the bytes after `size` when the file grew, else all of
 *  it (no size known, or the file was cut or rotated). */
export function addedSince(text: string, size: number | null): string {
  const bytes = new TextEncoder().encode(text)
  return size !== null && size <= bytes.length ? new TextDecoder().decode(bytes.subarray(size)) : text
}

/** This sid's rows, newest first (a line that isn't whole is skipped): pass as `HH:MM · <paths without
 *  /v1/> · counted <worst> cr`, one per command; deny as `HH:MM · <paths> · refused: <reason>`, never counted. */
export function callRows(jsonl: string, sid: string): { paid: string[]; refused: string[] } {
  const out = { paid: [] as string[], refused: [] as string[] }
  for (const l of jsonl.split('\n').reverse()) {
    const r = lineOf(l)
    if (!r || r.sid !== sid) continue
    const head = `${hhmm(r.ts)} · ${(Array.isArray(r.paths) ? r.paths : []).filter((p): p is string => typeof p === 'string').map(p => p.replace(/^\/v1\//, '')).join(', ')}`
    if (counted(r)) out.paid.push(`${head} · counted ${String(r.worst)} cr`)
    else if (r.decision === 'deny') out.refused.push(`${head} · refused: ${refusalOf(r.kind)}`)
  }
  return out
}

/** The last routine: the newest other sid with a line whose `routine` is true, which the guard writes on every line
 *  of a Desktop routine run (D58). When it ran, the committed of its newest counted line, and its refusals by kind.
 *  Null when there is none. */
export function lastRoutine(jsonl: string, sid: string): { from: unknown; to: unknown; spent: unknown; refused: [string, number][] } | null {
  const lines = jsonl.split('\n').map(lineOf).filter((r): r is Line => r !== null && r.sid !== sid)
  const routines = new Set(lines.filter(r => r.routine === true).map(r => r.sid))
  const newest = [...lines].reverse().find(r => routines.has(r.sid))
  if (!newest) return null
  const its = lines.filter(r => r.sid === newest.sid)
  const paid = its.filter(counted)
  const refused = new Map<string, number>()
  for (const r of its) if (r.decision === 'deny') refused.set(String(r.kind), (refused.get(String(r.kind)) ?? 0) + 1)
  return { from: its[0]!.ts, to: newest.ts, spent: paid.length ? paid[paid.length - 1]!.committed : 0, refused: [...refused] }
}

/** The last routine's lines as the pane draws them. */
export function routineLines(r: NonNullable<ReturnType<typeof lastRoutine>>): string[] {
  return [`Ran ${whenOf(r.from)} to ${whenOf(r.to)}`, `Run total at its last call: ${String(r.spent)} cr (later changes to it are not shown)`,
    `Refused: ${r.refused.length ? r.refused.map(([k, n]) => `${n} ${refusalShort(k)}`).join(', ') : 'none'}`]
}

/** A Bash command's output files: the word after `-o`, `>` or `>>`, quotes taken off; `2>…`, `&>…`, `>&…`, `-` and
 *  /dev/null are not files. Quotes are read, so a `>` inside one is text. An unbalanced quote gives none. */
export function outputsOf(cmd: string): string[] {
  const toks: { op?: string; w?: string }[] = []
  const OP = /\d*(?:>>|>&|>)|&>>?|&&|\|\||[;&|()<\n]/y
  let i = 0
  while (i < cmd.length) {
    const c = cmd[i]!
    if (c === ' ' || c === '\t') { i++; continue }
    if (c === '#') {   // a comment runs to the end of its line
      while (i < cmd.length && cmd[i] !== '\n') i++
      continue
    }
    OP.lastIndex = i
    const m = OP.exec(cmd)
    if (m) {
      toks.push({ op: m[0] })
      i += m[0].length
      continue
    }
    let w = ''
    while (i < cmd.length && !' \t\n;&|()<>'.includes(cmd[i]!)) {
      const q = cmd[i]!
      if (q === "'" || q === '"') {
        let e = i + 1
        while (e < cmd.length && cmd[e] !== q) e += q === '"' && cmd[e] === '\\' ? 2 : 1
        if (e >= cmd.length) return []
        w += cmd.slice(i + 1, e)
        i = e + 1
      } else w += cmd[i++]
    }
    toks.push({ w })
  }
  const out: string[] = []
  toks.forEach((t, k) => {
    const to = toks[k + 1]?.w
    if ((t.w === '-o' || t.op === '>' || t.op === '>>') && to && to !== '-' && to !== '/dev/null') out.push(to)
  })
  return [...new Set(out)]
}

/** Where a Bash path is for this machine: `/tmp/…` under TEMP (Git Bash's /tmp is %TEMP%, measured), `/c/…` as
 *  `C:/…`, `~/…` under the home; anything else as given. */
export function mapPath(p: string, temp: string | undefined, home: string | undefined): string {
  const fwd = (s: string) => s.replace(/\\/g, '/').replace(/\/+$/, '')
  let m = /^\/tmp(\/.*)?$/.exec(p)
  if (m && temp) return fwd(temp) + (m[1] ?? '')
  m = /^\/([a-zA-Z])(\/.*)?$/.exec(p)
  if (m) return `${m[1]!.toUpperCase()}:${m[2] ?? '/'}`
  m = /^~(\/.*)?$/.exec(p)
  if (m && home) return fwd(home) + (m[1] ?? '')
  return p
}

/** A path's file name, cut to 120 characters (a long one would fill the tree's text room and push Summarize out). */
export const nameOf = (p: string) => {
  const n = shown(p.split(/[\\/]/).filter(Boolean).pop() ?? p)
  return n.length > 120 ? `${n.slice(0, 119)}…` : n
}
/** A path with a drive or a leading slash; a relative one has no folder the mod knows (R2-6). */
export const isAbsolute = (p: string) => /^(?:[a-zA-Z]:)?[\\/]/.test(p)
/** A path as a `file:///` link. */
export const fileHref = (p: string) => `file:///${encodeURI(p.replace(/\\/g, '/').replace(/^\/+/, '')).replace(/[#?]/g, encodeURIComponent)}`

/** What Summarize may not carry (D47): the research suggester's wake word, intent phrases, URL shape (RS:63-72, as
 *  written there) and `@`; the guard's folder, its files and its save step; and (R2-2) control, line separator,
 *  format and bidi characters. */
export const UNSAFE = [/social[\s-]?crawl/i, /research/i, /\blook(?:ing|ed|s)?\s+into\b/i, /\bfind(?:ing|s)?\s+out\s+about\b/i,
  /(?:\bhttps?:\/\/[^\s<>"')]+)|(?:\bwww\.[a-z0-9][a-z0-9-]*\.[a-z]{2,})|(?:\b[a-z0-9][a-z0-9-]*\.[a-z]{2,}\/[^\s<>"')]*)/i,
  /@/, /revxl/i, /budget-?write/i, /credit-guard/i, /sessions\//i,
  /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/]
/** A fact Summarize may carry: at most 300 characters, and nothing in UNSAFE, read as written and lowercased (as
 *  research-suggest reads a prompt, RS:290). */
export const safeFact = (s: string) => s.length <= 300 && !UNSAFE.some(re => re.test(s) || re.test(s.toLowerCase()))

/** Summarize's prompt: the pane's paid rows, saved files (each in double quotes) and total, and an ask for the Read
 *  tool only. A row or path that isn't a safeFact (or a path holding a `"`) is left out; at most 20 of each are listed;
 *  the rest are counted, so the text wakes no suggester and names no guard file. */
export function summaryOf(paid: readonly string[], files: readonly string[], spent: number | null, limit: number | null, usage: number | null): string {
  const list = (xs: readonly string[], quote: boolean) => {
    const kept = xs.filter(x => safeFact(x) && !(quote && x.includes('"'))).slice(0, 20)
    const left = xs.length - kept.length
    return (kept.map(x => (quote ? `"${x}"` : x)).join('; ') || 'none') + (left ? ` (${left} more not listed here.)` : '.')
  }
  const counted = spent === null ? UNKNOWN : `${fmt(spent)} of ${limit ? fmt(limit) : 'automatic cap'} credits`
  return 'Summarize what this session pulled, using only the facts below and the Read tool for the saved files. ' +
    `Make no new calls and run no commands. Calls: ${list(paid, false)} Saved files: ${list(files, true)} ` +
    `Counted: ${counted}. ${usage === null ? 'No Usage read yet.' : `Usage read from the ledger: ${fmt(usage)} ${plural(usage, 'credit')}.`}`
}

export const QUOTES_NOTE = "Each row shows what the guard counted before the call ran. Usage is what the guard has read back from SocialCrawl's ledger."
export const NO_ROUTINE = 'No routine run found.'

/** Text made safe to draw (display only): control, line separator, format and bidi characters become spaces. */
export const shown = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ')

const REFUSALS: Record<string, [string, string]> = {
  'over-limit': ['over the limit', 'Raise the limit in Settings to go further (20,000 is the highest).'],
  'transcript-locked': ['transcripts blocked', 'Change this in Settings.'],
  'not-plain': ['not one plain call', 'Ask Claude to run it as one plain call.'],
  lost: ['session total lost', 'Start a new session to continue.'],
  error: ['guard could not read or save its files', "Try the call again; if it keeps happening, ask Claude to check the guard's session and settings files."],
}
export function refusalShort(kind: unknown): string {
  return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(REFUSALS, kind) ? REFUSALS[kind]![0] : 'refused by the guard'
}
export function refusalOf(kind: unknown): string {
  const fix = typeof kind === 'string' && Object.prototype.hasOwnProperty.call(REFUSALS, kind) ? REFUSALS[kind]![1] : ''
  return `${refusalShort(kind)}.${fix ? ` ${fix}` : ''}`
}
export const balanceState = (fail: string | null): string => fail === null ? 'not checked yet' : fail === 'no-key' ? 'no usable SocialCrawl key found' : 'last check failed'

type Column = { label: string; value: string; sub: string; warn?: boolean }
export const columnText = (c: Column) => `${c.label}: ${c.value}${c.sub ? ' · ' + c.sub : ''}`

export function bandColumns(limit: number | null, limitUnknown: boolean, calls: ReturnType<typeof callRows>, recordFailed: boolean,
  snap: Snap | null, fail: string | null, last: Rec | null, full: number | null, now: number): Column[] {
  const path = Array.isArray(last?.paths) && typeof last.paths[0] === 'string' ? last.paths[0].replace(/^\/v1\//, '') : ''
  const [site = '', call = ''] = path.split('/')
  const name = shown([siteName(site), call.replace(/[-_]/g, ' ').toLowerCase()].filter(Boolean).join(' '))
  const refused = last?.decision === 'deny'
  const at = Date.parse(String(last?.ts))
  const quote = isNum(last?.worst) ? `${fmt(last.worst)} cr` : UNKNOWN
  return [
    { label: 'Session limit', value: limitUnknown ? UNKNOWN : limit === null ? 'automatic cap' : `${fmt(limit)} cr`, sub: 'change: Limit button' },
    { label: 'Calls', value: recordFailed ? UNKNOWN : String(calls.paid.length), sub: recordFailed ? '' : `${calls.refused.length} refused` },
    { label: 'Account balance', value: snap ? `${fmt(snap.balance)} cr` : fail === null ? UNKNOWN : 'unavailable',
      sub: snap ? `checked ${ageOf(now - snap.at)}` : fail === null ? '' : balanceState(fail) },
    { label: 'Last call', value: recordFailed ? UNKNOWN : last ? name || UNKNOWN : 'none yet', warn: refused,
      sub: !last ? '' : refused ? `refused: ${refusalShort(last.kind)}` : `${quote} · ${Number.isFinite(at) ? ageOf(now - at) : UNKNOWN}` },
    { label: 'Counted in full', value: full === null ? UNKNOWN : String(full), sub: full === null ? '' : full ? 'still counted in full' : 'all settled' },
  ]
}

// A desktop host whose Button refuses Box children gets the plain Button instead (H-68); any other error still throws.
export function pillOrPlain<T>(desktop: boolean, key: string, build: (drawn: boolean) => T): T {
  if (desktop) {
    try { return build(true) } catch (error) {
      if (!String(error).includes(`Button key="${key}"> holds strings and Text, not <Box>`)) throw error
    }
  }
  return build(false)
}

// ---- The Lantern look (M2). Svg draws on desktop; register.tsx draws the same facts as Text elsewhere.
// Hex lives only in the palettes below; markup colors are var(--name, dark fallback), other values numeric or esc()'d.

// Two palettes, one per app mode. The markup names CSS variables; each drawing's <style> sets them, dark by
// default and light under prefers-color-scheme: light. Each var() falls back to the dark value if the style is dropped.
const DARK = { card: '#111113', card2: '#17171A', line: '#26262B', faint: '#34343A', ink: '#F3F2EF', muted: '#8C8C93', acc: '#FF5A3C', acc2: '#FF8A70',
  amberInk: '#F5B14C', amberEdge: '#986B2B', good: '#62D69A', warn: '#F5B14C', lamp: '#45211C' }
const LIGHT: typeof DARK = { card: '#FFFFFF', card2: '#F6F4F0', line: '#E2DED7', faint: '#DCD7CF', ink: '#1A1917', muted: '#66635E', acc: '#E5472C', acc2: '#B83A22',
  amberInk: '#855309', amberEdge: '#694008', good: '#1B7A48', warn: '#B3700F', lamp: '#FFE3D9' }
const vars = (p: typeof DARK) => Object.entries(p).map(([k, v]) => `--${k}:${v}`).join(';')
const MODES = `<style>svg{${vars(DARK)}}@media (prefers-color-scheme: light){svg{${vars(LIGHT)}}}</style>`
const L = { ...Object.fromEntries((Object.keys(DARK) as (keyof typeof DARK)[]).map(k => [k, `var(--${k}, ${DARK[k]})`])) as Record<keyof typeof DARK, string>,
  font: "Geist, 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif" }

function short(n: number): string {
  if (n < 1000) return String(n)
  const k = n / 1000
  return `${k >= 10 ? Math.round(k) : Math.round(k * 10) / 10}k`
}
export type Drawing = { source: string; alt: string }
type PaneDrawing = Drawing & { width: number; height: number }
const ROW_PX = 20
/** Pane SVGs need a px width ≤ 340 and a px height, alone in a non-shrinking, overflow-hidden
 * Box of ceil(height / 20) rows. Keep scroll renders free of file reads. */
export const steadySvg = (Box: any, Svg: any, { key, ...drawing }: PaneDrawing & { key: string }) =>
  Box({ key: `${key}-hold`, height: Math.ceil(drawing.height / ROW_PX), overflow: 'hidden', flexShrink: 0, children: [Svg(drawing)] })
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;').replace(/"/g, '&quot;')

const svg = (w: number, h: number, body: string, defs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${MODES}${defs ?`<defs>${defs}</defs>` : ''}${body}</svg>`
const text = (x: number, y: number, size: number, fill: string, s: string, more = '') =>
  `<text x="${x}" y="${y}" font-family="${L.font}" font-size="${size}" fill="${fill}" ${more}>${s}</text>`
const eyebrowAt = (x: number, y: number, s: string, more = '') => text(x, y, 9, L.muted, esc(s), `letter-spacing="1.8" ${more}`)
const lamp = (id: string, cx: string, cy: string, base: string) =>
  `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="75%"><stop offset="0" stop-color="${L.lamp}"/><stop offset="1" stop-color="${base}"/></radialGradient>`

const share = (spent: number, limit: number | null) => limit === null ? 0 : Math.max(0, Math.min(1, spent / limit))
const arcFill = (tone: Tone) => tone === 'warning' ? L.warn : L.acc

/** The band's slim pill: a small 270-degree ring for the spending share, then credits left, the limit and Usage on one line. */
export function bandDial(spent: number | null, limit: number | null, tone: Tone, usage: number | null): Drawing & { width: number } {
  const left = limit === null || spent === null ? null : Math.max(0, limit - spent)
  const of = spent === null ? '' : limit === null ? 'automatic cap' : `of ${fmt(limit)} cr`
  const num = spent === null ? UNKNOWN : short(left ?? spent), tag = spent === null ? '' : limit === null ? 'COUNTED' : 'LEFT', use = usageWords(usage)
  // shortcut: text widths are estimated per character, not measured; widen these steps if a font draws wider.
  const xTag = 30 + num.length * 7.4 + 5, xOf = xTag + tag.length * 7.4 + 4, xUse = xOf + of.length * 6.2 + 10
  const width = Math.round(xUse + use.length * 5.9 + 14)
  const c = 2 * Math.PI * 7, sweep = c * 0.75, lit = spent === null ? 0 : sweep * share(spent, limit)
  const ring = (stroke: string, len: number) =>
    `<circle cx="16" cy="13" r="7" fill="none" stroke="${stroke}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${len.toFixed(2)} ${c.toFixed(2)}" transform="rotate(135 16 13)"/>`
  return {
    source: svg(width, 26, `<rect x="1" y="1" width="${width - 2}" height="24" rx="12" fill="url(#b)" stroke="${L.line}"/>` +
      ring(L.faint, sweep) + (lit > 0.3 ? ring(arcFill(tone), lit) : '') +
      text(30, 17, 12, L.ink, num, 'font-weight="600"') + eyebrowAt(xTag, 17, tag) +
      text(xOf, 17, 12, L.ink, esc(of), 'font-weight="500"') + text(xUse, 17, 11, L.muted, esc(use)), lamp('b', '4%', '50%', L.card)),
    alt: (spent === null ? UNKNOWN : limit === null ? `${fmt(spent)} ${plural(spent, 'credit')} counted this session, automatic cap` : `${fmt(left!)} of ${fmt(limit)} credits left this session`) + `; ${usageWords(usage)}`,
    width,
  }
}

export function detailStrip(columns: Column[]): PaneDrawing {
  const cut = (s: string, max: number) => esc(s.length > max ? s.slice(0, max - 1) + '…' : s)
  const cells = columns.map(({ label, value, sub, warn }, i) => {
    const edge = i * 144, x = edge + (i ? 12 : 0)
    return (i ? `<line x1="${edge}" x2="${edge}" y1="14" y2="62" stroke="${L.faint}"/>` : '') +
      text(x, 24, 12, L.muted, cut(label, 20)) + text(x, 44, 16, L.ink, cut(value, 15), 'font-weight="600"') +
      text(x, 61, 12, warn ? L.warn : L.muted, cut(sub, 20))
  })
  return { width: 720, height: 64, alt: columns.map(columnText).join('; ') + '.',
    source: svg(720, 64, `<line x1="0" x2="720" y1="0.5" y2="0.5" stroke="${L.line}"/>` + cells.join('')) }
}

/** Card 1: this session's spending, 48 lantern ticks and the credits left before the limit. */
export function sessionCard(spent: number | null, limit: number | null, tone: Tone): PaneDrawing {
  return sessionPanel(spent, limit, tone)
}

export function summaryCard(spent: number | null, limit: number | null, tone: Tone, calls: number, refused: number,
  balance: number | null, age: string, unavailable: string, usage: number | null, full: number | null): PaneDrawing {
  const facts = detailFacts(calls, refused, balance, age, unavailable, usage, full)
  const detail = balance === null ? unavailable : `checked ${age}`
  const y = limit === null ? 113 : 97
  const column = (x: number, label: string, tick: string, value: string, sub: string, ink: string) =>
    `<rect x="${x}" y="${y - 7}" width="3" height="8" rx="1" fill="${tick}"/>` + eyebrowAt(x + 8, y, label) +
    text(x, y + 21, 18, ink, esc(value), 'font-weight="300"') + text(x, y + 35, 10, L.muted, esc(sub))
  const body = `<line x1="18" x2="322" y1="${y - 14}" y2="${y - 14}" stroke="${L.line}"/>` +
    column(18, 'USAGE', L.good, facts.used, facts.count, L.good) +
    column(176, 'ACCOUNT BALANCE', L.acc, facts.bal, detail, L.ink) +
    (facts.still ? text(18, y + 48, 10, L.muted, esc(facts.still)) : '')
  return sessionPanel(spent, limit, tone, { body, alt: facts.usageAlt + ' ' + facts.balanceAlt, height: y + (facts.still ? 56 : 43) })
}

function sessionPanel(spent: number | null, limit: number | null, tone: Tone, details?: { body: string; alt: string; height: number }): PaneDrawing {
  const width = 340, height = details?.height ?? (limit === null ? 152 : 136)
  const fraction = spent === null || limit === null ? null : share(spent, limit)
  const n = 48, x0 = 18, pitch = (width - 2 * x0 - (details ? 34 : 0)) / n, lit = fraction === null ? 0 : Math.round(fraction * n)
  const left = limit === null || spent === null ? null : Math.max(0, limit - spent)
  let ticks = ''
  for (let i = 0; i < n; i++) {
    const on = i < lit, lead = on && i === lit - 1
    ticks += `<rect x="${(x0 + i * pitch).toFixed(1)}" y="${details ? (lead ? 47 : 49) : (lead ? 76 : 79)}" width="4.6" height="${details ? (lead ? 11 : 7) : (lead ? 20 : 14)}" rx="2.3" fill="${on ? (lead && tone !== 'warning' ? L.acc2 : arcFill(tone)) : L.faint}"/>`
  }
  const head = spent === null ? UNKNOWN : limit === null ? `${fmt(spent)} cr counted · automatic cap` : `${fmt(spent)} of ${fmt(limit)} cr counted`
  const headline = spent === null ? UNKNOWN : `${fmt(spent)}<tspan font-size="14" fill="${L.muted}" letter-spacing="0">${limit === null ? ' cr counted · automatic cap' : ` of <tspan fill="${L.ink}" font-weight="500">${fmt(limit)} cr</tspan> counted`}</tspan>`
  const footLines = limit === null ? ['Automatic cap: a quarter of your account balance as the', 'guard first read it this session, up to 500; 500 while', 'the guard has no balance it can use'] : [left === null ? `Left: ${UNKNOWN}` : `${fmt(left)} cr left before the limit`]
  const foot = footLines.join(' ')
  return {
    width, height,
    source: svg(width, height, `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="20" fill="url(#h)" stroke="${L.line}"/>` +
      eyebrowAt(x0, details ? 16 : 28, 'THIS SESSION') + text(x0, details ? 42 : 62, 30, L.ink, headline, 'font-weight="300" letter-spacing="-0.6"') +
      (left === null ? '' : eyebrowAt(220, details ? 16 : 28, 'LEFT', 'text-anchor="end"') + text(width - x0, details ? 17 : 28, details ? 15 : 18, L.good, `${fmt(left)}<tspan font-size="12" fill="${L.muted}"> cr</tspan>`, 'text-anchor="end" font-weight="500"')) +
      ticks + text(x0, details ? 70 : left === null ? 113 : 122, details ? 10 : 11, L.muted, left === null
        ? footLines.map((line, i) => `<tspan x="${x0}" dy="${i === 0 ? 0 : details ? 11 : 14}">${esc(line)}</tspan>`).join(' ') : esc(foot), `aria-label="${esc(foot)}"`) +
      (fraction === null ? '' : text(width - x0, details ? 56 : 122, 11, L.muted, `${Math.round(fraction * 100)}%`, 'text-anchor="end"')) + (details?.body ?? ''), lamp('h', '88%', '0%', L.card)),
    alt: `This session: ${head}. ${foot}.` + (details ? ' ' + details.alt : ''),
  }
}

function detailFacts(calls: number, refused: number, balance: number | null, age: string, unavailable: string, usage: number | null, full: number | null) {
  const bal = balance === null ? 'unavailable' : `${fmt(balance)} cr`
  const used = usage === null ? 'none read yet' : `${fmt(usage)} cr`
  const count = `${calls} ${plural(calls, 'call')} · ${refused} refused on record`
  const still = full !== null && full > 0 ? `${full} still counted in full` : ''
  const usageAlt = `Usage: ${used}. ${count}${still ? ` · ${still}` : ''}.`
  const balanceAlt = `Account balance: ${bal}${balance === null ? `, ${unavailable}` : `, checked ${age}`}.`
  return { bal, used, count, still, usageAlt, balanceAlt }
}

/** Cards 2 and 3: ledger Usage and the latest account balance snapshot. */
export function detailCards(calls: number, refused: number, balance: number | null, age: string, unavailable: string, usage: number | null, full: number | null) {
  const width = 340, height = 114
  const tile = (bar: string) => `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="16" fill="${L.card2}" stroke="${L.line}"/><rect x="19" y="1" width="28" height="3" rx="1.5" fill="${bar}"/>`
  const { bal, used, count, still, usageAlt, balanceAlt } = detailFacts(calls, refused, balance, age, unavailable, usage, full)
  const usageBody = tile(L.good) + eyebrowAt(19, 26, 'USAGE') + text(19, 56, usage === null ? 16 : 24, L.good, esc(used), 'font-weight="300"') +
      text(19, 78, 10, L.muted, esc(count)) + (still ? text(19, 98, 10, L.muted, esc(still)) : '')
  const balanceBody = tile(L.acc) + eyebrowAt(19, 26, 'ACCOUNT BALANCE') +
      text(19, 56, balance === null ? 16 : 24, L.ink, esc(bal), 'font-weight="300"') + text(19, 78, 11, L.muted, esc(balance === null ? unavailable : `checked ${age}`))
  // Keep the individual drawings and their combined representation for existing consumers.
  return {
    tiles: [{ width, height, source: svg(width, height, usageBody), alt: usageAlt },
      { width, height, source: svg(width, height, balanceBody), alt: balanceAlt }] as const,
    width, height: height * 2, alt: `${usageAlt} ${balanceAlt}`,
    get source() { return svg(width, height * 2, usageBody + `<g transform="translate(0 ${height})">${balanceBody}</g>`) },
  }
}

export const PILL_COLOURS = {
  coral: {
    selected: { dark: ['#FF5A3C', '#111113'], light: ['#B83A22', '#FFFFFF'] },
    tinted: { dark: ['#45211C', '#FF5A3C'], light: ['#FFE3D9', '#B83A22'] },
  },
  amber: {
    selected: { dark: ['#F5B14C', '#111113'], light: ['#855309', '#FFFFFF'] },
    tinted: { dark: ['#3A2A10', '#F5B14C'], light: ['#FBEBCF', '#855309'] },
  },
} as const

export function pill(label: string, tone: keyof typeof PILL_COLOURS, selected: boolean, width: number, fontPx: number): PaneDrawing {
  const { dark, light } = PILL_COLOURS[tone][selected ? 'selected' : 'tinted']
  const colours = (pair: readonly [string, string]) => `--fill:${pair[0]};--ink-pill:${pair[1]}`
  const theme = `<style>svg{${colours(dark)}}@media (prefers-color-scheme: light){svg{${colours(light)}}}</style>`
  const rect = `<rect x="0.5" y="0.5" width="${width - 1}" height="19" stroke="${tone === 'amber' ? L.amberEdge : L.acc2}" rx="${tone === 'amber' ? 10 : 6}" fill="var(--fill, ${dark[0]})"/>`
  return { width, height: 20, alt: label, source: svg(width, 20, theme + rect +
    text(width / 2, 10, fontPx, `var(--ink-pill, ${dark[1]})`, esc(label), 'text-anchor="middle" dominant-baseline="central" font-weight="700"')) }
}

export function flatTab(label: string, selected: boolean, width: number, size: number): PaneDrawing {
  const underline = selected ? `<line x1="1" x2="${width - 1}" y1="18.5" y2="18.5" stroke="${L.acc}" stroke-width="3"/>` : ''
  return { width, height: 20, alt: label, source: svg(width, 20, underline +
    text(width / 2, 13, size, selected ? L.ink : L.acc2, esc(label), 'text-anchor="middle" font-weight="600"')) }
}

function wrapLabel(label: string, columns: number, splitWords = true): string[] {
  if (label.length <= columns) return [label]
  const lines: string[] = []
  let line = ''
  for (const word of label.trim().split(/\s+/)) {
    if (line && line.length + 1 + word.length <= columns) { line += ' ' + word; continue }
    if (line) lines.push(line)
    if (!splitWords) { line = word; continue }
    line = ''
    for (const glyph of word) {
      if (line.length >= columns) { lines.push(line); line = '' }
      line += glyph
    }
  }
  return [...lines, line]
}

const controlPadding = 18
const controlGlyph = (size: number) => size * 0.9

export function controlWidth(label: string, available: number): number {
  // Round-up has no adjacent card. Reserve its queued width in the standalone face itself.
  const length = label === 'Summarize  →' ? 'Queued · Summarize'.length : label.length
  return Math.min(340, available, Math.max(50, length * controlGlyph(10) + controlPadding))
}

export function controlFace(label: string, available: number, selected = false): PaneDrawing {
  const width = controlWidth(label, available)
  const inner = Math.max(1, width - controlPadding)
  const size = label.split(/\s+/).some(word => word.length * controlGlyph(10) > inner) ? 9 : 10
  const columns = Math.max(1, Math.floor(inner / controlGlyph(size)))
  const lines = wrapLabel(label, columns, false)
  const height = 20 + (lines.length - 1) * 13
  const shape = `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="7" fill="${selected ? L.lamp : L.card}" stroke="${L.acc}"/>`
  return { width, height, alt: label, source: svg(width, height, shape +
    lines.map((line, i) => {
      const fit = line.length > columns ? ` textLength="${inner}" lengthAdjust="spacingAndGlyphs"` : ''
      return text(width / 2, 14 + 13 * i, size, L.ink, esc(line), 'text-anchor="middle" font-weight="600" xml:space="preserve"' + fit)
    }).join('')) }
}

/** A section's heading: a coral dot and letter-spaced capitals. */
export function eyebrow(label: string, width = 340): PaneDrawing {
  width = Math.min(340, width)
  const lines = wrapLabel(label.toUpperCase(), Math.max(1, Math.floor((width - 16) / 12.2)))
  const height = 16 * lines.length
  return { width, height, alt: label, source: svg(width, height, `<circle cx="5" cy="8" r="3" fill="${L.acc}"/>` +
    lines.map((line, i) => text(16, 12 + 16 * i, 10, L.ink, esc(line), 'letter-spacing="2.2" font-weight="600"')).join('')) }
}

/** The preview's route chip: the found labels, with the same accessible words on other surfaces. */
export function chip(words: string, found: boolean): PaneDrawing {
  const w = Math.min(340, Math.round(words.length * 6.3) + 34)
  return {
    width: w, height: 22,
    source: svg(w, 22, `<rect x="1" y="1" width="${w - 2}" height="20" rx="10" fill="${L.card2}" stroke="${L.line}"/><circle cx="12" cy="11" r="3.5" fill="${found ? L.good : L.muted}"/>` +
      text(22, 15, 11, found ? L.ink : L.muted, esc(words))),
    alt: words,
  }
}

/** Keep the full name. Move the price below it when the two cannot share a line. Its marker points down
 *  while its drawer is open. */
export function rowCard(name: string, price: string, width = 300, open = false): PaneDrawing {
  const w = Math.min(340, width)
  const pw = Math.min(w - 16, Math.ceil(price.length * 6.8) + 16)
  // The price drops below when the name's longest word would have to break beside it.
  const longest = Math.max(...name.split(/\s+/).map(word => word.length)) * 8
  const stacked = !!price && (w - pw - 28 < 96 || w - pw - 44 < longest)
  const nameWidth = w - 36 - (price && !stacked ? pw + 8 : 0)
  // 8px a character is above this font's average (about 6.6); a name of capitals alone could still run wider.
  const lines = wrapLabel(name, Math.max(1, Math.floor(nameWidth / 8)))
  const h = 28 + 15 * (lines.length - 1) + (stacked ? 22 : 0)
  const mid = stacked ? h - 14 : h / 2
  const px = stacked ? 10 : w - pw - 6
  const numbers = price.match(/\d[\d,]*/g) ?? []
  const max = numbers.length && !/\b(?:from|at least|unlimited|no (?:stated )?max)|\d\s*\+|\bor more\b/i.test(price)
    ? Math.max(...numbers.map(n => Number(n.replace(/,/g, '')))) : Infinity
  const [stroke, ink] = max <= 20 ? [L.muted, L.ink] : max <= 200 ? [L.warn, L.amberInk] : [L.acc, L.acc2]
  return { width: w, height: h, alt: price ? `${name}, ${price}` : name,
    source: svg(w, h, `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="13" fill="${L.card2}" stroke="${open ? L.acc : L.line}"/>` +
      `<path d="${open ? 'M10 12h8l-4 5z' : 'M12 10v8l5-4z'}" fill="${L.muted}"/>` +
      lines.map((line, i) => text(24, 18 + 15 * i, 12, L.ink, esc(line), 'font-weight="500"')).join('') +
      (price ? `<rect x="${px}" y="${mid - 9}" width="${pw}" height="18" rx="9" fill="${L.card}" stroke="${stroke}"/>` +
        text(px + pw / 2, mid + 4, 10.5, ink, esc(price), 'text-anchor="middle" font-weight="600"') : '')) }
}
