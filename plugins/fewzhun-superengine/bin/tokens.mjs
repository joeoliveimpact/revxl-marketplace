#!/usr/bin/env node
// tokens.mjs: reader tokens for the server brain. Run as root on the server.
//   node tokens.mjs add <reader>      create the reader's token if missing (re-running keeps it)
//   node tokens.mjs revoke <reader>   delete the token; the server stops accepting it at once
//   node tokens.mjs list              readers, their spokes and the token's last 4 characters
// Files:
//   <tokens_dir>/<reader>  the raw token (0600, in a 0700 folder): hand it to that reader, never paste it
//                          in chat. tokens_dir is set in brain.json (default /etc/fewzhun/tokens); with the
//                          default, a token a 0.1.0 install kept in /etc/fewzhun-box/tokens is still read.
//   tokens.json            next to brain.json: only each token's sha256; what a reader may read lives in
//                          brain.json readers
// Never prints a token value.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { configFile, loadConfig, NAME_RX } from '../lib/config.mjs';
import { DEFAULT_TOKENS_DIR } from '../core/config.mjs';

const dir = path.dirname(configFile());
const jf = path.join(dir, 'tokens.json');
const say = (s) => process.stdout.write(`${s}\n`);
const die = (s, code = 1) => { process.stderr.write(`tokens: ${s}\n`); process.exit(code); };
let cfg;
try { cfg = loadConfig(); } catch (e) { die(`the config does not load, so tokens_dir is unknown: ${e.message}`); }
const tdir = cfg.tokensDir;
// FEWZHUN_TOKENS_LEGACY_DIR is a test seam for the 0.1.0 folder.
const legacy = cfg.tokens_dir === DEFAULT_TOKENS_DIR ? process.env.FEWZHUN_TOKENS_LEGACY_DIR || '/etc/fewzhun-box/tokens' : null;
// The reader's raw token file: tokens_dir, else (default tokens_dir only) the 0.1.0 folder when only it has one.
const rawFile = (name) => { const f = path.join(tdir, name); return !fs.existsSync(f) && legacy && fs.existsSync(path.join(legacy, name)) ? path.join(legacy, name) : f; };

const readJson = () => { try { return JSON.parse(fs.readFileSync(jf, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; return die(`${jf} is not valid JSON: ${e.message}`); } };
function writeJson(json) {
  const text = `${JSON.stringify(json, null, 2)}\n`;
  let mode = 0o640;
  let own = null;
  try { const st = fs.statSync(jf); mode = st.mode & 0o777; own = st; } catch { /* new file */ }
  fs.writeFileSync(`${jf}.tmp`, text, { mode });
  if (own) { try { fs.chownSync(`${jf}.tmp`, own.uid, own.gid); } catch { /* not root */ } }
  fs.renameSync(`${jf}.tmp`, jf);
}
const readers = () => cfg.readers;
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

const [cmd, name] = process.argv.slice(2);
if (cmd === 'add' || cmd === 'revoke') {
  if (!name || !NAME_RX.test(name)) die('reader name may use only letters, digits, - and _', 2);
}

if (cmd === 'add') {
  fs.mkdirSync(tdir, { recursive: true, mode: 0o700 });
  const f = rawFile(name);
  const made = !fs.existsSync(f);
  if (made) fs.writeFileSync(f, `${crypto.randomBytes(32).toString('hex')}\n`, { mode: 0o600, flag: 'wx' });
  const json = readJson();
  const hash = sha(fs.readFileSync(f, 'utf8').trim());
  const changed = json[name]?.sha256 !== hash;
  json[name] = { sha256: hash };
  if (changed) writeJson(json);
  say(`token ${name}: ${f} (${made ? 'created' : 'kept'})${changed ? `; ${jf} updated` : ''}`);
  const r = readers();
  if (r && !r[name]) say(`note: ${name} is not in brain.json readers, so this token can read nothing until you add it there`);
} else if (cmd === 'revoke') {
  const json = readJson();
  const had = name in json;
  delete json[name];
  if (had) writeJson(json);
  for (const d of [tdir, legacy].filter(Boolean)) { try { fs.unlinkSync(path.join(d, name)); } catch { /* no raw file */ } }
  say(had ? `token ${name}: revoked (the server refuses it from now on)` : `token ${name}: there was no such token`);
} else if (cmd === 'list') {
  const json = readJson();
  const r = readers() || {};
  const names = [...new Set([...Object.keys(json), ...Object.keys(r)])].sort();
  if (!names.length) say('no readers and no tokens yet');
  for (const n of names) {
    let last4 = '????';
    try { last4 = fs.readFileSync(rawFile(n), 'utf8').trim().slice(-4); } catch { /* not readable here */ }
    const tokenPart = json[n] ? `token ...${last4}` : 'NO TOKEN (run: tokens.mjs add)';
    const scope = r[n] ? `spokes: ${r[n].spokes.join(', ') || 'none'}; viewer graphs: ${r[n].view ? 'yes' : 'no'}` : 'not in brain.json readers: can read nothing';
    say(`${n}: ${tokenPart}; ${scope}`);
  }
} else {
  die('usage: node tokens.mjs add <reader> | revoke <reader> | list', 2);
}
