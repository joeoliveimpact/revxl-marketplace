// Signed builds are re-rendered on the box and checked byte for byte against what the signer signed, so the
// owner-item card text must not drift. These shas were rendered on main a28e102 (0.2.2) on 12.12.26 (plan
// Step 0b). A change here needs Joe's go, a re-pin, and the n8n signer re-checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { approvalPaths, cacheSigned, decisionIndex, noteSha, openOwnerItem, ownerItemText, readOwnerItem } from '../../core/approvals.mjs';
import { checkConfig } from '../../core/config.mjs';
import { applySignedChanges } from '../../lib/loop.mjs';
import { newKeyPair, signStatement } from '../../signer/sign.mjs';

export const ITEMS = {
  build: { kind: 'build', id: 'build-0123456789ab', install: 'shop', spoke: 'tips', plan: 'import 3 notes from 70-Tips (2 as drafts)',
    notes: [{ id: 'brake-pads', sha: 'a'.repeat(64), spoke: 'tips' }, { id: 'chain-lube', sha: 'b'.repeat(64), spoke: 'tips' }, { id: 'tyre-pressure', sha: 'c'.repeat(64), spoke: 'tips' }],
    sample: [{ id: 'brake-pads', text: '---\nid: brake-pads\n---\nBrake pads squeal when worn.\n\n' }, { id: 'chain-lube', text: 'Lube the chain every 200 km.' }] },
  config_change: { kind: 'config_change', id: 'cfg-0123456789ab', install: 'shop', key: 'graph.model', value: 'sonnet', before: null, base_sha: 'd'.repeat(64) },
  vouch: { kind: 'vouch', id: 'vouch-0123456789ab', install: 'shop', by: 'Joe', list_sha: 'e'.repeat(64), notes: [{ id: 'brake-pads', sha: 'a'.repeat(64), spoke: 'tips' }] },
};
export const PINNED = {
  build: 'e10f1c79730cab1c20fb95f60ba21c3ec9d66fc08d36328a9f79c3990891d142',
  config_change: '6cfd7b5c077192652c1e9c72596bda7d290bab6f129a90ec0427d9673ebfe7d6',
  vouch: '75983b7069c6a88c2251bfb6fdb8e50d55b139c105cbe8bc4a02ca4699c0ce46',
};

test('owner-item card text renders byte for byte as on a28e102 (signed builds re-render the same)', () => {
  for (const [k, it] of Object.entries(ITEMS)) assert.equal(noteSha(ownerItemText(it)), PINNED[k], k);
});

// FEWZHUN-106 (0.2.4): an import build's last sample entry is the In / Out / Needs your call list, not a note, so it
// is not counted: the card said "Sample (4 of 3)". Only the count on that one line changed; a card whose sample holds
// notes only (ITEMS.build above) renders as before.
// Premortem fix 2: the card text is versioned. A build item made by 0.2.4 carries card: 2 and gets the corrected count;
// one without the marker (stored by 0.2.3) renders byte for byte as 0.2.3 did, so an approval signed over it still counts.
const GROUPS = { id: 'In / Out (by rule) / Needs your call', text: 'In (3):\n- 70-Tips/brake-pads.md: a knowledge note' };
const ALL3 = [...ITEMS.build.sample, { id: 'tyre-pressure', text: 'Check tyre pressure cold.' }];
export const IMPORT_ITEM = { ...ITEMS.build, sample: [...ALL3, GROUPS] };
export const PINNED_IMPORT = {
  v023: '52485c10fc24c3a29d48700fd4ea41604c9525fec421cafa415421eae04eee44', // rendered by the code at git tag fewzhun-superengine--v0.2.3, 12.22.26
  v024: '8dc20c27c8db084d71b944833f3bf0c78992c7b5d91fcaf56081d855b90bfe66', // pinned 12.21.26 (0.2.4), card: 2
};
test('build card: the sample count never exceeds the note count (an import\'s groups entry is shown, not counted); an item stored by 0.2.3 keeps its 0.2.3 text', () => {
  const text = ownerItemText({ ...IMPORT_ITEM, card: 2 });
  assert.ok(text.split('\n').includes('Sample (3 of 3):'), text);
  assert.ok(text.includes('=== In / Out (by rule) / Needs your call ===\nIn (3):'), 'the groups entry is still shown');
  assert.equal(noteSha(text), PINNED_IMPORT.v024);
  for (let n = 0; n <= 3; n++) {
    const m = /^Sample \((\d+) of (\d+)\):$/m.exec(ownerItemText({ ...ITEMS.build, card: 2, sample: [...ALL3.slice(0, n), GROUPS] }));
    assert.deepEqual([Number(m[1]), Number(m[2])], [n, 3]);
  }
  const old = ownerItemText(IMPORT_ITEM); // no marker: 0.2.3's bytes, miscount and all
  assert.ok(old.split('\n').includes('Sample (4 of 3):'), old);
  assert.equal(noteSha(old), PINNED_IMPORT.v023);
  assert.equal(noteSha(ownerItemText({ ...ITEMS.build, card: 2 })), PINNED.build, 'a card whose sample holds notes only reads the same with the marker');
});

