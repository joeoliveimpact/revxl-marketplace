// terms.mjs: one controlled vocabulary per install. A term card is { id, term, aliases[], category,
// definition?, source? } (definition: one line on what it means; source: where it was defined);
// a note's tags are canonical term ids, and lines carry [term-id] labels so search hits them directly.
// Node 20+, standard library only.
import fs from 'node:fs';
import path from 'node:path';
import { blankPrivate, writeFileAtomic } from './notes.mjs';

export const TERM_ID_RX = /^[a-z0-9][a-z0-9_-]{0,59}$/;
export const TERMS_REL = '.claude/revxl/fewzhun-terms.json';

// The install's vocabulary file: config terms_file (relative paths sit in the workspace, local
// only), else <workspace>/.claude/revxl/fewzhun-terms.json (local) or <root>/terms.json (server).
export function termsPath(cfg) {
  if (typeof cfg.terms_file === 'string' && cfg.terms_file) return path.resolve(cfg.workspace || cfg.root || '.', cfg.terms_file);
  return cfg.mode === 'local' ? path.join(cfg.workspace, TERMS_REL) : path.join(cfg.root, 'terms.json');
}

// Every problem with a vocabulary; [] = OK. Ids are unique, and no word names two terms.
export function termProblems(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.terms)) return ['terms file must be an object with a "terms" list'];
  const out = []; const ids = new Set(); const words = new Map();
  data.terms.forEach((t, i) => {
    const at = `terms[${i}]`;
    if (!t || typeof t !== 'object') { out.push(`${at}: not an object`); return; }
    if (!TERM_ID_RX.test(String(t.id ?? ''))) out.push(`${at}: id must be lowercase letters, digits, - or _ (is '${t.id ?? ''}')`);
    else if (ids.has(t.id)) out.push(`${at}: duplicate id '${t.id}'`);
    ids.add(t.id);
    if (typeof t.term !== 'string' || !t.term.trim()) out.push(`${at}: term is missing`);
    if (t.aliases !== undefined && !(Array.isArray(t.aliases) && t.aliases.every((a) => typeof a === 'string'))) out.push(`${at}: aliases must be a list of words`);
    for (const k of ['category', 'definition', 'source']) if (t[k] !== undefined && typeof t[k] !== 'string') out.push(`${at}: ${k} must be text`);
    for (const w of [t.term, ...(Array.isArray(t.aliases) ? t.aliases : [])]) {
      const k = String(w ?? '').trim().toLowerCase();
      if (!k) continue;
      if (words.has(k) && words.get(k) !== t.id) out.push(`${at}: '${k}' already names term '${words.get(k)}'`);
      words.set(k, t.id);
    }
  });
  return out;
}

// A missing file is an empty vocabulary. A present but broken file is an error, never treated as
// empty (a later write would wipe it).
export function readTerms(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return { version: 1, terms: [] }; throw e; }
  let data;
  try { data = JSON.parse(text); } catch (e) { throw new Error(`${file}: not valid JSON (${e.message})`); }
  const bad = termProblems(data);
  if (bad.length) throw new Error(`${file}: ${bad.join('; ')}`);
  return data;
}

