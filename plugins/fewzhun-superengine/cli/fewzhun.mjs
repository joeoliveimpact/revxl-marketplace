#!/usr/bin/env node
// fewzhun: one CLI for a local workspace and a server. The config is found the core way (core/config.mjs):
// FEWZHUN_CONFIG, then <workspace>/.claude/revxl/fewzhun.json walking up from here, then
// /etc/fewzhun/brain.json, then the 0.1.0 /etc/fewzhun-box/brain.json (read-only).
// Exit codes: 0 ok; 1 something was blocked (a gate, a refusal by a person's rules, or a command that
// would spend money and needs --yes); 2 the input was refused (bad arguments or input); 3 needs setup
// (no config, no search engine, a broken vocabulary file). --json prints the result as JSON.
// Nothing here spends model tokens except `label run`, `draft --material`, `graph build` and `import`'s
// sorter (unclear files only), and each prints the estimate first and runs only with --yes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findConfig, loadConfig, reloadConfig, ownerView, ownerViewSha, stepModel } from '../core/config.mjs';
import { createSearch, render } from '../core/search.mjs';
import { OwnerOnly, initConfig, localConfigFor, migrateInstallId, proposeChange, setConfig, setSpoke } from '../core/spoke.mjs';
import { batchOf, buildSplit, checkDraft, draftFromMaterials, heldBefore, namesLine, openBuild, perFileWarning, writeDraft } from '../core/draft.mjs';
import { EDITED, OUTDATED, approvalPaths, approverCommand, buildCard, closeOutdated, closePrivate, tellClosed, closeOwnerItem, closeStale, decisionIndex, firstApprovers, firstAsk, guardDir, guardSha, legacyUnnamed, mayAnswerFirst, noApprover, GRANT_MS, openOwnerItem, openRequests, ownerItems, pending, pruneGuardRecords, quietHint, readOwnerItem, readRequest, record, showText, signedGrants, signingRequired, takeOutOfBuild, verifyApprovals, whoAnswers } from '../core/approvals.mjs';
import { promote, refusals } from '../core/promote.mjs';
import { activeRule, generateRules, rulesDrift } from '../core/rules.mjs';
import { importBrain, undoImport } from '../core/importer.mjs';
import { applyLabels, candidates, inventory, labelDir, proposeLabels, saveTerms, shadowLabels, stageCandidates, stageTerms, undoLabels } from '../core/label.mjs';
import { DECLINE_WARNING, jevOn, jevStatus, recordDecline } from '../core/jev.mjs';
import { decide, exportForTune, lintQuestions, logNormal, shadowFile } from '../core/decide.mjs';
import { DB_FILE, dataDir, engineReindex, enginePath, installEngine, mirrorDir, workDir } from '../core/engine.mjs';
import { canonTerms, readTerms, termsPath, writeTerms } from '../core/terms.mjs';
import { HEADER_RULE, KEEP_OFFLINE, listOf, onlineOnly, parseNote, privateHeaderOdd, stripPrivate } from '../core/notes.mjs';
import { keyFingerprint } from '../core/signed.mjs';
import { slug } from '../core/ids.mjs';
import { todayIn } from '../core/promote.mjs';
import * as telegram from '../adapters/telegram.mjs';
import * as pane from '../adapters/pane.mjs';
import * as chat from '../adapters/chat.mjs';
import * as github from '../adapters/github-pr.mjs';
import { configFile, resolveBind } from '../lib/config.mjs';
import { sync } from '../lib/sync.mjs';
import { readJobs } from '../lib/status.mjs';
import { applySignedChanges, runLoop } from '../lib/loop.mjs';
import { GRAPHIFY_VERSION } from '../core/config.mjs';
import { syncMirror } from '../core/engine.mjs';

import { claudeEnv, padOf, priceOf } from '../core/claude.mjs';
import { BIG_BUILD_CALLS, MINUTES_PER_CALL, activeGraphify, findClaude, graphEstimate, graphFile, graphStats, graphifyHome, graphifyPaths, installGraphify, readGraph } from '../core/walk.mjs';
import { switchBack, updateGraphify, updateText } from '../core/graphify-update.mjs';
import { graphPage } from '../viewer/view.mjs';
import { harvestLocal, readSummaries } from '../core/harvest.mjs';
import { asIs, runnable, runnableJson } from '../core/runnable.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN = path.resolve(HERE, '..');
// none: the search ran and nothing matched (FEWZHUN-102): not an error, but a caller can tell it from a hit.
const EXIT = { ok: 0, blocked: 1, refused: 2, setup: 3, none: 4 };
const ADAPTERS = { telegram, pane, chat, github };
// The search's Jev shadow (cmdSearch): at most this long after the search answers, each call cut off at the cap.
const SHADOW_GRACE_MS = 2000; const SHADOW_CAP_MS = 4000;
const env = process.env;
const opts = { env };
const USAGE = `usage: fewzhun <command> [--json]
  search "<question>" ["<rephrasing>"...] [--spokes a,b] [--reader r] [--limit n] [--tags a,b] [--brief] [--run <id>]   (0.1.0 form: search "<question>" spoke1,spoke2)
         (--tags: term ids, all on the note; --brief: one line per hit; --run or FEWZHUN_RUN_ID: log the lookup)
  read <spoke> <path> [--reader r]
  spoke list | create <name> --folders a,b [--policy curated|log] [--readers r1,r2] [--description "..."] [--use internal|reference] [--decay true|false|never] [--init --approvals '<json>']
        | set <name> [the same settings]
  config set <key> <value>     (the value as JSON, or plain text; null removes the key; safe keys only)
  config propose <key> <value> (any key: a card the owner approves; signed installs through the signer, local ones in the chat)
  setup --init --approvals '<json>'   (a local workspace's first config, once, before any config exists)
  draft --spoke s --type t --title "..." [--file note.md | body on stdin] [--id id] [--source kind:id@date] [--tags a,b] [--supersedes <active id>] [--people "<name>,<name>"] [--dry-run]
         (--people: a spoke with use reference: everyone the source names, or none; looked for in the note, never written into it)
  draft --material <file|folder> --spoke s [--yes] (calls a model, a folder's files several at once: estimate first, runs only with --yes)
  draft --check                                    (a JSON request on stdin; the gate alone, for the harvest)
  draft --build --spoke s [--plan "..."]           (an initial build: every draft waiting in the spoke on ONE approval; rules and flagged notes are asked one by one)
  approvals pending | send --channel chat|telegram|pane|github [--id a,b] [--take-out] [--details] | pull [--channel telegram|github] [--pr 12,13] | retire <rule id> --channel chat|telegram
            | open --channel pane  (the pane's listing: every open item with its card fields and one nonce)
            | decide <nonce> approve|reject --session <id>  (pane; the pane key on stdin) | legacy | verify
            | add-pane --session <id> [--name <name>]  (registers the pane through one owner card; sha256 of the pane's key on stdin)
  promote [--apply] [--repo <clone>] [--staging <dir>]
  rules [--dry-run]             (a generated file changed by hand is rewritten to the rules in force, keeping a backup)
  loop                          (server timer: pull signed decisions, promote, rules, reindex; alerts on failure)
  import <folder|registry.json>... --spoke <name> --policy curated|log [--vouched <file> --vouched-by <name>] [--key rule_id] [--repo <clone>] [--one-by-one] [--people "<name>,<name>"] [--apply]
        [--in <file|out|needs>,...] [--out <file|in|needs>,...] [--yes]   (flip files or a whole group; --yes: the sorter reads the unclear files)
  import --undo <snapshot> [--force]
  label inventory --spoke s | run --spoke s [--yes] [--max-batches n] [--budget usd] | terms --spoke s [--apply] [--merge "<term>,..."] | candidates --spoke s | apply --spoke s | apply --batch <file> --apply | undo <snapshot> [--force]
        | canon <canon.json> [--merges <file>] [--definitions <file>] [--apply]   (a v1 canon as term cards)
  jev status | decline [--yes] | export --question <q> --dir <d> | ask <question> [--normal <json>]   (state as JSON on stdin)
  engine install | reindex [--spoke s]
  graph install | build <spoke> [--yes]   (local: Fewzhun's own graphify; build calls a model: estimate first, runs only with --yes)
  graph query|explain "<text>" <spoke> | graph path "<from>" "<to>" <spoke>   (local: the graph build made; server: over HTTP)
  graph update                   (a newer graphify from PyPI, tested on sample notes first: a few small model calls; local: weekly at session start; server: weekly timer)
  graph stats <spoke>            (local: nodes, links, links between notes, link types)
  graph view [spoke] [--out <file>] [--open]   (one offline page of the graph in <data>/viewer; --open opens it in the default browser)
  check [--details]             (--details: the owner settings and their sha too)
  harvest local                 (workspace-superengine's session notes -> drafts on one approval; Sonnet checks which lessons are the same)
  guard allow-once <sha>        (a call the guard blocked: asks the owner to allow it once, within 10 minutes; signed installs through the signer)
server: sync | status | graph query|explain "<text>" <spoke> | graph path "<from>" "<to>" <spoke> | harvest <args...> | graph-build [args...]
exit codes: 0 ok, 1 something blocked, 2 input refused, 3 needs setup, 4 the search ran and found nothing`;

class Exit extends Error { constructor(code, message, data) { super(message); this.code = code; this.data = data; } }
const refuse = (m) => new Exit(EXIT.refused, m);
const setup = (m) => new Exit(EXIT.setup, m);
const BOOL = new Set(['json', 'yes', 'apply', 'dry-run', 'check', 'init', 'force', 'help', 'brief', 'build', 'one-by-one', 'take-out', 'details', 'open', 'ask-model']);

function parse(argv) {
  const pos = []; const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { pos.push(...argv.slice(i + 1)); break; }
    if (!a.startsWith('--') || a === '--') { pos.push(a); continue; }
    const eq = a.indexOf('=');
    const k = eq > 0 ? a.slice(2, eq) : a.slice(2);
    if (eq > 0) flags[k] = a.slice(eq + 1);
    else if (BOOL.has(k)) flags[k] = true;
    else if (i + 1 < argv.length) flags[k] = argv[++i];
    else throw refuse(`--${k} needs a value`);
  }
  return { pos, flags };
}
const list = (v) => (v === true ? [] : listOf(v));
// --people "Dana Reyes,Omar Haddad" or --people none (a reference spoke's name check, core/draft.mjs); left out = nobody looked.
const peopleOf = (flags) => (flags.people === undefined ? undefined : list(flags.people).filter((x) => x.toLowerCase() !== 'none'));
const readStdin = () => { try { return fs.readFileSync(0, 'utf8'); } catch { return ''; } };
function cfgOrSetup() {
  try {
    const cfg = loadConfig({ env });
    if (cfg.mode !== 'local' || cfg.install_id) return cfg;
    // A local config from before install_id: give it one (its approvals move with it), then read it again.
    try { if (migrateInstallId({ file: cfg.file, mode: 'local', workspace: cfg.workspace }, opts)) return loadConfig({ env }); } catch (e) {
      process.stderr.write(`fewzhun: this workspace could not get its install id yet (${e.message}); its approvals stay keyed by the folder path for now\n`);
    }
    return cfg;
  } catch (e) {
    if (/no Fewzhun config found/.test(e.message)) throw setup(`${e.message}. Start with: fewzhun setup --init --approvals '<json>' (who may approve, from the person's own answers), or fewzhun spoke create <name> --folders <folder> --init --approvals '<json>'`);
    throw setup(`the config does not load: ${e.message}`);
  }
}
function termsOf(cfg) {
  try { return readTerms(termsPath(cfg)).terms; } catch (e) { throw setup(`the vocabulary file does not load (${e.message})`); }
}

// ---------- the 0.1.0 server client: HTTP with a reader token (never on a command line) ----------
const CLIENT_DIRS = [path.join(os.homedir(), '.config', 'revxl', 'fewzhun'), path.join(os.homedir(), '.config', 'revxl', 'fewzhun-box')];
const firstFile = (name) => { for (const d of CLIENT_DIRS) { try { const t = fs.readFileSync(path.join(d, name), 'utf8').trim(); if (t) return t; } catch { /* next */ } } return null; };
const clientUrl = () => (env.FEWZHUN_URL || env.FEWZHUN_BOX_URL || firstFile('url') || '').trim().replace(/\/+$/, '') || null;
const tokenFile = () => env.FEWZHUN_TOKEN_FILE || env.FEWZHUN_BOX_TOKEN_FILE || CLIENT_DIRS.map((d) => path.join(d, 'token')).find((f) => fs.existsSync(f)) || path.join(CLIENT_DIRS[0], 'token');
const readToken = () => { try { return fs.readFileSync(tokenFile(), 'utf8').trim() || null; } catch { return null; } };
const tryConfig = () => { try { return loadConfig({ env }); } catch { return null; } };
class Skip extends Error {}
const HTTP_MSG = {
  400: 'the brain did not accept the request', 401: 'the token is missing or not recognised: check the reader token in the token file',
  403: 'this token may not read that spoke', 404: 'no such note in that spoke, or the note is not active', 405: 'the brain only answers reads',
  500: 'the brain service hit an internal error; the owner can check its log', 502: 'the search engine failed for every spoke; try again in a minute',
};
function serverUrl() {
  const u = clientUrl();
  if (u) return u;
  const c = tryConfig();
  const h = c && c.mode === 'server' && resolveBind(c.bind);
  return h ? `http://${h.includes(':') ? `[${h}]` : h}:${c.port}` : null;
}
async function get(pathAndQuery, msgs = {}) {
  const url = serverUrl();
  if (!url) throw new Skip('no brain address: set FEWZHUN_URL or write it to ~/.config/revxl/fewzhun/url');
  const token = readToken();
  if (!token) throw new Skip('no token: set FEWZHUN_TOKEN_FILE or put the reader token in ~/.config/revxl/fewzhun/token');
  let r;
  try { r = await fetch(url + pathAndQuery, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60000) }); } catch { throw new Skip(`the brain service is not answering at ${url}`); }
  const text = await r.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* not JSON */ }
  if (r.status !== 200) throw new Skip(`${msgs[r.status] || HTTP_MSG[r.status] || `the brain answered HTTP ${r.status}`}${r.status === 400 && typeof body?.error === 'string' ? `: ${body.error}` : ''}`);
  if (!body) throw new Skip('the brain answered something that is not JSON');
  return body;
}
// HTTP when a server address is set, or a server config is readable and no --reader is given.
const useHttp = (flags) => { if (clientUrl()) return true; const c = tryConfig(); return !c ? false : c.mode === 'server' && !flags.reader; };
async function viaHttp(fn) {
  try { return await fn(); } catch (e) {
    if (!(e instanceof Skip)) throw e;
    return { code: EXIT.blocked, text: `fewzhun: ${e.message}\nBrain: skipped (${e.message})`, data: { ok: false, skipped: e.message } };
  }
}

