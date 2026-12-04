# Desktop field map

Part of the shared format (`references/shared-format.md`).

From the desktop plugin, read only (`fewzhun-brain-superengine` `scripts/lib/util.mjs` and `config.mjs`). Only what those files show is listed; how to fold the differences together is the merge hub's call.

| desktop | core |
|---|---|
| FM_ORDER `id, type, title, status, sot_policy, source_date, tags, aliases, superseded_by`; every value written JSON-quoted | the same order with `supersedes` before `superseded_by`; values plain where they cannot be misread |
| show rule: hide `superseded`, `draft`, `conflict` or any `superseded_by` | the `log` policy, the same five cases (drift test in `tests/node/core-notes.test.mjs`); `curated` shows only `active` |
| config `<workspace>/.claude/revxl/fewzhun.json` | the same file and path |
| `spokes.<group>`: `folders`, `private`, `canon`, `route` (per-type folder, "approve routing only"), `workspace` | `spokes.<name>`: `folders`, `policy`, `readers`, `decay`, `description`, `outputs`; per-type folders are `harvest.schema.folders` |
| other keys: `tag`, `undo`, `autopilot`, `restricted_writes`, `include`, `exclude`, `private`, `privacy`, `default_spoke`, `hosts`, `staging`, `remote`, `branch`, `sync`, `library`, `collect`, `push`, `label`, `prove` | `label` has the same meaning; the rest have no core key |
| terms `.claude/revxl/fewzhun-canon.json`, `{ terms: [...] }` read by `term` | `.claude/revxl/fewzhun-terms.json`, each term with an `id` |
| `STRICT_TYPES` rule, decision, person (strict); approve stamps `sot_policy: decay` on others | draft: strict for rule, decision, person, fact, process, else blended (or `harvest.schema.sot_policy`) |
| `ARCHIVE` `_archive` | `_archive` |
| approvals: an audit row in `.claude/revxl/fewzhun-audit.jsonl` (`action, item, kind, type, id, path, spoke, sha, fingerprint, source_id, pane`) | the approvals row (`references/shared-format.md`) |
