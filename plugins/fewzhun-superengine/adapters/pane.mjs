// pane.mjs: approve from the Desktop pane. No UI here (the pane's buttons belong to the Desktop mod);
// this is the key check behind each press, the same contract as the desktop plugin's approve.mjs:
// before each press the pane picks a fresh key K, writes sha256(K) to
// <approvals>/pane-keys/<session>.sha256 and passes K with that press. A key works once: its hash
// goes on the used list and the session's key file is removed. K itself is never written anywhere;
// the log keeps the session and a fingerprint of the key hash as the receipt.
// The desktop plugin's autopilot keys are not ported (no autopilot here).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { approvalPaths, checkApprover, closeOwnerItem, closeRequest, latestDecision, openRequest, openRequests, ownerItems, pending, readRequest, record,
  recordBuild, signingRequired, withLock } from '../core/approvals.mjs';
import { parseNote, stripPrivate } from '../core/notes.mjs';
import { answerChange } from './chat.mjs';

export const name = 'pane';
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const SESSION_RX = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/;
export const paneKeyFile = (cfg, session, opts = {}) => path.join(approvalPaths(cfg, opts).paneKeys, `${session}.sha256`);
const usedFile = (cfg, opts = {}) => path.join(approvalPaths(cfg, opts).paneKeys, 'used.txt');

// The pane is there once it has written a key folder.
export const detect = (cfg, env, opts = {}) => fs.existsSync(approvalPaths(cfg, opts).paneKeys);

// -> { ok: true, pane: { session, key_fp } } or { ok: false, reason }.
export function checkPaneKey(cfg, { session, paneKey } = {}, opts = {}) {
  const no = (why) => ({ ok: false, reason: `Approve and reject only work from the Approve buttons in the Fewzhun pane (${why}).` });
  if (!session || !paneKey) return no('this request did not come with the pane\'s session key');
  const sid = String(session);
  if (!SESSION_RX.test(sid)) return no('the session id is not valid');
  const keyFile = paneKeyFile(cfg, sid, opts);
  return withLock(keyFile.replace(/\.sha256$/, ''), () => {
    let want;
    try { want = fs.readFileSync(keyFile, 'utf8').trim().toLowerCase(); } catch { return no('no pane key is on record for this session'); }
    const got = sha256(String(paneKey));
    if (!/^[0-9a-f]{64}$/.test(want) || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) return no('the pane key does not match');
    let used = '';
    try { used = fs.readFileSync(usedFile(cfg, opts), 'utf8'); } catch { /* none used yet */ }
    if (used.split(/\r?\n/).map((l) => l.trim().toLowerCase()).includes(want)) return no('this pane key was already used once');
    // ponytail: one 65-byte line per press, never pruned; trim it in a nightly job if it ever matters.
    try { fs.appendFileSync(usedFile(cfg, opts), `${want}\n`); } catch (e) {
      return { ok: false, reason: `Nothing was approved or set aside: Fewzhun could not record this key as used (${e.code || 'error'}). Make sure ${usedFile(cfg, opts)} is a normal file this user can write, then press the button again.` };
    }
    fs.rmSync(keyFile, { force: true });
    return { ok: true, pane: { session: sid, key_fp: sha256(want).slice(0, 16) } };
  });
}

// One live pane request per item version (FEWZHUN-93): sending or listing again, two at once included (one
// lock), reuses its nonce; a new version of the item closes the old request, so the old nonce stops working.
// Opening one makes no search, model or Jev call. card = a draft card or a build owner item.
const listLock = (cfg, opts) => path.join(approvalPaths(cfg, opts).requests, 'pane');
function paneRequest(cfg, card, opts) {
  const open = openRequests(cfg, opts).filter((r) => r.channel === 'pane' && r.id === card.id);
  const live = open.find((r) => r.sha === card.sha);
  for (const r of open) if (r !== live) closeRequest(cfg, r.nonce, opts);
  return live || openRequest(cfg, card, 'pane', { extra: card.kind && card.kind !== 'note' ? { kind: card.kind } : {} }, opts);
}
export function send(cards, cfg, opts = {}) {
  return withLock(listLock(cfg, opts), () => cards.map((c) => ({ id: c.id, nonce: paneRequest(cfg, c, opts).nonce })));
}

