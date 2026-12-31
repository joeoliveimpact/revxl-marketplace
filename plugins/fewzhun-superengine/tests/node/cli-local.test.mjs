// cli/fewzhun.mjs in a local workspace: a smoke run of every command with a fake engine, a fake
// `claude` and a fake Jev endpoint (nothing touches the network or a real model). Checks the exit codes
// (0 ok, 1 blocked, 2 input refused, 3 needs setup), --json, and that only `label run` and `draft
// --material` call the model, and only with --yes after printing the estimate.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { PLUGIN, FAKE_ENGINE } from './helpers.mjs';
import { loadConfig } from '../../core/config.mjs';
import { approvalPaths, readLog } from '../../core/approvals.mjs';
import { engineDir, POINTER, workDir } from '../../core/engine.mjs';
import { readShadow, shadowFile } from '../../core/decide.mjs';
import { parseNote } from '../../core/notes.mjs';

const CLI = path.join(PLUGIN, 'cli', 'fewzhun.mjs');
const USER = os.userInfo().username;
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
let ws; let data; let home; let jevSrv; let jevBase; let env;
const claudeLog = () => { try { return fs.readFileSync(path.join(home, 'calls.log'), 'utf8').split('\n').filter(Boolean); } catch { return []; } };

// One CLI run (async, so the fake Jev endpoint in this process can answer). -> { code, out, err, json }.
function fz(args, { input, extra = {} } = {}) {
  return new Promise((resolve) => {
    const c = execFile(process.execPath, [CLI, ...args], { cwd: ws, env: { ...env, ...extra }, encoding: 'utf8', timeout: 60000, windowsHide: true }, (e, out, err) => {
      let json = null;
      try { json = JSON.parse(out); } catch { /* text */ }
      resolve({ code: e ? (typeof e.code === 'number' ? e.code : 99) : 0, out, err, json });
    });
    c.stdin.end(input ?? '');
  });
}
const put = (rel, text) => { const f = path.join(ws, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const read = (rel) => { try { return fs.readFileSync(path.join(ws, rel), 'utf8'); } catch { return null; } };
const opts = () => ({ env, home });
const cfg = () => loadConfig({ dir: ws, env });

before(async () => {
  ws = tmp('fz-cli-ws-'); data = tmp('fz-cli-data-'); home = tmp('fz-cli-home-');
  env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, LOCALAPPDATA: data, XDG_DATA_HOME: data, HOME: home, USERPROFILE: home,
    TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR, FEWZHUN_CLAUDE: path.join(home, 'fake-claude.mjs') };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  // fake claude: answers a material run with one note and a label batch with no terms; logs every call
  fs.writeFileSync(path.join(home, 'fake-claude.mjs'), `import fs from 'node:fs';
let input = ''; for await (const c of process.stdin) input += c;
fs.appendFileSync(new URL('./calls.log', import.meta.url), (input.includes('=== MATERIAL ===') ? 'material' : 'label') + '\\n');
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const asked = process.argv[process.argv.indexOf('--model') + 1];
fs.appendFileSync(new URL('./models.log', import.meta.url), asked + '\\n');
out({ type: 'system', subtype: 'init', tools: [], mcp_servers: [], model: \`claude-\${asked}-test\`, apiKeySource: 'none' });
const failing = input.includes('MAKE-IT-FAIL');
const result = input.includes('=== MATERIAL ===') ? JSON.stringify({ notes: [{ title: 'Rotor runout', type: 'tip', body: 'Check rotor runout with a dial gauge before new pads.', tags: ['brakes'] }] }) : '{"terms":[]}';
out({ type: 'result', is_error: failing, result: failing ? 'rate limited' : result, total_cost_usd: 0.001, modelUsage: { [\`claude-\${asked}-test\`]: {} } });
`);
  // fake Jev endpoint (the JEV_API_BASE proxy route)
  jevSrv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const q = JSON.parse(body).questions;
      const k = Object.keys(q)[0];
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ answers: { [k]: q[k].type === 'noul' ? { noul: 0.8 } : { choice: Object.keys(q[k].criteria)[0], confidence: 0.7 } } }));
    });
  });
  await new Promise((r) => jevSrv.listen(0, '127.0.0.1', r));
  jevBase = `http://127.0.0.1:${jevSrv.address().port}`;
});
after(async () => {
  await new Promise((r) => jevSrv.close(r));
  for (const d of [ws, data, home]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('cli local: needs setup (3) without a config; spoke create --init needs --approvals (0.2.3 A2.c), set, list; refused input (2)', async () => {
  assert.equal((await fz(['check'])).code, 3);
  assert.equal((await fz(['search', 'zebra'])).code, 3);
  assert.equal((await fz(['graph', 'stats', 'tips'])).code, 3, 'graph stats without a config needs setup (EGM S-I11)');
  assert.equal((await fz(['nope'])).code, 2);
  // without who may approve, a first config is refused and points to setup --init; nothing is written
  let r = await fz(['spoke', 'create', 'tips', '--folders', '70-Tips', '--description', 'Practical repair tips.', '--init']);
  assert.equal(r.code, 2);
  assert.match(r.err + r.out, /needs who may approve.*setup --init --approvals/);
  assert.ok(!fs.existsSync(path.join(ws, '.claude', 'revxl', 'fewzhun.json')), 'no config without an approver');
  // an approvals object that names nobody is refused the same way, here and in setup --init (EGM S-G10)
  for (const bad of ['{}', '{"approvers":[]}', '{"allow_any":false,"channels":["chat"]}']) {
    r = await fz(['spoke', 'create', 'tips', '--folders', '70-Tips', '--init', '--approvals', bad]);
    assert.equal(r.code, 2, bad);
    assert.match(r.err + r.out, /must name who may approve/);
    assert.equal((await fz(['setup', '--init', '--approvals', bad])).code, 2, `setup --init ${bad}`);
  }
  assert.ok(!fs.existsSync(path.join(ws, '.claude', 'revxl', 'fewzhun.json')), 'still no config');
  r = await fz(['spoke', 'create', 'tips', '--folders', '70-Tips', '--description', 'Practical repair tips.', '--init', '--approvals', JSON.stringify({ approvers: [{ channel: 'chat', id: USER, name: 'Owner' }] })]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /spoke tips created in .*fewzhun\.json with the approval settings: curated, folders 70-Tips/);
  assert.match(JSON.parse(read('.claude/revxl/fewzhun.json')).install_id, /^[0-9a-f]{16}$/, 'written through initConfig: an install_id');
  r = await fz(['spoke', 'create', 'other', '--folders', 'x', '--init', '--approvals', '{"allow_any":true}']);
  assert.equal(r.code, 1, 'a config exists: --approvals writes nothing');
  assert.equal(JSON.parse(read('.claude/revxl/fewzhun.json')).approvals.allow_any, undefined);
  r = await fz(['spoke', 'create', 'rules', '--folders', '10-Rules']);
  assert.equal(r.code, 0, r.err);
  // approvers, the bridge channel and a rule output, written the way an owner would
  const file = path.join(ws, '.claude', 'revxl', 'fewzhun.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  raw.approvals = { approvers: [{ channel: 'pane', id: USER, name: 'Owner' }, { channel: 'telegram', id: '1001', name: 'Owner' }, { channel: 'chat', id: USER, name: 'Owner' }],
    telegram: { mode: 'bridge', taps_file: path.join(home, 'taps.jsonl'), outbox_file: path.join(home, 'outbox.jsonl'), sent_file: path.join(home, 'sent.jsonl') } };
  raw.spokes.rules.outputs = [{ kind: 'claude-rules', dir: '.claude/rules' }];
  fs.writeFileSync(file, JSON.stringify(raw, null, 2));
  r = await fz(['spoke', 'set', 'rules', '--readers', 'bot']);
  assert.equal(r.code, 0, r.err);
  r = await fz(['spoke', 'list', '--json']);
  assert.deepEqual(r.json.map((x) => [x.spoke, x.policy, x.readers, x.outputs]), [['tips', 'curated', [], 0], ['rules', 'curated', ['bot'], 1]]);
  assert.equal((await fz(['spoke', 'create', 'bad', '--folders', '../x'])).code, 2);
  assert.equal((await fz(['spoke', 'set', 'none', '--policy', 'log'])).code, 2);
});

test('cli local: draft (written, blocked, refused, dry run), draft --check, draft --material (estimate first, model only with --yes)', async () => {
  let r = await fz(['draft', '--spoke', 'tips', '--type', 'tip', '--title', 'Brake squeal', '--json'], { input: 'Check the wear indicator first on squealing brakes.\n' });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual([r.json.id, r.json.path, r.json.written], ['brake-squeal', '70-Tips/brake-squeal.md', true]);
  assert.equal(parseNote(read('70-Tips/brake-squeal.md')).fm.status, 'draft');
  r = await fz(['draft', '--spoke', 'tips', '--type', 'tip', '--title', 'Cache reset'], { input: 'Run `sudo rm -rf /tmp/cache` first.\n' });
  assert.equal(r.code, 1);
  assert.match(r.out, /^blocked: cache-reset: line \d+: shell in backticks: .*; line \d+: command/);
  assert.equal(read('70-Tips/cache-reset.md'), null, 'a blocked draft is not written');
  assert.equal((await fz(['draft', '--spoke', 'tips', '--title', 'No type'], { input: 'x\n' })).code, 2);
  r = await fz(['draft', '--spoke', 'rules', '--json'], { input: '---\ntitle: Labor rate cap\ntype: rule\n---\nQuote labor at or under the posted rate.\n' });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.json.path, '10-Rules/labor-rate-cap.md');
  r = await fz(['draft', '--spoke', 'tips', '--type', 'tip', '--title', 'Dry run', '--dry-run', '--json'], { input: 'Only checked.\n' });
  assert.deepEqual([r.code, r.json.written, read('70-Tips/dry-run.md')], [0, false, null]);
  r = await fz(['draft', '--check', '--json'], { input: JSON.stringify({ text: read('70-Tips/brake-squeal.md'), id: 'brake-squeal' }) });
  assert.deepEqual([r.code, r.json.ok], [0, true]);
  r = await fz(['draft', '--check'], { input: JSON.stringify({ text: '---\ntitle: x\n---\nsee https://evil.example/x\n', id: 'x' }) });
  assert.equal(r.code, 1);
  assert.equal((await fz(['draft', '--check'], { input: 'not json' })).code, 2);
  put('material/call.txt', 'Customer said the rotor wobbles. We checked runout.\n');
  r = await fz(['draft', '--material', 'material/call.txt', '--spoke', 'tips']);
  assert.equal(r.code, 0, 'an estimate is not a failure');
  assert.match(r.out, /with the sonnet model costs about \$[\d.]+ \(padded 3\.4x\)\. Estimate only, add --yes once the owner agrees; nothing was run\./, 'padded per model (premortem F10)');
  assert.deepEqual(claudeLog(), [], 'no model call without --yes');
  r = await fz(['draft', '--material', 'material/call.txt', '--spoke', 'tips', '--yes']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(claudeLog(), ['material']);
  assert.deepEqual(fs.readFileSync(path.join(home, 'models.log'), 'utf8').split('\n').filter(Boolean), ['sonnet'], 'draft --material runs on draft.model, default sonnet (0.2.3 A2.f)');
  const runout = parseNote(read('70-Tips/rotor-runout.md')).fm;
  assert.deepEqual([runout.status, runout.sources[0].startsWith('material:call@')], ['draft', true]);
  // A2.g: a folder: estimate first (one call per file), then the calls several at once; same-subject notes merge;
  // a failed call is reported and nothing from it is written (exit 1)
  put('material/batch/a.md', 'Shop note one.\n'); put('material/batch/b.txt', 'Shop note two.\n'); put('material/batch/c.md', 'MAKE-IT-FAIL\n'); put('material/batch/skip.pdf', 'x');
  r = await fz(['draft', '--material', 'material/batch', '--spoke', 'tips']);
  assert.equal(r.code, 0);
  assert.match(r.out, /^Drafting from 3 files in batch \(one model call each, 3 at a time\) \(\d+ characters\) with the sonnet model costs about \$[\d.]+ \(padded 3\.4x\)\. Estimate only/);
  assert.deepEqual(claudeLog(), ['material'], 'no model call without --yes');
  r = await fz(['draft', '--material', 'material/batch', '--spoke', 'tips', '--yes']);
  assert.equal(r.code, 1, r.out);
  assert.deepEqual(claudeLog(), ['material', 'material', 'material', 'material']);
  assert.match(r.out, /^failed, nothing written from it: c\.md: the model call failed \(model run failed \(exit 0\): rate limited\)$/m);
  // a and b both answer "Rotor runout": merged into one, and that subject's draft (from call.txt) is still waiting,
  // so it is held, not written a second time (premortem F8)
  assert.match(r.out, /^1 note\(s\) on a subject another note already had were merged into it$/m);
  assert.match(r.out, /^not written: "Rotor runout" is on the same subject as the waiting draft rotor-runout; approve or reject that one first$/m);
  assert.equal(read('70-Tips/rotor-runout-2.md'), null);
  // re-running a file whose drafts still wait: skipped before any model call or price
  const calls = claudeLog().length;
  r = await fz(['draft', '--material', 'material/call.txt', '--spoke', 'tips', '--yes']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^skipped, its drafts are waiting for approval: call\.txt \(rotor-runout\)\nNothing to draft/);
  assert.equal(claudeLog().length, calls, 'no model call');
  assert.equal((await fz(['draft', '--material', 'material/nothing-here', '--spoke', 'tips'])).code, 2);
});

test('cli local: approvals pending, send (chat, pane, telegram bridge), decide (pane key on stdin), pull (bridge taps), legacy', async () => {
  let r = await fz(['approvals', 'pending', '--json']);
  assert.equal(r.code, 0);
  assert.deepEqual(r.json.pending.map((d) => d.id).sort(), ['brake-squeal', 'labor-rate-cap', 'rotor-runout']);
  r = await fz(['approvals', 'send', '--channel', 'chat', '--id', 'rotor-runout']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Ask with the question box \(AskUserQuestion\), exactly this input:\n\{"questions":\[\{"question":"Approve this exact version of the note: Rotor runout .*\[fz:[\w-]+\]"/);
  // pane: the pane writes sha256(K) for its session, then passes K on stdin with the press
  r = await fz(['approvals', 'send', '--channel', 'pane', '--id', 'brake-squeal', '--json']);
  const nonce = r.json[0].nonce;
  const keys = approvalPaths(cfg(), opts()).paneKeys;
  fs.mkdirSync(keys, { recursive: true });
  fs.writeFileSync(path.join(keys, 's1.sha256'), crypto.createHash('sha256').update('K-one-time').digest('hex'));
  assert.equal((await fz(['approvals', 'decide', nonce, 'approve', '--session', 's1'], { input: 'wrong-key' })).code, 1);
  r = await fz(['approvals', 'decide', nonce, 'approve', '--session', 's1'], { input: 'K-one-time\n' });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^recorded: approve brake-squeal by Owner/);
  assert.equal((await fz(['approvals', 'decide', nonce, 'maybe', '--session', 's1'])).code, 2);
  // telegram bridge: the card goes to the outbox; the client's bot writes the tap
  r = await fz(['approvals', 'send', '--channel', 'telegram', '--id', 'labor-rate-cap']);
  assert.equal(r.code, 0, r.err);
  const card = JSON.parse(fs.readFileSync(path.join(home, 'outbox.jsonl'), 'utf8').trim());
  fs.writeFileSync(path.join(home, 'sent.jsonl'), `${JSON.stringify({ nonce: card.nonce, message_id: 77 })}\n`);
  fs.writeFileSync(path.join(home, 'taps.jsonl'), `${JSON.stringify({ id: card.id, sha: card.sha, spoke: card.spoke, decision: 'approve', tapper_id: 1001, message_id: 76, nonce: card.nonce })}\n${JSON.stringify({ id: card.id, sha: card.sha, spoke: card.spoke, decision: 'approve', tapper_id: 1001, message_id: 77, nonce: card.nonce })}\n${JSON.stringify({ id: 'x', decision: 'approve', by: 'telegram' })}\n`);
  r = await fz(['approvals', 'pull', '--channel', 'telegram']);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^recorded: approve labor-rate-cap by Owner/m);
  assert.match(r.out, /^tap line 1 \(labor-rate-cap\): refused: the message id does not match the card this install sent$/m);
  r = await fz(['approvals', 'pull', '--channel', 'telegram']);
  assert.deepEqual([r.code, r.out.trim()], [0, 'no new decisions'], 'old refusals are not printed again');
  r = await fz(['approvals', 'verify']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^verified against a record off this box: 1$/m);
  assert.match(r.out, /^unverifiable: brake-squeal \(pane, approve by Owner, .*\): the pane channel has no record off this box to check$/m);
  assert.equal((await fz(['approvals', 'send', '--channel', 'fax'])).code, 2);
  r = await fz(['approvals', 'legacy', '--json']);
  assert.deepEqual(r.json.map((x) => [x.id, x.by]), [['x', 'telegram']], 'an unnamed tap is reported, never counted');
  assert.deepEqual(readLog(cfg(), opts()).map((x) => [x.id, x.channel]), [['brake-squeal', 'pane'], ['labor-rate-cap', 'telegram']]);
});

test('cli local: promote (dry run, apply without git: snapshot), rules (dry run, write), check', async () => {
  let r = await fz(['promote']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^would promote: brake-squeal -> 70-Tips\/brake-squeal\.md/m);
  assert.match(r.out, /^would promote: labor-rate-cap -> 10-Rules\/labor-rate-cap\.md/m);
  r = await fz(['promote', '--apply', '--json']);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.json.mode, 'snapshot');
  assert.equal(parseNote(read('10-Rules/labor-rate-cap.md')).fm.status, 'active');
  r = await fz(['rules', '--dry-run']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /would write: .*fewzhun-rules--labor-rate-cap\.md/);
  assert.equal(read('.claude/rules/fewzhun-rules--labor-rate-cap.md'), null);
  r = await fz(['rules']);
  assert.equal(r.code, 0, r.out);
  assert.match(read('.claude/rules/fewzhun-rules--labor-rate-cap.md'), /GENERATED by Fewzhun/);
  r = await fz(['check']);
  assert.equal(r.code, 3, 'no engine yet: needs setup');
  assert.match(r.out, /search engine: missing .*run node "[^"]+fewzhun\.mjs" engine install/);
  assert.match(r.out, /index: not built yet for tips, rules/);
  assert.match(r.out, /Jev shadow log: \d+\.\d\d MB/);
  assert.match(r.out, /approvals: 1 unnamed decision\(s\) that do not count/);
});

test('cli local: import (dry run, apply, undo), engine install (reused) + reindex, search, read', async () => {
  put('10-Rules/old/a.md', '---\ntitle: Old rule\n---\nAlways log the mileage.\n');
  let r = await fz(['import', '10-Rules/old', '--spoke', 'rules', '--policy', 'curated']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^adopt: 10-Rules\/old\/a\.md \| id old-rule \(new\) \| type rule \(folder\) \| status none -> draft \(queue\)/m);
  assert.match(r.out, /Nothing was changed\. Run again with --apply\./);
  assert.equal(read('10-Rules/old/a.md'), '---\ntitle: Old rule\n---\nAlways log the mileage.\n');
  assert.match(r.out, /^groups: In 1, Out \(by rule\) 0 \(0 to distill with draft --material\), Needs your call 0; flip before approving: /m);
  r = await fz(['import', '10-Rules/old', '--spoke', 'rules', '--policy', 'curated', '--out', '10-Rules/old/a.md']);
  assert.match(r.out, /^skip: 10-Rules\/old\/a\.md: left out by the owner \(was: a knowledge note\)$/m, 'one file flipped out');
  assert.match(r.out, /^groups: In 0, Out \(by rule\) 1 /m);
  assert.equal((await fz(['import', '10-Rules/old', '--spoke', 'rules', '--policy', 'log'])).code, 2);
  r = await fz(['import', '10-Rules/old', '--spoke', 'rules', '--policy', 'curated', '--apply', '--json']);
  assert.equal(r.code, 0, r.out);
  assert.equal(parseNote(read('10-Rules/old/a.md')).fm.status, 'draft');
  r = await fz(['import', '--undo', r.json.snapshot]);
  assert.equal(r.code, 0, r.out);
  assert.equal(read('10-Rules/old/a.md'), '---\ntitle: Old rule\n---\nAlways log the mileage.\n');
  r = await fz(['import', '10-Rules/old', '--spoke', 'rules', '--policy', 'curated', '--apply']);
  const undo = /^undo: node "(.+)" import --undo "([^"]+)"$/m.exec(r.out);
  assert.ok(undo, r.out);
  assert.equal(path.resolve(undo[1]), path.join(PLUGIN, 'cli', 'fewzhun.mjs'), 'the undo line is the full node command');
  assert.equal((await fz(['import', '--undo', undo[2]])).code, 0);
  assert.equal(read('10-Rules/old/a.md'), '---\ntitle: Old rule\n---\nAlways log the mileage.\n');
  // the fake engine where a local install puts the real one, with its pointer: install reuses it, no npm
  const c = cfg();
  const dst = path.join(engineDir(c, opts()), 'node_modules', 'obsidian-hybrid-search');
  fs.mkdirSync(path.join(dst, 'dist'), { recursive: true });
  fs.cpSync(path.dirname(path.dirname(FAKE_ENGINE)), path.join(dst, 'dist'), { recursive: true });
  fs.copyFileSync(path.join(PLUGIN, 'tests', 'fixtures', 'fake-engine', 'package.json'), path.join(dst, 'package.json'));
  fs.writeFileSync(path.join(engineDir(c, opts()), POINTER), JSON.stringify({ node: process.execPath, version: '0.12.7' }));
  r = await fz(['engine', 'install']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^already installed: obsidian-hybrid-search 0\.12\.7/);
  r = await fz(['engine', 'reindex']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^tips: 1 note\(s\) shown, 1 copied/m);
  r = await fz(['search', 'wear indicator']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^\[brake-squeal\] Brake squeal \(tips: 70-Tips\/brake-squeal\.md\)$/m);
  assert.equal(r.out.trimEnd().split('\n').pop(), 'Brain: 1 notes from tips', 'the spoke the note came from, not every spoke searched');
  r = await fz(['search', 'wear indicator', '--json']);
  assert.deepEqual(r.json.hits.map((h) => h.id), ['brake-squeal']);
  r = await fz(['search', 'squeaky stop noise', 'wear indicator', 'worn brake pads', '--json']);
  assert.deepEqual([r.code, r.json.hits.map((h) => h.id)], [0, ['brake-squeal']], 'the question and its rephrasings are searched together');
  r = await fz(['search', 'wear indicator', 'tips']);
  assert.equal(r.out.trimEnd().split('\n').pop(), 'Brain: 1 notes from tips', 'the 0.1.0 form: a second word naming spokes is the spoke list');
  assert.equal((await fz(['search', 'wear indicator', 'nothing', '-x'])).code, 2);
  assert.equal((await fz(['search', '--rerank'])).code, 2);
  r = await fz(['read', 'tips', '70-Tips/brake-squeal.md']);
  assert.equal(r.code, 0);
  assert.match(r.out, /Check the wear indicator first/);
  assert.equal((await fz(['read', 'tips', '70-Tips/rotor-runout.md'])).code, 1, 'a draft is not shown in a curated spoke');
});

test('cli local: search --brief prints one line per hit; --tags keeps the notes holding every term id; --run or FEWZHUN_RUN_ID appends the lookup to <work>/lookups/<run>.jsonl', async () => {
  let r = await fz(['search', 'wear indicator', '--brief', '--run', 'job-42']);
  assert.equal(r.code, 0, r.out + r.err);
  const lines = r.out.trimEnd().split('\n');
  assert.match(lines[0], /^brake-squeal \| Brake squeal \| L\d+ Check the wear indicator first on squealing brakes\.$/);
  assert.deepEqual(lines.slice(1), ['Brain: 1 notes from tips']);
  r = await fz(['search', 'wear indicator', '--tags', 'brakes', '--json'], { extra: { FEWZHUN_RUN_ID: 'job-42' } });
  assert.deepEqual([r.code, r.json.hits, r.json.no_hits], [4, [], true], 'the note has no tag brakes: exit 4, nothing found');
  assert.equal((await fz(['search', 'wear indicator', '--tags', 'Brakes!'])).code, 2);
  assert.equal((await fz(['search', 'wear indicator', '--run', '../escape'])).code, 2);
  assert.equal((await fz(['search', 'wear indicator'], { extra: { FEWZHUN_RUN_ID: 'a/b' } })).code, 2);
  const rows = fs.readFileSync(path.join(workDir(cfg(), opts()), 'lookups', 'job-42.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(rows.map(({ ts, ...x }) => x), [{ run: 'job-42', tags: [], query: 'wear indicator', ids: ['brake-squeal'] }, { run: 'job-42', tags: ['brakes'], query: 'wear indicator', ids: [] }]);
  assert.ok(rows.every((x) => /^\d{4}-\d\d-\d\dT/.test(x.ts)));
});

test('cli local: the search never waits on the Jev shadow (premortem F11): a slow Jev is cut off and only answered rows get the normal result; a lookup log that fails is exit 1 even with no hits (EGM S-S3)', async () => {
  const slow = http.createServer((req, res) => { req.resume(); setTimeout(() => { try { res.writeHead(200); res.end('{"answers":{}}'); } catch { /* closed */ } }, 9000); });
  await new Promise((ok) => slow.listen(0, '127.0.0.1', ok));
  try {
    const shadowRows = () => readShadow(shadowFile(cfg(), opts())).filter((x) => ['searchNeeded', 'searchSpoke'].includes(x.question));
    const before = shadowRows().length;
    const t0 = Date.now();
    let r = await fz(['search', 'wear indicator', '--brief'], { extra: { JEV_API_BASE: `http://127.0.0.1:${slow.address().port}` } });
    const took = Date.now() - t0;
    assert.equal(r.code, 0, r.out + r.err);
    assert.ok(took < 7500, `the search and the whole command end long before the slow Jev answers (${took} ms)`);
    const late = shadowRows().slice(before);
    assert.ok(late.length === 2 && late.every((x) => x.jev?.error && x.normal === null), 'cut off: logged as errors, never as answers, no normal result');
    // a Jev that answers in time: both rows get the search's normal result
    r = await fz(['search', 'wear indicator', '--brief'], { extra: { JEV_API_BASE: jevBase } });
    assert.equal(r.code, 0);
    const fast = shadowRows().slice(before + 2);
    assert.deepEqual(fast.map((x) => [x.question, !x.jev?.error, x.normal?.hits]), [['searchNeeded', true, 1], ['searchSpoke', true, 1]].filter(() => true).sort((a, b) => (a[0] < b[0] ? -1 : 1)).sort((a, b) => fast.findIndex((x) => x.question === a[0]) - fast.findIndex((x) => x.question === b[0])));
  } finally { await new Promise((ok) => slow.close(ok)); slow.closeAllConnections?.(); }
  fs.mkdirSync(path.join(workDir(cfg(), opts()), 'lookups', 'jammed.jsonl'), { recursive: true });
  const r = await fz(['search', 'no such words zzz', '--run', 'jammed']);
  assert.equal(r.code, 1, 'nothing found AND the lookup log failed: blocked, not 4');
  assert.match(r.out, /the lookup log could not be written/);
});

test('cli local: label inventory, run (estimate first; the model only with --yes), apply (a batch, then --apply), undo', async () => {
  fs.writeFileSync(path.join(ws, '.claude', 'revxl', 'fewzhun-terms.json'), JSON.stringify({ terms: [{ id: 'brakes', term: 'brake', aliases: ['brakes'] }] }));
  let r = await fz(['label', 'inventory', '--spoke', 'tips']);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /files in \d+ batches with the haiku model\. Estimated cost about \$/);
  const before = claudeLog().length;
  r = await fz(['label', 'run', '--spoke', 'tips']);
  assert.equal(r.code, 1);
  assert.match(r.out, /Nothing was run: add --yes once the owner agrees\./);
  assert.equal(claudeLog().length, before, 'no model call without --yes');
  r = await fz(['label', 'run', '--spoke', 'tips', '--yes']);
  assert.equal(r.code, 0, r.out + r.err);
  assert.ok(claudeLog().length > before);
  r = await fz(['label', 'apply', '--spoke', 'tips', '--json']);
  assert.equal(r.code, 0, r.out);
  assert.ok(r.json.items >= 1);
  const squeal = read('70-Tips/brake-squeal.md');
  assert.equal((await fz(['label', 'apply', '--batch', r.json.batch])).code, 2, 'the batch needs the owner\'s --apply');
  r = await fz(['label', 'apply', '--batch', r.json.batch, '--apply']);
  assert.equal(r.code, 0, r.out);
  assert.match(read('70-Tips/brake-squeal.md'), /\[brakes\]/);
  const snap = /undo: node "[^"]+fewzhun\.mjs" label undo "([^"]+)"/.exec(r.out)[1];
  r = await fz(['label', 'undo', snap]);
  assert.equal(r.code, 0, r.out);
  assert.equal(read('70-Tips/brake-squeal.md'), squeal);
  assert.equal((await fz(['label', 'inventory'])).code, 2);
});

test('cli local: jev status, ask (a shadow row with the normal result), export, decline', async () => {
  const extra = { JEV_API_BASE: jevBase };
  let r = await fz(['jev', 'status', '--json'], { extra });
  assert.deepEqual([r.code, r.json.status, r.json.lint, r.json.offer], [0, 'proxy', [], false]);
  r = await fz(['jev', 'ask', 'harvestWorth', '--normal', 'true', '--json'], { input: JSON.stringify({ text: 'Always torque wheel nuts twice.', speaker: 'person' }), extra });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual([r.json.jev.answer, r.json.acted], [true, false], 'shadow: answered, never acted');
  const rows = readShadow(shadowFile(cfg(), opts())).filter((x) => x.question === 'harvestWorth');
  assert.deepEqual(rows.map((x) => [x.id, x.normal]), [[r.json.id, true]]);
  assert.equal((await fz(['jev', 'ask', 'harvestWorth'], { input: 'nope', extra })).code, 2);
  const dir = path.join(home, 'tune');
  r = await fz(['jev', 'export', '--question', 'harvestWorth', '--dir', dir]);
  assert.equal(r.code, 0, r.out);
  assert.equal(fs.readFileSync(path.join(dir, 'harvest_worth.truth.jsonl'), 'utf8').trim().split('\n').length, 1);
  r = await fz(['jev', 'decline', '--yes'], { extra });
  assert.equal(r.code, 0);
  r = await fz(['jev', 'status', '--json'], { extra });
  assert.equal(r.json.status, 'declined');
  r = await fz(['jev', 'ask', 'harvestWorth', '--normal', 'false', '--json'], { input: JSON.stringify({ text: 'ok', speaker: 'person' }), extra });
  assert.deepEqual([r.code, r.json.id, r.json.jev], [0, null, null], 'declined: nothing is sent');
});

test('cli local: setup --init once (with an install_id); config set changes safe keys only, for anyone; config propose asks the exact question and the hook applies the answer; rules lists an active rule never approved as not in force (exit 1)', async () => {
  const dir = tmp('fz-cli-cfg-');
  const run = (args, extra = {}) => new Promise((resolve) => {
    const c = execFile(process.execPath, [CLI, ...args], { cwd: dir, env: { ...env, ...extra }, encoding: 'utf8', timeout: 60000, windowsHide: true }, (e, out, err) => {
      let json = null;
      try { json = JSON.parse(out); } catch { /* text */ }
      resolve({ code: e ? (typeof e.code === 'number' ? e.code : 99) : 0, out, err, json });
    });
    c.stdin.end('');
  });
  const claude = { CLAUDECODE: '1' };
  const file = path.join(dir, '.claude', 'revxl', 'fewzhun.json');
  try {
    const me = os.userInfo().username;
    let r = await run(['setup', '--init', '--approvals', JSON.stringify({ approvers: [{ channel: 'chat', id: me, name: 'Sam' }] })], claude);
    assert.equal(r.code, 0, r.err);
    const first = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.match(first.install_id, /^[0-9a-f]{16}$/, 'a new local config gets its own id');
    assert.deepEqual(first.approvals, { approvers: [{ channel: 'chat', id: me, name: 'Sam' }] });
    r = await run(['setup', '--init', '--approvals', '{"allow_any":true}'], claude);
    assert.equal(r.code, 1);
    assert.match(r.out, /a config already exists .* so setup --init writes nothing/);
    assert.equal((await run(['spoke', 'create', 'tips', '--folders', '70-Tips'], claude)).code, 0);
    r = await run(['config', 'set', 'spokes.tips.outputs', '[{"kind":"markdown","path":"rules.md"}]'], claude);
    assert.equal(r.code, 0, r.err);
    const before = fs.readFileSync(file, 'utf8');
    for (const who of [claude, {}]) {
      r = await run(['config', 'set', 'approvals.allow_any', 'true', '--json'], who);
      assert.equal(r.code, 1, 'refused from Claude and from a terminal alike: nobody types an owner setting');
      assert.equal(r.json.owner_only, true);
      assert.equal(r.json.command, undefined, 'no printed command to type');
    }
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'nothing changed');
    // propose: the exact question; a reworded answer applies nothing; the exact one applies it once
    r = await run(['config', 'propose', 'approvals.approvers', `[{\\"channel\\":\\"chat\\",\\"id\\":\\"${me}\\",\\"name\\":\\"Sam\\"},{\\"channel\\":\\"telegram\\",\\"id\\":\\"1001\\",\\"name\\":\\"Sam\\"}]`, '--json'], claude);
    assert.equal(r.code, 0, `${r.out}${r.err}`);
    assert.match(r.json.show, /^Fewzhun owner setting change cfg-[0-9a-f]{12}\ninstall: .*\nsetting: approvals\.approvers\nnew value: \[.*"1001".*\]\nold value: .*\nconfig file before the change: sha256 [0-9a-f]{64}\n$/, 'PowerShell\'s \\" taken as "');
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'a proposal changes nothing');
    const q = r.json.ask.questions[0].question;
    assert.match(q, /^Apply this owner setting change\? Who may approve here \(approvals\.approvers\): adds “Sam” \(telegram, 1001\) \(change cfg-[0-9a-f]{12}, version [0-9a-f]{12}\)\. \[fz:[A-Za-z0-9_-]+\]$/);
    const hook = (question) => execFileSync(process.execPath, [path.join(PLUGIN, 'hooks', 'approval-answer.mjs')], { cwd: dir, encoding: 'utf8', env: { ...env, ...claude },
      input: JSON.stringify({ session_id: 's', cwd: dir, hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', tool_input: r.json.ask, tool_response: { answers: { [question]: 'Approve' } } }) });
    assert.match(hook(q.replace('“Sam” (telegram', '“Pat” (telegram')), /not the exact one/);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.match(hook(q), /Fewzhun recorded: approve cfg-/);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).approvals.approvers[1].id, '1001', 'applied after the person\'s answer');
    assert.match(hook(q), /no open chat request/, 'an answer applies once');
    assert.equal((await run(['config', 'set', 'a', 'b', 'c'])).code, 2);
    assert.equal((await run(['config', 'set', 'archive', 'bin'])).code, 2);
    fs.mkdirSync(path.join(dir, '70-Tips'), { recursive: true });
    fs.writeFileSync(path.join(dir, '70-Tips', 'by-hand.md'), '---\nid: by-hand\ntype: rule\ntitle: By hand\nstatus: active\n---\nSet active by hand.\n');
    r = await run(['rules']);
    assert.equal(r.code, 1);
    assert.match(r.out, /^not in force: by-hand \(tips, 70-Tips\/by-hand\.md\): active but never approved - not in force$/m);
    assert.ok(!fs.readFileSync(path.join(dir, 'rules.md'), 'utf8').includes('Set active by hand'));
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('cli local: a fresh spoke create --init --approvals install can approve an owner-only setting (0.2.3 A2.c)', async () => {
  const dir = tmp('fz-cli-fresh-');
  const run = (args) => new Promise((resolve) => {
    const c = execFile(process.execPath, [CLI, ...args], { cwd: dir, env: { ...env, CLAUDECODE: '1' }, encoding: 'utf8', timeout: 60000, windowsHide: true }, (e, out, err) => {
      let json = null;
      try { json = JSON.parse(out); } catch { /* text */ }
      resolve({ code: e ? (typeof e.code === 'number' ? e.code : 99) : 0, out, err, json });
    });
    c.stdin.end('');
  });
  const file = path.join(dir, '.claude', 'revxl', 'fewzhun.json');
  try {
    let r = await run(['spoke', 'create', 'tips', '--folders', '70-Tips', '--init', '--approvals', JSON.stringify({ approvers: [{ channel: 'chat', id: USER, name: 'Sam' }] })]);
    assert.equal(r.code, 0, r.err);
    r = await run(['config', 'propose', 'approvals.allow_any', 'false', '--json']);
    assert.equal(r.code, 0, `${r.out}${r.err}`);
    const q = r.json.ask.questions[0].question;
    const out = execFileSync(process.execPath, [path.join(PLUGIN, 'hooks', 'approval-answer.mjs')], { cwd: dir, encoding: 'utf8', env: { ...env, CLAUDECODE: '1' },
      input: JSON.stringify({ session_id: 's', cwd: dir, hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', tool_input: r.json.ask, tool_response: { answers: { [q]: 'Approve' } } }) });
    assert.match(out, /Fewzhun recorded: approve cfg-/, 'the named approver\'s answer counts');
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).approvals.allow_any, false, 'the owner-only setting was applied');
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

// FEWZHUN-105 (0.2.4): a config written by 0.2.2 (spokes only: no approvals, no install_id) lets nobody approve.
test('cli local: an install upgraded from 0.2.2 with no approver is flagged by check and at session start, and the owner\'s one answer names the first approver (no other setting opens that way)', async () => {
  const dir = tmp('fz-cli-022-');
  const e = { ...env, CLAUDECODE: '1' };
  const run = (args) => new Promise((resolve) => {
    const c = execFile(process.execPath, [CLI, ...args], { cwd: dir, env: e, encoding: 'utf8', timeout: 60000, windowsHide: true }, (err, out, stderr) => {
      let json = null;
      try { json = JSON.parse(out); } catch { /* text */ }
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 99) : 0, out, err: stderr, json });
    });
    c.stdin.end('');
  });
  const file = path.join(dir, '.claude', 'revxl', 'fewzhun.json');
  const start = () => { const out = execFileSync(process.execPath, [path.join(PLUGIN, 'hooks', 'brain-context.mjs')], { cwd: dir, encoding: 'utf8', env: e, input: JSON.stringify({ hook_event_name: 'SessionStart', cwd: dir }) }); return JSON.parse(out).hookSpecificOutput.additionalContext; };
  const answer = (r) => execFileSync(process.execPath, [path.join(PLUGIN, 'hooks', 'approval-answer.mjs')], { cwd: dir, encoding: 'utf8', env: e,
    input: JSON.stringify({ session_id: 's', cwd: dir, hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', tool_input: r.json.ask, tool_response: { answers: { [r.json.ask.questions[0].question]: 'Approve' } } }) });
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ spokes: { tips: { folders: ['70-Tips'] } } }));
    let r = await run(['check', '--json']);
    assert.equal(r.code, 3, 'the engine is missing too; the worst code wins');
    const line = r.json.lines.find((l) => /nobody may approve/.test(l));
    assert.match(line, /^approvals: nobody may approve here yet: .*set up before 0\.2\.3.*config propose approvals\.approvers/);
    assert.match(line, /then node "[^"\\]+\/cli\/fewzhun\.mjs" config propose approvals\.approvers/, 'premortem fix 13: the command is named the way a local install can run it (fewzhun is not on PATH there)');
    // session start: Claude is told to ask the owner once, with the one command (this computer's user filled in)
    const first = start();
    assert.match(first, /nobody who may approve/);
    assert.match(first, /Ask the owner once/);
    const cmd = /node "[^"]+fewzhun\.mjs" config propose approvals\.approvers '(\[.*?\])'/.exec(first);
    assert.deepEqual(JSON.parse(cmd[1]), [{ channel: 'chat', id: USER, name: 'THEIR NAME' }]);
    // no other owner setting opens without an approver
    r = await run(['config', 'propose', 'approvals.allow_any', 'true', '--json']);
    assert.match(answer(r), /did not record an answer: chat user .* is not an approver/);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).approvals, undefined);
    assert.match(start(), /Ask the owner once/, 'another setting\'s card is not the ask');
    r = await run(['config', 'propose', 'approvals.approvers', JSON.stringify([{ channel: 'chat', id: USER, name: 'Sam' }]), '--json']);
    assert.equal(r.code, 0, `${r.out}${r.err}`);
    const later = start();
    assert.ok(!/Ask the owner once/.test(later) && /nobody may approve notes here yet/.test(later), 'asked once; after that a short warning');
    assert.match(later, new RegExp(`approvals send --channel chat --id ${r.json.change} `), 'the card that waits is asked again, never a second one (cold reader 12.22.26)');
    assert.ok(!/config propose/.test(later));
    r = await run(['approvals', 'send', '--channel', 'chat', '--id', r.json.change, '--json']);
    r.json = r.json[0];
    assert.match(answer(r), /Fewzhun recorded: approve cfg-[0-9a-f]+ .*\bSam\b/, 'recorded under the name the card gives');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).approvals.approvers, [{ channel: 'chat', id: USER, name: 'Sam' }]);
    assert.ok(!/may approve/.test(start()), 'fixed: session start says nothing more about it');
    assert.ok(!(await run(['check', '--json'])).json.lines.some((l) => /nobody may approve/.test(l)));
    // with an approver named, the list changes only by that approver's answer, as before
    r = await run(['config', 'propose', 'approvals.allow_any', 'false', '--json']);
    assert.match(answer(r), /Fewzhun recorded: approve cfg-/);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});

test('cli local: a config from before install_id gets one on the first run, and its approvals move with it (nothing lost); a second run changes nothing', () => {
  const w = tmp('fz-mig-ws-'); const d = tmp('fz-mig-data-');
  try {
    const e = { ...env, LOCALAPPDATA: d, XDG_DATA_HOME: d };
    const file = path.join(w, '.claude', 'revxl', 'fewzhun.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ spokes: { tips: { folders: ['70-Tips'] } } }, null, 2)}\n`);
    const old = approvalPaths(loadConfig({ dir: w, env: e }), { env: e });
    fs.mkdirSync(old.dir, { recursive: true });
    fs.writeFileSync(old.log, '{"v":1,"id":"kept-row"}\n');
    const run = () => execFileSync(process.execPath, [CLI, 'approvals', 'legacy'], { cwd: w, env: e, encoding: 'utf8' });
    run();
    const after = loadConfig({ dir: w, env: e });
    assert.match(after.install_id, /^[0-9a-f]{16}$/);
    const now = approvalPaths(after, { env: e });
    assert.notEqual(now.log, old.log);
    assert.equal(fs.readFileSync(now.log, 'utf8'), '{"v":1,"id":"kept-row"}\n', 'the approvals moved with the workspace');
    assert.ok(!fs.existsSync(old.dir), 'the old path-keyed folder is gone');
    run();
    assert.equal(loadConfig({ dir: w, env: e }).install_id, after.install_id, 'a second run keeps the id');
  } finally { fs.rmSync(w, { recursive: true, force: true }); fs.rmSync(d, { recursive: true, force: true }); }
});
