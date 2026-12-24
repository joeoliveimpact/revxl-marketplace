// core/engine.mjs: env scrub, refused arguments, local data never in a synced folder, the mirror
// (outside the workspace, show rule applied, LF), reindex through the fake engine, and the install
// step (only when asked; pinned; never in a synced folder). No real engine or npm runs here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkConfig } from '../../core/config.mjs';
import {
  engineEnv, checkArgs, engineRun, localDataDir, syncedFolder, dataDir, engineDir, enginePath, mirrorDir, workDir,
  syncMirror, engineReindex, installEngine, DB_FILE, POINTER, ENGINE_VERSION,
} from '../../core/engine.mjs';
import * as engine from '../../core/engine.mjs';

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FAKE = path.join(PLUGIN, 'tests', 'fixtures', 'fake-engine');
const tmp = (p = 'fz-eng-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const dataEnv = (data, extra = {}) => ({ ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data, ...extra });

test('engineEnv: every OPENAI_*, embedding, reranker and OBSIDIAN_* setting is removed (any case); the vault is set', () => {
  const env = engineEnv('/m/spoke', {
    PATH: '/usr/bin', HOME: '/home/alex', OPENAI_API_KEY: 'sk-x', openai_base_url: 'http://example.invalid', OPENAI_EMBEDDING_MODEL: 'big',
    LOCAL_EMBEDDING_MODEL: 'other', Local_Embedding_Model: 'other', RERANKER_MODEL: 'r', OBSIDIAN_VAULT_PATH: '/elsewhere', OBSIDIAN_IGNORE_PATTERNS: '**',
  });
  assert.deepEqual(env, { PATH: '/usr/bin', HOME: '/home/alex', OBSIDIAN_VAULT_PATH: '/m/spoke', OBSIDIAN_IGNORE_PATTERNS: '.obsidian/**' });
});

test('refused engine arguments: status, --force, --rerank (also --x=...), before anything runs', () => {
  for (const a of [['status'], ['reindex', '--force'], ['search', 'q', '--rerank'], ['search', 'q', '--rerank=true'], ['reindex', '--force=1']]) {
    assert.throws(() => checkArgs(a), /refused engine argument/, a.join(' '));
  }
  for (const a of [['reindex'], ['search', 'status', '--mode', 'hybrid', '--json', '--limit', '6']]) checkArgs(a);
  const cfg = { mode: 'server', code_root: tmp(), root: tmp(), spokes: { s: { folders: ['S'] } }, engine: '/nowhere/cli.js' };
  assert.throws(() => engineRun(cfg, 's', ['status']), /refused engine argument/);
  assert.throws(() => engineRun(cfg, 's', ['reindex']), (e) => e.code === 'ENGINE_MISSING');
});

test('local data dir per OS; never inside a synced folder (OneDrive, Dropbox, iCloud, Google Drive)', () => {
  assert.equal(localDataDir({ platform: 'win32', env: { LOCALAPPDATA: 'C:\\Users\\alex\\AppData\\Local' }, home: 'C:\\Users\\alex' }), 'C:\\Users\\alex\\AppData\\Local');
  assert.equal(localDataDir({ platform: 'win32', env: {}, home: 'C:\\Users\\alex' }), 'C:\\Users\\alex\\AppData\\Local');
  assert.equal(localDataDir({ platform: 'darwin', env: {}, home: '/Users/alex' }), '/Users/alex/Library/Application Support');
  assert.equal(localDataDir({ platform: 'darwin', env: { XDG_DATA_HOME: '/tmp/fz-data' }, home: '/Users/alex' }), '/tmp/fz-data', 'macOS honours XDG_DATA_HOME when set');
  assert.equal(localDataDir({ platform: 'linux', env: { XDG_DATA_HOME: '/data/alex' }, home: '/home/alex' }), '/data/alex');
  assert.equal(localDataDir({ platform: 'linux', env: {}, home: '/home/alex' }), '/home/alex/.local/share');
  assert.equal(dataDir({ platform: 'linux', env: {}, home: '/home/alex' }), '/home/alex/.local/share/revxl/fewzhun-superengine');
  assert.equal(dataDir({ platform: 'win32', env: { LOCALAPPDATA: 'D:\\Local' } }), 'D:\\Local\\revxl\\fewzhun-superengine');
  // a OneDrive root named by the environment, and synced folders recognized by name
  const od = { OneDrive: 'C:\\Users\\alex\\OneDrive - Example Co' };
  assert.equal(syncedFolder('C:\\Users\\alex\\OneDrive - Example Co\\AppData\\Local', od), 'OneDrive');
  assert.throws(() => dataDir({ platform: 'win32', env: { ...od, LOCALAPPDATA: 'C:\\Users\\alex\\OneDrive - Example Co\\AppData\\Local' } }), /inside a synced folder \(OneDrive\)/);
  assert.throws(() => dataDir({ platform: 'win32', env: { LOCALAPPDATA: 'E:\\OneDrive\\Local' } }), /synced folder \(onedrive\)/);
  assert.throws(() => dataDir({ platform: 'linux', env: { XDG_DATA_HOME: '/home/alex/Dropbox/share' } }), /synced folder \(dropbox\)/);
  assert.throws(() => dataDir({ platform: 'darwin', env: {}, home: '/Users/alex/Library/Mobile Documents/com~apple~CloudDocs' }), /synced folder/);
  assert.throws(() => dataDir({ platform: 'linux', env: { XDG_DATA_HOME: '/mnt/g/My Drive/x' } }), /synced folder \(my drive\)/);
  assert.equal(syncedFolder('/home/alex/.local/share/revxl', {}), null);
  assert.equal(syncedFolder('/home/alex/boxes/x', {}), null, '"boxes" is not "box"');
});

test('paths per mode: local engine + mirror + work dir under the data dir; server under code_root and root', () => {
  const data = tmp(); const ws = tmp('fz-ws-');
  try {
    const env = dataEnv(data);
    const local = checkConfig({ spokes: { tips: { folders: ['70-Tips'] } }, engine: '/somewhere/evil.js' }, { mode: 'local', workspace: ws });
    const base = dataDir({ env, home: data });
    assert.equal(engineDir(local, { env, home: data }), path.join(base, 'engine'));
    assert.equal(enginePath(local, { env, home: data }), path.join(base, 'engine', 'node_modules', 'obsidian-hybrid-search', 'dist', 'src', 'cli.js'), 'a workspace config never names the engine');
    assert.ok(mirrorDir(local, 'tips', { env, home: data }).startsWith(path.join(workDir(local, { env, home: data }), 'mirror')));
    assert.ok(!mirrorDir(local, 'tips', { env, home: data }).startsWith(ws), 'the mirror is never in the workspace');
    assert.throws(() => mirrorDir(local, 'nope', { env, home: data }), /no spoke called "nope"/);
    const server = { mode: 'server', root: '/srv/fz/root', code_root: '/srv/fz/app', engine: '/srv/fz/app/node_modules/.bin/obsidian-hybrid-search', spokes: { g: { folders: ['G'] } } };
    assert.equal(engineDir(server), '/srv/fz/app');
    assert.equal(enginePath(server), server.engine);
    assert.equal(mirrorDir(server, 'g'), path.join('/srv/fz/root', 'spokes', 'g'));
  } finally { fs.rmSync(data, { recursive: true, force: true }); fs.rmSync(ws, { recursive: true, force: true }); }
});

// The fake engine (tests/fixtures/fake-engine) placed where a local install would put the real one.
function fakeInstall(cfg, o) {
  const dst = path.join(engineDir(cfg, o), 'node_modules', 'obsidian-hybrid-search');
  fs.mkdirSync(path.join(dst, 'dist', 'src'), { recursive: true });
  fs.copyFileSync(path.join(FAKE, 'package.json'), path.join(dst, 'package.json'));
  fs.copyFileSync(path.join(FAKE, 'dist', 'src', 'cli.js'), path.join(dst, 'dist', 'src', 'cli.js'));
}

test('mirror + reindex: shown notes only, LF without BOM, outside the workspace; engine sees no OPENAI_* key; DB kept', () => {
  const data = tmp(); const ws = tmp('fz-ws-');
  try {
    const log = path.join(data, 'engine.log');
    const env = dataEnv(data, { FAKE_ENGINE_LOG: log, OPENAI_API_KEY: 'sk-should-never-reach-the-engine', LOCAL_EMBEDDING_MODEL: 'other' });
    const cfg = checkConfig({ spokes: { tips: { folders: ['70-Tips'] }, journal: { folders: ['90-Daily'] } } }, { mode: 'local', workspace: ws });
    const put = (rel, t) => { fs.mkdirSync(path.dirname(path.join(ws, rel)), { recursive: true }); fs.writeFileSync(path.join(ws, rel), t); };
    put('70-Tips/a.md', '\uFEFF---\r\nstatus: active\r\n---\r\nline one\r\nline two\r\n');
    put('70-Tips/draft.md', '---\nstatus: draft\n---\nwip\n');
    put('70-Tips/AGENTS.md', '---\nstatus: active\n---\nnot a note\n');
    put('90-Daily/d.md', 'no frontmatter: shown in a log spoke\n');
    put('90-Daily/c.md', '---\nstatus: conflict\n---\nx\n');
    fakeInstall(cfg, { env, home: data });
    const m = engineReindex(cfg, 'tips', { env, home: data });
    assert.deepEqual([m.files, m.copied, m.removed], [1, 1, 0]);
    const mirror = mirrorDir(cfg, 'tips', { env, home: data });
    assert.equal(fs.readFileSync(path.join(mirror, '70-Tips', 'a.md'), 'utf8'), '---\nstatus: active\n---\nline one\nline two\n');
    assert.ok(fs.existsSync(path.join(mirror, DB_FILE)), 'the fake engine wrote its index in the mirror');
    assert.ok(!fs.existsSync(path.join(ws, DB_FILE)), 'never in the workspace');
    const call = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n').pop());
    assert.deepEqual(call.args, ['reindex']);
    assert.equal(path.resolve(call.vault), path.resolve(mirror));
    assert.equal(call.ignore, '.obsidian/**');
    assert.ok(!call.envKeys.some((k) => /^OPENAI_|EMBEDDING/i.test(k)), call.envKeys.join(','));
    assert.deepEqual(engineReindex(cfg, 'journal', { env, home: data }).files, 1);
    // unchanged: nothing copied; a note turned draft leaves the mirror; the DB stays
    assert.deepEqual(syncMirror(cfg, 'tips', { env, home: data }).copied, 0);
    put('70-Tips/a.md', '---\nstatus: draft\n---\nback to draft\n');
    const again = syncMirror(cfg, 'tips', { env, home: data });
    assert.deepEqual([again.files, again.removed], [0, 1]);
    assert.ok(!fs.existsSync(path.join(mirror, '70-Tips', 'a.md')));
    assert.ok(fs.existsSync(path.join(mirror, DB_FILE)));
  } finally { fs.rmSync(data, { recursive: true, force: true }); fs.rmSync(ws, { recursive: true, force: true }); }
});

test('installEngine: runs npm ci only when called, from the pinned lockfile, never into a synced folder; then reused', () => {
  const data = tmp(); const ws = tmp('fz-ws-');
  try {
    const cfg = checkConfig({ spokes: { tips: { folders: ['70-Tips'] } } }, { mode: 'local', workspace: ws });
    const npmCli = path.join(data, 'npm-cli.js');
    fs.writeFileSync(npmCli, '// stand-in');
    const calls = [];
    const runner = (cmd, args, opts) => {
      calls.push({ cmd, args, cwd: opts.cwd, env: opts.env });
      const pkg = path.join(opts.cwd, 'node_modules', 'obsidian-hybrid-search');
      fs.mkdirSync(path.join(pkg, 'dist', 'src'), { recursive: true });
      fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ version: ENGINE_VERSION }));
      fs.writeFileSync(path.join(pkg, 'dist', 'src', 'cli.js'), '');
      return { code: 0, stdout: '', stderr: '' };
    };
    // a synced data folder: refused before npm could run
    const synced = { ...dataEnv(path.join(data, 'OneDrive - Example', 'AppData')), OPENAI_API_KEY: 'sk-x' };
    assert.throws(() => installEngine(cfg, { lockDir: path.join(PLUGIN, 'engine'), npmCli, runner, env: synced, home: path.join(data, 'OneDrive - Example') }), /synced folder/);
    // a lockfile folder that does not pin the engine and the override: refused
    const bad = path.join(data, 'bad');
    fs.mkdirSync(bad);
    fs.writeFileSync(path.join(bad, 'package.json'), JSON.stringify({ dependencies: { 'obsidian-hybrid-search': '0.14.1' }, overrides: { 'better-sqlite3': '12.11.1' } }));
    fs.writeFileSync(path.join(bad, 'package-lock.json'), '{}');
    const env = { ...dataEnv(data), OPENAI_API_KEY: 'sk-x' };
    assert.throws(() => installEngine(cfg, { lockDir: bad, npmCli, runner, env, home: data }), /must pin obsidian-hybrid-search 0\.12\.7 with the better-sqlite3 12\.11\.1 override/);
    assert.throws(() => installEngine(cfg, { npmCli, runner, env, home: data }), /needs lockDir/);
    assert.equal(calls.length, 0, 'npm never ran');
    const r = installEngine(cfg, { lockDir: path.join(PLUGIN, 'engine'), npmCli, runner, env, home: data });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].args, [npmCli, 'ci', '--omit=dev', '--no-audit', '--no-fund']);
    assert.equal(calls[0].cwd, engineDir(cfg, { env, home: data }));
    assert.ok(calls[0].cwd.startsWith(dataDir({ env, home: data })) && !calls[0].cwd.startsWith(ws));
    assert.ok(!Object.keys(calls[0].env).some((k) => /^OPENAI_/i.test(k)));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(calls[0].cwd, 'package.json'), 'utf8')).overrides, { 'better-sqlite3': '12.11.1' });
    assert.ok(fs.existsSync(path.join(calls[0].cwd, 'package-lock.json')));
    assert.equal(JSON.parse(fs.readFileSync(path.join(calls[0].cwd, POINTER), 'utf8')).node, process.execPath);
    assert.equal(r.reused, false);
    assert.equal(installEngine(cfg, { lockDir: path.join(PLUGIN, 'engine'), npmCli, runner, env, home: data }).reused, true);
    assert.equal(calls.length, 1, 'already installed: npm does not run again');
  } finally { fs.rmSync(data, { recursive: true, force: true }); fs.rmSync(ws, { recursive: true, force: true }); }
});

