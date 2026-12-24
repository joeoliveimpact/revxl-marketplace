// spoke.mjs: create or change a spoke in the install's config file. The file is read as written (every
// other key stays as it is), changed, checked with checkConfig, and written atomically with its old
// mode and owner; a change that would not load is refused and nothing is written. The 0.1.0 server's
// /etc/fewzhun-box/brain.json is read-only here. setConfig changes one setting (fewzhun config set);
// a change to an owner-only setting (config.mjs ownerView) is refused unless owner: true. An owner-only
// change is PROPOSED instead (proposeChange, fewzhun config propose) and applied only once a person
// approved its exact text (applyChange: a signed config_change statement, or the local question box).
// initConfig writes a local workspace's first config once (fewzhun setup --init, or spoke create --init
// --approvals) and never over a
// file; a new local config gets its install_id there. Node 20+, standard library only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { LOCAL_REL, SERVER_FILE, checkConfig, ownerView } from './config.mjs';
import { writeFileAtomic } from './notes.mjs';
import { dataDir, workspaceSlug } from './engine.mjs';

export const SPOKE_FIELDS = ['folders', 'policy', 'readers', 'description', 'decay', 'outputs', 'use'];
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// found = config.mjs findConfig(...) result. The file must exist: a new install's first config is written only
// by initConfig, with who may approve (0.2.3 A2.c: a config made here had no approver, so nobody could approve).
// fields = some of SPOKE_FIELDS. create: the spoke must not exist yet; else it must.
// -> { file, spoke: <the checked spoke settings>, created }
export function setSpoke(found, name, fields = {}, { create = false } = {}) {
  if (!found?.file) throw new Error(`no Fewzhun config: add ${LOCAL_REL} to the workspace (setup --init, or spoke create --init --approvals)`);
  if (found.readOnly) throw new Error(`${found.file} is the 0.1.0 server's config and is only read here; copy it to ${SERVER_FILE} first`);
  for (const k of Object.keys(fields)) if (!SPOKE_FIELDS.includes(k)) throw new Error(`"${k}" is not a spoke setting (use ${SPOKE_FIELDS.join(', ')})`);
  let raw = {};
  let st = null;
  try { st = fs.statSync(found.file); raw = JSON.parse(fs.readFileSync(found.file, 'utf8').replace(/^\uFEFF/, '')); } catch (e) {
    throw new Error(`${found.file}: ${e.code === 'ENOENT' ? 'does not exist (a new install starts with setup --init --approvals, or spoke create --init --approvals)' : `cannot be read as JSON (${e.message})`}`);
  }
  if (!isObj(raw)) throw new Error(`${found.file}: not a JSON object`);
  const spokes = isObj(raw.spokes) ? raw.spokes : {};
  if (create && Object.hasOwn(spokes, name)) throw new Error(`spoke ${name} already exists; use spoke set to change it`);
  if (!create && !Object.hasOwn(spokes, name)) throw new Error(`no spoke called "${name}" (spoke list shows them)`);
  const next = { ...raw, spokes: { ...spokes, [name]: { ...(spokes[name] || {}), ...fields } } };
  const checked = checkConfig(next, { file: found.file, mode: found.mode, workspace: found.workspace, checkClaudeBin: false });
  writeConfig(found.file, next, st);
  return { file: found.file, spoke: checked.spokes[name], created: create };
}

// Atomic, keeping the old file's mode and owner.
function writeConfig(file, raw, st) {
  writeFileAtomic(file, `${JSON.stringify(raw, null, 2)}\n`);
  if (st) {
    try { fs.chmodSync(file, st.mode & 0o777); } catch { /* keep what the write made */ }
    try { fs.chownSync(file, st.uid, st.gid); } catch { /* not root */ }
  }
}

const KEY_PART = /^[A-Za-z0-9_-]+$/;
const NOT_KEYS = ['__proto__', 'constructor', 'prototype'];
export class OwnerOnly extends Error {}
export const newInstallId = () => crypto.randomBytes(8).toString('hex');
// The config file's version: sha256 of its text (line endings LF, no BOM). A proposed change names the
// version it was made against and applies only to that version.
export const configSha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')).digest('hex');

