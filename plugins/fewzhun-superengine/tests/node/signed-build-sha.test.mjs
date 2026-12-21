// Signed builds are re-rendered on the box and checked byte for byte against what the signer signed, so the
// owner-item card text must not drift. These shas were rendered on main a28e102 (0.2.2) on 12.12.26 (plan
// Step 0b). A change here needs Joe's go, a re-pin, and the n8n signer re-checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteSha, ownerItemText } from '../../core/approvals.mjs';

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
test('build card: the sample count never exceeds the note count (an import\'s groups entry is shown, not counted)', () => {
  const groups = { id: 'In / Out (by rule) / Needs your call', text: 'In (3):\n- 70-Tips/brake-pads.md: a knowledge note' };
  const all3 = [...ITEMS.build.sample, { id: 'tyre-pressure', text: 'Check tyre pressure cold.' }];
  const it = { ...ITEMS.build, sample: [...all3, groups] };
  const text = ownerItemText(it);
  assert.ok(text.split('\n').includes('Sample (3 of 3):'), text);
  assert.ok(text.includes('=== In / Out (by rule) / Needs your call ===\nIn (3):'), 'the groups entry is still shown');
  assert.equal(noteSha(text), '8dc20c27c8db084d71b944833f3bf0c78992c7b5d91fcaf56081d855b90bfe66', 'pinned 12.21.26 (0.2.4)');
  for (let n = 0; n <= 3; n++) {
    const m = /^Sample \((\d+) of (\d+)\):$/m.exec(ownerItemText({ ...ITEMS.build, sample: [...all3.slice(0, n), groups] }));
    assert.deepEqual([Number(m[1]), Number(m[2])], [n, 3]);
  }
});
