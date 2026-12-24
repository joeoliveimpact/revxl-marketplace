// The SessionStart brain-context hook (0.2.2): a session in (or below) a local Fewzhun workspace is told to
// answer business questions through the fewzhun-use skill; no config, a broken one or a server prints nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PLUGIN } from './helpers.mjs';

const HOOK = path.join(PLUGIN, 'hooks', 'brain-context.mjs');
const env = { ...process.env };
delete env.FEWZHUN_CONFIG;
delete env.FEWZHUN_BOX_CONFIG;
const run = (cwd, extra = {}) => spawnSync(process.execPath, [HOOK], { cwd, env: { ...env, ...extra }, encoding: 'utf8', timeout: 20000,
  input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's', source: 'startup', cwd }) });
const workspace = (text) => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-bctx-'));
  fs.mkdirSync(path.join(ws, '.claude', 'revxl'), { recursive: true });
  if (text !== undefined) fs.writeFileSync(path.join(ws, '.claude', 'revxl', 'fewzhun.json'), text);
  fs.mkdirSync(path.join(ws, 'notes', 'deep'), { recursive: true });
  return ws;
};

test('brain-context: no config prints nothing and exits 0', () => {
  const ws = workspace();
  try {
    const r = run(ws);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  } finally { fs.rmSync(ws, { recursive: true, force: true }); }
});

test('brain-context: a local config, found from a folder below it, gives SessionStart context naming the spokes, fast', () => {
  const ws = workspace(JSON.stringify({ spokes: { bakery: { folders: ['notes'], description: 'Cake prices\nand rules' }, staff: { folders: ['staff'] } }, approvals: { allow_any: true } })); // an approver set: without one the 0.2.4 note about approvers is added (cli-local.test.mjs)
  try {
    const t = Date.now();
    const r = run(path.join(ws, 'notes', 'deep'));
    const ms = Date.now() - t;
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout).hookSpecificOutput;
    assert.equal(out.hookEventName, 'SessionStart');
    assert.match(out.additionalContext, /^This workspace has a Fewzhun brain \(spokes: bakery - Cake prices and rules; staff\)\./);
    assert.match(out.additionalContext, /use the fewzhun-use skill/);
    assert.match(out.additionalContext, /If no approved note matches, say so\.$/);
    assert.ok(out.additionalContext.length <= 700, out.additionalContext.length);
    assert.ok(ms < 3000, `took ${ms} ms`); // well inside the hook's 5 s timeout; a loaded test run can take ~1 s to start node
  } finally { fs.rmSync(ws, { recursive: true, force: true }); }
});

test('brain-context: a broken config (bad JSON or a bad key) prints nothing and exits 0', () => {
  for (const text of ['{ not json', JSON.stringify({ spokes: { 'bad name!': { folders: ['notes'] } } })]) {
    const ws = workspace(text);
    try {
      const r = run(ws);
      assert.equal(r.status, 0);
      assert.equal(r.stdout, '');
    } finally { fs.rmSync(ws, { recursive: true, force: true }); }
  }
});

test('brain-context: a server config prints nothing', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-bctx-srv-'));
  try {
    const file = path.join(dir, 'brain.json');
    fs.writeFileSync(file, JSON.stringify({ spokes: { tips: { folders: ['Tips'] } }, readers: { bot: { spokes: ['tips'] } } }));
    const r = run(dir, { FEWZHUN_CONFIG: file });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