// One setting: key = a dotted path (spokes.tips.readers, jev.offer), value = any JSON value; null
// removes the key. The parts above it must be objects (missing ones are made). owner: false (Claude)
// refuses any change to an owner-only setting with an OwnerOnly error and writes nothing. plan: true
// checks the change and returns it with the next config, writing nothing.
// -> { file, key, value, before }
export function setConfig(found, key, value, { owner = false, plan = false } = {}) {
  if (!found?.file) throw new Error(`no Fewzhun config: add ${LOCAL_REL} to the workspace (fewzhun setup --init, or spoke create --init)`);
  if (found.readOnly) throw new Error(`${found.file} is the 0.1.0 server's config and is only read here; copy it to ${SERVER_FILE} first`);
  const segs = String(key ?? '').split('.');
  if (!segs.every((s) => KEY_PART.test(s) && !NOT_KEYS.includes(s))) throw new Error(`"${key}" is not a setting name: use dotted names like spokes.tips.readers or jev.offer`);
  let st; let raw;
  try { st = fs.statSync(found.file); raw = JSON.parse(fs.readFileSync(found.file, 'utf8').replace(/^\uFEFF/, '')); } catch (e) {
    throw new Error(`${found.file}: ${e.code === 'ENOENT' ? 'does not exist' : `cannot be read as JSON (${e.message})`}`);
  }
  if (!isObj(raw)) throw new Error(`${found.file}: not a JSON object`);
  const next = JSON.parse(JSON.stringify(raw));
  let o = next;
  for (let i = 0; i < segs.length - 1; i++) {
    if (o[segs[i]] === undefined) o[segs[i]] = {};
    if (!isObj(o[segs[i]])) throw new Error(`${segs.slice(0, i + 1).join('.')} is not an object; set it whole instead`);
    o = o[segs[i]];
  }
  const last = segs[segs.length - 1];
  const before = o[last] === undefined ? null : o[last];
  if (value === null) delete o[last]; else o[last] = value;
  if (!owner && ownerView(raw) !== ownerView(next)) throw new OwnerOnly(`${key} changes an owner-only setting (who may approve, the approval channels, a write_via, a Jev act or threshold, or a server setting), so it changes only once the owner approves it: fewzhun config propose ${key} <value>`);
  checkConfig(next, { file: found.file, mode: found.mode, workspace: found.workspace, checkClaudeBin: false });
  if (plan) return { file: found.file, key, value, before };
  writeConfig(found.file, next, st);
  return { file: found.file, key, value, before };
}

// A change a person must approve: checked now (the config must still load with it), nothing written.
// -> the owner item fields for approvals openOwnerItem: { kind: 'config_change', key, value, before, base_sha }.
export function proposeChange(found, key, value) {
  const r = setConfig(found, key, value, { owner: true, plan: true });
  return { kind: 'config_change', key, value, before: r.before, base_sha: configSha(found.file) };
}
// Whether an approved change can still be applied: to the config version it was proposed against, or, when only other
// settings changed since, to one where this setting still has the old value the card showed (0.2.5 review: a yes to one
// setting was lost because another had been approved in between). A change to who may approve (approvals) needs the very
// version, because those settings only make sense together. A config that can't be read is left for applyChange to report.
export function changeFits(file, item) {
  try {
    if (configSha(file) === item.base_sha) return true;
    const segs = String(item.key).split('.');
    if (segs[0] === 'approvals') return false;
    let now = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    for (const s of segs) now = isObj(now) && Object.hasOwn(now, s) ? now[s] : undefined;
    return JSON.stringify(now ?? null) === JSON.stringify(item.before ?? null);
  } catch { return true; }
}
// Applies an approved change item (changeFits); an item that no longer fits is an error with .stale.
export function applyChange(found, item) {
  if (item?.kind !== 'config_change') throw new Error('not a setting change');
  if (!changeFits(found.file, item)) throw Object.assign(new Error(`the config changed since ${item.id} was proposed (${item.key.split('.')[0] === 'approvals' ? 'and it is about who may approve' : `${item.key} has another value now`}), so it was not applied; propose it again`), { stale: true });
  // The card that adds the person at this computer (approvals firstApprovers): with the chat left out of the channels they
  // could still not answer the next card (0.2.5, EGM S1), so it is turned on with them, as the card says.
  if (item.first?.chat) return setConfig(found, 'approvals', withChannels(rawApprovals(found), item.value, ['chat']), { owner: true });
  return setConfig(found, item.key, item.value, { owner: true });
}
const rawApprovals = (found) => JSON.parse(fs.readFileSync(found.file, 'utf8').replace(/^\uFEFF/, '')).approvals ?? {};
// approvals with these approvers, and these channels turned on when the install limits its channels.
const withChannels = (a, approvers, need) => ({ ...a, approvers, ...(Array.isArray(a.channels) && a.channels.length && need.some((c) => !a.channels.includes(c)) ? { channels: [...new Set([...a.channels, ...need])] } : {}) });

