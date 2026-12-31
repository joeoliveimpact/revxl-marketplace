// The Lantern drawings for the workspace-superengine band and pane (preview). Pure: numbers in, SVG markup out.
// Svg draws on the desktop surface only; register.tsx draws a Text twin elsewhere. Hex lives in this file only.

const L = { card: '#111113', card2: '#17171A', line: '#26262B', faint: '#34343A', ink: '#F3F2EF', muted: '#8C8C93', acc: '#FF5A3C',
  good: '#62D69A', warn: '#F5B14C', glow: '#45211C', font: "Geist, 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif" }

export type Drawing = { source: string; alt: string }
/** What the band and the top cards show. `step`: 0 Start, 1 Working, 2 Closeout, 3 Continue. `approve` is null when
 *  Fewzhun is not detected (`fewzhun` false) or its count is not known yet: no approve lamp then. `fewzhunOld`: detected
 *  but older than the version that reports pending counts (C3). `approveChecked`: the runner asked and got no usable
 *  count (D3). `tasks` is null when the count is not known (D2): no tasks lamp then; `tasksWhy` says why. `app`: the
 *  tasks are that app's, not the session notes'; `more`: it has more than were counted. */
export type Counts = { approve: number | null; approveChecked: boolean; fewzhun: boolean; fewzhunOld: boolean; tasks: number | null;
  tasksWhy: 'old-layout' | 'no-handoff' | 'damaged' | 'unread' | null; waits: number; close: number; closed: boolean; step: number; app?: string; more?: boolean }

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;').replace(/"/g, '&quot;')
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
/** The task count as shown, `200+` when the app has more than were read. */
export const tasksN = (k: Counts) => `${k.tasks ?? '?'}${k.more ? '+' : ''}`

/** `px` multiplies only the markup's own width and height, never the viewBox: the same drawing at a larger intrinsic size. */
const svg = (w: number, h: number, body: string, defs = '', px = 1) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w * px}" height="${h * px}" viewBox="0 0 ${w} ${h}">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`
const text = (x: number, y: number, size: number, fill: string, s: string, more = '') =>
  `<text x="${x}" y="${y}" font-family="${L.font}" font-size="${size}" fill="${fill}" ${more}>${s}</text>`
const cap = (x: number, y: number, s: string, more = '') => text(x, y, 9, L.muted, esc(s), `letter-spacing="1.8" ${more}`)
const lampGlow = (id: string, cx: string, cy: string) =>
  `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="75%"><stop offset="0" stop-color="${L.glow}"/><stop offset="1" stop-color="${L.card}"/></radialGradient>`
/** `c` at `share` over the card colour, mixed here: a glow with no transparency (as M1 does). */
function mix(c: string, share: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
  return `#${[0, 1, 2].map(i => Math.round(ch(c, i) * share + ch(L.card, i) * (1 - share)).toString(16).padStart(2, '0')).join('')}`
}

/** The colour of each lamp: its own when it has a count, green at zero. No approve or tasks lamp while its count is unknown. */
export const lampColors = (k: Counts): { approve?: string; tasks?: string; close: string } =>
  ({ ...(k.approve === null ? {} : { approve: k.approve ? L.acc : L.good }), ...(k.tasks === null ? {} : { tasks: k.tasks ? L.ink : L.good }), close: k.close ? L.warn : L.good })
export const lampsAlt = (k: Counts) =>
  `${k.approve === null ? '' : `${k.approve} to approve, `}${k.tasks === null ? 'tasks not known yet' : `${tasksN(k)} ${k.tasks === 1 ? 'task' : 'tasks'} open`}, ${k.close} to close out.`

const LAMPS = { approve: 'to approve', task: 'task open', tasks: 'tasks open', close: 'to close out' }

/** The slim band (12.11): one 22 px line, a small dot, count and label per lamp. `labels` (12.12, beginner mode): the
 *  words after each count; each lamp is placed by its text's length, so longer words never overlap. Close together and
 *  with nothing after the last word: at 16 px each, a second digit pushed the band's buttons to a second line (Joe's
 *  look, round 8: "we need room to get to 3 digits"). `crock`: Crockpot's
 *  lamp last, a dot and a few bold words, in the same drawing so the whole band stays one Svg: coral while on, amber once
 *  stopped, faint while resting; its whole line (`alt`) goes in the alt text. */
