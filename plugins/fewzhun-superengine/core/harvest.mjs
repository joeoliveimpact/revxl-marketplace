// harvest.mjs: the local harvest (FEWZHUN-96, WSSE contract item 6). Reads workspace-superengine's session
// summaries (<workspace>/sessions/ and sessions/archive/, the shape in references/shared-format.md "WSSE
// contract") from disk itself, so no summary text ever rides in a command. Candidates: the Decisions,
// Findings, Fixes and Troubleshooting bullets. The 2-session gate: a lesson is drafted only once it shows up
// in 2 or more distinct top sessions, "the same lesson" being a meaning score (scores.semantic) at or above
// SAME_LESSON against the lessons seen before (and, with askModel, a Haiku yes/no for a near miss); an
// item tagged [rule] or [lasting] skips the gate. The first run is a scan pass (FEWZHUN-107): it reads the whole
// history and takes the strongest lessons first; every draft links to the summaries it came from (frontmatter
// related: [[<summary file name>]], no index note). One run's plain drafts go on ONE build owner item (rules
// and flagged notes are asked one by one, core/draft.mjs buildSplit); nothing is decided here and nothing is
// asked in a chat. A ledger in the work folder remembers every item it took, so a rerun creates nothing.
// The server's py/harvest.py (model-drafted notes from its own sources) is unchanged. Node 20+, standard library only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { engineRun, engineSession, mirrorDir, run, workDir } from './engine.mjs';
import { listNotes, normalize, parseNote, writeFileAtomic } from './notes.mjs';
import { pending } from './approvals.mjs';
import { buildSplit, openBuild, writeDraft } from './draft.mjs';
import { claudeRun } from './claude.mjs';
import { MAX_QUERY, tokens } from './search.mjs';
import { todayIn } from './promote.mjs';

