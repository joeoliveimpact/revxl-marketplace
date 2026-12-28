// search.mjs: the one search pipeline for the CLI and the server, ported from the desktop plugin's
// search.mjs and the server's brain-server.mjs:
//   engine hits -> per-spoke show rule -> recency rerank -> reader allow-list -> cited lines.
// Every hit is re-read from the vault and re-checked here, so a stale index never shows a note
// that has since become hidden. AGENTS.md / README.md are never notes; curated spokes never return
// a draft, a superseded note or a note with no status. Spokes merge by reciprocal rank (k=60),
// never by raw score. Several queries (a question and its rephrasings) are each asked on their own and
// merged per note (best meaning score, best engine score). Relevance floor: a hit with a meaning score (the engine's
// semantic cosine) is kept only when it shares a word stem with the question(s) (relatedWords) and is at or above
// cfg.search.floor or shares two of the question's words, so an unrelated question finds nothing; a hit
// with no meaning score (keyword or title only) needs the shared stem too, or, for a question of numbers
// only, one of its numbers as a whole word of the note; floor null turns every check off. A rule
// version the owner retired (a Reject of its text in force, listed by the rules run in
// <work>/status/retired.json) is not in force, so a curated
// spoke hides it like a draft. tags (canonical term ids): only notes whose frontmatter tags hold every
// one of them. With config search.walk on (off by default; measured 12.07.26, it missed its bars and stays
// off), a walk over the spoke's graph (core/walk.mjs) fills the last two places: search keeps 1 to
// limit-2, the walk's best two follow, re-checked like any hit; no graph leaves the answer exactly as it was. Node 20+, standard library only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { KEEP_OFFLINE, inFolders, isPrivateNote, isPrivatePath, isVisible, listNotes, normalize, notANote, noteDate, onlineOnly, placeholders, parseNote, recency, stripPrivate } from './notes.mjs';
import { engineSearch, engineSession, mirrorDir, readOnline, readOutList, workDir } from './engine.mjs';
import { TERM_ID_RX } from './terms.mjs';
import { graphFile, readGraph, walk } from './walk.mjs';
import { decisionIndex } from './approvals.mjs';

export const MAX_LIMIT = 20;
export const MAX_QUERY = 500;
export const MAX_QUERIES = 3; // the question + 2 rephrasings: each is its own engine call
// Re-calibrated 12.12.26 for per-rephrasing scoring on tests/fixtures/floor-set.json (references/shared-format.md "Search floor").
export const DEFAULT_FLOOR = 0.85;
const MAX_WINDOW = 4096;
const RRF_K = 60;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0); // code-unit order: the same on every OS and locale
export const tagsOf = (fm) => (Array.isArray(fm.tags) ? fm.tags : String(fm.tags ?? '').split(',')).map((x) => String(x).trim()).filter(Boolean);
// Written by the rules run (core/rules.mjs): { v, retired: [{ id, sha }] }.
export const retiredFile = (cfg, opts = {}) => path.join(workDir(cfg, opts), 'status', 'retired.json');
function readRetired(cfg, env) {
  try { return new Set(JSON.parse(fs.readFileSync(retiredFile(cfg, { env }), 'utf8')).retired.map((r) => `${r.id}\0${r.sha}`)); } catch { return new Set(); }
}

