// runnable.mjs: messages name a command that runs where they are read (0.2.5, EGM S19). A server has `fewzhun` on its
// PATH; a local install does not, so there a bare `fewzhun approvals pull` in a message fails. The messages are written
// with the short name, and the command line and the hooks put this install's own path in as the text leaves. A card or a
// question asked word for word (asIs), and notes, are never touched. Node 20+, standard library only.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LEGACY_FILE, SERVER_FILE } from './config.mjs';

export const COMMAND_NAMES = ['search', 'read', 'spoke', 'config', 'setup', 'draft', 'approvals', 'promote', 'rules', 'loop', 'import', 'label', 'jev', 'engine', 'check', 'harvest', 'graph', 'guard', 'sync', 'status', 'graph-build'];
// `fewzhun <command>` as a word of its own: not part of a path or a longer name, and not the "fewzhun check: ..." an error starts with.
export const BARE = new RegExp(`(?<![\\w./\\\\-])fewzhun(?= (?:${COMMAND_NAMES.join('|')})(?![\\w:-]))`, 'g');
const CLI = fileURLToPath(new URL('../cli/fewzhun.mjs', import.meta.url)).replace(/\\/g, '/');
const [OPEN, SHUT] = ['\u0001', '\u0002'];
export const asIs = (text) => `${OPEN}${text}${SHUT}`;
// local: whether the text is read on a local install. The marks go either way.
export function runnable(text, local = true) {
  return String(text).split(new RegExp(`(${OPEN}[^${SHUT}]*${SHUT})`)).map((s) => (s.startsWith(OPEN) ? s.slice(1, -1) : local ? s.replace(BARE, () => `node "${CLI}"`) : s)).join('');
}
// The same for a --json result: only the fields that hold a message, never a card, a question or a note.
const SAID = ['reason', 'reasons', 'error', 'lines', 'advice', 'messages', 'warnings', 'why'];
export function runnableJson(v, key = '') {
  if (typeof v === 'string') return SAID.includes(key) ? runnable(v) : v;
  if (Array.isArray(v)) return v.map((x) => runnableJson(x, key));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, runnableJson(x, k)]));
  return v;
}
// For the hooks, which may run with no config: this computer is a Fewzhun server when a server config is on it.
export const onServer = () => [SERVER_FILE, LEGACY_FILE].some((f) => fs.existsSync(f));
