// approvals.mjs: the one approvals log. Append-only JSONL under a file lock; one row per decision:
//   { v, id, sha, spoke, decision, channel, approver_id, approver_name, at, receipt }
// sha = sha256 of the note text with line endings LF and no BOM. An approval binds to the note id AND
// that sha: a note changed after it was approved needs a new approval. Only rows with an approver id
// count (latestDecision); rows without one, such as a 0.1.0 harvest tap saved as `by: telegram`, are
// read and reported by legacyUnnamed, never skipped silently and never counted.
// Who may approve is per install: approvals.approvers [{ channel, id, name }]; allow_any (default
// false) lets anyone the channel reaches approve, still recorded by id. Anyone else is refused.
// Requests: a card sent through a channel opens a request file named by a one-time nonce; a decision
// carrying that nonce must match the request's note and channel, and closes it. The row keeps the nonce.
// A row counts only while it still passes, at read time: its approver is on the list now, a channel
// that sends cards (telegram, chat, pane) carries its card's nonce, and a Telegram row matches a card
// this install sent (state/telegram-sent.jsonl). Chat is local only.
// SIGNED MODE (approvals.signing.required): the box can verify an approval but never make one. Only
// statements signed off the box (core/signed.mjs; cached in signed.jsonl by `approvals pull`) count,
// GitHub merges included (the signer reads the merge from GitHub against its own approver list and
// signs it: one trust root). Every log row is listed as not in force. The cache is verified again on
// every read; of two decisions on one version the later one (epoch, then seq) wins.
// OWNER ITEMS (approvals/owner/<id>.json): an owner setting change (kind config_change), a vouched
// import list (kind vouch) or a build (kind build: ONE approval for an initial build or an import, the
// plan and a sample shown, every note id and version bound by the manifest sha in its text). Each has
// one canonical text (ownerItemText) whose sha a person approves; the box re-renders the text from the
// stored item, so an edited item no longer matches. The text shows every value whole: no "<" from a value is on
// it, so nothing that hides <private> text can hide a part of it (0.2.5). A build's notes stay drafts until promote; a note
// changed after the approval is a new version, not covered, and waits on its own.
// verifyApprovals re-checks each decision against a source off this box where one exists and keeps
// the result in state/verify.json; unverifiedApprovals reads it back for the rules generator's warnings.
// Node 20+, standard library only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { CHANNELS } from './config.mjs';
import { dataDir, workDir } from './engine.mjs';
import { isValidId } from './ids.mjs';
import { PRIVATE_REMOVED, inFolders, isPrivateNote, isPrivatePath, listNotes, normalize, parseNote, placeholders, publicNote, stripPrivate, writeFileAtomic } from './notes.mjs';
import { folderFor } from './schema.mjs';
import { MAX_QUERY } from './search.mjs';
import { decide, logNormal } from './decide.mjs';
import { verifyStatement } from './signed.mjs';
import { changeFits, configSha } from './spoke.mjs';
import { namesLine } from './draft.mjs'; // draft.mjs and promote.mjs import this file too; none uses another while loading
import { ARCHIVE_DIR } from './promote.mjs';

export const DECISIONS = ['approve', 'reject'];
export const UNNAMED = 'unnamed, needs a named re-approval';
export const NONCE_RX = /^[A-Za-z0-9_-]{8,64}$/;
const SHA_RX = /^[0-9a-f]{64}$/;
const NONCE_REQUIRED = ['chat']; // the question-box answer is the only proof a person chose
const NONCE_CHANNELS = ['telegram', 'chat', 'pane']; // channels that send a card; a counted row carries its nonce
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export const noteSha = (text) => sha256(normalize(String(text)));
export const newNonce = () => crypto.randomBytes(12).toString('base64url');
export const signingRequired = (cfg) => cfg.approvals?.signing?.required === true;

// Everything the guard hook protects lives under dir.
export function approvalPaths(cfg, opts = {}) {
  const dir = path.join(workDir(cfg, opts), 'approvals');
  const state = path.join(dir, 'state');
  return { dir, log: path.join(dir, 'approvals.jsonl'), requests: path.join(dir, 'pending'), paneKeys: path.join(dir, 'pane-keys'), paneRegistered: path.join(dir, 'pane-keys', 'registered'), state,
    sent: path.join(state, 'telegram-sent.jsonl'), telegramOff: path.join(state, 'telegram-refused.json'), verify: path.join(state, 'verify.json'), signed: path.join(dir, 'signed.jsonl'), signer: path.join(state, 'signer.json'),
    owner: path.join(dir, 'owner'), closed: path.join(dir, 'owner', 'closed.jsonl') };
}
// Where a server's drafts and imports live: the agent's own clone (harvest.promote.repo) when set, the
// same tree promote reads; else the vault.
export const notesRoot = (cfg) => (cfg.mode === 'server' && cfg.harvest?.promote?.repo ? path.resolve(cfg.harvest.promote.repo) : cfg.vault);

