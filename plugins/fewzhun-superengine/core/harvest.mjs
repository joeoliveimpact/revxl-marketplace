// harvest.mjs: the local harvest (FEWZHUN-96, WSSE contract item 6). Reads workspace-superengine's session
// summaries (<workspace>/sessions/ and sessions/archive/, the shape in references/shared-format.md "WSSE
// contract") from disk itself, so no summary text ever rides in a command. Candidates: the Decisions,
// Findings, Fixes and Troubleshooting bullets. The 2-session gate: a lesson is drafted only once it shows up
// in 2 or more distinct top sessions, "the same lesson" being a meaning score (scores.semantic) at or above
// SAME_LESSON against the lessons seen before (and, with askModel, a Haiku yes/no for a near miss); an
// item tagged [rule] or [lasting] skips the gate. One run's plain drafts go on ONE build owner item (rules
// and flagged notes are asked one by one, core/draft.mjs buildSplit); nothing is decided here and nothing is
// asked in a chat. A ledger in the work folder remembers every item it took, so a rerun creates nothing.
// The server's py/harvest.py (model-drafted notes from its own sources) is unchanged. Node 20+, standard library only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { engineRun, engineSearch, mirrorDir, workDir } from './engine.mjs';
import { listNotes, normalize, parseNote, writeFileAtomic } from './notes.mjs';
import { pending } from './approvals.mjs';
import { buildSplit, openBuild, writeDraft } from './draft.mjs';
import { claudeRun } from './claude.mjs';
import { MAX_QUERY } from './search.mjs';

export const CANDIDATES = ['Decisions', 'Findings', 'Fixes', 'Troubleshooting'];
const TYPE = { Decisions: 'decision', Findings: 'lesson', Fixes: 'lesson', Troubleshooting: 'lesson' };
export const MAX_ITEMS = 50;  // new items per run (harvest.max_items); the rest wait for the next run
// Two lessons are the same at this meaning score or above. Its own number, not the search floor (premortem F9: the
// floor is set for a question against a note, with rephrasings; this compares one lesson with another). 0.82, the
// floor it was built on, until it is measured on labelled lesson pairs.
export const SAME_LESSON = 0.82;
export const NEAR = 0.6;      // with askModel, a hit from here up to SAME_LESSON is asked about
const FILE_RX = /^(\d{4}-\d{2}-\d{2})-([A-Za-z0-9]{8})\.md$/;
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

// The gate's scorer over the engine: each lesson is a note in its own mirror folder, indexed once per run.
// -> { add(key, text), reindex(), search(text) -> [{ key, semantic }], text(key) }.
export function engineScorer(cfg, opts = {}) {
  const c = { ...cfg, spokes: { ...cfg.spokes, [LESSONS]: { folders: [''], policy: 'log' } } };
  const dir = mirrorDir(c, LESSONS, opts);
  const file = (key) => path.join(dir, `${key}.md`);
  return {
    add: (key, text) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file(key), `${text}\n`); },
    reindex: () => engineRun(c, LESSONS, ['reindex'], opts),
    search: (text) => engineSearch(c, LESSONS, text.replace(/^-+\s*/, '').slice(0, MAX_QUERY), { limit: 10, ...opts })
      .map((h) => ({ key: path.posix.basename(h.path, '.md'), semantic: h.scores?.semantic })),
    text: (key) => { try { return fs.readFileSync(file(key), 'utf8').trim(); } catch { return ''; } },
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
  try { const l = JSON.parse(fs.readFileSync(ledgerFile(cfg, opts), 'utf8')); return { v: 1, items: l.items || {}, lessons: l.lessons || {} }; } catch { return { v: 1, items: {}, lessons: {} }; }
}

// ponytail: one lock file, stale after an hour (a crashed run); a second run meanwhile stops with a reason.
function lock(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const l = `${file}.lock`;
  try { if (Date.now() - fs.statSync(l).mtimeMs > 3600000) fs.rmSync(l, { force: true }); } catch { /* no lock */ }
  try { fs.closeSync(fs.openSync(l, 'wx')); } catch { return null; }
  return () => fs.rmSync(l, { force: true });
}

const titleOf = (text) => { const t = text.replace(/^(decision|finding|fix)\s*:\s*/i, ''); return t.length <= 80 ? t : `${t.slice(0, 80).replace(/\s+\S*$/, '')}...`; };

