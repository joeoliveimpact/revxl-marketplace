// signed.mjs: signed approval statements. A signer OFF this box (signer/: the n8n workflow, or the
// reference local signer) signs one statement per decision with the install's Ed25519 private key;
// this box only VERIFIES, with the public keys in approvals.signing.public_keys. There is no signing
// code in core/ on purpose (signer/sign.mjs holds it).
// Statement: exactly these fields, signed over canonical(stmt) = JSON with the keys sorted, UTF-8:
//   { v: 1, kind, install, note_id, note_sha, decision, approver_id, approver_name, channel, nonce, card_id,
//     issued_at, epoch, seq }
// kind: "note" (a note version), "config_change" (an owner setting; note_id = the change id, note_sha =
// the sha of the change text the person read), "vouch" (a list of imported notes; note_sha = the sha
// of the list text) or "build" (one approval for an initial build or import; note_sha = the sha of its
// text, which carries the manifest sha of every note id and version on it) or "guard_override" (0.2.4: the owner lets
// one call the guard blocked run once; note_id = the override id, note_sha = the sha of its text, which carries the
// call's own sha256). note_sha is the sha the SIGNER computed from the full text the box sent. epoch:
// the signer store's id (a new one after a reset); seq: 1, 2, 3 ... per install within an epoch, so the
// box can see a statement missing from its cache, and the later of two decisions wins.
// Signature: base64 of the 64-byte Ed25519 signature. Public key: base64 of the raw 32-byte key.
// Node 20+, standard library only.
import crypto from 'node:crypto';

export const STATEMENT_FIELDS = ['approver_id', 'approver_name', 'card_id', 'channel', 'decision', 'epoch', 'install', 'issued_at', 'kind', 'nonce', 'note_id', 'note_sha', 'seq', 'v'];
export const KINDS = ['note', 'config_change', 'vouch', 'build', 'guard_override'];
const SHA_RX = /^[0-9a-f]{64}$/;
const str = (v) => typeof v === 'string' && v.trim() !== '';

// The exact bytes that are signed: the statement's fields only, keys sorted.
export const canonical = (stmt) => JSON.stringify(Object.fromEntries(STATEMENT_FIELDS.map((k) => [k, stmt?.[k] ?? null])));

// Every problem with a statement's shape; [] = well formed. Extra fields are refused, so nothing
// unsigned can ride along.
export function statementProblems(stmt) {
  if (!stmt || typeof stmt !== 'object' || Array.isArray(stmt)) return ['the statement is not an object'];
  const p = [];
  for (const k of Object.keys(stmt)) if (!STATEMENT_FIELDS.includes(k)) p.push(`unexpected field ${k}`);
  if (stmt.v !== 1) p.push('v must be 1');
  for (const k of ['install', 'note_id', 'approver_id', 'channel', 'nonce', 'card_id', 'issued_at', 'epoch']) if (!str(stmt[k])) p.push(`${k} must be set`);
  if (!KINDS.includes(stmt.kind)) p.push(`kind must be one of ${KINDS.join(', ')}`);
  if (!(Number.isInteger(stmt.seq) && stmt.seq > 0)) p.push('seq must be a whole number, 1 or more');
  if (typeof stmt.approver_name !== 'string') p.push('approver_name must be text');
  if (!['approve', 'reject'].includes(stmt.decision)) p.push('decision must be approve or reject');
  if (!SHA_RX.test(String(stmt.note_sha))) p.push('note_sha must be a sha256');
  if (str(stmt.issued_at) && Number.isNaN(Date.parse(stmt.issued_at))) p.push('issued_at must be a date');
  return p;
}

// A public key entry { id, ed25519_public_key_b64 } -> a KeyObject, or null when it is not a raw
// 32-byte Ed25519 key.
export function publicKeyOf(b64) {
  const raw = Buffer.from(String(b64 ?? ''), 'base64');
  if (raw.length !== 32 || raw.toString('base64') !== String(b64)) return null;
  try { return crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') }, format: 'jwk' }); } catch { return null; }
}

// The first 16 hex of the key's sha256: what an owner compares with the signer's copy.
export const keyFingerprint = (b64) => crypto.createHash('sha256').update(Buffer.from(String(b64), 'base64')).digest('hex').slice(0, 16);

// -> { ok: true, key_id } when a listed key signed exactly this statement, else { ok: false, reason }.
export function verifyStatement(stmt, sig, publicKeys = []) {
  const bad = statementProblems(stmt);
  if (bad.length) return { ok: false, reason: `not a valid statement (${bad.join('; ')})` };
  const s = Buffer.from(String(sig ?? ''), 'base64');
  if (s.length !== 64) return { ok: false, reason: 'the signature is missing or not 64 bytes' };
  const data = Buffer.from(canonical(stmt), 'utf8');
  for (const k of Array.isArray(publicKeys) ? publicKeys : []) {
    const key = publicKeyOf(k?.ed25519_public_key_b64);
    if (key && crypto.verify(null, data, key, s)) return { ok: true, key_id: String(k.id) };
  }
  return { ok: false, reason: 'no listed public key signed this statement' };
}