// ---------- search, read ----------
// The 0.1.0 form `search "<q>" a,b`: a second word with no spaces that names spokes is the spoke list.
function searchArgs({ pos, flags }) {
  const known = tryConfig()?.spokes;
  const isSpokes = (v) => /^[A-Za-z0-9_,-]+$/.test(v) && list(v).every((s) => (known ? Object.hasOwn(known, s) : true));
  const legacy = pos.length === 2 && flags.spokes === undefined && isSpokes(pos[1]);
  return { queries: legacy ? [pos[0]] : pos, spokes: list(flags.spokes ?? (legacy ? pos[1] : undefined)) };
}
// --brief: one line per hit: id | title | the first cited line.
const briefLine = (h) => `${h.id} | ${h.title}${h.last_copy ? ' (last copy on this computer)' : ''} | ${h.lines?.[0] ? `L${h.lines[0].line} ${h.lines[0].text}` : ''}`;
// The lookup log, for a hook that checks an agent looked something up in this run: with --run <id> or
// FEWZHUN_RUN_ID, each search appends { ts, run, tags, query, ids } to <work>/lookups/<id>.jsonl (no
// readable config: ~/.config/revxl/fewzhun/lookups/). references/agent-wiring.md "Lookup log".
const RUN_RX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
function lookupLog(run, cfg, row) {
  const dir = cfg ? path.join(workDir(cfg, opts), 'lookups') : path.join(CLIENT_DIRS[0], 'lookups');
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, `${run}.jsonl`), `${JSON.stringify({ ts: new Date().toISOString(), run, ...row })}\n`);
    return null;
  } catch (e) { return `the lookup log could not be written (${path.join(dir, `${run}.jsonl`)}: ${e.code || e.message})`; }
}
async function cmdSearch({ pos, flags }) {
  const { queries, spokes } = searchArgs({ pos, flags });
  if (!queries.length || queries.some((x) => !String(x).trim())) throw refuse('search needs a question');
  const q = queries.length > 1 ? queries : queries[0];
  const tags = list(flags.tags);
  const run = flags.run !== undefined ? String(flags.run) : (env.FEWZHUN_RUN_ID || '');
  if (run && !RUN_RX.test(run)) throw refuse('--run (or FEWZHUN_RUN_ID) may use only letters, digits, ., - and _ (at most 80, starting with a letter or digit)');
  // The lookup log line and the exit code it leaves: a log that could not be written blocks (exit 1).
  const done = (res, cfg, ids) => {
    const why = run && res.code !== EXIT.refused ? lookupLog(run, cfg, { tags, query: queries[0], ids }) : null;
    return why ? { ...res, code: EXIT.blocked, text: `${res.text}\n${why}` } : res; // never hidden behind exit 4 (EGM S-S3)
  };
  if (useHttp(flags)) {
    return viaHttp(async () => {
      const qs = new URLSearchParams();
      for (const x of queries) qs.append('q', x);
      if (spokes.length) qs.set('spokes', spokes.join(','));
      if (flags.limit) qs.set('limit', String(flags.limit));
      if (tags.length) qs.set('tags', tags.join(','));
      const r = await get(`/search?${qs}`);
      const lines = flags.brief ? r.results.map(briefLine) : r.results.map((h) => `[${h.spoke}] ${h.path} | ${h.title} | ${h.date || 'undated'} | score ${Number(Number(h.score).toPrecision(3))}\n  ${h.snippet}`);
      if (!r.results.length) lines.push(r.failed ? 'nothing found in the spokes that answered' : 'not in the brain');
      if (r.failed) lines.push(`(not searched, spoke failed: ${Object.keys(r.failed).join(', ')})`);
      lines.push(brainLine(r.results, r.spokes));
      return done({ code: r.results.length || r.failed ? EXIT.ok : EXIT.none, text: lines.join('\n'), data: r.results.length ? r : { ...r, no_hits: true } }, tryConfig(), r.results.map((h) => h.id));
    });
  }
  const cfg = cfgOrSetup();
  // Q18: two Jev questions in shadow, asked beside the search (never instead of it; off without a key). The
  // search never waits on them (premortem F11): once it answers they get at most SHADOW_GRACE_MS more, and only
  // the ones that answered by then get the normal result logged. Each call is cut off at SHADOW_CAP_MS, so a
  // slow Jev never keeps the command running either (its row is then logged as an error, never an answer).
  const answered = [];
  const shadow = Promise.all(['searchNeeded', 'searchSpoke'].map((name) => decide(name, { question: queries[0] }, { cfg, jev: { ...opts, timeoutMs: SHADOW_CAP_MS } })
    .then((d) => { if (d?.id) answered.push(d); }, () => null)));
  const r = await createSearch(cfg, { env }).search(q, { spokes, reader: flags.reader, limit: flags.limit ? Number(flags.limit) : 6, tags });
  let grace;
  await Promise.race([shadow, new Promise((ok) => { grace = setTimeout(ok, SHADOW_GRACE_MS); })]);
  clearTimeout(grace);
  for (const d of answered.splice(0)) {
    // a shadow log that cannot be written never fails a good search (EGM S-S2)
    try { logNormal(d.id, { ok: r.ok, spokes_with_hits: [...new Set((r.hits || []).map((h) => h.spoke))], hits: (r.hits || []).length }, { cfg, jev: opts }); } catch { /* shadow only */ }
  }
  if (!r.ok && r.code) return { code: r.code === 'bad_query' ? EXIT.refused : EXIT.blocked, text: r.error, data: r };
  const failed = Object.values(r.failed || {});
  if (!r.ok && failed.length && failed.every((m) => /search engine not found/.test(m))) throw setup('the search engine is not installed here: run fewzhun engine install, then fewzhun engine reindex');
  const text = [flags.brief ? (r.hits.map(briefLine).join('\n') || (r.cloud_only ? r.text : 'not in the brain')) : r.text, ...(r.failed ? [`(not searched, spoke failed: ${Object.keys(r.failed).join(', ')})`] : []), brainLine(r.hits, r.spokes)].join('\n');
  return done({ code: !r.ok ? EXIT.blocked : r.hits.length || r.failed ? EXIT.ok : EXIT.none, text, data: r.hits.length ? r : { ...r, no_hits: true } }, cfg, r.hits.map((h) => h.id));
}
// The spokes the notes came from; with nothing found, the ones that were searched.
function brainLine(hits, searched) { return `Brain: ${hits.length} notes from ${(hits.length ? [...new Set(hits.map((h) => h.spoke))] : searched).join(', ')}`; }
async function cmdRead({ pos, flags }) {
  const [spoke, rel] = pos;
  if (!spoke || !rel) throw refuse('read needs <spoke> <path>');
  if (useHttp(flags)) {
    return viaHttp(async () => {
      const r = await get(`/read?${new URLSearchParams({ spoke, path: rel })}`);
      return { code: EXIT.ok, text: `${r.text.trimEnd()}\nBrain: 1 notes from ${spoke} (${rel})`, data: r };
    });
  }
  const r = createSearch(cfgOrSetup(), { env }).read(rel, { reader: flags.reader, spoke });
  return r.ok ? { code: EXIT.ok, text: `${r.text.trimEnd()}\nBrain: 1 notes from ${spoke} (${rel})`, data: r } : { code: EXIT.blocked, text: `no such note in ${spoke}, or it is not shown there`, data: r };
}

// ---------- spokes ----------
const SPOKE_FLAGS = ['folders', 'policy', 'readers', 'description', 'use', 'decay', 'init', 'approvals', 'json'];
function spokeFields(flags) {
  const f = {};
  if (flags.folders !== undefined) f.folders = list(flags.folders.length ? flags.folders : '.').map((x) => (x === '.' ? '' : x));
  if (flags.policy !== undefined) f.policy = flags.policy;
  if (flags.readers !== undefined) f.readers = list(flags.readers);
  if (flags.description !== undefined) f.description = String(flags.description);
  if (flags.use !== undefined) f.use = flags.use;
  if (flags.decay !== undefined) f.decay = flags.decay === 'true' ? true : flags.decay === 'false' ? false : flags.decay;
  return f;
}
// A first config must let someone approve: a listed approver, or allow_any: true said in so many words. An
// approvals object with neither ('{}') leaves nobody able to approve, the trap --approvals closes (EGM S-G10).
const namesApprover = (a) => (Array.isArray(a.approvers) && a.approvers.length > 0) || a.allow_any === true;
const NO_APPROVER = '--approvals must name who may approve: at least one entry in "approvers" ({ "channel", "id", "name" }), or "allow_any": true if the owner said anyone may; with neither, nobody could approve anything';
function cmdSpoke({ pos, flags }) {
  const [sub, name] = pos;
  if (sub === 'list') {
    const cfg = cfgOrSetup();
    const rows = Object.entries(cfg.spokes).map(([s, v]) => ({ spoke: s, policy: v.policy, folders: v.folders, readers: v.readers, decay: v.decay ?? null, outputs: (v.outputs || []).length, description: v.description || '', ...(v.use ? { use: v.use } : {}), ...(v.profile ? { profile: v.profile } : {}) }));
    return { code: EXIT.ok, data: rows, text: rows.map((r) => `${r.spoke}: ${r.policy}, folders ${r.folders.map((x) => x || '(whole workspace)').join(', ')}${r.readers.length ? `, readers ${r.readers.join(', ')}` : ''}${r.use ? `, use: ${r.use}` : ''}${r.profile ? `, profile: ${r.profile}` : ''}${r.outputs ? `, ${r.outputs} rule output(s)` : ''}${r.description ? ` (${r.description})` : ''}`).join('\n') || 'no spokes yet' };
  }
  if (!['create', 'set'].includes(sub) || !name) throw refuse('spoke list | create <name> --folders a,b | set <name> ...');
  const odd = Object.keys(flags).filter((k) => !SPOKE_FLAGS.includes(k));
  if (odd.length) throw refuse(`spoke ${sub} does not know ${odd.map((k) => `--${k}`).join(', ')}${odd.includes('profile') ? `: make the spoke without it, then fewzhun config set spokes.${name}.profile content` : ''}`);
  const found = findConfig({ env });
  const exists = !!found && fs.existsSync(found.file);
  if (!exists && !flags.init) throw setup('no Fewzhun config here: add --init --approvals \'<json>\' to create .claude/revxl/fewzhun.json in this folder with this spoke');
  if (sub === 'create' && !flags.folders) throw refuse('a new spoke needs --folders (use . for the whole workspace)');
  const hasApprovals = flags.approvals !== undefined && flags.approvals !== true;
  if (exists && hasApprovals) return { code: EXIT.blocked, data: { ok: false, file: found.file }, text: `a config already exists (${found.file}), so --approvals writes nothing. Owner-only settings change only once the owner approves them (fewzhun config propose).` };
  if (!exists) {
    // A new install's first config names who may approve, the way setup --init writes it (0.2.3 A2.c): without
    // an approver nobody could approve anything, and setup --init would then refuse because a config exists.
    if (sub !== 'create') throw refuse(`no Fewzhun config here yet, so there is no spoke ${name} to change: spoke create ${name} --folders <folder> --init --approvals '<json>'`);
    if (!hasApprovals) throw refuse(`a new install's first config needs who may approve, from the person's own answers: fewzhun setup --init --approvals '<json>' (the fewzhun-setup skill asks), then spoke create ${name} --folders <folder>; or add --approvals '<json>' here`);
    const approvals = jsonValue(flags.approvals);
    if (!approvals || typeof approvals !== 'object' || Array.isArray(approvals)) throw refuse('--approvals must be a JSON object: { "approvers": [...], "allow_any": false, "channels": [...] }');
    if (!namesApprover(approvals)) throw refuse(NO_APPROVER);
    try {
      const r = initConfig(found || localConfigFor(process.cwd()), { approvals, spokes: { [name]: spokeFields(flags) } });
      const sp = loadConfig({ env }).spokes[name];
      return { code: EXIT.ok, data: { file: r.file, spoke: sp, created: true }, text: `spoke ${name} created in ${r.file} with the approval settings: ${sp.policy}, folders ${sp.folders.map((x) => x || '(whole workspace)').join(', ')}` };
    } catch (e) { throw refuse(e.message); }
  }
  try {
    const was = tryConfig()?.spokes?.[name]?.use;
    const r = setSpoke(found, name, spokeFields(flags), { create: sub === 'create' });
    const { held, more } = alreadyThere(name, was);
    if (held.notes) r.held_before = held;
    return { code: EXIT.ok, data: r, text: `spoke ${name} ${sub === 'create' ? 'created' : 'changed'} in ${r.file}: ${r.spoke.policy}, folders ${r.spoke.folders.map((x) => x || '(whole workspace)').join(', ')}${more}` };
  } catch (e) { throw refuse(e.message); }
}

// A spoke that just became a reference guide: the answer is for new notes, the ones already there were never checked, and
// the owner should hear it (0.2.5 review). was = its use before.
function alreadyThere(name, was) {
  const cfg = tryConfig();
  const held = cfg?.spokes[name]?.use === 'reference' && was !== 'reference' ? heldBefore(cfg, name, opts) : { notes: 0, contacts: [] };
  return { held, more: held.notes ? `\n${held.notes} note(s) already in it were not checked for people's names or contact details${held.contacts.length ? `; ${held.contacts.length} of them hold a phone number, an email or an address: ${held.contacts.slice(0, 20).join(', ')}${held.contacts.length > 20 ? ', ...' : ''}` : ''}. Tell the owner, and offer to go through them.` : '' };
}

// ---------- config set, setup --init ----------
// A value: JSON when it parses (also with PowerShell's \" left in), else plain text.
function jsonValue(v) {
  for (const s of [String(v), String(v).replaceAll('\\"', '"')]) { try { return JSON.parse(s); } catch { /* next */ } }
  return String(v);
}
// config set: safe keys only, in place. An owner-only change is refused and names config propose.
// config propose: the change becomes an owner item (a card with its exact text). With signed approvals
// it goes to the signer, and only a signed config_change statement applies it (approvals pull, loop);
// a local install asks in the chat with the question box, and the hook applies the answer. Nobody types it.
async function cmdConfig({ pos, flags }) {
  const [sub, key, raw, ...more] = pos;
  if (!['set', 'propose'].includes(sub) || !key || raw === undefined || more.length || Object.keys(flags).some((k) => k !== 'json')) throw refuse('config set|propose <key> <value> (one key; the value as JSON or plain text; null removes it)');
  const found = findConfig({ env });
  if (!found || !fs.existsSync(found.file)) throw setup('no Fewzhun config here yet: fewzhun setup --init --approvals \'<json>\', or fewzhun spoke create <name> --folders <folder> --init --approvals \'<json>\'');
  const value = jsonValue(raw);
  if (sub === 'set') {
    try {
      const spoke = /^spokes\.([^.]+)(?:\.use)?$/.exec(key)?.[1];
      const was = spoke && tryConfig()?.spokes[spoke]?.use;
      const r = setConfig(found, key, value);
      return { code: EXIT.ok, data: r, text: `${key} set in ${r.file}: ${JSON.stringify(r.value)} (was ${JSON.stringify(r.before)})${spoke ? alreadyThere(spoke, was).more : ''}` };
    } catch (e) {
      if (!(e instanceof OwnerOnly)) throw refuse(e.message);
      return { code: EXIT.blocked, data: { ok: false, owner_only: true, key, value }, text: `${e.message}. Nothing was changed.` };
    }
  }
  const cfg = cfgOrSetup();
  await telegram.recheck(cfg, opts); // whether Telegram still refuses decides who is asked
  // Nobody can answer yet: the card adds the person at this computer and keeps everyone on the list (approvals firstApprovers).
  const first = key === 'approvals.approvers' && value !== null ? firstApprovers(cfg, value, opts) : null;
  let fields;
  try { fields = { ...proposeChange(found, key, first ? first.value : value), ...(first ? { first: first.first } : {}) }; } catch (e) { throw refuse(e.message); }
  if (!signingRequired(cfg) && chat.offHere(cfg)) throw refuse('this server has no signer yet, so a setting change has no one to approve it; the installer\'s team sets approvals.signing in the install config (references/server-install.md)');
  const item = openOwnerItem(cfg, fields, opts);
  if (signingRequired(cfg)) {
    const sent = await telegram.send([item], cfg, opts);
    const bad = sent.problems.length > 0;
    return { code: bad ? EXIT.blocked : EXIT.ok, data: { change: item.id, sha: item.sha, sent, problems: sent.problems },
      text: `${asIs(item.text)}\n${bad ? notSent(sent.problems, 'fewzhun approvals send --channel telegram sends it later') : `sent to the signer as change ${item.id}; ask the owner to say when they have tapped. It applies once they approve it there (fewzhun approvals pull, or the loop within 15 minutes)`}` };
  }
  // 0.2.5 (D11): nobody at this computer can answer, but someone can in Telegram: the card goes to them.
  const w = whoAnswers(cfg, opts);
  if (!w.here && w.elsewhere.length) {
    let sent;
    try { sent = await telegram.send([item], cfg, opts); } catch (e) {
      // Refused for good: the card is taken back, and the next try asks the person at this computer when nobody else can answer.
      if (e.refused) closeOwnerItem(cfg, { id: item.id, unsent: true, reason: e.message }, opts);
      return { code: EXIT.blocked, data: { change: e.refused ? null : item.id, ok: false, reason: e.message }, text: `the card could not be sent to Telegram (${e.message}), so nothing was asked and nothing changed. ${e.refused
        ? 'Telegram will not take it until its bot or chat is set right. If this is the owner\'s new computer, run fewzhun check: it now gives the one step that adds them here'
        : `Try again: fewzhun approvals send --channel telegram --id ${item.id}`}` };
    }
    return { code: EXIT.ok, data: { change: item.id, sha: item.sha, sent }, text: `${asIs(item.text)}\nNobody at this computer can answer this, so the card ${cfg.approvals.telegram.mode === 'bridge' ? 'was handed to the bot that posts to' : 'went to'} ${w.elsewhere.map((x) => x.name || x.id).join(', ')} in Telegram. Once they say they have tapped, run fewzhun approvals pull --channel telegram: an Approve applies it.` };
  }
  const [a] = chat.send([item], cfg, opts);
  return { code: EXIT.ok, data: { change: item.id, sha: item.sha, ...a },
    text: `${asIs(a.show)}\nAsk with the question box (AskUserQuestion), exactly this input; the answer applies it:\n${asIs(JSON.stringify(a.ask))}` };
}
function cmdSetup({ flags }) {
  if (!flags.init || flags.approvals === undefined || flags.approvals === true) throw refuse("setup --init --approvals '<json>' (a local workspace's first config, from the person's own answers)");
  const found = findConfig({ env });
  if (found && fs.existsSync(found.file)) return { code: EXIT.blocked, data: { ok: false, file: found.file }, text: `a config already exists (${found.file}), so setup --init writes nothing. Owner-only settings change only once the owner approves them (fewzhun config propose).` };
  const approvals = jsonValue(flags.approvals);
  if (!approvals || typeof approvals !== 'object' || Array.isArray(approvals)) throw refuse('--approvals must be a JSON object: { "approvers": [...], "allow_any": false, "channels": [...] }');
  if (!namesApprover(approvals)) throw refuse(NO_APPROVER);
  try {
    const r = initConfig(found || localConfigFor(process.cwd()), { approvals });
    return { code: EXIT.ok, data: r, text: `created ${r.file} with the approval settings. Next: fewzhun spoke create <name> --folders <folder>` };
  } catch (e) { throw refuse(e.message); }
}

