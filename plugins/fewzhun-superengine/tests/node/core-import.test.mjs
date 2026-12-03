// core/importer.mjs: dry run by default (a per-file report, nothing changed); apply stamps an explicit
// status and id on every adopted note, maps foreign fields, queues curated notes for approval unless
// vouched (then active, on one list a person approves; then recorded as import:vouched with the voucher's name), dedups by id, skips private,
// cloud-only and generated notes, and keeps an undo snapshot. A JSON rule registry becomes rule notes
// that the rules generator turns back into the same registry. Jev runs in shadow per note.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { approvalsInstall, tgRecord } from './helpers.mjs';
import { importBrain, readRegistry, undoImport } from '../../core/importer.mjs';
import { noteSha, pending, readLog, record } from '../../core/approvals.mjs';
import { parseNote } from '../../core/notes.mjs';
import { generateRules } from '../../core/rules.mjs';
import { promote } from '../../core/promote.mjs';
import { readShadow, shadowFile } from '../../core/decide.mjs';
import * as chat from '../../adapters/chat.mjs';

const TODAY = '2026-12-01';
const TERMS = [{ id: 'brakes', term: 'brake', aliases: ['brakes'] }];
// A brain as a client keeps it: its own layout, foreign fields, some ids, some not.
const BRAIN = {
  'brain/rules/labor.md': '---\nid: labor-cap\ntitle: Labor rate cap\nstatus: active\ntopic: brakes\n---\nQuote labor at or under the posted rate.\n',
  'brain/rules/deposit.md': '---\ntitle: Deposits\nenforce: false\n---\nLarge jobs pay half up front.\n',
  'brain/tips/pads.md': '# Brake pads\n\nReplace pads in pairs.\n',
  'brain/tips/oldname.md': '---\nid: Old Name\ntitle: Rotor check\ntype: howto\ntopic: rotors\n---\nMeasure rotor thickness.\n',
  'brain/tips/copy.md': '---\nid: labor-cap\ntitle: Labor copy\nstatus: active\n---\nA second copy.\n',
  'brain/tips/risky.md': '---\ntitle: Cache reset\n---\nRun `sudo rm -rf /tmp/cache` first.\nWhy does it stick?\n',
  'brain/private/owner.md': '---\ntitle: Owner notes\n---\nMargins.\n',
  'brain/tips/flagged.md': '---\ntitle: Customer list\npii: true\n---\nNames.\n',
  'brain/tips/cloud.md': '---\ntitle: Cloud only\n---\nNot here.\n',
};

// The person approves the one vouched list in the chat's question box (what the hook records).
function approveVouch(s, res) {
  const [a] = chat.send([res.vouch], s.cfg, s.opts);
  return chat.fromHook(s.cfg, { tool_name: 'AskUserQuestion', tool_response: { answers: { [a.ask.questions[0].question]: 'Approve' } } }, { ...s.opts, user: 'owner' })[0];
}

function setup({ policy = 'curated', outputs } = {}) {
  const s = approvalsInstall({ approvers: [{ channel: 'telegram', id: '1001', name: 'Owner' }, { channel: 'chat', id: 'owner', name: 'Owner' }] }, { spokes: { shop: { folders: ['brain'], policy, ...(outputs ? { outputs } : {}) } } });
  for (const [rel, text] of Object.entries(BRAIN)) s.put(rel, text);
  s.read = (rel) => { try { return fs.readFileSync(path.join(s.ws, rel), 'utf8'); } catch { return null; } };
  s.snapshot = () => Object.fromEntries(Object.keys(BRAIN).map((r) => [r, s.read(r)]));
  s.imp = (o = {}) => importBrain(s.cfg, { paths: ['brain'], spoke: 'shop', policy, terms: TERMS, today: TODAY,
    cloudOnly: (vault, rels) => rels.filter((r) => r.endsWith('cloud.md')), ...s.opts, ...o });
  return s;
}
const by = (res) => Object.fromEntries(res.report.map((r) => [r.path, r]));