// The pane's listing (approvals open --channel pane): every open draft and owner item with its card fields
// (references/shared-format.md "WSSE contract"). PANE_KINDS carry a nonce the pane can press; every other
// owner kind (config_change, vouch) has nonce null: it is answered in the chat or at the signer only.
// A pane request whose item was decided, or is no longer open, is closed here.
export const PANE_KINDS = ['note', 'build', 'guard_override'];
const list1 = (v) => [].concat(v ?? []).map(String).map((x) => x.trim()).filter(Boolean);
const OWNER_TITLE = { build: (it) => `Build of spoke ${it.spoke}: ${it.notes.length} note(s) on one approval`, vouch: (it) => `Vouched import: ${it.notes.length} note(s)`, config_change: (it) => `Owner setting change: ${it.key}` };
const OWNER_WHY = { build: (it) => it.plan, vouch: (it) => `vouched for by ${it.by}`, config_change: () => 'proposed with fewzhun config propose' };
export function list(cfg, opts = {}) {
  const p = approvalPaths(cfg, opts);
  const drafts = pending(cfg, opts).map((d) => {
    const { fm, body } = parseNote(d.text);
    const sup = String(fm.supersedes ?? '').trim();
    return { kind: 'note', id: d.id, sha: d.sha, spoke: d.spoke, title: stripPrivate(d.title), what: stripPrivate(body).trim(), why: list1(fm.sources).join(', ') || null,
      replaces: /^(|null|~)$/i.test(sup) ? null : sup, path: d.path };
  });
  const owner = ownerItems(cfg, opts).map((it) => ({ kind: it.kind, id: it.id, sha: it.sha, spoke: it.spoke ?? null, title: (OWNER_TITLE[it.kind] || (() => `Owner item ${it.id}`))(it),
    what: stripPrivate(it.text), why: (OWNER_WHY[it.kind] || (() => null))(it), ...(Array.isArray(it.notes) ? { notes: it.notes.length } : {}) }));
  const items = withLock(listLock(cfg, opts), () => {
    const live = new Set();
    const out = [...drafts, ...owner].map((c) => {
      if (!PANE_KINDS.includes(c.kind)) return { ...c, nonce: null };
      const r = paneRequest(cfg, c, opts);
      live.add(r.nonce);
      return { ...c, nonce: r.nonce };
    });
    for (const r of openRequests(cfg, opts)) if (r.channel === 'pane' && !live.has(r.nonce)) closeRequest(cfg, r.nonce, opts);
    return out;
  });
  return { items, approved_suggestions: [], pane_can_approve: checkApprover(cfg, 'pane', opts.user ?? os.userInfo().username).ok, pane_keys_dir: p.paneKeys, session_rule: SESSION_RX.source };
}

// The pane calls approve() per press; there is nothing to poll.
export const collect = () => [];

// One press: { session, paneKey, nonce, decision }. The approver is the person signed in to this
// computer (opts.user overrides, for tests). A note or a build (FEWZHUN-93), each once: a decided item's
// nonce records nothing. -> { ok: true, kind, id, decision, row, notes? (a build's count) } or { ok: false, reason }.
export function approve(cfg, { session, paneKey, nonce, decision } = {}, opts = {}) {
  if (signingRequired(cfg)) return { ok: false, reason: 'the pane is off when signed approvals are required' };
  const key = checkPaneKey(cfg, { session, paneKey }, opts);
  if (!key.ok) return key;
  // 0.2.3 round 2 (EGM S-G9): one press at a time (two presses on one build or item could both record).
  return withLock(listLock(cfg, opts), () => press(cfg, key, nonce, decision, opts));
}
function press(cfg, key, nonce, decision, opts) {
  const req = readRequest(cfg, nonce, opts);
  if (!req || req.channel !== 'pane') return { ok: false, reason: 'no open pane request for that nonce: it was already decided, or never sent' };
  const user = opts.user ?? os.userInfo().username;
  const closeAll = () => { for (const r of openRequests(cfg, opts)) if (r.id === req.id) closeRequest(cfg, r.nonce, opts); };
  if (req.kind === 'build') {
    const who = checkApprover(cfg, 'pane', user);
    if (!who.ok) return who;
    const item = ownerItems(cfg, opts).find((x) => x.id === req.id && x.kind === 'build');
    if (!item || item.sha !== req.sha) { closeRequest(cfg, nonce, opts); return { ok: false, reason: `the build ${req.id} was already decided, or changed since it was listed; nothing was recorded` }; }
    if (decision === 'approve') recordBuild(cfg, item, who.approver, { nonce, receipt: key.pane, channel: 'pane' }, opts);
    const row = { id: req.id, sha: req.sha, decision, channel: 'pane', approver_id: who.approver.id, approver_name: who.approver.name, nonce, receipt: key.pane };
    closeAll();
    closeOwnerItem(cfg, row, opts); // Reject: every note on it waits to be asked one by one
    return { ok: true, kind: 'build', id: req.id, decision, notes: item.notes.length, row };
  }
  // A guard override (0.2.3): the press closes the owner item; an approve is the guard's one-time grant.
  if (req.kind === 'guard_override') { const r = answerChange(cfg, req, decision, nonce, key.pane, opts, 'pane'); return r.ok ? { ...r, kind: req.kind, id: req.id, decision } : r; }
  if (req.kind) return { ok: false, reason: `a ${req.kind} item is not decided here; nothing was recorded` };
  if (latestDecision(req.id, req.sha, cfg, opts)) { closeAll(); return { ok: false, reason: 'this note version was already decided; nothing was recorded' }; }
  const r = record(cfg, { id: req.id, sha: req.sha, spoke: req.spoke, decision, channel: 'pane', approver_id: user, nonce, receipt: key.pane }, opts);
  if (!r.ok) return r;
  closeAll();
  return { ok: true, kind: 'note', id: req.id, decision, row: r.row };
}

export const identify = (d) => ({ channel: 'pane', id: d.approver_id ?? null, name: d.approver_name ?? null });