// ---------- draft ----------
// Raw material and working files hold customers' details, so git leaves their folder alone (a .gitignore of the owner's stays).
function hideFromGit(cfg) {
  const dir = path.join(cfg.workspace || '', '.fewzhun-superengine');
  if (cfg.mode !== 'local' || !cfg.workspace || !fs.existsSync(dir)) return;
  try { fs.writeFileSync(path.join(dir, '.gitignore'), '*\n', { flag: 'wx' }); } catch { /* there already, or a folder that can't be written */ }
}
async function cmdDraft({ flags }) {
  if (flags.check) {
    let req;
    try { req = JSON.parse(readStdin()); } catch { throw refuse('draft --check reads a JSON request on stdin: { text, id, refs?, status?, schema?, known_hosts?, secret_patterns? }'); }
    let r;
    try { r = checkDraft(req); } catch (e) { throw refuse(e.message); }
    return { code: r.ok ? EXIT.ok : EXIT.blocked, data: r, text: JSON.stringify(r) };
  }
  const cfg = cfgOrSetup();
  hideFromGit(cfg);
  const terms = termsOf(cfg);
  if (flags.build) {
    // An initial build: the drafts waiting in the spoke go on ONE approval (plan + sample shown).
    if (!cfg.spokes[flags.spoke]) throw refuse(`draft --build needs --spoke <one of ${Object.keys(cfg.spokes).join(', ')}>`);
    const split = buildSplit(cfg, pending(cfg, opts).filter((d) => d.spoke === flags.spoke));
    const all = split.build.length; split.build = batchOf(cfg, split.build);
    const lines = split.asked.map((a) => `asked one by one: ${a.id} (${a.why})`);
    if (!split.build.length) return { code: EXIT.ok, data: { build: null, asked: split.asked }, text: [...lines, 'no drafts for a build approval'].join('\n') };
    // Joe 12.09.26: no cap on notes per file, but the card warns above MAX_NOTES_PER_FILE from one file.
    const plan = [flags.plan || `initial build of spoke ${flags.spoke}: ${split.build.length} draft(s) on this one approval; ${split.asked.length} asked one by one`, all > split.build.length ? `${all - split.build.length} more wait for the next build.` : '', perFileWarning(split.build)].filter(Boolean).join(' ');
    const item = openBuild(cfg, { spoke: flags.spoke, plan, notes: split.build }, opts);
    const ask = await askOnce(cfg, item, `build: ${item.notes.length} draft(s)`);
    return { code: ask.blocked ? EXIT.blocked : EXIT.ok, data: { build: item, asked: split.asked }, text: [...lines, ...ask.lines].join('\n') };
  }
  if (flags.material) {
    // A file, or a folder of them (its .md and .txt files, not its subfolders): one model call per file, up to
    // draft.parallel (default 4) at once (0.2.3 A2.g). Estimate first; --yes to spend.
    let files;
    try {
      files = fs.statSync(flags.material).isDirectory()
        ? fs.readdirSync(flags.material, { withFileTypes: true }).filter((d) => d.isFile() && !d.name.startsWith('.') && /\.(md|txt)$/i.test(d.name)).map((d) => path.join(flags.material, d.name)).sort()
        : [flags.material];
    } catch (e) { throw refuse(`cannot read ${flags.material} (${e.code || e.message})`); }
    if (!files.length) throw refuse(`${flags.material} holds no .md or .txt file`);
    const items = files.map((f) => {
      try { return { name: path.basename(f), text: fs.readFileSync(f, 'utf8'), source: `material:${slug(path.basename(f).replace(/\.[^.]+$/, ''), 40)}@${todayIn(cfg)}` }; } catch (e) { throw refuse(`cannot read ${f} (${e.code || e.message})`); }
    });
    if (!flags.spoke) throw refuse('draft --material needs --spoke');
    // The estimate leaves out a file whose drafts are still waiting for approval (premortem F8: a re-run after a failed call).
    const pre = await draftFromMaterials(cfg, items, { spoke: flags.spoke, yes: false, terms, ...opts });
    if (pre.refused) throw refuse(pre.refused);
    const est = pre.estimate;
    const skips = pre.skipped.map((x) => `skipped, its drafts are waiting for approval: ${x.name} (${x.waiting.join(', ')})`);
    const todo = items.length - pre.skipped.length;
    if (!todo) return { code: EXIT.ok, data: { ok: true, nothing_to_do: true, skipped: pre.skipped }, text: [...skips, 'Nothing to draft: every file already has drafts waiting for approval. Nothing was run.'].join('\n') };
    const at = Math.min(cfg.draft?.parallel ?? 4, todo);
    const what = items.length === 1 ? path.basename(files[0]) : `${todo} files in ${path.basename(path.resolve(flags.material))} (one model call each, ${at} at a time)`;
    const estText = `Drafting from ${what} (${est.chars} characters) with the ${est.model} model${est.effort ? ` at ${est.effort} effort` : ''} costs about $${est.calibrated_usd} (padded ${est.calibration}x).`;
    if (!flags.yes) return { code: EXIT.ok, data: { ok: true, estimate_only: true, estimate: est, skipped: pre.skipped, advice: pre.advice }, text: [...skips, `${estText} Estimate only, add --yes once the owner agrees; nothing was run.`, ...pre.advice.map((a) => `advice: ${a}`)].join('\n') };
    const r = await draftFromMaterials(cfg, items, { spoke: flags.spoke, yes: true, terms, ...opts });
    const lines = [...skips, estText, ...r.failed.map((f) => `failed, nothing written from it: ${f.name}: ${f.error}`), ...r.results.map(draftLine),
      ...r.held.map((h) => `not written: "${h.title}" is on the same subject as the waiting draft ${h.like}; approve or reject that one first`),
      ...(r.merged ? [`${r.merged} note(s) on a subject another note already had were merged into it`] : []), ...(r.advice || []).map((a) => `advice: ${a}`)];
    return { code: r.ok ? EXIT.ok : EXIT.blocked, data: { ...r, results: r.results.map(asPrinted) }, text: lines.join('\n') };
  }
  const raw = flags.file ? (() => { try { return fs.readFileSync(flags.file, 'utf8'); } catch (e) { throw refuse(`cannot read ${flags.file} (${e.code || e.message})`); } })() : readStdin();
  const { fm, body, hasFrontmatter } = parseNote(raw);
  if (privateHeaderOdd(raw)) throw refuse(HEADER_RULE);
  const d = { title: flags.title ?? fm.title, type: flags.type ?? fm.type, spoke: flags.spoke, id: flags.id ?? fm.id, source: flags.source ?? fm.sources, tags: flags.tags ?? fm.tags,
    supersedes: flags.supersedes ?? fm.supersedes, aliases: fm.aliases, sot_policy: fm.sot_policy, applies_to: fm.applies_to, confidence: fm.confidence, body: hasFrontmatter ? body : raw, people: peopleOf(flags) };
  const r = await writeDraft(cfg, d, { terms, apply: !flags['dry-run'], ...opts });
  if (r.refused) throw refuse(r.refused);
  return { code: r.ok ? EXIT.ok : EXIT.blocked, data: asPrinted(r), text: [draftLine(r), ...(r.advice || []).map((a) => `advice: ${a}`)].join('\n') };
}
// One owner item (a build) to a person once: the signer (signed approvals), else the chat's question box.
async function askOnce(cfg, item, what) {
  if (signingRequired(cfg)) {
    const sent = await telegram.send([item], cfg, opts);
    return { blocked: sent.problems.length > 0, lines: [`${what} on one card (${item.id}); they count once the owner approves it at the signer${sent.problems.length ? `; ${notSent(sent.problems, 'fewzhun approvals send --channel telegram sends it later')}` : ''}`] };
  }
  // Nobody at this computer can answer, but someone can in Telegram: the card goes to them (0.2.5 review).
  const w = whoAnswers(cfg, opts);
  if (cfg.mode === 'local' && !w.here && w.elsewhere.length) {
    const to = w.elsewhere.map((x) => x.name || x.id).join(', ');
    try { await telegram.send([item], cfg, opts); } catch (e) { return { blocked: true, lines: [`${what} on one approval (${item.id}), which could not be sent to Telegram (${e.message}); it waits. Send it again: fewzhun approvals send --channel telegram --id ${item.id}`] }; }
    return { blocked: false, lines: [`${what} on one approval (${item.id}); nobody at this computer can answer it${w.pane && item.kind === 'build' ? ' in the chat (the pane\'s buttons can)' : ''}, so the card is on its way to ${to} in Telegram. Once they say they have tapped, run fewzhun approvals pull --channel telegram`] };
  }
  if (!chat.offHere(cfg)) {
    const [a] = chat.send([item], cfg, opts);
    return { blocked: false, lines: [`${what} on one approval (${item.id}); they count once the owner approves it. Show this, then ask with the question box (AskUserQuestion), exactly this input:`, asIs(a.show), asIs(JSON.stringify(a.ask))] };
  }
  return { blocked: true, lines: [`${what} on one approval (${item.id}); this server has no signer yet, so they wait for approval (the installer's team sets the signer up)`] };
}
// What a command prints goes into Claude's session: a draft's text without its private parts (the file keeps them).
const asPrinted = (r) => (typeof r.text === 'string' ? { ...r, text: stripPrivate(r.text) } : r);
const draftLine = (r) => (r.refused ? `refused: ${r.refused}` : r.ok
  ? `${r.written ? 'draft written' : 'draft passes (not written: --dry-run)'}: ${r.id} -> ${r.path}.${r.written ? ' It is in the approval queue (fewzhun approvals pending).' : ''}`
  : `blocked: ${r.id}: ${[...r.threats, ...r.problems].join('; ')}`);

// ---------- approvals ----------
const privateDrafts = (n) => `${n} draft${n === 1 ? ' is' : 's are'} private, so ${n === 1 ? 'it is' : 'they are'} never asked about and never moved in. To use one, the owner takes it out of the private folder or takes the mark off`;
function channelOf(cfg, name) {
  if (!ADAPTERS[name]) throw refuse(`--channel must be one of ${Object.keys(ADAPTERS).join(', ')}`);
  const on = cfg.approvals?.channels || [];
  if (on.length && !on.includes(name)) throw refuse(`the ${name} channel is not in approvals.channels for this install`);
  if (name === 'chat' && chat.offHere(cfg)) throw refuse('chat approval is local only, and off when signed approvals are required (use Telegram through the signer, or a GitHub pull request)');
  if (name === 'pane' && signingRequired(cfg)) throw refuse('the pane is off when signed approvals are required (use Telegram through the signer, or a GitHub pull request)');
  return ADAPTERS[name];
}
// The owner-only part of the config file, as it is on disk, and its sha256: printed by verify and check
// so the owner can see who may approve and what is trusted, and spot any change by its sha.
function ownerLines(cfg) {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(cfg.file, 'utf8').replace(/^\uFEFF/, '')); } catch { /* loadConfig already read it */ }
  return [`owner settings sha256: ${ownerViewSha(raw)}`, `owner settings: ${ownerView(raw)}`];
}
// What a signed owner decision is called in the pull lines (0.2.4 premortem fix 8: a guard approval, a build and a
// vouched import were all reported as "setting change ...: applied (null)").
const CHANGE_NAME = { guard_override: 'one-time guard permission', build: 'build approval', vouch: 'vouched import' };
// 0.2.5 (EGM S5): how long a signed permission still lasts, or that it ran out. g = one of approvals signedGrants().
const mins = (ms) => { const n = Math.max(1, Math.round(ms / 60000)); return `${n} minute${n === 1 ? '' : 's'}`; };
const live = (g) => g.age <= GRANT_MS;
const grantLine = (g) => (live(g) ? `approved. Run the blocked call again now, unchanged: it runs once, within 10 minutes of the approval (about ${mins(GRANT_MS - g.age)} left)`
  : `approved, but too late to use: the owner approved it ${mins(g.age)} ago and it lasts 10 minutes, so the call stays blocked. If it is still needed, run fewzhun guard allow-once ${g.sha.slice(0, 16)} again, and ask the owner to say when they have tapped`);
