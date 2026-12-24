// telegram.mjs: approve with a tap in Telegram. Config approvals.telegram:
//   own bot: { mode: "bot", token_file, chat_id }  The client's own bot token, read from a file
//            only they can read; it is never logged or put in an error. Cards go out with
//            sendMessage (the FULL note, split when long) and Approve / Reject buttons on the last
//            part; taps come back through getUpdates, with the offset kept in the approvals state.
//   bridge:  { mode: "bridge", taps_file, outbox_file, sent_file }  A bot the client already runs
//            posts the cards Fewzhun appends to outbox_file, writes { nonce, message_id, chat_id? } to
//            sent_file for each card it posted, and each tap to taps_file: { id, sha, spoke, decision,
//            tapper_id, tapper_name?, message_id, chat_id?, nonce } (references/approvals.md). A tap
//            counts only with the card's nonce AND the message id of a card this install sent; others
//            are refused and reported. A tap row without tapper_id is unnamed: it is reported by core
//            legacyUnnamed and never counted. Taps are read from a saved offset, so each is judged once.
// Sent cards (both modes) go in this install's own log, approvals/state/telegram-sent.jsonl, one row
// per nonce (the first message id wins); verify() re-checks a recorded decision against it.
// The tapper's Telegram user id is checked against approvals.approvers; the message id is the receipt.
// Own bot and bridge are NOT safe against root on the box: anything running as root can write a tap or a log
// row. They are for local installs and installs without signed approvals.
//   signer:  approvals.signing.required: the box talks ONLY to approvals.signing.signer_url (signer/:
//            the n8n workflow or the local signer). send() posts each card (POST /card with the
//            install's request token) carrying the FULL note text (line endings LF); the signer
//            computes the version itself, shows the person only what it derives from that text
//            (<private> parts as a visible marker), posts it to Telegram with ITS OWN bot, checks the
//            tapper against ITS OWN approver list and signs a statement with a key the box never holds.
//            An open card is never sent twice for the same note version; a card older than
//            approvals.signing.card_days is offered once more, then left (an explicit --id sends it).
//            collect() pulls the signed statements (GET /approvals?install=&since=), verifies each and
//            caches it (core cacheSigned); a new signer epoch (a reset signer) or a gap in the
//            statements' seq makes it read from the start again. github() asks the signer to read a
//            merged PR and sign it; alert() passes a failure line to the signer. Nothing here records
//            a decision itself.
// Own bot and bridge cards have <private> text removed before they leave (core stripPrivate); the
// version (sha) stays the whole note's.
import fs from 'node:fs';
import path from 'node:path';
import { NONCE_RX, approvalPaths, cacheSigned, cardText, checkApprover, closeOwnerItem, closeRequest, newNonce, openRequest, openRequests, readRequest, readRows, sentCards, signedStatements, signingRequired, telegramReady, telegramSetup } from '../core/approvals.mjs';
import { normalize, stripPrivate, writeFileAtomic } from '../core/notes.mjs';

export { sentCards };

export const name = 'telegram';
export const MAX_TEXT = 4000; // Telegram allows 4096 per message; room for the part marker
const TAP_RX = /^fz:([A-Za-z0-9_-]{8,64}):([ar])$/;
const tg = (cfg) => cfg.approvals?.telegram || {};

export function detect(cfg, env, opts = {}) {
  const sg = cfg.approvals?.signing || {};
  if (signingRequired(cfg)) { try { fs.accessSync(sg.token_file, fs.constants.R_OK); return !!sg.signer_url; } catch { return false; } }
  return telegramReady(cfg, opts);
}

function readToken(cfg) {
  let tok = '';
  try { tok = fs.readFileSync(tg(cfg).token_file, 'utf8').trim(); } catch (e) { throw new Error(`approvals.telegram.token_file cannot be read (${e.code || 'error'})`); }
  if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(tok)) throw new Error('approvals.telegram.token_file does not hold a bot token (digits, a colon, then the secret)');
  return tok;
}