test('import dry run: a per-file report (kept or new id, type guess, status to be set, dedup, scan hits, skips) and nothing changes', async () => {
  const s = setup();
  try {
    const before = s.snapshot();
    const res = await s.imp();
    assert.equal(res.mode, 'dry run');
    const r = by(res);
    assert.deepEqual([r['brain/rules/labor.md'].id, r['brain/rules/labor.md'].id_kept, r['brain/rules/labor.md'].type, r['brain/rules/labor.md'].type_from, r['brain/rules/labor.md'].status, r['brain/rules/labor.md'].approval],
      ['labor-cap', true, 'rule', 'folder', 'draft', 'queue'], 'an active note in a curated spoke goes to the approval queue');
    assert.deepEqual([r['brain/tips/pads.md'].id, r['brain/tips/pads.md'].id_kept, r['brain/tips/pads.md'].type], ['brake-pads', false, 'tip'], 'a new id from the first heading');
    assert.deepEqual([r['brain/tips/oldname.md'].id, r['brain/tips/oldname.md'].mapped.id, r['brain/tips/oldname.md'].mapped.type], ['rotor-check', 'Old Name -> aliases', 'howto -> tip (kept as original_type)']);
    assert.deepEqual(r['brain/tips/oldname.md'].tag_candidates, ['rotors'], 'a topic that is not a term is only a candidate');
    assert.equal(r['brain/rules/labor.md'].mapped.topic, 'tags');
    assert.equal(r['brain/rules/deposit.md'].approval, 'queue (enforce: false)');
    assert.match(r['brain/tips/copy.md'].reason, /^dedup: id labor-cap is already used by brain\/rules\/labor\.md/);
    assert.match(r['brain/tips/risky.md'].scan.join(' '), /command/);
    assert.match(r['brain/tips/risky.md'].would_block_at_promote.join(' '), /body:2: question copied into note/, 'the note check that promote runs is reported up front');
    assert.match(r['brain/private/owner.md'].reason, /^private/);
    assert.match(r['brain/tips/flagged.md'].reason, /^private/);
    assert.match(r['brain/tips/cloud.md'].reason, /^cloud-only/);
    assert.deepEqual(s.snapshot(), before, 'a dry run changes nothing');
    assert.equal(readLog(s.cfg, s.opts).length, 0);
  } finally { s.done(); }
});

test('import apply: explicit status and id on every adopted note, foreign fields mapped, curated notes queued unless vouched (named, logged as import:vouched); undo puts back the exact bytes', async () => {
  const s = setup();
  try {
    const before = s.snapshot();
    const vouched = path.join(s.home, 'vouched.txt');
    fs.writeFileSync(vouched, '# answered before Fewzhun\nlabor-cap\ndeposits\n');
    assert.match((await s.imp({ apply: true, vouched })).refused, /--vouched needs --vouched-by/);
    const res = await s.imp({ apply: true, vouched, vouchedBy: 'Sam' });
    assert.equal(res.ok, true, JSON.stringify(res));
    const fm = (rel) => parseNote(s.read(rel)).fm;
    assert.deepEqual([fm('brain/rules/labor.md').status, fm('brain/rules/labor.md').tags], ['active', ['brakes']], 'vouched: active, topic -> tags');
    assert.equal(fm('brain/rules/deposit.md').status, 'draft', 'enforce: false needs an approval even when vouched');
    assert.deepEqual([fm('brain/tips/pads.md').id, fm('brain/tips/pads.md').status, fm('brain/tips/pads.md').type], ['brake-pads', 'draft', 'tip']);
    assert.deepEqual(fm('brain/tips/pads.md').sources, ['import:brake-pads@2026-12-01'], 'queued notes get the fields promote checks');
    assert.deepEqual([fm('brain/tips/oldname.md').id, fm('brain/tips/oldname.md').aliases, fm('brain/tips/oldname.md').original_type], ['rotor-check', ['Old Name'], 'howto']);
    for (const rel of ['brain/tips/copy.md', 'brain/private/owner.md', 'brain/tips/flagged.md', 'brain/tips/cloud.md']) assert.equal(s.read(rel), before[rel], `${rel} untouched`);
    assert.deepEqual([readLog(s.cfg, s.opts).length, res.vouch.notes.map((n) => n.id)], [0, ['labor-cap']], 'nothing counts until a person approves the one vouched list');
    assert.equal(approveVouch(s, res).ok, true);
    const rows = readLog(s.cfg, s.opts);
    assert.deepEqual(rows.map((x) => [x.id, x.channel, x.approver_id, x.approver_name, x.sha === noteSha(s.read('brain/rules/labor.md'))]), [['labor-cap', 'import:vouched', 'import:vouched', 'Sam', true]]);
    assert.ok(rows[0].receipt.sha256);
    assert.deepEqual(pending(s.cfg, s.opts).map((d) => d.id).sort(), ['brake-pads', 'cache-reset', 'deposits', 'rotor-check'], 'queued notes wait for approval');
    // a rerun changes nothing and records nothing twice
    const again = await s.imp({ apply: true, vouched, vouchedBy: 'Sam' });
    assert.equal(again.counts.adopt, 0, JSON.stringify(again.report.filter((x) => x.action === 'adopt')));
    assert.equal(readLog(s.cfg, s.opts).length, 1);
    assert.equal(again.snapshot, null);
    // undo
    s.put('brain/tips/pads.md', `${s.read('brain/tips/pads.md')}edited\n`);
    assert.throws(() => undoImport(res.snapshot), /changed after the promote, so nothing was restored: brain\/tips\/pads\.md/);
    undoImport(res.snapshot, { force: true });
    assert.deepEqual(s.snapshot(), before, 'every byte is back');
  } finally { s.done(); }
});