export const CANDIDATES = ['Decisions', 'Findings', 'Fixes', 'Troubleshooting'];
const TYPE = { Decisions: 'decision', Findings: 'lesson', Fixes: 'lesson', Troubleshooting: 'lesson' };
export const MAX_ITEMS = 50;  // new items per run (harvest.max_items), on the scan pass lessons; the rest wait for the next run
// Two lessons are the same at this meaning score or above. Its own number, not the search floor (premortem F9: the
// floor is set for a question against a note, with rephrasings; this compares one lesson with another). 0.82, the
// floor it was built on, until it is measured on labelled lesson pairs.
export const SAME_LESSON = 0.82;
export const NEAR = 0.6;      // with askModel, a hit from here up to SAME_LESSON is asked about
// With no harvest.cutoff set, a run after the scan pass reads summaries from this many days before the scan's day
// on (FEWZHUN-107, Joe 12.15.26: unset used to mean every summary, so old history came in 50 items a run). The
// margin is for a session that began before the scan and closed after it; counted from the scan's day, not from
// today, so a long gap between runs loses nothing.
export const DEFAULT_CUTOFF_DAYS = 30;
const daysBefore = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
const FILE_RX = /^(\d{4}-\d{2}-\d{2})-([A-Za-z0-9]{8})\.md$/;
const KEY_RX = /^([A-Za-z0-9]{8})-(\d{4}-\d{2}-\d{2})-/; // an item key's summary: <id8>-<date>-...
const TAG_RX = /\[(lasting|rule)\]/gi;
const LESSONS = '.lessons'; // the gate's own index: a mirror folder no spoke can be called (spoke names have no dot)
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// <workspace>/.claude/workspace.yml (block or flow style), failing closed: a reason to skip, or null.
// Harvest only on WSSE's layout 2 or higher, and only when privacy.feed_fewzhun is absent or a bare true.
export function fence(workspace) {
  let text;
  try { text = fs.readFileSync(path.join(workspace, '.claude', 'workspace.yml'), 'utf8'); } catch { return 'no .claude/workspace.yml here (not a workspace-superengine layout 2 workspace)'; }
  const lines = normalize(text).split('\n');
  const bare = (v) => String(v).replace(/\s+#.*$/, '').trim().replace(/^(["'])(.*)\1$/, '$2');
  const top = (k) => { const l = lines.find((x) => new RegExp(`^${k}\\s*:`).test(x)); return l === undefined ? undefined : l.slice(l.indexOf(':') + 1); };
  const layout = top('layout');
  if (!/^\d+$/.test(bare(layout ?? '')) || Number(bare(layout)) < 2) return 'workspace.yml has no layout 2 or higher';
  const priv = top('privacy');
  let feed;
  if (priv !== undefined) {
    const v = bare(priv);
    if (v === '') { // block style: the indented lines under it
      const at = lines.findIndex((x) => /^privacy\s*:/.test(x));
      for (const l of lines.slice(at + 1)) {
        if (/^\s*#/.test(l)) continue; // a comment line never ends the block (EGM S-S6: it hid a feed_fewzhun: false below it)
        if (l.trim() && !/^\s/.test(l)) break;
        const m = /^\s+feed_fewzhun\s*:(.*)$/.exec(l);
        if (m) feed = bare(m[1]);
      }
    } else if (/^\{.*\}$/.test(v)) {
      const m = /[{,]\s*feed_fewzhun\s*:\s*([^,}]*)/.exec(v);
      if (m) feed = bare(m[1]);
    } else return 'the privacy block in workspace.yml does not parse';
  }
  if (feed !== undefined && feed !== 'true') return `privacy.feed_fewzhun is ${feed || 'empty'}: the harvest runs only when it is absent or true`;
  return null;
}

// An item's key: the summary's id8 and date, and its own text (case, spacing, a leading Decision:/Finding:
// label and tags ignored), so it survives appends and edits to other items. ponytail: a reworded item is a
// new item (the gate still counts its top session once); upgrade to a fuzzy key if rewordings show up.
const keyText = (t) => t.toLowerCase().replace(/^(decision|finding|fix)\s*:\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim();
export const itemKey = (s, text) => `${s.id8}-${s.date}-${sha(keyText(text)).slice(0, 12)}`;

// One summary's candidate bullets: [{ section, text, rule, lasting }]. Top-level "- " lines only.
export function itemsOf(body) {
  const items = []; let section = null;
  for (const line of normalize(body).split('\n')) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h) { section = h[1]; continue; }
    if (!CANDIDATES.includes(section) || !line.startsWith('- ')) continue;
    let text = line.slice(2).trim();
    if (/^none$/i.test(text) || /^(closes|retracts)\s*:/i.test(text)) continue;
    const tagged = ['Decisions', 'Findings'].includes(section);
    const tags = tagged ? [...text.matchAll(TAG_RX)].map((m) => m[1].toLowerCase()) : [];
    if (tagged) text = text.replace(TAG_RX, ' ');
    text = text.replace(/\s+/g, ' ').trim();
    if (text) items.push({ section, text, rule: tags.includes('rule'), lasting: tags.includes('lasting') });
  }
  return items;
}

// Closed format-1 summaries, oldest first: [{ name, date, id8, source, top, items }]; .skipped = files with
// the summary name but not format: 1. A name in both folders counts once, from sessions/.
export function readSummaries(workspace) {
  const seen = new Map(); const skipped = [];
  for (const dir of [path.join(workspace, 'sessions'), path.join(workspace, 'sessions', 'archive')]) {
    let names = [];
    try { names = fs.readdirSync(dir).sort(); } catch { continue; }
    for (const name of names) {
      const m = FILE_RX.exec(name);
      if (!m || seen.has(name)) continue;
      let text;
      try { text = fs.readFileSync(path.join(dir, name), 'utf8'); } catch { continue; }
      const { fm, body } = parseNote(normalize(text));
      seen.set(name, null);
      if (String(fm.format ?? '').trim() !== '1') { skipped.push(name); continue; }
      if (String(fm.status ?? '').trim() !== 'closed') continue; // in-progress: a later run takes it
      const top = String(fm.top_session_id || fm.session_id || m[2]).trim(); // a side session counts as its top
      seen.set(name, { name, date: m[1], id8: m[2], source: `wsse:${m[2]}@${m[1]}`, top, items: itemsOf(body) });
    }
  }
  const out = [...seen.values()].filter(Boolean).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  out.skipped = skipped;
  return out;
}

// The gate's scorer over the engine: each lesson is a note in its own mirror folder, indexed once per run, and every
// search of the run goes to ONE engine session (S16: a CLI start per search took 1.7 s each, a session about 0.02 s).
// -> { add(key, text), reindex(), search(text) -> [{ key, semantic }], text(key), close() }.
export function engineScorer(cfg, opts = {}) {
  const c = { ...cfg, spokes: { ...cfg.spokes, [LESSONS]: { folders: [''], policy: 'log' } } };
  const dir = mirrorDir(c, LESSONS, opts);
  const file = (key) => path.join(dir, `${key}.md`);
  let session = null;
  return {
    add: (key, text) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file(key), `${text}\n`); },
    reindex: () => engineRun(c, LESSONS, ['reindex'], opts),
    search: async (text) => {
      session ??= engineSession(c, LESSONS, { ...opts, timeoutMs: 120000 });
      return (await session.search(text.replace(/^-+\s*/, '').slice(0, MAX_QUERY), { limit: 10 })).map((h) => ({ key: path.posix.basename(h.path, '.md'), semantic: h.scores?.semantic }));
    },
    text: (key) => { try { return fs.readFileSync(file(key), 'utf8').trim(); } catch { return ''; } },
    close: () => session?.close(),
  };
}