export const CROCK_TONES = { on: L.acc, stopped: L.warn, idle: L.faint } as const
export function lampsSlim(k: Counts, labels: typeof LAMPS = LAMPS, crock?: { tone: keyof typeof CROCK_TONES; short: string; alt: string }): Drawing & { width: number } {
  const c = lampColors(k)
  const parts: [string, number | string, string][] = [...(c.approve === undefined || k.approve === null ? [] : [[c.approve, k.approve, labels.approve] as [string, number | string, string]]),
    ...(c.tasks === undefined || k.tasks === null ? [] : [[c.tasks, k.more ? tasksN(k) : k.tasks, k.tasks === 1 ? labels.task : labels.tasks] as [string, number | string, string]]), [c.close, k.close, labels.close]]
  let x = 4, body = ''
  const lamp = (col: string, words: string, chars: number) => {
    body += `<circle cx="${x + 5}" cy="11" r="7" fill="${mix(col, 0.25)}"/><circle cx="${x + 5}" cy="11" r="4" fill="${col}"/>` +
      text(x + 16, 15, 12, L.ink, words, 'font-weight="600"')
    x = Math.round(x + 16 + chars * 6.2 + 12)
  }
  for (const [col, n, label] of parts) lamp(col, `${n}<tspan fill="${L.muted}"> ${esc(label)}</tspan>`, String(n).length + label.length + 1)
  if (crock) lamp(CROCK_TONES[crock.tone], esc(crock.short), crock.short.length)
  const w = Math.ceil(x) - 6
  // Other labels: the same alt as lampsAlt, those words after each count; an unknown tasks count is said as lampsAlt says it.
  const said = parts.map(p => `${p[1]} ${p[2]}`)
  const alt = labels === LAMPS ? lampsAlt(k)
    : `${[...said.slice(0, -1), ...(k.tasks === null ? ['tasks not known yet'] : []), ...said.slice(-1)].join(', ')}.`
  return { source: svg(w, 22, body), alt: crock ? `${alt} ${crock.alt}` : alt, width: w }
}

/** An on/off switch (Joe 12.22: "a toggle is better"): green with the knob right when on, grey with it left when off. */
export const TOGGLE = { width: 36, height: 20 }
export const toggleArt = (isOn: boolean): Drawing => ({ alt: isOn ? 'on' : 'off',
  source: svg(TOGGLE.width, TOGGLE.height, `<rect x="1" y="1" width="34" height="18" rx="9" fill="${isOn ? L.good : L.faint}"/><circle cx="${isOn ? 26 : 10}" cy="10" r="7" fill="${L.ink}"/>`) })

/** The band's Details strip (12.12, ponytail pattern): a hairline, then four even columns of label, bold value and sub line.
 *  Same 720 x 64 frame and type sizes as ponytail's metrics strip, so both bands scale alike. */
export function detailStrip(k: Counts, side: number, saved: string): Drawing {
  const steps = ['Start', 'Working', 'Closeout', 'Continue']
  const foot = footOf(k)
  const W = 720, H = 64
  const cols: { label: string; value: string; sub: string; tone?: string }[] = [
    { label: 'session', value: steps[k.step] ?? '', sub: `${side} side · saved ${saved}` },
    { label: 'close out', value: plural(k.close, 'note', 'notes'), sub: k.closed ? 'written' : k.close ? 'not saved if you quit' : 'nothing yet', tone: k.close ? L.warn : undefined },
    { label: 'to approve', value: k.approve === null ? '?' : `${k.approve} waiting`, sub: approveSub(k) },
    { label: 'tasks', value: k.tasks === null ? '?' : `${tasksN(k)} open`, sub: tasksSub(k) },
  ]
  const colW = W / cols.length
  const fit = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
  let body = `<line x1="0" y1="0.5" x2="${W}" y2="0.5" stroke="${L.ink}" stroke-opacity=".14"/>`
  cols.forEach((c, i) => {
    const x = i * colW + (i ? 12 : 0)
    if (i) body += `<line x1="${i * colW}" y1="14" x2="${i * colW}" y2="${H - 2}" stroke="${L.ink}" stroke-opacity=".14"/>`
    body += text(x, 24, 12, L.muted, esc(c.label)) +
      text(x, 44, 16, L.ink, esc(fit(c.value, Math.floor((colW - 16) / 9))), 'font-weight="600"') +
      text(x, 61, 12, c.tone ?? L.muted, esc(fit(c.sub, Math.floor((colW - 16) / 6.2))))
  })
  // The four-step bar sits at the right of the session column, like ponytail's cost sparkline.
  steps.forEach((_, i) => { body += `<rect x="${colW - 16 - (4 - i) * 14}" y="38" width="11" height="4" rx="2" fill="${i < k.step ? L.good : i === k.step ? L.acc : L.faint}"/>` })
  return {
    source: svg(W, H, body),
    alt: `Step ${steps[k.step]}. ${side} side sessions running, saved ${saved}. ${foot.text}. To approve: ${k.approve === null ? 'not known yet' : `${k.approve} waiting`}, ${approveSub(k)}. Tasks open: ${k.tasks === null ? 'not known yet' : `${tasksN(k)} ${k.tasks === 1 ? 'task' : 'tasks'}`}, ${tasksSub(k)}.`,
  }
}

