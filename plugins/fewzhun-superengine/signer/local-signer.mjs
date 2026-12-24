#!/usr/bin/env node
// local-signer.mjs: a tiny reference signer with the same protocol as the n8n workflow, for tests and
// for owners who run the signer on their own computer instead of n8n. NEVER run it on the box: it
// holds the private key. The box reaches it over HTTP(S) (a tailnet address, for example):
//   POST /card       { install, kind?, note_id, note_sha?, text, nonce }  (Authorization: Bearer <token>)
//                    -> { card_id, epoch, existing? }. text = the FULL note (or change / vouch list) text.
//                    The signer computes the version itself, refuses a note_sha that differs, and shows
//                    the person only what it derives from that text (bindCard in sign.mjs). An open card
//                    for the same kind, id and version is never posted twice; cards expire after
//                    --card-days (default 7).
//   GET  /approvals?install=<name>&since=<n>  -> { statements: [{ stmt, sig }] with seq > n, next, epoch }
//   POST /github     { install, pr, nonce }  -> { signed: [ids], skipped: [{ file?, reason }] }: reads the
//                    merged PR from the GitHub API with the signer's OWN token, checks the merger against
//                    the signer's OWN GitHub approver list, and signs each note as merged (--github file).
//   POST /alert      { install, text }  -> { ok }: shows a failure alert from the box's loop.
// Note and change decisions come ONLY from this computer's terminal (each card is printed with an
// approve / reject prompt), never over HTTP, so nothing the box sends can approve anything.
//   node signer/local-signer.mjs --install <name> --key-file <private key file> --token-file <token file>
//        --approver-id <id> --approver-name "<name>" [--port 8799] [--host 127.0.0.1] [--state <file>]
//        [--card-days 7] [--github <file: { "repo", "token_file", "approvers": [{ "login", "name" }] }>]
// Signed statements are kept in --state (default ./fewzhun-signer-<install>.jsonl) and the open cards
// and the epoch in <state>.cards.json, so a restart keeps both. A new store gets a new epoch, which
// tells the box to read from the start again. Node 20+, standard library only.
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import { bindCard, privateKeyOf, signStatement } from './sign.mjs';

const MAX_BODY = 1 << 20;
const DAY = 86400000;
const GH = 'https://api.github.com';

