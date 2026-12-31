// notes.mjs: read and write a note (frontmatter + body), the per-spoke show rule, note dates and
// the one decay formula. Node 20+, standard library only; nothing outside core/ is imported.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Field order for new fields and rendered notes: these first, every other field after them.
export const FM_ORDER = ['id', 'type', 'title', 'status', 'sot_policy', 'source_date', 'tags', 'aliases', 'supersedes', 'superseded_by'];
// The statuses Fewzhun writes. Every note it writes carries one explicitly.
export const STATUSES = ['active', 'draft', 'conflict', 'superseded'];

// ---------- frontmatter ----------
const KEY_RX = /^[A-Za-z0-9_-]+$/;
const OPEN_RX = /^---[ \t]*\r?\n$/;
const CLOSE_RX = /^---[ \t]*(\r?\n)?$/;

// Lines keep their own endings, so a write can change one field and leave every other byte alone.
function locate(text) {
  const bom = text.charCodeAt(0) === 0xFEFF ? '\uFEFF' : '';
  const lines = text.slice(bom.length).split(/(?<=\n)/);
  if (!OPEN_RX.test(lines[0] || '')) return null;
  for (let i = 1; i < lines.length; i++) if (CLOSE_RX.test(lines[i])) return { bom, lines, close: i };
  return null;
}

