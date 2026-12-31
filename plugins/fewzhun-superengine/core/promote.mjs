// promote.mjs: approved drafts become active notes in the notes repo. Ported from the server's
// py/promote.py, plus supersede and a local no-git mode. Dry run unless apply: true.
// A draft is a note with status: draft and a valid id, either in the repo (in one of the install's
// spoke folders) or staged by a server's nightly harvest (<root>/staging/YYYY-MM-DD/NN-<id>.md;
// option staging moves that folder). Staged drafts are only read, never changed or removed. One is
// promoted when the latest named decision on its EXACT current version (core approvals,
// latestDecision(id, sha)) is approve. That check reads the draft BEFORE any edit: the edits below
// change the version. A private note (a private/ folder, or marked so) is never moved in, whatever was approved. For each one:
//   - sets harvest.promote.on_promote (default status: active, last_verified: {today}) and the
//     auto-tags (terms.mjs tagsFor; tags = term ids only, a tag that is not one moves to tag_candidates);
//   - runs the note check, the threat scan and the secret-path gate: any hit blocks that note,
//     with line numbers; nothing is redacted or forced in;
//   - writes <repo>/<folder for its type>/<id>.md and never over another file. A draft that already
//     sits there is promoted in place; a repo draft elsewhere is moved there. When that folder is
//     outside the approved spoke (an imported brain keeps its own layout), a repo draft is promoted
//     in place; a staged draft is refused;
//   - supersede happens ONLY through an explicit `supersedes: <id>` on the new note, never by topic
//     or by newest. The old note gets status: superseded + superseded_by: <new id> and moves to
//     _archive/<its path> (config archive: "in_place" keeps it where it is), in the same commit.
//     Refused (that note is blocked) when the old id is missing, already superseded, or in a spoke
//     the new note is not in, unless the new note says supersedes_spoke_ok: true.
// apply in a git work tree: one commit of exactly those files, with the repo's own identity and
// hooks off. It never pushes and never touches a remote; a repo with no identity is refused.
// apply in a local workspace with no git repo: the files are written and an undo snapshot is kept
// (undoPromote). A server's repo must be a git work tree. Every promotion is recorded in
// <work>/status/promoted.jsonl, so a rerun changes nothing. Node 20+, standard library only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { blankPrivate, inFolders, isPrivateNote, isPrivatePath, listNotes, listOf, normalize, parseNote, setField, stripPrivate, writeFileAtomic } from './notes.mjs';
import { checkNote, folderFor, noteRules, refRx, typesOf } from './schema.mjs';
import { BLANK, RULES, mask, scan, secretReasons, unquoted } from './scan.mjs';
import { canonicalTags, readTerms, tagsFor, termsPath } from './terms.mjs';
import { isValidId } from './ids.mjs';
import { latestDecision, noteSha, readRows, stagedDrafts, stagedSpoke, stagingDir, withLock } from './approvals.mjs';
import { workDir } from './engine.mjs';

export const ARCHIVE_DIR = '_archive';
export const DEFAULT_ON_PROMOTE = { status: 'active', last_verified: '{today}' };
const APPLIES_TO = ['all-agents', 'humans', 'build']; // the server's default harvest.schema.applies_to
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const low = (v) => String(v ?? '').trim().toLowerCase();
const unset = (v) => (Array.isArray(v) ? !v.length : ['', 'null', '~'].includes(low(v)));
const posix = (p) => String(p).replace(/\\/g, '/').replace(/^\.(\/|$)/, '').replace(/\/+$/, '');
const readBuf = (f) => { try { return fs.readFileSync(f); } catch { return null; } };

export const promotePaths = (cfg, opts = {}) => {
  const w = workDir(cfg, opts);
  return { ledger: path.join(w, 'status', 'promoted.jsonl'), undo: path.join(w, 'promote-undo') };
};