// ---------- tokens and cited lines (desktop util.mjs / search.mjs) ----------
export const STOP = new Set(('a an and are as at be but by for from has have how i if in into is it its of on or our so that the their them then there these they this to was we were what when where which who why will with you your do does did not no can could should would about after before than too very just also more most any all each').split(' '));
export function tokens(s) {
  return String(s || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 1 && !STOP.has(t) && !/^\d+$/.test(t));
}
// A query word and a note word share a stem when they share a base after taking off one inflection: -s
// (not after s), -es after s/x/z/ch/sh, -ies/-ied (back to y), -ed (not after e) or -ing, then putting back
// a dropped e or undoing a doubled last letter; a base keeps at least 3 letters (plan ~ plans, planned,
// planning; study ~ studies; rinse ~ rinsing; plan !~ plants, seed !~ see). viewer/view.mjs copies these
// three functions' source into the page, so they name only each other. Related forms (0.2.4 premortem 3): two bases also match when the
// shorter has 5+ letters and the longer starts with it, or the shorter has 6+ letters, ends in e or y and
// the longer starts with it less that letter (deliver ~ delivery, cancel ~ cancellation, clean ~ cleaner,
// reserve ~ reservation, allergy ~ allergic). A 4-letter word never joins this way, so plan !~ plants.
// sameStem alone decides whether two titles are one subject (draft.mjs sameSubject), where a wrong match
// replaces a note, so it stays this narrow (0.2.5, P2: "Store policy" and "Storage policy" are two subjects).
// ponytail: not a stemmer; every pair this joins the 0.2.3 4-letter prefix rule joined too, but unrelated
// words that begin alike still match (custom ~ customer, count ~ county, under ~ understand, police ~
// policy, news ~ new, evening ~ even). Upgrade path: a real stemmer, or a second, higher meaning bar
// measured on labelled questions.
export const bases = (w) => {
  const out = [w];
  const add = (r) => { if (r.length >= 3) out.push(r); };
  if (/ie[sd]$/.test(w)) add(w.slice(0, -3) + 'y');
  if (/(s|x|z|ch|sh)es$/.test(w)) add(w.slice(0, -2));
  if (/[^s]s$/.test(w)) add(w.slice(0, -1));
  const r = (/^(.*[^e])ed$/.exec(w) || /^(.+)ing$/.exec(w) || [])[1];
  if (r) { add(r); add(r + 'e'); if (/([^aeiou])\1$/.test(r)) add(r.slice(0, -1)); }
  return out;
};
export const sameStem = (a, b) => {
  const near = (p, q) => {
    const [s, l] = p.length <= q.length ? [p, q] : [q, p];
    return (s.length >= 5 && l.startsWith(s)) || (s.length >= 6 && /[ey]$/.test(s) && l.startsWith(s.slice(0, -1)));
  };
  const x = bases(a);
  return bases(b).some((q) => x.some((p) => p === q || near(p, q)));
};
// The match search and the viewer's search use (0.2.5, M1): sameStem, or the two words share a base once a
// common ending is taken off as well (pay ~ payment, store ~ storage, apply ~ application, plan ~ planner).
// The ending is swapped for -ing, so bases() puts back a dropped e and undoes a doubled letter. A base keeps 3
// letters (4 before -al; "us" for user, usage) and must be equal, never a prefix. LOOKALIKES are words that
// only look like a short word plus an ending (corn !~ corner, sign !~ signal): the ones where both words are
// everyday English, read off every pair the endings join in a 19,000-word list.
// ponytail: rarer look-alikes still match (poke ~ poker, sew ~ sewer; one more word in the list fixes one),
// other endings do not (bake !~ bakery, fit !~ fitness), and a note that answers only in synonyms ("noise" vs
// "squeal") is dropped. One wrong match rarely shows a note: its meaning score still has to reach the floor (a
// hit found by keyword alone has none).
export const relatedWords = (a, b) => {
  if (a.slice(0, 2) !== b.slice(0, 2)) return false; // no base changes a word's first two letters
  if (sameStem(a, b)) return true;
  const LOOKALIKES = /^(apply|comply|early|reply|supply|basement|comment|donation|cottage|damage|garage|manage|message|dental|general|portal|sandal|signal|banner|batter|better|bitter|bother|bunker|butter|career|cater|center|copper|corner|easter|flower|former|gutter|hammer|hunger|inner|ladder|letter|litter|liver|manner|master|matter|meter|mother|muster|number|offer|ponder|proper|ranger|rubber|shower|sober|solder|summer|super|supper|temper|tender|tower|wander)s?$/;
  const all = (w) => (LOOKALIKES.test(w) ? bases(w) : [...bases(w), ...bases(w
    .replace(/^(.{2,})(ications?|ily|iers?)$/, '$1ying')
    .replace(/^(.{3,}|us)(ments?|ings|ages?|ations?|atures?|ly|ers?)$/, '$1ing')
    .replace(/^(.{3,}[^e])als?$/, '$1ing'))]);
  const x = all(a);
  return all(b).some((q) => x.includes(q));
};
// The numbers of a text as whole words ("499", "20431"; "4.99" is "4" and "99").
export const numberWords = (s) => new Set(String(s || '').split(/[^\p{L}\p{N}]+/u).filter((t) => /^\d+$/.test(t)));
// How many spokes one local search asks at once: each spoke's engine process loads the embedding model, so
// all at once on a busy PC is slower than two at a time (premortem F12: 4 spokes ~2.8 s vs 1.5 s for one).
// The server's warm workers are asked all at once.
export const SPOKES_AT_ONCE = 2;
// Like Promise.allSettled(items.map(fn)), at most n at a time, results in the items' order.
export async function settleAll(items, fn, n) {
  const out = new Array(items.length); let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = { status: 'fulfilled', value: await fn(items[i]) }; } catch (e) { out[i] = { status: 'rejected', reason: e }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, n), items.length) }, worker));
  return out;
}
export function sharesStem(queryTokens, text) {
  const nt = tokens(text);
  return queryTokens.some((a) => nt.some((b) => relatedWords(a, b)));
}