function scalar(v) {
  const s = v.trim();
  if (!s) return '';
  if (s.startsWith('"') || s.startsWith('[') || s.startsWith('{')) {
    try { return JSON.parse(s); } catch { /* fall through */ }
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    return splitList(s.slice(1, -1)).map((x) => x.replace(/^['"]|['"]$/g, '')).filter(Boolean);
  }
  if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  if (s === 'true') return true;
  if (s === 'false') return false;
  return s.replace(/^['"]|['"]$/g, '');
}

// Tolerant line scan (real notes carry invalid YAML; a strict parser would drop their dates).
// Ported from the desktop plugin's util.mjs parseFrontmatter; a leading BOM is tolerated.
export function parseNote(text) {
  const t = String(text);
  const loc = locate(t);
  const eol = /\r\n/.test(loc ? loc.lines[0] : t) ? '\r\n' : '\n';
  if (!loc) return { fm: {}, body: t.replace(/^\uFEFF/, ''), bodyLine: 1, hasFrontmatter: false, eol };
  const fm = {};
  let listKey = null;
  for (const raw of loc.lines.slice(1, loc.close)) {
    const line = raw.replace(/\r?\n$/, '');
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && listKey) { fm[listKey].push(scalar(item[1])); continue; }
    const kv = /^([A-Za-z0-9_-]+)\s*:(.*)$/.exec(line);
    if (!kv) { listKey = null; continue; }
    const val = kv[2].trim();
    if (val === '') { fm[kv[1]] = []; listKey = kv[1]; } else { fm[kv[1]] = scalar(val); listKey = null; }
  }
  return { fm, body: loc.lines.slice(loc.close + 1).join(''), bodyLine: loc.close + 2, hasFrontmatter: true, eol };
}

// YAML-safe value: plain when it cannot be misread, else JSON-quoted (always valid YAML). An object,
// or a list holding objects or lists, is one line of JSON (parseNote reads it back as the same value).
const RESERVED = new Set(['true', 'false', 'null', 'yes', 'no', 'on', 'off', 'y', 'n', '~']);
const plain = (s) => /^[A-Za-z0-9_][A-Za-z0-9_ ./@+-]*$/.test(s) && !s.endsWith(' ') && !RESERVED.has(s.toLowerCase());
export function fmValue(v) {
  if ((Array.isArray(v) && v.some((x) => x !== null && typeof x === 'object')) || (v && typeof v === 'object' && !Array.isArray(v))) return JSON.stringify(v);
  if (Array.isArray(v)) {
    const items = v.map(String);
    return items.every(plain) ? `[${items.join(', ')}]` : JSON.stringify(items);
  }
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (typeof v !== 'string') throw new Error(`frontmatter value must be a string, number, boolean or list (got ${v === null ? 'null' : typeof v})`);
  return plain(v) ? v : JSON.stringify(v);
}

// Top-level entries of the block: a key line plus its continuation lines (list items, indented lines).
function entries(block) {
  const out = [];
  for (let i = 0; i < block.length; i++) {
    const kv = /^([A-Za-z0-9_-]+)\s*:/.exec(block[i]);
    const cont = /^\s*-\s+/.test(block[i]) || /^\s+\S/.test(block[i]);
    if (kv) out.push({ key: kv[1], start: i, end: i + 1 });
    else if (cont && out.length && out[out.length - 1].end === i) out[out.length - 1].end = i + 1;
  }
  return out;
}

// Sets one frontmatter field. An existing field changes in place; a new FM_ORDER field goes after the
// nearest earlier FM_ORDER field (else before the nearest later one, else first); any other new field
// goes last. The file's line endings and every other byte are kept.
export function setField(text, key, value) {
  if (!KEY_RX.test(key)) throw new Error(`bad frontmatter key: ${key}`);
  const t = String(text);
  const loc = locate(t);
  if (!loc) {
    const eol = /\r\n/.test(t) ? '\r\n' : '\n';
    const bom = t.charCodeAt(0) === 0xFEFF ? '\uFEFF' : '';
    return `${bom}---${eol}${key}: ${fmValue(value)}${eol}---${eol}${t.slice(bom.length)}`;
  }
  const eol = /\r\n$/.test(loc.lines[0]) ? '\r\n' : '\n';
  const block = loc.lines.slice(1, loc.close);
  const ents = entries(block);
  const hit = ents.find((e) => e.key === key);
  let at; let drop = 0; let lineEol = eol;
  if (hit) {
    at = hit.start; drop = hit.end - hit.start;
    lineEol = (/\r?\n$/.exec(block[hit.start]) || [eol])[0];
  } else {
    const rank = FM_ORDER.indexOf(key);
    if (rank === -1) at = block.length;
    else {
      const before = ents.filter((e) => { const r = FM_ORDER.indexOf(e.key); return r !== -1 && r < rank; });
      const after = ents.filter((e) => FM_ORDER.indexOf(e.key) > rank);
      at = before.length ? before[before.length - 1].end : after.length ? after[0].start : 0;
    }
    // A last block line without an ending (only possible before a bare closing fence) gets one first.
    if (at === block.length && block.length && !/\n$/.test(block[block.length - 1])) block[block.length - 1] += eol;
  }
  block.splice(at, drop, `${key}: ${fmValue(value)}${lineEol}`);
  return loc.bom + loc.lines[0] + block.join('') + loc.lines.slice(loc.close).join('');
}

// Removes one frontmatter field (and its list lines). Absent field: the text comes back unchanged.
export function removeField(text, key) {
  const t = String(text);
  const loc = locate(t);
  if (!loc) return t;
  const block = loc.lines.slice(1, loc.close);
  const hit = entries(block).find((e) => e.key === key);
  if (!hit) return t;
  block.splice(hit.start, hit.end - hit.start);
  return loc.bom + loc.lines[0] + block.join('') + loc.lines.slice(loc.close).join('');
}

// A new note's frontmatter: FM_ORDER fields first, then the rest in the order given. Status is required.
export function renderFrontmatter(fields, eol = '\n') {
  if (!STATUSES.includes(String(fields.status ?? '').trim().toLowerCase())) {
    throw new Error(`a note Fewzhun writes needs an explicit status (${STATUSES.join(', ')})`);
  }
  const keys = [...FM_ORDER.filter((k) => k in fields), ...Object.keys(fields).filter((k) => !FM_ORDER.includes(k))];
  const lines = ['---'];
  for (const k of keys) {
    if (fields[k] === undefined || fields[k] === null) continue;
    if (!KEY_RX.test(k)) throw new Error(`bad frontmatter key: ${k}`);
    lines.push(`${k}: ${fmValue(fields[k])}`);
  }
  lines.push('---');
  return lines.join(eol) + eol;
}

// ---------- show rule (set per spoke) ----------
const norm = (v) => String(v ?? '').trim().toLowerCase();
const unset = (v) => (Array.isArray(v) ? !v.length : ['', 'null', '~', '""', "''"].includes(norm(v)));
export const POLICIES = ['curated', 'log'];
const LOG_HIDDEN = new Set(['draft', 'conflict', 'superseded']);

// curated: only status active with no superseded_by. log: everything except draft, conflict,
// superseded, or a note with superseded_by set.
export function isVisible(fm, policy) {
  if (!unset(fm.superseded_by)) return false;
  if (policy === 'curated') return norm(fm.status) === 'active';
  if (policy === 'log') return !LOG_HIDDEN.has(norm(fm.status));
  throw new Error(`unknown spoke policy: ${policy} (use ${POLICIES.join(' or ')})`);
}

// The desktop plugin's rule, kept verbatim for the drift test (desktop search.mjs:12 and :38).
const DESKTOP_HIDDEN_STATUS = new Set(['superseded', 'draft', 'conflict']);
export const desktopVisible = (fm) => !(DESKTOP_HIDDEN_STATUS.has(String(fm.status || '').toLowerCase()) || !!fm.superseded_by);

// Instruction files are not notes: AGENTS.md and README.md at any depth.
export const notANote = (rel) => /(^|\/)(agents|readme)\.md$/i.test(rel);
// Line endings and BOM normalized the way server sync stores copies.
export const normalize = (text) => (text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text).replace(/\r\n/g, '\n');

// ---------- dates ----------
export const DATE_FIELDS = ['source_date', 'published', 'date_created', 'captured_at', 'date'];
// YYYY-MM-DD (also the first 10 chars of an ISO stamp) and MM.DD.YY / MM.DD.YYYY. Invalid days -> null.
export function parseDate(v) {
  if (v == null || v === '') return null;
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  let y; let mo; let d;
  if (m) { [y, mo, d] = [+m[1], +m[2], +m[3]]; } else {
    m = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(s);
    if (!m) return null;
    [mo, d, y] = [+m[1], +m[2], m[3].length === 2 ? 2000 + +m[3] : +m[3]];
  }
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}
// The first frontmatter date that parses. File times are never used.
export function noteDate(fm) {
  for (const k of DATE_FIELDS) { const d = parseDate(fm[k]); if (d) return d; }
  return null;
}

// ---------- decay: the brain's hub_rerank, as ported by the desktop plugin ----------
export const RECENCY_FLOOR = 0.5; // a fully decayed note keeps half its score
export const UNDATED_RW = 0.5;    // undated ranks mid-pack: x0.75 overall
export const STALE_DAYS = 548;

// Whether a note fades at all. sot_policy strict never fades; a spoke with decay "never" never fades.
// An explicit spoke `decay` decides next: true fades every note; false fades only a note marked
// sot_policy: decay. With no `decay` setting the spoke's policy decides: a log spoke fades (as the
// desktop plugin's rerank does), a curated spoke fades only a note marked sot_policy: decay.
export function fades(fm, spokeDecay, spokePolicy) {
  const policy = norm(fm.sot_policy);
  if (policy === 'strict' || spokeDecay === 'never') return false;
  if (spokeDecay === true || policy === 'decay') return true;
  return spokeDecay == null && spokePolicy === 'log';
}

// -> { weight, date, age_days, stale }. weight multiplies the search score.
export function recency(fm, { spokeDecay, spokePolicy, today } = {}) {
  const date = noteDate(fm);
  if (!fades(fm, spokeDecay, spokePolicy)) return { weight: 1, date, age_days: null, stale: false };
  if (!date) return { weight: RECENCY_FLOOR + (1 - RECENCY_FLOOR) * UNDATED_RW, date: null, age_days: null, stale: false };
  const t = Date.parse(`${parseDate(today) || new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  const age = Math.round((t - Date.parse(`${date}T00:00:00Z`)) / 86400000);
  const rw = Math.max(0, Math.min(1, 1 - age / 365));
  return { weight: RECENCY_FLOOR + (1 - RECENCY_FLOOR) * rw, date, age_days: age, stale: age > STALE_DAYS };
}

// ---------- files ----------
// Exclusive temp file + fsync + rename; a symlink target is refused (the server's write_atomic rule).
export function writeFileAtomic(file, text) {
  const refuse = () => { try { if (fs.lstatSync(file).isSymbolicLink()) throw new Error(`refusing symlink target: ${file}`); } catch (e) { if (e.code !== 'ENOENT') throw e; } };
  refuse();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp${process.pid}`;
  const fd = fs.openSync(tmp, 'wx');
  try {
    fs.writeSync(fd, text);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  try { refuse(); renameOver(tmp, file); } finally { fs.rmSync(tmp, { force: true }); }
}
// Windows refuses to replace a file while another process has it open (a reader, a virus scan): tried again for up to half a second.
function renameOver(tmp, file) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || i >= 20) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
}

// A spoke folder as a vault-relative posix prefix; "" or "." is the whole vault.
const folderKey = (f) => String(f).replace(/\\/g, '/').replace(/^\.(\/|$)/, '').replace(/\/+$/, '');
export const inFolders = (rel, folders) => folders.some((f) => { const k = folderKey(f); return !k || rel === k || rel.startsWith(`${k}/`); });

// ---------- private text and cloud-only files (ported from the desktop plugin) ----------
// <private>...</private> never reaches a model or the search mirror. An unclosed tag runs to the end
// (desktop scrub.mjs). A folder literally named private/ is the owner's own instruction, so a note
// under one is always private (desktop A4.12 `**/private/**`, any case). Callers that send text to a
// model or the mirror apply these; listNotes still lists private/ notes (approve and promote need them).
export const PRIVATE_REMOVED = '[private part removed]';
// A block with another one inside it ends at its own end tag (0.2.5). The n8n signer carries the same lines (Store card).
// -> [[start, end]] of every private part; one that is never closed runs to the end.
export function privateRanges(text) {
  const t = String(text); const out = []; let depth = 0; let start = 0;
  for (const m of t.matchAll(/<(\/?)private>/gi)) {
    if (!m[1]) { if (!depth++) start = m.index; } else if (depth && !--depth) out.push([start, m.index + m[0].length]);
  }
  return depth ? [...out, [start, t.length]] : out;
}
export function hidePrivate(text, mark) {
  const t = String(text); let out = ''; let at = 0;
  for (const [from, to] of privateRanges(t)) { out += t.slice(at, from) + mark; at = to; }
  return out + t.slice(at);
}
export const stripPrivate = (text) => hidePrivate(text, PRIVATE_REMOVED);
// The same text with every character of its private parts blanked (NUL, or `blank`) and every line still in its place: for code that
// looks for words (terms, labels, tags), which must not find the ones in a private part, nor those of the mark that stands for it.
export function blankPrivate(text, blank = '\0') {
  const t = String(text); let out = ''; let at = 0;
  for (const [from, to] of privateRanges(t)) { out += t.slice(at, from) + t.slice(from, to).replace(/[^\r\n]/g, blank); at = to; }
  return out + t.slice(at);
}
// A list written as one text, split at its commas; a private part with commas in it stays one item, tags and all, so no piece
// of it passes for public. listOf: the same for a value that may be a list already.
export function splitList(v) {
  const s = String(v); const out = []; let at = 0;
  for (const m of blankPrivate(s).matchAll(/,/g)) { out.push(s.slice(at, m.index)); at = m.index + 1; }
  return [...out, s.slice(at)].map((x) => x.trim()).filter(Boolean);
}
export const listOf = (v) => (Array.isArray(v) ? v.map(String) : v == null || v === '' ? [] : splitList(v));
// A note as anyone but its owner may see it: the private parts come out of the whole text FIRST, then it is read. Read first,
// a part that opens in the header and closes in the text would show here and not on the signer's card (0.2.5 final review).
const HIDDEN = '\uE000'; // while the header is read: "title: [private ...]" would read as a list
const mapText = (v, fn) => (typeof v === 'string' ? fn(v) : Array.isArray(v) ? v.map((x) => mapText(x, fn)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mapText(x, fn)])) : v);
export const shownValue = (v) => mapText(v, stripPrivate); // a value (a report, a list) without the private parts of its texts
export function publicNote(text) {
  const back = (v) => mapText(v, (s) => stripPrivate(s.split(HIDDEN).join(PRIVATE_REMOVED))); // stripped again: "\u003cprivate" is a tag only once read
  const n = parseNote(hidePrivate(normalize(String(text)), HIDDEN));
  return { ...n, fm: back(n.fm), body: back(n.body) };
}
// Whether a private part of the header is more than a part of ONE line and ONE value. Over whole lines, several list items or
// the end of the header it hides fields that still take effect (what the note replaces, that it is a rule), and the code that reads the
// fields one by one takes its words for public. Such a note is refused (checkNote), never a rule, and not taken in by an import.
export function privateHeaderOdd(text) {
  const t = normalize(String(text)); const n = parseNote(t);
  if (!n.hasFrontmatter) return false;
  const head = t.slice(0, t.length - n.body.length); const parts = privateRanges(head).map(([a, b]) => head.slice(a, b)); const open = (p) => !/<\/private>$/i.test(p);
  const inValues = []; mapText(Object.values(n.fm), (v) => { for (const [a, b] of privateRanges(v)) inValues.push(v.slice(a, b)); return v; });
  // More of them in the values than in the text: one was written in escapes ("\u003cprivate"), and is a tag only once read.
  return parts.some((p) => p.includes('\n') || open(p)) || inValues.some(open) || inValues.length > parts.length;
}
// No tag in these words: a reason is itself shown without its private parts.
export const HEADER_RULE = 'a private part in the header must open and close on one line, inside one value; put anything else that is private in the text below the header';
export const isPrivatePath = (rel) => String(rel).replace(/\\/g, '/').split('/').slice(0, -1).some((s) => s.toLowerCase() === 'private');
// Frontmatter pii / private / sensitive: true, or another common way to say yes, as an owner types it by hand ("Private: Yes",
// "private: true # HR only"; Joe, 12.31.26). The import skips such a note; the mirror and search hide it.
// "true" or "yes" with anything after the word; y, on and 1 only on their own ("on request" is no yes).
const YES = /^\s*["'\u2018-\u201f]*(?:(?:true|yes)(?![\p{L}\p{N}_])|(?:y|on|1)["'\u2018-\u201f]*\s*(?:#.*)?$)/iu;
export const isPrivateNote = (fm) => Object.entries(fm).some(([k, v]) => /^(?:pii|private|sensitive)$/i.test(k) && YES.test(String(v)));

// The synced folder a path sits in (OneDrive, Dropbox, iCloud, Google Drive, Box), else null.
const toPosix = (p) => String(p).replace(/\\/g, '/');
export function syncedFolder(p, env = process.env) {
  const abs = toPosix(p).toLowerCase();
  const roots = [env.OneDrive, env.OneDriveCommercial, env.OneDriveConsumer].filter(Boolean).map((r) => toPosix(r).toLowerCase().replace(/\/+$/, ''));
  if (roots.some((r) => abs === r || abs.startsWith(`${r}/`))) return 'OneDrive';
  const m = /\/(onedrive[^/]*|dropbox|icloud ?drive|icloud~[^/]*|mobile documents|google ?drive|my drive|box|box sync)(\/|$)/.exec(abs);
  return m ? m[1] : null;
}

// Cloud-only placeholders (desktop engine.mjs A2.4): reading one downloads it (or yields an empty
// file), so they are found from metadata only. Windows: OFFLINE / RECALL_ON_OPEN /
// RECALL_ON_DATA_ACCESS attributes, read in ONE PowerShell call (GetAttributes never opens the file),
// only when the vault is in a synced folder. Mac: a dataless file has size > 0 and 0 blocks.
const PH_BITS = 0x1000 | 0x40000 | 0x400000;
const psRun = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 64 * 1024 * 1024 }); return { code: r.status, stdout: r.stdout || '', error: r.error ? (r.error.code || r.error.message) : null }; };
export function placeholders(vault, rels, { env = process.env, platform = process.platform, runner = psRun } = {}) {
  if (!rels.length) return [];
  if (platform === 'darwin') {
    return rels.filter((r) => { try { const st = fs.lstatSync(path.join(vault, r)); return st.size > 0 && st.blocks === 0; } catch { return false; } });
  }
  if (platform !== 'win32' || !syncedFolder(vault, env)) return [];
  const list = path.join(os.tmpdir(), `fewzhun-ph-${process.pid}-${Date.now()}.txt`);
  fs.writeFileSync(list, `\uFEFF${rels.map((r) => path.join(vault, r)).join('\r\n')}`, 'utf8');
  try {
    const ps = path.join(env.SystemRoot || process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const script = `Get-Content -Encoding UTF8 -LiteralPath '${list.replace(/'/g, "''")}' | ForEach-Object { try { [int][System.IO.File]::GetAttributes($_) } catch { -1 } }`;
    const r = runner(ps, ['-NoProfile', '-NonInteractive', '-Command', script]);
    const attrs = r.stdout.split(/\r?\n/).filter((l) => l.trim() !== '').map(Number);
    if (r.code !== 0 || attrs.length !== rels.length) throw new Error(`attribute check failed (${r.error || r.code})`);
    return rels.filter((_, i) => attrs[i] > 0 && (attrs[i] & PH_BITS));
  } finally { try { fs.unlinkSync(list); } catch { /* gone */ } }
}

// The words for notes that are online-only, and what makes them readable, for every message about them (0.2.5 review).
export const onlineOnly = (rels) => `${rels.length} note(s) are online-only, not on this computer (${rels.slice(0, 3).join(', ')}${rels.length > 3 ? ', ...' : ''})`;
export const KEEP_OFFLINE = 'Make them available offline (OneDrive: right-click the folder, Always keep on this device), then run fewzhun engine reindex';

// The notes under a spoke's folders: vault-relative posix .md paths, sorted. Dot entries,
// node_modules and symlinks are skipped; AGENTS.md and README.md are not notes. Cloud-only files are
// left out (never opened) and named in .cloudOnly; a failed check is fail-open but visible in .cloudError.
// cloudOnly = the placeholder check (a test seam); opts = { env, platform } for it.
export function listNotes(vault, folders, { cloudOnly = placeholders, ...opts } = {}) {
  const out = new Set();
  const walk = (rel) => {
    let ents;
    try { ents = fs.readdirSync(path.join(vault, rel), { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || e.isSymbolicLink()) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else if (e.isFile() && /\.md$/i.test(e.name) && !notANote(r)) out.add(r);
    }
  };
  for (const f of folders) walk(folderKey(f));
  const all = [...out].sort();
  let skip = []; let err = null;
  try { skip = cloudOnly(vault, all, opts); } catch (e) { err = e.message; }
  const res = all.filter((r) => !skip.includes(r));
  res.cloudOnly = skip;
  res.cloudError = err;
  return res;
}