test('import into a log spoke: notes become active (draft, conflict and superseded keep theirs); a queued imported note promotes in place after its approval', async () => {
  const s = setup({ policy: 'log' });
  try {
    s.put('brain/tips/wip.md', '---\ntitle: Work in progress\nstatus: draft\n---\nNot done.\n');
    s.put('brain/tips/gone.md', '---\ntitle: Old way\nstatus: superseded\n---\nOld.\n');
    const res = await s.imp({ apply: true });
    const fm = (rel) => parseNote(s.read(rel)).fm;
    assert.deepEqual(['brain/tips/pads.md', 'brain/tips/wip.md', 'brain/tips/gone.md', 'brain/rules/deposit.md'].map((r) => fm(r).status), ['active', 'draft', 'superseded', 'draft']);
    assert.equal(by(res)['brain/tips/pads.md'].approval, 'not needed (log spoke)');
  } finally { s.done(); }
  const c = setup();
  try {
    await c.imp({ apply: true });
    const text = c.read('brain/tips/pads.md');
    assert.equal(tgRecord(c.cfg, { id: 'brake-pads', sha: noteSha(text), spoke: 'shop', decision: 'approve', channel: 'telegram', approver_id: '1001', receipt: { message_id: 1 } }, c.opts).ok, true);
    const p = promote(c.cfg, { apply: true, today: TODAY, ...c.opts });
    assert.deepEqual(p.report.filter((x) => x.kind === 'promoted').map((x) => [x.id, x.path]), [['brake-pads', 'brain/tips/pads.md']], 'its type folder (70-Tips) is outside the spoke, so it stays where it is');
    assert.equal(parseNote(c.read('brain/tips/pads.md')).fm.status, 'active');
  } finally { c.done(); }
});