// One run. opts: { terms, today, scorer (default engineScorer), askModel, claude, env, home }. -> the status
// written to <work folder>/status/harvest.json: { ok, ts, last_run, created, blocked, denied, skipped, held,
// left, build, drafts, reason }.
export async function harvestLocal(cfg, { terms = [], today, scorer, askModel = false, claude = claudeRun, ...opts } = {}) {
  const ts = new Date().toISOString();
  const res = { ok: true, ts, last_run: ts, created: 0, blocked: 0, denied: 0, skipped: 0, held: 0, left: 0, build: null, drafts: [], blocked_items: [], model_errors: 0, reason: null };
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
  try {
    const led = readLedger(cfg, opts);
    const summaries = readSummaries(cfg.workspace);
    res.skipped = summaries.skipped.length;
    // harvest.cutoff is a day, YYYY-MM-DD, compared with the summaries' file dates; anything else stops the run
    // with a reason (EGM S-S7: "12.01.26" compared as text skipped nothing).
    const cutoff = cfg.harvest.cutoff == null ? '' : cfg.harvest.cutoff;
    if (cutoff !== '' && !(typeof cutoff === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cutoff))) return finish({ ok: false, reason: `harvest.cutoff must be a day written YYYY-MM-DD (it is ${JSON.stringify(cutoff)}); nothing was harvested` });
    const cap = Number.isInteger(cfg.harvest.max_items) && cfg.harvest.max_items > 0 ? cfg.harvest.max_items : MAX_ITEMS;
    const fresh = [];
    // Newest first (Joe 12.13.26): on a long history the per-run cap takes the most recent lessons; older ones come in on later runs.
    for (const s of [...summaries].reverse()) {
      if (s.date < cutoff) continue;
      for (const it of s.items) { const key = itemKey(s, it.text); if (!led.items[key] && !fresh.some((f) => f.key === key)) fresh.push({ ...it, key, top: s.top, source: s.source, date: s.date }); }
    }
    res.left = Math.max(0, fresh.length - cap);
    // The gate then runs in date order, so a lesson's newest wording is the one drafted.
    const batch = fresh.slice(0, cap).sort((a, b) => a.date.localeCompare(b.date));
    // A draft this harvest wrote before a crash (its harvest_key is in the vault): taken, not written again.
    const written = new Map();
    for (const rel of listNotes(cfg.vault, cfg.spokes[spoke].folders, opts)) {
      try { const fm = parseNote(fs.readFileSync(path.join(cfg.vault, rel), 'utf8')).fm; if (fm.harvest_key) written.set(String(fm.harvest_key), String(fm.id)); } catch { /* vanished */ }
    }
    // Those drafts rejoin the run even when newer summaries pushed them out of the newest-first window (review 12.13.26).
    for (const f of fresh.slice(cap)) if (written.has(f.key)) { batch.push(f); res.left--; }
    batch.sort((a, b) => a.date.localeCompare(b.date));
    // The gate, for the items without a hand mark: every new lesson is indexed first, so two summaries in one run match too.
    const gated = batch.filter((it) => !it.rule && !it.lasting);
    const floor = SAME_LESSON;
    const sc = gated.length ? scorer || engineScorer(cfg, opts) : null;
    if (sc) { for (const it of gated) sc.add(it.key, it.text); sc.reindex(); }
    const lessonOf = (key) => led.items[key]?.lesson;
    const propose = [];
    for (const it of gated) {
      const hits = sc.search(it.text).filter((h) => h.key !== it.key && lessonOf(h.key) && typeof h.semantic === 'number');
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
      const r = await writeDraft(cfg, { title: titleOf(it.text), body: it.text, type: it.rule ? 'rule' : TYPE[it.section], spoke, source: it.source, fields: { harvest_key: it.key } }, { terms, today, ...opts });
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
      const item = openBuild(cfg, { spoke, plan: `harvest of workspace-superengine session summaries: ${split.build.length} note(s) on this one approval; ${split.asked.length} asked one by one`, notes: split.build }, opts);
      res.build = item.id;
    }
    res.asked = split.asked;
    writeFileAtomic(ledgerFile(cfg, opts), `${JSON.stringify(led, null, 1)}\n`);
    return finish();
  } catch (e) {
    return finish({ ok: false, reason: `${e.code === 'ENGINE_MISSING' ? `${e.message}: run fewzhun engine install` : e.message}; nothing was recorded as taken, so the next run tries again` });
  } finally { unlock(); }
}
