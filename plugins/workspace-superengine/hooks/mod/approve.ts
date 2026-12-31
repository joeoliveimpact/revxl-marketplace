// The Approve tab: suggestions ("should this be a memory, a rule or a skill?") for everyone, and Fewzhun's notes with
// Approve and Reject when Fewzhun 0.2.5 or newer is here. Joe, 12.24.26: one press is enough, nothing is asked twice.
// Suggestions live in the session notes; scripts/suggestions.py lists them and writes the line. Fewzhun's contract is
// its references/shared-format.md (93, 112): the pane runs `add-pane` and `decide` itself and keeps its own key.
import type { EngineInterface } from 'claude-code'

import { plural } from './lib'
import { fewzhunCan, paneListOf, pressOf, settledOf, suggestionsOf, wsKey } from './logic'
import type { Kind, PaneItem, PaneList, Setup, Snapshot, Suggestions } from './logic'
import { hookRun } from './io'
import { APPROVE as W } from './words'

type Api = EngineInterface
export const PANE_SESSION = 'wsse-pane'
/** How long the pane waits for the answer to its one question in the chat. */
const ASK_MS = 10 * 60_000

/** What this window last listed. `reg`: whether this pane may press Fewzhun's cards here. */
export const lists = {
  suggest: null as Suggestions | null, suggestAt: 0,
  pane: null as PaneList | null, paneAt: 0,
  reg: 'unknown' as 'unknown' | 'off' | 'asking' | 'on', change: '', askedAt: 0, regWhy: '',
  filedAt: 0, busy: false, kinds: {} as Record<string, Kind>, done: null as { id: string; text: string; undo: boolean } | null, approved: 0,
}

/** Notes approved but not moved in yet, so search does not find them: this window's own presses, or Fewzhun's count from
 *  the runner's snapshot, which also knows the ones approved before this window opened. A count older than the last press
 *  on File them now is not used. */
export const toFile = (snap: Snapshot | null) => Math.max(lists.approved, snap && snap.ts > lists.filedAt ? snap.approve_file : 0)

type At = { file: number; root: string; sid: string; setup: Setup; fz: { cli: string; version: string } | null; name: string; now: number }

/** The suggestions, listed by scripts/suggestions.py. A failure keeps what was there. */
export async function pullSuggestions($: Api, root: string, now: number): Promise<Suggestions | null> {
  try {
    const r = await hookRun($, root, ['suggestions', 'list', '-', '--json'])
    const got = suggestionsOf(r.exitCode, r.stdout)
    if (got) { lists.suggest = got; lists.suggestAt = now }
    return got
  } catch { return null }
}

type Kept = { key?: string; ok?: Record<string, boolean> }
async function kept($: Api): Promise<Kept> {
  try { const v = await $.store.get('pane'); return v && typeof v === 'object' ? v as Kept : {} } catch { return {} }
}
async function allow($: Api, root: string, ok: boolean) {
  const k = await kept($)
  await $.store.set('pane', { ...k, ok: { ...(k.ok ?? {}), [wsKey(root)]: ok } } as never).catch(() => {})
}

/** Fewzhun's cards. While the pane's own card is waiting, its going away is the answer: allowed when Fewzhun now
 *  takes this computer's presses, else refused. `add-pane` is never asked again by itself: that would open a new card. */
export async function pullPane($: Api, at: At): Promise<void> {
  if (!at.fz || !fewzhunCan(at.fz, 'pane') || (at.setup !== 'ok' && at.setup !== 'old-layout')) return
  try {
    const r = await $.process.run(['node', at.fz.cli, 'approvals', 'open', '--channel', 'pane', '--json'], { cwd: at.root, timeoutMs: 20000 })
    const got = paneListOf(r.exitCode, r.stdout)
    if (got) { lists.pane = got; lists.paneAt = at.now }
    if (!got || got.signed) return
    if (lists.reg === 'unknown') lists.reg = (await kept($)).ok?.[wsKey(at.root)] && got.canApprove ? 'on' : 'off'
    else if (lists.reg === 'asking' && !got.items.some(i => i.id === lists.change)) {
      lists.reg = got.canApprove ? 'on' : 'off'
      lists.regWhy = got.canApprove ? '' : W.refused
      await allow($, at.root, got.canApprove)
    } else if (lists.reg === 'asking' && at.now - lists.askedAt > ASK_MS) lists.reg = 'off'
  } catch { /* the last list stays */ }
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
async function sha256(t: string): Promise<string> { return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))) }

/** "Turn on": the pane makes its key (once per computer), gives Fewzhun the key's fingerprint, and Claude asks the
 *  owner Fewzhun's one question in the chat. */