const changeLine = (c, grants = []) => {
  const what = `${CHANGE_NAME[c.kind] || 'setting change'} ${c.id}`;
  if (!c.ok) return `${what}: not applied: ${c.reason}`;
  if (c.kind === 'guard_override') { const g = grants.find((x) => x.id === c.id); return `${what}: ${c.decision !== 'approve' ? 'rejected; the call stays blocked' : g ? grantLine(g) : 'approved, but it does not match a card this install sent, so the call stays blocked'}`; }
  if (CHANGE_NAME[c.kind]) return `${what}: ${c.decision === 'approve' ? 'approved' : 'rejected'}${c.changed ? `; but ${EDITED(c)}` : ''}`;
  return `${what}: ${c.decision === 'approve' ? `applied (${c.key})` : 'rejected, nothing changed'}`;
};
// Cards the signer did not take, or did not confirm: one line, with what to do next. again = how to send them later.
const notSent = (problems, again) => {
  const why = problems.map((p) => p.reason).join('; ');
  if (problems.some((p) => p.outdated)) return `not sent: ${why}`;
  return problems.some((p) => p.unsure) ? `not confirmed: ${why}. Ask the owner whether the card is there: if so, their answer counts (fewzhun approvals pull brings it); if not, ${again}` : `not sent yet (${why}): ${again}`;
};
const pullLines = (lines, got, changes, grants = []) => {
  const s = got.signed;
  lines.push(...s.added.map((x) => `signed: ${x.decision} ${x.kind === 'note' ? '' : `${x.kind} `}${x.note_id} (version ${x.note_sha.slice(0, 12)}) by ${x.approver_name || x.approver_id}`),
    ...got.problems.map((p) => `${p.what}: ${p.reason}`),
    ...changes.map((c) => changeLine(c, grants)),
    // Permissions an earlier pull (the server's 15-minute loop) already brought: the live ones, and those that ran out within the hour.
    ...grants.filter((g) => !changes.some((c) => c.id === g.id) && g.age <= 36e5).map((g) => `${CHANGE_NAME.guard_override} ${g.id}: ${grantLine(g)}`));
  if (s.duplicate) lines.push(`${s.duplicate} statement(s) already pulled`);
  return lines;
};
// Approved is not yet in: promote makes the note active, reindex puts it in search, rules in the agents' files. Nobody runs
// them after a pane press, so whoever looks hears it (0.2.5 review: check said 0 waiting while 6 were).
const notMovedIn = (cfg, n) => `${n} note(s) are approved but not moved in yet, so search does not find them and the rule files do not have them: ${cfg.mode === 'local' ? 'run fewzhun promote --apply, then fewzhun engine reindex, then fewzhun rules' : 'the loop does it within 15 minutes'}`;
async function cmdApprovals({ pos, flags }) {
  const sub = pos[0];
  const cfg = cfgOrSetup();
  // 0.2.5: an open card from an older version that could hide text is closed; said once, on the next of these commands.
  // A setting card that can't be applied any more goes the same way. Not for `pending --json`: a program that lists the
  // queue in the background would use the one notice up (0.2.5 review).
  const quiet = sub === 'pending' && flags.json;
  let told = [];
  const gone = ['pending', 'send', 'pull'].includes(sub) && !quiet ? closeOutdated(cfg, opts).map((id) => `closed: ${id}: ${OUTDATED}`) : [];
  if (['pending', 'send', 'open', 'pull'].includes(sub)) {
    const hid = closePrivate(cfg, opts);
    // Said by the first command whose text a person gets, also when a listing in the background closed it.
    if (!flags.json) { told = hid.map((x) => x.id); gone.push(...hid.map((x) => `closed: ${x.id}: a note on it is private now, or not in its spoke any more. ${signingRequired(cfg) ? 'Unless the owner already tapped yes, its' : 'Its'} other notes wait again: fewzhun draft --build --spoke ${x.spoke} puts them on a new card`)); }
  }
  if (['pending', 'send'].includes(sub) && !quiet && !signingRequired(cfg)) gone.push(...closeStale(cfg, opts).map((x) => `closed: ${x.id}: the config changed since it was asked, so a yes could not be applied; if it is still wanted, propose it again: fewzhun config propose ${x.key} '${JSON.stringify(x.value).replace(/'/g, "'\\''")}'`));
  const r = await cmdApprovalsSub(sub, cfg, { pos, flags });
  tellClosed(cfg, told, opts); // not when the command was refused: then nobody saw it
  return gone.length ? { ...r, text: [...gone, r.text].join('\n') } : r;
}
async function cmdApprovalsSub(sub, cfg, { pos, flags }) {
  if (sub === 'pending') {
    const p = pending(cfg, opts);
    const items = ownerItems(cfg, opts);
    const lines = p.map((d) => `${d.id} (${d.spoke}) ${d.title} | ${d.path} | version ${d.sha.slice(0, 12)}`);
    lines.push(...items.map((it) => `${it.id} (${it.kind === 'vouch' ? `vouched import, ${it.notes.length} note(s)` : it.kind === 'build' ? `build of spoke ${it.spoke}, ${it.notes.length} note(s)` : it.kind === 'guard_override' ? `allow once: ${it.tool} call ${it.command_sha.slice(0, 12)}` : it.kind === 'pane_approver' ? `pane approvals for ${it.name}` : `setting ${it.key}`}) | version ${it.sha.slice(0, 12)}`));
    if (p.approved.length) lines.push(notMovedIn(cfg, p.approved.length));
    if (p.cloudOnly.length) lines.push(`${onlineOnly(p.cloudOnly)}, so a draft among them is not listed. ${KEEP_OFFLINE}`);
    if (p.private) lines.push(privateDrafts(p.private));
    if (p.noId.length) lines.push(`without a valid id (cannot be approved until they have one): ${p.noId.join(', ')}`);
    if (p.noSpoke.length) lines.push(`staged with no spoke for their type folder: ${p.noSpoke.join(', ')}`);
    return { code: EXIT.ok, data: { pending: p.map(({ text, ...x }) => x), owner: items.map(({ text, ...x }) => x), no_id: p.noId, no_spoke: p.noSpoke, ...(p.approved.length ? { approved_waiting: p.approved.length } : {}), ...(p.cloudOnly.length ? { cloud_only: p.cloudOnly.length } : {}), ...(p.private ? { private: p.private } : {}) }, text: lines.join('\n') || 'nothing waits for approval' };
  }
  if (sub === 'send') {
    const ids = list(flags.id);
    // The card that lets this person answer here may be asked in the chat although this install left the chat out: that is what it fixes.
    const rescue = flags.channel === 'chat' && !chat.offHere(cfg) && ids.length > 0 && ids.every((id) => mayAnswerFirst(cfg, readOwnerItem(cfg, id, opts), opts));
    const ch = rescue ? chat : channelOf(cfg, flags.channel);
    // A note on an open build waits on the build's one approval: say so, or take it out (--take-out) to ask it alone.
    const builds = ownerItems(cfg, opts).filter((it) => it.kind === 'build');
    const inBuild = ids.flatMap((id) => builds.filter((it) => it.notes.some((n) => n.id === id)).map((it) => ({ id, build: it.id })));
    if (flags['take-out']) { try { for (const x of inBuild) takeOutOfBuild(cfg, x.id, opts); } catch (e) { throw refuse(e.message); } }
    else if (inBuild.length) {
      return { code: EXIT.ok, data: { in_build: inBuild }, text: inBuild.map((x) => `${x.id}: This note is in ${x.build}. Approve or reject the build, or take this note out to decide it alone: fewzhun approvals send --channel ${flags.channel} --id ${x.id} --take-out`).join('\n') };
    }
    const queue = pending(cfg, opts); const waiting = queue.filter((d) => !ids.length || ids.includes(d.id));
    const no = refusals(cfg, waiting, opts); const drafts = waiting.map((d) => ({ ...d, blocked: no.get(`${d.id}\0${d.sha}`) })); // said on each card before the yes
    const signer = flags.channel === 'telegram' && signingRequired(cfg);
    // The pane decides only a guard override among the owner items (adapters/pane.mjs); the signer gets one only
    // from guard allow-once itself (0.2.4), never from a bulk send.
    // Telegram without a signer takes a setting change, a build or a vouched list when it is named, or when nobody at this
    // computer can answer it; one already sent there is not sent again unless it is named.
    const far = flags.channel === 'telegram' && !signer;
    const alone = far && !whoAnswers(cfg, opts).here;
    const asked = far ? openRequests(cfg, opts).filter((r) => r.channel === 'telegram') : [];
    const items = (signer || ['chat', 'pane', 'telegram'].includes(flags.channel)) ? ownerItems(cfg, opts).filter((it) => (!ids.length || ids.includes(it.id))
      && (flags.channel !== 'pane' || it.kind === 'guard_override') && !(signer && it.kind === 'guard_override')
      && (!far || (['config_change', 'build', 'vouch'].includes(it.kind) && (ids.length > 0 || (alone && !asked.some((r) => r.id === it.id && r.sha === it.sha)))))) : [];
    if (!drafts.length && !items.length) {
      const rows = [...decisionIndex(cfg, opts).values()];
      const why = (id) => { const d = rows.filter((x) => x.id === id).sort((a, b) => (a.at < b.at ? -1 : 1)).pop(); return d?.decision === 'reject' ? `rejected on ${String(d.at).slice(0, 10)} by ${d.approver_name}, so it is not asked again. Change its text and it can be asked` : d ? 'already approved' : 'no draft with that id waits'; };
      return { code: EXIT.ok, data: [], text: ['nothing to send', ...ids.map((id) => `${id}: ${why(id)}`), ...(queue.private ? [privateDrafts(queue.private)] : [])].join('\n') };
    }
    const searcher = signer ? null : createSearch(cfg, { env });
    const cards = [];
    for (const d of drafts) cards.push(signer ? d : await buildCard(cfg, d, { searcher, jev: opts }));
    let sent;
    try { sent = await ch.send([...cards, ...items], cfg, { ...opts, force: ids.length > 0, details: !!flags.details }); } catch (e) {
      if (!e.telegram) throw e;
      return { code: EXIT.blocked, data: { ok: false, reason: e.message }, text: `the cards could not be sent to Telegram (${e.message}); what was not sent still waits. ${e.refused ? 'Telegram will not take them until its bot or chat is set right' : 'Try again in a minute'}` };
    }
    if (flags.channel === 'chat') {
      return { code: EXIT.ok, data: sent, text: sent.map((s) => `${asIs(s.show)}\n\nAsk with the question box (AskUserQuestion), exactly this input:\n${asIs(JSON.stringify(s.ask))}`).join('\n\n---\n\n') };
    }
    if (signer) {
      // The signer shows only the note's own text, so what the other channels print on the card is said here.
      const names = drafts.filter((d) => sent.some((x) => x.id === d.id)).map((d) => [d.id, [d.blocked, namesLine(cfg, d, opts)].filter(Boolean).join(' ')]).filter(([, n]) => n);
      const answered = sent.filter((x) => x.decided); const there = sent.filter((x) => x.existing && !x.decided);
      const lines = [`sent ${sent.length - answered.length - there.length} card(s) to the signer (it posts them to Telegram with its own bot)`,
        ...(there.length ? [`already open at the signer, so not posted again: ${there.map((x) => x.id).join(', ')}. Ask the owner to look for it in Telegram; if it is not there, send it again by naming it (--id)`] : []),
        ...(answered.length ? [`already answered: ${answered.map((x) => x.id).join(', ')}. Run fewzhun approvals pull to bring the answer in`] : []), ...names.map(([id, n]) => `tell the owner about ${id}, the card can't show it: ${n}`), ...sent.skipped.map((s) => `not sent: ${s.id}: ${s.reason}`), ...sent.problems.map((p) => `${p.what}: ${p.reason}`)];
      return { code: sent.problems.length ? EXIT.blocked : EXIT.ok, data: { sent: [...sent], skipped: sent.skipped, problems: sent.problems }, text: lines.join('\n') };
    }
    return { code: EXIT.ok, data: sent, text: flags.channel === 'github' ? `${sent.text}\n${sent.files.join('\n')}` : `sent ${sent.length} card(s) through ${flags.channel}` };
  }
  if (sub === 'pull') {
    const name = flags.channel || (flags.pr ? 'github' : 'telegram');
    const ch = channelOf(cfg, name);
    if (signingRequired(cfg)) {
      // One trust root: a merge counts only once the signer has read it from GitHub and signed it.
      const lines = [];
      if (name === 'github') {
        const gh = await telegram.github(cfg, list(flags.pr), opts);
        for (const g of gh) lines.push(`PR ${g.pr}: the signer signed ${g.signed.length ? g.signed.join(', ') : 'nothing'}${g.skipped.length ? `; skipped: ${g.skipped.map((x) => `${x.file ? `${x.file}: ` : ''}${x.reason}`).join('; ')}` : ''}`);
        lines.push(...gh.problems.map((p) => `PR ${p.pr}: ${p.reason}`));
      }
      let got;
      try { got = await telegram.collect(cfg, opts); } catch (e) {
        return { code: EXIT.blocked, data: { ok: false, reason: e.message }, text: [...lines, `${e.message}; nothing was recorded, and a tap is not lost: try again`].join('\n') };
      }
      const changes = applySignedChanges(cfg, opts);
      const grants = signedGrants(cfg, opts);
      pullLines(lines, got, changes, grants);
      const bad = got.problems.length || changes.some((c) => !c.ok);
      return { code: bad ? EXIT.blocked : EXIT.ok, data: { signed: got.signed.added, refused: got.signed.refused, duplicate: got.signed.duplicate, problems: got.problems, changes, permissions: grants.filter(live).map((g) => ({ id: g.id, seconds_left: Math.round((GRANT_MS - g.age) / 1000) })) }, text: lines.join('\n') || 'no new decisions' };
    }
    let got;
    try { got = name === 'github' ? await ch.collect(cfg, { prs: list(flags.pr) }) : await ch.collect(cfg, opts); } catch (e) {
      if (name !== 'telegram') throw e;
      return { code: EXIT.blocked, data: { ok: false, reason: e.message }, text: `the answers in Telegram could not be read (${e.message}); nothing was recorded, and a tap is not lost: try again` };
    }
    let now = cfg; // who may approve, and every setting, as the answers before this one left them (0.2.5 final review)
    const res = got.map((d) => {
      if (signingRequired(now)) return { id: d.id, ok: false, reason: 'an answer before this one turned signed approvals on, so it counts for nothing here; ask again, through the signer' };
      // An owner card answered in Telegram (sent there because nobody at this computer can answer) is applied, not logged as a note.
      const req = name === 'telegram' ? readRequest(cfg, d.nonce, opts) : null;
      if (!['config_change', 'build', 'vouch'].includes(req?.kind)) return { id: d.id, ...record(now, d, opts) };
      if (req.channel !== 'telegram' || req.id !== d.id || req.sha !== d.sha) return { id: d.id, ok: false, reason: 'the answer does not match the change that card was sent for' };
      const r = chat.answerChange(now, req, d.decision, d.nonce, d.receipt, { ...opts, user: String(d.approver_id) }, 'telegram');
      if (r.settings) now = reloadConfig(now);
      return { id: d.id, ...r };
    });
    const lines = res.map((r) => (r.ok ? `recorded: ${r.row.decision} ${r.row.id} by ${r.row.approver_name}${r.duplicate ? ' (already recorded)' : ''}${r.row.changed ? `; but ${EDITED(r.row)}` : ''}` : `refused: ${r.id}: ${r.reason}`));
    for (const p of got.problems || []) lines.push(p.pr !== undefined ? `skipped PR ${p.pr}: ${p.reason}` : `${p.what}: ${p.reason}`);
    const ok = res.every((r) => r.ok) && !(name === 'telegram' && (got.problems || []).length); // a refused tap is a block; an open PR is not
    return { code: ok ? EXIT.ok : EXIT.blocked, data: { decisions: res, problems: got.problems || [] }, text: lines.join('\n') || 'no new decisions' };
  }
  if (sub === 'open') {
    // The WSSE pane's one listing call (FEWZHUN-93): it writes requests, so it is not part of `pending`.
    if (flags.channel !== 'pane') throw refuse('approvals open --channel pane [--json]');
    if (signingRequired(cfg)) throw refuse('the pane is off when signed approvals are required (use Telegram through the signer, or a GitHub pull request)');
    const r = pane.list(cfg, opts);
    const lines = r.items.map((it) => `${it.nonce ? 'pane' : 'chat only'}: ${it.kind} ${it.id}${it.spoke ? ` (${it.spoke})` : ''} ${it.title}`);
    if (!r.pane_can_approve) lines.push('this computer\'s user is not a pane approver for this install, so a press is refused');
    return { code: EXIT.ok, data: r, text: lines.join('\n') || 'nothing waits for approval' };
  }
  if (sub === 'add-pane') {
    // FEWZHUN-112: the pane registers itself through one owner card (adapters/pane.mjs addPane); sha256 of its key on stdin.
    if (signingRequired(cfg) || chat.offHere(cfg)) throw refuse('the pane approves on a local install without signed approvals only (use Telegram through the signer, or a GitHub pull request)');
    await telegram.recheck(cfg, opts);
    const r = pane.addPane(cfg, { session: flags.session === true ? '' : flags.session, keySha: readStdin().trim().toLowerCase(), name: flags.name === true ? '' : flags.name }, opts);
    if (r.refused) throw refuse(r.refused);
    return { code: r.ok ? EXIT.ok : EXIT.blocked, data: r, text: !r.ok ? r.reason : r.registered ? `the pane session ${r.session} is registered: its Approve and Reject buttons count as ${r.user}`
      : `${asIs(r.show)}\nAsk with the question box (AskUserQuestion), exactly this input; the owner's answer registers the pane:\n${asIs(JSON.stringify(r.ask))}` };
  }
  if (sub === 'decide') {
    const [, nonce, decision] = pos;
    if (!nonce || !['approve', 'reject'].includes(decision) || !flags.session) throw refuse('approvals decide <nonce> approve|reject --session <id> (the pane key on stdin)');
    const r = pane.approve(cfg, { session: flags.session, paneKey: readStdin().trim(), nonce, decision }, opts);
    return { code: r.ok ? EXIT.ok : EXIT.blocked, data: r, text: r.ok ? `recorded: ${r.decision} ${r.kind === 'note' ? '' : `${r.kind} `}${r.id} by ${r.row.approver_name}${r.notes !== undefined ? ` (${r.notes} note(s))` : ''}` : r.reason };
  }
  if (sub === 'retire') {
    // A card for a rule already in force: the owner's Reject (signed at the signer, or in the chat)
    // retires exactly that version; the next rules run (or the loop) takes it out of the rule files.
    const id = pos[1];
    if (!id || !['chat', 'telegram'].includes(flags.channel)) throw refuse('approvals retire <rule id> --channel chat|telegram');
    const ch = channelOf(cfg, flags.channel);
    const rule = activeRule(cfg, id);
    if (!rule) throw refuse(`no active rule with id ${id} in a curated spoke with rule outputs`);
    const card = { ...rule, retire: true, title: flags.channel === 'chat' ? rule.title : `RETIRE? ${rule.title} (Reject retires this rule; Approve keeps it)` };
    if (flags.channel === 'chat') {
      const [a] = ch.send([card], cfg, { ...opts, details: !!flags.details });
      return { code: EXIT.ok, data: a, text: `${asIs(a.show)}\n\nAsk with the question box (AskUserQuestion), exactly this input:\n${asIs(JSON.stringify(a.ask))}` };
    }
    let sent;
    try { sent = await ch.send([card], cfg, { ...opts, force: true }); } catch (e) {
      if (!e.telegram) throw e;
      return { code: EXIT.blocked, data: { ok: false, reason: e.message }, text: `the card could not be sent to Telegram (${e.message}); the rule stays as it is` };
    }
    const bad = sent.problems || [];
    return { code: bad.length ? EXIT.blocked : EXIT.ok, data: { sent: [...sent], problems: bad },
      text: bad.length ? `not sent: ${bad.map((p) => p.reason).join('; ')}` : `sent a retire card for ${id} (version ${rule.sha.slice(0, 12)}): Reject retires it, Approve keeps it; then fewzhun approvals pull and fewzhun rules (the loop does both on a server)` };
  }
  if (sub === 'legacy') {
    const rows = legacyUnnamed(cfg, opts);
    return { code: EXIT.ok, data: rows, text: rows.map((r) => `${r.source}:${r.line} ${r.decision} ${r.id ?? '?'} by ${r.by ?? '(nobody named)'}: ${r.reason}`).join('\n') || 'no unnamed decisions' };
  }
  if (sub === 'verify') {
    const r = await verifyApprovals(cfg, { github: (c, row) => github.verify(c, row), telegram: (c, row) => telegram.verify(c, row, opts) }, opts);
    const who = (x) => `${x.id} (${x.channel}, ${x.decision ? `${x.decision} by ${x.approver_name || x.approver_id}, ` : ''}${x.at})`;
    const sg = cfg.approvals.signing;
    const lines = [...(signingRequired(cfg) ? [`signed approvals required for install ${sg.install}; keys: ${sg.public_keys.map((k) => `${k.id} (${keyFingerprint(k.ed25519_public_key_b64)})`).join(', ')}`,
      `signed statements that verify: ${r.signed.length}`] : []), ...ownerLines(cfg),
    `verified against a record off this box: ${r.verified.length}`, ...r.failed.map((f) => `FAILED: ${who(f.row)}: ${f.reason}`),
    ...r.unverifiable.map((u) => `unverifiable: ${who(u.row)}: ${u.reason}`), ...r.notInForce.map((n) => `not in force: ${who(n.row)}: ${n.reason}`)];
    return { code: r.failed.length || r.notInForce.length ? EXIT.blocked : EXIT.ok, data: { verified: r.verified.length, signed: r.signed.length, failed: r.failed, unverifiable: r.unverifiable, not_in_force: r.notInForce }, text: lines.join('\n') };
  }
  throw refuse('approvals pending | send | open | pull | retire | decide | legacy | verify');
}

