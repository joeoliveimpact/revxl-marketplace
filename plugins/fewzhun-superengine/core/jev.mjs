// jev.mjs: the transport to Jev, TypeSafe's decision model on OpenRouter's Decisions API. Ported from
// the socialcrawl-superengine plugin's hooks/jev.mjs (its key, URL, flag and error rules, unchanged).
// OPTIONAL: with no key, or after the owner said no, nothing is read or sent and the normal path runs.
//
// THE INVARIANT: the only request this file can make is a POST to DECISIONS. decisionsUrl() builds
// it and throws on anything else before a transport is handed a URL. One exception: JEV_API_BASE (a
// plain http(s) URL, such as a key-injecting proxy) moves the POST to <JEV_API_BASE>/alpha/decisions;
// no key is read or sent then, because the proxy adds it. Every request carries provider zdr + deny.
//
// A FAILED CALL IS AN ERROR, NEVER AN ANSWER. Every failure throws a JevError whose `kind` is one of:
//   no_key (nothing sent) | rejected (401/403) | no_credit (402: the OpenRouter balance is empty;
//   never retried) | other (anything else, incl. 404 for a retired model or a moved endpoint, a
//   timeout, or an answer that is not well formed).
// The key is never printed, logged or put in an error. Nothing here calls process.exit: a CLI built
// on this sets process.exitCode (EXIT below), because on Node 24 / Windows a script that fetched and
// then exits directly can die with rc 127.
// Node 20+, standard library only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const MODEL = 'typesafe/jev-1.14-20261014'; // pinned; if it stops answering, re-tune before switching
export const DECISIONS = 'https://openrouter.ai/api/alpha/decisions';
const DECISIONS_PATH = '/api/alpha/decisions';
export const TIMEOUT_MS = 10000;
export const USD_PER_CALL = 0.00002; // about, per jev.md; for estimates only
export const KINDS = ['no_key', 'rejected', 'no_credit', 'other'];
export const EXIT = { no_key: 3, rejected: 4, no_credit: 5, other: 6 };
export const FLAGS = Object.freeze({ zdr: true, data_collection: 'deny' });
// A second line, a CR or a NUL can't ride in a header, and fetch's error quotes the header, key and all.
const CONTROL = /[\u0000-\u001f\u007f]/;

export class JevError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = KINDS.includes(kind) ? kind : 'other';
  }
}

export function decisionsUrl(p = DECISIONS_PATH) {
  const url = new URL(String(p), 'https://openrouter.ai').href;
  if (url !== DECISIONS) throw new JevError('other', `Jev may only call ${DECISIONS}; refused ${JSON.stringify(String(p))} before building a request`);
  return url;
}