// The lines that hold the most query words (at most 6, about 1000 characters, never a cut line),
// in file order, with their line numbers in the file. No line matches: the first line of the body.
export function citeLines(text, queryTokens, { maxLines = 6, charCap = 1000 } = {}) {
  const { body, bodyLine } = parseNote(text);
  const q = new Set(queryTokens);
  const lines = body.split(/\r?\n/).map((s, i) => ({ line: bodyLine + i, text: s.trim() })).filter((l) => l.text);
  let picked = lines.map((l) => ({ ...l, hits: new Set(tokens(l.text).filter((x) => q.has(x))).size }))
    .filter((l) => l.hits > 0).sort((a, b) => b.hits - a.hits || a.line - b.line).slice(0, maxLines);
  if (!picked.length) picked = lines.slice(0, 1);
  picked.sort((a, b) => a.line - b.line);
  const out = []; let used = 0;
  for (const l of picked) {
    if (used + l.text.length > charCap) continue;
    out.push({ line: l.line, text: l.text }); used += l.text.length + 1;
  }
  return out;
}

// ---------- who may see what ----------
// A reader sees the spokes its readers entry lists plus the spokes that name it in their own
// `readers`. No reader: every spoke in a local workspace; refused on a server.
export function allowedSpokes(cfg, reader) {
  const all = Object.keys(cfg.spokes || {});
  if (reader == null || reader === '') {
    if (cfg.mode === 'server') throw new Error('a reader is required on a server');
    return all;
  }
  const r = cfg.readers && Object.hasOwn(cfg.readers, reader) ? cfg.readers[reader] : null;
  return all.filter((s) => (r?.spokes || []).includes(s) || (cfg.spokes[s].readers || []).includes(reader));
}