// ---------- promote, rules ----------
async function cmdPromote({ flags }) {
  if (flags.ids || flags.by) throw refuse('--ids/--by are gone: a draft is promoted only on a named approval of its exact version (fewzhun approvals send / pull)');
  const cfg = cfgOrSetup();
  const r = promote(cfg, { repo: flags.repo, apply: !!flags.apply, staging: flags.staging, terms: termsOf(cfg), ...opts });
  if (r.refused) throw refuse(`refused: ${r.refused}`);
  const lines = r.report.map((x) => `${x.kind}: ${x.id ?? '-'}${x.path ? ` -> ${x.path}` : ''}${x.why ? ` (${x.why})` : ''}`);
  if (r.commit) lines.push(`commit ${r.commit} (not pushed)`);
  if (r.snapshot) lines.push(`undo: node "${path.join(PLUGIN, 'cli', 'fewzhun.mjs')}" import --undo "${r.snapshot}"`);
  return { code: r.ok ? EXIT.ok : EXIT.blocked, data: r, text: lines.join('\n') };
}
// With signed approvals, rules first pulls the signer's statements fresh (a dropped reject comes back);
// when the signer cannot be reached nothing is written: the rule files stay as they were (stale).
async function cmdRules({ flags }) {
  const cfg = cfgOrSetup();
  if (signingRequired(cfg)) {
    let got;
    try { got = await telegram.collect(cfg, opts); } catch (e) { got = { problems: [{ what: 'the signer', reason: e.message }] }; }
    if (got.problems.length) {
      const why = got.problems.map((p) => `${p.what}: ${p.reason}`).join('; ');
      return { code: EXIT.blocked, data: { ok: false, stale: true, reason: why }, text: `stale: the fresh pull of signed decisions failed (${why}); the rule files were left as they were` };
    }
  }
  const r = generateRules(cfg, { dryRun: !!flags['dry-run'], ...opts });
  const v = r.dryRun ? 'would write' : 'written';
  const lines = [...r.written.map((f) => `${v}: ${f}`), ...r.drift.map((b) => `drift: ${b.file} was changed by hand; ${r.dryRun ? 'it would be backed up to' : 'backed up to'} ${b.backup} and rewritten to the rules in force (generated files are never edited by hand: edit the notes)`),
    ...r.removed.map((f) => `${r.dryRun ? 'would remove' : 'removed'}: ${f}`),
    ...r.refused.map((x) => `refused: ${x.output}: ${x.reasons.join('; ')}`), ...r.failed.map((x) => `failed: ${x.file}: ${x.reason}`), ...r.warnings.map((w) => `warning: ${w}`),
    ...r.notInForce.map((x) => `not in force: ${x.id} (${x.spoke}, ${x.rel}): ${x.reason}`), ...r.retired.map((x) => `retired: ${x.id} (${x.spoke}, ${x.rel}): ${x.reason}`),
    ...r.stray.map((f) => `stray: ${f} (looks like a Fewzhun rule file but Fewzhun did not make it; agents read it as a rule)`), `${r.unchanged.length} file(s) unchanged`];
  return { code: r.ok && !r.notInForce.length && !r.stray.length && !r.drift.length ? EXIT.ok : EXIT.blocked, data: r, text: lines.join('\n') };
}

// ---------- import ----------
async function cmdImport({ pos, flags }) {
  if (flags.undo) {
    const c = cfgOrSetup();
    try { const r = undoImport(flags.undo, { force: !!flags.force, roots: [c.vault, c.harvest?.promote?.repo].filter(Boolean), cfg: c, ...opts }); return { code: EXIT.ok, data: r, text: `restored ${r.restored} file(s); ${r.already} already as before${r.waiting ? `; ${r.waiting} note(s) are approved and can be moved in again (fewzhun promote). Run fewzhun engine reindex, so search follows` : ''}${r.out_list ? '; the out list is back as it was' : ''}${r.withdrawn?.length ? `; withdrawn, nothing waits on them now: ${r.withdrawn.join(', ')}` : ''}` }; } catch (e) { return { code: EXIT.blocked, data: { ok: false, reason: e.message }, text: e.message }; }
  }
  const cfg = cfgOrSetup();
  const r = await importBrain(cfg, { paths: pos, spoke: flags.spoke, policy: flags.policy, vouched: flags.vouched, vouchedBy: flags['vouched-by'], key: flags.key || 'rule_id', repo: flags.repo, apply: !!flags.apply, terms: termsOf(cfg), build: !flags['one-by-one'],
    sort: !!flags.yes, flipIn: flags.in || [], flipOut: flags.out || [], people: peopleOf(flags), ...opts });
  if (r.refused && !r.report) throw refuse(r.refused);
  const ACT = { skip: 'skip', distill: 'distill', needs: 'needs your call' };
  const lines = r.report.map((x) => (ACT[x.action] ? `${ACT[x.action]}: ${x.path}: ${x.reason}${x.search ? ` [${x.search}]` : ''}`
    : `${x.action}: ${x.path}${x.file ? ` -> ${x.file}` : ''} | id ${x.id} (${x.id_kept ? 'kept' : 'new'}) | type ${x.type} (${x.type_from}) | status ${x.status_before ?? 'none'} -> ${x.status} (${x.approval})`
      + `${Object.keys(x.mapped || {}).length ? ` | mapped ${Object.entries(x.mapped).map(([k, v]) => `${k}: ${v}`).join(', ')}` : ''}${x.tag_candidates?.length ? ` | tag candidates ${x.tag_candidates.join(', ')}` : ''}`
      + `${x.lossy?.length ? ` | lossy: ${x.lossy.join(', ')}` : ''}${x.scan?.length ? ` | SCAN: ${x.scan.join('; ')}` : ''}${x.would_block_at_promote?.length ? ` | would block at promote: ${x.would_block_at_promote.join('; ')}` : ''}${x.asked ? ` | asked one by one: ${x.asked}` : ''}`));
  const c = r.counts;
  lines.push(`${r.mode}: ${c.adopt} adopted, ${c.create} created from registries, ${c.unchanged} unchanged, ${c.skipped} skipped; ${c.queued} queued for approval, ${c.vouched} vouched; ${c.scan_hits} with scan hits, ${c.would_block} would be blocked at promote${flags['one-by-one'] ? '' : `; ${c.build} on one build approval`}`);
  lines.push(`groups: In ${c.in}, Out (by rule) ${c.out} (${c.distill} to distill with draft --material), Needs your call ${c.needs}; flip before approving: --in <file|out|needs>,... takes them in, --out <file|in|needs>,... leaves them out`);
  if (r.sort_estimate) lines.push(`the sorter (${r.sort_estimate.model}) can read the ${r.sort_estimate.files} unclear file(s) for about $${r.sort_estimate.usd}: run again with --yes`);
  for (const o of r.suggested_outputs || []) lines.push(`to rebuild the registry from the notes, add to spoke ${flags.spoke}'s outputs: ${JSON.stringify(o)}`);
  if (r.out_list?.files) lines.push(`kept out of search: ${r.out_list.files} file(s) left out of spoke ${flags.spoke} (${r.out_list.file}); take one in with --in`);
  if (r.snapshot) lines.push(`undo: node "${path.join(PLUGIN, 'cli', 'fewzhun.mjs')}" import --undo "${r.snapshot}"`);
  lines.push(...(r.advice || []).map((a) => `advice: ${a}`));
  if (r.mode === 'dry run') lines.push('Nothing was changed. Run again with --apply.');
  if (r.refused) lines.push(`failed: ${r.refused}`);
  let code = r.ok ? EXIT.ok : EXIT.blocked;
  if (r.vouch && signingRequired(cfg)) {
    // Signed install: the vouched notes count only once the owner approves this one list at the signer.
    const sent = await telegram.send([r.vouch], cfg, opts);
    lines.push(`vouched notes: ${r.vouch.notes.length} on one card (${r.vouch.id}); they count once the owner approves it at the signer${sent.problems.length ? `; ${notSent(sent.problems, 'fewzhun approvals send --channel telegram sends it later')}` : ''}`);
    if (sent.problems.length) code = EXIT.blocked;
  } else if (r.vouch && !chat.offHere(cfg)) {
    // Local: the person approves the one list in the chat's question box (the hook records it), or in Telegram.
    const ask = await askOnce(cfg, r.vouch, `vouched notes: ${r.vouch.notes.length}`);
    lines.push(...ask.lines);
    if (ask.blocked) code = EXIT.blocked;
  } else if (r.vouch) {
    lines.push(`vouched notes: ${r.vouch.notes.length} on one list (${r.vouch.id}); this server has no signer yet, so they wait for approval (the installer's team sets the signer up)`);
    code = EXIT.blocked;
  }
  if (r.build) {
    // Joe's bulk build ruling: the queued notes go on ONE approval (plan + sample shown).
    const ask = await askOnce(cfg, r.build, `build: ${r.build.notes.length} imported note(s)`);
    lines.push(...ask.lines);
    if (ask.blocked) code = EXIT.blocked;
  }
  return { code, data: r, text: lines.join('\n') };
}

// ---------- label ----------
async function cmdLabel({ pos, flags }) {
  const sub = pos[0];
  if (sub === 'undo') {
    if (!pos[1]) throw refuse('label undo <snapshot folder>');
    try { const r = undoLabels(pos[1], { force: !!flags.force, root: cfgOrSetup().vault }); return { code: EXIT.ok, data: r, text: `restored ${r.restored} file(s); ${r.already} already as before` }; } catch (e) { return { code: EXIT.blocked, data: { ok: false, reason: e.message }, text: e.message }; }
  }
  if (sub === 'apply' && flags.batch) {
    if (!flags.apply) throw refuse('label apply --batch <file> --apply (the owner\'s yes to the whole batch)');
    let b;
    try { b = JSON.parse(fs.readFileSync(flags.batch, 'utf8')); } catch (e) { throw refuse(`cannot read the batch ${flags.batch} (${e.code || e.message})`); }
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(String(b.id ?? 'batch'))) throw refuse('the batch id may use only letters, digits, - and _');
    const snapshotDir = path.join(path.dirname(path.dirname(path.resolve(flags.batch))), 'snapshots', String(b.id || 'batch'));
    try { const r = applyLabels(b, { snapshotDir, root: cfgOrSetup().vault }); return { code: EXIT.ok, data: r, text: `applied ${r.applied} file(s) (${r.already} already); undo: fewzhun label undo "${snapshotDir}"` }; } catch (e) { return { code: EXIT.blocked, data: { ok: false, reason: e.message }, text: e.message }; }
  }
  if (sub === 'canon') {
    // A v1 canon (a list of ids) as term cards; written to the vocabulary only with --apply (the owner's yes).
    const c = cfgOrSetup();
    termsOf(c); // a broken vocabulary file stops here (exit 3)
    const json = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { throw refuse(`cannot read ${file} as JSON (${e.code || e.message})`); } };
    if (!pos[1]) throw refuse('label canon <canon.json> [--merges <file>] [--definitions <file>] [--apply]');
    const vocab = readTerms(termsPath(c));
    const r = canonTerms(json(pos[1]), { merges: flags.merges ? json(flags.merges) : {}, definitions: flags.definitions ? json(flags.definitions) : {}, have: vocab.terms });
    if (flags.apply && r.terms.length) writeTerms(termsPath(c), { ...vocab, terms: [...vocab.terms, ...r.terms] });
    const lines = [...r.skipped.map((x) => `skipped: ${x.id} (${x.why})`), `${r.terms.length} term card(s), ${r.terms.reduce((a, x) => a + x.aliases.length, 0)} alias(es), ${r.terms.filter((x) => x.definition).length} with a definition${flags.apply ? ` added to ${termsPath(c)}` : '. Nothing was written: on the owner\'s yes, run it again with --apply'}`];
    return { code: EXIT.ok, data: r, text: lines.join('\n') };
  }
  const cfg = cfgOrSetup();
  const spoke = flags.spoke;
  if (!cfg.spokes[spoke]) throw refuse(`label ${sub || ''} needs --spoke <one of ${Object.keys(cfg.spokes).join(', ')}>`);
  if (sub === 'inventory') { const r = inventory(cfg, spoke, { terms: termsOf(cfg), ...opts }); return { code: EXIT.ok, data: r, text: r.text }; }
  if (sub === 'run') {
    const inv = inventory(cfg, spoke, { terms: termsOf(cfg), ...opts });
    if (!flags.yes) return { code: EXIT.blocked, data: { ok: false, estimate_only: true, estimate: inv.estimate }, text: `${inv.text}\nNothing was run: add --yes once the owner agrees.` };
    const r = await candidates(cfg, spoke, { yes: true, maxBatches: flags['max-batches'] ? Number(flags['max-batches']) : Infinity, budget: flags.budget ? Number(flags.budget) : undefined, ...opts });
    const st = r.done ? stageTerms(cfg, spoke, { vocabulary: termsOf(cfg), ...opts }) : null;
    return { code: r.ok ? EXIT.ok : EXIT.blocked, data: { ...r, staged: st }, text: `${inv.text}\n${r.text}${st ? `\n${st.text}` : ''}` };
  }
  if (sub === 'terms') {
    termsOf(cfg); // a broken vocabulary file stops here (exit 3)
    // A merge happens only where the owner named it (--merge "<second term>", comma-separated): never from the model's suggestion alone.
    const r = saveTerms(cfg, spoke, { vocabulary: readTerms(termsPath(cfg)), file: termsPath(cfg), apply: !!flags.apply, merge: list(flags.merge), ...opts });
    const asks = (r.questions || []).map((m) => `merge question: "${m.b}" into "${m.a}" (${m.relation.replace(/_/g, ' ')}; suggestion: ${m.recommended?.answer === 'merge' ? 'merge' : 'keep separate'}).${['same_as', 'alias_of', 'spelling'].includes(m.relation) ? ` Only on the owner's yes: label terms --spoke ${spoke} --merge "${m.b}" --apply` : ''}`);
    return { code: r.ok ? EXIT.ok : EXIT.blocked, data: r, text: [...r.added.map((t) => `${flags.apply ? 'added' : 'would add'}: ${t.id} "${t.term}"${t.aliases.length ? ` (also: ${t.aliases.join(', ')})` : ''}`), ...asks, r.text].join('\n') };
  }
  if (sub === 'candidates') { const r = stageCandidates(cfg, spoke, { vocabulary: termsOf(cfg), ...opts }); return { code: EXIT.ok, data: r, text: r.text }; }
  if (sub === 'apply') {
    const terms = termsOf(cfg);
    const b = proposeLabels(cfg, spoke, { terms, ...opts });
    const sh = await shadowLabels(cfg, spoke, b, { terms, jev: opts, ...opts });
    return { code: EXIT.ok, data: { batch: b.file, items: b.items.length, jev_calls: sh.calls }, text: `${b.items.length} note(s) would change (tags, tag candidates, [term-id] labels). Nothing was written. Review ${b.file}, then: fewzhun label apply --batch "${b.file}" --apply` };
  }
  throw refuse('label inventory | run | terms [--apply] | candidates | apply | canon | undo');
}