// An approved pane_approver item (approvals add-pane, 0.2.4): this computer's user becomes a pane approver, and the
// pane channel is turned on when the install limits its channels. Applied to the config as it is now.
// first (the card was asked while nobody could answer, approvals whoAnswers): the same person is named on the chat
// channel too, and the chat turned on, or the owner could never answer another card (0.2.4 premortem fix 1; 0.2.5 S1).
export function addPaneApprover(found, { user, name, first }) {
  const a = rawApprovals(found);
  const need = [...(first ? ['chat'] : []), 'pane'];
  let approvers = Array.isArray(a.approvers) ? a.approvers : [];
  for (const channel of need) if (!approvers.some((p) => p?.channel === channel && p.id === user)) approvers = [...approvers, { channel, id: user, name }];
  const next = withChannels(a, approvers, need);
  return JSON.stringify(next) === JSON.stringify(a) ? null : setConfig(found, 'approvals', next, { owner: true });
}

// A local workspace's first config, written once and never over a file (owner-only settings included,
// from what the person answered), with a new install_id. raw = the whole config, checked first. -> { file }
export function initConfig(found, raw) {
  if (!found?.file || found.mode !== 'local') throw new Error('setup --init writes a local workspace config; a server\'s first config is written by install.sh (references/server-install.md)');
  if (fs.existsSync(found.file)) throw new Error(`${found.file} already exists; owner-only settings change only through fewzhun config propose (the owner approves the change)`);
  const full = { install_id: newInstallId(), ...raw };
  checkConfig(full, { file: found.file, mode: 'local', workspace: found.workspace, checkClaudeBin: false });
  fs.mkdirSync(path.dirname(found.file), { recursive: true });
  fs.writeFileSync(found.file, `${JSON.stringify(full, null, 2)}\n`, { flag: 'wx' });
  return { file: found.file };
}

// A local config written before install_id existed gets one, once (the CLI's first run). Its working
// folder (approvals, promote records, rules manifest, index) moves from the folder-path key to the new
// id key FIRST, so nothing is lost; then the config is written the safe way (atomic, mode kept). A move
// or write that fails puts everything back, and the next run tries again.
// -> { install_id, from, to, moved } or null (nothing to do).
export function migrateInstallId(found, opts = {}) {
  if (!found?.file || found.mode !== 'local' || found.readOnly) return null;
  let st; let raw;
  try { st = fs.statSync(found.file); raw = JSON.parse(fs.readFileSync(found.file, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
  if (!isObj(raw) || raw.install_id !== undefined) return null;
  const next = { install_id: newInstallId(), ...raw };
  checkConfig(next, { file: found.file, mode: 'local', workspace: found.workspace, checkClaudeBin: false });
  const dir = path.join(dataDir(opts), 'workspaces');
  const from = path.join(dir, workspaceSlug(found.workspace)); const to = path.join(dir, `id-${next.install_id}`);
  const moved = fs.existsSync(from);
  if (moved) fs.renameSync(from, to);
  try { writeConfig(found.file, next, st); } catch (e) { if (moved) fs.renameSync(to, from); throw e; }
  return { install_id: next.install_id, from, to, moved };
}

// A new local config's place: <workspace>/.claude/revxl/fewzhun.json.
export const localConfigFor = (workspace) => ({ file: path.join(path.resolve(workspace), LOCAL_REL), mode: 'local', workspace: path.resolve(workspace), readOnly: false });