// A vault-relative path that may name a note of this spoke, else null.
function safeRel(rel) {
  const r = String(rel ?? '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!r || r.includes('\0') || r.startsWith('/') || /^[A-Za-z]:/.test(r) || !/\.md$/i.test(r) || notANote(r)) return null;
  return r.split('/').some((s) => s === '..' || s === '' || s.startsWith('.')) ? null : r;
}

// ---------- the pipeline ----------
// engine(spoke, query, { limit, mode }) -> hits [{ path, score, ... }] (or a promise of them).
// Default: the pinned engine's CLI over the spoke's mirror. The server passes its long-lived workers.
// cloudOnly: listNotes' placeholder check (a test seam).
export function createSearch(cfg, { engine, today, env, cloudOnly } = {}) {
  const ask = engine || ((spoke, q, o) => engineSearch(cfg, spoke, q, { ...o, env })); // engine: the server's workers, or a test's fake
  const day = () => today || new Date().toISOString().slice(0, 10);
  const floor = cfg.search?.floor === undefined ? DEFAULT_FLOOR : cfg.search.floor; // null = no floor
  // A hit with a meaning score must share a word stem with the question(s) (bug 6) and either reach the
  // floor or share two of the question's words: the meaning score is one cosine for the whole question,
  // so a question about several things pulls every note below the floor, keyword matches included.
  // ponytail: two words is a count, not a measure; one topic word of a many-topic question still needs
  // the floor (the meaning score is each rephrasing's own best, merged below).
  // Every hit must share a word stem, keyword-only hits too: the engine's fuzzy title match can return a
  // note for a word in no note (FEWZHUN-102, "zzqxv7plorb"). tokens() drops numbers, so a keyword-only hit
  // also counts when one of the question's numbers (qd: "20431", "499") is a whole word of the note.
  const relevant = (h, n, qt, qd = []) => {
    if (floor === null) return true;
    const all = [n.title, parseNote(n.text).body, ...tagsOf(n.fm), ...[].concat(n.fm.aliases ?? [])].join(' ');
    const words = tokens(all);
    const shared = qt.filter((a) => words.some((b) => relatedWords(a, b))).length;
    if (typeof h.scores?.semantic !== 'number') return shared > 0 || (qd.length > 0 && qd.some((d) => numberWords(all).has(d)));
    return shared > 0 && (h.scores.semantic >= floor || shared >= 2);
  };
  let retired = new Set(); let approved = null; // read again at each search and read (approved: only when a vouched note is met)
  // Whether a note is online-only now. Only one the last reindex found so, with nothing of it on the disk, is worth asking
  // about: the check starts a program on Windows, so it is made once, for all of them (a small file here has no blocks either).
  let gone = null;
  const isAway = (rel, spoke, st) => {
    if (!(st.size > 0 && (cloudOnly || st.blocks === 0)) || !readOnline(cfg, spoke, { env }).includes(rel)) return false;
    gone ??= new Set((cloudOnly || placeholders)(cfg.vault, Object.keys(cfg.spokes).flatMap((s) => readOnline(cfg, s, { env })), env ? { env } : {}));
    return gone.has(rel);
  };

  // The note behind rel, if it is in this spoke, inside the vault (symlinks resolved) and shown.
  function load(rel, spoke) {
    const sp = cfg.spokes[spoke];
    const r = safeRel(rel);
    if (!r || !inFolders(r, sp.folders) || isPrivatePath(r)) return null;
    // A file an import left out of this spoke (engine.mjs readOutList). ponytail: read per hit; cache per search if lists grow.
    if (Object.hasOwn(readOutList(cfg, spoke, { env }), r)) return null;
    let real; let root;
    try { real = fs.realpathSync(path.join(cfg.vault, r)); root = fs.realpathSync(cfg.vault); } catch { return null; }
    if (!real.startsWith(root + path.sep)) return null;
    let raw; let away = false;
    try {
      const st = fs.statSync(real);
      if (!st.isFile()) return null;
      // Online-only: its last copy is read and said to be one; the file is never opened.
      away = isAway(r, spoke, st);
      raw = fs.readFileSync(away ? path.join(mirrorDir(cfg, spoke, { env }), r) : real, 'utf8');
    } catch { return null; }
    const text = stripPrivate(raw);
    const note = parseNote(text);
    // pii / private / sensitive in frontmatter: the flags the import skips, hidden here too.
    const own = parseNote(raw).fm; // its header as written: a private part must hide no status, flag or vouched_by from this check
    if ([note.fm, own].some((f) => !isVisible(f, sp.policy) || isPrivateNote(f))) return null;
    const fm = note.fm;
    const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    if (sp.policy === 'curated' && retired.size && retired.has(`${str(fm.id)}\0${crypto.createHash('sha256').update(normalize(raw)).digest('hex')}`)) return null;
    // A vouched import (vouched_by, written by the importer) counts once a person approves the vouch: some
    // version of the note has an approval in force. Rejected or still waiting: hidden.
    if (str(own.vouched_by) && !(approved ??= new Set([...decisionIndex(cfg, { env }).values()].filter((d) => d.decision === 'approve').map((d) => d.id))).has(str(fm.id))) return null;
    return { rel: r, text, fm, id: str(fm.id) || path.posix.basename(r).replace(/\.md$/i, ''), title: str(fm.title), type: str(fm.type), status: str(fm.status), ...(away ? { last_copy: true } : {}) };
  }

  // One spoke: engine hits -> shown notes -> faded score -> best first (ties: path order).
  // Filters can eat the engine's window, so a short answer from a full window asks again 4x wider.
  // Each rephrasing is asked on its own and the lists merge per note: the highest meaning score and the
  // highest engine score across them, so the answer never depends on the order of the rephrasings (the
  // engine's own multi-query RRF keeps only the last query's meaning score). Locally one engine process
  // answers every rephrasing and retry of this spoke's search, then is closed.
  async function searchSpoke(spoke, qs, limit, mode, qt, tags = [], qd = []) {
    const sess = engine ? null : engineSession(cfg, spoke, { env });
    const one = (q, o) => (sess ? sess.search(q, o) : ask(spoke, q, o));
    try { return await searchSpokeWith(one, spoke, qs, limit, mode, qt, tags, qd); } finally { sess?.close(); }
  }
  async function merged(one, qs, want, mode) {
    const lists = [];
    for (const q of qs) lists.push(await one(q, { limit: want, mode })); // one at a time: one process answers them
    const by = new Map(); let full = false;
    for (const raw of lists) {
      if (!Array.isArray(raw)) throw new Error('engine returned something that is not a hit list');
      if ((raw.engineCount ?? raw.length) >= want) full = true;
      for (const h of raw) {
        if (!h || typeof h.path !== 'string') continue;
        const score = typeof h.score === 'number' && Number.isFinite(h.score) ? h.score : 0;
        const sem = typeof h.scores?.semantic === 'number' ? h.scores.semantic : null;
        const cur = by.get(h.path);
        if (!cur) { by.set(h.path, { ...h, score, scores: { ...h.scores, semantic: sem } }); continue; }
        cur.score = Math.max(cur.score, score);
        if (sem !== null) cur.scores.semantic = cur.scores.semantic === null ? sem : Math.max(cur.scores.semantic, sem);
        if (!cur.title && h.title) cur.title = h.title;
      }
    }
    const raw = [...by.values()].sort((a, b) => cmp(a.path, b.path));
    raw.full = full;
    return raw;
  }
  async function searchSpokeWith(one, spoke, qs, limit, mode, qt, tags, qd) {
    let want = Math.max(limit * 4, 24);
    for (;;) {
      const raw = await merged(one, qs, want, mode);
      const seen = new Set(); const out = [];
      for (const h of raw) {
        if (!h || typeof h.path !== 'string') continue;
        const n = load(h.path, spoke);
        if (!n || seen.has(n.rel) || (tags.length && !tags.every((t) => tagsOf(n.fm).includes(t)))) continue;
        if (!relevant(h, n, qt, qd)) continue;
        seen.add(n.rel);
        const score = typeof h.score === 'number' && Number.isFinite(h.score) ? h.score : 0;
        out.push(hitOf(spoke, n, score, h.title, qt));
      }
      if (out.length >= limit || !raw.full || want >= MAX_WINDOW) {
        return out.sort((a, b) => b.final_score - a.final_score || cmp(a.path, b.path)).slice(0, limit);
      }
      want = Math.min(want * 4, MAX_WINDOW);
    }
  }

  // A shown note as a hit (faded score, cited lines).
  function hitOf(spoke, n, score, engineTitle, qt) {
    const sp = cfg.spokes[spoke];
    const rc = recency(n.fm, { spokeDecay: sp.decay, spokePolicy: sp.policy, today: day() });
    return { spoke, id: n.id, path: n.rel, title: n.title || (typeof engineTitle === 'string' && engineTitle) || n.id, type: n.type, status: n.status,
      date: noteDate(n.fm), score, weight: rc.weight, final_score: score * rc.weight, stale: rc.stale, lines: citeLines(n.text, qt), ...(n.last_copy ? { last_copy: true } : {}) };
  }

  // The walk's notes for these hits, best first, each re-checked through load() (and the tags):
  // { found: [hit], why: { spoke: reason } }; a spoke with no graph adds nothing.
  function walked(hits, want, qt, tags) {
    const found = []; const why = {};
    for (const spoke of want) {
      const w = walk(readGraph(graphFile(cfg, spoke)), hits.filter((h) => h.spoke === spoke).map((h) => h.path));
      if (w.reason === 'no_graph') continue;
      why[spoke] = w.reason;
      for (const p of w.paths) {
        const n = load(p.path, spoke);
        if (n && !(tags.length && !tags.every((t) => tagsOf(n.fm).includes(t)))) found.push({ ...hitOf(spoke, n, 0, null, qt), walk: { score: p.score, depth: p.depth } });
      }
    }
    found.sort((a, b) => b.walk.score - a.walk.score || a.walk.depth - b.walk.depth || cmp(a.path, b.path));
    return { found, why };
  }

  // query: one string, or a list of up to MAX_QUERIES (the question and its rephrasings). tags: term ids.
  // -> { ok, hits, spokes, failed?, walk?, text } or { ok: false, code: 'bad_query'|'not_allowed', error, allowed }.
  async function search(query, { spokes, reader, limit = 6, mode = 'hybrid', tags = [] } = {}) {
    const qs = [...new Set((Array.isArray(query) ? query : [query]).map((x) => String(x ?? '').trim()))];
    const bad = qs.length > MAX_QUERIES ? `at most ${MAX_QUERIES} queries at once` : qs.map((q) => (!q ? 'a query is required' : q.length > MAX_QUERY ? `the query is longer than ${MAX_QUERY} characters`
      : q.startsWith('-') ? 'a query may not start with "-"' : null)).find(Boolean);
    if (bad) return { ok: false, code: 'bad_query', error: bad };
    const badTag = (Array.isArray(tags) ? tags : [tags]).find((t) => !TERM_ID_RX.test(String(t)));
    if (badTag !== undefined) return { ok: false, code: 'bad_query', error: `not a term id: '${badTag}' (tags are canonical term ids: lowercase letters, digits, - and _)` };
    tags = (Array.isArray(tags) ? tags : [tags]).map(String);
    let allowed;
    try { allowed = allowedSpokes(cfg, reader); } catch (e) { return { ok: false, code: 'not_allowed', error: e.message, allowed: [] }; }
    const want = Array.isArray(spokes) && spokes.length ? spokes.map(String) : allowed;
    const denied = want.find((s) => !allowed.includes(s));
    if (denied || !want.length) return { ok: false, code: 'not_allowed', error: `spoke not allowed: ${denied || '(none allowed)'}`, allowed };
    const n = Math.min(Math.max(1, Math.floor(Number(limit)) || 6), MAX_LIMIT);
    retired = readRetired(cfg, env); approved = null;
    const qt = [...new Set(qs.flatMap(tokens))];
    const qd = qt.length ? [] : [...new Set(qs.flatMap((q) => [...numberWords(q)]))]; // a question of numbers only
    const settled = await settleAll(want, (s) => searchSpoke(s, qs, n, mode, qt, tags, qd), engine ? want.length : SPOKES_AT_ONCE);
    const failed = {};
    settled.forEach((r, i) => { if (r.status === 'rejected') failed[want[i]] = r.reason?.message || String(r.reason); });
    // Reciprocal rank fusion; ties go to request order, then path. A note two spokes share shows once.
    const all = [];
    settled.forEach((r, si) => (r.status === 'fulfilled' ? r.value : []).forEach((h, i) => all.push({ h, rrf: 1 / (RRF_K + i + 1), si })));
    all.sort((a, b) => b.rrf - a.rrf || a.si - b.si || cmp(a.h.path, b.h.path));
    const seen = new Set(); let hits = [];
    for (const { h } of all) { if (hits.length < n && !seen.has(h.path)) { seen.add(h.path); hits.push(h); } }
    let walkWhy = null;
    if (cfg.search?.walk === true && n > 2 && hits.length) {
      const w = walked(hits, want.filter((s) => !failed[s]), qt, tags);
      if (Object.keys(w.why).length) walkWhy = w.why;
      const extra = w.found.filter((h) => !seen.has(h.path)).slice(0, 2);
      if (extra.length) hits = [...hits.slice(0, n - 2), ...extra, ...hits.slice(n - 2)].slice(0, n);
    }
    const res = { ok: Object.keys(failed).length < want.length, hits, spokes: want, ...(walkWhy ? { walk: walkWhy } : {}), text: render(hits) };
    // Notes this search could not see. With hits: as the last reindex found them; with none it is looked up now, because
    // "nothing in the brain" would be wrong (0.2.5 review: a new computer whose notes OneDrive had not brought yet).
    const unseen = engine || cfg.mode !== 'local' ? [] : (hits.length ? [...new Set(want.flatMap((s) => readOnline(cfg, s, { env })))] : listNotes(cfg.vault, [...new Set(want.flatMap((s) => cfg.spokes[s].folders))], { ...(cloudOnly ? { cloudOnly } : {}), ...(env ? { env } : {}) }).cloudOnly)
      .filter((rel) => !isPrivatePath(rel) && !want.some((s) => fs.existsSync(path.join(mirrorDir(cfg, s, { env }), rel))));
    if (unseen.length) {
      res.cloud_only = unseen.length;
      res.text = hits.length ? `${res.text}\n\n(${onlineOnly(unseen)}, so they were not searched)`
        : `No note this computer can read matches that, but ${onlineOnly(unseen)}, so they were not searched and the answer may be in them. ${KEEP_OFFLINE}.`;
    }
    return Object.keys(failed).length ? { ...res, failed } : res;
  }

  // One note by its vault-relative path, if a spoke this reader may see shows it. Missing and not
  // allowed get the same answer, so a hidden note's existence never leaks.
  function read(rel, { reader, spoke } = {}) {
    let allowed = [];
    try { allowed = allowedSpokes(cfg, reader); } catch { /* no reader on a server: nothing */ }
    retired = readRetired(cfg, env); approved = null;
    for (const s of spoke ? allowed.filter((x) => x === spoke) : allowed) {
      const n = load(rel, s);
      if (n) return { ok: true, spoke: s, id: n.id, path: n.rel, title: n.title || n.id, type: n.type, status: n.status, date: noteDate(n.fm), text: n.text, ...(n.last_copy ? { last_copy: true } : {}) };
    }
    return { ok: false, error: 'no such note' };
  }

  return { search, read };
}

export const render = (hits) => (hits.length
  ? hits.map((h) => [`[${h.id}] ${h.title} (${h.spoke}: ${h.path})${h.last_copy ? ' [the last copy on this computer; the note itself is online-only and may have changed]' : ''}`, ...h.lines.map((l) => `  L${l.line} ${l.text}`)].join('\n')).join('\n\n')
  : 'Nothing in the brain matches that.');