// ---------- jev ----------
async function cmdJev({ pos, flags }) {
  const sub = pos[0];
  if (sub === 'status') {
    const st = jevStatus(opts);
    const c = tryConfig();
    const lint = c ? lintQuestions(c) : [];
    const offer = c?.jev?.offer === true; // config jev.offer: the setup skill may ask the client (off by default)
    return { code: lint.length ? EXIT.blocked : EXIT.ok, data: { status: st, lint, offer }, text: `Jev: ${st}; setup ask ${offer ? 'on' : 'off'}${lint.length ? `\nlint (a stop): ${lint.join('; ')}` : ''}` };
  }
  if (sub === 'decline') {
    if (!flags.yes) return { code: EXIT.blocked, data: { ok: false, recorded: false, warning: DECLINE_WARNING }, text: `${DECLINE_WARNING} Nothing was recorded: say this to the owner, and on their yes run it again with --yes.` };
    const f = recordDecline(); return { code: EXIT.ok, data: { file: f }, text: `recorded: Jev declined (${f}); the normal path runs` };
  }
  const cfg = cfgOrSetup();
  if (sub === 'export') {
    if (!flags.question || !flags.dir) throw refuse('jev export --question <name> --dir <folder>');
    try { const r = exportForTune(shadowFile(cfg, opts), { question: flags.question, dir: flags.dir }); return { code: EXIT.ok, data: r, text: `${r.rows} answer(s), ${r.truth_rows} with the normal result, ${r.errors} failed: ${r.results} ${r.truth}` }; } catch (e) { throw refuse(e.message); }
  }
  if (sub === 'ask') {
    const q = pos[1];
    let state;
    try { state = JSON.parse(readStdin()); } catch { throw refuse('jev ask reads the state as JSON on stdin'); }
    let r;
    try { r = await decide(q, state, { cfg, jev: opts }); } catch (e) { throw refuse(e.message); }
    if (flags.normal !== undefined && r.id) { let n = flags.normal; try { n = JSON.parse(n); } catch { /* text */ } logNormal(r.id, n, { cfg, jev: opts }); }
    return { code: EXIT.ok, data: r, text: JSON.stringify(r) };
  }
  throw refuse('jev status | decline | export | ask');
}