// ---------- lock + append ----------
// ponytail: one lock file per log, stale after 30 s (a crashed writer); no fairness between waiters.
export function withLock(file, fn, { waitMs = 5000, staleMs = 30000 } = {}) {
  const lock = `${file}.lock`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const end = Date.now() + waitMs;
  for (;;) {
    try { fs.closeSync(fs.openSync(lock, 'wx')); break; } catch (e) {
      if (e.code !== 'EEXIST' && e.code !== 'EPERM') throw e;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > staleMs) { fs.rmSync(lock, { force: true }); continue; } } catch { continue; }
      if (Date.now() > end) throw new Error(`the approvals log is busy (${lock} is held); try again`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  try { return fn(); } finally { fs.rmSync(lock, { force: true }); }
}

// Whole lines, all in one write and one flush (0.2.5 review: a build's rows went one flush each, and a hook stopped half
// way left a part of them approved); a torn last line from a crash gets its newline first.
function appendRow(file, ...rows) {
  let torn = false;
  try { const st = fs.statSync(file); if (st.size) { const b = Buffer.alloc(1); const fd = fs.openSync(file, 'r'); try { fs.readSync(fd, b, 0, 1, st.size - 1); } finally { fs.closeSync(fd); } torn = b[0] !== 0x0a; } } catch { /* new file */ }
  const buf = Buffer.from(`${torn ? '\n' : ''}${rows.map((r) => `${JSON.stringify(r)}\n`).join('')}`);
  const fd = fs.openSync(file, 'a');
  try {
    for (let off = 0; off < buf.length;) off += fs.writeSync(fd, buf, off);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
}

// JSONL rows with their line numbers; .bad counts lines that are not JSON objects.
export function readRows(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { /* none yet */ }
  const rows = []; let bad = 0;
  text.split('\n').forEach((l, i) => {
    if (!l.trim()) return;
    try { const r = JSON.parse(l); if (r && typeof r === 'object' && !Array.isArray(r)) rows.push({ ...r, _line: i + 1 }); else bad++; } catch { bad++; }
  });
  rows.bad = bad;
  return rows;
}
export const readLog = (cfg, opts = {}) => readRows(approvalPaths(cfg, opts).log);

// ---------- who may approve ----------
const named = (v) => (typeof v === 'string' && v.trim() !== '') || (typeof v === 'number' && Number.isFinite(v));
const refuse = (reason) => ({ ok: false, reason });

export function checkApprover(cfg, channel, id, name) {
  if (!CHANNELS.includes(channel)) return refuse(`"${channel}" is not an approval channel (${CHANNELS.join(', ')})`);
  const on = cfg.approvals?.channels || [];
  if (on.length && !on.includes(channel)) return refuse(`the ${channel} channel is not in approvals.channels for this install`);
  if (!named(id)) return refuse(`this ${channel} decision has no approver id, so it is ${UNNAMED}`);
  const who = String(id).trim();
  const same = (a) => (channel === 'github' ? a.toLowerCase() === who.toLowerCase() : a === who); // GitHub logins ignore case
  const listed = (cfg.approvals?.approvers || []).find((a) => a.channel === channel && same(String(a.id).trim()));
  if (listed) return { ok: true, approver: { channel, id: who, name: listed.name } };
  if (cfg.approvals?.allow_any === true) return { ok: true, approver: { channel, id: who, name: named(name) ? String(name) : who } };
  return refuse(`${channel} user ${who}${named(name) ? ` (${name})` : ''} is not an approver for this install (${(cfg.approvals?.approvers || []).map((a) => `${a.name || a.id} on ${a.channel}`).join(', ') || 'nobody is named yet'}): someone who may approve here has to approve adding them to approvals.approvers`);
}

// ---------- nobody here can answer ----------
// Two ways a local install without signed approvals gets stuck. 'none' (0.2.4, FEWZHUN-105): nobody is named to approve,
// a config from before 0.2.3. 'here' (0.2.5, D11): people are named, but an approver is known by the computer's user
// name, so after a move to a computer with another one none of them can answer, not even the card that would fix it.
// The one way out of both is ONE card that adds the person at this computer (mayAnswerFirst), answered by them in the
// chat question box; every other approval stays refused until then.
export const noApprover = (cfg) => !signingRequired(cfg) && !(cfg.approvals?.approvers || []).length && cfg.approvals?.allow_any !== true;
export const firstApproverItem = (it) => it?.kind === 'pane_approver' || (it?.kind === 'config_change' && it.key === 'approvals.approvers');
// This computer's user: from the system, never from an environment variable (which a command could set).
const hereUser = (opts) => opts.user ?? os.userInfo().username;
const sameApprover = (a, b) => a?.channel === b?.channel && String(a?.id).trim() === String(b?.id).trim();
// Telegram as an install without signed approvals has it set up: its own bot (the token readable here, the chat known, and
// Telegram did not refuse the last card sent with that token to that chat within the hour) or a bridge to the client's bot,
// whose folders are here and which is not silent (the settings travel with the workspace; a bot that runs on the old
// computer does not).
// opts.telegramUnsure (telegram.recheck): Telegram could not be asked just now, so an earlier refusal opens nothing.
const HOUR = 36e5;
export function telegramReady(cfg, opts = {}) {
  const t = cfg.approvals?.telegram || {};
  if (t.mode === 'bridge') return [t.taps_file, t.sent_file, t.outbox_file].every((f) => typeof f === 'string' && !!f && fs.existsSync(path.dirname(f))) && !bridgeSilent(cfg, t, opts);
  if (t.mode !== 'bot' || t.chat_id == null || !t.token_file) return false;
  try { fs.accessSync(t.token_file, fs.constants.R_OK); } catch { return false; }
  if (opts.telegramUnsure) return true;
  try { const off = approvalPaths(cfg, opts).telegramOff; return fs.readFileSync(off, 'utf8') !== telegramSetup(cfg) || Date.now() - fs.statSync(off).mtimeMs > HOUR; } catch { return true; }
}
// Silent: since the last sign of life (a card it posted), two cards asked for a day or more apart were not posted, the later
// one for over an hour. One lost card is not enough (it stays open for good, while the bot may post every later one), nor
// is a weekend with the computer shut: the bot gets an hour with the next card first (0.2.5 review).
const bridgeSilent = (cfg, t, opts) => { const w = bridgeWaiting(cfg, t, opts).filter((x) => Date.now() - x > HOUR); return w.length > 1 && w.at(-1) - w[0] >= 24 * HOUR; };
// When the cards were asked for that the bridge has not posted since its last sign of life, oldest first.
function bridgeWaiting(cfg, t, opts) {
  const at = (s) => Date.parse(s) || 0;
  const sent = sentCards(cfg, opts); const posted = new Set([...sent.keys(), ...readRows(t.sent_file).map((r) => r.nonce)]);
  const cards = openRequests(cfg, opts).filter((r) => r.channel === 'telegram' && !r.via);
  const alive = [...[...sent.values()].map((r) => at(r.at)), ...cards.filter((r) => posted.has(r.nonce)).map((r) => at(r.created))].reduce((a, b) => Math.max(a, b), 0);
  return cards.filter((r) => !posted.has(r.nonce)).map((r) => at(r.created)).filter((x) => x > alive).sort((a, b) => a - b);
}
// Which bot token (by its file's time) and chat a refusal was about: a new one of either is tried again.
export const telegramSetup = (cfg) => { const t = cfg.approvals?.telegram || {}; let at = 0; try { at = fs.statSync(t.token_file).mtimeMs; } catch { /* no file */ } return JSON.stringify([t.token_file, at, String(t.chat_id)]); };
// Who can answer an approval, seen from this computer -> { user, listed, here, pane, elsewhere, open, quiet }.
// quiet: they can in Telegram, but the bridge bot left a card unposted for a day (quietHint says what to do).
// here: this user, in the chat. pane: this user, in a pane whose key is on record on this computer; it answers notes,
// builds and one-time permissions, never a setting or the card that adds a pane, so on its own it does not count as
// someone who can answer (0.2.5 review). elsewhere: the listed people who can answer in Telegram (a GitHub approver
// cannot: a merge approves notes, never a card). open: 'none' or 'here' (above) when nobody can, else null.
export function whoAnswers(cfg, opts = {}) {
  const user = hereUser(opts);
  const listed = cfg.approvals?.approvers || [];
  const on = cfg.approvals?.channels || [];
  const p = approvalPaths(cfg, opts);
  const keys = (d) => { try { return fs.readdirSync(d).some((f) => f.endsWith('.sha256')); } catch { return false; } };
  const here = checkApprover(cfg, 'chat', user).ok;
  const pane = checkApprover(cfg, 'pane', user).ok && (keys(p.paneKeys) || keys(p.paneRegistered));
  const elsewhere = (!on.length || on.includes('telegram')) && telegramReady(cfg, opts) ? listed.filter((a) => a.channel === 'telegram') : [];
  const stuck = cfg.mode === 'local' && !signingRequired(cfg) && cfg.approvals?.allow_any !== true && !here && !elsewhere.length;
  const quiet = !here && elsewhere.length > 0 && cfg.approvals.telegram.mode === 'bridge' && Date.now() - (bridgeWaiting(cfg, cfg.approvals.telegram, opts)[0] ?? Infinity) > 24 * HOUR;
  return { user, listed, here, pane, elsewhere, quiet, open: !stuck ? null : listed.length ? 'here' : 'none' };
}
// cmd: approverCommand(). The first run hands the bot one more card; once that waited an hour too, the bridge is silent.
export const quietHint = (w, cmd) => (w.quiet ? ` The bot that posts there has not posted a card it was given over a day ago. If it no longer runs and this is the owner's new computer, run ${cmd} (in the Bash tool, with the owner's name in place of THEIR NAME) now, and again after an hour or more: when the bot has not posted that one either, the question is asked here.` : '');
// The card that adds the person at this computer while nobody can answer: its approvers (everyone listed stays, this user
// is added for the chat, whatever was asked for) and what the card says about it. null when someone can answer.
export function firstApprovers(cfg, value, opts = {}) {
  const w = whoAnswers(cfg, opts);
  if (!w.open) return null;
  const want = [value].flat().filter((a) => a && typeof a === 'object');
  const me = { channel: 'chat', id: w.user };
  // The name: the one asked for, or already on the list, for this login; with nobody named yet, any name in the request
  // (the owner's own Telegram entry). On a new computer another person's name is never put on this login (0.2.5 review).
  const name = String([...want, ...w.listed].find((a) => sameApprover(a, me))?.name || (w.open === 'none' && want.find((a) => a.name)?.name) || w.user);
  return { value: [...(w.open === 'here' ? w.listed : want).filter((a) => !sameApprover(a, me)), { ...me, name }], first: firstFacts(cfg, w, name) };
}
// The other people a first-approver card adds: read from its value, so what the card says is what the yes does.
// A name or a text in a sentence that a person says yes to: between marks it can't hold itself, so it can't pass for a part of the
// sentence. Characters that do not show, or turn the text around, are written out. bare: a plain word stands without the marks.
const code = (c) => { const n = c.codePointAt(0).toString(16); return n.length > 4 ? `\\u{${n}}` : `\\u${n.padStart(4, '0')}`; };
export const quote = (v, max = Infinity) => { const t = String(v); return `\u201c${(t.length > max ? `${t.slice(0, max)}...` : t).replace(/"/g, "'").replace(/[\u201c-\u201f\u00ab\u00bb\u2033\u2036\u301d-\u301f\uff02\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, code)}\u201d`; };
export const bare = (v) => (/^[\w.@+-]{1,80}$/.test(String(v)) ? String(v) : quote(v, 80));
// A name as an item stores it: one line, none of the marks the answer is found by. A card and a question quote() it.
const oneLine = (s) => String(s).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\[fz:/gi, '(fz:').replace(/"/g, "'").trim();
const listed = (a) => `${quote(oneLine(a.name || a.id), 80)} (${a.channel}, ${bare(oneLine(a.id))})`;
export const alsoAdded = (it) => (it.first?.open === 'none' && Array.isArray(it.value) ? it.value.filter((a) => !sameApprover(a, { channel: 'chat', id: it.first.user })).map(listed) : []);
const firstFacts = (cfg, w, name) => ({ open: w.open, user: w.user, name: oneLine(name).slice(0, 80), now: w.listed.map(listed), ...(w.pane ? { pane: true } : {}),
  ...((cfg.approvals?.channels || []).length && !cfg.approvals.channels.includes('chat') ? { chat: true } : {}) });
export const firstFor = (cfg, name, opts = {}) => { const w = whoAnswers(cfg, opts); return w.open ? firstFacts(cfg, w, name) : null; };
// Whether the person at this computer may answer this card although they are not an approver: nobody can answer now, the
// card was made for exactly that, it adds this user, and it takes nobody off (an approval stops counting when its
// approver is taken off the list) nor adds anyone else next to people already named.
export function mayAnswerFirst(cfg, item, opts = {}) {
  const w = whoAnswers(cfg, opts);
  if (!w.open || !firstApproverItem(item) || (item.first === true ? 'none' : item.first?.open) !== w.open) return false;
  if (item.kind === 'pane_approver') return item.user === w.user;
  const next = Array.isArray(item.value) ? item.value : [];
  const isMe = (a) => sameApprover(a, { channel: 'chat', id: w.user });
  // This user may be on the list already, with the chat left out of approvals.channels: then the card turns the chat on.
  return w.listed.every((l) => next.some((a) => sameApprover(a, l))) && next.some(isMe) && (w.open === 'none' || next.every((a) => isMe(a) || w.listed.some((l) => sameApprover(a, l))));
}
// What session start and check say about it: whoAnswers() plus asked (such a card was made here before), refused (the
// person said no: remembered on this computer), waiting (the open card that can still be answered and applied) and
// stale (open ones that cannot: another setting changed since, or an older version made them).
export function firstAsk(cfg, opts = {}) {
  const w = whoAnswers(cfg, opts);
  const out = { ...w, asked: false, refused: false, waiting: null, stale: [] };
  if (!w.open) return out;
  let names = [];
  try { names = fs.readdirSync(approvalPaths(cfg, opts).owner).filter((f) => f.endsWith('.json')); } catch { return out; }
  const ids = new Set(names.map((f) => readOwnerItem(cfg, f.slice(0, -5), opts)).filter((it) => firstApproverItem(it) && (w.open === 'none' || it.first?.open === 'here')).map((it) => it.id));
  const usable = (it) => mayAnswerFirst(cfg, it, opts) && (it.kind !== 'config_change' || changeFits(cfg.file, it));
  const live = ownerItems(cfg, opts).filter((it) => ids.has(it.id));
  return { ...out, asked: ids.size > 0, refused: w.open === 'here' && closedOwnerItems(cfg, opts).some((r) => r.decision === 'reject' && ids.has(r.id) && readOwnerItem(cfg, r.id, opts)?.kind === 'config_change'), // a No to the pane's buttons is not "I am not the owner"
    waiting: live.find(usable) ?? null, stale: live.filter((it) => it.kind === 'config_change' && !usable(it)) };
}
// The command that makes that card, with the whole list in it, for the Bash tool. cli = this install's cli/fewzhun.mjs.
export const approverCommand = (w, cli, name = w.listed.find((a) => sameApprover(a, { channel: 'chat', id: w.user }))?.name ?? 'THEIR NAME') => `node "${cli.replace(/\\/g, '/')}" config propose approvals.approvers '${JSON.stringify([...w.listed.filter((a) => !sameApprover(a, { channel: 'chat', id: w.user })), { channel: 'chat', id: w.user, name }]).replace(/'/g, "'\\''")}'`;

// ---------- requests (one per card sent) ----------
const requestFile = (p, nonce) => path.join(p.requests, `${nonce}.json`);
export function openRequest(cfg, card, channel, { nonce = newNonce(), extra = {} } = {}, opts = {}) {
  if (!NONCE_RX.test(nonce)) throw new Error('bad nonce');
  if (!isValidId(card.id) || !SHA_RX.test(String(card.sha))) throw new Error('a request needs the note id and its sha');
  const req = { nonce, channel, id: card.id, sha: card.sha, spoke: card.spoke, title: card.title ?? card.id, created: new Date().toISOString(), shadow: card.shadow || [],
    ...(cfg.mode === 'local' ? { workspace: cfg.workspace } : {}), ...extra };
  writeFileAtomic(requestFile(approvalPaths(cfg, opts), nonce), `${JSON.stringify(req)}\n`);
  // 0.2.3 round 2 (premortem F2, EGM S-G1): a guard override keeps the nonces it was asked with; a grant counts only
  // for the answer to one of them (useGuardGrant).
  if (card.kind === 'guard_override') {
    const f = path.join(approvalPaths(cfg, opts).owner, `${card.id}.json`);
    try { const it = JSON.parse(fs.readFileSync(f, 'utf8')); if (it?.id === card.id && !(it.asked || []).some((a) => a.nonce === nonce)) writeFileAtomic(f, `${JSON.stringify({ ...it, asked: [...(it.asked || []), { nonce, channel }] })}\n`); } catch { /* no such item */ }
  }
  return req;
}
// The local workspace whose open request has this nonce, looked for in every workspace folder under this
// user's data folder (a local request names its workspace), so an answer given in a session outside the
// brain folder still reaches the install that asked. -> { workspace, dir } or null.
export function requestWorkspace(nonce, opts = {}) {
  if (!NONCE_RX.test(String(nonce ?? ''))) return null;
  let root; let dirs = [];
  try { root = path.join(dataDir(opts), 'workspaces'); dirs = fs.readdirSync(root); } catch { return null; }
  for (const d of dirs) {
    try {
      const req = JSON.parse(fs.readFileSync(path.join(root, d, 'approvals', 'pending', `${nonce}.json`), 'utf8'));
      if (typeof req.workspace === 'string' && req.workspace) return { workspace: req.workspace, dir: path.join(root, d) };
    } catch { /* not this workspace's */ }
  }
  return null;
}
export function readRequest(cfg, nonce, opts = {}) {
  if (!NONCE_RX.test(String(nonce ?? ''))) return null;
  try { return JSON.parse(fs.readFileSync(requestFile(approvalPaths(cfg, opts), nonce), 'utf8')); } catch { return null; }
}
export const closeRequest = (cfg, nonce, opts = {}) => { if (NONCE_RX.test(String(nonce ?? ''))) fs.rmSync(requestFile(approvalPaths(cfg, opts), nonce), { force: true }); };
// Every open request: [{ nonce, channel, id, sha, created, ... }].
export function openRequests(cfg, opts = {}) {
  const dir = approvalPaths(cfg, opts).requests;
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return []; }
  return names.map((f) => readRequest(cfg, f.slice(0, -5), opts)).filter(Boolean);
}

// ---------- record ----------
// d = { id, sha, spoke, decision, channel, approver_id, approver_name?, receipt, nonce? }
// -> { ok: true, row, duplicate? } or { ok: false, reason }. The same decision with the same receipt
// is recorded once (a channel re-read is harmless). opts = { env, platform, home } (where the log lives).
export function record(cfg, d = {}, opts = {}) {
  if (!DECISIONS.includes(d.decision)) return refuse('decision must be approve or reject');
  if (!isValidId(d.id)) return refuse(`"${d.id}" is not a note id`);
  if (!SHA_RX.test(String(d.sha))) return refuse('the note version (sha256) is missing, so the decision cannot be bound to what was read');
  if (!cfg.spokes || !Object.hasOwn(cfg.spokes, String(d.spoke))) return refuse(`no spoke called "${d.spoke}"`);
  const receipt = d.receipt;
  if (!(named(receipt) || (receipt && typeof receipt === 'object' && Object.keys(receipt).length))) return refuse(`the ${d.channel} decision has no receipt (message id, PR number, key fingerprint or nonce)`);
  if (NONCE_REQUIRED.includes(d.channel) && d.nonce == null) return refuse(`a ${d.channel} decision needs the nonce of the question that was asked`);
  if (d.channel === 'chat' && (cfg.mode === 'server' || signingRequired(cfg))) return refuse('chat approval is local only, and off when signed approvals are required');
  if (signingRequired(cfg)) return refuse(`signed approvals are required here: a ${d.channel} decision counts only as a statement signed off this box (fewzhun approvals pull)`);
  const who = checkApprover(cfg, d.channel, d.approver_id, d.approver_name);
  if (!who.ok) return who;
  const p = approvalPaths(cfg, opts);
  return withLock(p.log, () => {
    const dup = readRows(p.log).find((r) => r.channel === d.channel && r.id === d.id && r.sha === d.sha && r.decision === d.decision && JSON.stringify(r.receipt) === JSON.stringify(receipt) && String(r.nonce ?? '') === String(d.nonce ?? ''));
    if (dup) return { ok: true, duplicate: true, row: dup };
    let req = null;
    if (d.nonce != null) {
      req = readRequest(cfg, d.nonce, opts);
      if (!req) return refuse('no open request for that nonce: it was already decided, or never sent');
      if (req.channel !== d.channel || req.id !== d.id || req.sha !== d.sha || req.spoke !== d.spoke) return refuse('the answer does not match the note version that request was sent for');
    }
    const row = { v: 1, id: d.id, sha: d.sha, spoke: d.spoke, decision: d.decision, channel: d.channel,
      approver_id: who.approver.id, approver_name: who.approver.name, at: new Date().toISOString(), receipt, ...(d.nonce != null ? { nonce: String(d.nonce) } : {}),
      ...(d.verified_at ? { verified_at: String(d.verified_at) } : {}) };
    appendRow(p.log, row);
    if (req) {
      fs.rmSync(requestFile(p, d.nonce), { force: true });
      for (const s of req.shadow || []) logNormal(s, d.decision, { cfg, jev: opts }); // the person's decision next to Jev's shadow answer
    }
    return { ok: true, row };
  });
}

export const rowKey = (r) => `${r.id}\u0000${r.sha}\u0000${r.at}\u0000${r.channel}`;
const sameMsg = (a, b) => a != null && b != null && String(a) === String(b);

// The cards this install sent through Telegram (state/telegram-sent.jsonl): nonce -> { nonce, message_id, chat_id }.
export function sentCards(cfg, opts = {}) {
  const m = new Map();
  for (const r of readRows(approvalPaths(cfg, opts).sent)) if (NONCE_RX.test(String(r.nonce ?? '')) && !m.has(r.nonce)) m.set(r.nonce, r);
  return m;
}

// Why a named decision row does not count now, or null when it does. ctx = { sent: sentCards() }.
export function rowProblem(cfg, r, ctx = {}) {
  if (signingRequired(cfg)) return `signed approvals are required: an unsigned ${r.channel} decision is not in force${r.channel === 'github' ? ' (a merge counts once the signer has read and signed it: fewzhun approvals pull --pr <n>)' : ''}`;
  if (r.channel === VOUCHED) return named(r.approver_name) ? null : 'a vouched import with nobody named';
  const who = checkApprover(cfg, r.channel, r.approver_id);
  if (!who.ok) return who.reason;
  if (r.channel === 'chat' && cfg.mode === 'server') return 'chat approval is local only';
  if (NONCE_CHANNELS.includes(r.channel) && !NONCE_RX.test(String(r.nonce ?? ''))) return 'recorded without the nonce of the card it answers';
  if (r.channel === 'telegram') {
    const c = (ctx.sent || new Map()).get(String(r.nonce));
    if (!c || !sameMsg(c.message_id, r.receipt?.message_id)) return 'no card with that nonce and message id was sent by this install';
  }
  return null;
}

// ---------- signed statements (signed mode) ----------
// The cached statements that verify NOW, with a listed key, for this install: [{ stmt, sig, key_id }];
// .refused = [{ line, id, reason }] for the rest. The cache is untrusted; this is the check.
export function signedStatements(cfg, opts = {}) {
  const out = []; out.refused = [];
  for (const r of readRows(approvalPaths(cfg, opts).signed)) {
    const why = statementRefusal(cfg, r);
    if (typeof why === 'string') out.refused.push({ line: r._line, id: r.stmt?.note_id ?? null, reason: why }); else out.push({ stmt: r.stmt, sig: r.sig, key_id: why.key_id });
  }
  return out;
}
// A reason (string) the statement is refused, or { key_id } when a listed key signed it for this install.
function statementRefusal(cfg, it) {
  const sg = cfg.approvals?.signing || {};
  const v = verifyStatement(it?.stmt, it?.sig, sg.public_keys);
  if (!v.ok) return v.reason;
  return it.stmt.install === sg.install ? v : `issued for install ${it.stmt.install}, not ${sg.install}`;
}
// A verified statement as a decision row (sig: its signature, which a rules manifest records). The spoke
// is not signed, so it is null: promote takes it from where the draft sits.
export const fromStatement = ({ stmt, key_id, sig }) => ({ id: stmt.note_id, sha: stmt.note_sha, spoke: null, decision: stmt.decision, channel: stmt.channel,
  approver_id: stmt.approver_id, approver_name: stmt.approver_name, at: stmt.issued_at, nonce: stmt.nonce, receipt: { card_id: stmt.card_id, key_id }, signed: true,
  kind: stmt.kind, epoch: stmt.epoch, seq: stmt.seq, sig });
// Verified statements in decision order: epochs by their first issued_at, then seq within an epoch (a
// later decision on the same version wins even if the signer's clock moved back).
export function inOrder(items) {
  const start = new Map();
  for (const { stmt } of items) { const t = Date.parse(stmt.issued_at) || 0; if (!start.has(stmt.epoch) || t < start.get(stmt.epoch)) start.set(stmt.epoch, t); }
  return [...items].sort((a, b) => start.get(a.stmt.epoch) - start.get(b.stmt.epoch) || String(a.stmt.epoch).localeCompare(String(b.stmt.epoch)) || a.stmt.seq - b.stmt.seq);
}

// Adds pulled statements to the cache: each must verify (listed key, this install) first; one already
// cached (same signature) is skipped. items = [{ stmt, sig }] -> { added: [stmt], refused: [{ id, reason }], duplicate }.
export function cacheSigned(cfg, items, opts = {}) {
  const p = approvalPaths(cfg, opts);
  const res = { added: [], refused: [], duplicate: 0 };
  return withLock(p.signed, () => {
    const have = new Set(readRows(p.signed).map((r) => String(r.sig)));
    for (const it of items) {
      const why = statementRefusal(cfg, it);
      if (typeof why === 'string') { res.refused.push({ id: it?.stmt?.note_id ?? null, reason: why }); continue; }
      if (have.has(String(it.sig))) { res.duplicate++; continue; }
      appendRow(p.signed, { stmt: it.stmt, sig: it.sig });
      have.add(String(it.sig)); res.added.push(it.stmt);
    }
    return res;
  });
}

// id\0sha -> the latest decision that counts now. Unsigned: log order, each row re-checked (rowProblem).
// Signed: only verified statements, in order (inOrder); a vouch statement stands for each note on its
// list when the stored list still renders to the signed text.
export function decisionIndex(cfg, opts = {}) {
  let all;
  if (signingRequired(cfg)) {
    all = [];
    const closed = closedOwnerItems(cfg, opts); const took = new Set(); // the builds and lists with a yes so far
    for (const s of inOrder(signedStatements(cfg, opts))) {
      if (s.stmt.kind === 'note') all.push(fromStatement(s));
      else if (s.stmt.kind === 'vouch' || s.stmt.kind === 'build') {
        const item = readOwnerItem(cfg, s.stmt.note_id, opts);
        if (item?.kind === s.stmt.kind && noteSha(ownerItemText(item)) === s.stmt.note_sha && !cardHides(item, closed)) {
          // A No to the one card decides no single note: each is asked on its own then. A No after a yes takes that yes back.
          if (s.stmt.decision === 'approve') took.add(item.id); else if (!took.has(item.id)) continue;
          // Pulled but not applied yet (applySignedChanges closes it): looked at now, so an edited note never shows in between.
          const done = closed.find((r) => r.id === item.id && r.decision); const edited = done ? done.changed ?? [] : item.kind === 'vouch' ? editedSince(cfg, item.notes, opts).changed ?? [] : [];
          for (const n of item.notes) if (!edited.includes(n.id)) all.push({ ...fromStatement(s), id: n.id, sha: n.sha, [s.stmt.kind === 'vouch' ? 'vouched' : 'build']: s.stmt.note_id });
        }
      }
    }
  } else {
    const ctx = { sent: sentCards(cfg, opts) };
    // A build that ended in a No: rows an approval of it had written before it was cut off do not count (0.2.5 review).
    const no = new Set(closedOwnerItems(cfg, opts).filter((r) => r.decision === 'reject').map((r) => r.id));
    all = readLog(cfg, opts).filter((r) => named(r.approver_id) && DECISIONS.includes(r.decision) && !no.has(r.receipt?.build) && !rowProblem(cfg, r, ctx));
  }
  const m = new Map();
  for (const r of all) m.set(`${r.id}\u0000${r.sha}`, r);
  return m;
}

// The last decision that counts on exactly this note version, or null. opts.decisions: a decisionIndex
// already built (callers checking many notes).
export function latestDecision(id, sha, cfg, opts = {}) {
  return (opts.decisions || decisionIndex(cfg, opts)).get(`${id}\u0000${sha}`) ?? null;
}

// ---------- verify (receipts against a source off this box) ----------
// checkers = { <channel>: (cfg, row) -> { ok: true } | { ok: false, reason } | { ok: null, reason } (could
// not check now) }, from the adapters. Channels without one (chat, pane, import:vouched) are unverifiable.
// -> { verified: [row], failed: [{ row, reason }], unverifiable: [{ row, reason }], notInForce: [{ row,
// reason }] (rows that do not count now, and cached statements that do not verify), signed: [row]
// (signed mode: the statements that verify) }. Saved.
export async function verifyApprovals(cfg, checkers = {}, opts = {}) {
  const p = approvalPaths(cfg, opts);
  const out = { verified: [], failed: [], unverifiable: [], notInForce: [], signed: [] };
  const saved = {};
  const rows = readRows(p.log).filter((x) => named(x.approver_id) && DECISIONS.includes(x.decision));
  for (const r of rows) {
    const check = checkers[r.channel];
    let v;
    try { v = check ? await check(cfg, r) : { ok: null, reason: `the ${r.channel} channel has no record off this box to check` }; } catch (e) { v = { ok: null, reason: `could not check now (${e.message})` }; }
    if (v.ok === true) out.verified.push(r); else if (v.ok === false) out.failed.push({ row: r, reason: v.reason }); else out.unverifiable.push({ row: r, reason: v.reason });
    saved[rowKey(r)] = v.ok === true ? { status: 'verified' } : { status: v.ok === false ? 'failed' : 'unverifiable', reason: v.reason };
  }
  const ctx = { sent: sentCards(cfg, opts) };
  for (const r of rows) { const why = rowProblem(cfg, r, ctx); if (why) out.notInForce.push({ row: r, reason: why }); }
  if (signingRequired(cfg)) {
    const s = signedStatements(cfg, opts);
    out.signed = s.map(fromStatement);
    for (const x of s.refused) out.notInForce.push({ row: { id: x.id, channel: 'signed', at: `signed.jsonl line ${x.line}` }, reason: x.reason });
  }
  writeFileAtomic(p.verify, `${JSON.stringify({ v: 1, at: new Date().toISOString(), rows: saved }, null, 2)}\n`);
  return out;
}

// For each note id, its latest named approve row and what the last verify said about it.
// -> { failed: [{ id, reason }], unverified: [ids not verified (never checked, or nothing to check)],
//      none: [ids with no named approval in this log at all (made active outside promote)] }.
export function unverifiedApprovals(cfg, ids, opts = {}) {
  if (signingRequired(cfg)) return { failed: [], unverified: [], none: [] }; // only proven approvals count there
  const p = approvalPaths(cfg, opts);
  let rows = {};
  try { rows = JSON.parse(fs.readFileSync(p.verify, 'utf8')).rows || {}; } catch { /* never verified */ }
  const log = readRows(p.log).filter((r) => named(r.approver_id) && r.decision === 'approve');
  const out = { failed: [], unverified: [], none: [] };
  for (const id of ids) {
    const r = log.filter((x) => x.id === id).pop();
    if (!r) { out.none.push(id); continue; }
    const v = rows[rowKey(r)];
    if (v?.status === 'failed') out.failed.push({ id, reason: v.reason });
    // A local install without signing has no record off this computer for these, so no check could ever clear the warning.
    else if (v?.status !== 'verified' && !(cfg.mode === 'local' && ['chat', 'pane', VOUCHED].includes(r.channel))) out.unverified.push(id);
  }
  return out;
}

// ---------- server staged drafts ----------
// A server's nightly harvest stages drafts in <root>/staging/YYYY-MM-DD/NN-<id>.md (blocked/ is never
// read). They are only read here and by promote, never changed. Local installs have none.
export const stagingDir = (cfg) => (cfg.mode === 'server' && cfg.root ? path.join(cfg.root, 'staging') : null);
export function stagedDrafts(staging) {
  const out = [];
  if (!staging) return out;
  let days = [];
  try { days = fs.readdirSync(staging, { withFileTypes: true }).filter((d) => d.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(d.name)).map((d) => d.name).sort(); } catch { return out; }
  for (const day of days) {
    let files = [];
    try { files = fs.readdirSync(path.join(staging, day), { withFileTypes: true }).filter((f) => f.isFile() && /^\d{2,}-[a-z0-9-]+\.md$/.test(f.name)).map((f) => f.name).sort(); } catch { continue; }
    for (const f of files) {
      let buf;
      try { buf = fs.readFileSync(path.join(staging, day, f)); } catch { continue; }
      const text = buf.toString('utf8');
      out.push({ rel: `staging/${day}/${f}`, buf, text, fm: parseNote(text).fm, archived: false, spokes: [], staged: true });
    }
  }
  return out;
}

// A staged draft's spoke: the spoke whose folders hold <folder for its type>/<id>.md, or undefined.
export function stagedSpoke(cfg, fm, id) {
  const folder = folderFor(fm.type, cfg);
  return folder == null ? undefined : Object.keys(cfg.spokes || {}).find((s) => inFolders([folder, `${id}.md`].filter(Boolean).join('/'), cfg.spokes[s].folders));
}

// Draft notes with no decision that counts on their current version: the vault's, then a server's staged
// ones (opts.staging moves that folder; null = none). A staged draft's spoke is the spoke whose
// folders hold <folder for its type>/<id>.md; one with no such spoke is listed in .noSpoke. A draft
// without a valid id cannot be approved; those are listed in .noId. .approved: the ids of drafts whose current version was
// approved, which promote has not moved in yet. .cloudOnly: the notes that are online-only, so nobody knows whether they
// wait. .private: how many drafts are private (a private/ folder, or marked so): counted and never named, asked about or moved in
// (Joe, 12.31.26). opts also reaches listNotes (cloudOnly, env, platform).
export function pending(cfg, opts = {}) {
  const idx = opts.decisions || decisionIndex(cfg, opts);
  // A draft on an open build item at that version waits on the build's one approval instead.
  const onBuild = new Set(ownerItems(cfg, opts).filter((it) => it.kind === 'build').flatMap((it) => it.notes.map((n) => `${n.id}\u0000${n.sha}`)));
  // Not approved yet: a note on a build that is still open (rows of a yes that was cut off), or a staged draft promote has
  // moved in (it stays in staging for the record).
  const inAlready = new Set(readRows(path.join(workDir(cfg, opts), 'status', 'promoted.jsonl')).map((r) => `${r.id}\u0000${r.sha}`));
  const decided = (id, sha) => {
    const k = `${id}\u0000${sha}`; const d = idx.get(`${id}\u0000${sha}`);
    if (d?.decision === 'approve' && !onBuild.has(k) && !inAlready.has(k)) out.approved.push(id);
    return !!d || onBuild.has(k);
  };
  const titled = (text, id) => String(publicNote(text).fm.title || id); // shown in lists, so without its private words
  const out = []; const seen = new Set(); out.noId = []; out.noSpoke = []; out.approved = []; out.private = 0; const online = new Set();
  const root = notesRoot(cfg);
  for (const [spoke, sp] of Object.entries(cfg.spokes || {})) {
    const rels = listNotes(root, sp.folders, opts);
    for (const rel of rels.cloudOnly) online.add(rel);
    for (const rel of rels) {
      if (seen.has(rel) || rel.startsWith(`${ARCHIVE_DIR}/`)) continue; // promote looks at none in the archive
      seen.add(rel);
      let text;
      try { text = fs.readFileSync(path.join(root, rel), 'utf8'); } catch { continue; }
      const { fm } = parseNote(text);
      if (String(fm.status ?? '').trim().toLowerCase() !== 'draft') continue;
      if (isPrivatePath(rel) || isPrivateNote(fm)) { out.private++; continue; }
      const id = String(fm.id ?? '').trim();
      if (!isValidId(id)) { out.noId.push(rel); continue; }
      const sha = noteSha(text);
      if (!decided(id, sha)) out.push({ id, sha, spoke, path: rel, title: titled(text, id), text });
    }
  }
  for (const n of stagedDrafts(opts.staging === undefined ? stagingDir(cfg) : opts.staging)) {
    if (String(n.fm.status ?? '').trim().toLowerCase() !== 'draft') continue;
    if (isPrivateNote(n.fm)) { out.private++; continue; }
    const id = String(n.fm.id ?? '').trim();
    if (!isValidId(id)) { out.noId.push(n.rel); continue; }
    const spoke = stagedSpoke(cfg, n.fm, id);
    if (!spoke) { out.noSpoke.push(n.rel); continue; }
    const sha = noteSha(n.text);
    if (!decided(id, sha)) out.push({ id, sha, spoke, path: n.rel, title: titled(n.text, id), text: n.text, staged: true });
  }
  out.cloudOnly = [...online];
  return out;
}

// Notes adopted by `import` from a list a named person vouched for (already approved before Fewzhun):
// one row each, channel import:vouched, the person named as the approver, the list file's sha256 as
// the receipt. Never counted for a draft (the notes are written active); kept so who vouched is on record.
export const VOUCHED = 'import:vouched';
// The notes of a vouched list that no longer hold the version on it: edited before the owner's yes, so that yes is not about
// their text. They stay as they are, out of search, and the answer names them (EDITED); nothing asks for them by itself (Joe,
// 12.30.26): status: draft makes one an ordinary draft. An edit after the yes counts, as for any active note (search trusts
// the file). Read where the import wrote them: on a server the agent's clone. One that is not at its path any more is looked for by its id in the spoke's folders; one found nowhere is not covered either.
// shortcut: a note that is online-only, or on a list from before 0.2.5 (no path), counts as unchanged.
// -> { changed: [ids], gone: [those found nowhere], private: [those private now] } for the closed list, or {}.
export function editedSince(cfg, notes, { cloudOnly = placeholders, ...opts } = {}) {
  const root = notesRoot(cfg); const listed = notes.filter((n) => typeof n.path === 'string'); let away = []; const secret = new Set();
  try { away = cloudOnly(root, listed.map((n) => n.path), opts); } catch { /* cannot tell: read them */ }
  const at = (rel) => { try { const text = fs.readFileSync(path.join(root, rel), 'utf8'); const { fm } = parseNote(text); const id = String(fm.id ?? '').trim(); if (isPrivatePath(rel) || isPrivateNote(fm)) secret.add(id); return { id, sha: noteSha(text) }; } catch { return null; } };
  const moved = new Map(); // spoke -> id -> the versions in its folders; read once, and only when a note is not where it was
  const shas = (n) => {
    const here = at(n.path); if (here?.id === n.id) return [here.sha];
    if (!moved.has(n.spoke)) {
      const by = new Map(); const rels = listNotes(root, cfg.spokes?.[n.spoke]?.folders ?? [], { cloudOnly, ...opts });
      for (const x of rels.map(at)) if (x) by.set(x.id, [...(by.get(x.id) || []), x.sha]);
      moved.set(n.spoke, by);
    }
    return moved.get(n.spoke).get(n.id) || [];
  };
  const changed = []; const gone = [];
  for (const n of listed) { if (away.includes(n.path)) continue; const s = shas(n); if (!s.includes(n.sha)) changed.push(n.id); if (!s.length) gone.push(n.id); }
  const hidden = changed.filter((id) => secret.has(id));
  return { ...(changed.length ? { changed } : {}), ...(gone.length ? { gone } : {}), ...(hidden.length ? { private: hidden } : {}) };
}
// What an answer adds for them. row = the closed list ({ changed: every id the yes does not cover, gone: those found nowhere,
// private: those private now, with no word on how to bring them in }).
export const EDITED = ({ changed, gone = [], private: hidden = [] }) => {
  const ids = changed.filter((id) => !gone.includes(id) && !hidden.includes(id)); const one = ids.length === 1;
  return [...(ids.length ? [`${ids.join(', ')} ${one ? 'was' : 'were'} edited after the list was made, so this yes does not cover ${one ? 'it: unless it was approved before, it stays out of search. To ask for it, set status: draft in it' : 'them: unless approved before, they stay out of search. To ask for one, set status: draft in it'}; it then needs a yes of its own and promote, like any draft`] : []),
    ...(hidden.length ? [`${hidden.join(', ')} ${hidden.length === 1 ? 'is private now, so it stays' : 'are private now, so they stay'} out of search`] : []),
    ...(gone.length ? [`${gone.join(', ')} ${gone.length === 1 ? 'is' : 'are'} not in the spoke's folders any more, so this yes does not cover ${gone.length === 1 ? 'it' : 'them'}`] : [])].join('; ');
};
export function recordVouched(cfg, items, { by, listFile, listSha }, opts = {}) {
  if (!(typeof by === 'string' && by.trim())) throw new Error('a vouched import needs the name of the person who vouched (--vouched-by)');
  const p = approvalPaths(cfg, opts);
  const at = new Date().toISOString();
  return withLock(p.log, () => {
    appendRow(p.log, ...items.map((it) => ({ v: 1, id: it.id, sha: it.sha, spoke: it.spoke, decision: 'approve', channel: VOUCHED, approver_id: VOUCHED, approver_name: by.trim(), at, receipt: { list: listFile, sha256: listSha } })));
    return items.length;
  });
}

// A build's local approval (the chat's question box, a pane press: channel pane, or a tap: channel telegram): one approve row per
// note version on the item, with the answered request's nonce, under the person who answered.
export function recordBuild(cfg, item, approver, { nonce, receipt = {}, channel = 'chat' } = {}, opts = {}) {
  const p = approvalPaths(cfg, opts);
  const at = new Date().toISOString();
  return withLock(p.log, () => {
    appendRow(p.log, ...item.notes.map((n) => ({ v: 1, id: n.id, sha: n.sha, spoke: n.spoke, decision: 'approve', channel, approver_id: approver.id, approver_name: approver.name, at, receipt: { ...receipt, build: item.id, nonce }, nonce })));
    return item.notes.length;
  });
}

// ---------- owner items: setting changes, vouched lists and builds, approved like a note ----------
const OWNER_ID_RX = /^(cfg|vouch|build|guard|pane)-[0-9a-f]{12}$/;
const OWNER_PREFIX = { vouch: 'vouch', build: 'build', guard_override: 'guard', pane_approver: 'pane' };
// The manifest sha a build binds: every note id and version on it, one "<id> <sha>" line each.
export const buildManifestSha = (notes) => sha256(notes.map((n) => `${n.id} ${n.sha}\n`).join(''));
const J = (v) => JSON.stringify(v === undefined ? null : v);
// Card text version 3 (0.2.5, EGM M3 and plan P1). Signers up to 0.2.4 hide <private> text on every card, so a value with
// that tag in it hid the rest of what the owner approved. From card: 3 each "<" in a value is written \u003c (in a JSON
// value it still reads as "<"); a build's sample notes keep theirs, except a tag. Items stored without it, or with
// card: 2, render byte for byte as before, so an approval already signed over them still counts.
export const CARD = 3;
const noLt = (v) => String(v).replace(/</g, '\\u003c');
const noTag = (v) => String(v).replace(/<(?=\/?private>)/gi, '\\u003c');
// Whether an item nobody decided yet was made by an older version with a card that could hide text: it is closed (not
// listed, asked, applied or counted) and has to be proposed again. rows = closedOwnerItems().
export const cardHides = (it, rows) => !(it.card >= CARD) && /<private>/i.test(ownerItemText(it)) && !rows.some((r) => r.id === it.id && r.decision && !r.outdated);
export const OUTDATED = 'it was made by an older Fewzhun and its card could hide part of its text, so it was closed and nothing was applied; propose it again';
// What a card says when nobody can answer yet (firstApprovers): whose clicks it lets count, and who is on the list.
const firstLines = (f, e, also = []) => [...(f.open === 'here'
  ? [`Who may approve now: ${e(f.now.join('; '))}. None of them can answer ${f.pane ? 'a setting change ' : ''}from this computer.`,
    `Approving adds whoever uses this computer's login (${e(f.user)}) as ${e(quote(f.name))}, next to them. Nobody is taken off. Only the owner of this brain should approve this.`]
  : [`Nobody is named to approve here yet. Approving lets whoever uses this computer's login (${e(f.user)}) approve here, recorded as ${e(quote(f.name))}.`,
    ...(also.length ? [`It also lets these people approve here: ${e(also.join('; '))}.`] : [])]),
...(f.chat ? ['It also turns on answering in the chat, which this install had left out.'] : [])];
// The one text a person reads and approves for an item; its noteSha is what gets signed.
export function ownerItemText(it) {
  const e = it.card >= CARD ? noLt : String;
  const named = (n) => (it.card >= CARD && n.title ? ` (${e(n.title)})` : ''); // core/draft.mjs cardTitle
  if (it.kind === 'config_change') {
    return [`Fewzhun owner setting change ${it.id}`, `install: ${e(it.install)}`, `setting: ${it.key}`, `new value: ${e(J(it.value))}`, `old value: ${e(J(it.before))}`,
      `config file before the change: sha256 ${it.base_sha}`, ...(it.first ? firstLines(it.first, e, alsoAdded(it)) : []), ''].join('\n');
  }
  if (it.kind === 'guard_override') {
    return [`Fewzhun guard: allow one blocked call once ${it.id}`, `install: ${e(it.install)}`, ...(it.danger ? [`what it would do: ${e(it.danger)}`] : []), `tool: ${e(it.tool)}`, `folder: ${e(showText(it.cwd))}`, `call: ${e(showText(it.command))}`,
      `call sha256: ${it.command_sha}`, `why the guard blocked it: ${e(it.reason)}`, `Approving lets exactly this call run once, within ${GRANT_MS / 60000} minutes of the approval.`, ''].join('\n');
  }
  // 0.2.4 (FEWZHUN-112, approvals add-pane): the pane as an approver. The key's sha256 is in the text, so the approval
  // binds this person, this pane session and this key.
  if (it.kind === 'pane_approver') {
    const head = [`Fewzhun pane approver ${it.id}`, `install: ${e(it.install)}`, `person: ${e(it.name)} (this computer's user ${e(it.user)})`, `pane session: ${it.session}`, `pane key sha256: ${it.key_sha}`];
    // 0.2.5 (EGM S3, S18): whose clicks it counts, that it does not run out, and what Reject leaves as it was.
    if (it.card >= CARD) {
      return [...head, `Approving lets the Approve and Reject buttons in the Fewzhun pane record decisions on notes, builds and one-time guard permissions as ${e(quote(it.name))}, for whoever uses this computer's login.`,
        'It does not run out: it holds until the owner approves a setting change that takes this person off as a pane approver. Then a yes given in the pane that was not moved in yet stops counting; notes and rules already moved in stay until they are retired or replaced. It also turns the pane on if this install limits its approval channels.',
        'Rejecting adds nothing. A pane that was approved here before keeps working.',
        ...(it.first?.open === 'none' ? ['Nobody is named to approve here yet, so approving also names this person as the approver in the chat.'] : []),
        ...(it.first ? firstLines(it.first, e) : []), ''].join('\n');
    }
    return [...head,
      'Approving lets the Approve and Reject buttons in the Fewzhun pane record this person\'s decisions on notes, builds and one-time guard permissions. It adds the person as a pane approver, and turns the pane on if this install limits its approval channels.',
      // premortem fix 1: asked on an install with no approver at all (it.first), the same answer names the first chat approver (ruling 4).
      ...(it.first ? ['Nobody is named to approve here yet, so approving also names this person as the approver in the chat.'] : []), ''].join('\n');
  }
  if (it.kind === 'build') {
    // Card text version (0.2.4 premortem fix 2): an item made by 0.2.4 carries card: 2 and counts only the sample entries
    // that are notes (FEWZHUN-106). One without it was stored, and maybe signed, by 0.2.3: it renders byte for byte as then.
    const shown = it.card >= 2 ? it.sample.filter((s) => it.notes.some((n) => n.id === s.id)).length : it.sample.length;
    return [`Fewzhun initial build ${it.id}`, `install: ${e(it.install)}`, `spoke: ${it.spoke}`, `plan: ${e(it.plan)}`,
      `notes: ${it.notes.length}; manifest sha256: ${buildManifestSha(it.notes)}`,
      'Approving makes exactly these note versions count as approved (a note changed later is not covered; rules, conflicts and flagged notes are asked one by one):',
      it.notes.map((n) => `${n.id}${named(n)}`).join(', '), '', `Sample (${shown} of ${it.notes.length}):`, ...it.sample.flatMap((s) => [`=== ${s.id} ===`, (it.card >= CARD ? noTag(s.text) : s.text).replace(/\s+$/, '')]), ''].join('\n');
  }
  return [`Fewzhun vouched import ${it.id}`, `install: ${e(it.install)}`, `vouched for by: ${e(it.by)}`, `list file sha256: ${it.list_sha}`,
    'These notes were approved before Fewzhun. Approving makes exactly these versions count as approved:', ...it.notes.map((n) => `${n.id} ${n.sha}${named(n)}`), ''].join('\n');
}
export const installName = (cfg) => cfg.approvals?.signing?.install || (cfg.mode === 'local' ? path.basename(cfg.workspace) : 'server');
// item = { kind: 'config_change', key, value, before, base_sha }, { kind: 'vouch', by, list_sha, notes:
// [{ id, sha, spoke }] } or { kind: 'build', spoke, plan, notes: [{ id, sha, spoke }], sample: [{ id, text }] }
// -> the stored item with id, install, created, text and sha.
export function openOwnerItem(cfg, item, opts = {}) {
  const it = { ...item, card: CARD, id: `${OWNER_PREFIX[item.kind] || 'cfg'}-${crypto.randomBytes(6).toString('hex')}`, install: installName(cfg), created: new Date().toISOString() };
  writeFileAtomic(path.join(approvalPaths(cfg, opts).owner, `${it.id}.json`), `${JSON.stringify(it)}\n`);
  const text = ownerItemText(it);
  return { ...it, text, sha: noteSha(text) };
}
export function readOwnerItem(cfg, id, opts = {}) {
  if (!OWNER_ID_RX.test(String(id ?? ''))) return null;
  try { const it = JSON.parse(fs.readFileSync(path.join(approvalPaths(cfg, opts).owner, `${id}.json`), 'utf8')); return it?.id === id ? it : null; } catch { return null; }
}
// Items not decided yet (no row in owner/closed.jsonl), each with its text and sha.
export function ownerItems(cfg, opts = {}) {
  const p = approvalPaths(cfg, opts);
  const rows = readRows(p.closed);
  const closed = new Set(rows.map((r) => r.id));
  let names = [];
  try { names = fs.readdirSync(p.owner).filter((f) => f.endsWith('.json')).sort(); } catch { return []; }
  // A guard override nobody answered within a day is stale (premortem F14): it is no longer listed or asked.
  const stale = (it) => it.kind === 'guard_override' && !(Date.now() - Date.parse(it.created) < 864e5);
  return names.map((f) => readOwnerItem(cfg, f.slice(0, -5), opts)).filter((it) => it && !closed.has(it.id) && !stale(it) && !cardHides(it, rows)).map((it) => { const text = ownerItemText(it); return { ...it, text, sha: noteSha(text) }; });
}
// Writes the closing row for each open item cardHides() took out, so the owner is told about it once. -> their ids.
export function closeOutdated(cfg, opts = {}) {
  const p = approvalPaths(cfg, opts);
  const rows = readRows(p.closed);
  let names = [];
  try { names = fs.readdirSync(p.owner).filter((f) => f.endsWith('.json')).sort(); } catch { return []; }
  const out = names.map((f) => readOwnerItem(cfg, f.slice(0, -5), opts)).filter((it) => it && cardHides(it, rows) && !rows.some((r) => r.id === it.id)).map((it) => it.id);
  for (const id of out) closeOwnerItem(cfg, { id, outdated: true }, opts);
  return out;
}
// An open build shows its notes' titles and text, so it is closed when one of them is public nowhere any more: a private note is on no
// card (Joe, 12.31.26). A note whose version on the card is still in a public file of its spoke is fine. Else the build closes when a
// private file anywhere in the vault has the note's id, when a private part is in the public file now, or when the spoke has no such
// note (moved out, deleted). An ordinary edit closes nothing: the yes just does not cover it. When notes are online-only, or the
// folder is away (a drive, another git branch), a missing note says nothing, and the build stays. The other notes wait again.
// -> the builds closed this way that no person was told about: [{ id, spoke }] (tellClosed).
export function closePrivate(cfg, opts = {}) {
  const places = new Map(); const vaults = new Map(); const once = (m, key, make) => { if (!m.has(key)) m.set(key, make()); return m.get(key); };
  const read = (root, rel) => { try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return null; } };
  const idOf = (fm) => String(fm.id ?? '').trim();
  const privateIds = (root) => once(vaults, root, () => new Set(listNotes(root, [''], opts).filter(isPrivatePath).map((rel) => idOf(parseNote(read(root, rel) ?? '').fm))));
  // One spoke in one clone -> { open: id -> its public files' [{ sha, parts: a private part in it }], hidden: the ids marked private, unsure }.
  const placeOf = (root, spoke) => once(places, `${root}\0${spoke}`, () => {
    const folders = cfg.spokes?.[spoke]?.folders ?? []; const rels = listNotes(root, folders, opts); const open = new Map(); const hidden = new Set();
    const notes = [...rels.map((rel) => [rel, read(root, rel)]), ...stagedDrafts(opts.staging === undefined ? stagingDir(cfg) : opts.staging).map((n) => [n.rel, n.text])];
    for (const [rel, text] of notes) {
      if (text === null) continue;
      const { fm } = parseNote(text); const id = idOf(fm);
      if (isPrivatePath(rel) || isPrivateNote(fm)) hidden.add(id); else open.set(id, [...(open.get(id) || []), { sha: noteSha(text), parts: /<private>/i.test(text) }]);
    }
    return { open, hidden, unsure: rels.cloudOnly.length > 0 || !!rels.cloudError || !folders.some((f) => fs.existsSync(path.join(root, f))) };
  });
  for (const b of ownerItems(cfg, opts)) {
    if (b.kind !== 'build') continue;
    const root = b.repo || notesRoot(cfg); const at = placeOf(root, b.spoke);
    const unsure = at.unsure || (b.notes.length > 1 && !b.notes.some((n) => at.open.has(n.id) || at.hidden.has(n.id)));
    const gone = (n) => {
      const now = at.open.get(n.id);
      if (now?.some((x) => x.sha === n.sha)) return false;
      return at.hidden.has(n.id) || privateIds(root).has(n.id) || (now ? now.some((x) => x.parts) : !unsure);
    };
    if (b.notes.some(gone)) closeOwnerItem(cfg, { id: b.id, stale: true, private: true }, opts);
  }
  const rows = closedOwnerItems(cfg, opts);
  return rows.filter((r) => r.private === true && !rows.some((x) => x.id === r.id && x.told)).map((r) => ({ id: r.id, spoke: readOwnerItem(cfg, r.id, opts)?.spoke }));
}
export const tellClosed = (cfg, ids, opts = {}) => { for (const id of ids) closeOwnerItem(cfg, { id, told: true }, opts); };
// A setting card that can't be applied any more (changeFits) would be offered again and again, and each yes refused: it is
// closed, and the owner hears it with how to ask again. -> [{ id, key, value }].
export function closeStale(cfg, opts = {}) {
  const out = ownerItems(cfg, opts).filter((it) => it.kind === 'config_change' && !changeFits(cfg.file, it));
  for (const it of out) closeOwnerItem(cfg, { id: it.id, stale: true }, opts);
  return out.map(({ id, key, value }) => ({ id, key, value }));
}
// An approved pane_approver item's key (its sha256; the key itself stays with the pane): what `approvals decide
// --session <session>` checks from then on, press after press, until a newer approved item replaces it. Two cards of one
// session can wait at once: approved in either order, the key of the one asked last stays (0.2.5, EGM S18).
export function registerPaneKey(cfg, item, opts = {}) {
  const newer = closedOwnerItems(cfg, opts).some((r) => { const x = r.decision === 'approve' && r.id !== item.id ? readOwnerItem(cfg, r.id, opts) : null; return x?.kind === 'pane_approver' && x.session === item.session && x.created > item.created; });
  if (!newer) writeFileAtomic(path.join(approvalPaths(cfg, opts).paneRegistered, `${item.session}.sha256`), `${item.key_sha}\n`);
}
export const closeOwnerItem = (cfg, row, opts = {}) => withLock(approvalPaths(cfg, opts).closed, () => appendRow(approvalPaths(cfg, opts).closed, { ...row, at: new Date().toISOString() }));
export const closedOwnerItems = (cfg, opts = {}) => readRows(approvalPaths(cfg, opts).closed);

// ---------- the guard's "allow once" (0.2.3, owner item kind guard_override) ----------
// A call the guard blocked: { tool, cwd, command } where command is a shell call's text or another tool's input as
// JSON. Its sha256 binds the owner's approval to exactly that call in that folder. The guard writes each blocked call
// to approvals/guard/<sha>.json (Claude cannot write there); `fewzhun guard allow-once <sha>` opens the item from it.
export const GRANT_MS = 10 * 60 * 1000;
// Signed grants only: the signer's clock may run this far ahead of the box. The window still ends GRANT_MS after issued_at.
export const GRANT_SKEW_MS = 60 * 1000;
export const guardCall = (tool, cwd, input) => ({ tool: String(tool), cwd: String(cwd), command: ['Bash', 'PowerShell'].includes(tool) && typeof input?.command === 'string' ? input.command : JSON.stringify(input ?? {}) });
export const guardSha = (c) => sha256(JSON.stringify([c.tool, c.cwd, c.command]));
export const guardDir = (cfg, opts = {}) => path.join(approvalPaths(cfg, opts).dir, 'guard');
// Text as one JSON string with every character outside printable ASCII escaped, so a hidden or right-to-left
// character cannot make the shown call read differently from the one that runs.
export const showText = (s) => JSON.stringify(String(s)).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
// True (and the grant is used up) when a guard_override item for exactly this call was approved by a person's own
// answer (question box or pane: a closed row with that channel) within GRANT_MS and not used yet. The item's text must
// still render to the approved version. The use is recorded in owner/closed.jsonl, the item's approval history.
export function useGuardGrant(cfg, call, opts = {}) {
  if (signingRequired(cfg)) return useSignedGrant(cfg, call, opts); // chat and pane are off there: only the signer's statement grants
  const p = approvalPaths(cfg, opts);
  const sha = guardSha(call);
  const now = opts.now ?? Date.now();
  return withLock(p.closed, () => {
    const rows = readRows(p.closed);
    let names = [];
    try { names = fs.readdirSync(p.owner).filter((f) => /^guard-[0-9a-f]{12}\.json$/.test(f)); } catch { return false; }
    for (const f of names) {
      const it = readOwnerItem(cfg, f.slice(0, -5), opts);
      if (it?.kind !== 'guard_override' || it.command_sha !== sha || guardSha(it) !== sha) continue;
      // 0.2.3 round 2 (premortem F2, EGM S-G1): exactly one decision on the item, the person's approve through chat or the
      // pane, an approver listed now, the answer to a request this item was asked with (its nonce and channel), with the
      // receipt that channel writes (the question box's tool call, the pane key's fingerprint).
      const decided = rows.filter((r) => r.id === it.id && r.decision);
      const ok = decided.length === 1 ? decided[0] : null;
      const fair = ok && ok.decision === 'approve' && ['chat', 'pane'].includes(ok.channel) && ok.sha === noteSha(ownerItemText(it))
        && NONCE_RX.test(String(ok.nonce ?? '')) && (it.asked || []).some((a) => a.nonce === ok.nonce && a.channel === ok.channel)
        && checkApprover(cfg, ok.channel, ok.approver_id).ok
        && (ok.channel === 'chat' ? typeof ok.receipt?.tool_use_id === 'string' && ok.receipt.tool_use_id !== '' : /^[0-9a-f]{16}$/.test(String(ok.receipt?.key_fp ?? '')));
      if (!fair) continue;
      const age = now - Date.parse(ok.at);
      if (!(age >= 0 && age <= GRANT_MS) || rows.some((r) => r.id === it.id && r.used)) continue;
      appendRow(p.closed, { id: it.id, used: true, command_sha: sha, at: new Date(now).toISOString() });
      return true;
    }
    return false;
  });
}
// 0.2.4 (FEWZHUN-108), signed approvals: the grant is the signer's own guard_override statement, pulled into the cache
// and verified again here (a listed key, this install). It must be the last decision on that override, an approve of
// the text the stored item still renders to, the answer to a card this box sent for it (its nonce), issued within
// GRANT_MS, and not used yet. So an unsigned row, a statement changed after signing, one for another call or install,
// and a second run are all refused. The use is recorded in owner/closed.jsonl.
function useSignedGrant(cfg, call, opts = {}) {
  const p = approvalPaths(cfg, opts);
  const sha = guardSha(call);
  const now = opts.now ?? Date.now();
  return withLock(p.closed, () => {
    const g = signedGrants(cfg, { ...opts, now }).find((x) => x.sha === sha && x.age >= -GRANT_SKEW_MS && x.age <= GRANT_MS);
    if (!g) return false;
    appendRow(p.closed, { id: g.id, used: true, command_sha: sha, at: new Date(now).toISOString(), epoch: g.stmt.epoch, seq: g.stmt.seq });
    return true;
  });
}
// Every signed permission not used yet, run out or not: [{ id, sha (the call's), stmt, age (ms since the signer signed) }].
export function signedGrants(cfg, opts = {}) {
  if (!signingRequired(cfg)) return [];
  const now = opts.now ?? Date.now();
  const rows = readRows(approvalPaths(cfg, opts).closed);
  const spent = new Set(rows.filter((r) => r.used).map((r) => r.id));
  const last = new Map();
  for (const s of inOrder(signedStatements(cfg, opts))) if (s.stmt.kind === 'guard_override') last.set(s.stmt.note_id, s.stmt);
  const out = [];
  for (const [id, stmt] of last) {
    const it = readOwnerItem(cfg, id, opts);
    if (!it || it.kind !== 'guard_override' || guardSha(it) !== it.command_sha || spent.has(id) || cardHides(it, rows)) continue;
    if (stmt.decision !== 'approve' || stmt.note_sha !== noteSha(ownerItemText(it))) continue;
    if (!(it.asked || []).some((a) => a.nonce === stmt.nonce && a.channel === 'telegram')) continue;
    out.push({ id, sha: it.command_sha, stmt, age: now - Date.parse(stmt.issued_at) });
  }
  return out;
}
// 0.2.4 (FEWZHUN-111): the guard's blocked-call records (approvals/guard/<sha>.json) older than GUARD_KEEP_MS are
// removed on a normal run (the guard's next block, any command-line run). A record whose call an allow-once still
// waits on (an override opened within the last day, not rejected and not used) is kept. -> how many were removed.
export const GUARD_KEEP_MS = 864e5;
export function pruneGuardRecords(cfg, opts = {}) {
  const dir = guardDir(cfg, opts);
  const now = opts.now ?? Date.now();
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return 0; }
  if (!names.length) return 0;
  const p = approvalPaths(cfg, opts);
  const over = new Set(readRows(p.closed).filter((r) => r.used || r.decision === 'reject').map((r) => r.id));
  const waiting = new Set();
  let items = [];
  try { items = fs.readdirSync(p.owner).filter((f) => /^guard-[0-9a-f]{12}\.json$/.test(f)); } catch { /* none */ }
  for (const f of items) {
    const it = readOwnerItem(cfg, f.slice(0, -5), opts);
    if (it?.kind === 'guard_override' && !over.has(it.id) && now - Date.parse(it.created) < 864e5) waiting.add(String(it.command_sha));
  }
  let n = 0;
  for (const f of names) {
    if (waiting.has(f.slice(0, 64))) continue;
    try { if (now - fs.statSync(path.join(dir, f)).mtimeMs > GUARD_KEEP_MS) { fs.rmSync(path.join(dir, f), { force: true }); n++; } } catch { /* gone */ }
  }
  return n;
}
// Takes a note out of the open build it is on, so it can be decided alone: the build is stored again
// without it (a new version, so an answer to the old build question records nothing; emptied, it is
// closed) and the note waits to be asked one by one. Not on a signed install, where the signer decides a
// build. -> the build's id, or null when the note is on no open build.
export function takeOutOfBuild(cfg, id, opts = {}) {
  if (signingRequired(cfg)) throw new Error('a build on a signed install is decided at the signer; a note cannot be taken out of it here');
  const it = ownerItems(cfg, opts).find((x) => x.kind === 'build' && x.notes.some((n) => n.id === id));
  if (!it) return null;
  const { text, sha, ...stored } = it;
  const notes = stored.notes.filter((n) => n.id !== id);
  writeFileAtomic(path.join(approvalPaths(cfg, opts).owner, `${it.id}.json`), `${JSON.stringify({ ...stored, notes, sample: stored.sample.filter((s) => s.id !== id) })}\n`);
  if (!notes.length) closeOwnerItem(cfg, { id: it.id, emptied: true }, opts);
  return it.id;
}

