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