// FEWZHUN-98: a Mac with Homebrew's Node had no search engine, because npm was looked for only inside Node's own folder.
// A made-up machine: files = the paths that exist under it (npm-cli.js scripts and node).
function machine(...files) {
  const root = fs.realpathSync(tmp('fz-brew-'));
  const at = (rel) => path.join(root, ...rel.split('/'));
  for (const rel of files) { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), '// stand-in'); }
  return { root, at, done: () => fs.rmSync(root, { recursive: true, force: true }) };
}
const CLI_JS = 'lib/node_modules/npm/bin/npm-cli.js';
const CELLAR = 'brew/Cellar/node/26.9.0';

test('FEWZHUN-98: npm is found on a Mac with Homebrew Node (kept in the shared Homebrew folder), and the engine installs with it', () => {
  const m = machine(`${CELLAR}/bin/node`, `brew/${CLI_JS}`); const data = tmp(); const ws = tmp('fz-ws-');
  try {
    const none = { platform: 'darwin', env: { PATH: '/usr/bin:/bin' }, prefixes: [] }; // the short PATH Claude Desktop may start with
    const cfg = checkConfig({ spokes: { tips: { folders: ['70-Tips'] } } }, { mode: 'local', workspace: ws });
    const ran = [];
    const runner = (cmd, args, o) => {
      ran.push([cmd, args[0], args[1]]);
      const pkg = path.join(o.cwd, 'node_modules', 'obsidian-hybrid-search');
      fs.mkdirSync(path.join(pkg, 'dist', 'src'), { recursive: true });
      fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ version: ENGINE_VERSION })); fs.writeFileSync(path.join(pkg, 'dist', 'src', 'cli.js'), '');
      return { code: 0, stdout: '', stderr: '' };
    };
    const r = installEngine(cfg, { lockDir: path.join(PLUGIN, 'engine'), node: m.at(`${CELLAR}/bin/node`), runner, home: data, ...none, env: { ...none.env, XDG_DATA_HOME: data } });
    assert.equal(r.reused, false);
    assert.deepEqual(ran, [[m.at(`${CELLAR}/bin/node`), m.at(`brew/${CLI_JS}`), 'ci']]);
  } finally { m.done(); fs.rmSync(data, { recursive: true, force: true }); fs.rmSync(ws, { recursive: true, force: true }); }
});

