// schema.mjs: note types (a per-install list), the default folder per type, and the note check
// ported from the server's py/notecheck.py `check`. Node 20+, standard library only.
import { BODY_RULES, CONTACT_RULES, DIGITS_RULE, PHONE_LOCAL, PHONE_RUN, PHONE_SEVEN, STREET, STREET_WIDE, mask, withoutContacts } from './scan.mjs';
import { LEAVES_HEADER, STATUSES, privateLeavesHeader } from './notes.mjs';

// The union of the server's and the desktop plugin's lists. An install overrides it with config `types`.
export const DEFAULT_TYPES = ['rule', 'fact', 'process', 'system', 'decision', 'lesson', 'daily', 'person', 'summary', 'note', 'tip'];
// The server's 10-Rules ... 90-Daily layout, extended for the other types.
export const DEFAULT_FOLDERS = {
  rule: '10-Rules', fact: '20-Facts', process: '30-Processes', system: '40-Systems', decision: '50-Decisions',
  lesson: '60-Lessons', tip: '70-Tips', person: '75-People', summary: '80-Summaries', note: '85-Notes', daily: '90-Daily',
};
// Types whose notes belong in a log spoke (shown unless draft, conflict or superseded). Every other
// type belongs in a curated spoke (shown only when approved: status active).
export const LOG_TYPES = ['daily', 'summary'];

// A content spoke (spoke setting `profile: "content"`) holds notes that distill outside sources (a
// video, podcast, post or article): type distill (condensed into the sections below) or source (a raw
// capture). Both are curated types, never summary; an install with a content spoke has them too.
export const PROFILES = ['content'];
export const CONTENT_TYPES = ['distill', 'source'];
// What an ordinary spoke's notes are for (spoke setting `use`, the owner's answer; 0.2.5 D8): internal keeps people's
// names, phone numbers and emails; reference holds no personal information. Absent: never asked, customers' names stay out.
export const USES = ['internal', 'reference'];
export const keepsContacts = (sp) => sp?.use === 'internal';
// What checkNote and mask do with contact details in this spoke's notes.
export const noteRules = (sp) => ({ contacts: keepsContacts(sp), personal: sp?.use === 'reference' });
export const CONTENT_SECTIONS = ['Hook', 'Subject', 'Claims', 'Tactics', 'Steps', 'Numbers & benchmarks', 'Examples', 'Relations'];
// Inline [term-id] labels go only on lines under these sections in a content spoke (spoke setting
// label.sections changes the list for any spoke). Headings and these blocks are never labelled.
export const CONTENT_LABEL_SECTIONS = ['Claims', 'Numbers & benchmarks', 'Tactics', 'Steps'];
export const NO_LABEL_SECTIONS = ['Relations', 'Coined ids'];
export const NUMBERS_SECTION = 'Numbers & benchmarks';
// A level 1 or 2 heading's text, else null. A combined heading ("Tactics / Steps") is in a section list
// when any of its parts is.
export const sectionName = (line) => /^#{1,2}[ \t]+(.+?)[ \t#]*$/.exec(String(line).replace(/\r$/, ''))?.[1] ?? null;
export const inSections = (name, list) => name != null && String(name).split(/\s*\/\s*/).some((p) => (list || []).some((x) => String(x).toLowerCase() === p.toLowerCase()));
// The sections a spoke labels, or null (every line but headings and the NO_LABEL_SECTIONS blocks).
export const labelSections = (sp = {}) => (Array.isArray(sp?.label?.sections) ? sp.label.sections : sp?.profile === 'content' ? CONTENT_LABEL_SECTIONS : null);

export const typesOf = (cfg = {}) => {
  const base = Array.isArray(cfg.types) && cfg.types.length ? cfg.types : DEFAULT_TYPES;
  return Object.values(cfg.spokes || {}).some((s) => s?.profile === 'content') ? [...new Set([...base, ...CONTENT_TYPES])] : base;
};
// harvest.schema.folders (the server's existing setting) wins over the defaults.
export const folderFor = (type, cfg = {}) => cfg.harvest?.schema?.folders?.[type] ?? DEFAULT_FOLDERS[type] ?? null;

// ---------- the note check (notecheck.py) ----------
export const REQUIRED = ['title', 'id', 'aliases', 'type', 'status', 'sot_policy', 'applies_to', 'sources',
  'source_date', 'last_verified', 'confidence', 'tags'];
