// The workspace-superengine mod's beginner words, in one place: BEGINNER holds every string shown only in beginner mode,
// MODE the Settings tab's Mode section (both modes), GLOSSARY the glossary entries the mod uses.
//
// GLOSSARY is copied word for word, never reworded, from the Skool glossary draft:
//   ~/OneDrive/Desktop/Cowork and Antigravity/Skool Boss/output/markdown/Skool Glossary - Small Business - Draft - 12.09.26.md
// Copied 12.12.26. The plugin never reads that file at run time; copy again when the final glossary is published.
// `check: true` marks an entry the source marks "check before publish".

export type Entry = { term: string; plain: string; picture: string; check: boolean }

export const GLOSSARY = {
  workspace: { term: 'Workspace', plain: 'The folder Claude lives in and learns from: your notes, rules and files.',
    picture: 'Because it is all in one place, Claude can read it and pick up where you left off. "The folder is the AI."', check: false },
  session: { term: 'Session', plain: 'One working conversation with Claude, start to finish.',
    picture: 'Short sessions with a clean ending beat one endless chat.', check: false },
  startCloseout: { term: 'Session start / closeout',
    plain: 'Two short commands that open and close a session on purpose. Start reads where you left off. Closeout writes it down for next time.',
    picture: 'Skip start and it still works; it just walks in with no memory of yesterday.', check: false },
  handoff: { term: 'Handoff file', plain: 'The note closeout leaves for your next session: what got done, what is next.',
    picture: 'Seeing "open handoff" is not an error. It is your next session\'s to-do list.', check: false },
  side: { term: 'Side session', plain: 'A separate session your main session starts to take on one task. It runs on its own and reports back when it finishes.',
    picture: 'You can open it and talk to it like any other session.', check: true },
  pane: { term: 'Pane', plain: 'A panel inside the app window, beside the chat: a file, a browser, a terminal.',
    picture: 'Like a pane of glass in a window.', check: false },
} satisfies Record<string, Entry>

export const BEGINNER = {
  /** The band's lamp labels, after the count. */
  lamps: { approve: 'waiting for your OK', task: 'task to do', tasks: 'tasks to do', close: 'to save' },
  helpOpen: '?',
  helpClose: 'Hide help',
  next: {
    missed: 'Next: a past session was left open. Press Closeout, then Catch up past sessions.',
    approve: (n: number) => (n === 1 ? 'Next: 1 thing is waiting for your OK. Ask Claude to show it.'
      : `Next: ${n} things are waiting for your OK. Ask Claude to show them.`),
    saved: 'Next: this session is saved. You can close it, or keep going.',
    tasks: (n: number) => `Next: you have ${n === 1 ? '1 task' : `${n} tasks`} to do. Ask Claude what to do first.`,
    start: 'Next: tell Claude what you want to work on.',
    going: 'Next: keep going. Press Closeout when you are done, so your work is saved.',
  },
  /** The band's help lines, under the Next row while ? is open: the three lamps, then where the words are explained. */
  help: [
    'Waiting for your OK: notes Claude wrote that need your yes before they are kept.',
    'Tasks to do: open items from your handoff, the note your last session left.',
    'To save: work from this session that Closeout has not saved yet.',
    'Words like session and handoff are explained in Workspace, under Settings.',
  ],
  modeOn: 'Beginner mode is on. It uses plain words and shows extra help.',
  /** The Mode line when the setting is beginner but an old layout draws standard. */
  modeOnOld: 'Beginner mode is on. The extra help shows here after the upgrade.',
  toStandard: 'Switch to Standard',
  moreTitle: 'More tabs',
  moreLine: 'Shows the Fewzhun and Health tabs.',
  moreShow: 'Show more',
  moreHide: 'Show less',
  wordsTitle: 'What the words mean',
  wordsShow: 'Show',
  wordsHide: 'Hide',
  /** The tour's four steps; the glossary's plain lines are taken from GLOSSARY, not retyped. */
  tour: [
    ['Welcome. This is your workspace.', GLOSSARY.workspace.plain],
    ['You work in sessions.', GLOSSARY.session.plain, 'When you finish, press Closeout. It saves what you did.'],
    ['Closeout leaves a handoff.', GLOSSARY.handoff.plain],
    ['Stuck? Press ? on the band above the message box. To turn this extra help off, open Settings here.'],
  ],
  tourNext: 'Next',
  tourDone: 'Got it',
  tourSkip: 'Skip',
  /** Shown with the first three presses of each, per workspace. */
  toastCloseout: 'Closeout saves what you did in this session, so the next one can pick it up.',
  toastContinue: 'Continue saves this session and gets the next one ready for you.',
}