test('import registry round trip: a JSON rule registry -> rule notes (every field in frontmatter) -> the rules generator rebuilds the same keys and fields; notes generated from it are skipped', async () => {
  const registry = {
    R1: { rule_id: 'R1', title: 'Labor rate cap', scope: 'estimate', assertion: { value: 120, unit: 'per_hour', comparator: '<=', expression: 'labor_rate <= 120' }, requires: [], verbatim_quote: '"Labor never goes over the posted rate."', code_checkable: true, flag_for_human: false },
    R2a: { rule_id: 'R2a', title: 'Deposit under the limit', scope: 'deposit', assertion: { value: 500, comparator: '<', branches: { R2a: 'no deposit', R2b: 'half up front' } }, requires: ['R1'], code_checkable: true, note: 'multi\nline "quoted" [text]' },
    R2b: { rule_id: 'R2b', title: 'Deposit at or over the limit', scope: 'deposit', assertion: { value: 500, comparator: '>=' }, requires: ['R1'], flag_for_human: true, enabled: 'true', empty: '' },
  };
  const s = setup();
  try {
    const file = path.join(s.ws, 'config', 'rules-registry.json');
    s.put('config/rules-registry.json', `${JSON.stringify(registry, null, 2)}\n`);
    s.put('brain/rules/r1-generated.md', '---\ntitle: R1 Labor rate cap\nstatus: active\n---\nGENERATED from config/rules-registry.json, do not hand-edit.\n');
    const vouched = path.join(s.home, 'v.json');
    fs.writeFileSync(vouched, JSON.stringify(['R1', 'R2a', 'R2b']));
    const res = await s.imp({ paths: ['brain', file], apply: true, vouched, vouchedBy: 'Sam' });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.match(by(res)['brain/rules/r1-generated.md'].reason, /generated from a registry/);
    const created = res.report.filter((x) => x.action === 'create');
    assert.deepEqual(created.map((x) => [x.id, x.file, x.status, x.approval]), [['r1', 'brain/r1.md', 'active', 'vouched'], ['r2a', 'brain/r2a.md', 'active', 'vouched'], ['r2b', 'brain/r2b.md', 'active', 'vouched']]);
    assert.deepEqual(res.suggested_outputs, [{ kind: 'json', path: 'config/rules-registry.json', key: 'rule_id', fields: ['title', 'scope', 'assertion', 'requires', 'verbatim_quote', 'code_checkable', 'flag_for_human', 'note', 'enabled', 'empty'], header: 'none' }]);
    assert.equal(approveVouch(s, res).ok, true, 'the person approves the vouched list');
    // the notes are now the source: the generator rebuilds the registry (to a new path, to compare)
    s.cfg.spokes.shop.outputs = [{ ...res.suggested_outputs[0], path: 'config/rebuilt.json' }];
    const gen = generateRules(s.cfg, s.opts);
    assert.equal(gen.ok, true, JSON.stringify(gen));
    assert.deepEqual(JSON.parse(s.read('config/rebuilt.json')), registry, 'the same keys and fields, value for value');
    // importing the registry again adds nothing
    const again = await s.imp({ paths: [file], apply: true, vouched, vouchedBy: 'Sam' });
    assert.deepEqual(again.report.map((x) => x.reason), ['already imported: a note in spoke shop has rule_id: R1', 'already imported: a note in spoke shop has rule_id: R2a', 'already imported: a note in spoke shop has rule_id: R2b']);
    // array form and refusals
    assert.deepEqual(readRegistry(path.join(s.ws, 'config', 'rules-registry.json')).map((e) => e.key), ['R1', 'R2a', 'R2b']);
    s.put('config/list.json', JSON.stringify([{ id: 'R9', title: 'Nine', count: 3 }]));
    assert.deepEqual(readRegistry(path.join(s.ws, 'config', 'list.json')), [{ key: 'R9', fields: { title: 'Nine', count: 3 } }]);
    const list = await s.imp({ paths: [path.join(s.ws, 'config', 'list.json')] });
    assert.deepEqual(list.report[0].lossy, ['count (a number comes back as text)']);
    s.put('config/bad.json', JSON.stringify({ R7: { status: 'live' } }));
    assert.match((await s.imp({ paths: [path.join(s.ws, 'config', 'bad.json')] })).report[0].reason, /field\(s\) status collide with Fewzhun's own fields/);
    s.put('config/other.json', '{"name": "x"}');
    assert.match((await s.imp({ paths: [path.join(s.ws, 'config', 'other.json')] })).refused, /not a rule registry/);
  } finally { s.done(); }
});

test('import refusals and Jev in shadow: a folder outside the spoke, a policy that does not match; draftType only for a note whose type is the default guess, never draftSpoke (the spoke is the flag)', async () => {
  const s = setup();
  try {
    s.put('elsewhere/x.md', 'x\n');
    assert.match((await s.imp({ paths: ['elsewhere'] })).refused, /is not inside spoke shop's folders/);
    assert.match((await s.imp({ policy: 'log' })).refused, /spoke shop is a curated spoke, not log/);
    assert.match((await s.imp({ spoke: 'nope' })).refused, /no spoke called "nope"/);
    // a note with no type field in a folder that names no type: its type is only the default guess
    s.put('brain/misc/loose.md', '---\ntitle: Loose end\n---\nCheck the spare tyre monthly.\n');
    // Jev on (a key and a fake transport): one draftType row for the guessed note, with the normal answer;
    // the notes whose type came from their field or folder send nothing
    fs.mkdirSync(path.join(s.home, '.config', 'openrouter'), { recursive: true });
    fs.writeFileSync(path.join(s.home, '.config', 'openrouter', 'api_key'), 'sk-or-v1-test0000\n');
    const sent = [];
    const transport = async (url, key, body) => { sent.push([Object.keys(body.questions)[0], body.state.title]); return { status: 200, json: { answers: { draft_type: { choice: 'tip', confidence: 0.9 } } } }; };
    const res = await s.imp({ apply: true, jev: { transport } });
    assert.deepEqual(res.report.filter((x) => x.action === 'adopt' && x.type_from === 'default').map((x) => x.path), ['brain/misc/loose.md']);
    assert.ok(res.report.filter((x) => x.action === 'adopt').length > 3, 'the other adopted notes had a fixed type');
    assert.deepEqual(sent, [['draft_type', 'Loose end']]);
    const rows = readShadow(shadowFile(s.cfg, s.opts));
    assert.deepEqual(rows.map((r) => [r.question, r.normal]), [['draftType', 'note']]);
    assert.equal(parseNote(s.read('brain/misc/loose.md')).fm.type, 'note', 'shadow: the importer\'s own answer is what was written');
  } finally { s.done(); }
});

test("server import: notes are adopted in the agent's clone (harvest.promote.repo, the tree promote reads), never in the read-only <root>/vault copy", async () => {
  const { checkConfig } = await import('../../core/config.mjs');
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-srv-import-'));
  try {
    const root = path.join(dir, 'root'); const clone = path.join(dir, 'clone');
    const put = (base, rel, text) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
    for (const base of [path.join(root, 'vault'), clone]) put(base, 'brain/pads.md', '# Brake pads\n\nReplace pads in pairs.\n');
    const cfgOf = (harvest) => checkConfig({ root, code_root: path.join(dir, 'code'), tokens_dir: path.join(dir, 'tokens'), bind: '127.0.0.1', spokes: { shop: { folders: ['brain'], policy: 'curated' } },
      readers: { bot: { spokes: ['shop'] } }, ...(harvest ? { harvest } : {}) }, { file: path.join(dir, 'brain.json'), checkClaudeBin: false });
    const run = (cfg, p, more = {}) => importBrain(cfg, { paths: [p], spoke: 'shop', policy: 'curated', today: TODAY, apply: true, ...more });
    const r0 = await run(cfgOf(null), path.join(root, 'vault', 'brain'));
    assert.match(r0.refused, /read-only copy of the vault; import into the agent's own clone/);
    const r = await run(cfgOf({ promote: { repo: clone } }), path.join(clone, 'brain'));
    assert.equal(r.ok, true, r.refused);
    assert.match(fs.readFileSync(path.join(clone, 'brain', 'pads.md'), 'utf8'), /^status: draft$/m, 'the clone got the import');
    assert.equal(fs.readFileSync(path.join(root, 'vault', 'brain', 'pads.md'), 'utf8'), '# Brake pads\n\nReplace pads in pairs.\n', 'the read-only copy is untouched');
    assert.equal(pending(cfgOf({ promote: { repo: clone } }), { staging: null }).map((d) => d.id).join(), r.report.find((x) => x.path === 'brain/pads.md').id, 'pending reads the same tree');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
