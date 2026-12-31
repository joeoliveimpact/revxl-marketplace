// The Tasks tab (Joe, 12.30.26: "Tasks should have a one click start/update?"): each open task with Start, which sends it
// to the chat, and Done, which ticks it off. Done goes where Closeout's does: a `closes:` line in this session's notes,
// written by scripts/suggestions.py, which also takes the task out of handoff.md. Undo puts both back.
// Joe's look, round 5: Undo sat above the list, away from the press, and "never showed"; and the buttons did not read as
// their task's. So each task is its own card, and a ticked one stays in its place, with Undo where Done was.
import type { EngineInterface } from 'claude-code'

import { settledOf } from './logic'
import type { HandoffItem, TrackerList } from './logic'
import { hookRun } from './io'
import { TASKS as W, TRACKER as T } from './words'

type Api = EngineInterface
/** `busy`: the task being ticked off or put back; one at a time. `sending`: tasks whose Start waits for Claude to finish
 *  what it is doing, which can take minutes, so it holds up nothing else. `last`: the task just ticked off,
 *  its place in the list, and the session whose notes hold the tick, so Undo looks there; `undo`: whether that press wrote one. */
export const tasks = { busy: '', sending: new Set<string>(), last: null as { id: string; title: string; sid: string; at: number; undo: boolean } | null }

/** `worked`: a Start counts as work in this session, as a typed message does. `reread`: reads handoff.md again. */
type At = { root: string; sid: string; worked: () => Promise<void>; reread: () => Promise<void> }

export async function startTask($: Api, at: At, t: { id: string; text: string }, app?: string): Promise<void> {
  if (tasks.sending.has(t.id)) return
  tasks.sending.add(t.id)
  try {
    const r = await $.prompt.submit({ text: app ? T.startText(t.text, t.id, app) : W.startText(t.text, t.id), consent: W.startAct })
    if (r.drop) $.ui.toast(W.notSent)
    else { $.ui.toast(W.sent); await at.worked() }
  } catch { $.ui.toast(W.notSent) }
  tasks.sending.delete(t.id)
}

export async function tick($: Api, at: At, t: { id: string; title: string; sid: string; at: number }, done: boolean): Promise<void> {
  if (tasks.busy) return
  tasks.busy = t.id
  try {
    const said = (await hookRun($, at.root, ['suggestions', done ? 'done' : 'notdone', '-', t.id, '--session', t.sid])).stdout, a = settledOf(said)
    if (a.ok && done) tasks.last = { ...t, undo: a.undo }
    else if (a.ok) { tasks.last = null; $.ui.toast(W.back(t.title)) }
    else $.ui.toast(a.reason || (said.trim() ? W.failed : W.noScript), { timeoutMs: 8000 })
  } catch { $.ui.toast(W.failed) }
  await at.reread().catch(() => {})     // also after a refusal: the list may be the thing that is out of date
  tasks.busy = ''
}

type Ui = { Box: any; Text: any; Button: any }

type Kit = { row: (children: unknown[]) => unknown; dim: (t: string) => unknown; card: Record<string, unknown>; redraw: () => unknown; beginner: boolean }

/** The list: at most five tasks, each a card with its text over its own buttons, then the priority and age. */
export function tasksBody($: Api, ui: Ui, kit: Kit, at: At | null, items: HandoffItem[]): unknown[] {
  const { Box, Text, Button } = ui, { row, dim, card, redraw } = kit
  const act = (go: () => Promise<void>) => () => { void go().catch(() => { tasks.busy = '' }).then(redraw); redraw() }
  const one = (key: string, children: unknown[]) => Box({ key, flexDirection: 'column', ...card, children })
  const out = items.slice(0, 5).map((t, i) => one(`task-${t.id}`, [
    Text({ bold: true, wrap: 'wrap', children: [t.text] }),
    row([...(!at ? [] : [
      Button({ key: `task-start-${t.id}`, label: tasks.sending.has(t.id) ? W.queued : W.start, onPress: act(() => startTask($, at, t)) }),
      Button({ key: `task-done-${t.id}`, label: tasks.busy === t.id ? W.saving : W.done, onPress: act(() => tick($, at, { id: t.id, title: t.text, sid: at.sid, at: i }, true)) }),
    ]), dim(t.age ? `${t.pri} · ${t.age}` : t.pri)]),
  ]))
  const l = tasks.last
  if (at && l) out.splice(l.at, 0, one('task-last', [
    Text({ wrap: 'wrap', children: [W.ticked(l.title)] }),
    ...(l.undo ? [row([Button({ key: 'task-undo', label: tasks.busy === l.id ? W.saving : W.undo, onPress: act(() => tick($, at, l, false)) })])] : []),
  ]))
  return [...(at && kit.beginner && items.length ? [dim(W.intro)] : []), ...out]
}

const send = (key: string, redraw: () => unknown, go: () => Promise<unknown>) => () => {
  if (tasks.sending.has(key)) return
  tasks.sending.add(key)
  void go().catch(() => {}).then(() => { tasks.sending.delete(key); redraw() })
  redraw()
}
const label = (key: string, t: string) => (tasks.sending.has(key) ? W.queued : t)
/** A function declaration, not an arrow: the engine follows `$` across files into those only. */
async function say($: Api, ask: Ask, args: string): Promise<void> { if (await ask(args)) $.ui.toast(W.sent) }
type Ask = (args: string) => Promise<unknown>

/** No app is connected: one line and a button. */
export function trackerOffer($: Api, ui: Ui, kit: Kit, ask: Ask): unknown[] {
  return [kit.dim(T.offer), kit.row([ui.Button({ key: 'tracker-connect', label: label('tracker-connect', T.connect),
    onPress: send('tracker-connect', kit.redraw, () => say($, ask, 'connect')) })])]
}

/** The connected app's card: its open tasks as last read, or how to get them. `ask` runs the task-tracker skill in the
 *  chat; the pane itself never reads or changes the app. */
export function trackerBody($: Api, ui: Ui, kit: Kit & { ago: (t: string) => string }, at: At, app: string, list: TrackerList | null, ask: Ask): unknown[] {
  const { Box, Text, Button } = ui, { row, dim, card, redraw } = kit
  const items = list?.items.slice(0, 5) ?? []
  return [
    row([Button({ key: 'tracker-refresh', label: label('tracker-refresh', T.refresh), onPress: send('tracker-refresh', redraw, () => say($, ask, 'refresh')) }),
      dim(list ? [T.read(kit.ago(list.readAt)), list.place].filter(Boolean).join(' \u00b7 ') : T.unread(app))]),
    ...items.map(t => Box({ key: `tracker-${t.id}`, flexDirection: 'column', ...card, children: [
      Text({ bold: true, wrap: 'wrap', children: [t.title] }),
      row([
        Button({ key: `tracker-start-${t.id}`, label: tasks.sending.has(t.id) ? W.queued : W.start, onPress: () => { void startTask($, at, { id: t.id, text: t.title }, app).then(redraw); redraw() } }),
        Button({ key: `tracker-done-${t.id}`, label: label(`done ${t.id}`, W.done), onPress: send(`done ${t.id}`, redraw, () => say($, ask, `done ${t.id}`)) }),
        dim([t.id, t.pri, t.due].filter(Boolean).join(' \u00b7 ')),
      ]),
    ] })),
    ...(list && !items.length ? [dim(T.none)] : []),
    ...(list && list.total > items.length ? [dim(T.more(list.total - items.length, app))] : []),
  ]
}
