// harvest.mjs: the local harvest (FEWZHUN-96, WSSE contract item 6). Reads workspace-superengine's session
// summaries (<workspace>/sessions/ and sessions/archive/, the shape in references/shared-format.md "WSSE
// contract") from disk itself, so no summary text ever rides in a command. Candidates: the Decisions,
// Findings, Fixes and Troubleshooting bullets, one line each. Every line joins a lesson: the same line word for word,
// or a meaning score of SAME_LESSON or more AND a yes from Sonnet (0.2.5, joinLessons). The 2-session gate: a lesson is
// drafted only once it shows up in 2 or more distinct top sessions; one tagged [rule] or [lasting] skips the gate. What
// is drafted is the lesson's newest wording, with its own date and links to every summary it came from (frontmatter
// related: [[<summary file name>]], no index note). The first run is a scan pass (FEWZHUN-107): it reads the whole
// history once and takes the strongest lessons first. One run's plain drafts go on ONE build owner item (rules
// and flagged notes are asked one by one, core/draft.mjs buildSplit); nothing is decided here and nothing is
// asked in a chat. A ledger in the work folder remembers every line and its lesson, so a rerun creates nothing.
// The server's py/harvest.py (model-drafted notes from its own sources) is unchanged. Node 20+, standard library only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { engineRun, engineSession, mirrorDir, run, workDir } from './engine.mjs';
import { PRIVATE_REMOVED, listNotes, normalize, onlineOnly, parseNote, stripPrivate, writeFileAtomic } from './notes.mjs';
import { keepsContacts, typesOf } from './schema.mjs';
import { pending } from './approvals.mjs';
import { buildSplit, openBuild, writeDraft } from './draft.mjs';
import { claudeRun } from './claude.mjs';
import { MAX_QUERY } from './search.mjs';
import { ARCHIVE_DIR, todayIn } from './promote.mjs';

