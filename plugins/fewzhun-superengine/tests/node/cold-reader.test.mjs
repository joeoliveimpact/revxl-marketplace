// 0.2.5 cold reader pass of 12.25.26: what someone who built none of it ran into. M = must fix, S = should fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PLUGIN, cliWs } from './helpers.mjs';
import { checkNote, contactsIn } from '../../core/schema.mjs';
import { TAG_RX } from '../../adapters/chat.mjs';
import { guardDecide } from '../../hooks/guard.mjs';
import { newKeyPair } from '../../signer/sign.mjs';

const read = (...p) => fs.readFileSync(path.join(PLUGIN, ...p), 'utf8').replace(/\r\n/g, '\n');
const USER = os.userInfo().username;
const OWNER = { channel: 'chat', id: USER, name: 'Dana Reyes' };
const NOT_MAC = process.platform === 'darwin' ? 'bash 3 on macOS' : false;
const note = (body) => `---\nid: a-note\ntype: tip\ntitle: A note\nstatus: draft\nsot_policy: strict\nsource_date: 2026-12-01\ntags: []\naliases: []\napplies_to: all-agents\nsources: ["file:x@2026-12-01"]\nlast_verified: 2026-12-01\nconfidence: medium\n---\n${body}\n`;
const draft = (s, title, body, more = []) => s.cli(['draft', '--spoke', 'tips', '--type', 'tip', '--title', title, '--source', 'manual:x@2026-12-01', ...more], body);
const send = (s, id) => s.cli(['approvals', 'send', '--channel', 'chat', '--id', id, '--json']).json[0];