// JEV_API_BASE: the proxy base, or null for OpenRouter direct. Anything but a plain http(s) URL is refused.
export function proxyBase(env = process.env) {
  const raw = String(env.JEV_API_BASE || '').trim().replace(/\/+$/, '');
  if (!raw) return null;
  let u = null;
  try { u = new URL(raw); } catch { /* refused below */ }
  if (!u || !/^https?:$/.test(u.protocol) || u.username || u.password || /[?#]/.test(raw) || CONTROL.test(raw)) {
    throw new JevError('other', 'JEV_API_BASE is not a plain http(s) URL; nothing was sent');
  }
  return raw;
}

const keyFile = (home) => path.join(home, '.config', 'openrouter', 'api_key');
export const declineFiles = (home = os.homedir()) => [path.join(home, '.config', 'openrouter', 'jev_declined'), path.join(home, '.claude', 'revxl', 'jev-declined')];

// env OPENROUTER_API_KEY (an sk-or- key), else ~/.config/openrouter/api_key. BOM and whitespace are
// stripped; a control character inside refuses it. -> the key or null.
export function resolveKey(env = process.env, home = os.homedir()) {
  const fromEnv = String(env.OPENROUTER_API_KEY || '').trim();
  let key = fromEnv.startsWith('sk-or-') ? fromEnv : null;
  if (!key) {
    try { key = fs.readFileSync(keyFile(home), 'utf8').replace(/^\uFEFF/, '').trim() || null; } catch { key = null; }
  }
  if (key && CONTROL.test(key)) {
    throw new JevError('other', 'the OpenRouter key (OPENROUTER_API_KEY or ~/.config/openrouter/api_key) has a line break or control character inside it; nothing was sent');
  }
  return key;
}

// "declined" (either record; wins over everything, nothing is read) | "proxy" | "key" | "none".
export function jevStatus({ env = process.env, home = os.homedir() } = {}) {
  if (declineFiles(home).some((f) => fs.existsSync(f))) return 'declined';
  if (String(env.JEV_API_BASE || '').trim()) return 'proxy';
  try { return resolveKey(env, home) ? 'key' : 'none'; } catch { return 'key'; } // a bad key fails the call, visibly
}
export const jevOn = (opts) => ['proxy', 'key'].includes(jevStatus(opts));

// The owner said no: recorded next to the key, so every plugin that reads that folder honours it. Said
// to the owner before it is recorded (fewzhun jev decline prints it and records only with --yes).
export const DECLINE_WARNING = 'This turns Jev off for every plugin on this computer.';
export function recordDecline({ home = os.homedir() } = {}) {
  const f = declineFiles(home)[0];
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `declined ${new Date().toISOString()}\n`);
  return f;
}
export function clearDecline({ home = os.homedir() } = {}) {
  for (const f of declineFiles(home)) fs.rmSync(f, { force: true });
}

// The real transport: the ONLY place a request leaves this process. Injected everywhere else (tests).
async function httpsTransport(url, key, body, signal) {
  const res = await fetch(url, {
    method: 'POST',
    headers: key ? { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

// The request body for one call: model, state, questions and the provider flags. What the shadow log keeps.
export const requestBody = (state, questions, model = MODEL) => ({ model, state, questions, provider: { ...FLAGS } });

// One Decisions call. body = requestBody(...). -> the answers object. Throws JevError, never answers on failure.
export async function jevCall(body, { transport = httpsTransport, env = process.env, home = os.homedir(), timeoutMs = TIMEOUT_MS } = {}) {
  if (declineFiles(home).some((f) => fs.existsSync(f))) throw new JevError('no_key', 'Jev was declined on this computer; nothing was sent');
  const base = proxyBase(env);
  const key = base ? null : resolveKey(env, home);
  if (!key && !base) throw new JevError('no_key', 'no OpenRouter key (OPENROUTER_API_KEY or ~/.config/openrouter/api_key); nothing was sent');
  const url = base ? `${base}/alpha/decisions` : decisionsUrl(); // built before any transport sees it
  const sent = { ...body, provider: { ...FLAGS } };
  const ctl = new AbortController();
  let timer;
  let res;
  try {
    res = await Promise.race([
      transport(url, key, sent, ctl.signal),
      new Promise((_, reject) => { timer = setTimeout(() => { ctl.abort(); reject(new Error(`timed out after ${timeoutMs} ms`)); }, timeoutMs); }),
    ]);
  } catch (e) {
    // A transport error can quote the Authorization header; the key never leaves in an error.
    const msg = String((e && e.message) || e);
    throw new JevError('other', `Jev unreachable: ${key ? msg.split(key).join('<key>') : msg}`);
  } finally { clearTimeout(timer); }
  const status = res && res.status;
  if (status === 401 || status === 403) throw new JevError('rejected', `OpenRouter rejected the key (HTTP ${status})`);
  if (status === 402) throw new JevError('no_credit', 'the OpenRouter balance is empty (HTTP 402); add credit before Jev can answer');
  const answers = res && res.json && res.json.answers;
  if (!(status >= 200 && status < 300) || !answers || typeof answers !== 'object') throw new JevError('other', `Jev unavailable (HTTP ${status})`);
  return answers;
}