// ---------- engine, check ----------
function cmdEngine({ pos, flags }) {
  const cfg = cfgOrSetup();
  if (pos[0] === 'install') {
    try { const r = installEngine(cfg, { lockDir: path.join(PLUGIN, 'engine'), ...opts }); return { code: EXIT.ok, data: r, text: `${r.reused ? 'already installed' : 'installed'}: obsidian-hybrid-search ${r.version} in ${r.dir}` }; } catch (e) { throw setup(e.message); }
  }
  if (pos[0] === 'reindex') {
    const spokes = flags.spoke ? [flags.spoke] : Object.keys(cfg.spokes);
    const out = {};
    for (const s of spokes) {
      if (!cfg.spokes[s]) throw refuse(`no spoke called "${s}"`);
      try { out[s] = engineReindex(cfg, s, opts); } catch (e) { if (e.code === 'ENGINE_MISSING') throw setup(`${e.message}: run fewzhun engine install`); out[s] = { error: e.message }; }
    }
    const bad = Object.values(out).some((x) => x.error);
    return { code: bad ? EXIT.blocked : EXIT.ok, data: out, text: Object.entries(out).map(([s, x]) => (x.error ? `${s}: ${x.error}` : `${s}: ${x.files} note(s) shown, ${x.copied} copied, ${x.removed} removed, reindexed${x.cloud_only ? `; ${x.cloud_only} online-only, not on this computer${x.not_searchable ? `: ${x.not_searchable} of them can't be searched. ${KEEP_OFFLINE}` : ' (searched from their last copy)'}` : ''}`)).join('\n') };
  }
  throw refuse('engine install | reindex [--spoke s]');
}
const HARVEST_IDLE_DAYS = 14;
async function cmdCheck({ flags }) {
  const cfg = cfgOrSetup();
  const lines = [`version: Fewzhun ${JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8')).version}`, `config: ${cfg.file} (${cfg.mode}${cfg.readOnly ? ', 0.1.0 file, read-only' : ''})`];
  const sg = cfg.approvals.signing;
  lines.push(signingRequired(cfg) ? `approvals: signed only (install ${sg.install}; ${sg.public_keys.length} public key(s): ${sg.public_keys.map((k) => keyFingerprint(k.ed25519_public_key_b64)).join(', ')})`
    : `approvals: not signed${cfg.mode === 'server' ? ' (anything running as root on this box could forge one; see references/signed-approvals.md)' : ' (normal for a local install)'}`);
  lines.push(...ownerLines(cfg));
  let code = EXIT.ok;
  const worse = (c) => { code = Math.max(code, c); };
  // 0.2.4 (FEWZHUN-105): an install from before 0.2.3 with no approver: every approval is refused until one is named.
  const ask = firstAsk(cfg, opts);
  const cliHere = path.join(PLUGIN, 'cli', 'fewzhun.mjs');
  if (noApprover(cfg)) {
    lines.push(`approvals: nobody may approve here yet: this install was set up before 0.2.3 and names no approver, so every approval is refused. The one step: ${cfg.mode === 'local'
      ? `ask the owner who approves (whoever uses this computer's login, ${ask.user}, then approves under that name), then ${approverCommand(ask, cliHere)} (in the Bash tool: PowerShell strips its quotes) and the owner answers the question it prints`
      : 'the installer\'s team sets approvals.approvers, or the signer (approvals.signing), in the install config (references/server-install.md)'}`);
    worse(EXIT.blocked);
  }
  // 0.2.5 (EGM S4, D11): people are named, and none of them can answer at this computer.
  const names = (l) => l.map((a) => `${a.name || a.id} (${a.channel}, ${a.id})`).join(', ');
  if (ask.open === 'here') {
    lines.push(`approvals: ${ask.pane ? `the pane's buttons work here for notes, but nobody at this computer can answer a setting change or add another pane: ${names(ask.listed)} may approve, and the pane can't answer those` : `nobody at this computer can approve: ${names(ask.listed)} may, and none of them can answer from this computer (its login is ${ask.user}), so every approval here is refused`}.${ask.refused ? ' The person here was asked and said no.' : ''} If this is the owner's new computer, the one step: ${approverCommand(ask, cliHere)} (in the Bash tool, with the owner's name in place of THEIR NAME), and the owner answers the question it prints. It adds this computer and takes nobody off`);
    worse(EXIT.blocked);
  } else if (cfg.mode === 'local' && !signingRequired(cfg) && !ask.here && ask.elsewhere.length) lines.push(`approvals: nobody at this computer can answer${ask.pane ? ' a setting change (the pane\'s buttons work for notes)' : ''}; ${names(ask.elsewhere)} answers in Telegram (approvals send --channel telegram)${ask.quiet ? '.' : ''}${quietHint(ask, approverCommand(ask, cliHere))}`);
  if (cfg.mode === 'server' && !signingRequired(cfg)) worse(EXIT.blocked); // a server without its signer is not finished
  const engine = enginePath(cfg, opts);
  if (fs.existsSync(engine)) lines.push(`search engine: ${engine}`); else { lines.push(`search engine: missing (${engine}); run fewzhun engine install`); worse(EXIT.setup); }
  const unbuilt = Object.keys(cfg.spokes).filter((s) => !fs.existsSync(path.join(mirrorDir(cfg, s, opts), DB_FILE)));
  lines.push(`index: ${unbuilt.length ? `not built yet for ${unbuilt.join(', ')} (fewzhun engine reindex)` : `built for every spoke (${Object.keys(cfg.spokes).length})`}`);
  if (unbuilt.length) worse(EXIT.setup);
  try { lines.push(`vocabulary: ${readTerms(termsPath(cfg)).terms.length} term(s) in ${termsPath(cfg)}`); } catch (e) { lines.push(`vocabulary: does not load (${e.message})`); worse(EXIT.setup); }
  const p = pending(cfg, opts);
  const builds = ownerItems(cfg, opts).filter((it) => it.kind === 'build'); // their notes wait on the build, not in pending
  const onBuilds = builds.reduce((n, it) => n + it.notes.length, 0);
  const waiting = p.length + onBuilds;
  lines.push(`approvals: ${waiting} note${waiting === 1 ? '' : 's'} waiting${builds.length ? `, ${onBuilds} of them in ${builds.length} build${builds.length === 1 ? '' : 's'}` : ''}${p.noId.length ? `, ${p.noId.length} draft(s) without a valid id` : ''}`);
  if (p.approved.length) lines.push(`approvals: ${notMovedIn(cfg, p.approved.length)}`);
  if (p.cloudOnly.length) { lines.push(`notes: ${onlineOnly(p.cloudOnly)}: search finds only the ones it had copied before, and a draft among them is not listed. ${KEEP_OFFLINE}`); worse(EXIT.blocked); }
  const jobs = readJobs(workDir(cfg, opts));
  if (jobs.loop) { lines.push(`loop: ${jobs.loop.ok ? 'ok' : 'FAILED'} at ${jobs.loop.ts}${jobs.loop.ok ? '' : ` (${String(jobs.loop.reason || '').slice(0, 300)})`}`); if (!jobs.loop.ok) worse(EXIT.blocked); }
  const legacy = legacyUnnamed(cfg, opts);
  if (legacy.length) { lines.push(`approvals: ${legacy.length} unnamed decision(s) that do not count (fewzhun approvals legacy); re-approve them by name`); worse(EXIT.blocked); }
  const rules = generateRules(cfg, { dryRun: true, ...opts });
  for (const r of rules.refused) { lines.push(`rules: refused ${r.output}: ${r.reasons.join('; ')}`); worse(EXIT.blocked); }
  for (const r of rules.drift) { lines.push(`rules: ${r.file} was changed by hand (drift); fewzhun rules (or the loop) rewrites it to the rules in force, keeping a backup`); worse(EXIT.blocked); }
  for (const w of rules.warnings) lines.push(`rules: warning: ${w}`);
  for (const x of rules.notInForce) { lines.push(`rules: not in force: ${x.id} (${x.spoke}, ${x.rel}): ${x.reason}`); worse(EXIT.blocked); }
  for (const x of rules.retired) lines.push(`rules: retired: ${x.id} (${x.spoke}, ${x.rel})`);
  for (const f of rules.stray) { lines.push(`rules: stray: ${f} looks like a Fewzhun rule file but Fewzhun did not make it; agents read it as a rule`); worse(EXIT.blocked); }
  if (rules.written.length || rules.removed.length) lines.push(`rules: ${rules.written.length + rules.removed.length} file(s) out of date (fewzhun rules)`);
  for (const d of rulesDrift(cfg, opts)) { lines.push(`rules: ${d.file} does not match the approved notes it was built from (${d.reasons.join('; ')}); fewzhun rules rewrites it`); worse(EXIT.blocked); }
  // Failure reports saved here and not sent (scripts/report_to_joe.py SAVED LOCALLY: no reporting key on this
  // install, or the relay was down): the skills' <workspace>/.fewzhun-superengine/reports and graph update's. Only
  // report_to_joe.py's saved names ("2026-12-08 1200 - <plugin> - <summary>.md"), never the skills' report-body.md.
  const reportDirs = [cfg.workspace && path.join(cfg.workspace, '.fewzhun-superengine', 'reports'), (() => { try { return path.join(cfg.mode === 'local' ? graphifyHome(opts) : path.join(cfg.code_root, 'graphify'), 'reports'); } catch { return null; } })()].filter(Boolean);
  const unsent = reportDirs.map((d) => { try { return [d, fs.readdirSync(d).filter((f) => /^\d{4}-\d\d-\d\d \d{4} - .*\.md$/.test(f))]; } catch { return [d, []]; } }).filter(([, names]) => names.length);
  if (unsent.length) {
    lines.push(`failure reports: ${unsent.reduce((a, [, f]) => a + f.length, 0)} saved on this computer and not sent (no reporting key on this install, or the relay was down): ${unsent.map(([d]) => d).join(', ')}`);
    // One line each, newest first (the name starts with its local time): the date from the name, skill and step
    // from report_to_joe.py's header lines. Newest 10 unless --details.
    const all = unsent.flatMap(([d, f]) => f.map((n) => [n, d])).sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0));
    const field = (t, k) => new RegExp(`^- \\*\\*${k}:\\*\\* (.*)$`, 'm').exec(t)?.[1].trim() || '(not given)';
    for (const [n, d] of flags.details ? all : all.slice(0, 10)) {
      let head = '';
      try { head = fs.readFileSync(path.join(d, n), 'utf8').slice(0, 4096); } catch { /* gone since the listing */ }
      lines.push(`failure report: ${n.slice(0, 10)} ${n.slice(11, 13)}:${n.slice(13, 15)}, skill ${field(head, 'Skill')}, step ${field(head, 'Step')}`);
    }
    if (!flags.details && all.length > 10) lines.push(`failure reports: ${all.length - 10} more (fewzhun check --details lists them all)`);
  }
  const lint = jevOn(opts) ? lintQuestions(cfg) : []; // without Jev nobody asks these questions
  lines.push(`Jev: ${jevStatus(opts)}${lint.length ? `; lint: ${lint.join('; ')}` : ''}`);
  if (lint.length) worse(EXIT.blocked);
  let shadowBytes = 0;
  try { shadowBytes = fs.statSync(shadowFile(cfg, opts)).size; } catch { /* no shadow log yet */ }
  lines.push(`Jev shadow log: ${(shadowBytes / 1048576).toFixed(2)} MB (${shadowFile(cfg, opts)})`);
  // The harvest (WSSE contract item 6): set up or not, its spoke, its last run (status/harvest.json, or the server job's).
  const hv = jobs.harvest;
  const harvest = { set_up: cfg.mode === 'local' ? !!cfg.harvest?.spoke : !!cfg.harvest?.enabled, spoke: cfg.harvest?.spoke ?? null, last_run: hv?.last_run ?? hv?.ts ?? null, ok: hv ? !!hv.ok : null };
  if (hv) lines.push(`harvest: ${hv.ok ? 'ok' : 'FAILED'} at ${harvest.last_run}${hv.reason ? ` (${String(hv.reason).slice(0, 200)})` : ''}`);
  if (hv && !hv.ok) worse(EXIT.blocked);
  if (!hv && cfg.mode === 'local' && harvest.set_up) lines.push('harvest: switched on, never ran yet (fewzhun harvest local)');
  // Nobody watches the local harvest: one that stopped running is said once sessions have closed that it never read.
  const idle = cfg.mode === 'local' && harvest.set_up && hv?.ok ? Math.floor((Date.now() - Date.parse(harvest.last_run)) / 864e5) : 0;
  if (idle >= HARVEST_IDLE_DAYS) {
    const missed = readSummaries(cfg.workspace).filter((s) => s.date > String(harvest.last_run).slice(0, 10)).length;
    if (missed) { lines.push(`harvest: last ran ${idle} days ago, and ${missed} session(s) closed since are not read (fewzhun harvest local)`); worse(EXIT.blocked); }
  }
  const shown = flags.details ? lines : lines.filter((l) => !l.startsWith('owner settings')); // the owner settings' sha and JSON only with --details
  return { code, data: { ok: code === EXIT.ok, lines: shown, harvest, ...(p.approved.length ? { approved_waiting: p.approved.length } : {}) }, text: shown.join('\n') };
}

// ---------- loop (the server timer, every 15 minutes) ----------
async function cmdLoop() {
  const r = await runLoop(cfgOrSetup(), { env });
  return { code: r.ok ? EXIT.ok : EXIT.blocked, data: r, text: [...r.steps.map((s) => `${s.step}: ${s.ok ? 'ok' : 'FAILED'}${s.text ? ` (${s.text})` : ''}`), r.ok ? 'loop ok' : `loop FAILED: ${r.reason}`].join('\n') };
}

// ---------- graphs: a local install's own (graph install | build), and graph questions ----------
// Local: Fewzhun's own pinned graphify (installed once, idempotently, into the per-user data folder) runs
// the server's graph job (py/graph_job.py) over the spoke's shown notes (the search mirror), and every
// model call goes through claude_guard.py's shim, first on graphify's PATH. The graph lands in the
// workspace's data folder, <data>/graphs/<spoke>/graph.json (core/walk.mjs graphFile); the work folder
// and graphify's cache stay in <data>/graph-work/<spoke>, so unchanged notes are not sent again.
function graphLocal(sub, { pos, flags }) {
  const cfg = cfgOrSetup();
  if (cfg.mode !== 'local') throw refuse(`graph ${sub} is for a local install; on a server the nightly graph job builds the graphs (graph-build)`);
  const version = cfg.graph?.graphify_version || GRAPHIFY_VERSION;
  const install = () => { try { return installGraphify(version, opts); } catch (e) { throw setup(e.message); } };
  if (sub === 'install') {
    if (pos.length) throw refuse('graph install takes no arguments');
    const r = install();
    return { code: EXIT.ok, data: r, text: `${r.reused ? 'already installed' : 'installed'}: graphifyy ${r.version} in ${r.venv}` };
  }
  const spoke = pos[0];
  if (pos.length !== 1 || !Object.hasOwn(cfg.spokes, spoke)) throw refuse(`graph build <spoke> [--yes], where spoke is one of: ${Object.keys(cfg.spokes).join(', ')}`);
  // Before any estimate: with no claude command line the graph is neither offered nor priced.
  const claude = env.FEWZHUN_CLAUDE || findClaude(env);
  if (!claude) throw setup('the graph can\'t be made on this computer yet: it makes its model calls through Claude Code\'s command line (claude), and none was found (not on PATH, and this is not a Claude Code session with CLAUDE_CODE_EXECPATH). Everything else works; search does not need the graph');
  let mirror;
  try { mirror = syncMirror(cfg, spoke, opts); } catch (e) { throw setup(e.message); }
  const gm = stepModel(cfg, 'graph'); // graph.model / graph.effort, owner settings (default sonnet, high)
  const est = graphEstimate(mirror.dir, priceOf(gm.model));
  if (!est.notes) return { code: EXIT.ok, data: { ok: true, spoke, notes: 0 }, text: `${spoke} has no shown notes yet, so there is nothing to graph.` };
  const pad = padOf(gm.model); // per model, so the estimate never comes in low (premortem F10)
  const usd = Math.max(0.01, Math.ceil(est.plain_usd * pad * 100) / 100);
  const first = fs.existsSync(graphifyPaths(graphifyHome(opts)).graphify) ? '' : ' First it installs graphify, once, in Fewzhun\'s folder on this computer.';
  const time = est.minutes < 90 ? `${est.minutes} minutes` : `${(est.minutes / 60).toFixed(1)} hours`;
  const big = est.calls > BIG_BUILD_CALLS ? ` This is a big build: it uses a meaningful share of the Claude plan's usage window and runs for hours in the background, so the owner may prefer to build it later or overnight.` : '';
  const estText = `The graph of ${spoke} (${est.notes} notes) takes about ${est.calls} model call(s) with the ${gm.model} model${gm.effort ? ` at ${gm.effort} effort` : ''} on this computer's Claude login: about $${usd.toFixed(2)} at ${gm.model}'s list price (padded ${pad}x) and about ${time} (about ${MINUTES_PER_CALL} minutes a call).${big} Unchanged notes already in the graph are not sent again. There is no time limit: it runs as long as it keeps reading notes. If it reads no new note for a while it is stopped, and running it again goes on from where it stopped; a model call cut off then is sent again and counted.${first}`;
  if (!flags.yes) return { code: EXIT.blocked, data: { ok: false, estimate_only: true, estimate: { ...est, usd } }, text: `${estText}\nNothing was run: add --yes once the owner agrees.` };
  const fake = env.FEWZHUN_GRAPHIFY; // test seam: a stand-in graphify, so nothing is installed
  const g = fake ? activeGraphify(version, opts) : install(); // a newer graphify that passed graph update's test, else the pin
  const python = env.FEWZHUN_PYTHON || g.python;
  // graphify runs `claude` from PATH (on Windows claude.cmd first): this shim runs the shipped
  // py/shim/claude-shim (claude_guard.shim) with the venv's Python. ponytail: a % or " in either path
  // breaks the Windows shim; such a path has not been seen in a per-user data folder.
  const win = process.platform === 'win32';
  const sq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
  const shimScript = path.join(PLUGIN, 'py', 'shim', 'claude-shim');
  const shim = path.join(g.shim, win ? 'claude.cmd' : 'claude');
  fs.mkdirSync(g.shim, { recursive: true });
  fs.writeFileSync(shim, win ? `@chcp 65001>nul\r\n@"${python}" -E -s -B "${shimScript}" %*\r\n` : `#!/bin/sh\nexec ${sq(python)} -E -s -B ${sq(shimScript)} "$@"\n`);
  if (!win) fs.chmodSync(shim, 0o755);
  const graphify = !fake ? [g.graphify] : /\.(mjs|js)$/i.test(fake) ? [process.execPath, fake] : /\.py$/i.test(fake) ? [python, fake] : [fake];
  const wd = workDir(cfg, opts);
  const job = path.join(wd, 'graph-work', 'job.json');
  // The person's profile and PATH for the model run (claude_guard.py takes only its own list of names; never the OAuth token).
  const vars = Object.fromEntries(Object.entries(claudeEnv(env)).filter(([k]) => k.toUpperCase() !== 'CLAUDE_CODE_OAUTH_TOKEN'));
  fs.mkdirSync(path.dirname(job), { recursive: true, mode: 0o700 });
  fs.writeFileSync(job, `${JSON.stringify({
    root: wd, timezone: 'UTC', spokes: { [spoke]: {} },
    graph: { enabled: true, backend: 'claude-cli', min_nodes: 1, graphify, spokes_dir: path.dirname(mirror.dir), work_root: path.dirname(job), shim_dir: g.shim,
      stuck_minutes: cfg.graph?.stuck_minutes, stuck_retries: cfg.graph_stuck_retries }, // unset: the job's defaults (20, 2); 20 outlasts one model call's cap (claude.max_run_minutes, 15)
    claude: { local: true, bin: claude, model: gm.model, ...(gm.effort ? { effort: gm.effort } : {}), env: vars, retries: 1, retry_minutes: 0 },
  }, null, 2)}\n`, { mode: 0o600 });
  const statusFile = path.join(wd, 'status', 'graph.json');
  fs.rmSync(statusFile, { force: true });
  const childEnv = { PATH: env.PATH || '/usr/bin:/bin', HOME: os.homedir(), LANG: 'C.UTF-8', PYTHONIOENCODING: 'utf-8' };
  for (const k of ['SYSTEMROOT', 'SystemRoot', 'USERPROFILE']) if (env[k]) childEnv[k] = env[k];
  const r = spawnSync(python, ['-E', '-s', path.join(PLUGIN, 'py', 'graph_job.py'), '--config', job, '--spoke', spoke], { encoding: 'utf8', env: childEnv, windowsHide: true });
  let s = null;
  try { s = JSON.parse(fs.readFileSync(statusFile, 'utf8')); } catch { /* the job wrote no status */ }
  const res = s?.spokes?.[spoke];
  const file = graphFile(cfg, spoke, opts);
  const said = (res?.messages || []).map((m) => `\n${m}`).join(''); // notes left out, stuck runs tried again
  // Stuck (no new note read for graph.stuck_minutes, after graph_stuck_retries quiet tries): the person decides, never Claude.
  if (res?.stuck) return { code: EXIT.blocked, data: { ok: false, stuck: true, spoke, reason: res.reason, notes_read: res.notes_read, model_calls: res.llm_calls }, text: `${estText}${said}\nThe graph of ${spoke} got ${res.reason}. Nothing it read is lost, and any graph it had before is kept.\nAsk the person with the question box, one plain question with three choices: "Building the graph has stopped making progress. Keep waiting, try again, or stop for now?" Keep waiting and Try again are the same: run this build again (graph build ${spoke} --yes); it goes on from where it stopped. Stop: leave it; the next build goes on from here.` };
  if (r.status === 0 && res?.ok) return { code: EXIT.ok, data: { ok: true, spoke, nodes: res.nodes, model_calls: res.llm_calls, file, messages: res.messages }, text: `${estText}${said}\nThe graph of ${spoke} is built: ${res.nodes} nodes, ${res.llm_calls} model call(s). Saved to ${file}.` };
  const why = res?.reason || s?.reason || String(r.error?.code || r.stderr || r.stdout || `exit ${r.status}`).trim().split('\n').pop();
  // graphify ran and failed on a newer version graph update switched to: back to its fallback (a refusal
  // before graphify ran, such as the login guard, is not graphify's fault and switches nothing). Only graphify's
  // own failure (graphify_fault: it crashed or made a bad graph) rejects the version; a failed model call does not.
  const back = g.active && res && !res.ok ? switchBack(graphifyHome(opts), g.version, { reject: !!res.graphify_fault }) : null;
  const backText = !back ? '' : res.graphify_fault ? `\nThis build used the newer graphify ${g.version}, so Fewzhun switched back to graphify ${back} and will not use ${g.version} again. Run the build again.`
    : `\nThis build used the newer graphify ${g.version} and failed, not through graphify itself (a model call failed or the run was stopped), so Fewzhun switched back to graphify ${back} for now; a later graph update may try ${g.version} again. Run the build again.`;
  return { code: EXIT.blocked, data: { ok: false, spoke, reason: why, ...(back ? { switched_back: { from: g.version, to: back } } : {}) }, text: `${estText}${said}\nThe graph of ${spoke} was not built: ${why}. Any graph it had before is kept.${backText}` };
}
// A local install's graph of a spoke (parsed), for graph query|explain|path. Only a graph Fewzhun built
// (<data>/graphs/<spoke>), as viewer/view.mjs: graphFile's 0.2.1 fallback, <workspace>/graphify-out, is graphify
// run over the raw notes, so its labels can carry <private> text, drafts and other spokes.
function localGraph(spoke) {
  const cfg = cfgOrSetup();
  if (!Object.hasOwn(cfg.spokes, spoke)) throw new Skip(`no spoke called "${spoke}"`);
  const file = graphFile(cfg, spoke, opts);
  const g = file === path.join(cfg.workspace, 'graphify-out', 'graph.json') ? null : readGraph(file);
  if (!g) throw new Skip(`no graph yet for ${spoke} (graph build ${spoke} makes it)`);
  return g;
}
// graph update: a newer graphifyy from PyPI, installed beside the working one and tested on the built-in sample
// notes before it is used (core/graphify-update.mjs). Local: the per-user graphify, started by the SessionStart
// hook at most weekly (hooks/graphify-update.mjs); server: <code_root>/graphify, from fewzhun-graphify-update.timer.
// Test seam: FEWZHUN_PYPI_LATEST stands in for PyPI's answer.
async function graphUpdate({ pos }) {
  if (pos.length) throw refuse('graph update takes no arguments');
  const cfg = cfgOrSetup();
  const local = cfg.mode === 'local';
  const vars = Object.fromEntries(Object.entries(claudeEnv(env)).filter(([k]) => k.toUpperCase() !== 'CLAUDE_CODE_OAUTH_TOKEN'));
  let jobBase;
  try { jobBase = local ? { timezone: 'UTC', claude: { local: true, bin: env.FEWZHUN_CLAUDE || findClaude(env) || 'claude', model: 'haiku', env: vars, retries: 1, retry_minutes: 0 } } : JSON.parse(fs.readFileSync(cfg.file, 'utf8')); } catch (e) { throw setup(`the server config does not read: ${e.message}`); }
  let home;
  try { home = local ? graphifyHome(opts) : path.join(cfg.code_root, 'graphify'); } catch (e) { throw setup(e.message); }
  const r = await updateGraphify({
    home, local, jobBase, env, pinVenv: local ? undefined : path.join(cfg.code_root, 'venv'), pin: cfg.graph?.graphify_version || GRAPHIFY_VERSION, jobPython: env.FEWZHUN_PYTHON || (local ? undefined : 'python3'),
    ...(env.FEWZHUN_PYPI_LATEST ? { latest: async () => env.FEWZHUN_PYPI_LATEST } : {}),
  });
  return { code: r.result === 'error' ? EXIT.blocked : EXIT.ok, data: r, text: updateText(r) };
}
// Opens a file in the default browser, detached (Windows explorer.exe, macOS open, Linux xdg-open); any failure is
// ignored (the path is printed anyway). Test seam: FEWZHUN_OPENER, a .mjs run with the file instead.
function openFile(file) {
  const [cmd, args] = env.FEWZHUN_OPENER ? [process.execPath, [env.FEWZHUN_OPENER, file]]
    : [process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open', [file]];
  try { const c = spawn(cmd, args, { detached: true, stdio: 'ignore' }); c.on('error', () => {}); c.unref(); } catch { /* not opened */ }
}
// graph view: one offline page of the graph (viewer/view.mjs) in <data>/viewer/<workspace's data folder name>/, or
// --out. Every spoke without a spoke name. Not in <data>/workspaces (the guard protects it), so Claude can open the
// page in the Browser pane; the page holds only shown notes with <private> parts removed. --open opens it itself,
// so Claude never needs a shell command naming the path. Nothing is uploaded (pages run 3 to 33 MB).
function graphView({ pos, flags }) {
  const cfg = cfgOrSetup();
  if (cfg.mode !== 'local') throw refuse('graph view is for a local install; on a server the brain viewer (/view) shows each spoke\'s graph page');
  if (pos.length > 1 || (pos.length && !Object.hasOwn(cfg.spokes, pos[0]))) throw refuse(`graph view [spoke] [--out <file>] [--open], where spoke is one of: ${Object.keys(cfg.spokes).join(', ')}`);
  if (flags.out === true || flags.out === '') throw refuse('--out needs a file name');
  // --out: an .html file outside Fewzhun's own files (the config, the rule outputs, <data>/workspaces), which the
  // guard protects from Claude and this command must not overwrite for it.
  if (flags.out) {
    const out = path.resolve(String(flags.out));
    if (!/\.html$/i.test(out)) throw refuse('--out must be a file name ending in .html');
    const inside = (d) => { const r = path.relative(path.resolve(d), out); return !r || (!r.startsWith('..') && !path.isAbsolute(r)); };
    const at = cfg.workspace || cfg.vault || cfg.root || '/';
    const rules = Object.values(cfg.spokes).flatMap((sp) => (Array.isArray(sp?.outputs) ? sp.outputs : [])).map((o) => (o?.kind === 'claude-rules' ? o.dir : o?.path)).filter((x) => typeof x === 'string' && x).map((x) => path.resolve(at, x));
    let data = null;
    try { data = path.join(dataDir(opts), 'workspaces'); } catch { /* no data folder */ }
    const bad = [cfg.file, ...rules, data].filter(Boolean).find(inside);
    if (bad) throw refuse(`--out may not be inside Fewzhun's own files (${bad}); choose another folder, or leave --out off`);
  }
  const spokes = pos.length ? pos : Object.keys(cfg.spokes);
  const search = createSearch(cfg, { env });
  const page = graphPage(cfg, spokes, { read: (rel, spoke) => search.read(rel, { spoke }), env });
  if (!page.graphs) return { code: EXIT.blocked, data: { ok: false, missing: page.missing }, text: `No graph yet for ${page.missing.join(', ')}, so there is no page to show. graph build <spoke> makes one.` };
  let file;
  try {
    file = flags.out ? path.resolve(String(flags.out)) : path.join(dataDir(opts), 'viewer', path.basename(workDir(cfg, opts)), `${pos[0] || 'all-spokes'}.html`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, page.html);
  } catch (e) { throw setup(`the graph page could not be written: ${e.message}`); }
  const lines = [`Graph page for ${spokes.join(', ')}: ${page.notes} notes, ${page.links} links.${page.missing.length ? ` No graph yet for ${page.missing.join(', ')} (graph build <spoke> makes one); their notes show without links.` : ''}`,
    `Saved to ${file}`, `It works offline${flags.open ? ' and was opened in the default browser' : ''}; it can also be opened in the Browser pane.`];
  if (flags.open) openFile(file);
  return { code: EXIT.ok, data: { ok: true, file, opened: !!flags.open, notes: page.notes, links: page.links, missing: page.missing }, text: lines.join('\n') };
}
async function cmdGraph({ pos }) {
  const [sub, ...rest] = pos;
  if (sub === 'install' || sub === 'build') return graphLocal(sub, parse(rest));
  if (sub === 'update') return graphUpdate(parse(rest));
  if (sub === 'view') return graphView(parse(rest));
  if (sub === 'stats') {
    const a = parse(rest);
    if (a.pos.length !== 1) throw refuse('graph stats <spoke> [--json]');
    if (cfgOrSetup().mode !== 'local') throw refuse('graph stats is for a local install'); // no config, or one that does not load: 3 (EGM S-I11)
    let s;
    try { s = graphStats(localGraph(a.pos[0])); } catch (e) { throw refuse(e.message); }
    return { code: EXIT.ok, data: { spoke: a.pos[0], ...s }, json: !!a.flags.json,
      text: [`graph of ${a.pos[0]}: ${s.nodes} nodes, ${s.links} links, ${s.between_notes} between notes`, ...Object.entries(s.link_types).map(([r, n]) => `  ${r}: ${n}`)].join('\n') };
  }
  const need = { query: 2, explain: 2, path: 3 }[sub];
  if (!need || rest.length !== need) throw refuse('graph query|explain "<text>" <spoke> | graph path "<from>" "<to>" <spoke> | graph install | graph build <spoke> [--yes] | graph update | graph view [spoke]');
  // A local install answers from its own graph with its own graphify; a server (or a worker with a brain address) over HTTP.
  const local = !useHttp({}) && tryConfig()?.mode === 'local';
  return viaHttp(async () => {
    const spoke = rest[rest.length - 1];
    const args = rest.slice(0, -1);
    if (args.some((a) => !a.trim() || a.startsWith('-'))) throw new Skip('graph text may not be empty or start with "-"');
    const graph = local ? localGraph(spoke) : await get(`/graph/${encodeURIComponent(spoke)}/graph.json`, { 404: 'no graph yet for that spoke (the nightly graph job builds it)' });
    const codeRoot = tryConfig()?.code_root || path.resolve(PLUGIN, '..');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-graph-'));
    const gj = path.join(tmp, 'graph.json');
    try {
      fs.writeFileSync(gj, `${JSON.stringify(graph)}\n`, { mode: 0o600, flag: 'wx' });
      let bin = env.FEWZHUN_GRAPHIFY || env.FEWZHUN_BOX_GRAPHIFY || (local ? activeGraphify(tryConfig()?.graph?.graphify_version || GRAPHIFY_VERSION, opts).graphify : path.join(codeRoot, 'venv', 'bin', 'graphify'));
      let argv = [sub, ...args, '--graph', gj];
      if (/\.(mjs|js)$/i.test(bin)) { argv = [bin, ...argv]; bin = process.execPath; } // test seam
      const r = spawnSync(bin, argv, { encoding: 'utf8', timeout: 120000, env: { PATH: env.PATH || '/usr/bin:/bin', HOME: os.homedir(), LANG: 'C.UTF-8', PYTHONIOENCODING: 'utf-8', ...(env.SystemRoot ? { SystemRoot: env.SystemRoot } : {}) }, windowsHide: true });
      if (r.error || r.status !== 0) throw new Skip(`graphify ${sub} failed: ${r.error?.code || r.signal || `exit ${r.status}`} ${(r.stderr || '').trim().slice(-200)}`);
      return { code: EXIT.ok, text: `${r.stdout.trimEnd()}\nBrain: graph of ${spoke} (graphify ${sub})`, data: { ok: true, out: r.stdout } };
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
}
// guard allow-once <sha>: the owner may let one call the guard blocked run once. The guard wrote the blocked call to
// approvals/guard/<sha>.json (Claude cannot write there); this opens a guard_override owner item from that record and
// asks it in the question box (the pane: approvals send --channel pane --id <item>). Only the person's answer grants it.
// 0.2.4 (FEWZHUN-108): with signed approvals the item goes to the signer as a card, and only its signed statement grants it.
async function cmdGuard({ pos }) {
  const [sub, sha, ...more] = pos;
  if (sub !== 'allow-once' || !/^[0-9a-f]{12,64}$/.test(String(sha ?? '')) || more.length) throw refuse('guard allow-once <sha> (the sha the guard printed when it blocked the call)');
  const cfg = cfgOrSetup();
  if (!signingRequired(cfg) && chat.offHere(cfg)) throw refuse('this server has no signer yet, so a blocked call has no one to allow it once; the installer\'s team sets approvals.signing in the install config (references/server-install.md)');
  const dir = guardDir(cfg, opts);
  let names = [];
  try { names = fs.readdirSync(dir).filter((f) => f.startsWith(sha) && /^[0-9a-f]{64}\.json$/.test(f)); } catch { /* none blocked yet */ }
  if (names.length !== 1) throw refuse(names.length ? `more than one blocked call starts with ${sha}; give more of the sha` : `no blocked call with sha ${sha} in this install (the guard records the calls it blocks in ${dir})`);
  let rec;
  try { rec = JSON.parse(fs.readFileSync(path.join(dir, names[0]), 'utf8')); } catch (e) { throw refuse(`the blocked call record cannot be read (${e.message})`); }
  const call = { tool: String(rec.tool), cwd: String(rec.cwd), command: String(rec.command) };
  if (guardSha(call) !== names[0].slice(0, 64)) throw refuse('the blocked call record does not match its sha; nothing was opened');
  // Only blocks the owner may allow once carry what they would do (the guard never records one that records an approval
  // or turns the guard off).
  if (typeof rec.danger !== 'string' || !rec.danger) throw refuse('that block cannot be allowed once (it records an approval or turns the guard off), or it was recorded by an older guard; nothing was opened');
  const fields = { kind: 'guard_override', ...call, command_sha: guardSha(call), danger: rec.danger.slice(0, 120), reason: String(rec.reason ?? '').slice(0, 500) };
  // A try the signer never confirmed left its item waiting: the same item is sent again, not one more (0.2.5, EGM nit 4).
  const unsent = !signingRequired(cfg) ? null : ownerItems(cfg, opts).find((it) => Object.keys(fields).every((k) => it[k] === fields[k]) && !openRequests(cfg, opts).some((r) => r.id === it.id && r.card_id));
  const item = unsent || openOwnerItem(cfg, fields, opts);
  if (signingRequired(cfg)) {
    const sent = await telegram.send([item], cfg, opts);
    const bad = sent.problems.length > 0;
    // 0.2.4 premortem fix 6: the signer refused the card itself, which is what one set up before 0.2.4 does with this
    // kind. Nothing reached the owner, so the item is taken back (no orphan per try) and the cause is said.
    if (sent.problems.some((p) => p.outdated)) {
      fs.rmSync(path.join(approvalPaths(cfg, opts).owner, `${item.id}.json`), { force: true });
      return { code: EXIT.blocked, data: { override: null, signer_outdated: true, problems: sent.problems },
        text: `The owner could not be asked: ${sent.problems.map((p) => p.reason).join('; ')}. Nothing is waiting. Until then, do it the skills' way.` };
    }
    return { code: bad ? EXIT.blocked : EXIT.ok, data: { override: item.id, sha: item.sha, sent, problems: sent.problems },
      text: `${asIs(item.text)}\n${bad ? notSent(sent.problems, `run fewzhun guard allow-once ${sha} again once the signer answers`) : `sent to the owner as an approval card (${item.id}). Ask the owner to say when they have tapped: the permission lasts 10 minutes from the tap. Then run fewzhun approvals pull, and the same call again, unchanged.`}` };
  }
  // Too long for the question box (premortem F14): the pane shows the item's whole text and decides it.
  if (showText(call.command).length > 1500) {
    return { code: EXIT.ok, data: { override: item.id, sha: item.sha, pane_only: true },
      text: `${asIs(item.text)}\nThis call is too long to show in the question box (${showText(call.command).length} characters), so the owner decides it in the Fewzhun pane (the pane lists it). If the owner approves there, run the same call again, unchanged, within 10 minutes.` };
  }
  const [a] = chat.send([item], cfg, opts);
  return { code: EXIT.ok, data: { override: item.id, sha: item.sha, ...a },
    text: `${asIs(a.show)}\nAsk with the question box (AskUserQuestion), exactly this input; if the owner approves, run the same call again, unchanged, within 10 minutes:\n${asIs(JSON.stringify(a.ask))}` };
}
function cmdSync() {
  const res = sync(cfgOrSetup(), { log: (s) => process.stdout.write(`${s}\n`) });
  if (!res.ok) return { code: EXIT.blocked, data: res, text: `sync failed: ${res.errors.join('; ')}` };
  return { code: EXIT.ok, data: res, text: `sync ok${res.pending.length ? ` (still pending: ${res.pending.join(', ')})` : ''}` };
}
async function cmdStatus() {
  const c = tryConfig();
  const lines = [`config: ${configFile()} ${c ? '(readable)' : '(not readable by this user, or invalid)'}`];
  const url = serverUrl();
  lines.push(`address: ${url || 'unknown (set FEWZHUN_URL)'}`);
  if (url) { try { const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5000) }); lines.push(`service: ${r.status === 200 ? 'answering' : `HTTP ${r.status}`}`); } catch { lines.push('service: not answering'); } }
  lines.push(`token file: ${tokenFile()} (${readToken() ? 'present' : 'missing'})`);
  let meJobs = {};
  if (url && readToken()) { try { const me = await get('/me'); meJobs = me.jobs || {}; lines.push(`reader: ${me.reader}; spokes: ${me.spokes.join(', ') || 'none'}; viewer graphs: ${me.view ? 'yes' : 'no'}`); } catch (e) { lines.push(`reader: ${e.message}`); } }
  // A worker cannot read the server's status files; the service's /me reports the same jobs.
  const local = readJobs(env.FEWZHUN_ROOT || env.FEWZHUN_BOX_ROOT || c?.root || '/opt/fewzhun-box');
  const jobs = Object.keys(local).length ? local : meJobs;
  for (const [job, s] of Object.entries(jobs)) lines.push(`job ${job}: ${s.ok ? 'ok' : 'FAILED'} at ${s.ts || s.finished || 'unknown time'}${s.ok ? '' : ` (${String(s.reason || 'no detail').slice(0, 200)})`}`);
  if (!Object.keys(jobs).length) lines.push('jobs: no status files yet');
  return { code: EXIT.ok, data: { lines }, text: lines.join('\n') };
}
// The Python jobs (harvest, the nightly graph): python3 <app>/py/<module>.py with the arguments as an
// argv array, never through a shell; stdio shared so their output and exit code show.
// FEWZHUN_PYTHON (FEWZHUN_BOX_PYTHON) overrides python3 (tests); a .mjs/.js value runs under this Node.
// harvest local (FEWZHUN-96): the local harvest of workspace-superengine's session summaries (core/harvest.mjs). No
// config, no harvest spoke or a fenced workspace: exit 0 with one line, nothing created.
async function cmdHarvestLocal({ pos }) {
  if (pos.length > 1) throw refuse('harvest local [--json]'); // --ask-model (0.2.3, 0.2.4) is still taken and changes nothing: the check always runs
  let cfg;
  try { cfg = cfgOrSetup(); } catch (e) { if (e.code === EXIT.setup) return { code: EXIT.ok, data: { ok: true, created: 0, reason: e.message }, text: `nothing harvested: ${e.message}` }; throw e; }
  if (cfg.mode !== 'local') throw refuse('harvest local is for a local install; a server runs: harvest run');
  const r = await harvestLocal(cfg, { terms: termsOf(cfg), ...opts });
  const over = r.over.next + r.over.old;
  const lines = [...(r.lines.read || !r.reason ? [`harvest: ${r.created} draft(s)${r.build ? ` (the plain ones on one approval, ${r.build})` : ''}; ${r.held} lesson(s) held until a second session; ${r.blocked} blocked${r.lines.joined ? `; ${r.lines.joined} line(s) joined to a note already drafted` : ''}${r.left ? `; ${r.left} line(s) left for the next run` : ''}${r.unconfirmed ? `; ${r.unconfirmed} line(s) wait to be confirmed` : ''}${r.suggested ? `; ${r.suggested} line(s) left alone, already offered as suggestions` : ''}${r.retracted ? `; ${r.retracted} line(s) left out, taken back in a later session` : ''}${r.unread ? `; ${r.unread} session record(s) could not be opened now, and are read once they can be` : ''}${r.checks ? `; ${r.checks} same-lesson check(s) made with Claude` : ''}${r.scan ? `; first run: ${r.scan.summaries} session note${r.scan.summaries === 1 ? '' : 's'} read, ${r.scan.lessons} strong lesson(s) found` : ''}${over ? `; ${over} strong lesson(s) did not fit: ${[...(r.over.next ? [`the next run takes ${r.over.next}`] : []), ...(r.over.old ? [`${r.over.old} from older sessions come back when a new session says them again`] : [])].join(', ')}` : ''}`] : []),
    ...(r.reason ? [r.reason] : []),
    ...r.blocked_items.map((b) => `blocked: ${b.key}: ${b.reason}`), ...(r.asked || []).map((a) => `asked one by one: ${a.id} (${a.why})`)];
  return { code: r.ok ? EXIT.ok : EXIT.blocked, data: r, text: lines.join('\n') };
}

function pyJob(module) {
  return ({ raw }) => {
    let bin = env.FEWZHUN_PYTHON || env.FEWZHUN_BOX_PYTHON || 'python3';
    let argv = ['-E', '-s', path.join(PLUGIN, 'py', `${module}.py`), ...raw];
    if (/\.(mjs|js)$/i.test(bin)) { argv = [bin, ...argv]; bin = process.execPath; }
    const childEnv = { PATH: env.PATH || '/usr/bin:/bin', HOME: os.homedir(), LANG: 'C.UTF-8', PYTHONIOENCODING: 'utf-8', FEWZHUN_NODE: process.execPath };
    for (const k of ['FEWZHUN_CONFIG', 'FEWZHUN_BOX_CONFIG', 'SYSTEMROOT', 'SystemRoot', 'USERPROFILE']) if (env[k]) childEnv[k] = env[k];
    const r = spawnSync(bin, argv, { stdio: 'inherit', env: childEnv, windowsHide: true });
    if (r.error?.code === 'ENOENT') return { code: 127, text: `fewzhun: python3 is not installed, and ${module} needs it. Install it (apt-get install -y python3) and run again.`, stderr: true };
    if (r.error) return { code: EXIT.blocked, text: `fewzhun: could not start python3 for ${module}: ${r.error.code || r.error.message}`, stderr: true };
    return { code: r.status ?? 1, text: null };
  };
}

const COMMANDS = {
  search: cmdSearch, read: cmdRead, spoke: cmdSpoke, config: cmdConfig, setup: cmdSetup, draft: cmdDraft, approvals: cmdApprovals, promote: cmdPromote, rules: cmdRules,
  import: cmdImport, label: cmdLabel, jev: cmdJev, engine: cmdEngine, check: cmdCheck, loop: cmdLoop,
  sync: cmdSync, status: cmdStatus, graph: cmdGraph, harvest: (a) => (a.pos[0] === 'local' ? cmdHarvestLocal(a) : pyJob('harvest')(a)), 'graph-build': pyJob('graph_job'), guard: cmdGuard,
};

// Code Node loads before this file (NODE_OPTIONS --require/--import/--loader/-r, the same flags on node's
// own command line, or NODE_PATH) could make a forged approval verify inside this process; refuse to run
// with any of it. NODE_EXTRA_CA_CERTS and other NODE_OPTIONS (memory limits) are fine.
const PRELOAD = /(?:^|[\s"'])(?:--require|--import|--loader|--experimental-loader|-r)(?:[=\s"']|$)/;
function preloadProblem() {
  if (PRELOAD.test(String(env.NODE_OPTIONS || ''))) return 'NODE_OPTIONS asks Node to load other code first (--require, --import, --loader or -r)';
  if (process.execArgv.some((a) => PRELOAD.test(a))) return 'node was started with a flag that loads other code first';
  if (String(env.NODE_PATH || '').trim()) return 'NODE_PATH is set';
  return null;
}

async function main() {
  const pre = preloadProblem();
  if (pre) { process.stderr.write(`fewzhun: refused to run: ${pre}. Run it without that (unset it in this shell, or start a new one).\n`); return EXIT.refused; }
  const argv = process.argv.slice(2);
  const [cmd, ...rest] = argv;
  const run = COMMANDS[cmd];
  if (!run || cmd === '--help') { process.stderr.write(`${USAGE}\n`); return cmd === '--help' ? EXIT.ok : EXIT.refused; }
  let json = rest.includes('--json');
  let res;
  try {
    const raw = ['harvest', 'graph-build'].includes(cmd) && !(cmd === 'harvest' && rest[0] === 'local'); // the server jobs take their arguments as given
    const parsed = raw ? { pos: [], flags: {} } : cmd === 'graph' ? { pos: rest, flags: {} } : parse(rest);
    if (cmd !== 'graph') json = !!parsed.flags.json; // graph parses its own flags; --json works for graph view too
    res = await run({ ...parsed, raw: rest });
    // 0.2.4 (FEWZHUN-111): old blocked-call records go on any run, never one an allow-once still waits on.
    try { pruneGuardRecords(loadConfig({ env }), opts); } catch { /* no config here, or not this user's folder */ }
  } catch (e) {
    if (!(e instanceof Exit)) throw e;
    res = { code: e.code, text: `fewzhun ${cmd}: ${e.message}`, data: { ok: false, error: e.message, exit: e.code }, stderr: true };
  }
  // 0.2.5 (EGM S19): on a local install a message names this command line by its path (core/runnable.mjs). What these three
  // print is the notes' own text, left alone unless it is an error.
  const c = tryConfig();
  const local = (c ? c.mode === 'local' : !clientUrl()) && (!['search', 'read', 'graph'].includes(cmd) || !!res.stderr);
  if ((json || res.json) && res.data !== undefined) process.stdout.write(`${JSON.stringify(local ? runnableJson(res.data) : res.data, null, 2)}\n`);
  else if (res.text) (res.stderr ? process.stderr : process.stdout).write(`${runnable(res.text, local)}\n`);
  return res.code;
}

process.exitCode = await main();