test('M1: the installer makes the folders of the sync settings and the deploy key when they are missing, and never touches one that is there', { skip: NOT_MAC }, () => {
  const sh = read('cli', 'install.sh');
  const block = sh.split('# Folders of the sync settings and the deploy key')[1]?.split('\n').slice(1).join('\n').split('# End of those folders.')[0];
  assert.ok(block, 'the installer has the step');
  assert.ok(sh.indexOf('# End of those folders.') < sh.indexOf('# Sync git config (rewritten on every install).'), 'before anything is written there');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-inst-')); const p = (x) => path.join(tmp, x).replaceAll('\\', '/');
  try {
    fs.mkdirSync(p('there'));
    const run = (git, key) => spawnSync('bash', ['-c', `set -eu\nSYNC_GITCONFIG='${git}'\nDEPLOY_KEY='${key}'\nact() { echo "$1"; eval "$1"; }\ninstall() { for d in "$@"; do :; done; mkdir -p "$d"; }\n${block}`], { encoding: 'utf8' });
    const r = run(p('new box/sync.gitconfig'), p('there/deploy_key'));
    assert.equal(r.status, 0, r.stderr); assert.ok(fs.existsSync(p('new box')));
    assert.match(r.stdout, /-o root -g fbx -m 0750/); assert.doesNotMatch(r.stdout, /there/, 'an existing folder keeps its rights');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('M2: the done-test command in the server check is one the guard lets through', async () => {
  const cmd = /^`(sudo -n .*done-test\.sh)`$/m.exec(read('references', 'server-check.md'))?.[1];
  assert.ok(cmd, 'the command is there'); assert.doesNotMatch(cmd, /\benv\b|=/);
  const s = cliWs({ approvers: [OWNER] });
  try { assert.equal(await guardDecide({ tool_name: 'Bash', tool_input: { command: cmd.replace('<code_root>', '/opt/fewzhun-box-app') }, cwd: s.ws }, { env: s.env, serverFiles: [] }), null); } finally { s.done(); }
});

test('M3: a reference guide is checked for more forms of an address and for seven-digit phone numbers; other spokes are not', () => {
  for (const a of ['14 Maple Circle', '14 Maple Parkway', '120 Highway 61', '1402 N Main Street', '14B Hill Road', '9 Fern Close', '22 Hill Crescent', '14 maple street', '221 5th Avenue', '14 Maple St']) {
    const bad = checkNote(note(`The job was at ${a} last week.`), 'a-note', { personal: true });
    assert.equal(bad.filter((x) => /street address/.test(x)).length, 1, `${a}: ${bad}`);
  }
  for (const t of ['Owner is on 555-0142.', 'Call Dana 555-2368 first.', 'Phone: 555 2368']) assert.match(checkNote(note(t), 'a-note', { personal: true }).join(), /phone/, t);
  for (const t of ['A 2 lane road.', 'Within 5 business days close the ticket.', 'It is 20 minutes drive.', 'Turn the 3 way valve.', 'See page 12 The Close.', 'Budget 300-1200 dollars.', 'Use part no. 555-0142.', 'It takes 5 days on the road.', 'Set 100-1500 psi.', 'Keep 2024-2025 receipts.']) assert.deepEqual(checkNote(note(t), 'a-note', { personal: true }), [], t);
  assert.deepEqual(checkNote(note('The job was at 14 Maple Circle. Owner is on 555-0142.'), 'a-note', {}), [], 'any other spoke: as before');
  assert.equal(contactsIn(note('Nothing here.')).length, 0);
});

test('M3: a job log brought into a running-log reference guide waits for the owner when it holds an address; the texts and the card say the check knows common forms only', () => {
  const s = cliWs({ approvers: [OWNER] });
  try {
    s.put('log/Boiler visit.md', '# Boiler visit notes\n\nThe boiler with the leaking valve was at 14 Maple Circle. Valve swapped, 95 dollars.\n');
    assert.equal(s.cli(['spoke', 'create', 'ref-log', '--folders', 'log', '--policy', 'log', '--description', 'Running job log for outside readers', '--use', 'reference']).code, 0);
    const r = s.cli(['import', 'log', '--spoke', 'ref-log', '--policy', 'log', '--people', 'none', '--apply']);
    assert.match(r.out, /status none -> draft \(queue \(personal information, in a reference guide\)\)/);
    assert.equal(s.cli(['spoke', 'create', 'guide', '--folders', 'guide', '--policy', 'curated', '--description', 'How-to notes for customers', '--use', 'reference']).code, 0);
    assert.equal(s.cli(['draft', '--spoke', 'guide', '--type', 'tip', '--title', 'Bleed a radiator', '--source', 'manual:x@2026-12-01', '--people', 'none'], 'Open the valve a quarter turn.').code, 0);
    assert.match(s.cli(['draft', '--build', '--spoke', 'guide']).out, /knows the common forms only/);
  } finally { s.done(); }
  for (const t of [read('references', 'build-and-content.md'), read('config', 'CONFIG.md')]) { assert.match(t, /common forms/); assert.doesNotMatch(t, /card numbers,? (?:and )?street addresses (?:are blocked|, and the threat scan)/); }
});

test('M4: the question about one note holds the note itself, so it can\'t be answered unseen; a long one is cut and says so; private text and a false tag stay out', () => {
  const s = cliWs({ approvers: [OWNER] });
  try {
    draft(s, 'Spare O-rings', 'Keep spare "O-rings" in the blue box.\nSee [fz:aaaaaaaaaaaa] <private>code 4471</private> too.');
    const a = send(s, 'spare-o-rings'); const q = a.ask.questions[0];
    assert.match(q.question, /^Approve this exact version of the note: Spare O-rings \(spoke tips, id spare-o-rings, version [0-9a-f]{12}\)\? It says: Keep spare 'O-rings' in the blue box\. \/ See /);
    assert.doesNotMatch(q.question, /["\n]|4471/); assert.equal(TAG_RX.exec(q.question)[1], a.nonce); assert.equal(q.question.match(/\[fz:/g).length, 1, 'the only tag is the real one');
    assert.equal(q.options[0].description, 'Approve this version'); assert.doesNotMatch(JSON.stringify(q), /shown above/);
    assert.match(s.answer(a.ask), /Fewzhun recorded: approve spare-o-rings/);
    draft(s, 'Long one', `First words. ${'More words here. '.repeat(120)}Last words.`);
    const b = send(s, 'long-one').ask.questions[0].question;
    assert.ok(b.length < 1900, `${b.length}`); assert.match(b, /First words\./); assert.doesNotMatch(b, /Last words/); assert.match(b, /cut here\. If you have not seen the rest above, type 'show me' instead of answering\)/);
    assert.match(s.answer({ questions: [send(s, 'long-one').ask.questions[0]] }, 'show me'), /did not record an answer: the answer "show me" is neither Approve nor Reject/); assert.match(s.cli(['approvals', 'pending']).out, /long-one/);
    draft(s, 'Newer', 'Use the red box.', ['--supersedes', 'spare-o-rings']);
  } finally { s.done(); }
  assert.match(read('skills', 'fewzhun-approve', 'SKILL.md'), /Never ask without showing it first/);
});

test('M5: taking back a move-in puts the note on the list again, and promote prints the whole undo command', () => {
  const s = cliWs({ approvers: [OWNER] });
  try {
    draft(s, 'Spare O-rings', 'Keep spare O-rings in the blue box.');
    s.answer(send(s, 'spare-o-rings').ask);
    const p = s.cli(['promote', '--apply']); const undo = /^undo: node "[^"]+fewzhun\.mjs" import --undo "([^"]+)"$/m.exec(p.out);
    assert.ok(undo, p.out);
    const u = s.cli(['import', '--undo', undo[1].replaceAll('\\', '/')]);
    assert.equal(u.code, 0, u.out); assert.match(u.out, /1 note\(s\) are approved and can be moved in again/);
    assert.match(s.cli(['approvals', 'pending']).out, /1 note\(s\) are approved but not moved in yet/);
    assert.match(s.cli(['promote', '--apply']).out, /^promoted: spare-o-rings/m);
  } finally { s.done(); }
  assert.match(read('skills', 'fewzhun-approve', 'SKILL.md'), /`undo: node/);
});

test('M6, M7: the texts say what happens: an active note edited by hand counts without a new yes, and a log spoke\'s files are searchable before an import', () => {
  for (const t of [read('README.md'), read('references', 'approvals.md'), read('skills', 'fewzhun-approve', 'SKILL.md')]) assert.match(t.replace(/\s+/g, ' '), /edited by hand/);
  const imp = read('skills', 'fewzhun-import', 'SKILL.md');
  assert.match(imp, /`\[searchable now \.\.\.\]`/); assert.match(imp, /In a log spoke/);
});

test('S3: a rejected note named again says who rejected it, when, and what reopens it', () => {
  const s = cliWs({ approvers: [OWNER] });
  try {
    draft(s, 'Van battery', 'Charge the van battery on Sundays.');
    s.answer(send(s, 'van-battery').ask, 'Reject');
    const r = s.cli(['approvals', 'send', '--channel', 'chat', '--id', 'van-battery']);
    assert.match(r.out, /^van-battery: rejected on \d{4}-\d\d-\d\d by Dana Reyes, so it is not asked again\. Change its text and it can be asked$/m);
    assert.match(s.cli(['approvals', 'send', '--channel', 'chat', '--id', 'no-such-note']).out, /no-such-note: no draft with that id waits/);
    assert.equal(s.cli(['approvals', 'send', '--channel', 'chat']).out.trim(), 'nothing to send');
  } finally { s.done(); }
});

test('S4: check does not warn for ever about a rule approved in the chat, which has no record off this computer', () => {
  const s = cliWs({ approvers: [OWNER] }, { spokes: { tips: { folders: ['70-Tips'], policy: 'curated', description: 'Repair tips for the vans', outputs: [{ kind: 'claude-rules', dir: '.claude/rules' }] } } });
  try {
    s.cli(['draft', '--spoke', 'tips', '--type', 'rule', '--title', 'No phone quotes', '--source', 'manual:x@2026-12-01'], 'Never quote a boiler swap over the phone.');
    s.answer(send(s, 'no-phone-quotes').ask); s.cli(['promote', '--apply']); s.cli(['rules']);
    assert.doesNotMatch(s.cli(['check']).out, /off-box proof/);
  } finally { s.done(); }
});

test('S5: a thin spoke description fails check only when Jev is set up to read it', () => {
  const s = cliWs({ approvers: [OWNER] }, { spokes: { tips: { folders: ['70-Tips'], policy: 'curated', description: 'Repair tips' }, prices: { folders: ['Prices'], policy: 'curated', description: 'Prices we charge customers' } } });
  try {
    assert.match(s.cli(['check']).out, /^Jev: none$/m);
    assert.match(s.cli(['check'], '', { JEV_API_BASE: 'http://127.0.0.1:9' }).out, /^Jev: proxy; lint: .*too thin/m);
  } finally { s.done(); }
});

test('S6: approvals pull says in plain words that the signer cannot be reached', () => {
  const s = cliWs({ approvers: [{ channel: 'telegram', id: '1', name: 'Dana Reyes' }], channels: ['telegram'] });
  try {
    const raw = s.raw(); const tok = path.join(s.tmp, 'tok'); fs.writeFileSync(tok, 'made-up-token');
    raw.approvals.signing = { required: true, install: 'vans-co', signer_url: 'http://127.0.0.1:9', token_file: tok, public_keys: [{ id: 'k1', ed25519_public_key_b64: newKeyPair().publicKeyB64 }] };
    fs.writeFileSync(s.file, JSON.stringify(raw));
    for (const more of [[], ['--json']]) {
      const r = s.cli(['approvals', 'pull', ...more]);
      assert.equal(r.code, 1, r.out); assert.match(r.out, /the signer at \S+ is not answering/); assert.doesNotMatch(`${r.out}${r.err ?? ''}`, /at .*\.mjs:\d+/);
    }
  } finally { s.done(); }
});

test('S7: spoke create and set refuse a setting they do not know, and say how a content spoke is made; that command works', () => {
  const s = cliWs({ approvers: [OWNER] });
  try {
    const r = s.cli(['spoke', 'create', 'videos', '--folders', 'videos', '--profile', 'content']);
    assert.equal(r.code, 2, r.out); assert.match(`${r.out}${r.err ?? ''}`, /--profile.*config set spokes\.videos\.profile content/); assert.ok(!s.raw().spokes.videos);
    assert.equal(s.cli(['spoke', 'set', 'tips', '--polcy', 'log']).code, 2);
    s.cli(['spoke', 'create', 'videos', '--folders', 'videos', '--policy', 'curated', '--description', 'Videos we distilled']);
    assert.equal(s.cli(['config', 'set', 'spokes.videos.profile', 'content']).code, 0); assert.match(s.cli(['spoke', 'list']).out, /videos.*profile: content/);
  } finally { s.done(); }
  assert.match(read('skills', 'fewzhun-build-spoke', 'SKILL.md'), /config set spokes\.<name>\.profile content/);
});

test('S12: raw material and the careful build\'s working files sit in one folder git ignores', () => {
  const s = cliWs({ approvers: [OWNER] });
  try {
    s.put('.fewzhun-superengine/material/call.txt', 'Priya 555-0142');
    draft(s, 'Any note', 'Any text.');
    assert.equal(fs.readFileSync(path.join(s.ws, '.fewzhun-superengine', '.gitignore'), 'utf8'), '*\n');
    fs.writeFileSync(path.join(s.ws, '.fewzhun-superengine', '.gitignore'), 'mine\n'); draft(s, 'Another note', 'Other text.');
    assert.equal(fs.readFileSync(path.join(s.ws, '.fewzhun-superengine', '.gitignore'), 'utf8'), 'mine\n', 'one that is there stays');
  } finally { s.done(); }
  const m = read('agents', 'fewzhun-build-manager.md'); assert.match(m, /\.fewzhun-superengine\/build\//); assert.doesNotMatch(m, /\.fewzhun-build/);
});

test('the texts for the rest: what the harvest costs, taking a note out, the signer\'s tools, the token\'s folder, a name in a title', () => {
  assert.match(read('skills', 'fewzhun-check', 'SKILL.md'), /harvest: last ran.*up to 300/);
  assert.match(read('skills', 'fewzhun-approve', 'SKILL.md'), /## 6\. Take an ordinary note out/);
  for (const h of [/node signer\/keygen\.mjs/, /node signer\/print-node\.mjs/]) assert.match(read('signer', 'README.md'), h);
  assert.equal(read('signer', 'README.md').match(/in your own terminal/g)?.length >= 2, true);
  assert.match(read('references', 'signed-approvals.md'), /sudo mkdir -p \/etc\/fewzhun/);
  assert.match(read('skills', 'fewzhun-build-spoke', 'SKILL.md'), /have the old one rejected before step 4/);
});