// Today as YYYY-MM-DD: a server's configured timezone, else this computer's.
export function todayIn(cfg, now = new Date()) {
  const tz = cfg.mode === 'server' ? cfg.timezone || 'UTC' : undefined;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// Threat-scan reasons with line numbers, plus the secret-path gate's (py/promote.py line_threats).
export function lineThreats(text, cfg = {}) {
  const hosts = cfg.harvest?.known_hosts || ['github.com'];
  const t = String(text); const shown = blankPrivate(t, BLANK); const lines = shown.split('\n'); const out = [];
  t.split('\n').forEach((l, i) => { for (const r of unquoted(t, scan(l, hosts), () => scan(lines[i], hosts))) out.push(`line ${i + 1}: ${r}`); });
  if (!out.length) out.push(...unquoted(t, scan(t, hosts), () => scan(shown, hosts)));
  const secret = (x) => secretReasons(x, cfg.harvest?.secret_patterns || []);
  return [...out, ...unquoted(t, secret(t), () => secret(shown))];
}

// ---------- git, as the repo's owner (a root caller runs it as the owner, as py/promote.py did) ----------
const homeOf = (uid) => { try { return fs.readFileSync('/etc/passwd', 'utf8').split('\n').map((l) => l.split(':')).find((f) => Number(f[2]) === uid)?.[5] || null; } catch { return null; } };
function gitIn(repo, env) {
  const o = { encoding: 'utf8', timeout: 120000, windowsHide: true, env: { ...env, GIT_TERMINAL_PROMPT: '0' } };
  let owner = null;
  if (process.platform !== 'win32' && typeof process.getuid === 'function') {
    const st = fs.statSync(repo);
    if (process.getuid() === 0 && st.uid !== 0) { owner = { uid: st.uid, gid: st.gid }; Object.assign(o, owner); o.env.HOME = homeOf(st.uid) || o.env.HOME; }
    else if (process.getuid() !== 0 && process.getuid() !== st.uid) throw new Error('git must run as the repo owner');
  }
  const run = (args, hooks) => {
    const r = spawnSync('git', ['-c', `safe.directory=${repo.replace(/\\/g, '/')}`, ...(hooks ? ['-c', `core.hooksPath=${hooks}`] : []), '-C', repo, ...args], o);
    return { code: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() || (r.error ? String(r.error.code || r.error.message) : '') };
  };
  run.owner = owner;
  return run;
}

// ---------- the repo's notes ----------
// rel -> { rel, buf, text, fm, archived, spokes }: every note under a spoke folder or the archive.
function indexNotes(repo, cfg, opts) {
  const notes = new Map();
  const names = Object.keys(cfg.spokes || {});
  const add = (rel) => {
    if (notes.has(rel)) return;
    const buf = readBuf(path.join(repo, rel));
    if (!buf) return;
    const text = buf.toString('utf8');
    notes.set(rel, { rel, buf, text, fm: parseNote(text).fm, archived: rel.startsWith(`${ARCHIVE_DIR}/`),
      spokes: names.filter((s) => inFolders(rel, cfg.spokes[s].folders)) });
  };
  for (const s of names) for (const rel of listNotes(repo, cfg.spokes[s].folders, opts)) add(rel);
  for (const rel of listNotes(repo, [ARCHIVE_DIR], opts)) add(rel);
  return notes;
}

// The supersede half of a promotion: the old note's changes, or a refusal (thrown).
function supersedeChanges(cfg, repo, notes, { oldId, newId, spoke, fm, taken }) {
  if (!isValidId(oldId)) throw new Error(`supersedes '${oldId}' is not a note id; name the old note's id exactly`);
  if (oldId === newId) throw new Error('a note cannot supersede itself');
  if (taken.has(oldId)) throw new Error(`${oldId} is already superseded by another note in this run`);
  const same = [...notes.values()].filter((o) => String(o.fm.id ?? '').trim() === oldId && low(o.fm.status) !== 'draft');
  const live = same.filter((o) => !o.archived && low(o.fm.status) !== 'superseded' && unset(o.fm.superseded_by));
  if (!live.length) {
    if (same.length) throw new Error(`${oldId} is already superseded${unset(same[0].fm.superseded_by) ? '' : ` by ${same[0].fm.superseded_by}`} (${same[0].rel}); there is nothing live to replace`);
    throw new Error(`no note with id ${oldId} to supersede; check the id (supersede never guesses by topic or date)`);
  }
  if (live.length > 1) throw new Error(`more than one live note has id ${oldId} (${live.map((o) => o.rel).join(', ')}); fix the ids first`);
  const old = live[0];
  if (!old.spokes.includes(spoke) && fm.supersedes_spoke_ok !== true) {
    throw new Error(`${oldId} is in spoke ${old.spokes.join(', ') || '(none)'}, not ${spoke}; add supersedes_spoke_ok: true to the new note if that is meant`);
  }
  const retired = setField(setField(old.text, 'status', 'superseded'), 'superseded_by', newId);
  if (cfg.archive === 'in_place') return { from: old.rel, to: old.rel, changes: [{ rel: old.rel, before: old.buf, after: retired }] };
  const to = `${ARCHIVE_DIR}/${old.rel}`;
  if (notes.has(to) || fs.existsSync(path.join(repo, to))) throw new Error(`${to} already exists; never overwritten`);
  return { from: old.rel, to, changes: [{ rel: old.rel, before: old.buf, after: null }, { rel: to, before: null, after: retired }] };
}

// One approved draft -> { target, changes, superseded } or null (identical note already there), or a
// refusal (thrown). n = the indexed draft; d = its approve row.
function prepare(cfg, repo, notes, n, id, d, { day, terms, taken }) {
  const sp = cfg.spokes?.[d.spoke];
  if (!sp) throw new Error(d.spoke == null ? "the draft is not in any spoke's folders" : `approved for spoke "${d.spoke}", which is not one of this install's spokes`);
  if (!n.staged && !inFolders(n.rel, sp.folders)) throw new Error(`approved for spoke "${d.spoke}", but the draft is not in that spoke's folders`);
  const on = cfg.harvest?.promote?.on_promote || DEFAULT_ON_PROMOTE;
  let text = normalize(n.text);
  for (const [k, v] of Object.entries(on)) text = setField(text, k, String(v).replaceAll('{today}', day));
  const note = parseNote(text);
  const have = listOf(note.fm.tags);
  // tags = canonical term ids only; a tag that is not a term moves to tag_candidates (never dropped).
  const tags = tagsFor(note, terms);
  if (tags.join('\0') !== have.join('\0')) text = setField(text, 'tags', tags);
  const candHave = listOf(note.fm.tag_candidates);
  const cands = [...new Set([...candHave, ...canonicalTags(have, terms).unknown])];
  if (cands.join('\0') !== candHave.join('\0')) text = setField(text, 'tag_candidates', cands);
  const { fm } = parseNote(text);
  const folder = folderFor(fm.type, cfg);
  // A type with no folder (a content spoke's distill and source): a repo draft is promoted where it is.
  if (!folder && n.staged) throw new Error(`no folder for type '${fm.type ?? ''}' (harvest.schema.folders or the default list)`);
  const why = [...checkNote(text, id, { refs: refRx(null), status: String(on.status ?? 'active'), ...noteRules(sp),
    schema: { types: typesOf(cfg), applies_to: cfg.harvest?.schema?.applies_to || APPLIES_TO } }), ...lineThreats(text, cfg)];
  if (why.length) throw Object.assign(new Error(why.join('; ')), { reasons: why, note: parseNote(text) });
  let target = folder ? [posix(folder), `${id}.md`].filter(Boolean).join('/') : n.rel;
  if (folder && (path.isAbsolute(folder) || /^[A-Za-z]:/.test(folder) || target.split('/').includes('..'))) throw new Error(`the folder for type ${fm.type} leaves the repo`);
  if (!inFolders(target, sp.folders)) {
    if (n.staged) throw new Error(`${target} is outside spoke "${d.spoke}"'s folders, so the promoted note would not show there`);
    target = n.rel; // a repo draft in its spoke whose type folder is elsewhere stays where it is
  }
  const changes = [];
  if (target === n.rel) changes.push({ rel: target, before: n.buf, after: text });
  else {
    const cur = readBuf(path.join(repo, target));
    if (cur && normalize(cur.toString('utf8')) === text) return null;
    if (cur) throw new Error(`${target} already exists; never overwritten`);
    changes.push({ rel: target, before: null, after: text });
    if (!n.staged) changes.push({ rel: n.rel, before: n.buf, after: null }); // staging is only read
  }
  let superseded = null;
  const oldId = unset(fm.supersedes) ? null : fm.supersedes;
  if (oldId !== null) {
    if (Array.isArray(oldId)) throw new Error('supersedes names exactly one note id');
    const sup = supersedeChanges(cfg, repo, notes, { oldId: String(oldId).trim(), newId: id, spoke: d.spoke, fm, taken });
    changes.push(...sup.changes);
    superseded = { id: String(oldId).trim(), from: sup.from, to: sup.to };
  }
  return { target, changes, superseded };
}

// ---------- said before the yes ----------
// Why promote would refuse each of these drafts, approved as it is: the card says it, or the owner's yes does nothing (Joe,
// 12.31.26). prepare() itself looks at each one alone, so the card and promote can't disagree; what another draft of the same
// run does is not looked at. drafts = pending rows. -> Map("<id>\0<sha>" -> one sentence), only the refused ones.
export function refusals(cfg, drafts, opts = {}) {
  const out = new Map(); const repo = repoOf(cfg);
  if (!repo) return out;
  let terms = []; try { terms = readTerms(termsPath(cfg)).terms; } catch { /* no vocabulary: no tags added */ }
  // The other notes are only read for a draft that replaces one.
  const notes = drafts.some((d) => !unset(parseNote(d.text).fm.supersedes)) ? indexNotes(path.resolve(repo), cfg, opts) : new Map();
  for (const d of drafts) {
    try { prepare(cfg, path.resolve(repo), notes, { rel: d.path, text: d.text, staged: d.staged }, d.id, d, { day: todayIn(cfg), terms, taken: new Set() }); } catch (e) {
      out.set(`${d.id}\0${d.sha}`, `Even after a yes, Fewzhun will refuse this note: ${plainReasons(e)}. Fix that first, then ask again.`);
    }
  }
  return out;
}
const SECRET = 'what looks like a password or key';
const FOUND = { email: 'an email address', phone: 'a phone number', 'street address': 'a street address', 'card number': 'a card number', 'key-shaped value': SECRET, 'credential phrase': SECRET, 'opaque token': 'a long code that could be a key', '6+ digit number': 'a number of 6 or more digits', 'masked text': 'a blanked-out part' };
const either = (names) => names.map((n) => n.replace(/[+]/g, '\\+')).join('|');
const FOUND_RX = new RegExp(`^(?:body:(\\d+)|(.+?)): (${either(Object.keys(FOUND))})(?::|$)`);
const SCAN_RX = new RegExp(`^(?:line (\\d+): (.+?)|(${either([...RULES.map(([n]) => n), 'unknown host', 'hidden characters'])}))(?:: | \\(|$)`);
// The note check's and the scan's reasons as an owner reads them, at most three. No value of the note is in them: the card may
// not show the header, and a number or a key there is what the check is about. A line is counted as on the card.
function plainReasons({ message, reasons, note }) {
  if (!reasons && /^(?:supersedes '|no note with id )/.test(message)) return message.startsWith('no') ? 'there is no note with the id it says it replaces' : 'what it says it replaces is not a note id';
  if (!reasons) return mask(stripPrivate(message), { personal: true }).slice(0, 200); // prepare's own words: ids and paths
  const breaks = (t) => (t.match(/\n/g) || []).length;
  const line = (n) => `line ${breaks(stripPrivate(note.body.split('\n').slice(0, n - 1).map((l) => `${l}\n`).join(''))) + 1 - breaks(/^\s*/.exec(stripPrivate(note.body))[0])} of its text`;
  const header = (k) => (k === 'title' ? 'its title' : `its header${/^[A-Za-z][A-Za-z _-]{0,30}$/.test(k) ? ` (${k})` : ''}`);
  const inFile = (n) => (n - note.bodyLine < 0 ? 'its header' : line(n - note.bodyLine + 1));
  const missing = reasons.flatMap((r) => /^missing field: (.+)$/.exec(r)?.[1] ?? []);
  const said = reasons.filter((r) => !/^missing field: |^(?:type|applies_to|sot_policy) None$/.test(r) && !(r === 'no sources' && missing.includes('sources'))).map((r) => {
    let m = /^body:(\d+): question copied/.exec(r); if (m) return `a question (${line(+m[1])} ends in a question mark)`;
    m = FOUND_RX.exec(r); if (m) return `${FOUND[m[3]]} in ${m[1] ? line(+m[1]) : header(m[2])}`;
    m = /^secret path on line (\d+) \(([^)]*)\)/.exec(r) || SCAN_RX.exec(r); if (m) return `the safety scan stops ${m[1] ? inFile(+m[1]) : 'it'} (${m[2] || m[3]})`;
    m = /^(type|applies_to|sot_policy) '/.exec(r); if (m) return `its ${m[1]} is not one this brain uses`;
    return r.startsWith('source not in') ? 'a source in its header is not written as kind:name@date' : /^(?:bad id|id ')/.test(r) ? 'its id is not valid' : r.split("'")[0].trim();
  });
  const all = [...new Set([...(missing.length ? [`its header is not complete (missing: ${missing.join(', ')})`] : []), ...said])];
  return [...all.slice(0, 3), ...(all.length > 3 ? [`and ${all.length - 3} more`] : [])].join('; ');
}

// ---------- writing, with a way back ----------
// New files and edits first, removals last. A file that changed since it was read refuses the write.
// Each change done is marked, so restore() undoes exactly what was done.
function writeChanges(repo, changes, owner) {
  for (const c of changes) {
    if (c.before === null) continue;
    const cur = readBuf(path.join(repo, c.rel));
    if (!cur || !cur.equals(c.before)) throw new Error(`${c.rel} changed while promote ran`);
  }
  const mkdirs = (dir) => {
    const missing = [];
    for (let d = dir; !fs.existsSync(d); d = path.dirname(d)) missing.push(d);
    fs.mkdirSync(dir, { recursive: true });
    if (owner) for (const d of missing) fs.chownSync(d, owner.uid, owner.gid);
  };
  for (const c of changes) {
    if (c.after === null) continue;
    const abs = path.join(repo, c.rel);
    mkdirs(path.dirname(abs));
    if (c.before === null) {
      const fd = fs.openSync(abs, 'wx'); // never over another file, even in a race
      c.done = true;
      try { fs.writeSync(fd, c.after); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    } else { writeFileAtomic(abs, c.after); c.done = true; }
    if (owner) fs.chownSync(abs, owner.uid, owner.gid);
  }
  for (const c of changes) if (c.after === null) { fs.rmSync(path.join(repo, c.rel), { force: true }); c.done = true; }
}
function restore(repo, changes) {
  for (const c of [...changes].reverse()) {
    if (!c.done) continue;
    const abs = path.join(repo, c.rel);
    if (c.before === null) fs.rmSync(abs, { force: true }); else writeFileAtomic(abs, c.before);
    c.done = false;
  }
}

// ---------- promote ----------
const repoOf = (cfg, repo) => repo || cfg.harvest?.promote?.repo || (cfg.mode === 'local' ? cfg.vault : null);
// opts: { repo, apply, terms (the approved vocabulary, for auto-tags), today, staging (default: a
// server's <root>/staging; null = none), env, home, platform, cloudOnly }. -> { ok, mode, report:
// [{ kind, id, path, why?, superseded? }], commit?, snapshot?, promoted?, refused? }.
// kind: would promote | promoted | skipped | blocked | failed.
export function promote(cfg, { repo, apply = false, terms = [], today, staging, ...opts } = {}) {
  const report = [];
  const refused = (reason) => ({ ok: false, refused: reason, report });
  repo = repoOf(cfg, repo);
  if (!repo || !fs.statSync(repo, { throwIfNoEntry: false })?.isDirectory()) return refused('the notes repo must be an existing folder (repo, or harvest.promote.repo)');
  repo = path.resolve(repo);
  if (cfg.mode === 'server' && repo === path.resolve(cfg.vault)) return refused(`${repo} is the server's read-only copy of the vault; promote into the agent's own clone`);
  let git;
  try { git = gitIn(repo, opts.env || process.env); } catch (e) { return refused(e.message); }
  const isGit = git(['rev-parse', '--is-inside-work-tree']).out === 'true';
  if (apply && !isGit && cfg.mode !== 'local') return refused(`${repo} is not a git work tree`);
  if (apply && isGit && !(git(['config', 'user.name']).out && git(['config', 'user.email']).out)) return refused('the repo has no git identity (user.name / user.email); set it in the repo');
  const day = today || todayIn(cfg);
  const { ledger, undo } = promotePaths(cfg, opts);
  const done = new Set(readRows(ledger).map((r) => `${r.id}\0${r.sha}`));
  const notes = indexNotes(repo, cfg, opts);
  const stage = staging === undefined ? stagingDir(cfg) : staging;
  const moving = new Set(); // moved in by this run from the notes: a server's staged twin of one is done too
  const claimed = new Set(); const taken = new Set(); const todo = [];
  for (const n of [...[...notes.values()].sort((a, b) => (a.rel < b.rel ? -1 : 1)), ...stagedDrafts(stage)]) {
    const id = String(n.fm.id ?? '').trim();
    if (n.archived || low(n.fm.status) !== 'draft' || !isValidId(id)) continue;
    const sha = noteSha(n.text); // the version as read, before any edit
    let d = latestDecision(id, sha, cfg, opts);
    if (d?.decision !== 'approve') continue;
    if (d.signed) d = { ...d, spoke: (n.staged ? stagedSpoke(cfg, n.fm, id) : n.spokes[0]) ?? null }; // the spoke is not signed: where the draft sits
    if (isPrivatePath(n.rel) || isPrivateNote(n.fm)) { report.push({ kind: 'skipped', id, path: null, why: 'it is private, so it is never moved in; to use it, the owner takes it out of the private folder or takes the mark off' }); continue; }
    if (done.has(`${id}\0${sha}`) || (n.staged && moving.has(`${id}\0${sha}`))) { report.push({ kind: 'skipped', id, path: n.rel, why: 'already promoted' }); continue; }
    let p;
    try { p = prepare(cfg, repo, notes, n, id, d, { day, terms, taken }); } catch (e) { report.push({ kind: 'blocked', id, path: n.rel, why: stripPrivate(e.message).slice(0, 600) }); continue; }
    if (!p) { report.push({ kind: 'skipped', id, path: n.rel, why: 'already in the repo, identical' }); continue; }
    const clash = p.changes.find((c) => claimed.has(c.rel));
    if (clash) { report.push({ kind: 'blocked', id, path: n.rel, why: `${clash.rel} is also changed by another note in this run` }); continue; }
    p.changes.forEach((c) => claimed.add(c.rel));
    if (p.superseded) taken.add(p.superseded.id);
    todo.push({ id, sha, from: n.rel, d, text: n.text, ...p }); moving.add(`${id}\0${sha}`);
  }
  const blocked = report.some((r) => r.kind === 'blocked');
  const line = (t, kind) => ({ kind, id: t.id, path: t.target, why: `from ${t.from}, approved by ${t.d.approver_name} (${t.d.channel})${t.superseded ? `; supersedes ${t.superseded.id} (${t.superseded.from} -> ${t.superseded.to})` : ''}`, superseded: t.superseded });
  if (!apply || !todo.length) {
    report.push(...todo.map((t) => line(t, 'would promote')));
    if (!report.length) report.push({ kind: 'skipped', id: null, path: null, why: 'nothing approved to promote' });
    return { ok: !blocked, mode: apply ? (isGit ? 'git' : 'snapshot') : 'dry run', report };
  }
  const changes = todo.flatMap((t) => t.changes);
  const rels = changes.map((c) => c.rel);
  const nSup = todo.filter((t) => t.superseded).length;
  let commit = null; let snapshot = null;
  if (isGit) {
    const tracked = new Set(git(['ls-files', '-z', '--', ...rels]).out.split('\0').filter(Boolean));
    const hooks = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-nohooks-'));
    if (git.owner) fs.chownSync(hooks, git.owner.uid, git.owner.gid);
    let paths = [];
    try {
      writeChanges(repo, changes, git.owner);
      paths = rels.filter((r) => tracked.has(r) || fs.existsSync(path.join(repo, r)));
      let r = git(['add', '-A', '--', ...paths], hooks);
      if (r.code === 0) r = git(['commit', '-q', '-m', `fewzhun: promote ${todo.length} approved note(s)${nSup ? `, supersede ${nSup}` : ''}`, '--', ...paths], hooks);
      if (r.code !== 0) throw new Error(`git failed: ${(r.err || r.out).slice(0, 300)}`);
      commit = git(['rev-parse', 'HEAD']).out;
    } catch (e) {
      if (paths.length) git(['reset', '-q', '--', ...paths]);
      restore(repo, changes);
      report.push({ kind: 'failed', id: null, path: null, why: `${e.message}; nothing was committed and every file is back as it was` });
      return { ok: false, mode: 'git', report };
    } finally { fs.rmSync(hooks, { recursive: true, force: true }); }
  } else {
    snapshot = path.join(undo, `${new Date().toISOString().replace(/[:.]/g, '-')}-${sha256(rels.join('\0')).slice(0, 8)}`);
    const manifest = { v: 1, repo, files: [] };
    for (const c of changes) {
      if (c.before) writeFileAtomic(path.join(snapshot, 'objects', sha256(c.before)), c.before);
      manifest.files.push({ path: c.rel, before: c.before ? sha256(c.before) : null, after: c.after === null ? null : sha256(Buffer.from(c.after, 'utf8')) });
    }
    writeFileAtomic(path.join(snapshot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    try { writeChanges(repo, changes, null); } catch (e) {
      restore(repo, changes);
      report.push({ kind: 'failed', id: null, path: null, why: `${e.message}; every file is back as it was` });
      return { ok: false, mode: 'snapshot', report };
    }
  }
  const at = new Date().toISOString();
  // sha = the approved draft's version; final_sha = the note as written (noteSha), which the rules
  // generator matches to count an active rule as in force. draft_text: the approved draft itself, so
  // with signed approvals the rules generator can prove the active note came from a signed version.
  const rows = todo.map((t) => ({ id: t.id, sha: t.sha, final_sha: noteSha(t.changes.find((c) => c.rel === t.target).after), draft_text: normalize(t.text), spoke: t.d.spoke, from: t.from, path: t.target, approver_id: t.d.approver_id, approver_name: t.d.approver_name,
    channel: t.d.channel, approved_at: t.d.at, superseded: t.superseded, ...(commit ? { commit } : { snapshot }), at }));
  withLock(ledger, () => fs.appendFileSync(ledger, rows.map((r) => `${JSON.stringify(r)}\n`).join('')));
  report.push(...todo.map((t) => line(t, 'promoted')));
  return { ok: !blocked, mode: isGit ? 'git' : 'snapshot', commit, snapshot, promoted: rows, report };
}

// Puts back the exact files a no-git promote changed: notes it wrote are removed, notes it moved or
// edited get their prior bytes. A file changed again since is refused (it would lose that change)
// unless force: true; nothing is restored then. ledger (optional) drops that run's promoted rows, so
// the drafts can be promoted again. Running it again changes nothing. roots (optional): the folders a
// snapshot may restore into (the install's vault and promote clone); any other is refused.
export function undoPromote(snapshotDir, { force = false, ledger, roots } = {}) {
  let m = null;
  try { m = JSON.parse(fs.readFileSync(path.join(snapshotDir, 'manifest.json'), 'utf8')); } catch { /* none */ }
  if (!m || !Array.isArray(m.files) || !m.repo) throw new Error(`no undo snapshot in ${snapshotDir}`);
  if (roots && !roots.some((r) => path.resolve(r) === path.resolve(String(m.repo)))) throw new Error(`the snapshot is for ${m.repo}, not this install's notes; nothing was restored`);
  const todo = []; const conflicts = []; let already = 0;
  for (const f of m.files) {
    const r = posix(f.path);
    if (!r || path.isAbsolute(r) || /^[A-Za-z]:/.test(r) || r.split('/').includes('..')) throw new Error(`not a path inside the repo: ${f.path}`);
    const abs = path.join(m.repo, r);
    const cur = readBuf(abs);
    const sha = cur ? sha256(cur) : null;
    let prior = null;
    if (f.before) {
      prior = readBuf(path.join(snapshotDir, 'objects', f.before));
      if (!prior || sha256(prior) !== f.before) throw new Error(`the snapshot copy of ${r} is missing or damaged; nothing was restored`);
    }
    if (sha === (f.before ?? null)) already++;
    else if (sha === (f.after ?? null) || force) todo.push({ abs, prior });
    else conflicts.push(r);
  }
  if (conflicts.length) throw new Error(`changed after the promote, so nothing was restored: ${conflicts.join(', ')}`);
  for (const t of todo) { if (t.prior) writeFileAtomic(t.abs, t.prior); else fs.rmSync(t.abs, { force: true }); }
  if (ledger) {
    withLock(ledger, () => {
      const keep = readRows(ledger).filter((r) => !r.snapshot || path.resolve(r.snapshot) !== path.resolve(snapshotDir)).map(({ _line, ...r }) => `${JSON.stringify(r)}\n`);
      writeFileAtomic(ledger, keep.join(''));
    });
  }
  return { restored: todo.length, already };
}