// A Haiku yes/no: are a and b the same lesson? A failed or unclear answer is never a yes (it is counted).
export async function sameLesson(a, b, claude = claudeRun) {
  const prompt = 'Two lessons written down after two different work sessions. Are they the same lesson: the same advice, rule or fact, '
    + 'possibly worded differently? Reply with only {"same": true} or {"same": false}.\n\n=== A ===\n' + a + '\n\n=== B ===\n' + b + '\n';
  const r = await claude(prompt, { model: 'haiku', timeoutMs: 120000 });
  const same = JSON.parse(String(r.text).trim().replace(/^```(?:json)?\s*|\s*```$/g, '')).same;
  if (typeof same !== 'boolean') throw new Error('the model answered something other than true or false');
  return same;
}

export const statusFile = (cfg, opts = {}) => path.join(workDir(cfg, opts), 'status', 'harvest.json');
const ledgerFile = (cfg, opts = {}) => path.join(workDir(cfg, opts), 'harvest', 'ledger.json');
export function readLedger(cfg, opts = {}) {
  try { const l = JSON.parse(fs.readFileSync(ledgerFile(cfg, opts), 'utf8')); return { v: 1, items: l.items || {}, lessons: l.lessons || {}, ...(l.scan ? { scan: l.scan } : {}) }; } catch { return { v: 1, items: {}, lessons: {} }; }
}