/** The three session choices (12.14, Joe: A plus C): the band's Closeout row and the pane's Sessions card, both modes. */
export const SESSIONS = {
  title: 'Sessions',
  missed: 'A past session was not closed out. Nothing was lost.',
  save: { label: 'Close out', sub: "Save this session's notes." },
  cont: { label: 'Close out and continue', sub: 'Save, then set up the next session for one click.' },
  catchup: { label: 'Catch up past sessions', subMissed: 'A past session was left open. Read it in.',
    sub: 'Read in past sessions that were never closed out.' },
}

/** Crockpot (keep-warm, crockpot.ts): the band lamp, its Stop warming button, the Settings section and the cold-send
 *  question, each in a standard and a beginner wording. The guard's sentences follow cache-tax 2.4.2's
 *  (Copyright (c) 2026 Karan Bansal, MIT; see THIRD-PARTY-NOTICES). */
type CrockWords = {
  name: string; on: string; off: string; stopped: string; idle: string; idleWhy: string
  warming: (n: number) => string; money: (spent: string, budget: string) => string; spent: (spent: string, budget: string) => string
  why: Record<'auth' | 'cold' | 'plan' | 'budget' | 'fleet' | 'ttl' | 'floor' | 'failed' | 'busy' | 'cost' | 'you', (cap: number) => string>
  stopButton: string
  settingsOn: string; settingsOff: string; turnOff: string; turnOn: string; budget: (budget: string, spent: string) => string; note: string; stoppedHere: (why: string) => string
  send: (price: string | null) => string; keep: string; moved: string
  guardAsk: (ago: string, tokens: string, price: string | null) => string
  guardPassed: (ago: string, tokens: string, price: string | null, kind: string) => string
  notSent: (price: string | null) => string
  refused: (ago: string, tokens: string, price: string | null) => string
}
const about = (price: string | null) => (price ? ` (about ${price})` : '')
const sessions = (n: number) => (n === 1 ? '1 session' : `${n} sessions`)
const STANDARD: CrockWords = {
  name: 'Crockpot', on: 'Crockpot on', off: 'Crockpot off', stopped: 'Crockpot stopped here', idle: 'Crockpot idle',
  idleWhy: 'cache-tax is warming this session',
  warming: n => `warming ${sessions(n)}`,
  money: (spent, budget) => `${spent} of ${budget} tonight`,
  spent: (spent, budget) => `spent ${spent} of ${budget} tonight`,
  why: {
    auth: () => 'this session signs in with an API key or a cloud account, which bills each ping',
    cold: () => 'a ping found the cache already cold',
    plan: () => 'plan usage is over 80%',
    budget: () => "tonight's budget is spent",
    fleet: cap => `${cap} other sessions are already warming`,
    ttl: () => 'this session caches for 5 minutes, too short to warm',
    floor: () => 'pings this break reached half the cost of a rewrite',
    failed: () => 'a ping failed',
    busy: () => 'the API stayed busy',
    cost: () => 'the cost of a ping could not be read',
    you: () => 'you stopped it; it starts again when you type here',
  },
  stopButton: 'Stop warming',
  settingsOn: 'Crockpot is on. About 50 minutes into a break it pings each session you typed in today, through the night, so your next message reads the cache instead of re-writing it.',
  settingsOff: 'Crockpot is off. A session left for an hour goes cold. It still asks before a message that would re-write a cold session.',
  turnOff: 'Turn Crockpot off', turnOn: 'Turn Crockpot on',
  budget: (budget, spent) => `Nightly budget ${budget}, spent ${spent} tonight. Warming stops when it is reached.`,
  note: "Dollar figures are Claude Code's estimates. On a subscription they are not billed, but pings count toward your plan's usage.",
  stoppedHere: why => `Stopped in this session: ${why}.`,
  send: price => (price ? `Send anyway (${price})` : 'Send anyway'), keep: "Don't send",
  moved: 'Crockpot: the conversation changed while the question was open, so this was not sent. Send it again.',
  guardAsk: (ago, tokens, price) => `Crockpot: the prompt cache went cold ${ago} ago. Sending this re-writes up to ${tokens} tokens${about(price)}. Send it anyway?`,
  guardPassed: (ago, tokens, price, kind) => `Crockpot: the prompt cache went cold ${ago} ago; this ${kind} prompt re-writes up to ${tokens} tokens${about(price)}. Sending it, since it cannot be sent again.`,
  notSent: price => `Crockpot: not sent, nothing paid${price ? ` (${price} saved)` : ''}. Send it again to be asked again, or /clear and start from a note.`,
  refused: (ago, tokens, price) => `Crockpot: the prompt cache went cold ${ago} ago. Sending this re-writes up to ${tokens} tokens${about(price)}. Send it again to pay it, or /clear and start from a note.`,
}
const PLAIN: CrockWords = {
  ...STANDARD,
  stopped: 'Crockpot stopped', idle: 'Crockpot resting', idleWhy: 'cache-tax is keeping this session warm',
  warming: n => `keeping ${sessions(n)} warm`,
  money: (spent, budget) => `${spent} of ${budget} used tonight`,
  spent: (spent, budget) => `used ${spent} of ${budget} tonight`,
  why: {
    auth: () => 'this session is billed per use, so warming would cost money',
    cold: () => 'this session had already gone cold',
    plan: () => 'your plan is nearly used up',
    budget: () => "tonight's spending limit is reached",
    fleet: cap => `it is already keeping ${cap} sessions warm`,
    ttl: () => "this session's memory only lasts 5 minutes",
    floor: () => 'warming was costing more than it saves',
    failed: () => 'a warming ping did not go through',
    busy: () => 'Claude was too busy to answer',
    cost: () => 'it could not tell what warming costs',
    you: () => 'you stopped it; it starts again when you type here',
  },
  settingsOn: 'Crockpot is on. While you are away, even overnight, it keeps the sessions you worked in today ready, so coming back costs less.',
  settingsOff: 'Crockpot is off. A session you leave for over an hour goes cold, and your next message there costs more.',
  budget: (budget, spent) => `Spending limit per night: ${budget}. Used tonight: ${spent}.`,
  note: 'These are estimates. On a subscription you are not charged them, but warming uses some of your plan.',
  guardAsk: (ago, tokens, price) => `Crockpot: this session sat idle too long (cold ${ago}), so Claude has to read all of it again: ${tokens} tokens${about(price)}. Send anyway?`,
  refused: (ago, tokens, price) => `Crockpot: this session went cold ${ago} ago, so this message makes Claude read all ${tokens} tokens again${about(price)}. Send it again to go ahead, or press Closeout and start fresh.`,
}
export const CROCKPOT = { name: 'Crockpot', standard: STANDARD, beginner: PLAIN, settingsTitle: 'Crockpot' }

/** The Settings tab's Mode section, both modes (the beginner line and button are in BEGINNER). */
export const MODE = {
  title: 'Mode',
  standardOn: 'Standard mode is on.',
  toBeginner: 'Switch to Beginner',
  asked: 'Claude will ask you to confirm in the chat.',
}