test('build card: an import build stored by 0.2.3 and signed over its 0.2.3 text still counts after the update (open or approved); a build made now carries the current marker', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-b106-'));
  try {
    const ws = path.join(tmp, 'ws'); const data = path.join(tmp, 'data'); fs.mkdirSync(ws); fs.mkdirSync(data);
    const env = { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data }; delete env.FEWZHUN_CONFIG; delete env.FEWZHUN_BOX_CONFIG;
    const opts = { env };
    const KEY = newKeyPair();
    const cfg = checkConfig({ install_id: 'b106-0123456789', spokes: { tips: { folders: ['70-Tips'] } }, approvals: { signing: { required: true, install: 'shop',
      public_keys: [{ id: 'k1', ed25519_public_key_b64: KEY.publicKeyB64 }], signer_url: 'http://127.0.0.1:9', token_file: path.join(tmp, 'tok') } } }, { mode: 'local', workspace: ws });
    // the file 0.2.3 wrote for an import build: no card marker
    const p = approvalPaths(cfg, opts);
    fs.mkdirSync(p.owner, { recursive: true });
    fs.writeFileSync(path.join(p.owner, `${IMPORT_ITEM.id}.json`), `${JSON.stringify({ ...IMPORT_ITEM, created: '2026-12-13T10:00:00.000Z' })}\n`);
    // the statement the signer made from the text 0.2.3 sent
    const s = { v: 1, kind: 'build', install: 'shop', note_id: IMPORT_ITEM.id, note_sha: PINNED_IMPORT.v023, decision: 'approve', approver_id: '1001', approver_name: 'Owner', channel: 'telegram',
      nonce: 'nonce0001', card_id: 'c0001', issued_at: new Date().toISOString(), epoch: 'e1', seq: 1 };
    const got = cacheSigned(cfg, [{ stmt: s, sig: signStatement(s, KEY.privateKeyB64) }], opts);
    assert.deepEqual([got.added.length, got.refused.length], [1, 0]);
    const idx = decisionIndex(cfg, opts);
    for (const n of IMPORT_ITEM.notes) assert.equal(idx.get(`${n.id}\u0000${n.sha}`)?.decision, 'approve', `${n.id} counts as approved`);
    // a card that was open at the update and approved after it: the loop closes it as applied, not as "not the text that was signed"
    assert.deepEqual(applySignedChanges(cfg, opts).map((c) => [c.id, c.ok]), [[IMPORT_ITEM.id, true]]);
    // a build made now carries the marker, and reads back with the corrected count
    const { id, install, ...fresh } = IMPORT_ITEM;
    const made = openOwnerItem(cfg, fresh, opts);
    assert.equal(readOwnerItem(cfg, made.id, opts).card, 3);
    assert.ok(made.text.split('\n').includes('Sample (3 of 3):'), made.text);
  } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
});