// The scan pass's ranking (FEWZHUN-107): items (newest first) -> the same items, strongest lesson first, and how
// many lessons are strong. A lesson's strength is the number of distinct top sessions it shows up in; a hand-marked
// item counts as 2. Equal strength keeps newest first. Only the order comes from here: the 2-session gate still
// decides what is drafted. shortcut: "the same lesson" here is shared words (3 or more, at least half of the
// shorter item), not the engine's meaning score, because the engine is one process per search and a history can
// hold thousands of items; a lesson reworded with no shared words ranks as new. Upgrade: score with one engine session.
// 0.2.4 premortem 7: two items of each strong lesson, from two different top sessions (what the gate needs), go
// ahead of everything else, so the cap is not spent on copies of the most repeated lesson.
// Joe 12.22.26: the cap counts lessons, not items (50 = 50 lessons). take: how many items, from the front, the scan
// reads: those of the first `cap` lessons, at most 2 * cap items. A hand-marked item is drafted on its own, so it
// counts as a lesson of its own (in lessons and dropped too). dropped: the strong lessons with no item among them.
export function rankByStrength(items, cap = Infinity) {
  const groups = [];
  const rows = items.map((it, i) => {
    const w = new Set(tokens(it.text));
    let g = groups.find((x) => { const k = [...w].filter((y) => x.words.has(y)).length; return k >= 3 && k / Math.min(w.size, x.words.size) >= 0.5; });
    if (!g) groups.push(g = { n: groups.length, words: w, tops: new Set(), took: new Set() });
    g.tops.add(it.top);
    return { it, i, g };
  });
  const strength = (r) => Math.max(r.g.tops.size, r.it.rule || r.it.lasting ? 2 : 1);
  rows.sort((a, b) => strength(b) - strength(a) || a.g.n - b.g.n || a.i - b.i);
  const head = []; const tail = [];
  for (const r of rows) {
    if (strength(r) >= 2 && r.g.took.size < 2 && !r.g.took.has(r.it.top)) { r.g.took.add(r.it.top); head.push(r); } else tail.push(r);
  }
  const batch = []; const rest = []; const units = new Set();
  const unitOf = (r) => (r.it.rule || r.it.lasting ? `item-${r.i}` : r.g.n);
  for (const r of [...head, ...tail]) {
    const unit = unitOf(r);
    if (batch.length < 2 * cap && (units.has(unit) || units.size < cap)) { units.add(unit); batch.push(r); } else rest.push(r);
  }
  const strong = new Set(rows.filter((r) => strength(r) >= 2).map(unitOf));
  return { items: [...batch, ...rest].map((r) => r.it), take: batch.length, lessons: strong.size, dropped: [...strong].filter((u) => !units.has(u)).length };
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

const titleOf = (text) => { const t = text.replace(/^(decision|finding|fix)\s*:\s*/i, ''); return t.length <= 80 ? t : `${t.slice(0, 80).replace(/\s+\S*$/, '')}...`; };

// One run. opts: { terms, today, scorer (default engineScorer), askModel, claude, env, home }. -> the status
// written to <work folder>/status/harvest.json: { ok, ts, last_run, created, blocked, denied, skipped, held,
// left, build, drafts, scan, reason }. scan: null, or on the scan pass { summaries, items, lessons, dropped }.
export async function harvestLocal(cfg, { terms = [], today, scorer, askModel = false, claude = claudeRun, ...opts } = {}) {
  const ts = new Date().toISOString();
  const res = { ok: true, ts, last_run: ts, created: 0, blocked: 0, denied: 0, skipped: 0, held: 0, left: 0, build: null, drafts: [], blocked_items: [], model_errors: 0, scan: null, reason: null };
  const finish = (extra = {}) => { const out = { ...res, ...extra }; writeFileAtomic(statusFile(cfg, opts), `${JSON.stringify(out, null, 1)}\n`); return out; };
  const spoke = cfg.harvest?.spoke;
  if (cfg.mode !== 'local') return { ...res, ok: false, reason: 'the local harvest is for a local install; a server runs py/harvest.py' };
  if (!spoke) return finish({ reason: 'no harvest spoke is set (harvest.spoke, an owner setting), so nothing was harvested' });
  if (!cfg.spokes[spoke]) return finish({ ok: false, reason: `harvest.spoke names "${spoke}", which is not a spoke here` });
  if (cfg.spokes[spoke].policy !== 'curated') return finish({ ok: false, reason: `harvest.spoke ${spoke} is a ${cfg.spokes[spoke].policy} spoke; the harvest needs a curated one, so nothing was created` });
  const why = fence(cfg.workspace);
  if (why) return finish({ reason: `${why}; nothing was harvested` });
  const unlock = lock(ledgerFile(cfg, opts));
  if (!unlock) return { ...res, ok: false, reason: 'another harvest is running here; nothing was done' };
  let sc = null;
  try {
    const led = readLedger(cfg, opts);
    const summaries = readSummaries(cfg.workspace);
    res.skipped = summaries.skipped.length;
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
    let fresh = []; let take = cap; // how many of fresh this run reads
    // Newest first (Joe 12.13.26): on a long history the per-run cap takes the most recent lessons; older ones come in on later runs.
    for (const s of [...summaries].reverse()) {
      if (s.date < from) continue;
      for (const it of s.items) { const key = itemKey(s, it.text); if (!led.items[key] && !fresh.some((f) => f.key === key)) fresh.push({ ...it, key, top: s.top, source: s.source, date: s.date }); }
    }
    if (scanRun) {
      const ranked = rankByStrength(fresh, cap);
      fresh = ranked.items; take = ranked.take;
      res.scan = { summaries: summaries.filter((s) => s.date >= from).length, items: fresh.length, lessons: ranked.lessons, dropped: ranked.dropped };
      led.scan = { at: ts, day, ...res.scan };
    }
    res.left = fresh.slice(take).filter((f) => f.date >= later).length; // what a later run will take
    // The gate then runs in date order, so a lesson's newest wording is the one drafted.
    const batch = fresh.slice(0, take).sort((a, b) => a.date.localeCompare(b.date));
    // A draft this harvest wrote before a crash (its harvest_key is in the vault): taken, not written again.
    const written = new Map();
    for (const rel of listNotes(cfg.vault, cfg.spokes[spoke].folders, opts)) {
      try { const fm = parseNote(fs.readFileSync(path.join(cfg.vault, rel), 'utf8')).fm; if (fm.harvest_key) written.set(String(fm.harvest_key), String(fm.id)); } catch { /* vanished */ }
    }
    // Those drafts rejoin the run even when newer summaries pushed them out of the newest-first window (review 12.13.26).
    for (const f of fresh.slice(take)) if (written.has(f.key)) { batch.push(f); if (f.date >= later) res.left--; }
    batch.sort((a, b) => a.date.localeCompare(b.date));
    // The gate, for the items without a hand mark: every new lesson is indexed first, so two summaries in one run match too.
    const gated = batch.filter((it) => !it.rule && !it.lasting);
    const floor = SAME_LESSON;
    sc = gated.length ? scorer || engineScorer(cfg, opts) : null;
    if (sc) { for (const it of gated) sc.add(it.key, it.text); await sc.reindex(); }
    const lessonOf = (key) => led.items[key]?.lesson;
    const propose = [];
    for (const it of gated) {
      const hits = (await sc.search(it.text)).filter((h) => h.key !== it.key && lessonOf(h.key) && typeof h.semantic === 'number');
      let lesson = hits.filter((h) => h.semantic >= floor).sort((a, b) => b.semantic - a.semantic).map((h) => lessonOf(h.key))[0];
      if (!lesson && askModel) {
        for (const h of hits.filter((x) => x.semantic >= NEAR && x.semantic < floor).sort((a, b) => b.semantic - a.semantic).slice(0, 3)) {
          let same = false;
          try { same = await sameLesson(it.text, sc.text ? sc.text(h.key) : '', claude); } catch { res.model_errors++; }
          if (same) { lesson = lessonOf(h.key); break; }
        }
      }
      if (!lesson) { lesson = `lesson-${it.key}`; led.lessons[lesson] = { tops: [], state: 'waiting' }; }
      const L = led.lessons[lesson];
      if (!L.tops.includes(it.top)) L.tops.push(it.top);
      led.items[it.key] = { state: 'seen', lesson, top: it.top, at: ts };
      if (L.state === 'waiting' && L.tops.length >= 2) { L.state = 'proposed'; propose.push(it); } // proposed once, never again
    }
    // Drafts: hand-marked items and the lessons the gate just proposed.
    const ids = [];
    for (const it of [...batch.filter((x) => x.rule || x.lasting), ...propose]) {
      const prev = led.items[it.key] || {};
      if (written.has(it.key)) { ids.push(written.get(it.key)); led.items[it.key] = { ...prev, state: 'drafted', id: written.get(it.key), at: ts }; continue; }
      // FEWZHUN-107: the summaries this lesson came from (every item the gate joined to it; a hand-marked item has
      // its own), oldest first, as sources and as wikilinks to the summary files. In frontmatter, not the body: a
      // summary's id can hold a 6+ digit run, which the note check blocks in a body.
      const from = [...new Set([...Object.keys(led.items).filter((k) => prev.lesson && led.items[k].lesson === prev.lesson), it.key].map((k) => KEY_RX.exec(k)).filter(Boolean).map((m) => `${m[2]}-${m[1]}`))].sort();
      const r = await writeDraft(cfg, { title: titleOf(it.text), body: it.text, type: it.rule ? 'rule' : TYPE[it.section], spoke, source: from.map((n) => `wsse:${n.slice(11)}@${n.slice(0, 10)}`),
        fields: { harvest_key: it.key, related: from.map((n) => `[[${n}]]`) } }, { terms, today, ...opts });
      if (r.ok && r.written) { ids.push(r.id); res.drafts.push(r.id); led.items[it.key] = { ...prev, state: 'drafted', id: r.id, at: ts }; continue; }
      const reason = r.refused || [...(r.threats || []), ...(r.problems || [])].join('; ') || 'not written';
      res.blocked_items.push({ key: it.key, reason });
      led.items[it.key] = { ...prev, state: 'blocked', reason, at: ts };
    }
    res.held = new Set(gated.map((it) => led.items[it.key].lesson).filter((l) => led.lessons[l].state === 'waiting')).size; // lessons waiting for a second top session
    res.created = res.drafts.length; res.blocked = res.blocked_items.length;
    // ONE approval for this run's plain drafts (a crashed run's drafts come back above, by key), never other drafts waiting in the spoke.
    const split = buildSplit(cfg, pending(cfg, opts).filter((d) => d.spoke === spoke && ids.includes(d.id)));
    if (split.build.length) {
      const what = res.scan ? `first harvest (${res.scan.summaries} session summaries read, the strongest lessons first)` : 'harvest of workspace-superengine session summaries';
      const item = openBuild(cfg, { spoke, plan: `${what}: ${split.build.length} note(s) on this one approval; ${split.asked.length} asked one by one`, notes: split.build }, opts);
      res.build = item.id;
    }
    res.asked = split.asked;
    writeFileAtomic(ledgerFile(cfg, opts), `${JSON.stringify(led, null, 1)}\n`);
    return finish();
  } catch (e) {
    return finish({ ok: false, reason: `${e.code === 'ENGINE_MISSING' ? `${e.message}: run fewzhun engine install` : e.message}; nothing was recorded as taken, so the next run tries again` });
  } finally { sc?.close?.(); unlock(); }
}