export function writeTerms(file, data) {
  const bad = termProblems(data);
  if (bad.length) throw new Error(`refusing to write ${file}: ${bad.join('; ')}`);
  writeFileAtomic(file, `${JSON.stringify({ version: 1, ...data }, null, 2)}\n`);
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordsOf = (t) => [t.term, ...(t.aliases || [])].map((w) => String(w).toLowerCase().trim()).filter(Boolean);

// Term ids whose term or an alias appears as a whole token (the desktop plugin's Unicode regex:
// substring matching over-fired on 28 of 30 real prompts). _ and - are part of a word, so "hook" never
// matches inside "hook_contrarian" or "hook-contrarian". Order follows the vocabulary.
export function termsIn(text, terms) {
  const low = String(text).toLowerCase();
  return terms.filter((t) => wordsOf(t).some((w) => new RegExp(`(^|[^\\p{L}\\p{N}_-])${esc(w)}($|[^\\p{L}\\p{N}_-])`, 'u').test(low))).map((t) => t.id);
}

// Canonical tags: each value (an id, term or alias, any case) maps to its term id; the rest are unknown.
export function canonicalTags(values, terms) {
  const by = new Map();
  for (const t of terms) for (const w of [t.id, ...wordsOf(t)]) by.set(String(w).toLowerCase(), t.id);
  const tags = []; const unknown = [];
  for (const v of values || []) {
    const id = by.get(String(v).trim().toLowerCase());
    if (id) { if (!tags.includes(id)) tags.push(id); } else if (String(v).trim()) unknown.push(String(v).trim());
  }
  return { tags, unknown };
}

// Auto-tag on approve: the note's existing tags (canonicalized; unknown ones are not term ids and are
// left out) plus the terms found as a whole token in its title and body, most often found first, until
// the note has MAX_TAGS (0.2.3 A2.b: a starting value, re-measured on the 99-note set). Existing tags are
// never dropped, so a note a person tagged past the cap keeps its tags and gets no new ones. note = parseNote(...).
export const MAX_TAGS = 8;
const countIn = (low, t) => wordsOf(t).reduce((n, w) => n + [...low.matchAll(new RegExp(`(?:^|[^\\p{L}\\p{N}_-])${esc(w)}(?=$|[^\\p{L}\\p{N}_-])`, 'gu'))].length, 0);
export function tagsFor(note, terms, max = MAX_TAGS) {
  const fm = note.fm || {};
  const have = Array.isArray(fm.tags) ? fm.tags : String(fm.tags ?? '').split(',');
  const { tags } = canonicalTags(have, terms);
  const text = `${blankPrivate(fm.title ?? '')}\n${blankPrivate(note.body ?? '')}`; // a tag is shown, so a term only a private part holds is none
  const low = text.toLowerCase();
  const byId = new Map(terms.map((t) => [t.id, t]));
  const found = termsIn(text, terms).filter((id) => !tags.includes(id)).map((id, i) => ({ id, i, n: countIn(low, byId.get(id)) }));
  for (const f of found.sort((a, b) => b.n - a.n || a.i - b.i)) { if (tags.length >= max) break; tags.push(f.id); }
  return tags;
}

// Adds [term-id] labels at the start of a line's text (after indentation, quote, list, heading or
// task markers). Labels stack with no space between them, [a][b] text (a spaced stack [a] [b] is read
// too). Idempotent: labels already there are kept and never doubled; nothing new = same line.
const LEAD_RX = /^(\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)?(?:\[[ xX]\]\s+)?)/;
const LABELS_RX = /^(?:\[[a-z0-9][a-z0-9_-]*\](?=\s|\[|$)\s*)+/; // "[x](url)" is a link, not a label
export function labelLine(line, termIds) {
  const s = String(line);
  const lead = LEAD_RX.exec(s)[1];
  const rest = s.slice(lead.length);
  if (!rest.trim()) return s;
  const labels = LABELS_RX.exec(rest)?.[0] || '';
  const have = [...labels.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);
  const add = [...new Set(termIds)].filter((id) => !have.includes(id));
  if (!add.length) return s;
  for (const id of add) if (!TERM_ID_RX.test(id)) throw new Error(`not a term id: '${id}'`);
  const text = rest.slice(labels.length);
  return `${lead}${[...have, ...add].map((id) => `[${id}]`).join('')} ${text}`;
}

// The term ids of the labels at the start of a line ([] when none).
export function lineLabels(line) {
  const rest = String(line).slice(LEAD_RX.exec(String(line))[1].length);
  return [...(LABELS_RX.exec(rest)?.[0] || '').matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);
}

// A v1 canon as term cards. canon = a list of ids (or { canon: [...] }); merges = { drift_merges,
// lexical_rollups, relation_folds } (each old id -> the id it folds into); definitions = { <id>:
// { definition, source } }; have = the vocabulary's cards now. term = the id with _ as spaces;
// aliases = the old ids that fold into it. A card or word that clashes with one already there is
// left out and listed. -> { terms: [new cards], skipped: [{ id, why }] }.
export function canonTerms(canon, { merges = {}, definitions = {}, have = [] } = {}) {
  const ids = Array.isArray(canon) ? canon : Array.isArray(canon?.canon) ? canon.canon : [];
  const taken = new Map(); // word or id -> term id
  for (const t of have) for (const w of [t.id, ...wordsOf(t)]) taken.set(String(w).toLowerCase(), t.id);
  const inCanon = new Set(ids);
  const aliasesOf = new Map();
  for (const k of ['drift_merges', 'lexical_rollups', 'relation_folds']) {
    for (const [from, to] of Object.entries(merges?.[k] || {})) if (inCanon.has(to) && from !== to) aliasesOf.set(to, [...(aliasesOf.get(to) || []), from]);
  }
  const terms = []; const skipped = [];
  for (const id of ids) {
    if (!TERM_ID_RX.test(String(id))) { skipped.push({ id, why: 'not a term id' }); continue; }
    if (taken.has(id)) { if (taken.get(id) !== id) skipped.push({ id, why: `already names term ${taken.get(id)}` }); continue; }
    const term = id.replace(/_/g, ' ');
    if (taken.has(term) && taken.get(term) !== id) { skipped.push({ id, why: `"${term}" already names term ${taken.get(term)}` }); continue; }
    taken.set(id, id); taken.set(term, id);
    const aliases = [];
    for (const a of aliasesOf.get(id) || []) {
      const k = String(a).toLowerCase();
      if (taken.has(k) || inCanon.has(a)) { skipped.push({ id: a, why: `alias of ${id} already names ${taken.get(k) || a}` }); continue; }
      taken.set(k, id); aliases.push(a);
    }
    const d = definitions?.[id] || {};
    terms.push({ id, term, aliases, ...(typeof d.definition === 'string' && d.definition.trim() ? { definition: d.definition.trim() } : {}),
      ...(typeof d.source === 'string' && d.source.trim() ? { source: d.source.trim() } : {}) });
  }
  return { terms, skipped };
}