// -> { handler (an http request listener), decide(card_id, decision) -> stmt, cards, statements, epoch }.
// opts: { install, privateKey, token, approver: { id, name }, maxPending = 100, cardDays = 7,
//         statements = [], cards = [], epoch, onCard(card), onStatement({ stmt, sig }), onCards(cards),
//         onAlert(text), channel = 'local-signer', github: { repo, token, approvers: [{ login, name }],
//         fetch }, now: () => ms }.
export function createSigner({ install, privateKey, token, approver, maxPending = 100, cardDays = 7, statements = [], cards: saved = [], epoch, onCard = () => {},
  onStatement = () => {}, onCards = () => {}, onAlert = () => {}, channel = 'local-signer', github = null, now = Date.now }) {
  if (!install || !token || !approver?.id) throw new Error('the signer needs install, token and approver.id');
  const key = privateKeyOf(privateKey);
  const ep = epoch || statements[0]?.stmt?.epoch || crypto.randomBytes(8).toString('hex');
  const cards = new Map(saved.map((c) => [c.card_id, c]));
  const want = Buffer.from(`Bearer ${token}`);
  const authed = (req) => { const got = Buffer.from(String(req.headers.authorization || '')); return got.length === want.length && crypto.timingSafeEqual(got, want); };
  const send = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const prune = () => { let n = 0; for (const [id, c] of cards) if (now() - Date.parse(c.created) > cardDays * DAY) { cards.delete(id); n++; } if (n) onCards([...cards.values()]); };

  function sign(fields) {
    const stmt = { v: 1, install, ...fields, issued_at: new Date(now()).toISOString(), epoch: ep, seq: statements.length + 1 };
    const item = { stmt, sig: signStatement(stmt, key) };
    statements.push(item); onStatement(item);
    return stmt;
  }
  function decide(cardId, decision) {
    prune();
    const c = cards.get(cardId);
    if (!c) throw new Error(`no open card ${cardId} (decided, expired or never sent)`);
    if (!['approve', 'reject'].includes(decision)) throw new Error('decision must be approve or reject');
    const stmt = sign({ kind: c.kind, note_id: c.note_id, note_sha: c.sha, decision, approver_id: String(approver.id), approver_name: String(approver.name ?? ''), channel, nonce: c.nonce, card_id: cardId });
    cards.delete(cardId); onCards([...cards.values()]);
    return stmt;
  }

  // The merged PR, read with the signer's own token; each .md file at the merge commit is signed as
  // approved by the merger when that login is on the signer's own list.
  async function githubMerge(pr, nonce) {
    const f = github.fetch || globalThis.fetch;
    const get = async (p, raw) => {
      const r = await f(`${GH}${p}`, { headers: { authorization: `Bearer ${github.token}`, accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'fewzhun-signer' }, signal: AbortSignal.timeout(30000) });
      if (r.status === 404) return null;
      if (r.status !== 200) throw new Error(`GitHub answered HTTP ${r.status} for ${p.split('?')[0]}`);
      return raw ? r.text() : r.json();
    };
    const out = { signed: [], skipped: [] };
    const p = await get(`/repos/${github.repo}/pulls/${pr}`);
    if (!p) return { ...out, skipped: [{ reason: `no PR ${pr} in ${github.repo}` }] };
    const login = String(p.merged_by?.login ?? ''); const oid = p.merge_commit_sha;
    if (p.merged !== true || !login || !oid) return { ...out, skipped: [{ reason: 'not merged' }] };
    const who = (github.approvers || []).find((a) => String(a.login).toLowerCase() === login.toLowerCase());
    if (!who) return { ...out, skipped: [{ reason: `merged by ${login}, who is not a GitHub approver for this install in the signer` }] };
    const files = [];
    for (let page = 1; page <= 30; page++) { const got = await get(`/repos/${github.repo}/pulls/${pr}/files?per_page=100&page=${page}`); if (!Array.isArray(got)) break; files.push(...got); if (got.length < 100) break; }
    for (const file of files) {
      const name = String(file?.filename ?? '');
      if (!/\.md$/i.test(name) || file.status === 'removed') continue;
      const text = await get(`/repos/${github.repo}/contents/${name.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(oid)}`, true);
      const bound = text === null ? null : bindCard({ kind: 'note', note_id: (/^id:[ \t]*["']?([a-z0-9-]+)/m.exec(text.split(/\n---/)[0]) || [])[1], nonce, text });
      if (!bound?.ok) { out.skipped.push({ file: name, reason: bound ? bound.error : 'not at the merge commit' }); continue; }
      const card = `pr-${pr}-${String(oid).slice(0, 12)}`;
      if (statements.some((s) => s.stmt.note_id === bound.note_id && s.stmt.note_sha === bound.sha && s.stmt.card_id === card)) continue;
      sign({ kind: 'note', note_id: bound.note_id, note_sha: bound.sha, decision: 'approve', approver_id: login, approver_name: String(who.name ?? login), channel: 'github', nonce, card_id: card });
      out.signed.push(bound.note_id);
    }
    return out;
  }

  function body(req, res, fn) {
    let raw = ''; let size = 0;
    req.on('data', (d) => { size += d.length; if (size <= MAX_BODY) raw += d; });
    req.on('end', () => {
      if (size > MAX_BODY) return send(res, 413, { error: 'card too large' });
      let b;
      try { b = JSON.parse(raw); } catch { return send(res, 400, { error: 'not JSON' }); }
      if (b?.install !== install) return send(res, 404, { error: 'no such install' });
      return Promise.resolve(fn(b)).catch((e) => send(res, 502, { error: String(e?.message || e).split(github?.token || '\u0000').join('<token>') }));
    });
  }

  function handler(req, res) {
    const url = new URL(req.url, 'http://signer');
    if (!authed(req)) return send(res, 401, { error: 'unknown token' });
    if (req.method === 'GET' && url.pathname === '/approvals') {
      if (url.searchParams.get('install') !== install) return send(res, 404, { error: 'no such install' });
      const since = Number.parseInt(url.searchParams.get('since') || '0', 10);
      if (!Number.isInteger(since) || since < 0) return send(res, 400, { error: 'since must be 0 or more' });
      return send(res, 200, { statements: statements.filter((s) => s.stmt.seq > since), next: statements.length, epoch: ep });
    }
    if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
    if (url.pathname === '/card') {
      return body(req, res, (b) => {
        const c = bindCard(b);
        if (!c.ok) return send(res, c.status, { error: c.error });
        prune();
        const open = [...cards.values()].find((x) => x.kind === c.kind && x.note_id === c.note_id && x.sha === c.sha);
        // The same request again: the card is shown once more (it was stored, and maybe never seen), or its answer is there.
        if (open && open.nonce === b.nonce) { onCard(open); return send(res, 200, { card_id: open.card_id, epoch: ep }); }
        if (open) return send(res, 200, { card_id: open.card_id, epoch: ep, existing: true });
        const done = statements.find(({ stmt }) => stmt.nonce === b.nonce && stmt.kind === c.kind && stmt.note_id === c.note_id && stmt.note_sha === c.sha);
        if (done) return send(res, 200, { card_id: done.stmt.card_id, epoch: ep, existing: true, decided: true });
        // ponytail: one cap on open cards, no per-minute rate; a box flooding cards is refused once the cap is hit.
        if (cards.size >= maxPending) return send(res, 429, { error: `${maxPending} cards already wait for a decision` });
        const card = { card_id: crypto.randomBytes(8).toString('hex'), kind: c.kind, note_id: c.note_id, sha: c.sha, nonce: b.nonce, view: c.view, created: new Date(now()).toISOString() };
        cards.set(card.card_id, card);
        onCards([...cards.values()]); onCard(card);
        return send(res, 200, { card_id: card.card_id, epoch: ep });
      });
    }
    if (url.pathname === '/github') {
      return body(req, res, async (b) => {
        if (!github?.repo || !github?.token) return send(res, 404, { error: 'GitHub is not set up in this signer' });
        if (!/^\d{1,9}$/.test(String(b.pr)) || !/^[A-Za-z0-9_-]{8,64}$/.test(String(b.nonce))) return send(res, 400, { error: 'needs pr and nonce' });
        return send(res, 200, await githubMerge(Number(b.pr), b.nonce));
      });
    }
    if (url.pathname === '/alert') {
      return body(req, res, (b) => {
        if (typeof b.text !== 'string' || !b.text.trim()) return send(res, 400, { error: 'needs text' });
        onAlert(b.text.slice(0, 2000));
        return send(res, 200, { ok: true });
      });
    }
    return send(res, 404, { error: 'not found' });
  }
  return { handler, decide, cards, statements, epoch: ep };
}

// ---------- the command ----------
async function main() {
  const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
  const install = arg('install'); const keyFile = arg('key-file'); const tokenFile = arg('token-file');
  const approver = { id: arg('approver-id'), name: arg('approver-name', '') };
  if (!install || !keyFile || !tokenFile || !approver.id) {
    process.stderr.write('usage: node signer/local-signer.mjs --install <name> --key-file <file> --token-file <file> --approver-id <id> --approver-name "<name>" [--port 8799] [--host 127.0.0.1] [--state <file>] [--card-days 7] [--github <file>]\n');
    process.exit(2);
  }
  // Only a person at this terminal decides: piped answers (printf 'a' | ...) are refused, so no program can approve for them.
  if (!process.stdin.isTTY) { process.stderr.write('local-signer: decisions are typed by a person in a terminal; it does not run with piped or redirected input\n'); process.exit(2); }
  const stateFile = arg('state', `fewzhun-signer-${install}.jsonl`);
  const cardsFile = `${stateFile}.cards.json`;
  const statements = [];
  try { for (const l of fs.readFileSync(stateFile, 'utf8').split('\n')) if (l.trim()) statements.push(JSON.parse(l)); } catch { /* first run */ }
  let kept = { epoch: null, cards: [] };
  try { kept = JSON.parse(fs.readFileSync(cardsFile, 'utf8')); } catch { /* first run */ }
  let github = null;
  if (arg('github')) {
    const g = JSON.parse(fs.readFileSync(arg('github'), 'utf8'));
    github = { repo: g.repo, approvers: g.approvers || [], token: fs.readFileSync(g.token_file, 'utf8').trim() };
  }
  let signer = null;
  const queue = []; let asking = false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const next = () => {
    if (asking || !queue.length) return;
    asking = true;
    const c = queue.shift();
    process.stdout.write(`\n---- card ${c.card_id} ----\n${c.view}\n`);
    rl.question('Approve [a], reject [r] or skip [s]? ', (ans) => {
      const d = { a: 'approve', r: 'reject' }[String(ans).trim().toLowerCase()[0]];
      try { if (d) { signer.decide(c.card_id, d); process.stdout.write(`signed: ${d} ${c.note_id}\n`); } else process.stdout.write('skipped; the card stays open until it expires\n'); } catch (e) { process.stdout.write(`${e.message}\n`); }
      asking = false; next();
    });
  };
  const save = (cards) => fs.writeFileSync(cardsFile, `${JSON.stringify({ epoch: signer?.epoch ?? kept.epoch, cards })}\n`);
  signer = createSigner({ install, privateKey: fs.readFileSync(keyFile, 'utf8').trim(), token: fs.readFileSync(tokenFile, 'utf8').trim(), approver, statements, github,
    cards: kept.cards || [], epoch: kept.epoch || undefined, cardDays: Number(arg('card-days', '7')),
    onCard: (c) => { queue.push(c); next(); }, onCards: save, onStatement: (s) => fs.appendFileSync(stateFile, `${JSON.stringify(s)}\n`),
    onAlert: (t) => process.stdout.write(`\n!!!! alert from the box: ${t}\n`) });
  save([...signer.cards.values()]);
  for (const c of signer.cards.values()) queue.push(c);
  next();
  const port = Number(arg('port', '8799')); const host = arg('host', '127.0.0.1');
  http.createServer(signer.handler).listen(port, host, () => process.stdout.write(`Fewzhun local signer for ${install} on http://${host}:${port} (${statements.length} statement(s) kept in ${stateFile}; epoch ${signer.epoch})\n`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
