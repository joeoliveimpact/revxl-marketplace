// The Tasks tab (Joe, 12.30.26: "Tasks should have a one click start/update?"): each open task with Start, which sends it
// to the chat, and Done, which ticks it off. Done goes where Closeout's does: a `closes:` line in this session's notes,
// written by scripts/suggestions.py, which also takes the task out of handoff.md. Undo puts both back.
import type { EngineInterface } from 'claude-code'

import { settledOf } from './logic'
import type { HandoffItem } from './logic'
import { hookRun } from './io'
import { TASKS as W } from './words'

type Api = EngineInterface
/** `busy`: the task being ticked off or put back; one at a time. `sending`: tasks whose Start waits for Claude to finish
 *  what it is doing, which can take minutes, so it holds up nothing else. `last`: the line above the list, with the
 *  session whose notes hold the tick, so Undo looks in the same place; `undo`: whether that press wrote one. */
export const tasks = { busy: '', sending: new Set<string>(), last: null as { id: string; title: string; sid: string; done: boolean; undo: boolean } | null }

/** `worked`: a Start counts as work in this session, as a typed message does. `reread`: reads handoff.md again. */
type At = { root: string; sid: string; worked: () => Promise<void>; reread: () => Promise<void> }

export async function startTask($: Api, at: At, t: HandoffItem): Promise<void> {
  if (tasks.sending.has(t.id)) return
  tasks.sending.add(t.id)
  try {
    const r = await $.prompt.submit({ text: W.startText(t.text, t.id), consent: W.startAct })
    if (r.drop) $.ui.toast(W.notSent)
    else { $.ui.toast(W.sent); await at.worked() }
  } catch { $.ui.toast(W.notSent) }
  tasks.sending.delete(t.id)
}

export async function tick($: Api, at: At, t: { id: string; title: string; sid: string }, done: boolean): Promise<void> {
  if (tasks.busy) return
  tasks.busy = t.id
  try {
    const said = (await hookRun($, at.root, ['suggestions', done ? 'done' : 'notdone', '-', t.id, '--session', t.sid])).stdout, a = settledOf(said)
    if (a.ok) tasks.last = { id: t.id, title: t.title, sid: t.sid, done, undo: a.undo }
    else $.ui.toast(a.reason || (said.trim() ? W.failed : W.noScript), { timeoutMs: 8000 })
  } catch { $.ui.toast(W.failed) }
  await at.reread().catch(() => {})     // also after a refusal: the list may be the thing that is out of date
  tasks.busy = ''
}

type Ui = { Box: any; Text: any; Button: any }

/** The list: at most five tasks, each its text over one slim line, the priority and age left, the buttons right. */
export function tasksBody($: Api, ui: Ui, kit: { dim: (t: string) => unknown; redraw: () => unknown; beginner: boolean }, at: At | null, items: HandoffItem[]): unknown[] {
  const { Box, Text, Button } = ui, { dim, redraw } = kit
  const act = (go: () => Promise<void>) => () => { void go().catch(() => { tasks.busy = '' }).then(redraw); redraw() }
  const line = (left: unknown, buttons: unknown[]) => Box({ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 1, children: [
    Box({ flexShrink: 1, children: [left] }), Box({ flexDirection: 'row', flexShrink: 0, gap: 1, children: buttons })] })
  const l = tasks.last
  return [
    ...(at && l ? [Box({ key: 'task-last', children: [line(Text({ wrap: 'wrap', children: [l.done ? W.ticked(l.title) : W.back(l.title)] }),
      l.undo ? [Button({ key: 'task-undo', plain: true, label: tasks.busy === l.id ? W.saving : W.undo, onPress: act(() => tick($, at, l, false)) })] : [])] })] : []),
    ...(at && kit.beginner && items.length ? [dim(W.intro)] : []),
    ...items.slice(0, 5).map(t => Box({ key: `task-${t.id}`, flexDirection: 'column', children: [
      Text({ bold: true, wrap: 'wrap', children: [t.text] }),
      line(dim(t.age ? `${t.pri} · ${t.age}` : t.pri), !at ? [] : [
        Button({ key: `task-start-${t.id}`, plain: true, label: tasks.sending.has(t.id) ? W.queued : W.start, onPress: act(() => startTask($, at, t)) }),
        Button({ key: `task-done-${t.id}`, plain: true, label: tasks.busy === t.id ? W.saving : W.done, onPress: act(() => tick($, at, { id: t.id, title: t.text, sid: at.sid }, true)) }),
      ]),
    ] })),
  ]
}
