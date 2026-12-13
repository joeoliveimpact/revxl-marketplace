// core/jev.mjs + core/decide.mjs (Amendment A1, the optional Jev layer) and the two ported guards
// (cloud-only placeholders, <private> text). A FAKE transport everywhere: nothing here touches the
// network, except the one live call behind FEWZHUN_REAL_JEV=1.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkConfig } from '../../core/config.mjs';
import { DECISIONS, FLAGS, MODEL, JevError, clearDecline, decisionsUrl, declineFiles, jevCall, jevStatus, proxyBase, recordDecline, requestBody, resolveKey } from '../../core/jev.mjs';
import { CATCH_ALL, QUESTIONS, buildRequest, decide, exportForTune, lintQuestions, logNormal, readShadow, shadowFile } from '../../core/decide.mjs';
import { inventory, candidates, proposeLabels, shadowLabels } from '../../core/label.mjs';
import { claudeRun } from '../../core/claude.mjs';
import { mirrorDir, syncMirror } from '../../core/engine.mjs';
import { isPrivatePath, listNotes, placeholders, stripPrivate } from '../../core/notes.mjs';

const KEY = 'sk-or-v1-test0000SECRETVALUE0000';
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
// A clean env: never the session's own key or proxy.
const baseEnv = (extra = {}) => {
  const e = { ...process.env, ...extra };
  for (const k of ['OPENROUTER_API_KEY', 'JEV_API_BASE']) if (!(k in extra)) delete e[k];
  return e;
};

// A fake Decisions endpoint: records every call; reply(body) -> { status, json } or throws.
function fakeTransport(reply) {
  const calls = [];
  const fn = async (url, key, body, signal) => { calls.push({ url, key, body }); return reply(body, signal); };
  return { fn, calls };
}
const answerWith = (a) => (body) => ({ status: 200, json: { answers: { [Object.keys(body.questions)[0]]: a } } });