/** The wide "This session" card: notes to close out, side sessions, the four-step bar and the save line. */
export function sessionCard(k: Counts, side: number, saved: string): Drawing {
  const steps = ['Start', 'Working', 'Closeout', 'Continue']
  const bar = steps.map((s, i) =>
    `<rect x="${22 + i * 90}" y="76" width="82" height="8" rx="4" fill="${i < k.step ? L.good : i === k.step ? L.acc : L.faint}"/>` +
    text(22 + i * 90, 100, 10, i === k.step ? L.ink : L.muted, s)).join('')
  const foot = footOf(k)
  return {
    source: svg(400, 136,
      `<rect x="1" y="1" width="398" height="134" rx="20" fill="url(#s)" stroke="${L.line}"/>` +
      cap(22, 28, 'THIS SESSION') + cap(378, 28, 'SIDE SESSIONS', 'text-anchor="end"') +
      text(22, 62, 30, L.ink, `${k.close}<tspan font-size="14" fill="${L.muted}"> ${k.close === 1 ? 'note' : 'notes'} to close out</tspan>`, 'font-weight="300" letter-spacing="-0.6"') +
      text(378, 62, 22, L.good, `${side}<tspan font-size="12" fill="${L.muted}"> running</tspan>`, 'text-anchor="end" font-weight="600"') +
      bar +
      text(22, 122, 11, foot.tone === 'warning' ? L.warn : L.good, esc(foot.text)) +
      text(378, 122, 11, L.muted, esc(`saved ${saved}`), 'text-anchor="end"'),
      lampGlow('s', '88%', '0%')),
    alt: `This session: ${plural(k.close, 'note', 'notes')} to close out, ${side} side sessions running, step ${steps[k.step]}. ${foot.text}.`,
  }
}

/** The line under the step bar, also used as the Text twin on terminal and phone. */
export function footOf(k: Counts): { text: string; tone: 'success' | 'warning' } {
  if (k.closed) return { text: 'Closeout written', tone: 'success' }
  if (k.close) return { text: 'Quitting the app will not save these', tone: 'warning' }
  return { text: 'Nothing to close out yet', tone: 'success' }
}

/** The two smaller cards side by side: To approve (coral tab) and Tasks open (green tab). */
export function pairCards(k: Counts): Drawing {
  const tile = (x: number, bar: string) => `<rect x="${x}" y="1" width="194" height="98" rx="16" fill="${L.card2}" stroke="${L.line}"/><rect x="${x + 18}" y="1" width="28" height="3" rx="1.5" fill="${bar}"/>`
  const big = (x: number, n: number | string, unit: string) => text(x, 56, 26, L.ink, `${n}<tspan font-size="12" fill="${L.muted}"> ${esc(unit)}</tspan>`, 'font-weight="300" letter-spacing="-0.4"')
  const a = approveSub(k), t = tasksSub(k)
  return {
    source: svg(400, 100,
      tile(1, L.acc) + cap(19, 26, 'TO APPROVE') + big(19, k.approve ?? '?', 'waiting') + text(19, 80, 11, L.muted, esc(a)) +
      tile(205, L.good) + cap(223, 26, 'TASKS OPEN') + big(223, tasksN(k), k.tasks === 1 ? 'task' : 'tasks') + text(223, 80, 11, L.muted, esc(t))),
    alt: `To approve: ${k.approve === null ? 'not known yet' : `${k.approve} waiting`}, ${a}. Tasks open: ${k.tasks === null ? 'not known yet' : `${tasksN(k)} ${k.tasks === 1 ? 'task' : 'tasks'}`}, ${t}.`,
  }
}
export const approveSub = (k: Counts) =>
  (k.fewzhun && k.fewzhunOld ? 'Needs a Fewzhun update'
    : k.approve === null ? (k.fewzhun ? (k.approveChecked ? 'Fewzhun gave no count here' : 'checking...') : 'Fewzhun not detected yet')
    : k.approve ? 'waiting on you' : 'nothing waiting')
export const tasksSub = (k: Counts) =>
  (k.app ? `${k.tasks === null ? 'not read yet, ' : ''}in ${k.app.length > 18 ? `${k.app.slice(0, 15).trimEnd()}...` : k.app}`
    : k.tasks === null ? (k.tasksWhy === 'old-layout' ? 'after the upgrade' : k.tasksWhy === 'damaged' ? 'handoff needs repair' : 'no handoff yet')
    : k.waits ? `${k.waits} to do first` : 'nothing urgent')

/** A section's heading: a coral dot and letter-spaced capitals (M1's eyebrow). */
export function eyebrow(label: string): Drawing {
  return { source: svg(400, 16, `<circle cx="5" cy="8" r="3" fill="${L.acc}"/>` + text(16, 12, 10, L.ink, esc(label.toUpperCase()), 'letter-spacing="2.2" font-weight="600"')), alt: label }
}