// The real Bot API call: the only place a request leaves. The token never leaves in an error.
export function botTransport(tok, timeoutMs = 20000) {
  return async (method, params) => {
    let res; let j = null;
    try {
      res = await fetch(`https://api.telegram.org/bot${tok}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params), signal: AbortSignal.timeout(timeoutMs) });
      j = await res.json().catch(() => null);
    } catch (e) { throw new Error(`Telegram ${method} unreachable: ${String(e?.message || e).split(tok).join('<token>')}`); }
    // code: only from Telegram's own answer, never from a page something in between sent (a web filter's 403).
    if (!j?.ok) throw Object.assign(new Error(`Telegram ${method} failed (HTTP ${res.status}${j?.description ? `: ${String(j.description).split(tok).join('<token>')}` : ''})`), { code: j?.ok === false ? j.error_code : undefined });
    return j.result;
  };
}

// Splits at a line break when one is near the limit; never loses a character.
export function splitText(text, max = MAX_TEXT) {
  const parts = [];
  let rest = String(text);
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n', max);
    if (cut < max / 2) cut = max;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  parts.push(rest);
  return parts.length > 1 ? parts.map((p, i) => `(${i + 1}/${parts.length})\n${p}`) : parts;
}

// ---------- the signer (signed approvals) ----------
// One HTTPS call to the signer with the install's request token (approvals.signing.token_file). The
// token lets the box ask for cards and read statements; it cannot sign anything. Never put in an error.
async function signerCall(cfg, method, pathq, body, opts = {}) {
  const sg = cfg.approvals?.signing || {};
  if (!sg.signer_url) throw new Error('approvals.signing.signer_url is not set (where the off-box signer answers)');
  let tok = '';
  try { tok = fs.readFileSync(sg.token_file, 'utf8').trim(); } catch (e) { throw new Error(`approvals.signing.token_file cannot be read (${e.code || 'error'})`); }
  if (!tok) throw new Error('approvals.signing.token_file is empty (the request token signer/keygen.mjs printed)');
  const scrub = (s) => String(s).split(tok).join('<token>');
  let res; let j = null;
  try {
    res = await (opts.fetch || globalThis.fetch)(`${sg.signer_url}${pathq}`, { method, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
    j = await res.json().catch(() => null);
  } catch (e) {
    // sent: the call may have arrived although no answer came back (a timeout, a dropped connection), so what it asked for may have happened.
    throw Object.assign(new Error(`the signer at ${sg.signer_url} is not answering (${scrub(e?.message || e)})`), { sent: !['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(e?.cause?.code) });
  }
  if (res.status !== 200 || !j || typeof j !== 'object') throw Object.assign(new Error(`the signer answered HTTP ${res.status}${j?.error ? `: ${scrub(j.error)}` : ''}`), { status: res.status, sent: res.status === 200 || res.status >= 500 });
  return j;
}
const DAY = 86400000;
const signerState = (cfg, opts) => { try { return JSON.parse(fs.readFileSync(approvalPaths(cfg, opts).signer, 'utf8')) || {}; } catch { return {}; } };
const saveSignerState = (cfg, opts, s) => writeFileAtomic(approvalPaths(cfg, opts).signer, `${JSON.stringify(s)}\n`);
// items: cards with { id, sha, text, kind? ('note'; or an owner item: config_change, vouch), retire? (a
// rule in force: the signer asks "Retire rule <id>?") }. Each goes
// once: an open card of the signer's current epoch for the same kind, id and version is not sent again
// until it is card_days old; then it is offered once more (offer 2) and after that only when force
// (an explicit --id). -> [{ id, nonce, card_id }], .skipped [{ id, reason }], .problems [{ what, reason, outdated?, unsure? }].
// 0.2.5 (EGM S6): the request is written BEFORE the card is posted. When the signer's reply is lost the owner may have
// the card anyway, and their approval must still match a card this box asked for; such a problem is `unsure`, and the
// next try sends the same card under the same nonce (the signer answers with the one it has). outdated (EGM S9): the
// signer refused the card itself (HTTP 400), which for an owner card means it does not know that kind yet.
const KIND_NAME = { config_change: 'an owner setting change', vouch: 'a vouched import', build: 'a build', guard_override: 'a one-time guard permission' };
// 0.2.5 review: a card named again (force) goes out again as the same request, and the signer posts the card it has once
// more (it had been stored, and maybe never delivered). decided: the owner had answered that request already.
const MAX_CARD = 200000; // characters; the signer refuses more
async function signerSend(cards, cfg, opts) {
  const sg = cfg.approvals.signing;
  const out = []; out.skipped = []; out.problems = [];
  const st = signerState(cfg, opts);
  const now = opts.now ? opts.now() : Date.now();
  const open = openRequests(cfg, opts).filter((r) => r.channel === 'telegram' && r.via === 'signer');
  for (const c of cards) {
    const kind = c.kind || 'note';
    const mine = open.filter((r) => (r.kind || 'note') === kind && r.id === c.id && r.sha === c.sha && (!st.epoch || r.epoch === st.epoch)).sort((a, b) => (a.offer || 1) - (b.offer || 1));
    const last = mine.at(-1);
    const fresh = !!last && now - Date.parse(last.created) < (sg.card_days || 7) * DAY;
    // The request to send again: one that was posted and never confirmed, or an open card named again.
    const lost = mine.find((r) => !r.card_id) || (fresh && opts.force ? last : undefined);
    const text = normalize(String(c.text));
    if (text.length > MAX_CARD) { out.problems.push({ what: `card ${c.id}`, reason: `the card is too long to send (${text.length} characters; a card holds at most 200,000), so nothing reached the owner. ${c.kind === 'build' ? 'The card was taken back and its notes wait again: build them in smaller parts' : c.kind === 'vouch' ? 'Undo this import and bring the notes in in smaller parts' : 'Shorten it and ask again'}` }); if (c.kind === 'build') closeOwnerItem(cfg, { id: c.id, too_long: true }, opts); continue; }
    let offer = lost?.offer || 1;
    if (last && !lost) {
      if (fresh) { out.skipped.push({ id: c.id, reason: `a card for this version is already open (sent ${last.created})` }); continue; }
      if ((last.offer || 1) >= 2 && !opts.force) { out.skipped.push({ id: c.id, reason: 'its card expired twice; send it again by naming it (--id)' }); continue; }
      offer = opts.force ? 1 : (last.offer || 1) + 1;
      for (const r of mine) closeRequest(cfg, r.nonce, opts);
    }
    const nonce = lost?.nonce || newNonce();
    const onRecord = (card_id, epoch) => openRequest(cfg, c, 'telegram', { nonce, extra: { card_id, via: 'signer', kind, epoch: epoch ?? null, offer, created: lost?.created ?? new Date(now).toISOString() } }, opts);
    onRecord(lost?.card_id ?? null, st.epoch);
    const maybe = (reason) => out.problems.push({ what: `card ${c.id}`, reason: `${reason}; the card may have reached the owner all the same`, unsure: true });
    let r;
    try { r = await signerCall(cfg, 'POST', '/card', { install: sg.install, kind, note_id: c.id, note_sha: c.sha, text, nonce, ...(c.retire ? { retire: true } : {}) }, opts); } catch (e) {
      if (e.sent) { maybe(e.message); continue; }
      if (!lost) closeRequest(cfg, nonce, opts); // it never arrived, or was refused: nothing to match later
      if (e.status === 400 && kind !== 'note') out.problems.push({ what: `card ${c.id}`, outdated: true, reason: `the signer refused the card (${e.message}). That means the signer for this install has not been updated yet and does not know this kind of card (${KIND_NAME[kind]}). Nothing reached the owner, and sending it again will not help. Tell the owner in plain words, and ask whoever set up Fewzhun here to update the signer (signer/README.md, "Updating a live signer")` });
      else out.problems.push({ what: `card ${c.id}`, reason: e.message });
      continue;
    }
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(r.card_id ?? ''))) { maybe('the signer did not return a card id'); continue; }
    if (typeof r.epoch === 'string' && r.epoch && r.epoch !== st.epoch) { st.epoch = r.epoch; st.since = 0; saveSignerState(cfg, opts, st); }
    onRecord(String(r.card_id), r.epoch);
    out.push({ id: c.id, nonce, card_id: String(r.card_id), ...(r.existing ? { existing: true } : {}), ...(r.decided ? { decided: true } : {}) });
  }
  return out;
}
// -> [] (nothing for record()); .signed = core cacheSigned's result (added, refused, duplicate); .problems.
// A new epoch, or a cursor past the signer's end, reads from the start. Then every seq 1..next of the
// signer's epoch must verify in the cache; a gap (a statement dropped from the cache) reads from the
// start once more, and a gap that stays is a problem.
async function signerCollect(cfg, opts) {
  const install = cfg.approvals.signing.install;
  const st = signerState(cfg, opts);
  const get = (since) => signerCall(cfg, 'GET', `/approvals?install=${encodeURIComponent(install)}&since=${since}`, null, opts);
  let since = Number.isInteger(st.since) && st.since >= 0 ? st.since : 0;
  let j = await get(since);
  if (since && ((typeof j.epoch === 'string' && st.epoch && j.epoch !== st.epoch) || (Number.isInteger(j.next) && j.next < since))) { since = 0; j = await get(0); }
  const res = cacheSigned(cfg, Array.isArray(j.statements) ? j.statements : [], opts);
  const missing = () => {
    const have = new Set(signedStatements(cfg, opts).filter((s) => s.stmt.epoch === j.epoch).map((s) => s.stmt.seq));
    const gap = [];
    for (let n = 1; n <= (Number.isInteger(j.next) ? j.next : 0); n++) if (!have.has(n)) gap.push(n);
    return gap;
  };
  let gap = missing();
  if (gap.length && since) {
    const again = cacheSigned(cfg, Array.isArray((j = await get(0)).statements) ? j.statements : [], opts);
    res.added.push(...again.added); res.refused.push(...again.refused);
    gap = missing();
  }
  for (const s of res.added) closeRequest(cfg, s.nonce, opts);
  saveSignerState(cfg, opts, { since: Number.isInteger(j.next) ? j.next : since, epoch: typeof j.epoch === 'string' ? j.epoch : st.epoch ?? null });
  const out = []; out.signed = res;
  out.problems = res.refused.map((r) => ({ what: `signed statement (${r.id ?? '?'})`, reason: `refused: ${r.reason}` }));
  if (gap.length) out.problems.push({ what: 'signed statements', reason: `the signer holds ${j.next} statement(s) for this install, but seq ${gap.slice(0, 8).join(', ')}${gap.length > 8 ? ', ...' : ''} do not verify here (a key change, or a damaged cache)` });
  return out;
}
// Asks the signer to read each merged PR from GitHub with ITS OWN token and approver list, and sign
// the notes as merged; then collect() pulls the statements. -> [{ pr, signed: [ids], skipped }], .problems.
export async function github(cfg, prs, opts = {}) {
  const out = []; out.problems = [];
  for (const pr of prs) {
    if (!/^\d{1,9}$/.test(String(pr))) { out.problems.push({ pr, reason: 'not a PR number' }); continue; }
    try {
      const r = await signerCall(cfg, 'POST', '/github', { install: cfg.approvals.signing.install, pr: Number(pr), nonce: newNonce() }, opts);
      out.push({ pr: Number(pr), signed: Array.isArray(r.signed) ? r.signed : [], skipped: Array.isArray(r.skipped) ? r.skipped : [] });
    } catch (e) { out.problems.push({ pr, reason: e.message }); }
  }
  return out;
}
// One failure line to the signer, which shows it to the owner. Never throws.
export async function alert(cfg, text, opts = {}) {
  try { await signerCall(cfg, 'POST', '/alert', { install: cfg.approvals.signing.install, text: String(text).slice(0, 2000) }, opts); return true; } catch { return false; }
}

// ---------- the sent-cards log ----------
const sentLog = (cfg, opts) => approvalPaths(cfg, opts).sent;
function addSent(cfg, row, opts) {
  fs.mkdirSync(path.dirname(sentLog(cfg, opts)), { recursive: true });
  fs.appendFileSync(sentLog(cfg, opts), `${JSON.stringify({ ...row, at: new Date().toISOString() })}\n`);
}
const sameMsg = (a, b) => a != null && b != null && String(a) === String(b);

// cards: core buildCard results (or drafts with id, sha, spoke, title, text).
// opts: { transport (tests), env, platform, home } -> [{ id, nonce, message_id? }]
// An owner item (a setting change, a build, a vouched list) goes too, whole, when nobody at this computer can answer it.
// Telegram itself refusing the bot or the chat (not a lost connection, not a page from something in between) is remembered
// for an hour: nobody counts as able to answer there (approvals telegramReady), or a new computer would stay locked out
// (0.2.5 review). It opens the card that adds the person at this computer, so it is forgotten as soon as Telegram works
// again: a card sent, a listed person's tap, or recheck(), which asks Telegram again before that card is made or answered.
// recheck -> opts for the caller's next step: {} when Telegram answered (works: forgotten; refuses: remembered anew, so an
// answer given hours later still counts), or { telegramUnsure } when it could not be asked. Then no yes may add anyone: the
// listed person may have let the bot in again meanwhile.
const refusedFor = (e) => [401, 403, 404].includes(e.code) || (e.code === 400 && /chat not found|upgraded to a supergroup|not enough rights/.test(e.message)) || /does not hold a bot token/.test(e.message);
export async function recheck(cfg, opts = {}) {
  const off = approvalPaths(cfg, opts).telegramOff;
  if (signingRequired(cfg) || tg(cfg).mode !== 'bot' || !fs.existsSync(off)) return {};
  try { await (opts.transport || botTransport(readToken(cfg), 4000))('sendChatAction', { chat_id: tg(cfg).chat_id, action: 'typing' }); fs.rmSync(off, { force: true }); return {}; } catch (e) {
    if (!refusedFor(e)) return { telegramUnsure: e.message };
    writeFileAtomic(off, telegramSetup(cfg)); return {};
  }
}
export async function send(cards, cfg, opts = {}) {
  if (signingRequired(cfg)) return signerSend(cards, cfg, opts);
  const off = approvalPaths(cfg, opts).telegramOff;
  try { const out = await sendOwn(cards, cfg, opts); fs.rmSync(off, { force: true }); return out; } catch (e) {
    const refused = refusedFor(e);
    if (refused) writeFileAtomic(off, telegramSetup(cfg));
    throw Object.assign(new Error(e.message), { telegram: true, refused });
  }
}
const OWNER_TITLE = { config_change: 'Owner setting change', build: 'Notes on one approval', vouch: 'Vouched import' };
async function sendOwn(cards, cfg, opts) {
  const t = tg(cfg);
  const owner = (c) => !!c.kind && c.kind !== 'note';
  const body = (c) => (owner(c) ? c.text : stripPrivate(cardText(c)));
  const kind = (c) => (owner(c) ? { kind: c.kind } : {});
  const out = [];
  if (t.mode === 'bridge') {
    if (!t.outbox_file) throw new Error('approvals.telegram.outbox_file is not set (where the bridge bot picks up cards)');
    for (const c of cards) {
      const nonce = newNonce();
      openRequest(cfg, c, 'telegram', { nonce, extra: kind(c) }, opts);
      fs.mkdirSync(path.dirname(t.outbox_file), { recursive: true });
      fs.appendFileSync(t.outbox_file, `${JSON.stringify({ nonce, id: c.id, sha: c.sha, spoke: c.spoke ?? null, title: owner(c) ? OWNER_TITLE[c.kind] ?? 'Owner card' : stripPrivate(c.title), text: body(c), approve: `fz:${nonce}:a`, reject: `fz:${nonce}:r` })}\n`);
      out.push({ id: c.id, nonce });
    }
    return out;
  }
  if (t.mode !== 'bot') throw new Error('approvals.telegram.mode must be "bot" or "bridge"');
  const call = opts.transport || botTransport(readToken(cfg));
  for (const c of cards) {
    const nonce = newNonce();
    const parts = splitText(body(c));
    let last = null;
    for (let i = 0; i < parts.length; i++) {
      const params = { chat_id: t.chat_id, text: parts[i], disable_web_page_preview: true };
      if (i === parts.length - 1) params.reply_markup = { inline_keyboard: [[{ text: 'Approve', callback_data: `fz:${nonce}:a` }, { text: 'Reject', callback_data: `fz:${nonce}:r` }]] };
      last = await call('sendMessage', params);
    }
    openRequest(cfg, c, 'telegram', { nonce, extra: { chat_id: String(t.chat_id), message_id: last?.message_id, ...kind(c) } }, opts);
    addSent(cfg, { nonce, chat_id: String(t.chat_id), message_id: last?.message_id, via: 'bot' }, opts);
    out.push({ id: c.id, nonce, message_id: last?.message_id });
  }
  return out;
}

// -> decisions for core record(); .problems lists the taps refused here and why. Own bot: new taps
// since the saved offset, each matched to its open request, the chat and the very message the buttons
// were on. Bridge: first the bridge's sent_file rows for open requests go into the sent-cards log,
// then the taps written since the saved offset, each needing its nonce and the message id that card
// was sent as. Unknown or decided nonces are left out (own bot) or refused by record (bridge).
// ponytail: the offset is saved before the caller records; a tap lost to a crash in between leaves
// its request open, so the person taps again. A bridge tap read before its sent row is refused once.
export async function collect(cfg, opts = {}) {
  if (signingRequired(cfg)) return signerCollect(cfg, opts);
  const t = tg(cfg);
  const out = []; out.problems = [];
  if (t.mode === 'bridge') {
    if (!t.sent_file) throw new Error('approvals.telegram.sent_file is not set (where the bridge bot writes { nonce, message_id, chat_id } for each card it posts)');
    const sent = sentCards(cfg, opts);
    for (const r of readRows(t.sent_file)) {
      if (!NONCE_RX.test(String(r.nonce ?? '')) || r.message_id == null || sent.has(r.nonce) || readRequest(cfg, r.nonce, opts)?.channel !== 'telegram') continue;
      const row = { nonce: r.nonce, chat_id: r.chat_id == null ? null : String(r.chat_id), message_id: r.message_id, via: 'bridge' };
      addSent(cfg, row, opts); sent.set(r.nonce, row);
    }
    const stateFile = path.join(approvalPaths(cfg, opts).state, 'telegram-bridge.json');
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {}; } catch { /* first run */ }
    let buf = Buffer.alloc(0); let ino = null;
    // The file id as a BigInt string: NTFS ids can pass 2^53, where two files' Number ids can look equal.
    try { buf = fs.readFileSync(t.taps_file); ino = String(fs.statSync(t.taps_file, { bigint: true }).ino); } catch { /* no taps yet */ }
    const file = path.resolve(t.taps_file);
    let offset = Number(saved.offset) || 0;
    // A new taps file (another path, another inode, or shorter than what was read): start at its top.
    if (saved.file !== file || (saved.ino != null && ino != null && saved.ino !== ino) || offset > buf.length) offset = 0;
    const end = buf.lastIndexOf(0x0a) + 1; // whole lines only; a line still being written waits
    const lines = end > offset ? buf.subarray(offset, end).toString('utf8').split('\n') : [];
    const firstLine = buf.subarray(0, offset).toString('utf8').split('\n').length;
    lines.forEach((l, i) => {
      if (!l.trim()) return;
      let r;
      try { r = JSON.parse(l); } catch { out.problems.push({ what: `tap line ${firstLine + i}`, reason: 'not JSON' }); return; }
      if (!r || r.tapper_id == null || r.tapper_id === '' || !['approve', 'reject'].includes(r.decision)) return; // unnamed: approvals legacy reports it
      const what = `tap line ${firstLine + i} (${r.id ?? '?'})`;
      if (!NONCE_RX.test(String(r.nonce ?? ''))) { out.problems.push({ what, reason: 'refused: the tap has no card nonce' }); return; }
      if (r.message_id == null) { out.problems.push({ what, reason: 'refused: the tap has no Telegram message id' }); return; }
      const card = sent.get(r.nonce);
      if (!card) { out.problems.push({ what, reason: 'refused: no card with that nonce was sent by this install (no sent_file row)' }); return; }
      if (!sameMsg(card.message_id, r.message_id) || (card.chat_id != null && r.chat_id != null && String(card.chat_id) !== String(r.chat_id))) { out.problems.push({ what, reason: 'refused: the message id does not match the card this install sent' }); return; }
      out.push({ id: r.id, sha: r.sha, spoke: r.spoke, decision: r.decision, channel: 'telegram',
        approver_id: String(r.tapper_id), approver_name: r.tapper_name, nonce: r.nonce,
        receipt: { message_id: r.message_id, chat_id: r.chat_id ?? card.chat_id ?? null } });
    });
    writeFileAtomic(stateFile, `${JSON.stringify({ offset: Math.max(offset, end), file, ino })}\n`);
    return out;
  }
  if (t.mode !== 'bot') throw new Error('approvals.telegram.mode must be "bot" or "bridge"');
  const call = opts.transport || botTransport(readToken(cfg));
  const stateFile = path.join(approvalPaths(cfg, opts).state, 'telegram.json');
  let offset = 0;
  try { offset = Number(JSON.parse(fs.readFileSync(stateFile, 'utf8')).offset) || 0; } catch { /* first run */ }
  const updates = await call('getUpdates', { offset, timeout: 0, allowed_updates: ['callback_query'] });
  for (const u of Array.isArray(updates) ? updates : []) {
    if (Number.isInteger(u?.update_id)) offset = Math.max(offset, u.update_id + 1);
    const q = u?.callback_query;
    const m = TAP_RX.exec(String(q?.data ?? ''));
    if (!m || q.from?.id == null) continue;
    const req = readRequest(cfg, m[1], opts);
    if (!req || req.channel !== 'telegram') continue;
    if (String(q.message?.chat?.id) !== String(t.chat_id) || q.message?.message_id !== req.message_id) continue;
    out.push({ id: req.id, sha: req.sha, spoke: req.spoke, decision: m[2] === 'a' ? 'approve' : 'reject', channel: 'telegram',
      approver_id: String(q.from.id), approver_name: [q.from.first_name, q.from.last_name].filter(Boolean).join(' ') || q.from.username,
      nonce: m[1], receipt: { chat_id: String(t.chat_id), message_id: req.message_id, update_id: u.update_id } });
  }
  writeFileAtomic(stateFile, `${JSON.stringify({ offset })}\n`);
  if (out.some((d) => checkApprover(cfg, 'telegram', d.approver_id).ok)) fs.rmSync(approvalPaths(cfg, opts).telegramOff, { force: true });
  return out;
}

// A recorded Telegram decision -> { ok } against the sent-cards log: its nonce was sent as that message.
export function verify(cfg, row, opts = {}) {
  if (row.nonce == null) return { ok: null, reason: 'recorded without its card nonce, so it cannot be matched to a sent card' };
  const card = sentCards(cfg, opts).get(String(row.nonce));
  if (!card) return { ok: false, reason: 'no card with that nonce was sent by this install' };
  if (!sameMsg(card.message_id, row.receipt?.message_id)) return { ok: false, reason: 'the message id does not match the card this install sent' };
  return { ok: true };
}

export const identify = (d) => ({ channel: 'telegram', id: d.approver_id == null ? null : String(d.approver_id), name: d.approver_name ?? null });