// Rows that decided something without naming who: this log's own, the 0.1.0 server harvest's
// approvals and taps files, and a Telegram bridge's taps file. -> [{ source, line, id, decision, by, at, reason }].
export function legacyUnnamed(cfg, opts = {}) {
  const files = [approvalPaths(cfg, opts).log];
  if (cfg.mode === 'server' && cfg.root) files.push(path.join(cfg.root, 'staging', 'approvals.jsonl'), cfg.harvest?.taps_file || path.join(cfg.root, 'staging', 'taps.jsonl'));
  if (cfg.approvals?.telegram?.taps_file) files.push(cfg.approvals.telegram.taps_file);
  const out = [];
  for (const file of [...new Set(files.map((f) => path.resolve(f)))]) {
    for (const r of readRows(file)) {
      if (named(r.approver_id) || named(r.tapper_id) || !DECISIONS.includes(r.decision)) continue;
      out.push({ source: file, line: r._line, id: r.id ?? null, decision: r.decision, by: r.by ?? null, at: r.at ?? r.ts ?? null, reason: UNNAMED });
    }
  }
  return out;
}

// ---------- the card ----------
// A draft { id, spoke, title, text, path? } -> the card every channel sends: the full note, its
// version, the closest shown note in that spoke, and Jev's relation / contradicts answers as a
// suggestion only (shadow: nothing acts on them, and a person confirms any supersedes).
// searcher = createSearch(cfg, ...) ({ search, read }); without one the card has no suggestion.
// The shadow row ids ride on the request, so the person's decision is logged next to them (in the
// install's default shadow log; jev = decide's options, also where that log lives).
// draft.blocked: why promote would refuse it even after a yes (promote.mjs refusals), said on the card.
export async function buildCard(cfg, draft, { searcher, jev = {} } = {}) {
  const { fm, body } = publicNote(draft.text); // the search below is a model too, and Jev another
  const title = stripPrivate(draft.title || fm.title || draft.id);
  const card = { id: draft.id, sha: noteSha(draft.text), spoke: draft.spoke, path: draft.path, ...(draft.staged ? { staged: true } : {}), title, text: draft.text, names: namesLine(cfg, draft, jev), blocked: draft.blocked || '', closest: null, suggestion: null, shadow: [] };
  if (!searcher) return card;
  const q = `${title} ${body}`.split(PRIVATE_REMOVED).join(' ').replace(/\s+/g, ' ').trim().replace(/^-+\s*/, '').slice(0, MAX_QUERY);
  let res = null;
  try { res = q ? await searcher.search(q, { spokes: [draft.spoke], limit: 3 }) : null; } catch { res = null; }
  const hit = res?.ok ? res.hits.find((h) => h.id !== draft.id && h.path !== draft.path) : null;
  const near = hit ? searcher.read(hit.path, { spoke: draft.spoke }) : null;
  if (!near?.ok) return card;
  card.closest = { id: near.id, title: near.title, path: near.path };
  const state = { draft: { title, body }, closest: { title: near.title, body: parseNote(near.text).body } };
  const rel = await decide('relation', state, { cfg, jev });
  const con = await decide('contradicts', state, { cfg, jev });
  card.shadow = [rel.id, con.id].filter(Boolean);
  const said = [];
  if (rel.jev && !rel.jev.error) said.push(`${rel.jev.answer} of "${near.title}" (${rel.jev.confidence.toFixed(2)})`);
  if (con.jev && !con.jev.error) said.push(`contradicts it: ${con.jev.answer ? 'yes' : 'no'} (${con.jev.confidence.toFixed(2)})`);
  if (said.length) card.suggestion = `Suggestion only, nothing acts on it: Jev reads this as ${said.join('; ')}. A person confirms any supersedes.`;
  return card;
}

// The card as plain text: what a person reads before deciding. card.plain (the chat's card unless
// --details): the title, spoke, note text and what it replaces; else the whole note, frontmatter too.
export const cardText = (card) => {
  const { fm, body } = publicNote(card.text);
  const sup = String(fm.supersedes ?? '').trim();
  return [...(card.plain ? [`${card.title}`, `spoke ${card.spoke}`, '', body.trim(), '', `Replaces: ${/^(|null|~)$/i.test(sup) ? 'nothing, it is a new note' : sup}`]
    : [`${card.title}`, `spoke ${card.spoke} | id ${card.id} | version ${card.sha.slice(0, 12)}`, '', card.text.replace(/\s+$/, '')]),
  ...(card.blocked ? ['', card.blocked] : []), ...(card.names ? ['', card.names] : []), ...(card.closest ? ['', `Closest existing note: ${card.closest.title} (${card.closest.id})`] : []), ...(card.suggestion ? ['', card.suggestion] : [])].join('\n');
};