function install({ jev, types, ws } = {}) {
  const data = tmp('fz-jev-data-');
  const home = tmp('fz-jev-home-');
  const w = ws || tmp('fz-jev-ws-');
  const raw = { spokes: { tips: { folders: ['70-Tips'], description: 'Practical repair tips for brake and tire work.' } }, ...(jev ? { jev } : {}), ...(types ? { types } : {}) };
  const cfg = checkConfig(raw, { mode: 'local', workspace: w });
  const env = baseEnv({ LOCALAPPDATA: data, XDG_DATA_HOME: data });
  const put = (rel, text) => { const f = path.join(w, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  const withKey = () => { fs.mkdirSync(path.join(home, '.config', 'openrouter'), { recursive: true }); fs.writeFileSync(path.join(home, '.config', 'openrouter', 'api_key'), `\uFEFF${KEY}\n`); };
  const done = () => { for (const d of [data, home, w]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); };
  return { cfg, env, home, data, ws: w, put, withKey, done, log: path.join(data, 'shadow.jsonl') };
}

// ---------- transport ----------
test('jev transport: Decisions only; anything else throws before a request exists', async () => {
  assert.equal(decisionsUrl(), DECISIONS);
  for (const p of ['/api/v1/chat/completions', 'https://evil.example/api/alpha/decisions', '/api/alpha/decisions?x=1', '//other.example/api/alpha/decisions']) {
    assert.throws(() => decisionsUrl(p), (e) => e instanceof JevError && e.kind === 'other', p);
  }
  const s = install();
  try {
    s.withKey();
    const t = fakeTransport(answerWith({ noul: 0.9 }));
    await jevCall(requestBody({ a: 1 }, { q: { type: 'noul', instructions: 'Is `a` one?' } }), { transport: t.fn, env: s.env, home: s.home });
    assert.deepEqual(t.calls.map((c) => [c.url, c.key]), [[DECISIONS, KEY]], 'the key file (BOM and newline stripped) goes to Decisions');
    for (const bad of ['file:///etc/passwd', 'http://user:pw@proxy.example', 'http://proxy.example/?q=1', 'not a url']) {
      const t2 = fakeTransport(answerWith({ noul: 0.9 }));
      await assert.rejects(jevCall(requestBody({}, {}), { transport: t2.fn, env: { ...s.env, JEV_API_BASE: bad }, home: s.home }), (e) => e.kind === 'other');
      assert.equal(t2.calls.length, 0, `nothing sent for JEV_API_BASE=${bad}`);
    }
    assert.throws(() => proxyBase({ JEV_API_BASE: 'ftp://x.example' }), /plain http\(s\) URL/);
  } finally { s.done(); }
});

test('jev transport: JEV_API_BASE sends to <base>/alpha/decisions with NO key; zdr + deny on every request', async () => {
  const s = install();
  try {
    s.withKey();
    const t = fakeTransport(answerWith({ noul: 0.1 }));
    const env = { ...s.env, JEV_API_BASE: 'http://proxy.example/v1/connectors/openrouter/', OPENROUTER_API_KEY: KEY };
    assert.equal(jevStatus({ env, home: s.home }), 'proxy');
    await jevCall({ model: MODEL, state: {}, questions: {}, provider: { zdr: false, data_collection: 'allow' } }, { transport: t.fn, env, home: s.home });
    assert.equal(t.calls[0].url, 'http://proxy.example/v1/connectors/openrouter/alpha/decisions');
    assert.equal(t.calls[0].key, null, 'the proxy adds the key; none is read or sent');
    assert.deepEqual(t.calls[0].body.provider, { zdr: true, data_collection: 'deny' }, 'the flags cannot be overridden');
    assert.deepEqual(FLAGS, { zdr: true, data_collection: 'deny' });
  } finally { s.done(); }
});

test('jev transport: 401/403/402/404/500/timeout/garbage are error classes, never answers; the key never leaks', async () => {
  const s = install();
  try {
    s.withKey();
    const o = { env: s.env, home: s.home };
    const kindOf = async (reply, extra = {}) => { try { await jevCall(requestBody({}, {}), { transport: fakeTransport(reply).fn, ...o, ...extra }); return 'ANSWER'; } catch (e) { assert.ok(!String(e.message).includes(KEY)); return e.kind; } };
    assert.equal(await kindOf(() => ({ status: 401, json: {} })), 'rejected');
    assert.equal(await kindOf(() => ({ status: 403, json: {} })), 'rejected');
    assert.equal(await kindOf(() => ({ status: 404, json: { error: 'model retired' } })), 'other');
    assert.equal(await kindOf(() => ({ status: 500, json: null })), 'other');
    assert.equal(await kindOf(() => ({ status: 200, json: { nope: 1 } })), 'other');
    assert.equal(await kindOf(() => { throw new Error(`header Authorization: Bearer ${KEY} invalid`); }), 'other');
    assert.equal(await kindOf(() => new Promise(() => {}), { timeoutMs: 50 }), 'other', 'a hung call times out');
    try { await jevCall(requestBody({}, {}), { transport: fakeTransport(() => ({ status: 402 })).fn, ...o }); assert.fail('402 answered'); } catch (e) {
      assert.equal(e.kind, 'no_credit');
      assert.match(e.message, /OpenRouter balance is empty/);
    }
    const none = install();
    try {
      const t = fakeTransport(answerWith({ noul: 1 }));
      await assert.rejects(jevCall(requestBody({}, {}), { transport: t.fn, env: none.env, home: none.home }), (e) => e.kind === 'no_key');
      assert.equal(t.calls.length, 0);
    } finally { none.done(); }
  } finally { s.done(); }
});

test('jev key and decline: env sk-or- key, else the file; control characters refused; decline wins over a key', () => {
  const s = install();
  try {
    assert.equal(resolveKey(s.env, s.home), null);
    assert.equal(jevStatus({ env: s.env, home: s.home }), 'none');
    assert.equal(resolveKey({ OPENROUTER_API_KEY: KEY }, s.home), KEY);
    s.withKey();
    assert.equal(resolveKey({ OPENROUTER_API_KEY: 'not-an-openrouter-key' }, s.home), KEY, 'a non sk-or- env value falls back to the file');
    assert.equal(jevStatus({ env: s.env, home: s.home }), 'key');
    fs.writeFileSync(path.join(s.home, '.config', 'openrouter', 'api_key'), 'sk-or-a\nb');
    assert.throws(() => resolveKey(s.env, s.home), /control character/);
    s.withKey();
    const f = recordDecline({ home: s.home });
    assert.equal(f, declineFiles(s.home)[0]);
    assert.equal(path.dirname(f), path.join(s.home, '.config', 'openrouter'), 'recorded next to the key');
    assert.equal(jevStatus({ env: { ...s.env, JEV_API_BASE: 'http://proxy.example' }, home: s.home }), 'declined', 'decline wins over a key and a proxy');
    clearDecline({ home: s.home });
    fs.mkdirSync(path.dirname(declineFiles(s.home)[1]), { recursive: true });
    fs.writeFileSync(declineFiles(s.home)[1], 'no\n');
    assert.equal(jevStatus({ env: s.env, home: s.home }), 'declined', 'the other plugin record counts too');
    clearDecline({ home: s.home });
    assert.ok(declineFiles(s.home).every((x) => !fs.existsSync(x)));
    assert.equal(jevStatus({ env: s.env, home: s.home }), 'key');
  } finally { s.done(); }
});

// ---------- decide ----------
test('decide: shadow by default (logged, acted false); act + threshold decides; errors and no Jev never act', async () => {
  const s = install({ jev: { harvestWorth: { act: true, threshold: 0.8 }, draftType: { threshold: 0.5 } } }); // draftType: measured, not switched on
  try {
    s.withKey();
    const state = { text: 'Always torque the wheel nuts to spec after a tire swap.', speaker: 'person' };
    const run = async (reply, cfg = s.cfg) => { const t = fakeTransport(reply); const r = await decide('harvestWorth', state, { cfg, jev: { transport: t.fn, env: s.env, home: s.home }, log: s.log }); return { r, t }; };
    // shadow: draftType has act false by default
    const t0 = fakeTransport(answerWith({ choice: 'rule', confidence: 0.99 }));
    const d = await decide('draftType', { title: 'Torque', body: 'Always torque the nuts.' }, { cfg: s.cfg, jev: { transport: t0.fn, env: s.env, home: s.home }, log: s.log });
    assert.deepEqual([d.jev, d.acted], [{ answer: 'rule', confidence: 0.99 }, false], 'shadow: logged, not acted on');
    assert.ok(Object.keys(t0.calls[0].body.questions.draft_type.criteria).includes('other'), 'type catch-all');
    // act + threshold
    assert.equal((await run(answerWith({ noul: 0.95 }))).r.acted, true, 'confidence 0.95 >= 0.8');
    const below = (await run(answerWith({ noul: 0.3 }))).r;
    assert.deepEqual([below.jev.answer, below.jev.confidence, below.acted], [false, 0.7, false], 'confidence 0.7 < 0.8');
    for (const reply of [() => ({ status: 401 }), () => ({ status: 402 }), () => ({ status: 404 }), answerWith({ noul: 'yes' }), answerWith({ choice: 'x' })]) {
      const { r } = await run(reply);
      assert.ok(r.jev.error && r.acted === false, JSON.stringify(r.jev));
    }
    const outside = await decide('draftType', { title: 'x', body: 'y' }, { cfg: s.cfg, jev: { transport: fakeTransport(answerWith({ choice: 'poem', confidence: 1 })).fn, env: s.env, home: s.home }, log: s.log });
    assert.equal(outside.jev.error, 'other', 'an answer outside the options is an error');
    const rows = readShadow(s.log);
    assert.equal(rows.length, 9);
    const first = rows[0];
    assert.deepEqual(Object.keys(first).sort(), ['id', 'jev', 'key', 'normal', 'question', 'request', 'ts', 'v', 'version'].sort());
    assert.equal(first.request.model, MODEL);
    assert.deepEqual(first.request.provider, FLAGS);
    assert.match(first.version, /^[0-9a-f]{12}$/);
    assert.deepEqual(rows.map((r) => r.jev.error).filter(Boolean), ['rejected', 'no_credit', 'other', 'other', 'other', 'other']);
    logNormal(first.id, 'rule', { log: s.log });
    assert.equal(readShadow(s.log)[0].normal, 'rule', 'the normal result pairs with its row');
    assert.ok(!fs.readFileSync(s.log, 'utf8').includes(KEY), 'the key is never in the shadow log');
    await assert.rejects(decide('harvestWorth', { text: 'x' }, { cfg: s.cfg, jev: { env: s.env, home: s.home }, log: s.log }), /needs state\.speaker/);
    // no Jev: no call, no row
    const none = install();
    try {
      const t = fakeTransport(answerWith({ noul: 1 }));
      const r = await decide('harvestWorth', state, { cfg: none.cfg, jev: { transport: t.fn, env: none.env, home: none.home }, log: none.log });
      assert.deepEqual(r, { id: null, jev: null, acted: false });
      assert.equal(t.calls.length, 0);
      assert.ok(!fs.existsSync(none.log));
      recordDecline({ home: s.home });
      const r2 = await run(answerWith({ noul: 1 }));
      assert.deepEqual([r2.r.jev, r2.t.calls.length], [null, 0], 'declined: nothing read or sent');
    } finally { none.done(); }
  } finally { s.done(); }
});

test('decide: the default log sits in the install work folder; a type with no criterion is a logged error, not a call', async () => {
  const s = install({ types: ['rule', 'recipe'] });
  try {
    s.withKey();
    const t = fakeTransport(answerWith({ choice: 'rule', confidence: 1 }));
    const r = await decide('draftType', { title: 'x', body: 'y' }, { cfg: s.cfg, jev: { transport: t.fn, env: s.env, home: s.home } });
    assert.equal(r.jev.error, 'other');
    assert.equal(t.calls.length, 0);
    const file = shadowFile(s.cfg, { env: s.env, home: s.home });
    assert.ok(file.startsWith(s.data) && fs.existsSync(file));
    assert.match(readShadow(file)[0].jev.message, /recipe/);
    assert.deepEqual(lintQuestions(s.cfg).filter((l) => l.startsWith('draftType')).length, 1);
    const ok = checkConfig({ types: ['rule', 'recipe'], spokes: { tips: { folders: ['70-Tips'] } }, jev: { type_criteria: { recipe: 'Lists ingredients and cooking steps for one dish.' } } }, { mode: 'local', workspace: s.ws });
    assert.deepEqual(lintQuestions(ok), []);
  } finally { s.done(); }
});

test('config: the jev block is checked; act needs a measured threshold; defaults are shadow', () => {
  const ws = tmp('fz-jev-cfg-');
  try {
    const c = checkConfig({}, { mode: 'local', workspace: ws });
    assert.equal(c.jev.label_cap, 200);
    assert.equal(c.jev.offer, false, 'the client-facing Jev ask is off by default');
    for (const q of Object.keys(QUESTIONS)) assert.deepEqual(c.jev[q], { act: false, threshold: null });
    assert.equal(checkConfig({ jev: { offer: true } }, { mode: 'local', workspace: ws }).jev.offer, true);
    const bad = (jev) => assert.throws(() => checkConfig({ jev }, { mode: 'local', workspace: ws }));
    bad({ offer: 'yes' });
    bad({ harvestWorth: { act: true } });
    bad({ harvestWorth: { act: 'yes', threshold: 0.9 } });
    bad({ harvestWorth: { threshold: 1.5 } });
    bad({ harvestWorth: { act: true, threshold: 0.9, extra: 1 } });
    bad({ nope: {} });
    bad({ label_cap: -1 });
    bad({ type_criteria: { nottype: 'Lists ingredients and steps.' } });
    bad([]);
    assert.deepEqual(checkConfig({ jev: { labelApplies: { act: true, threshold: 0.85 }, label_cap: 5 } }, { mode: 'local', workspace: ws }).jev.labelApplies, { act: true, threshold: 0.85 });
  } finally { fs.rmSync(ws, { recursive: true, force: true }); }
});

test('criteria lint: every pick-one has a catch-all or is exhaustive; criteria are concrete; yes/no name their field', () => {
  const ws = tmp('fz-jev-lint-');
  try {
    const cfg = checkConfig({ spokes: { tips: { folders: ['70-Tips'] }, rules: { folders: ['10-Rules'], description: 'Standing rules every agent must follow.' } } }, { mode: 'local', workspace: ws });
    assert.deepEqual(lintQuestions(cfg), []);
    for (const [name, def] of Object.entries(QUESTIONS)) {
      const q = def.question(cfg);
      if (q.type === 'choice') assert.ok(q.exhaustive === true || Object.keys(q.criteria).some((k) => CATCH_ALL.includes(k)), name);
      else assert.ok(!('criteria' in q) && /`/.test(q.instructions), name);
    }
    const body = buildRequest('relation', { draft: { title: 'a', body: 'b' }, closest: { title: 'c', body: 'd' } }, cfg);
    assert.ok(!('exhaustive' in body.questions.relation), 'exhaustive is a lint flag, never sent');
    assert.equal(buildRequest('draftSpoke', { title: 'a', body: 'b', description: 'caller text' }, cfg).state.description, QUESTIONS.draftSpoke.description);
    assert.deepEqual(Object.keys(buildRequest('draftSpoke', { title: 'a', body: 'b' }, cfg).questions.draft_spoke.criteria), ['tips', 'rules', 'none']);
  } finally { fs.rmSync(ws, { recursive: true, force: true }); }
});

test('exportForTune: the results/truth JSONL that claude-x-jev `jev.py tune` reads', async () => {
  const s = install();
  try {
    s.withKey();
    const o = (reply) => ({ cfg: s.cfg, jev: { transport: fakeTransport(reply).fn, env: s.env, home: s.home }, log: s.log });
    const a = await decide('harvestWorth', { text: 'Keep spare pads in stock.', speaker: 'person' }, o(answerWith({ noul: 0.9 })));
    const b = await decide('harvestWorth', { text: 'ok thanks', speaker: 'person' }, o(answerWith({ noul: 0.2 })));
    await decide('harvestWorth', { text: 'x', speaker: 'person' }, o(() => ({ status: 500 })));
    const c = await decide('draftType', { title: 't', body: 'b' }, o(answerWith({ choice: 'tip', confidence: 0.6 })));
    logNormal(a.id, true, { log: s.log });
    logNormal(c.id, 'rule', { log: s.log });
    const dir = path.join(s.data, 'tune');
    const hw = exportForTune(s.log, { question: 'harvestWorth', dir });
    assert.deepEqual([hw.key, hw.rows, hw.truth_rows, hw.errors], ['harvest_worth', 2, 1, 1]);
    const lines = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const res = lines(hw.results);
    assert.deepEqual(res.map((r) => [r._id, r.harvest_worth, r.harvest_worth_conf]), [[a.id, 'true', 0.9], [b.id, 'false', 0.8]]);
    assert.deepEqual(lines(hw.truth), [{ _id: a.id, harvest_worth: 'true' }]);
    const dt = exportForTune(s.log, { question: 'draftType', dir });
    assert.deepEqual(lines(dt.results).map((r) => [r.draft_type, r.draft_type_conf]), [['tip', 0.6]]);
    assert.deepEqual(lines(dt.truth), [{ _id: c.id, draft_type: 'rule' }]);
  } finally { s.done(); }
});

// ---------- label batches: the Jev shadow check ----------
test('label: the Jev call count is in the estimate; shadowLabels logs each proposed label (capped) and changes nothing', async () => {
  const s = install({ jev: { label_cap: 2 } });
  try {
    const terms = [{ id: 'brake-pads', term: 'brake pads', aliases: ['pads'], category: 'Parts' }, { id: 'tire', term: 'tire' }];
    s.put('70-Tips/a.md', '---\ntitle: Pads\nstatus: active\n---\nCheck the pads.\nRotate the tire.\n<private>\nmy pads code is HUSHWORD\n</private>\n');
    s.put('70-Tips/private/b.md', '---\nstatus: active\n---\nHIDDENWORD tire notes\n');
    const off = inventory(s.cfg, 'tips', { env: s.env, home: s.home, terms });
    assert.deepEqual([off.estimate.jev.on, off.estimate.jev.calls], [false, 0]);
    assert.doesNotMatch(off.text, /Jev/);
    s.withKey();
    const on = inventory(s.cfg, 'tips', { env: s.env, home: s.home, terms });
    assert.deepEqual([on.estimate.jev.calls, on.estimate.jev.upper_bound], [2, false], '2 public labels (cap 2); the private part and private/ never count');
    assert.match(on.text, /Jev shadow check .*: 2 call\(s\), about \$0\.00004\./);
    const bound = inventory(s.cfg, 'tips', { env: s.env, home: s.home });
    assert.deepEqual([bound.estimate.jev.calls, bound.estimate.jev.upper_bound], [2, true]);
    assert.match(bound.text, /up to 2 call/);
    const batch = proposeLabels(s.cfg, 'tips', { terms, env: s.env, home: s.home });
    const before = fs.readFileSync(batch.file, 'utf8');
    const t = fakeTransport(answerWith({ noul: 0.97 }));
    const r = await shadowLabels(s.cfg, 'tips', batch.file, { terms, jev: { transport: t.fn }, env: s.env, home: s.home, log: s.log });
    assert.deepEqual([r.calls, r.capped], [2, false]);
    assert.deepEqual(t.calls.map((c) => [c.body.state.line, c.body.state.term.id, c.body.state.title]), [['Check the pads.', 'brake-pads', 'Pads'], ['Rotate the tire.', 'tire', 'Pads']]);
    for (const c of t.calls) assert.ok(!JSON.stringify(c.body).includes('HUSHWORD') && !JSON.stringify(c.body).includes('HIDDENWORD'), 'no private text in a Jev request');
    assert.ok(batch.items.find((i) => i.path === '70-Tips/a.md').after.includes('[brake-pads] my pads code is HUSHWORD'), 'the normal labelling is unchanged');
    assert.ok(readShadow(s.log).every((row) => row.normal === true && row.request.questions.label_applies));
    assert.equal(fs.readFileSync(batch.file, 'utf8'), before, 'the batch is unchanged');
    assert.ok(r.rows.every((x) => x.acted === false));
    const capped = await shadowLabels({ ...s.cfg, jev: { ...s.cfg.jev, label_cap: 1 } }, 'tips', batch, { terms, jev: { transport: fakeTransport(answerWith({ noul: 1 })).fn }, env: s.env, home: s.home, log: s.log });
    assert.deepEqual([capped.calls, capped.capped], [1, true]);
  } finally { s.done(); }
});

// ---------- guard: cloud-only placeholders ----------
test('placeholders: Windows attribute bits in one call (only in a synced folder); listNotes, mirror and inventory never open one', async () => {
  const vault = tmp('fz-ph-');
  try {
    const rels = ['a.md', 'b.md', 'c.md'];
    let ran = 0;
    const runner = () => { ran++; return { code: 0, stdout: '32\r\n4198432\r\n4096\r\n' }; }; // plain, RECALL_ON_DATA_ACCESS, OFFLINE
    assert.deepEqual(placeholders(vault, rels, { platform: 'win32', env: { OneDrive: vault }, runner }), ['b.md', 'c.md']);
    assert.deepEqual(placeholders(vault, rels, { platform: 'win32', env: {}, runner }), [], 'not a synced folder: no check');
    assert.equal(ran, 1);
    assert.deepEqual(placeholders(vault, rels, { platform: 'linux', runner }), []);
    assert.throws(() => placeholders(vault, rels, { platform: 'win32', env: { OneDrive: vault }, runner: () => ({ code: 1, stdout: '' }) }), /attribute check failed/);
  } finally { fs.rmSync(vault, { recursive: true, force: true }); }

  const s = install();
  try {
    s.put('70-Tips/here.md', '---\nstatus: active\n---\nlocal brake note\n');
    s.put('70-Tips/cloud.md', '---\nstatus: active\n---\ncloud brake note\n');
    const cloudOnly = (v, rs) => rs.filter((r) => r.endsWith('cloud.md'));
    const listed = listNotes(s.ws, ['70-Tips'], { cloudOnly });
    assert.deepEqual([[...listed], listed.cloudOnly], [['70-Tips/here.md'], ['70-Tips/cloud.md']]);
    const failed = listNotes(s.ws, ['70-Tips'], { cloudOnly: () => { throw new Error('ps missing'); } });
    assert.deepEqual([failed.length, failed.cloudError], [2, 'ps missing'], 'fail-open, but visible');
    const read = mock.method(fs, 'readFileSync');
    try {
      const m = syncMirror(s.cfg, 'tips', { env: s.env, home: s.home, cloudOnly });
      assert.deepEqual([m.files, m.cloud_only], [1, 1]);
      const inv = inventory(s.cfg, 'tips', { env: s.env, home: s.home, cloudOnly });
      assert.deepEqual([inv.estimate.files, inv.cloud_only], [1, 1]);
      assert.match(inv.text, /1 cloud-only file\(s\) not on this computer were left out/);
      assert.ok(!read.mock.calls.some((c) => String(c.arguments[0]).endsWith('cloud.md')), 'the cloud-only file was never opened');
    } finally { read.mock.restore(); }
    assert.ok(!fs.existsSync(path.join(mirrorDir(s.cfg, 'tips', { env: s.env, home: s.home }), '70-Tips', 'cloud.md')));
  } finally { s.done(); }
});

// ---------- guard: <private> text ----------
test('private: <private> text never reaches the claude runner, Jev or the mirror; private/ folders are always private', async () => {
  assert.equal(stripPrivate('a <private>x\ny</private> b <PRIVATE>z</Private> c'), 'a [private part removed] b [private part removed] c');
  assert.equal(stripPrivate('keep <private>to the end\nof the file'), 'keep [private part removed]');
  assert.deepEqual(['private/a.md', 'x/Private/y/a.md', 'private.md', 'x/privates/a.md', 'x/private.md'].map(isPrivatePath), [true, true, false, false, false]);

  const s = install();
  const dir = tmp('fz-priv-cli-');
  try {
    s.put('70-Tips/a.md', '---\nstatus: active\n---\nBrake pads wear fast.\n<private>the gate code is HUSHWORD</private>\nRotate tires.\n');
    s.put('70-Tips/private/b.md', '---\nstatus: active\n---\nHUSHWORD folder note\n');
    // the claude runner: a fake CLI that records its stdin
    const bin = path.join(dir, 'fake-claude.mjs');
    fs.writeFileSync(bin, `import fs from 'node:fs';
let input = ''; for await (const c of process.stdin) input += c;
fs.writeFileSync(${JSON.stringify(path.join(dir, 'stdin.txt'))}, input);
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
out({ type: 'system', subtype: 'init', tools: [], mcp_servers: [], model: 'claude-haiku-test', apiKeySource: 'none' });
out({ type: 'result', is_error: false, result: '{"terms":[],"relations":[]}', total_cost_usd: 0, modelUsage: { 'claude-haiku-test': {} } });
`);
    await claudeRun('direct <private>HUSHWORD</private> call', { bin, env: s.env });
    assert.equal(fs.readFileSync(path.join(dir, 'stdin.txt'), 'utf8'), 'direct [private part removed] call', 'the runner itself strips it');
    const prompts = [];
    inventory(s.cfg, 'tips', { env: s.env, home: s.home });
    await candidates(s.cfg, 'tips', { yes: true, env: s.env, home: s.home, claude: async (p, o) => { prompts.push(p); return claudeRun(p, { ...o, bin, env: s.env }); } });
    assert.ok(prompts.length && prompts.every((p) => !p.includes('HUSHWORD')), 'label batches never send it');
    assert.ok(prompts.join('').includes('Brake pads wear fast.'));
    assert.ok(!fs.readFileSync(path.join(dir, 'stdin.txt'), 'utf8').includes('HUSHWORD'));
    // Jev
    s.withKey();
    const t = fakeTransport(answerWith({ noul: 0.9 }));
    await decide('harvestWorth', { text: 'Note: <private>HUSHWORD</private> rotate tires', speaker: 'person' }, { cfg: s.cfg, jev: { transport: t.fn, env: s.env, home: s.home }, log: s.log });
    assert.ok(!JSON.stringify(t.calls[0].body).includes('HUSHWORD'));
    assert.ok(!fs.readFileSync(s.log, 'utf8').includes('HUSHWORD'), 'nor the shadow log');
    // the mirror
    const m = syncMirror(s.cfg, 'tips', { env: s.env, home: s.home });
    assert.deepEqual([m.files, m.private], [1, 1]);
    const mirror = mirrorDir(s.cfg, 'tips', { env: s.env, home: s.home });
    const all = listNotes(mirror, ['']).map((r) => fs.readFileSync(path.join(mirror, r), 'utf8')).join('\n');
    assert.ok(all.includes('Brake pads wear fast.') && !all.includes('HUSHWORD'));
    assert.ok(!fs.existsSync(path.join(mirror, '70-Tips', 'private')));
  } finally { s.done(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

// ---------- live (opt-in) ----------
test('LIVE Jev: one harvestWorth call (FEWZHUN_REAL_JEV=1 only)', { skip: process.env.FEWZHUN_REAL_JEV !== '1' && 'set FEWZHUN_REAL_JEV=1 to call the real Decisions API once' }, async () => {
  const ws = tmp('fz-jev-live-');
  const log = path.join(ws, 'shadow.jsonl');
  try {
    const cfg = checkConfig({}, { mode: 'local', workspace: ws });
    assert.ok(['proxy', 'key'].includes(jevStatus()), 'needs JEV_API_BASE or an OpenRouter key, and no decline');
    const r = await decide('harvestWorth', { text: 'Decision: we always torque wheel nuts to the maker spec after every tire swap, because a loose wheel came off last month.', speaker: 'person' }, { cfg, log });
    assert.ok(!r.jev.error, `Jev failed: ${JSON.stringify(r.jev)}`);
    assert.equal(typeof r.jev.answer, 'boolean');
    assert.ok(r.jev.confidence >= 0.5 && r.jev.confidence <= 1);
    assert.equal(r.acted, false);
  } finally { fs.rmSync(ws, { recursive: true, force: true }); }
});

test('Q18 search questions: searchNeeded is a yes/no on the question with the spokes; searchSpoke picks one spoke or all_spokes (exhaustive)', () => {
  const cfg = checkConfig({ spokes: { tips: { folders: ['70-Tips'], description: 'Bike repair tips.' }, shop: { folders: ['shop'] } } }, { mode: 'local', workspace: os.tmpdir() });
  const need = buildRequest('searchNeeded', { question: 'how much is a dozen cupcakes' }, cfg);
  assert.equal(need.questions.search_needed.type, 'noul');
  assert.deepEqual(Object.keys(need.state.spokes), ['tips', 'shop']);
  const which = buildRequest('searchSpoke', { question: 'brake squeal' }, cfg);
  assert.deepEqual(Object.keys(which.questions.search_spoke.criteria), ['tips', 'shop', 'all_spokes']);
  assert.equal(which.questions.search_spoke.exhaustive, undefined, 'exhaustive is a lint flag, never sent');
  assert.throws(() => buildRequest('searchNeeded', {}, cfg), /needs state.question/);
});

