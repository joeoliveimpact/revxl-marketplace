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
import { approvalPaths, newNonce, openRequest, readRequest, record, withLock } from '../core/approvals.mjs';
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

// Opens one request per card; the pane lists them (by nonce) with the card text.
export function send(cards, cfg, opts = {}) {
  return cards.map((c) => ({ id: c.id, nonce: openRequest(cfg, c, 'pane', { nonce: newNonce(), extra: c.kind ? { kind: c.kind } : {} }, opts).nonce }));
}

// The pane calls approve() per press; there is nothing to poll.
export const collect = () => [];

// One press: { session, paneKey, nonce, decision }. The approver is the person signed in to this
// computer (opts.user overrides, for tests).
export function approve(cfg, { session, paneKey, nonce, decision } = {}, opts = {}) {
  const key = checkPaneKey(cfg, { session, paneKey }, opts);
  if (!key.ok) return key;
  const req = readRequest(cfg, nonce, opts);
  if (!req || req.channel !== 'pane') return { ok: false, reason: 'no open pane request for that nonce: it was already decided, or never sent' };
  // A guard override (0.2.3): the press closes the owner item; an approve is the guard's one-time grant.
  if (req.kind === 'guard_override') { const r = answerChange(cfg, req, decision, nonce, key.pane, opts, 'pane'); return r.ok ? { ...r, kind: req.kind, id: req.id, decision } : r; }
  if (req.kind) return { ok: false, reason: `a ${req.kind} item is not decided in the pane` };
  return record(cfg, { id: req.id, sha: req.sha, spoke: req.spoke, decision, channel: 'pane',
    approver_id: opts.user ?? os.userInfo().username, nonce, receipt: key.pane }, opts);
}

export const identify = (d) => ({ channel: 'pane', id: d.approver_id ?? null, name: d.approver_name ?? null });