export const SOT = ['strict', 'blended', 'decay'];
export const ID_RX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Source refs: <kind>:<id>@<date>. kinds null = any lowercase kind (promote reads older stagings).
export function refRx(kinds = null) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const k = kinds ? kinds.map(esc).join('|') : '[a-z][a-z0-9-]*';
  return new RegExp(String.raw`\b(?:${k}):[^\s,\])]+@[^\s,\])]+`, 'g');
}
const fullmatch = (rx, s) => new RegExp(`^(?:${rx.source})$`).test(s);

// notecheck's flat reader: values stay raw strings (quotes kept); list lines join with spaces.
export function splitNote(text) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(String(text).replace(/\r\n/g, '\n'));
  if (!m) return [null, text];
  const fm = {}; let key = null;
  for (const line of m[1].split('\n')) {
    const k = /^([A-Za-z_]+):\s*(.*)$/.exec(line);
    if (k) { key = k[1]; fm[key] = k[2].trim(); } else if (key && line.trim().startsWith('- ')) fm[key] = `${fm[key]} ${line.trim().slice(2)}`.trim();
  }
  return [fm, m[2]];
}
const stripQ = (s) => s.replace(/^['"]+|['"]+$/g, '');
export function listItems(v) {
  const s = String(v).trim().replace(/^[[\]]+|[[\]]+$/g, '');
  return s.split(/,\s*|\s+(?=\S+:\S+@)/).filter((x) => x.trim()).map((x) => stripQ(x.trim()));
}
const pyRepr = (v) => (v === undefined ? 'None' : `'${v}'`);

// Emails, phone numbers and street addresses anywhere in a note, every frontmatter field included (its id, sources and whatever an import
// kept), as "<where>: <rule>: ...<what>...". Fields Fewzhun fills with codes are not read for a bare run of digits.
const CODES = ['id', 'sources', 'harvest_key', 'related', 'supersedes', 'superseded_by'];
const RUN = new RegExp(PHONE_RUN.source); // without the g flag, which would remember its place
// In a numbers section a long figure is allowed, so there ten digits are a phone number only right after a word that says so.
const RUN_SAID = new RegExp(String.raw`(?<=\b(?:call|phone|tel|telephone|cell|mobile|text|ring|fax|dial|whatsapp|contact)\b[^\d\n$\u20ac\u00a3]{0,25})(?:${PHONE_RUN.source})`, 'i');
const EMAIL = /[\w.+-]+@(?:[\w-]+\.)+[A-Za-z]{2,}/; // letters after the last dot, so a source ref ("notes@12.24.26") is none
export function contactsIn(note) {
  const t = String(note).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(t);
  const out = []; let section = null; let key = 'frontmatter';
  const look = (where, line, run) => { for (const [rname, rx] of [['email', EMAIL], ...BODY_RULES.filter(([r]) => r === 'phone'), ['phone', PHONE_LOCAL], ['phone', PHONE_SEVEN], ['street address', STREET], ['street address', STREET_WIDE], ...(run ? [['phone', run]] : [])]) { const mm = rx.exec(line); if (mm) { out.push(`${where}: ${rname}: ...${mask(mm[0], { personal: true }).slice(0, 30)}...`); return; } } };
  for (const line of (m ? m[1] : '').split('\n')) { key = /^([^\s:][^:]*):/.exec(line)?.[1] ?? key; look(key, line, CODES.includes(key) ? null : RUN); }
  (m ? m[2] : t).split('\n').forEach((line, i) => { section = sectionName(line) ?? section; look(`body:${i + 1}`, line, inSections(section, [NUMBERS_SECTION]) ? RUN_SAID : RUN); });
  return out;
}

// Every reason the note fails; [] = OK. name = the id the file is saved under. refs = refRx(...).
// schema = { types, applies_to } (the server's harvest.schema). contacts: true lets emails and phone numbers through,
// and nothing else (a note of an internal-use spoke). personal: true looks for them in every field too (a reference guide:
// contactsIn). Both come from noteRules(spoke).
export function checkNote(note, name, { refs = refRx(), status = 'draft', schema = null, contacts = false, personal = false } = {}) {
  const [fm, body] = splitNote(note);
  if (fm === null) return ['frontmatter: missing or malformed'];
  const fails = REQUIRED.filter((k) => !(k in fm)).map((k) => `missing field: ${k}`);
  if (privateLeavesHeader(note)) fails.push(`frontmatter: ${LEAVES_HEADER}`);
  if (!ID_RX.test(name) || name.length > 60) fails.push(`bad id ${pyRepr(name.slice(0, 40))}`);
  if (stripQ(fm.id ?? '') !== name) fails.push(`id '${fm.id ?? 'None'}' does not match the file name '${name}'`);
  if (/[[,]/.test(fm.applies_to ?? '')) fails.push('applies_to must be a single value');
  if (fm.status !== status) fails.push(`status must be ${status} (is '${fm.status ?? 'None'}')`);
  for (const k of ['source_date', 'last_verified']) {
    if (k in fm && !/^['"]?\d{4}-\d{2}-\d{2}['"]?$/.test(fm[k])) fails.push(`${k} must be YYYY-MM-DD`);
  }
  const srcs = listItems(fm.sources ?? '');
  if (!srcs.length) fails.push('no sources');
  for (const s of srcs) if (!fullmatch(refs, s)) fails.push(`source not in ref format: ${s.slice(0, 60)}`);
  if (schema) {
    if (!schema.types.includes(fm.type)) fails.push(`type ${pyRepr(fm.type)}`);
    if (!schema.applies_to.includes(fm.applies_to)) fails.push(`applies_to ${pyRepr(fm.applies_to)}`);
  }
  if (!SOT.includes(fm.sot_policy)) fails.push(`sot_policy ${pyRepr(fm.sot_policy)}`);
  const scan = [['title', fm.title ?? ''], ['tags', fm.tags ?? ''], ['aliases', fm.aliases ?? '']];
  let inConflict = false; let section = null;
  body.split('\n').forEach((line, i) => {
    inConflict = line.startsWith('> [!conflict]') || (inConflict && line.startsWith('>'));
    section = sectionName(line) ?? section;
    // Long digit runs are numbers in a Numbers & benchmarks section (bare runs elsewhere still block).
    scan.push([`body:${i + 1}`, line, inSections(section, [NUMBERS_SECTION])]);
    // A question that is the note's own content passes: the Hook section, or a quoted line (a quote
    // block, a line that opens with a quote mark, or a question inside a quote left open to the end).
    const s = line.trimEnd();
    const quoted = /^\s*>/.test(s) || /^\s*(?:[-*+]\s+|\d+[.)]\s+)?(?:\[[a-z0-9_-]+\]\s*)*[*_]*["\u201C]/.test(s) || (s.match(/"/g) || []).length % 2 === 1 || s.lastIndexOf('\u201C') > s.lastIndexOf('\u201D');
    if (line.trimEnd().endsWith('?') && !inConflict && !quoted && !inSections(section, ['Hook'])) fails.push(`body:${i + 1}: question copied into note`);
  });
  for (const [where, text0, numbers] of scan) {
    const text = text0.replace(new RegExp(refs.source, 'g'), ''); // exact source refs are allowed anywhere
    for (const [rname, rx] of BODY_RULES) {
      if ((numbers && rname === DIGITS_RULE) || ((contacts || personal) && CONTACT_RULES.includes(rname)) || (personal && rname === 'street address')) continue; // personal: contactsIn looks for these
      const mm = rx.exec(contacts && rname === DIGITS_RULE ? withoutContacts(text) : text);
      if (mm) fails.push(`${where}: ${rname}: ...${mask(mm[0]).slice(0, 30)}...`);
    }
  }
  return personal ? [...fails, ...contactsIn(note)] : fails;
}

// The fields every note Fewzhun writes must carry, status explicitly. fm = parseNote(...).fm. [] = OK.
export function writeProblems(fm, cfg = {}) {
  const out = [];
  const id = String(fm.id ?? '');
  if (!ID_RX.test(id) || id.length > 60) out.push(`id must be lowercase letters, digits and single hyphens, at most 60 (is '${id}')`);
  if (!String(fm.title ?? '').trim()) out.push('title is missing');
  if (!typesOf(cfg).includes(fm.type)) out.push(`type '${fm.type ?? ''}' is not one of: ${typesOf(cfg).join(', ')}`);
  if (!STATUSES.includes(fm.status)) out.push(`status must be set explicitly to one of: ${STATUSES.join(', ')} (is '${fm.status ?? ''}')`);
  return out;
}