export async function turnOn($: Api, at: At): Promise<void> {
  if (!at.fz || lists.busy) return
  lists.busy = true
  lists.regWhy = ''
  try {
    const k = await kept($)
    const key = k.key ?? `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, '')
    if (!k.key) await $.store.set('pane', { ...k, key } as never)
    const r = await $.process.run(['node', at.fz.cli, 'approvals', 'add-pane', '--session', PANE_SESSION, '--json'],
      { cwd: at.root, stdin: await sha256(key), timeoutMs: 20000 })
    const a = JSON.parse(r.stdout) as { ok?: unknown; registered?: unknown; change?: unknown; reason?: unknown; error?: unknown }
    if (a.ok === true && a.registered === true) { lists.reg = 'on'; await allow($, at.root, true) }
    else if (a.ok === true && typeof a.change === 'string') {
      lists.reg = 'asking'
      lists.change = a.change
      lists.askedAt = at.now
      await $.command.run({ command: 'fewzhun-superengine:fewzhun-approve', args: W.askArgs(a.change) })
    } else lists.regWhy = String(a.reason ?? a.error ?? W.failed)
  } catch { lists.regWhy = W.failed }
  lists.busy = false
}

/** One press on one of Fewzhun's cards. The key goes in on standard input only. */
export async function press($: Api, at: At, it: PaneItem, decision: 'approve' | 'reject'): Promise<void> {
  if (!at.fz || !it.nonce || lists.busy) return
  lists.busy = true
  try {
    const key = (await kept($)).key ?? ''
    const r = await $.process.run(['node', at.fz.cli, 'approvals', 'decide', it.nonce, decision, '--session', PANE_SESSION, '--json'],
      { cwd: at.root, stdin: key, timeoutMs: 20000 })
    const p = pressOf(r.stdout)
    if (p.ok) {
      if (decision === 'approve') lists.approved += 1
      $.ui.toast(decision === 'approve' ? W.approved : W.rejected)
    } else {
      $.ui.toast(p.reason || W.failed, { timeoutMs: 8000 })
      if (/key|session|approver/i.test(p.reason)) { lists.reg = 'off'; lists.regWhy = p.reason; await allow($, at.root, false) }
    }
  } catch { $.ui.toast(W.failed) }
  await pullPane($, at)
  lists.busy = false
}

/** The answer to a suggestion. `sha` ties it to the exact line on the card. A yes on a skill starts the builder. */
export async function settle($: Api, at: At, id: string, answer: 'yes' | 'no', where?: 'workspace' | 'everywhere'): Promise<void> {
  const it = lists.suggest?.items.find(x => x.id === id)
  if (!it || lists.busy) return
  lists.busy = true
  lists.done = null
  const kind = lists.kinds[id] ?? it.kind
  try {
    const r = await hookRun($, at.root, ['suggestions', 'settle', '-', id, answer, '--session', at.sid, '--sha', it.sha,
      ...(answer === 'yes' ? ['--kind', kind, '--where', where!] : [])])
    const a = settledOf(r.stdout)
    if (!a.ok) $.ui.toast(a.reason || W.failed, { timeoutMs: 8000 })
    else {
      lists.suggest = { ...lists.suggest!, items: lists.suggest!.items.filter(x => x.id !== id) }
      if (answer === 'no') lists.done = { id, text: W.saidNo(it.line), undo: false }
      else if (kind === 'skill') {
        lists.done = { id, text: W.building, undo: false }
        await $.command.run({ command: `${at.name}:build-suggested-skill`, args: `${id} ${where}` })
      } else lists.done = { id, text: W.added(it.line, where!), undo: true }
    }
  } catch { $.ui.toast(W.failed) }
  await pullSuggestions($, at.root, at.now)
  lists.busy = false
}

export async function undo($: Api, at: At): Promise<void> {
  const d = lists.done
  if (!d?.undo || lists.busy) return
  lists.busy = true
  try {
    const r = await hookRun($, at.root, ['suggestions', 'undo', '-', d.id, '--session', at.sid])
    const a = settledOf(r.stdout)
    if (a.ok) lists.done = { id: d.id, text: W.undone, undo: false }
    else $.ui.toast(a.reason || W.failed, { timeoutMs: 8000 })
  } catch { $.ui.toast(W.failed) }
  await pullSuggestions($, at.root, at.now)
  lists.busy = false
}

type Ui = { Box: any; Text: any; Button: any }
type Kit = { section: (key: string, label: string, children: unknown[]) => unknown; row: (children: unknown[]) => unknown; dim: (t: string) => unknown
  card: Record<string, unknown>; redraw: () => unknown; beginner: boolean }

/** The tab's body. `chatLines`: what stands in for Fewzhun's cards while its pane part is not there (an older Fewzhun). */
export function approveBody($: Api, ui: Ui, kit: Kit, at: At, chatLines: string[] | null): unknown[] {
  const { Box, Text, Button } = ui, { section, row, dim, card, redraw } = kit
  const act = (go: () => Promise<void>) => () => { void go().catch(() => { lists.busy = false }).then(redraw); redraw() }
  const out: unknown[] = []

  if (lists.done) out.push(Box({ key: 'sg-done', flexDirection: 'column', ...card, children: [
    Text({ wrap: 'wrap', children: [lists.done.text] }),
    ...(lists.done.undo ? [row([Button({ key: 'sg-undo', label: W.undo, onPress: act(() => undo($, at)) })])] : []),
  ] }))

  if (at.setup === 'ok') {
    const items = lists.suggest?.items ?? []
    out.push(section('suggest', items.length ? `${W.suggestTitle} · ${items.length}` : W.suggestTitle, !items.length ? [dim(lists.suggest ? W.none : W.checking)] : [
      dim(kit.beginner ? W.introBeginner : W.intro),
      ...items.slice(0, 3).map(it => {
        const kind = lists.kinds[it.id] ?? it.kind
        return Box({ key: `sg-${it.id}`, flexDirection: 'column', ...card, children: [
          Text({ bold: true, children: [W.looks(kind)] }),
          Text({ wrap: 'wrap', children: [it.line] }),
          dim(`${it.how === 'said' ? W.said : W.seen(it.sessions)} ${W.goes(kind)}`),
          ...(it.everywhere ? [dim(W.place[it.place])] : []),
          row([
            Button({ key: `sg-here-${it.id}`, label: W.here, variant: it.place === 'workspace' ? 'primary' : 'secondary', onPress: act(() => settle($, at, it.id, 'yes', 'workspace')) }),
            ...(it.everywhere ? [Button({ key: `sg-all-${it.id}`, label: W.everywhere, variant: it.place === 'everywhere' ? 'primary' : 'secondary', onPress: act(() => settle($, at, it.id, 'yes', 'everywhere')) })] : []),
            Button({ key: `sg-no-${it.id}`, label: W.no, onPress: act(() => settle($, at, it.id, 'no')) }),
          ]),
          row([dim(W.make), ...(['memory', 'rule', 'skill'] as const).filter(x => x !== kind).map(x =>
            Button({ key: `sg-as-${x}-${it.id}`, plain: true, label: W.kinds[x], onPress: () => { lists.kinds[it.id] = x; redraw() } }))]),
        ] })
      }),
      ...(items.length > 3 ? [dim(`${items.length - 3} more waiting`)] : []),
      ...(lists.suggest!.long.workspace || lists.suggest!.long.everywhere ? [dim(W.long)] : []),
    ]))
  } else if (at.setup === 'old-layout') out.push(section('suggest', W.suggestTitle, [dim(W.afterUpgrade)]))

  if (!at.fz) return out
  if (chatLines) return [...out, section('approve', W.notesTitle, chatLines.map(dim))]
  const p = lists.pane, waiting = p?.items ?? []
  const file = at.file ? [Box({ key: 'fz-file', flexDirection: 'column', children: [
    dim(W.fileThem(at.file)),
    row([Button({ key: 'fz-file-btn', label: W.fileButton, onPress: act(async () => {
      await $.command.run({ command: 'fewzhun-superengine:fewzhun-approve' })
      lists.approved = 0
      lists.filedAt = at.now
    }) })]),
  ] })] : []
  const pressable = waiting.some(i => i.nonce !== null)
  const reg = !pressable || lists.reg === 'on' ? [] : [Box({ key: 'fz-on', flexDirection: 'column', ...card, children: [
    Text({ bold: true, children: [W.onTitle] }),
    Text({ wrap: 'wrap', children: [lists.reg === 'asking' ? W.asking : W.onLine] }),
    ...(lists.regWhy ? [Text({ color: 'warning', wrap: 'wrap', children: [lists.regWhy] })] : []),
    ...(lists.reg === 'asking' ? [] : [row([Button({ key: 'fz-on-btn', label: W.onButton, variant: 'primary', onPress: act(() => turnOn($, at)) })])]),
  ] })]
  out.push(section('approve', waiting.length ? `${W.notesTitle} · ${waiting.length}` : W.notesTitle, p === null ? [dim(W.checking)] : p.signed ? [dim(W.signed)] : [
    ...file, ...reg,
    ...(waiting.length ? [] : [dim(W.nothing)]),
    // Fewzhun's own text, whole, as it comes (contract C5): nothing on a card is shortened.
    ...waiting.slice(0, 3).map(it => Box({ key: `fz-${it.id}`, flexDirection: 'column', ...card, children: [
      Text({ bold: true, wrap: 'wrap', children: [it.title] }),
      Text({ wrap: 'wrap', children: [it.what] }),
      ...(it.why ? [dim(`${W.from} ${it.why}`)] : []),
      ...(it.nonce === null ? [dim(W.inChat), row([Button({ key: `fz-chat-${it.id}`, label: W.askMe, onPress: act(async () => {
        await $.command.run({ command: 'fewzhun-superengine:fewzhun-approve', args: W.askArgs(it.id) }) }) })])]
        : lists.reg !== 'on' ? [] : [row([
          Button({ key: `fz-yes-${it.id}`, label: W.approve, variant: 'primary', onPress: act(() => press($, at, it, 'approve')) }),
          Button({ key: `fz-no-${it.id}`, label: W.reject, onPress: act(() => press($, at, it, 'reject')) }),
        ])]),
    ] })),
    ...(waiting.length > 3 ? [dim(`${plural(waiting.length - 3, 'more waits', 'more wait')}.`)] : []),
  ]))
  return out
}