export const CANDIDATES = ['Decisions', 'Findings', 'Fixes', 'Troubleshooting'];
const TYPE = { Decisions: 'decision', Findings: 'lesson', Fixes: 'lesson', Troubleshooting: 'lesson' };
export const MAX_ITEMS = 50;  // lessons drafted per run, so at most this many on one card (harvest.max_items); the rest wait for a later run
// Two lessons are the same at this meaning score or above AND a yes from Sonnet; no score is a yes on its own (M2, Joe
// 12.23.26). Measured on 192 labelled pairs of real session lines: from 0.88 up the score alone was right on 56 of 112,
// Sonnet's yes on 42 of 42. Below it a yes is too often wrong. Not the search floor (premortem F9).
export const SAME_LESSON = 0.88;
export const MAX_CHECKS = 300;    // yes/no checks in one run, about $0.004 and 4 seconds each on the client's own plan
export const CHECKS_AT_ONCE = 6;
// Once both its lines were told "not the same" FEW_NO times a pair is asked about after all the others, and not at all once
// both were told so MAX_NO times (0.2.5 review: at 3 a real twin behind three nearer lines was never found).
const FEW_NO = 3;
const MAX_NO = 10;
// With no harvest.cutoff set, a run after the scan pass reads summaries from this many days before the scan's day
// on (FEWZHUN-107, Joe 12.15.26: unset used to mean every summary, so old history came in 50 items a run). The
// margin is for a session that began before the scan and closed after it; counted from the scan's day, not from
// today, so a long gap between runs loses nothing.
export const DEFAULT_CUTOFF_DAYS = 30;
const daysBefore = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
const FILE_RX = /^(\d{4}-\d{2}-\d{2})-([A-Za-z0-9]{8})\.md$/;
// Named like a session record, in a shape the harvest can't read: workspace-superengine 0.16's session-summary-<date>.md,
// or a date with something else after it. Counted, so a history in another format is never skipped in silence (S13).
const LOOKS_RX = /^(session-summary-|\d{4}-\d{2}-\d{2}-).*\.md$/i;
const KEY_RX = /^([A-Za-z0-9]{8})-(\d{4}-\d{2}-\d{2})-/; // an item key's summary: <id8>-<date>-...
const TAG_RX = /\[(lasting|rule)\]/gi;
// A line nobody could confirm yet (WSSE's confirm step; Joe 12.23.26, D10): it waits, and is never drafted or dropped.
const UNCONFIRMED_RX = /\(unconfirmed\)[\s.!]*$/i;
// A line WSSE offered as a suggestion (N4; Joe 12.24.26, "Ask once"): left alone for good, whatever the person answered.
const SUGGESTED_RX = /\(suggested\)[\s.!]*$/i;
// Both marks, also when a tag stands after them: what the line was before it got them.
const MARKS_RX = /(?:\s*\((?:unconfirmed|suggested)\))+(?=[\s.!]*(?:\[(?:lasting|rule)\][\s.!]*)*$)/i;
const LESSONS = '.lessons'; // the gate's own index: a mirror folder no spoke can be called (spoke names have no dot)
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// <workspace>/.claude/workspace.yml (block or flow style), failing closed: a reason to skip, or null.
// Harvest only on WSSE's layout 2 or higher, and only when privacy.feed_fewzhun is absent or a bare true.
export function fence(workspace) {
  let text;
  try { text = fs.readFileSync(path.join(workspace, '.claude', 'workspace.yml'), 'utf8'); } catch { return 'no .claude/workspace.yml here (not a workspace-superengine layout 2 workspace)'; }
  const lines = normalize(text).split('\n');
  const bare = (v) => String(v).replace(/\s+#.*$/, '').trim().replace(/^(["'])(.*)\1$/, '$2');
  const top = (k) => { const l = lines.find((x) => new RegExp(`^(["']?)${k}\\1\\s*:`).test(x)); return l === undefined ? undefined : l.slice(l.indexOf(':') + 1); };
  const layout = top('layout');
  if (!/^\d+$/.test(bare(layout ?? '')) || Number(bare(layout)) < 2) return 'workspace.yml has no layout 2 or higher';
  const priv = top('privacy');
  let feed;
  if (priv !== undefined) {
    const v = bare(priv);
    if (v === '') { // block style: the indented lines under it
      const at = lines.findIndex((x) => /^(["']?)privacy\1\s*:/.test(x));
      for (const l of lines.slice(at + 1)) {
        if (/^\s*#/.test(l)) continue; // a comment line never ends the block (EGM S-S6: it hid a feed_fewzhun: false below it)
        if (l.trim() && !/^\s/.test(l)) break;
        const m = /^\s+(["']?)feed_fewzhun\1\s*:(.*)$/.exec(l);
        if (m) feed = bare(m[2]);
      }
    } else if (/^\{.*\}$/.test(v)) {
      const m = /[{,]\s*(["']?)feed_fewzhun\1\s*:\s*([^,}]*)/.exec(v);
      if (m) feed = bare(m[2]);
    } else return 'the privacy block in workspace.yml does not parse';
  }
  // Named somewhere, in a form this does not read: that is no permission (0.2.5 final review: a quoted name was missed).
  if (feed === undefined && lines.some((l) => /feed_fewzhun/.test(l.replace(/(^|\s)#.*$/, '')))) return 'feed_fewzhun in workspace.yml is written in a way the harvest does not read; write it as a line "  feed_fewzhun: false" (or true) under "privacy:"';
  if (feed !== undefined && feed !== 'true') return `privacy.feed_fewzhun is ${feed || 'empty'}: the harvest runs only when it is absent or true`;
  return null;
}

// An item's key: the summary's id8 and date, and its own text (case, spacing, a leading Decision:/Finding:
// label and tags ignored), so it survives appends and edits to other items. Letters of any alphabet count (0.2.5:
// two Greek or Chinese lines of one summary had the same empty text, so one was lost), and so do the signs that change
// what a line says ("balance < 40", "balance > 40", "-5", "$5", "5%"). ponytail: a reworded item is a new item (the gate
// still counts its top session once); upgrade to a fuzzy key if rewordings show up.
const LABEL_RX = /^(decision|finding|fix)\s*:\s*/i;
// A line without its <private> text, and without the mark that stands for it elsewhere: two lines with nothing else in
// common but that mark are not alike.
const shown = (t) => stripPrivate(t).split(PRIVATE_REMOVED).join(' ').replace(/\s+/g, ' ').trim();
// "8/2" is not "8*2", with or without spaces; "and/or" and **bold** stay plain words.
const sign = (c) => new RegExp(` \\${c} |(?<=[\\p{L}\\d)])\\${c}(?=[\\d(])|(?<=\\d)\\${c}(?=\\p{L})`, 'gu');
const [OVER, TIMES] = [sign('/'), sign('*')];
const keyText = (t) => t.toLowerCase().replace(LABEL_RX, '').replace(/!=/g, '\u2260').replace(/>=/g, '\u2265').replace(/<=/g, '\u2264').replace(/(?<![^\s(=<>])-(?=[\d.])/g, '\u2212')
  .replace(/(?<=\d)\.(?=\d)/g, '\u00b7').replace(/(?<=\p{L})#/gu, '\u266f').replace(OVER, '\u00f7').replace(TIMES, '\u00d7')
  .replace(/[^\p{L}\p{N}<>=\u2264\u2265\u2260\u2248~%+\u2212$\u20ac\u00a3\u00a5\u00b7\u266f\u00f7\u00d7]+/gu, ' ').replace(/ ?([<>=\u2264\u2265\u2260\u2248~%+\u2212$\u20ac\u00a3\u00a5\u00f7\u00d7]) ?/g, '$1').trim();
const keyFor = (s, plain) => `${s.id8}-${s.date}-${sha(plain).slice(0, 12)}`;
export const itemKey = (s, text) => keyFor(s, keyText(text));
// 0.2.4's key for the same line: it counted a to z and 0 to 9 only. null: nothing of the line counted, so its key says nothing.
const key024 = (s, text) => { const plain = text.toLowerCase().replace(LABEL_RX, '').replace(/[^a-z0-9]+/g, ' ').trim(); return plain ? keyFor(s, plain) : null; };

// A summary without its <private> blocks: every line that a block over several lines, or one with a block inside it, touches is
// marked (NUL), and one that is never closed runs to the end, as everywhere in Fewzhun (stripPrivate), wherever in a line it
// opens. A block on one line stays (shown takes it out). A tag in quotes or backticks only names the tag. One followed by the
// word "tag" may do either: an end tag closes the last sure block first, and takes such a one only when none is left. One that
// nothing closes only names the tag: that hides nothing but the rest of its own line (shown).
function withoutBlocks(text) {
  const tags = [...text.matchAll(/(["'`])<\/?private>\1|<(\/?)private>(?=([ \t]+tags?\b)?)/gi)].filter((m) => !m[1]);
  const open = []; const parts = [];
  for (const m of tags) {
    if (!m[2]) { open.push(m); continue; }
    const [o] = open.splice(open.findLastIndex((x) => !x[3]), 1); // -1 (no sure one): the last of them all
    if (o) parts.push([o.index, m.index + m[0].length]);
  }
  for (const o of open) if (!o[3]) parts.push([o.index, Infinity]);
  let out = ''; let at = 0;
  for (const [start, end] of joined(parts)) {
    if (end === Infinity) { const eol = text.indexOf('\n', start); return out + text.slice(at, eol < 0 ? undefined : eol); }
    const block = text.slice(start, end); const breaks = block.split('\n').length - 1;
    const inner = tags.some((t) => t.index > start && t.index + t[0].length < end);
    out += text.slice(at, start) + (breaks || inner ? `\u0000${'\n'.repeat(breaks)}\u0000` : block); at = end;
  }
  return out + text.slice(at);
}
// Overlapping [start, end] pairs as one each, in order.
const joined = (parts) => parts.sort((a, b) => a[0] - b[0]).reduce((all, p) => { const last = all.at(-1); if (last && p[0] < last[1]) last[1] = Math.max(last[1], p[1]); else all.push([...p]); return all; }, []);

// One summary's candidate bullets: [{ section, text, rule, lasting, unconfirmed, suggested, was (the text without those two
// marks) }]; .retracts = the texts of its "retracts:" lines. Top-level "- " lines only. Left out: a line with no words
// but its label or <private> text, and Fewzhun's own approval questions, which a session record keeps as decisions.
export function itemsOf(body) {
  const items = []; items.retracts = []; let section = null;
  const text0 = withoutBlocks(normalize(body));
  for (const line of text0.split('\n')) {
    if (line.includes('\u0000')) continue;
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h) { section = h[1]; continue; }
    if (!CANDIDATES.includes(section) || !line.startsWith('- ')) continue;
    let text = line.slice(2).trim();
    const gone = /^(?:\[(?:lasting|rule)\]\s*|\*\*)*retracts\s*:(?:\*\*)?\s*(.+)$/i.exec(text);
    if (gone) items.retracts.push(gone[1]);
    if (gone || /^none[\s.!]*$/i.test(text) || /^closes\s*:/i.test(text) || /\[fz:/.test(text)) continue;
    const tagged = ['Decisions', 'Findings'].includes(section);
    const tags = tagged ? [...stripPrivate(text).matchAll(TAG_RX)].map((m) => m[1].toLowerCase()) : [];
    if (tagged) text = text.replace(TAG_RX, ' ');
    text = text.replace(/\s+/g, ' ').trim();
    const bare = text.replace(TAG_RX, '');
    if (/[\p{L}\p{N}]/u.test(titleOf(text))) items.push({ section, text, rule: tags.includes('rule'), lasting: tags.includes('lasting'), unconfirmed: UNCONFIRMED_RX.test(bare), suggested: SUGGESTED_RX.test(bare), was: text.replace(MARKS_RX, '') });
  }
  return items;
}

// Closed format-1 summaries, oldest first: [{ name, date, id8, source, top, items, retracts, unconfirmed (the lines that
// still wait to be confirmed), suggested (the lines offered as suggestions); neither kind is in items }]; .skipped = files
// that look like session summaries but can't be read as one: another name shape, no format: 1, no known status, or a file
// that does not open; .unread = those last ones, .open = the names of sessions still in progress. A name in both folders
// counts once, from sessions/.
export function readSummaries(workspace) {
  const seen = new Map(); const skipped = []; const unread = []; const open = [];
  for (const dir of [path.join(workspace, 'sessions'), path.join(workspace, 'sessions', 'archive')]) {
    let names = [];
    try { names = fs.readdirSync(dir).sort(); } catch { continue; }
    for (const name of names) {
      const m = FILE_RX.exec(name);
      if (!(m || LOOKS_RX.test(name)) || seen.has(name)) continue;
      seen.set(name, null);
      let text = null;
      try { if (m) text = fs.readFileSync(path.join(dir, name), 'utf8'); } catch { /* counted below */ }
      if (text === null) { skipped.push(name); if (m) unread.push(name); continue; }
      const { fm, body } = parseNote(normalize(text));
      const status = String(fm.status ?? '').trim();
      if (String(fm.format ?? '').trim() !== '1' || !['closed', 'in-progress'].includes(status)) { skipped.push(name); continue; }
      if (status !== 'closed') { open.push(name); continue; } // in-progress: a later run takes it
      const top = String(fm.top_session_id || fm.session_id || m[2]).trim(); // a side session counts as its top
      const all = itemsOf(body); const items = all.filter((it) => !it.unconfirmed && !it.suggested);
      seen.set(name, { name, date: m[1], id8: m[2], source: `wsse:${m[2]}@${m[1]}`, top, items, retracts: all.retracts, unconfirmed: all.filter((it) => it.unconfirmed), suggested: all.filter((it) => it.suggested) });
    }
  }
  const out = [...seen.values()].filter(Boolean).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  return Object.assign(out, { skipped, unread, open });
}

// The gate's scorer over the engine: each lesson is a note in its own mirror folder, indexed once per run, and every
// search of the run goes to ONE engine session (S16: a CLI start per search took 1.7 s each, a session about 0.02 s).
// Searched by meaning only, 50 deep (S15): the same scores as a hybrid search, but no keyword hit pushes a near
// neighbour off the list, and a lesson written in 40 sessions finds all its copies.
// <private> text goes into neither the index nor a search. opts.session: a test seam.
// -> { add(key, text), reindex(), search(text) -> [{ key, semantic }], text(key), close() }.
export function engineScorer(cfg, opts = {}) {
  const c = { ...cfg, spokes: { ...cfg.spokes, [LESSONS]: { folders: [''], policy: 'log' } } };
  const dir = mirrorDir(c, LESSONS, opts);
  const file = (key) => path.join(dir, `${key}.md`);
  let session = opts.session ?? null;
  return {
    add: (key, text) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file(key), `${shown(text)}\n`); },
    reindex: () => engineRun(c, LESSONS, ['reindex'], opts),
    search: async (text) => {
      const q = shown(text).replace(/^[-\s]+/, '').slice(0, MAX_QUERY); // the engine refuses a question that starts with a dash
      if (!q.trim()) return [];
      session ??= engineSession(c, LESSONS, { ...opts, timeoutMs: 120000 });
      return (await session.search(q, { mode: 'semantic', limit: 50 })).map((h) => ({ key: path.posix.basename(h.path, '.md'), semantic: h.scores?.semantic }));
    },
    text: (key) => { try { return fs.readFileSync(file(key), 'utf8').trim(); } catch { return ''; } },
    close: () => session?.close(),
  };
}

// A yes/no from Sonnet (Joe 12.23.26; Haiku's yes was right only 3 times in 4): are a and b the same lesson? A failed or
// unclear answer throws (.unclear: Claude did reply): it is never a yes and never a no. A sentence around the one answer is
// fine. The prompt is the one that was measured; keep it as it is.
export async function sameLesson(a, b, claude = claudeRun, { env } = {}) {
  const prompt = 'Two lessons written down after two different work sessions. Are they the same lesson: the same advice, rule or fact, '
    + 'possibly worded differently? Reply with only {"same": true} or {"same": false}.\n\n=== A ===\n' + a + '\n\n=== B ===\n' + b + '\n';
  const r = await claude(prompt, { model: 'sonnet', timeoutMs: 120000, env });
  const said = String(r.text).match(/\{[^{}]*\}/g) || []; let same;
  try { if (said.length === 1) ({ same } = JSON.parse(said[0])); } catch { /* below */ }
  if (typeof same !== 'boolean') throw Object.assign(new Error('the model answered something other than true or false'), { unclear: true });
  return same;
}

// Joins lessons that say the same thing (M2, S15). A lesson = { id, keys (its lines), draft (its note's id, or null) };
// of = Map(line key -> its lesson). Every new line is searched; each pair at SAME_LESSON or more goes to ask(a, b), the
// likeliest first, a few at a time, and a yes makes the two lessons one. Two lessons that are being asked about sit out
// the rest of that round, so 40 copies take 39 checks, not 780. Two lines of one summary are asked about only when
// both are hand-marked (or one is and the other has a note: a marked line reworded since): together they are still one
// session. apart(x, y) = lessons that never become one. answers: "<key>|<key>" -> true or false, kept in the
// ledger until both lines are settled, so a stopped or unfinished run pays for no check twice.
// -> { checks, errors, unclear, wait }. wait = the lessons with no note yet that stay for a later run, because a check
// about them failed or the run's checks ran out first: drafted now, two copies would each get a note, and two lessons with a
// note are never joined. (A strong lesson does not wait for a pair both of whose lines were told no FEW_NO times: in a
// history where every line is near every other, nothing would ever be drafted.) Nothing is merged on a missing answer. room = how many checks this run may still make.
async function joinLessons({ fresh, of, lineOf, strong, apart, sc, ask, answers, save, room }) {
  const pairs = new Map();
  for (const it of fresh) {
    for (const h of await sc.search(it.text)) {
      const other = lineOf(h.key);
      if (h.key === it.key || !of.has(h.key) || !(h.semantic >= SAME_LESSON)) continue;
      if (KEY_RX.exec(h.key)?.[0] === KEY_RX.exec(it.key)[0] && !((it.rule || it.lasting) && (other.rule || other.lasting || of.get(h.key).draft))) continue;
      const id = [it.key, h.key].sort().join('|');
      if (!(pairs.get(id)?.score >= h.semantic)) pairs.set(id, { id, a: it.key, b: h.key, score: h.semantic });
    }
  }
  // The likeliest first, but a pair that got no answer in an earlier run last: six of those would stop every run before the others.
  const list = [...pairs.values()].sort((x, y) => (answers[x.id] === null) - (answers[y.id] === null) || y.score - x.score);
  const two = (p) => [of.get(p.a), of.get(p.b)];
  const noes = new Map();
  const settle = (p, same) => {
    const [x, y] = two(p);
    p.done = true;
    if (!same) { for (const k of [p.a, p.b]) noes.set(k, (noes.get(k) || 0) + 1); return; }
    if (x === y || apart(x, y)) return;
    const [to, gone] = y.draft ? [y, x] : [x, y];
    for (const k of gone.keys) { to.keys.add(k); of.set(k, to); }
  };
  const told = (p) => Math.min(...[p.a, p.b].map((k) => noes.get(k) || 0));
  // A pair whose check failed (answers: null) stays open however many others said no: it was never answered.
  const open = (p) => { const [x, y] = two(p); return !p.done && x !== y && !apart(x, y) && (told(p) < MAX_NO || answers[p.id] === null); };
  for (const p of list) if (typeof answers[p.id] === 'boolean') settle(p, answers[p.id]);
  let checks = 0; let errors = 0; let unclear = 0; let streak = 0;
  while (streak < 3) { // three failures and no answer: Claude can't be reached, so stop asking
    const busy = new Set(); const round = [];
    for (const late of [false, true]) {
      if (late && round.length) break;
      for (const p of list) {
        if (round.length >= Math.min(CHECKS_AT_ONCE, room - checks)) break;
        if (p.failed || !open(p) || (told(p) >= FEW_NO) !== late || two(p).some((l) => busy.has(l))) continue;
        for (const l of two(p)) busy.add(l);
        round.push(p);
      }
    }
    if (!round.length) break;
    const got = await Promise.all(round.map((p) => ask(p.a, p.b).catch((e) => { if (e.unclear) unclear++; return null; })));
    checks += round.length;
    round.forEach((p, i) => { if (got[i] === null) { errors++; p.failed = true; answers[p.id] = null; } else { answers[p.id] = got[i]; settle(p, got[i]); } });
    streak = got.some((x) => x !== null) ? 0 : streak + round.length;
    save();
  }
  const wait = new Set();
  for (const p of list) if (open(p)) for (const l of two(p)) if (!l.draft && (p.failed || answers[p.id] === null || streak >= 3 || told(p) < FEW_NO || !strong(l))) wait.add(l);
  return { checks, errors, unclear, wait };
}

export const statusFile = (cfg, opts = {}) => path.join(workDir(cfg, opts), 'status', 'harvest.json');
const ledgerFile = (cfg, opts = {}) => path.join(workDir(cfg, opts), 'harvest', 'ledger.json');
// Version 2 (0.2.5). An older ledger is brought up to it here: 0.2.4 joined lessons by score alone, wrote nothing down about
// the lines over its cap and never looked again at a blocked one, so only the lines with a note of their own are kept, each
// as its own lesson, and the look back over past sessions is made once more. What has a note is never drafted again.
const LEDGER = 2;
export function readLedger(cfg, opts = {}) {
  let l;
  try { l = JSON.parse(fs.readFileSync(ledgerFile(cfg, opts), 'utf8')); } catch { /* none yet, or damaged: started again from the notes */ }
  if (!l || typeof l !== 'object') return { v: LEDGER, items: {}, lessons: {} };
  if (!(l.v >= LEDGER)) return { v: LEDGER, upgraded: true, items: Object.fromEntries(Object.entries(l.items || {}).filter(([, it]) => it.state === 'drafted' && it.id).map(([k, { lesson, ...it }]) => [k, it])), lessons: {} };
  return { v: LEDGER, items: l.items || {}, lessons: l.lessons || {}, ...(l.scan ? { scan: l.scan } : {}), ...(l.answers ? { answers: l.answers } : {}), ...(l.unconfirmed ? { unconfirmed: l.unconfirmed } : {}) };
}

// When a running process started (ms since 1970), from the system itself; null when it can't say.
export function processStart(pid) {
  try {
    if (process.platform === 'linux') { // /proc/<pid>/stat field 22: 100ths of a second since the machine started
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      return Date.now() - Number(fs.readFileSync('/proc/uptime', 'utf8').split(' ')[0]) * 1000 + Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]) * 10;
    }
    const r = process.platform === 'win32'
      ? run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', `[DateTimeOffset]::new((Get-Process -Id ${pid}).StartTime).ToUnixTimeMilliseconds()`], { timeout: 30000 })
      : run('ps', ['-o', 'lstart=', '-p', String(pid)], { timeout: 30000, env: { ...process.env, LC_ALL: 'C' } });
    const out = r.stdout.trim();
    const ms = process.platform === 'win32' ? Number(out) : Date.parse(out);
    return out && Number.isFinite(ms) ? ms : null;
  } catch { return null; }
}
// One run at a time (S16). The lock names its process; it is dead when that process is gone, or when the process with
// that number started after the lock was written (the number was used again). A lock that names no process (0.2.4's),
// or whose process the system can't date, counts for an hour, as before.
function lockIsDead(l, text) {
  let j = null;
  try { j = JSON.parse(text); } catch { /* 0.2.4's empty lock */ }
  if (Number.isInteger(j?.pid) && j.pid > 0) {
    try { process.kill(j.pid, 0); } catch (e) { if (e.code === 'ESRCH') return true; }
    const start = processStart(j.pid);
    if (start !== null) return start > j.at + 1000;
  }
  try { return Date.now() - fs.statSync(l).mtimeMs > 3600000; } catch { return true; }
}
function lock(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const l = `${file}.lock`; const mine = JSON.stringify({ pid: process.pid, at: Date.now() });
  const take = () => { try { fs.writeFileSync(l, mine, { flag: 'wx' }); return true; } catch { return false; } };
  const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
  if (!take()) {
    const seen = read(l);
    if (seen !== null) {
      if (!lockIsDead(l, seen)) return null;
      // Moved aside first: of two runs that both see the dead lock, only the one that moved that very lock goes on.
      const aside = `${l}.${process.pid}`;
      try { fs.renameSync(l, aside); } catch { return null; }
      if (read(aside) !== seen) { try { fs.renameSync(aside, l); } catch { /* a third run has it */ } return null; }
      fs.rmSync(aside, { force: true });
    }
    if (!take()) return null;
  }
  return () => { if (read(l) === mine) fs.rmSync(l, { force: true }); };
}

// A line as a note made from it by hand holds it (C2): without the [labels] a note's body gets, and without the
// "(from <old file>)" an upgrade's import summary ends its lines with.
const asNoted = (t) => keyText(String(t ?? '').replace(/\[[^\]]*\]/g, ' ').replace(/\(from .*\)\s*$/i, ' '));
// The same line written down again: only case, spacing and the end mark may differ. Symbols count ("over 5%", "< 40").
const wordForWord = (t) => t.toLowerCase().replace(/\s+/g, ' ').replace(/[\s.!]+$/, '');
const titleOf = (text) => { const t = shown(text).replace(LABEL_RX, '').trim(); return t.length <= 80 ? t : `${t.slice(0, 80).replace(/\s+\S*$/, '')}...`; };

// One run. opts: { terms, today, scorer (default engineScorer), claude, env, home }. -> the status written to
// <work folder>/status/harvest.json: { ok, ts, last_run, created, blocked, denied, skipped, held, left, build, drafts,
// scan, reason, ... }. scan: null, or on the scan pass { summaries, items, lessons, dropped }. 0.2.5 adds: checks (yes/no
// checks made with Claude; model_errors = how many failed), lines and joined (what became of every line read, below),
// over (strong lessons with no room on the card), unconfirmed (lines that wait to be confirmed), suggested (lines left
// alone because they were offered as suggestions) and retracted (lines a later session took back); these three are not in
// lines. unread = session records that could not be opened now; they are read once they can be.
export async function harvestLocal(cfg, { terms = [], today, scorer, claude = claudeRun, ...opts } = {}) {
  const ts = new Date().toISOString();
  const res = { ok: true, ts, last_run: ts, created: 0, blocked: 0, denied: 0, skipped: 0, held: 0, left: 0, build: null, drafts: [], blocked_items: [], model_errors: 0, checks: 0, over: { next: 0, old: 0 }, unconfirmed: 0, suggested: 0, retracted: 0, unread: 0,
    lines: { read: 0, drafted: 0, joined: 0, held: 0, blocked: 0, left: 0, old: 0 }, joined: {}, scan: null, reason: null };
  const finish = (extra = {}) => { const out = { ...res, ...extra }; writeFileAtomic(statusFile(cfg, opts), `${JSON.stringify(out, null, 1)}\n`); return out; };
  const spoke = cfg.harvest?.spoke;
  if (cfg.mode !== 'local') return { ...res, ok: false, reason: 'the local harvest is for a local install; a server runs py/harvest.py' };
  if (!spoke) return finish({ reason: 'no harvest spoke is set (harvest.spoke, an owner setting), so nothing was harvested' });
  if (!cfg.spokes[spoke]) return finish({ ok: false, reason: `harvest.spoke names "${spoke}", which is not a spoke here` });
  if (cfg.spokes[spoke].policy !== 'curated') return finish({ ok: false, reason: `harvest.spoke ${spoke} is a ${cfg.spokes[spoke].policy} spoke; the harvest needs a curated one, so nothing was created` });
  // A spoke or a types list that can hold no lesson: said here, or every line would be refused and count as taken (0.2.5 review).
  const missing = [...new Set(Object.values(TYPE))].filter((t) => !typesOf(cfg).includes(t));
  if (cfg.spokes[spoke].profile === 'content') return finish({ ok: false, reason: `harvest.spoke ${spoke} is a content spoke, for notes made from outside sources; the harvest needs an ordinary curated spoke, so nothing was created` });
  if (missing.length) return finish({ ok: false, reason: `this install's types leave out ${missing.join(' and ')}, which the harvest drafts; add them to the types setting, so nothing was created` });
  // Session lines are drafted word for word, names included, and nobody lists the people in them (0.2.5 review).
  if (cfg.spokes[spoke].use === 'reference') return finish({ ok: false, reason: `harvest.spoke ${spoke} is a reference guide, and session notes hold people's names word for word, so nothing was created; the harvest needs a spoke for internal use` });
  const why = fence(cfg.workspace);
  if (why) return finish({ reason: `${why}; nothing was harvested` });
  const unlock = lock(ledgerFile(cfg, opts));
  if (!unlock) return { ...res, ok: false, reason: 'another harvest is running here; nothing was done' };
  let sc = null;
  try {
    const { upgraded, ...led } = readLedger(cfg, opts);
    // The index an older version left can hold <private> text; everything known goes in again below.
    if (upgraded) { const dir = path.join(mirrorDir({ ...cfg, spokes: { ...cfg.spokes, [LESSONS]: {} } }, LESSONS, opts)); try { for (const f of fs.readdirSync(dir)) if (f.endsWith('.md')) fs.rmSync(path.join(dir, f), { force: true }); } catch { /* no index yet */ } }
    const save = () => writeFileAtomic(ledgerFile(cfg, opts), `${JSON.stringify(led, null, 1)}\n`);
    const summaries = readSummaries(cfg.workspace);
    res.skipped = summaries.skipped.length; res.unread = summaries.unread.length;
    // harvest.cutoff is a day, YYYY-MM-DD, compared with the summaries' file dates; anything else stops the run
    // with a reason (EGM S-S7: "12.01.26" compared as text skipped nothing).
    const cutoff = cfg.harvest.cutoff == null ? '' : cfg.harvest.cutoff;
    if (cutoff !== '' && !(typeof cutoff === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cutoff))) return finish({ ok: false, reason: `harvest.cutoff must be a day written YYYY-MM-DD (it is ${JSON.stringify(cutoff)}); nothing was harvested` });
    const cap = Number.isInteger(cfg.harvest.max_items) && cfg.harvest.max_items > 0 ? cfg.harvest.max_items : MAX_ITEMS;
    // FEWZHUN-107. The scan pass is the first run (a ledger with no scan mark, so a 0.2.3 install gets one too): it
    // reads the whole history (from harvest.cutoff when the owner set one) and takes the strongest lessons first.
    // Every other run reads from harvest.cutoff, or with none set from DEFAULT_CUTOFF_DAYS before the scan's day, newest first.
    const scanRun = !led.scan;
    const day = today || todayIn(cfg);
    const later = cutoff !== '' ? cutoff : daysBefore(led.scan?.day || day, DEFAULT_CUTOFF_DAYS);
    const from = scanRun ? cutoff : later;
    // The notes that already hold a line, whatever became of them (waiting, approved, rejected, archived): their lines are
    // never drafted again. written: by harvest_key, this harvest's own drafts, for a run that stopped before it saved its
    // ledger, or a new computer. noted: by session summary, notes made another way, such as the long-term facts an
    // upgrade drafts with `draft --source wsse:<id8>@<date>` (C2): the same text, or a title that is the line's start.
    // byId: what the harvest's own notes say and whether they are rules, for a line whose key changed or that is gone from disk.
    const written = new Map(); const noted = new Map(); const mine = new Map();
    const onDisk = listNotes(cfg.vault, [...new Set([...Object.values(cfg.spokes).flatMap((x) => x.folders), ARCHIVE_DIR])], opts);
    // A first look back can't see which lessons the online-only notes hold (a new computer), so it would draft them all again.
    if (scanRun && onDisk.cloudOnly.length) return finish({ ok: false, reason: `${onlineOnly(onDisk.cloudOnly)}, so the harvest can't see which lessons they already hold; it runs once they are available offline (OneDrive: right-click the folder, Always keep on this device)` });
    for (const rel of onDisk) {
      let text;
      try { text = fs.readFileSync(path.join(cfg.vault, rel), 'utf8'); } catch { continue; } // vanished
      if (!/harvest_key|wsse:/.test(text)) continue;
      const { fm, body } = parseNote(normalize(text));
      if (!fm.id) continue;
      if (fm.harvest_key) { written.set(String(fm.harvest_key), String(fm.id)); mine.set(String(fm.id), { body: asNoted(body), rule: String(fm.type) === 'rule', text: shown(body.replace(/\[[a-z0-9_-]+\] /g, '')).replace(MARKS_RX, '') }); continue; }
      for (const src of [fm.sources].flat().map(String)) if (src.startsWith('wsse:')) noted.set(src, [...(noted.get(src) || []), { id: String(fm.id), body: asNoted(body), title: asNoted(fm.title), text: shown(body) }]);
    }
    // The note 0.2.4 made from this line, by its key then. Two lines of one record could share that key: the note's own text decides.
    const from024 = (it) => {
      const id = it.old === null ? null : led.items[it.old]?.id || written.get(it.old);
      return id && (sharing.get(it.old) === 1 || !mine.has(id) || mine.get(id).body === asNoted(it.text)) ? id : null;
    };
    const noteOf = (it) => {
      const line = asNoted(it.text);
      return written.get(it.key) || from024(it) || (line && (noted.get(it.source) || []).find((n) => n.body === line || n.title === line || (n.title.length >= 40 && line.startsWith(n.title) && n.body.includes(line)))?.id) || null;
    };
    // A note from the same record whose title is only the line's start may say something else (0.2.5 review): Sonnet is asked.
    const maybeNoteOf = (it) => { const line = asNoted(it.text); return (noted.get(it.source) || []).find((n) => n.title.length >= 40 && line.startsWith(n.title)) ?? null; };
    // Summaries with a line that waits to be confirmed. The ledger remembers their names, so once the mark is gone the
    // line comes in (corrected or not) however old its session is.
    const watched = new Set(led.unconfirmed || []); const again = new Set();
    // "retracts: <text>" takes a line back in every other session up to its own day (WSSE's rule for lasting facts); a session
    // after that can say it again.
    const retracts = summaries.flatMap((s) => s.retracts.map((t) => ({ line: asNoted(t), date: s.date, name: s.name })));
    const retracted = (s, it) => { const line = asNoted(it.text); return retracts.some((r) => r.line === line && r.date >= s.date && r.name !== s.name); };
    // Blocked for a phone number or an email before the owner said the spoke is for internal use: tried again.
    if (keepsContacts(cfg.spokes[spoke])) for (const [k, it] of Object.entries(led.items)) if (it.state === 'blocked' && !it.internal && /: (?:email|phone|6\+ digit number): /.test(it.reason)) { delete led.items[k]; again.add(k); }
    const sharing = new Map(); // 0.2.4's key -> how many lines have it
    for (const s of summaries) for (const k of new Set(s.items.map((it) => `${key024(s, it.text)} ${itemKey(s, it.text)}`))) { const old = k.split(' ')[0]; sharing.set(old, (sharing.get(old) || 0) + 1); }
    // Every line on disk, newest session first (Joe 12.13.26), and the ones new to the ledger that this run takes in.
    const lines = new Map(); const fresh = [];
    for (const s of [...summaries].reverse()) {
      for (const it of s.items) {
        const key = itemKey(s, it.text);
        if (lines.has(key)) continue;
        const line = { ...it, key, old: key024(s, it.text), n: lines.size, top: s.top, date: s.date, source: s.source, name: s.name };
        if (line.old !== key && !led.items[key] && led.items[line.old] && from024(line)) { led.items[key] = led.items[line.old]; delete led.items[line.old]; }
        if (retracted(s, it)) { res.retracted++; if (led.items[key]?.state === 'seen') delete led.items[key]; continue; }
        lines.set(key, line);
        if (!led.items[key] && (s.date >= from || written.has(key) || watched.has(s.name) || again.has(key))) fresh.push(line);
      }
    }
    // A line that got its (suggested) or (unconfirmed) mark after a harvest had read it no longer counts for the gate.
    for (const s of summaries) for (const it of [...s.suggested, ...s.unconfirmed]) {
      const key = itemKey(s, it.was);
      if (lines.has(key) || led.items[key]?.state !== 'seen') continue;
      delete led.items[key];
      if (it.unconfirmed && !it.suggested) watched.add(s.name); // however old the session is, the line comes back once it is confirmed
    }
    // The harvest's own notes whose line is nowhere on disk (its session was deleted, or is open again) and that a lost
    // ledger no longer names: their lessons are known all the same.
    const olds = new Set([...lines.values()].map((it) => it.old));
    for (const [key, id] of written) if (!led.items[key] && !lines.has(key) && !olds.has(key)) led.items[key] = { state: 'drafted', id, at: ts };
    const isFresh = new Set(fresh.map((it) => it.key));
    // The lessons the ledger knows, then the new lines: each its own lesson, unless the same line, word for word, is there already.
    const of = new Map(); const byId = new Map(); const byText = new Map();
    const put = (l, key) => { l.keys.add(key); of.set(key, l); if (lines.has(key)) byText.set(wordForWord(lines.get(key).text), l); };
    for (const [key, it] of Object.entries(led.items)) {
      const id = it.lesson || `lesson-${key}`;
      if (!byId.has(id)) byId.set(id, { id, keys: new Set(), draft: null });
      put(byId.get(id), key);
      if (it.state === 'drafted' && it.id) byId.get(id).draft = it.id;
      const said = lines.has(key) ? null : mine.get(it.id)?.text; // gone from disk: what its note says
      if (said && !byText.has(wordForWord(said))) byText.set(wordForWord(said), byId.get(id));
    }
    // Never made one: two lessons that each have a note, and a [rule] line with a lesson whose note is no rule. The person
    // asked for a rule, so it is proposed as one, whatever note says something like it already.
    // A line's marks: from disk, else as the ledger kept them, else from its note.
    const lineOf = (k) => lines.get(k) || (led.items[k] ? { ...led.items[k], ...(mine.get(led.items[k].id)?.rule ? { rule: true } : {}) } : {});
    const isRule = (l) => !!mine.get(l.draft)?.rule || [...l.keys].some((k) => lineOf(k).rule);
    const apart = (x, y) => (x.draft ? !!y.draft || (isRule(y) && !isRule(x)) : !!y.draft && isRule(x) && !isRule(y));
    for (const it of fresh) {
      const twin = byText.get(wordForWord(it.text)); const draft = it.note = noteOf(it);
      const own = { id: `lesson-${it.key}`, keys: new Set(), draft };
      put(own, it.key);
      if (twin && !apart(twin, own)) { twin.keys.add(it.key); of.set(it.key, twin); byText.set(wordForWord(it.text), twin); twin.draft ??= draft; }
    }
    const topsOf = (l) => [...new Set([...l.keys].map((k) => lineOf(k).top).filter(Boolean))];
    // How strong a lesson is: the number of top sessions it shows up in; a hand-marked one counts as 2 or more.
    const strength = (l) => Math.max(topsOf(l).length, [...l.keys].some((k) => lineOf(k).rule || lineOf(k).lasting) ? 2 : 1);
    let wait = new Set(); let unclear = 0;
    if (fresh.length) {
      sc = scorer || engineScorer(cfg, opts);
      for (const it of fresh) sc.add(it.key, it.text);
      // A known line missing from the index (0.2.4 left the hand-marked ones out, or the index was deleted) goes in too.
      for (const [k, it] of Object.entries(led.items)) { const said = lines.get(k)?.text ?? mine.get(it.id)?.text; if (said && !sc.text(k)) sc.add(k, said); }
      await sc.reindex(); // all new lines first, so two summaries of one run match too
      const text = (k) => shown(lines.get(k)?.text ?? sc.text(k));
      const answers = led.answers ??= {}; const held = new Set();
      for (const it of fresh) {
        const l = of.get(it.key); const n = l.draft ? null : maybeNoteOf(it);
        if (!n) continue;
        const id = `${it.key}|note:${n.id}`;
        if (typeof answers[id] !== 'boolean' && res.checks < MAX_CHECKS) {
          res.checks++;
          try { answers[id] = await sameLesson(text(it.key), n.text, claude, { env: opts.env }); } catch (e) { res.model_errors++; if (e.unclear) unclear++; }
        }
        if (answers[id] === true) l.draft = it.note = n.id; else if (answers[id] === undefined) held.add(l);
      }
      const r = await joinLessons({ fresh, of, lineOf, strong: (l) => strength(l) >= 2, apart, sc, ask: (a, b) => sameLesson(text(a), text(b), claude, { env: opts.env }), answers, save, room: MAX_CHECKS - res.checks });
      wait = r.wait; res.checks += r.checks; res.model_errors += r.errors; unclear += r.unclear;
      for (const l of held) for (const k of l.keys) if (!of.get(k).draft) wait.add(of.get(k));
    }
    // What this run drafts: lessons with no note yet, in 2 or more top sessions or hand-marked, with a line in this
    // run's range. The scan takes the strongest first, later runs the newest first, at most cap in all.
    const wordings = (l) => [...l.keys].map((k) => lines.get(k)).filter((x) => x && led.items[x.key]?.state !== 'blocked').sort((a, b) => a.n - b.n); // newest first
    const inRange = (l, first) => [...l.keys].some((k) => KEY_RX.exec(k)?.[2] >= first);
    const newest = (x, y) => wordings(x)[0].n - wordings(y)[0].n;
    const strongest = (x, y) => strength(y) - strength(x) || newest(x, y);
    const ready = [...new Set(of.values())].filter((l) => !l.draft && !wait.has(l) && strength(l) >= 2 && wordings(l).length && (inRange(l, from) || [...l.keys].some((k) => isFresh.has(k))))
      .sort(scanRun || led.scan.left ? strongest : newest); // left: the look back still has lines that wait for a check
    // Drafts of a stopped run that still wait for an answer go on this card too, and count under the cap.
    const waiting = new Set(pending(cfg, opts).map((d) => d.id));
    const card = [...new Set(fresh.map((it) => of.get(it.key)))].filter((l) => l.draft && waiting.has(l.draft) && [...l.keys].some((k) => written.get(k) === l.draft && isFresh.has(k)));
    const state = new Map(); // line key -> what became of it
    const over = [];         // strong lessons with no room on this card
    for (const l of ready) {
      if (card.length >= cap) { over.push(l); continue; }
      // FEWZHUN-107: the summaries this lesson came from, oldest first, as sources and as wikilinks to the summary files.
      // In frontmatter, not the body: a summary's id can hold a 6+ digit run, which the note check blocks in a body.
      const refs = [...new Set([...l.keys].map((k) => KEY_RX.exec(k)).filter(Boolean).map((m) => `${m[2]}-${m[1]}`))].sort();
      const tried = [];
      // The newest wording with its own date (S10); when the note check blocks it, the next newest (S14).
      for (const it of wordings(l)) {
        const r = await writeDraft(cfg, { title: titleOf(it.text), body: it.text, type: isRule(l) && typesOf(cfg).includes('rule') ? 'rule' : TYPE[it.section], spoke, source: refs.map((n) => `wsse:${n.slice(11)}@${n.slice(0, 10)}`), source_date: it.date,
          fields: { harvest_key: it.key, related: refs.map((n) => `[[${n}]]`) } }, { terms, today, ...opts });
        if (r.ok && r.written) { l.draft = r.id; res.drafts.push(r.id); card.push(l); state.set(it.key, { state: 'drafted', id: r.id, at: ts }); break; }
        // Refused is about the install, not about this line: the run stops, and no line counts as blocked for it (0.2.5 review).
        if (r.refused) throw new Error(`a lesson could not be drafted: ${r.refused}`);
        const reason = [...(r.threats || []), ...(r.problems || [])].join('; ') || 'not written';
        tried.push({ key: it.key, reason }); state.set(it.key, { state: 'blocked', reason, at: ts, ...(keepsContacts(cfg.spokes[spoke]) ? { internal: true } : {}) }); // internal: tried where contacts may stay
      }
      if (!l.draft) res.blocked_items.push(...tried);
    }
    // The ledger: every line this run settled, with its lesson. A line that waits for a check stays out of it, so a later run takes it again.
    for (const l of new Set(of.values())) {
      if (wait.has(l)) continue;
      for (const k of l.keys) {
        const { note, rule, lasting } = lineOf(k);
        led.items[k] = { ...(led.items[k] || { state: 'seen', top: lineOf(k).top, at: ts, ...(note ? { state: 'drafted', id: note } : {}) }), ...(rule ? { rule } : {}), ...(lasting ? { lasting } : {}), lesson: l.id, ...state.get(k) };
      }
      led.lessons[l.id] = { tops: topsOf(l), state: l.draft ? 'proposed' : 'waiting' };
    }
    const used = new Set(Object.values(led.items).map((it) => it.lesson));
    for (const id of Object.keys(led.lessons)) if (!used.has(id)) delete led.lessons[id];
    for (const id of Object.keys(led.answers || {})) if (id.split('|').every((k) => k.startsWith('note:') || led.items[k])) delete led.answers[id];
    // How many lines wait to be confirmed. A line can wait for good, so this is a plain count, never a warning.
    const open = summaries.filter((s) => s.date >= from || watched.has(s.name));
    res.unconfirmed = open.reduce((n, s) => n + s.unconfirmed.length, 0);
    res.suggested = open.reduce((n, s) => n + s.suggested.length, 0);
    // Still watched: a summary with such a line, one with a line not taken in yet or waiting for a check, and one that is not
    // there to read now (reopened). The look back adds the sessions it could not read: still open, or a file that did not open.
    const waits = new Set([...lines.values()].filter((it) => wait.has(of.get(it.key))).map((it) => it.name));
    led.unconfirmed = [...new Set([...(scanRun ? [...summaries.unread, ...summaries.open].filter((name) => name.slice(0, 10) >= from) : []), ...open.filter((s) => s.unconfirmed.length || waits.has(s.name) || (watched.has(s.name) && s.items.some((it) => !led.items[itemKey(s, it.text)]))).map((s) => s.name),
      ...[...watched].filter((name) => !summaries.some((s) => s.name === name))])];
    if (scanRun) {
      const read = summaries.filter((s) => s.date >= from).length;
      res.scan = { summaries: read, items: fresh.length, lessons: ready.length, dropped: over.length };
      // The one-time look back is used up only by a run that read something (S13). What it left open (a check that got no
      // answer, a session still open) comes in by the watched sessions, never by reading the whole history again: one check
      // that kept failing brought old lessons in 50 at a time (0.2.5 review).
      const any = [...lines.values()].some((it) => it.date >= from);
      if (any) led.scan = { at: ts, day, ...res.scan, ...(wait.size ? { left: true } : {}) };
      if (!any && !res.unconfirmed && !res.suggested) res.reason = `no session notes with a lesson in them could be read yet${res.skipped > res.unread ? ` (${res.skipped - res.unread} file(s) look like session notes but are in another format)` : ''}${res.unread ? ` (${res.unread} could not be opened)` : ''}; the one-time look back over past sessions waits for the first one`;
    } else if (led.scan.left && !wait.size) delete led.scan.left;
    const next = led.scan ? later : from; // where the next run starts reading
    // Strong lessons with no room: next = the next run drafts them; old = every session they are in is older than later
    // runs look back (Joe 12.23.26, "go back once"). Those stay in the ledger, so a new session that says one brings it in.
    res.over = { next: over.filter((l) => inRange(l, next)).length, old: over.filter((l) => !inRange(l, next)).length };
    // Nothing is lost quietly: every line this run worked on (the new ones, and the lines of older lessons whose turn came)
    // ends one way, and the ways add up to lines.read. drafted: its wording is a new draft. joined: its lesson has a note,
    // named in joined. held: its lesson waits for a second session. blocked: the note check refused every wording. left: a
    // later run takes it. old: a strong lesson over the cap that no later run looks back to (res.over.old).
    const at = new Set(ready); const full = new Set(over);
    const fate = (k) => {
      const l = of.get(k);
      if (wait.has(l)) return 'left';
      if (l.draft) return state.get(k)?.state === 'drafted' ? 'drafted' : 'joined';
      if (full.has(l)) return inRange(l, next) ? 'left' : 'old';
      return at.has(l) ? 'blocked' : 'held';
    };
    for (const k of new Set([...isFresh, ...ready.flatMap((l) => [...l.keys])])) {
      const f = fate(k);
      res.lines.read++; res.lines[f]++;
      if (f === 'joined') res.joined[of.get(k).draft] = (res.joined[of.get(k).draft] || 0) + 1;
    }
    res.left = res.lines.left;
    res.held = new Set(fresh.filter((it) => fate(it.key) === 'held').map((it) => of.get(it.key))).size; // lessons, not lines
    res.created = res.drafts.length; res.blocked = res.blocked_items.length;
    // ONE approval for this run's plain drafts (a stopped run's come back above, by key), never other drafts waiting in the spoke.
    const ids = card.sort(strongest).map((l) => l.draft);
    // S11: the strongest first, in the list and in the sample shown in full, and the plan says how many strong ones did not fit.
    const split = buildSplit(cfg, pending(cfg, opts).filter((d) => d.spoke === spoke && ids.includes(d.id)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)));
    if (split.build.length) {
      const what = res.scan ? `first harvest (${res.scan.summaries} session note${res.scan.summaries === 1 ? '' : 's'} read, the strongest lessons first)` : 'harvest of workspace-superengine session notes';
      const more = over.length ? `; ${over.length} more strong lesson(s) did not fit on this card: ${[...(res.over.next ? [`${res.over.next} come with the next run`] : []),
        ...(res.over.old ? [`${res.over.old} from older sessions come back when a new session says them again`] : [])].join(', ')}` : '';
      const item = openBuild(cfg, { spoke, plan: `${what}: ${split.build.length} note(s) on this one approval; ${split.asked.length} asked one by one${more}`, notes: split.build }, opts);
      res.build = item.id;
    }
    res.asked = split.asked;
    if (res.model_errors) {
      const left = [...isFresh].filter((k) => wait.has(of.get(k))).length;
      const off = res.model_errors - unclear; const of1 = `of ${res.checks} same-lesson check(s)`;
      res.reason = `${[...(off ? [`Claude could not be reached for ${off} ${of1}`] : []), ...(unclear ? [`Claude gave no clear answer to ${unclear} ${of1}`] : [])].join(' and ')}${left ? `, so ${left} line(s) wait for the next run` : ''}`;
    }
    save();
    return finish();
  } catch (e) {
    return finish({ ok: false, reason: `${e.code === 'ENGINE_MISSING' ? `${e.message}: run fewzhun engine install` : e.message}; nothing was recorded as taken, so the next run tries again` });
  } finally { await sc?.close?.(); unlock(); }
}
