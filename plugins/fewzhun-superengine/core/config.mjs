// config.mjs: one config schema for a local workspace and a server, found in this order:
//   1. env FEWZHUN_CONFIG (a path), then the 0.1.0 server's env FEWZHUN_BOX_CONFIG
//   2. <workspace>/.claude/revxl/fewzhun.json, walking up from the given folder (default: cwd)
//   3. /etc/fewzhun/brain.json (server)
//   4. /etc/fewzhun-box/brain.json (the 0.1.0 server path; read-only fallback)
// Every 0.1.0 server field keeps its meaning and its check (ported from the server's lib/config.mjs;
// the installer-only helpers stay there). Node 20+, standard library only.
import fs from 'node:fs';
import net from 'node:net';
import crypto from 'node:crypto';
import path from 'node:path';
import { POLICIES } from './notes.mjs';
import { LOG_TYPES, PROFILES, USES, folderFor, typesOf } from './schema.mjs';

export const LOCAL_REL = '.claude/revxl/fewzhun.json';
export const SERVER_FILE = '/etc/fewzhun/brain.json';
export const LEGACY_FILE = '/etc/fewzhun-box/brain.json';
export const CHANNELS = ['telegram', 'pane', 'chat', 'github'];
export const ARCHIVE_MODES = ['_archive', 'in_place'];
export const NAME_RX = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const TYPE_RX = /^[a-z][a-z0-9_-]{0,31}$/;
const toPosix = (p) => String(p).replace(/\\/g, '/');
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const safePath = (p) => typeof p === 'string' && path.isAbsolute(p) && !/[\n\r'"`$\\|&]/.test(p.replace(/^[A-Za-z]:\\/, '').replace(/\\/g, '/'));

// A path ending in .claude/revxl/fewzhun.json is a local workspace's file; anything else is a server's.
function modeOf(file) {
  const p = toPosix(path.resolve(file));
  return p.toLowerCase().endsWith(`/${LOCAL_REL}`) ? { mode: 'local', workspace: path.resolve(file, '..', '..', '..') } : { mode: 'server', workspace: null };
}

// -> { file, mode: 'local'|'server', workspace, source, readOnly } or null when there is none.
export function findConfig({ dir = process.cwd(), env = process.env, exists = fs.existsSync } = {}) {
  const envFile = env.FEWZHUN_CONFIG || env.FEWZHUN_BOX_CONFIG;
  if (envFile) {
    const file = path.resolve(envFile);
    return { file, ...modeOf(file), source: 'env', readOnly: false };
  }
  for (let d = path.resolve(dir); ;) {
    const f = path.join(d, LOCAL_REL);
    if (exists(f)) return { file: f, mode: 'local', workspace: d, source: 'workspace', readOnly: false };
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  if (exists(SERVER_FILE)) return { file: SERVER_FILE, mode: 'server', workspace: null, source: 'server', readOnly: false };
  if (exists(LEGACY_FILE)) return { file: LEGACY_FILE, mode: 'server', workspace: null, source: 'legacy', readOnly: true };
  return null;
}

// Server defaults (0.1.0, except tokens_dir). Local mode has no server settings.
export const DEFAULT_TOKENS_DIR = '/etc/fewzhun/tokens';
const DEFAULTS = {
  code_root: '/opt/fewzhun-box-app', tokens_dir: DEFAULT_TOKENS_DIR,
  root: '/opt/fewzhun-box', bind: 'auto-docker', docker_network: null, port: 8791, tailnet_bind: null, timezone: 'UTC',
  max_procs: 2, warm: 'all', memory_max: '3500M', log_dir: '/var/log/fewzhun-box', timeout_ms: 20000,
};
// The pinned graphifyy: the server's venv (cli/install.sh) and a local install's own venv (graph install).
export const GRAPHIFY_VERSION = '0.9.112';
// The model steps' owner settings (0.2.3 A2.f): draft.model / draft.effort (draft --material), graph.model /
// graph.effort (a graph build, local or a server's graph job), label.model /
// label.effort (label run). Same lists as core/claude.mjs MODELS and EFFORTS. Defaults: Joe 12.11.26, "Sonnet 5.5
// high is the graph default"; drafting on Sonnet (A2.f); labels stay on Haiku.
const MODELS = ['haiku', 'sonnet', 'opus'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
export const STEP_DEFAULTS = { draft: { model: 'sonnet' }, graph: { model: 'sonnet', effort: 'high' }, label: { model: 'haiku' } };
// -> { model, effort } (effort undefined: the model's own default). A model set without an effort runs at that
// model's default, not at another model's default effort.
export function stepModel(cfg, step) {
  const s = isObj(cfg?.[step]) ? cfg[step] : {};
  const d = STEP_DEFAULTS[step];
  return s.model ? { model: s.model, effort: s.effort } : { model: d.model, effort: s.effort ?? d.effort };
}
const SECTION_DEFAULTS = {
  sync: { enabled: false, repo: null, deploy_key: '/etc/fewzhun-box/deploy_key', git_config: '/etc/fewzhun-box/sync.gitconfig', interval_min: 15 },
  graph: { enabled: true, graphify_version: GRAPHIFY_VERSION, backend: 'claude-cli', time: '03:30' },
  harvest: { enabled: false, time: '02:30' },
  done_test: {},
};

// A spoke's default show rule: log when every folder is a daily or summary folder, else curated. A local
// workspace (a desktop config) whose spoke folders are not all type folders and that has no rule outputs
// defaults to log too: curated would hide every note without a status.
export function defaultPolicy(folders, cfg = {}, { mode = 'server', outputs = [] } = {}) {
  const typeOf = (f) => typesOf(cfg).find((t) => { const tf = folderFor(t, cfg); return tf && (f === tf || f.startsWith(`${tf}/`)); });
  const types = folders.map((f) => typeOf(toPosix(f)));
  if (folders.length && types.every((t) => LOG_TYPES.includes(t))) return 'log';
  return mode === 'local' && !(Array.isArray(outputs) && outputs.length) && types.some((t) => !t) ? 'log' : 'curated';
}

function checkCommon(raw, c, mode, errs) {
  if (raw.types !== undefined) {
    if (!Array.isArray(raw.types) || !raw.types.length) errs.push('types must be a non-empty list of type names');
    else {
      for (const t of raw.types) if (typeof t !== 'string' || !TYPE_RX.test(t)) errs.push(`type "${t}" must be lowercase letters, digits, - and _`);
      if (new Set(raw.types).size !== raw.types.length) errs.push('types lists a type twice');
    }
  }
  if (raw.spokes !== undefined && !isObj(raw.spokes)) errs.push('spokes must be an object of spoke name -> settings');
  if (mode === 'server' && (!isObj(raw.spokes) || !Object.keys(raw.spokes).length)) errs.push('spokes needs at least one spoke');
  c.spokes = {};
  for (const [s, v] of Object.entries(isObj(raw.spokes) ? raw.spokes : {})) {
    if (!NAME_RX.test(s)) errs.push(`spoke name "${s}" may use only letters, digits, - and _`);
    if (!v || !Array.isArray(v.folders) || !v.folders.length) errs.push(`spoke ${s}: folders must be a non-empty list`);
    for (const f of v?.folders || []) {
      // A local workspace may name the whole workspace as "" (or "."), as desktop configs do.
      if (typeof f !== 'string' || (!f && mode !== 'local') || path.isAbsolute(f) || /^[A-Za-z]:/.test(f) || f.split(/[\\/]/).includes('..')) errs.push(`spoke ${s}: folder "${f}" must be a path inside the vault`);
    }
    if (v && v.decay !== undefined && ![true, false, 'never'].includes(v.decay)) errs.push(`spoke ${s}: decay must be true, false or "never"`);
    if (v && v.policy !== undefined && !POLICIES.includes(v.policy)) errs.push(`spoke ${s}: policy must be "curated" or "log"`);
    if (v && v.readers !== undefined && !(Array.isArray(v.readers) && v.readers.every((r) => typeof r === 'string' && NAME_RX.test(r)))) errs.push(`spoke ${s}: readers must be a list of reader names`);
    if (v && v.outputs !== undefined && !Array.isArray(v.outputs)) errs.push(`spoke ${s}: outputs must be a list`);
    // profile "content": notes that distill outside sources (schema.mjs); label.sections: where inline labels go.
    if (v && v.profile !== undefined && !PROFILES.includes(v.profile)) errs.push(`spoke ${s}: profile must be one of ${PROFILES.join(', ')}`);
    // use: what the notes are for, the owner's answer when the spoke holds calls, meetings, emails or customer records
    // (0.2.5 D8). Not on a content spoke: its notes come from published sources and keep their own rules.
    if (v && v.use !== undefined && !USES.includes(v.use)) errs.push(`spoke ${s}: use must be "internal" or "reference" (leave it out until the owner was asked)`);
    else if (v?.use !== undefined && v.profile === 'content') errs.push(`spoke ${s}: use does not go with profile content (a content spoke holds published sources and keeps its own rules)`);
    if (v && v.label !== undefined && !(isObj(v.label) && Object.keys(v.label).every((k) => k === 'sections') && Array.isArray(v.label.sections) && v.label.sections.every((x) => typeof x === 'string' && x.trim()))) errs.push(`spoke ${s}: label must be { "sections": ["<section heading>", ...] }`);
    const folders = Array.isArray(v?.folders) ? v.folders.filter((f) => typeof f === 'string') : [];
    c.spokes[s] = { ...v, folders, policy: v?.policy ?? defaultPolicy(folders, raw, { mode, outputs: v?.outputs }), readers: v?.readers ?? [], outputs: v?.outputs ?? [] };
  }
  // An internal spoke and a reference guide never share a folder: the guide would show the internal notes (0.2.5 review).
  const key = (f) => toPosix(f).normalize('NFC').split('/').map((x) => (x === '.' ? '' : x.replace(/[. ]+$/, ''))).filter(Boolean).join('/').toLowerCase(); // as Windows reads it
  const within = (a, b) => !b || a === b || a.startsWith(`${b}/`);
  const by = (use) => Object.entries(c.spokes).filter(([, v]) => v.use === use).flatMap(([s, v]) => v.folders.map((f) => [s, f]));
  for (const [s, f] of by('internal')) for (const [r, h] of by('reference')) if (within(key(f), key(h)) || within(key(h), key(f))) errs.push(`spoke ${s} is for internal use and shares a folder ("${f}", "${h}") with spoke ${r}, a reference guide, which would show its notes; give each a folder of its own`);
  if (raw.readers !== undefined && !isObj(raw.readers)) errs.push('readers must be an object of reader name -> settings');
  if (mode === 'server' && (!isObj(raw.readers) || !Object.keys(raw.readers).length)) errs.push('readers needs at least one reader');
  for (const [r, v] of Object.entries(isObj(raw.readers) ? raw.readers : {})) {
    if (!NAME_RX.test(r)) errs.push(`reader name "${r}" may use only letters, digits, - and _`);
    if (!v || !Array.isArray(v.spokes)) errs.push(`reader ${r}: spokes must be a list`);
    for (const s of v?.spokes || []) if (!c.spokes[s]) errs.push(`reader ${r}: spoke "${s}" is not in spokes`);
    if (v && v.view !== undefined && typeof v.view !== 'boolean') errs.push(`reader ${r}: view must be true or false`);
  }
  if (mode === 'server') {
    for (const [s, v] of Object.entries(c.spokes)) {
      for (const r of Array.isArray(v.readers) ? v.readers : []) {
        if (!isObj(raw.readers) || !Object.hasOwn(raw.readers, r)) errs.push(`spoke ${s}: reader "${r}" is not in readers`);
      }
    }
  }
  const a = raw.approvals ?? {};
  if (!isObj(a)) errs.push('approvals must be an object');
  else {
    if (a.approvers !== undefined && !Array.isArray(a.approvers)) errs.push('approvals.approvers must be a list');
    (Array.isArray(a.approvers) ? a.approvers : []).forEach((p, i) => {
      if (!isObj(p)) { errs.push(`approvals.approvers[${i}] must be { channel, id, name }`); return; }
      if (!CHANNELS.includes(p.channel)) errs.push(`approvals.approvers[${i}].channel must be one of ${CHANNELS.join(', ')}`);
      for (const k of ['id', 'name']) if (typeof p[k] !== 'string' || !p[k].trim()) errs.push(`approvals.approvers[${i}].${k} must be set`);
    });
    if (a.allow_any !== undefined && typeof a.allow_any !== 'boolean') errs.push('approvals.allow_any must be true or false');
    if (a.channels !== undefined && !(Array.isArray(a.channels) && a.channels.every((ch) => CHANNELS.includes(ch)))) errs.push(`approvals.channels may list only ${CHANNELS.join(', ')}`);
  }
  c.approvals = { approvers: [], allow_any: false, channels: [], ...(isObj(a) ? a : {}) };
  c.approvals.signing = checkSigning(isObj(a) ? a.signing : undefined, mode, errs);
  if (isObj(a) && a.github !== undefined) {
    const g = a.github;
    if (!isObj(g) || Object.keys(g).some((k) => !['repo', 'token_file'].includes(k))) errs.push('approvals.github must be { repo, token_file }');
    else {
      if (!REPO_RX.test(String(g.repo ?? ''))) errs.push('approvals.github.repo must be owner/name');
      if (!(typeof g.token_file === 'string' && g.token_file && (mode === 'local' || path.isAbsolute(g.token_file)))) errs.push('approvals.github.token_file must be the path of a file holding a read-only GitHub token');
    }
  }
  // install_id: a local workspace's own id (written once by setup --init / spoke create --init). Its
  // working folder (approvals, promote records, rules manifest, index) is keyed by it, so a moved or
  // renamed workspace keeps its approvals.
  if (raw.install_id !== undefined && !(typeof raw.install_id === 'string' && /^[a-z0-9][a-z0-9_-]{7,63}$/.test(raw.install_id))) errs.push('install_id must be 8 to 64 lowercase letters, digits, - or _');
  if (raw.archive !== undefined && !ARCHIVE_MODES.includes(raw.archive)) errs.push('archive must be "_archive" or "in_place"');
  c.archive = raw.archive ?? '_archive';
  if (raw.terms_file !== undefined && !(typeof raw.terms_file === 'string' && raw.terms_file && (mode === 'local' || path.isAbsolute(raw.terms_file)))) errs.push(`terms_file must be a file path${mode === 'server' ? ' (absolute on a server)' : ''}`);
  c.types = typesOf(raw);
  // search.floor: the meaning score (0 to 1) below which a hit is dropped (core/search.mjs); null = none.
  // search.walk: true adds the graph walk's notes to the last two places (core/walk.mjs); off by default.
  if (raw.search !== undefined && !(isObj(raw.search) && Object.keys(raw.search).every((k) => ['floor', 'walk'].includes(k)))) errs.push('search must be an object with only floor and walk');
  else if (raw.search?.walk !== undefined && typeof raw.search.walk !== 'boolean') errs.push('search.walk must be true or false');
  else if (raw.search?.floor !== undefined && raw.search.floor !== null && !(typeof raw.search.floor === 'number' && raw.search.floor >= 0 && raw.search.floor <= 1)) errs.push('search.floor must be a number from 0 to 1, or null for no floor');
  // A local install's graphify pin (owner-only, like every graph setting); a server's is checked in checkServer.
  if (mode === 'local' && raw.graph?.graphify_version !== undefined && !/^\d+\.\d+\.\d+$/.test(String(raw.graph.graphify_version))) errs.push('graph.graphify_version must be an exact version like 0.9.112');
  // A local graph build is stopped after graph.stuck_minutes (owner-only) with no new note read, and tried again
  // graph_stuck_retries times (a safe key: the setup skill asks) before the person is asked (py/graph_job.py).
  if (mode === 'local' && raw.graph?.stuck_minutes !== undefined && !(typeof raw.graph.stuck_minutes === 'number' && raw.graph.stuck_minutes > 0)) errs.push('graph.stuck_minutes must be a number of minutes above 0');
  // Each model step's model and effort (owner-only; stepModel below has the defaults). 0.2.3 A2.f. draft.parallel:
  // how many draft --material model calls run at once over a folder (A2.g).
  for (const step of ['draft', 'graph', 'label']) {
    const v = raw[step];
    if (v === undefined) continue;
    if (!isObj(v)) { errs.push(`${step} must be an object`); continue; }
    if (step !== 'label' && v.model !== undefined && !MODELS.includes(v.model)) errs.push(`${step}.model must be ${MODELS.join(', ')}`);
    if (v.effort !== undefined && !EFFORTS.includes(v.effort)) errs.push(`${step}.effort must be ${EFFORTS.join(', ')}`);
  }
  if (isObj(raw.draft)) {
    for (const k of Object.keys(raw.draft)) if (!['model', 'effort', 'parallel'].includes(k)) errs.push(`draft.${k} is not a setting (use model, effort, parallel)`);
    if (raw.draft.parallel !== undefined && !(Number.isInteger(raw.draft.parallel) && raw.draft.parallel >= 1 && raw.draft.parallel <= 16)) errs.push('draft.parallel must be a whole number from 1 to 16');
  }
  if (raw.graph_stuck_retries !== undefined && !(Number.isInteger(raw.graph_stuck_retries) && raw.graph_stuck_retries >= 0 && raw.graph_stuck_retries <= 10)) errs.push('graph_stuck_retries must be a whole number from 0 to 10');
  // guard.mode (owner-only, 0.2.3): standard (default) blocks the four dangers; strict keeps 0.2.2's wider rules. No off.
  if (raw.guard !== undefined && !(isObj(raw.guard) && Object.keys(raw.guard).every((k) => k === 'mode') && [undefined, 'standard', 'strict'].includes(raw.guard.mode))) errs.push('guard must be { "mode": "standard" | "strict" }');
  checkJev(raw, c, errs);
}

// approvals.signing: { required, public_keys: [{ id, ed25519_public_key_b64 }], install, signer_url,
// token_file, card_days }. The signer off this box holds the private key; the box holds only public keys
// (core/signed.mjs). required defaults to true on a server once a public key is listed, else false.
// When required, only signed statements count (GitHub merges too, signed by the signer). card_days
// (default 7): an open card the box sent is not sent again until it is that old; then it is offered once more.
const REPO_RX = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SIGNING_KEYS = ['required', 'public_keys', 'install', 'signer_url', 'token_file', 'card_days'];
function checkSigning(s, mode, errs) {
  const out = { required: false, public_keys: [], install: null, signer_url: null, token_file: null, card_days: 7 };
  if (s === undefined) return out;
  if (!isObj(s)) { errs.push('approvals.signing must be an object'); return out; }
  for (const k of Object.keys(s)) if (!SIGNING_KEYS.includes(k)) errs.push(`approvals.signing.${k} is not a setting (use ${SIGNING_KEYS.join(', ')})`);
  const keys = s.public_keys ?? [];
  if (!Array.isArray(keys)) errs.push('approvals.signing.public_keys must be a list of { id, ed25519_public_key_b64 }');
  else keys.forEach((k, i) => {
    if (!isObj(k) || !(typeof k.id === 'string' && NAME_RX.test(k.id))) errs.push(`approvals.signing.public_keys[${i}].id must be a short name`);
    const raw = Buffer.from(String(k?.ed25519_public_key_b64 ?? ''), 'base64');
    if (raw.length !== 32 || raw.toString('base64') !== k?.ed25519_public_key_b64) errs.push(`approvals.signing.public_keys[${i}].ed25519_public_key_b64 must be the base64 of a 32-byte Ed25519 public key (signer/keygen.mjs prints it)`);
  });
  if (s.required !== undefined && typeof s.required !== 'boolean') errs.push('approvals.signing.required must be true or false');
  if (s.install !== undefined && !(typeof s.install === 'string' && NAME_RX.test(s.install))) errs.push('approvals.signing.install must be a short name (letters, digits, - and _)');
  if (s.signer_url !== undefined && !(typeof s.signer_url === 'string' && /^https?:\/\/[^\s'"`]+$/.test(s.signer_url))) errs.push('approvals.signing.signer_url must be an http(s) address');
  if (s.token_file !== undefined && !(typeof s.token_file === 'string' && s.token_file && (mode === 'local' || path.isAbsolute(s.token_file)))) errs.push('approvals.signing.token_file must be a file path (absolute on a server)');
  const list = Array.isArray(keys) ? keys : [];
  out.public_keys = list;
  out.required = typeof s.required === 'boolean' ? s.required : mode === 'server' && list.length > 0;
  out.install = s.install ?? null;
  out.signer_url = s.signer_url ? String(s.signer_url).replace(/\/+$/, '') : null;
  out.token_file = s.token_file ?? null;
  if (s.card_days !== undefined && !(Number.isInteger(s.card_days) && s.card_days >= 1 && s.card_days <= 90)) errs.push('approvals.signing.card_days must be a whole number of days, 1 to 90');
  else if (s.card_days !== undefined) out.card_days = s.card_days;
  if (out.required && !list.length) errs.push('approvals.signing.required needs at least one public key');
  if (out.required && !out.install) errs.push('approvals.signing.required needs install (the name the signer signs for)');
  return out;
}

// The optional Jev layer (core/decide.mjs). Shadow by default: a question acts only with act: true
// AND a measured threshold. label_cap bounds the Jev calls per label batch. type_criteria describes an
// install's own note types (the defaults have built-in criteria). offer: whether the setup skill asks
// the client to set Jev up. Default false: the client-facing ask ships on only after Joe's labelled
// tune passes. Jev still runs in shadow when a key is already there, whatever offer says.
export const JEV_QUESTIONS = ['draftType', 'draftSpoke', 'relation', 'contradicts', 'harvestWorth', 'labelApplies', 'searchNeeded', 'searchSpoke'];
function checkJev(raw, c, errs) {
  const j = raw.jev ?? {};
  c.jev = { label_cap: 200, type_criteria: {}, offer: false };
  if (!isObj(j)) { errs.push('jev must be an object'); return; }
  for (const k of Object.keys(j)) if (![...JEV_QUESTIONS, 'label_cap', 'type_criteria', 'offer'].includes(k)) errs.push(`jev.${k} is not a setting (use offer, label_cap, type_criteria or one of ${JEV_QUESTIONS.join(', ')})`);
  if (j.offer !== undefined) {
    if (typeof j.offer !== 'boolean') errs.push('jev.offer must be true or false');
    else c.jev.offer = j.offer;
  }
  if (j.label_cap !== undefined) {
    if (!Number.isInteger(j.label_cap) || j.label_cap < 0) errs.push('jev.label_cap must be a whole number, 0 or more');
    else c.jev.label_cap = j.label_cap;
  }
  if (j.type_criteria !== undefined) {
    if (!isObj(j.type_criteria)) errs.push('jev.type_criteria must be an object of type -> what that type of note holds');
    else {
      for (const [t, v] of Object.entries(j.type_criteria)) {
        if (!c.types.includes(t)) errs.push(`jev.type_criteria.${t}: not one of the types`);
        if (typeof v !== 'string' || v.trim().length < 12) errs.push(`jev.type_criteria.${t} must say what that type of note holds (12+ characters)`);
      }
      c.jev.type_criteria = { ...j.type_criteria };
    }
  }
  for (const q of JEV_QUESTIONS) {
    const v = j[q] ?? {};
    c.jev[q] = { act: false, threshold: null };
    if (!isObj(v)) { errs.push(`jev.${q} must be an object { act, threshold }`); continue; }
    for (const k of Object.keys(v)) if (!['act', 'threshold'].includes(k)) errs.push(`jev.${q}.${k} is not a setting (use act, threshold)`);
    if (v.act !== undefined && typeof v.act !== 'boolean') errs.push(`jev.${q}.act must be true or false`);
    const thr = v.threshold ?? null;
    if (thr !== null && !(typeof thr === 'number' && thr >= 0 && thr <= 1)) errs.push(`jev.${q}.threshold must be a number from 0 to 1`);
    if (v.act === true && typeof thr !== 'number') errs.push(`jev.${q}.act needs a measured threshold (a number from 0 to 1)`);
    c.jev[q] = { act: v.act === true, threshold: typeof thr === 'number' ? thr : null };
  }
}

// The addresses a server may listen on: never one the internet can reach.
const PRIVATE = new net.BlockList();
for (const [a, n] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10], ['169.254.0.0', 16]]) PRIVATE.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::1', 128], ['fc00::', 7], ['fe80::', 10]]) PRIVATE.addSubnet(a, n, 'ipv6');
function checkServer(c, checkClaudeBin, errs) {
  if (!safePath(c.root)) errs.push('root must be an absolute path without quotes');
  if (!safePath(c.code_root)) errs.push('code_root must be an absolute path without quotes');
  if (!safePath(c.tokens_dir)) errs.push('tokens_dir must be an absolute path without quotes');
  const contains = (a, b) => { const rel = path.relative(a, b); return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)); };
  if (safePath(c.root) && safePath(c.code_root) && (contains(c.root, c.code_root) || contains(c.code_root, c.root))) errs.push('root and code_root must be separate directories, neither inside the other');
  if (safePath(c.code_root) && safePath(c.tokens_dir) && contains(c.code_root, c.tokens_dir)) errs.push('tokens_dir must be outside code_root');
  if (c.bind !== 'auto-docker' && !net.isIP(String(c.bind))) errs.push('bind must be "auto-docker" or an IP address');
  if (c.docker_network !== null && (typeof c.docker_network !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(c.docker_network))) errs.push('docker_network must be null or a Docker network name');
  if (['0.0.0.0', '::'].includes(String(c.bind))) errs.push('bind may not be a wildcard address (it would expose the brain publicly)');
  else if (net.isIP(String(c.bind)) && !PRIVATE.check(String(c.bind), net.isIP(String(c.bind)) === 6 ? 'ipv6' : 'ipv4')) errs.push(`bind ${c.bind} is a public address; use a private one (loopback, 10/8, 172.16/12, 192.168/16, a Tailscale 100.64/10 or a private IPv6 address)`);
  if (c.tailnet_bind !== null && c.tailnet_bind !== 'auto' && !net.isIP(String(c.tailnet_bind))) errs.push('tailnet_bind must be null, "auto" or an IP address');
  if (['0.0.0.0', '::'].includes(String(c.tailnet_bind))) errs.push('tailnet_bind may not be a wildcard address');
  else if (net.isIP(String(c.tailnet_bind)) && !PRIVATE.check(String(c.tailnet_bind), net.isIP(String(c.tailnet_bind)) === 6 ? 'ipv6' : 'ipv4')) errs.push(`tailnet_bind ${c.tailnet_bind} is a public address`);
  if (!Number.isInteger(c.port) || c.port < 0 || c.port > 65535) errs.push('port must be a whole number 0-65535');
  if (!Number.isInteger(c.max_procs) || c.max_procs < 1) errs.push('max_procs must be 1 or more');
  if (!['all', 'lazy'].includes(c.warm)) errs.push('warm must be "all" or "lazy"');
  if (!/^\d+[KMG]?$/.test(String(c.memory_max))) errs.push('memory_max must look like 3500M');
  if (!safePath(c.log_dir)) errs.push('log_dir must be an absolute path');
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/.test(String(c.timezone))) errs.push('timezone must be a name like UTC or Europe/London');
  if (!/^\d+\.\d+\.\d+$/.test(String(c.graph.graphify_version))) errs.push('graph.graphify_version must be an exact version like 0.9.112');
  if (c.claude?.run_as && !/^[a-z_][a-z0-9_-]*$/.test(String(c.claude.run_as))) errs.push('claude.run_as must be a Linux user name');
  if (c.claude && (c.graph.enabled || c.harvest.enabled)) {
    if (!safePath(c.claude.bin)) errs.push('claude.bin must be an absolute path');
    else if (checkClaudeBin && !fs.existsSync(c.claude.bin)) errs.push(`claude.bin does not exist: ${c.claude.bin}`);
    if (c.claude.token_file != null && !safePath(c.claude.token_file)) errs.push('claude.token_file must be null or an absolute path');
  }
  if (c.sync.enabled) {
    if (typeof c.sync.repo !== 'string' || !c.sync.repo || c.sync.repo.startsWith('-')) errs.push('sync.repo must be set when sync is enabled');
    if (!safePath(c.sync.deploy_key) || /\s/.test(c.sync.deploy_key)) errs.push('sync.deploy_key must be an absolute path without spaces');
  }
  if (!Number.isInteger(c.sync.interval_min) || c.sync.interval_min < 1) errs.push('sync.interval_min must be 1 or more');
  if (!safePath(c.sync.git_config)) errs.push('sync.git_config must be an absolute path without quotes');
}

// Checks a parsed config; every problem is named in one error. -> the config with defaults filled in,
// plus mode, workspace and vault (local: the workspace; server: <root>/vault).
export function checkConfig(raw, { file = '<config>', mode = 'server', workspace = null, checkClaudeBin = true } = {}) {
  if (!isObj(raw)) throw new Error(`${file}: not a JSON object`);
  if (!['local', 'server'].includes(mode)) throw new Error(`${file}: mode must be "local" or "server"`);
  if (mode === 'local' && !workspace) throw new Error(`${file}: local mode needs the workspace folder`);
  const errs = [];
  const c = mode === 'server' ? { ...DEFAULTS, ...raw } : { ...raw };
  if (mode === 'server') for (const [k, d] of Object.entries(SECTION_DEFAULTS)) c[k] = { ...d, ...(raw[k] || {}) };
  checkCommon(raw, c, mode, errs);
  if (mode === 'server') checkServer(c, checkClaudeBin, errs);
  if (errs.length) throw new Error(`${file}: ${errs.join('; ')}`);
  if (mode === 'local') return { ...c, file, mode, workspace: path.resolve(workspace), vault: path.resolve(workspace) };
  return {
    ...c, file, mode, workspace: null, vault: path.join(c.root, 'vault'),
    tokensFile: path.join(path.dirname(file), 'tokens.json'),
    tokensDir: c.tokens_dir,
    engine: c.engine || path.join(c.code_root, 'node_modules', '.bin', 'obsidian-hybrid-search'),
  };
}

// Who may change what. SAFE_KEYS (top-level) and jev's SAFE_JEV settings: Claude may change them with
// `fewzhun config set`. Everything else is OWNER-ONLY, changed only by the person in their own terminal
// (or once, by `fewzhun setup --init`, before any config exists): approvals.* (who may approve, the
// channels, the Telegram files), any rule output's write_via, jev.<question>.act / threshold, guard.mode, and
// every server setting (root, code_root, sync, harvest, claude, ...).
export const SAFE_KEYS = ['spokes', 'readers', 'types', 'archive', 'search', 'terms_file', 'done_test', 'graph_stuck_retries'];
export const SAFE_JEV = ['offer', 'label_cap', 'type_criteria'];
// A dotted key (spokes.tips.readers) Claude may not set. The value can still make a safe key owner-only
// (an output with write_via): ownerView catches that.
export function ownerOnlyKey(key) {
  const segs = String(key).split('.');
  if (segs.includes('write_via')) return true;
  if (segs[0] === 'jev') return !(segs.length >= 2 && SAFE_JEV.includes(segs[1]));
  return !SAFE_KEYS.includes(segs[0]);
}
// The owner-only part of a raw config, as one string: two configs with the same string differ only in
// what Claude may change. Every output that has a write_via counts whole (its path too).
export function ownerView(raw) {
  const r = isObj(raw) ? raw : {};
  const v = {};
  for (const k of Object.keys(r).sort()) if (!SAFE_KEYS.includes(k) && k !== 'jev') v[k] = r[k];
  if (r.jev !== undefined && !isObj(r.jev)) v.jev = r.jev;
  for (const k of Object.keys(isObj(r.jev) ? r.jev : {}).sort()) if (!SAFE_JEV.includes(k)) v[`jev.${k}`] = r.jev[k];
  v.write_via = [];
  for (const [s, sp] of Object.entries(isObj(r.spokes) ? r.spokes : {})) {
    for (const o of Array.isArray(sp?.outputs) ? sp.outputs : []) if (isObj(o) && Object.hasOwn(o, 'write_via')) v.write_via.push([s, o]);
  }
  return JSON.stringify(v);
}
// The owner-only view's sha256: `approvals verify` and `check` print it next to the view, so the owner
// can compare it with what they approved (a change Claude cannot make shows as a new sha).
export const ownerViewSha = (raw) => crypto.createHash('sha256').update(ownerView(raw)).digest('hex');

// Finds, reads and checks the config. Errors name the file and every bad key; nothing is guessed.
export function loadConfig({ dir, env, exists, checkClaudeBin = false } = {}) {
  const found = findConfig({ dir, env, exists });
  if (!found) throw new Error(`no Fewzhun config found: set FEWZHUN_CONFIG, or add ${LOCAL_REL} to the workspace, or ${SERVER_FILE} on a server`);
  return readFound(found, checkClaudeBin);
}
// The same install's config as it is on disk now: who may approve can change between two answers of one run.
export const reloadConfig = (cfg) => readFound(cfg);
function readFound(found, checkClaudeBin = false) {
  let text;
  try { text = fs.readFileSync(found.file, 'utf8'); } catch (e) { throw new Error(`${found.file}: cannot be read (${e.code || e.message})`); }
  let raw;
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) { throw new Error(`${found.file}: not valid JSON (${e.message})`); }
  return { ...checkConfig(raw, { file: found.file, mode: found.mode, workspace: found.workspace, checkClaudeBin }), source: found.source, readOnly: found.readOnly };
}
