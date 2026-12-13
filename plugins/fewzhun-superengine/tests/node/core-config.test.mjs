// core/config.mjs: lookup order, local vs server mode, the new fields (policy, decay, readers, outputs,
// approvals, types, archive), every 0.1.0 server check still in force, and config set / setup --init
// (safe keys vs owner-only keys). tests/mutation/approvals.mjs reverts the owner-only checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findConfig, loadConfig, checkConfig, defaultPolicy, ownerOnlyKey, LOCAL_REL, SERVER_FILE, LEGACY_FILE } from '../../core/config.mjs';
import { OwnerOnly, applyChange, initConfig, localConfigFor, proposeChange, setConfig, setSpoke } from '../../core/spoke.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fz-cfg-'));
const SERVER = {
  root: '/srv/fz/root', code_root: '/srv/fz/app', tokens_dir: '/srv/fz/tokens', bind: '127.0.0.1', log_dir: '/srv/fz/log',
  spokes: { guidance: { folders: ['Guidance'], decay: 'never' }, log: { folders: ['Calls', 'Meetings'], decay: true } },
  readers: { bot: { spokes: ['guidance', 'log'], view: true } },
  graph: { enabled: false },
};
const none = () => false;

test('findConfig order: env, then workspace walking up, then server, then legacy (read-only)', () => {
  const dir = tmp();
  try {
    const ws = path.join(dir, 'ws');
    const deep = path.join(ws, 'a', 'b');
    fs.mkdirSync(deep, { recursive: true });
    fs.mkdirSync(path.join(ws, '.claude', 'revxl'), { recursive: true });
    fs.writeFileSync(path.join(ws, LOCAL_REL), '{}');
    const etc = new Set([SERVER_FILE, LEGACY_FILE]);
    const exists = (f) => etc.has(f) || (f.startsWith(dir) && fs.existsSync(f)); // ignore real files above the temp dir
    // 1. env wins over everything
    const e = findConfig({ dir: deep, env: { FEWZHUN_CONFIG: path.join(dir, 'x.json') }, exists });
    assert.deepEqual([e.file, e.mode, e.source], [path.join(dir, 'x.json'), 'server', 'env']);
    const el = findConfig({ dir: '/', env: { FEWZHUN_CONFIG: path.join(ws, LOCAL_REL) }, exists });
    assert.deepEqual([el.mode, el.workspace], ['local', ws]);
    // 2. the workspace file, found from a sub-folder
    const w = findConfig({ dir: deep, env: {}, exists });
    assert.deepEqual([w.file, w.mode, w.workspace, w.source], [path.join(ws, LOCAL_REL), 'local', ws, 'workspace']);
    // 1b. the 0.1.0 env FEWZHUN_BOX_CONFIG: after FEWZHUN_CONFIG, before any file lookup
    const box = path.join(dir, 'box.json');
    const b = findConfig({ dir: deep, env: { FEWZHUN_BOX_CONFIG: box }, exists });
    assert.deepEqual([b.file, b.mode, b.source], [box, 'server', 'env']);
    assert.equal(findConfig({ dir: deep, env: { FEWZHUN_CONFIG: path.join(dir, 'x.json'), FEWZHUN_BOX_CONFIG: box }, exists }).file, path.join(dir, 'x.json'));
    // 3. the server file, then 4. the legacy file
    const s = findConfig({ dir, env: {}, exists });
    assert.deepEqual([s.file, s.mode, s.source, s.readOnly], [SERVER_FILE, 'server', 'server', false]);
    etc.delete(SERVER_FILE);
    const l = findConfig({ dir, env: {}, exists });
    assert.deepEqual([l.file, l.mode, l.source, l.readOnly], [LEGACY_FILE, 'server', 'legacy', true]);
    etc.clear();
    assert.equal(findConfig({ dir, env: {}, exists }), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('loadConfig: local workspace with defaults filled; clear errors for missing, bad JSON, bad keys', () => {
  const dir = tmp();
  try {
    assert.throws(() => loadConfig({ dir, env: {}, exists: none }), /no Fewzhun config found: set FEWZHUN_CONFIG/);
    fs.mkdirSync(path.join(dir, '.claude', 'revxl'), { recursive: true });
    const f = path.join(dir, LOCAL_REL);
    fs.writeFileSync(f, JSON.stringify({ spokes: { tips: { folders: ['70-Tips'] }, journal: { folders: ['90-Daily'] } } }));
    const c = loadConfig({ dir, env: {}, exists: fs.existsSync });
    assert.equal(c.mode, 'local');
    assert.equal(c.workspace, path.resolve(dir));
    assert.equal(c.vault, path.resolve(dir));
    assert.equal(c.root, undefined, 'no server defaults in local mode');
    assert.deepEqual(c.spokes.tips, { folders: ['70-Tips'], policy: 'curated', readers: [], outputs: [] });
    assert.equal(c.spokes.journal.policy, 'log');
    assert.deepEqual(c.approvals, { approvers: [], allow_any: false, channels: [], signing: { required: false, public_keys: [], install: null, signer_url: null, token_file: null, card_days: 7 } });
    assert.equal(c.archive, '_archive');
    assert.equal(c.types.length, 11);
    fs.writeFileSync(f, '{ nope');
    assert.throws(() => loadConfig({ dir, env: {}, exists: fs.existsSync }), /not valid JSON/);
    fs.writeFileSync(f, JSON.stringify({ archive: 'trash', spokes: { tips: { folders: ['../x'], policy: 'open' } } }));
    assert.throws(() => loadConfig({ dir, env: {}, exists: fs.existsSync }), (e) => /archive must be/.test(e.message)
      && /folder "\.\.\/x" must be a path inside the vault/.test(e.message) && /policy must be "curated" or "log"/.test(e.message) && e.message.startsWith(f));
    // local mode needs no spokes or readers yet (a new workspace)
    fs.writeFileSync(f, '{}');
    assert.deepEqual(loadConfig({ dir, env: {}, exists: fs.existsSync }).spokes, {});
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('server mode: a 0.1.0 config still passes with its defaults; new fields default in', () => {
  const c = checkConfig(SERVER, { file: '/srv/fz/brain.json' });
  assert.equal(c.mode, 'server');
  assert.equal(c.port, 8791);
  assert.equal(c.warm, 'all');
  assert.equal(c.sync.interval_min, 15);
  assert.equal(c.vault, path.join('/srv/fz/root', 'vault'));
  assert.equal(c.tokensFile, path.join('/srv/fz', 'tokens.json'));
  assert.equal(c.engine, path.join('/srv/fz/app', 'node_modules', '.bin', 'obsidian-hybrid-search'));
  assert.equal(c.spokes.guidance.decay, 'never');
  assert.equal(c.spokes.guidance.policy, 'curated');
  assert.equal(c.spokes.log.policy, 'curated', 'folders that are not daily/summary folders default to curated');
  assert.deepEqual(c.spokes.log.outputs, []);
});

test('search.floor is a number from 0 to 1, or null for none; tokens_dir defaults to /etc/fewzhun/tokens', () => {
  const local = (raw) => checkConfig({ spokes: { tips: { folders: ['70-Tips'] } }, ...raw }, { mode: 'local', workspace: '/w' });
  assert.equal(local({ search: { floor: 0.5 } }).search.floor, 0.5);
  assert.equal(local({ search: { floor: null } }).search.floor, null);
  for (const bad of [{ floor: 2 }, { floor: '0.8' }, { floor: 0.5, other: 1 }, 'x']) assert.throws(() => local({ search: bad }), /search/);
  const { tokens_dir: _t, ...noDir } = SERVER;
  assert.equal(checkConfig(noDir, { file: '/srv/fz/brain.json' }).tokensDir, '/etc/fewzhun/tokens');
});

test('graph_stuck_retries is a whole number from 0 to 10; anything else is refused', () => {
  const local = (n) => checkConfig({ spokes: { tips: { folders: ['70-Tips'] } }, graph_stuck_retries: n }, { mode: 'local', workspace: '/w' });
  for (const ok of [0, 2, 5, 10]) assert.equal(local(ok).graph_stuck_retries, ok);
  for (const bad of [11, 1000000, -1, 2.5, '2']) assert.throws(() => local(bad), /graph_stuck_retries must be a whole number from 0 to 10/, String(bad));
});

test('server mode: the 0.1.0 refusals are all still there', () => {
  const bad = (over, rx) => assert.throws(() => checkConfig({ ...SERVER, ...over }), rx);
  bad({ bind: '0.0.0.0' }, /bind may not be a wildcard/);
  bad({ bind: '8.8.8.8' }, /bind 8\.8\.8\.8 is a public address/);
  bad({ bind: '2001:4860::1' }, /is a public address/);
  bad({ tailnet_bind: '1.2.3.4' }, /tailnet_bind 1\.2\.3\.4 is a public address/);
  for (const ip of ['127.0.0.1', '10.0.0.5', '172.17.0.1', '192.168.1.9', '100.64.0.7', '::1', 'fd7a:115c:a1e0::1']) assert.equal(checkConfig({ ...SERVER, bind: ip }).bind, ip, ip);
  bad({ tailnet_bind: '::' }, /tailnet_bind may not be a wildcard/);
  bad({ readers: { bot: { spokes: ['secret'] } } }, /spoke "secret" is not in spokes/);
  bad({ readers: {} }, /readers needs at least one reader/);
  bad({ spokes: {} }, /spokes needs at least one spoke/);
  bad({ spokes: { 'bad name': { folders: ['x'] } }, readers: { bot: { spokes: [] } } }, /spoke name "bad name"/);
  bad({ root: 'relative/path' }, /root must be an absolute path/);
  bad({ code_root: '/srv/fz/root/app' }, /root and code_root must be separate/);
  bad({ port: 70000 }, /port must be/);
  bad({ warm: 'hot' }, /warm must be/);
  bad({ memory_max: 'lots' }, /memory_max/);
  bad({ timezone: 'not a zone' }, /timezone/);
  bad({ sync: { enabled: true } }, /sync\.repo must be set/);
  bad({ spokes: { g: { folders: ['G'], decay: 'sometimes' } }, readers: { bot: { spokes: ['g'] } } }, /decay must be true, false or "never"/);
  bad({ graph: { enabled: true }, claude: { bin: 'claude' } }, /claude\.bin must be an absolute path/);
  assert.throws(() => checkConfig([]), /not a JSON object/);
});

test('approvals, types, archive and spoke fields are checked', () => {
  const ok = checkConfig({
    ...SERVER,
    types: ['rule', 'tip'],
    archive: 'in_place',
    approvals: { approvers: [{ channel: 'telegram', id: '1001', name: 'Owner' }], channels: ['telegram', 'chat'] },
    spokes: { ...SERVER.spokes, tips: { folders: ['70-Tips'], policy: 'log', readers: ['bot'], outputs: [{ kind: 'markdown' }] } },
  });
  assert.deepEqual(ok.types, ['rule', 'tip']);
  assert.equal(ok.archive, 'in_place');
  assert.equal(ok.approvals.allow_any, false);
  assert.equal(ok.approvals.approvers[0].name, 'Owner');
  assert.equal(ok.spokes.tips.policy, 'log');
  assert.deepEqual(ok.spokes.tips.readers, ['bot']);
  const bad = (over, rx) => assert.throws(() => checkConfig({ ...SERVER, ...over }), rx);
  bad({ types: [] }, /types must be a non-empty list/);
  bad({ types: ['Rule'] }, /type "Rule"/);
  bad({ types: ['rule', 'rule'] }, /types lists a type twice/);
  bad({ approvals: { approvers: [{ channel: 'fax', id: '1', name: 'A' }] } }, /channel must be one of telegram, pane, chat, github/);
  bad({ approvals: { approvers: [{ channel: 'chat', id: '', name: 'A' }] } }, /approvers\[0\]\.id must be set/);
  bad({ approvals: { approvers: [{ channel: 'chat', id: '1' }] } }, /approvers\[0\]\.name must be set/);
  bad({ approvals: { allow_any: 'yes' } }, /allow_any must be true or false/);
  bad({ approvals: { channels: ['linear'] } }, /approvals\.channels may list only/);
  bad({ approvals: [] }, /approvals must be an object/);
  bad({ spokes: { g: { folders: ['G'], readers: 'bot' } }, readers: { bot: { spokes: ['g'] } } }, /readers must be a list of reader names/);
  bad({ spokes: { g: { folders: ['G'], outputs: {} } }, readers: { bot: { spokes: ['g'] } } }, /outputs must be a list/);
  assert.throws(() => checkConfig({}, { mode: 'cloud' }), /mode must be/);
  assert.throws(() => checkConfig({}, { mode: 'local' }), /needs the workspace folder/);
});

test('defaultPolicy: log only when every folder is a daily or summary folder', () => {
  assert.equal(defaultPolicy(['90-Daily']), 'log');
  assert.equal(defaultPolicy(['90-Daily/2026', '80-Summaries']), 'log');
  assert.equal(defaultPolicy(['90-Daily', '10-Rules']), 'curated');
  for (const f of ['10-Rules', '20-Facts', '30-Processes', '40-Systems', '50-Decisions', '60-Lessons', '70-Tips', 'Guidance']) assert.equal(defaultPolicy([f]), 'curated', f);
  assert.equal(defaultPolicy(['Journal'], { harvest: { schema: { folders: { daily: 'Journal' } } } }), 'log');
  assert.equal(defaultPolicy([]), 'curated');
});

test('a 0.1.0 box config gives every old value unchanged through core (spokes only gain fields)', async () => {
  const { makeBox, cleanup } = await import('./helpers.mjs');
  const { checkConfig: oldCheck } = await import('../../lib/config.mjs');
  const box = makeBox();
  try {
    const before = oldCheck(box.cfg, box.file, { checkClaudeBin: false });
    const after = checkConfig(box.cfg, { file: box.file, checkClaudeBin: false });
    for (const [k, v] of Object.entries(before)) {
      if (k === 'spokes') continue;
      assert.deepEqual(after[k], v, k);
    }
    for (const [s, v] of Object.entries(before.spokes)) assert.deepEqual({ ...after.spokes[s], policy: undefined, readers: undefined, outputs: undefined }, { ...v, policy: undefined, readers: undefined, outputs: undefined }, s);
  } finally { cleanup(box); }
});

test('local mode allows the whole workspace as a spoke folder ("" or "."); server mode keeps its rule', () => {
  const ws = tmp();
  try {
    for (const f of ['', '.']) {
      const c = checkConfig({ spokes: { all: { folders: [f] } } }, { mode: 'local', workspace: ws });
      assert.deepEqual(c.spokes.all.folders, [f]);
    }
    assert.throws(() => checkConfig({ ...SERVER, spokes: { g: { folders: [''] } }, readers: { bot: { spokes: ['g'] } } }), /folder "" must be a path inside the vault/);
    assert.throws(() => checkConfig({ spokes: { all: { folders: ['../up'] } } }, { mode: 'local', workspace: ws }), /must be a path inside the vault/);
  } finally { fs.rmSync(ws, { recursive: true, force: true }); }
});

test('server mode: a spoke readers list must name readers that exist; local mode needs none', () => {
  assert.throws(() => checkConfig({ ...SERVER, spokes: { ...SERVER.spokes, tips: { folders: ['70-Tips'], readers: ['ghost'] } } }),
    /spoke tips: reader "ghost" is not in readers/);
  const ok = checkConfig({ ...SERVER, spokes: { ...SERVER.spokes, tips: { folders: ['70-Tips'], readers: ['bot'] } } });
  assert.deepEqual(ok.spokes.tips.readers, ['bot']);
  const ws = tmp();
  try {
    const c = checkConfig({ spokes: { tips: { folders: ['70-Tips'], readers: ['ghost'] } } }, { mode: 'local', workspace: ws });
    assert.deepEqual(c.spokes.tips.readers, ['ghost']);
  } finally { fs.rmSync(ws, { recursive: true, force: true }); }
});

test('config set: safe keys change in place (other keys kept, null removes); owner-only changes (approvals, a write_via in an output, a Jev act or threshold, a server setting) are refused and only proposed, then applied to the config version they were proposed against; setup --init writes once (with an install_id), never over a file', () => {
  const dir = tmp();
  try {
    const found = localConfigFor(dir);
    const read = () => { const { install_id: id, ...rest } = JSON.parse(fs.readFileSync(found.file, 'utf8')); assert.match(id, /^[0-9a-f]{16}$/); return rest; };
    const approvals = { approvers: [{ channel: 'chat', id: 'sam', name: 'Sam' }], allow_any: false };
    assert.deepEqual(initConfig(found, { approvals }), { file: found.file });
    assert.deepEqual(read(), { approvals });
    assert.throws(() => initConfig(found, { approvals: { allow_any: true } }), /already exists; owner-only settings change only through fewzhun config propose/);
    assert.throws(() => initConfig({ ...found, mode: 'server' }, {}), /server's first config is written by install\.sh/);
    setSpoke(found, 'tips', { folders: ['70-Tips'] }, { create: true });
    assert.equal(setConfig(found, 'spokes.tips.readers', ['bot']).before, null);
    setConfig(found, 'spokes.tips.outputs', [{ kind: 'markdown', path: 'rules.md' }]);
    setConfig(found, 'jev.offer', true);
    setConfig(found, 'spokes.tips.description', 'Repair tips.');
    setConfig(found, 'spokes.tips.description', null);
    assert.deepEqual(read(), { approvals, spokes: { tips: { folders: ['70-Tips'], readers: ['bot'], outputs: [{ kind: 'markdown', path: 'rules.md' }] } }, jev: { offer: true } });
    const via = { cmd: 'cp', args: ['{file}', '{target}'] };
    for (const [key, value] of [['approvals.allow_any', true], ['approvals.approvers', [{ channel: 'chat', id: 'me', name: 'Me' }]], ['approvals', { allow_any: true }],
      ['approvals.channels', ['telegram']], ['spokes.tips.outputs', [{ kind: 'markdown', path: 'rules.md', write_via: via }]],
      ['spokes', { tips: { folders: ['70-Tips'], outputs: [{ kind: 'json', path: 'r.json', key: 'rule_id', write_via: via }] } }],
      ['jev.relation', { act: true, threshold: 0.9 }], ['jev', { offer: true, relation: { act: true, threshold: 0.9 } }], ['harvest', { enabled: true }]]) {
      const before = fs.readFileSync(found.file, 'utf8');
      assert.throws(() => setConfig(found, key, value), (e) => e instanceof OwnerOnly && /owner-only setting/.test(e.message), key);
      assert.equal(fs.readFileSync(found.file, 'utf8'), before, `${key}: nothing written`);
    }
    assert.throws(() => setConfig(found, '__proto__.x', 1), /not a setting name/);
    assert.throws(() => setConfig(found, 'spokes.tips.readers.x', 1), /spokes\.tips\.readers is not an object/);
    assert.throws(() => setConfig(found, 'archive', 'bin'), /archive must be/);
    // proposed against one version of the file; applied only to that version
    const stale = proposeChange(found, 'approvals.allow_any', true);
    assert.deepEqual([stale.kind, stale.key, stale.value, stale.before], ['config_change', 'approvals.allow_any', true, false]);
    assert.equal(read().approvals.allow_any, false, 'a proposal writes nothing');
    setConfig(found, 'jev.offer', false);
    assert.throws(() => applyChange(found, { ...stale, id: 'cfg-000000000000' }), /the config changed since cfg-000000000000 was proposed/);
    assert.equal(read().approvals.allow_any, false);
    applyChange(found, proposeChange(found, 'approvals.allow_any', true));
    applyChange(found, proposeChange(found, 'spokes.tips.outputs', [{ kind: 'markdown', path: 'rules.md', write_via: via }]));
    assert.equal(read().approvals.allow_any, true);
    assert.deepEqual(read().spokes.tips.outputs[0].write_via, via);
    // once an output has a write_via, Claude may not move or drop it either
    assert.throws(() => setConfig(found, 'spokes.tips.outputs', [{ kind: 'markdown', path: 'other.md', write_via: via }]), OwnerOnly);
    assert.throws(() => setConfig(found, 'spokes.tips.outputs', []), OwnerOnly);
    assert.deepEqual(['approvals.allow_any', 'jev.relation.act', 'jev', 'root', 'spokes.tips.outputs.write_via'].map(ownerOnlyKey), [true, true, true, true, true]);
    assert.deepEqual(['spokes.tips.readers', 'readers.bot', 'jev.offer', 'archive', 'search.floor', 'done_test.reader'].map(ownerOnlyKey), [false, false, false, false, false, false]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('model steps (0.2.3 A2.f): draft / graph / label model and effort are owner-only settings with defaults; bad values are refused; priceOf names each model\'s own price', async () => {
  const { stepModel, ownerOnlyKey: ownerOnly } = await import('../../core/config.mjs');
  const { priceOf } = await import('../../core/claude.mjs');
  const dir = tmp();
  try {
    const local = (raw) => checkConfig({ spokes: { tips: { folders: ['70-Tips'] } }, ...raw }, { mode: 'local', workspace: dir });
    const c = local({});
    assert.deepEqual(['draft', 'graph', 'label'].map((s) => stepModel(c, s)), [{ model: 'sonnet', effort: undefined }, { model: 'sonnet', effort: 'high' }, { model: 'haiku', effort: undefined }]);
    const set = local({ draft: { model: 'haiku', effort: 'low', parallel: 8 }, graph: { model: 'opus' }, label: { effort: 'medium' } });
    assert.deepEqual(['draft', 'graph', 'label'].map((s) => stepModel(set, s)), [{ model: 'haiku', effort: 'low' }, { model: 'opus', effort: undefined }, { model: 'haiku', effort: 'medium' }],
      'a model set without an effort runs at its own default');
    for (const [raw, re] of [[{ draft: { model: 'gpt-5' } }, /draft\.model must be/], [{ graph: { effort: 'extreme' } }, /graph\.effort must be/], [{ label: { effort: 'turbo' } }, /label\.effort must be/],
      [{ draft: { parallel: 0 } }, /draft\.parallel must be/], [{ draft: { parallel: 2.5 } }, /draft\.parallel must be/], [{ draft: { speed: 1 } }, /draft\.speed is not a setting/], [{ draft: 'sonnet' }, /draft must be an object/]]) {
      assert.throws(() => local(raw), re, JSON.stringify(raw));
    }
    // a server checks graph.model too (its graph job uses it when set)
    assert.throws(() => checkConfig({ spokes: { s: { folders: ['a'] } }, readers: { r: { spokes: ['s'] } }, graph: { model: 'big' } }, { mode: 'server', checkClaudeBin: false }), /graph\.model must be/);
    assert.deepEqual(['draft.model', 'draft.parallel', 'graph.effort', 'label.model'].map(ownerOnly), [true, true, true, true], 'owner-only: Claude cannot change what it spends');
    // only the exact aliases get their own price; a full model name may cost 10x the alias, so it is priced as opus (EGM S-I8)
    assert.deepEqual(['haiku', 'Sonnet', 'opus', 'claude-haiku-4-5', 'something-new'].map((m) => Object.values(priceOf(m))), [[0.1, 0.5], [2, 10], [4, 20], [4, 20], [4, 20]]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('desktop configs: a local spoke with no policy whose folders are not type folders shows its notes (log); type folders and spokes with rule outputs stay curated; a server keeps curated', () => {
  const dir = tmp();
  try {
    const local = (spokes) => checkConfig({ spokes }, { mode: 'local', workspace: dir }).spokes;
    const sp = local({ canon: { folders: ['Canon'] }, ws: { folders: [''] }, mixed: { folders: ['10-Rules', 'Inbox'] }, rules: { folders: ['10-Rules'] },
      tips: { folders: ['70-Tips'] }, out: { folders: ['Canon'], outputs: [{ kind: 'markdown', path: 'r.md' }] }, set: { folders: ['Canon'], policy: 'curated' }, daily: { folders: ['90-Daily'] } });
    assert.deepEqual(Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, v.policy])),
      { canon: 'log', ws: 'log', mixed: 'log', rules: 'curated', tips: 'curated', out: 'curated', set: 'curated', daily: 'log' });
    assert.equal(defaultPolicy(['Canon']), 'curated', 'a server (the default mode) keeps curated');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
