// sign.mjs: the ONE place that signs an approval statement. It runs off the box (the reference local
// signer, the tests); the n8n workflow carries the same few lines in its Code nodes. The box itself
// never imports this: core/ only verifies (core/signed.mjs). Node 20+, standard library only.
import crypto from 'node:crypto';
import { hidePrivate } from '../core/notes.mjs';
import { KINDS, canonical, statementProblems } from '../core/signed.mjs';

// What the person reads is made HERE, from the full text the box sent, never from text the box wrote
// for display. The signer computes the version (sha256 of the text with line endings LF and no BOM)
// itself and signs that; a note_sha the box sent must equal it. A note's <private> parts show as a marker; an
// owner card (a setting change, a vouched list, a build, a blocked call) is shown whole (0.2.5): the hidden part
// would still take effect.
export const PRIVATE_SHOWN = '[private part hidden]';
export const normalizeText = (t) => { const s = String(t); return (s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s).replace(/\r\n/g, '\n'); };
export const shaOfText = (t) => crypto.createHash('sha256').update(normalizeText(t)).digest('hex');
export const showText = (t) => hidePrivate(normalizeText(t), PRIVATE_SHOWN);
const LABEL = { note: 'Note', config_change: 'Owner setting change', vouch: 'Imported notes vouched for', build: 'Initial build or import (one approval)', guard_override: 'Guard: allow one blocked call once' };
export const RETIRE = (id) => `Retire rule ${id}? Reject retires this rule; Approve keeps it.`;
// A card the box POSTed -> { ok: true, kind, note_id, sha, view, retire } or { ok: false, status: 400, error }.
// A note card's text must be that note (its frontmatter id is note_id). retire: true (a rule already in
// force) heads the view with "Retire rule <id>?": Reject retires that version, Approve keeps it. The
// statement is the same approve or reject of that version either way.
const MAX_CARD = 200000;
export function bindCard(b) {
  const bad = (error) => ({ ok: false, status: 400, error });
  const kind = b?.kind ?? 'note';
  if (!KINDS.includes(kind)) return bad(`kind must be one of ${KINDS.join(', ')}`);
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(String(b?.note_id)) || !/^[A-Za-z0-9_-]{8,64}$/.test(String(b?.nonce)) || typeof b?.text !== 'string' || !b.text.trim()) return bad('a card needs note_id, nonce and the full text');
  if (b.text.length > MAX_CARD) return { ok: false, status: 413, error: `this card is too long (${b.text.length} characters, at most ${MAX_CARD}); nothing was shown` };
  const sha = shaOfText(b.text);
  if (b.note_sha != null && b.note_sha !== sha) return bad('note_sha does not match the text sent; nothing was shown');
  if (kind === 'note') {
    const fm = /^---\n([\s\S]*?)\n---(\n|$)/.exec(normalizeText(b.text));
    const id = fm && /^id:[ \t]*["']?([^"'\s]+)["']?[ \t]*$/m.exec(fm[1]);
    if (!id || id[1] !== b.note_id) return bad('the text is not the note named by note_id (its frontmatter id differs)');
  }
  const retire = kind === 'note' && b.retire === true;
  const head = retire ? `${RETIRE(b.note_id)} (version ${sha.slice(0, 12)})` : `${LABEL[kind]}: ${b.note_id} (version ${sha.slice(0, 12)})`;
  return { ok: true, kind, note_id: b.note_id, sha, retire, view: `${head}\n\n${(kind === 'note' ? showText : normalizeText)(b.text).replace(/\s+$/, '')}` };
}

// A private key: a KeyObject, or the base64 PKCS8 DER that keygen.mjs prints.
export const privateKeyOf = (k) => (k instanceof crypto.KeyObject ? k : crypto.createPrivateKey({ key: Buffer.from(String(k), 'base64'), format: 'der', type: 'pkcs8' }));

// -> base64 Ed25519 signature over canonical(stmt). Refuses a malformed statement.
export function signStatement(stmt, privateKey) {
  const bad = statementProblems(stmt);
  if (bad.length) throw new Error(`not a valid statement (${bad.join('; ')})`);
  return crypto.sign(null, Buffer.from(canonical(stmt), 'utf8'), privateKeyOf(privateKey)).toString('base64');
}

// A fresh key pair: { publicKeyB64 (raw 32 bytes, for the box), privateKeyB64 (PKCS8 DER, for the signer) }.
export function newKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return { publicKeyB64: Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64'),
    privateKeyB64: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64') };
}