test('FEWZHUN-98: the place next to node still comes first; then Homebrew\'s folders and the npm on the PATH; a miss names every place tried', () => {
  const { findNpm } = engine;
  const mac = { platform: 'darwin', env: { PATH: '' }, prefixes: [] };
  const m = machine(`${CELLAR}/bin/node`, `${CELLAR}/${CLI_JS}`, `brew/${CLI_JS}`, `${CELLAR}/libexec/${CLI_JS}`, `other/${CLI_JS}`, `nvm/v22/bin/node`, `nvm/v22/${CLI_JS}`, 'bare/bin/node', 'win/node.exe', 'win/node_modules/npm/bin/npm-cli.js');
  try {
    assert.equal(findNpm(m.at(`${CELLAR}/bin/node`), mac).npm, m.at(`${CELLAR}/${CLI_JS}`), 'its own folder first, as before');
    assert.equal(findNpm(m.at('nvm/v22/bin/node'), { ...mac, prefixes: [m.at('other')] }).npm, m.at(`nvm/v22/${CLI_JS}`), 'nvm and the official installer: as before');
    assert.equal(findNpm(m.at('win/node.exe'), { platform: 'win32', env: { PATH: '' } }).npm, m.at('win/node_modules/npm/bin/npm-cli.js'), 'Windows: as before');
    fs.unlinkSync(m.at(`${CELLAR}/${CLI_JS}`)); fs.unlinkSync(m.at(`brew/${CLI_JS}`));
    assert.equal(findNpm(m.at(`${CELLAR}/bin/node`), mac).npm, m.at(`${CELLAR}/libexec/${CLI_JS}`), 'Homebrew\'s own copy');
    assert.equal(findNpm(m.at('bare/bin/node'), { ...mac, prefixes: [m.at('nowhere'), m.at('other')] }).npm, m.at(`other/${CLI_JS}`), 'a fixed Homebrew prefix');
    assert.equal(findNpm(m.at('bare/bin/node'), { ...mac, env: { PATH: '', HOMEBREW_PREFIX: m.at('other') } }).npm, m.at(`other/${CLI_JS}`));
    const miss = findNpm(m.at('bare/bin/node'), { ...mac, prefixes: [m.at('nowhere')] });
    assert.deepEqual(miss, { npm: null, tried: [m.at(`bare/${CLI_JS}`), m.at(`nowhere/${CLI_JS}`)] });
    const cfg = { mode: 'server', code_root: m.at('app'), root: m.root, spokes: {} };
    assert.throws(() => installEngine(cfg, { lockDir: path.join(PLUGIN, 'engine'), node: m.at('bare/bin/node'), ...mac, prefixes: [m.at('nowhere')] }),
      (e) => /npm was not found for .*Looked in: /.test(e.message) && miss.tried.every((p) => e.message.includes(p)) && /brew reinstall node/.test(e.message));
    // An npm on the PATH: Homebrew and most installers link bin/npm to npm-cli.js. Making a link needs a right Windows may not give.
    try { fs.mkdirSync(m.at('links')); fs.symlinkSync(m.at(`other/${CLI_JS}`), m.at('links/npm')); } catch (e) { if (process.platform !== 'win32') throw e; return; }
    assert.equal(findNpm(m.at('bare/bin/node'), { ...mac, env: { PATH: [m.at('nowhere'), m.at('links')].join(path.delimiter) } }).npm, m.at(`other/${CLI_JS}`));
  } finally { m.done(); }
});

// The macOS job of .github/workflows/fewzhun-tests.yml runs this with Homebrew's own Node and a short PATH.
test('FEWZHUN-98: on a real Mac with Homebrew Node, npm is found and runs (FEWZHUN_HOMEBREW=1)', { skip: process.env.FEWZHUN_HOMEBREW !== '1' && 'set FEWZHUN_HOMEBREW=1 to run' }, () => {
  assert.match(process.execPath, /\/Cellar\/node/, 'this Node is Homebrew\'s');
  const r = engine.findNpm(process.execPath);
  console.log(JSON.stringify({ node: process.execPath, path: process.env.PATH, ...r }));
  assert.ok(r.npm, `looked in: ${r.tried.join(', ')}`);
  const v = spawnSync(process.execPath, [r.npm, '--version'], { encoding: 'utf8', timeout: 60000 });
  assert.match(v.stdout, /^\d+\.\d+\.\d+/, v.stderr);
});
