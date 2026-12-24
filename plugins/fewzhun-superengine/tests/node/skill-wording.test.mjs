// 0.2.5 lane D: words the skills, the worker agents and the build reference must carry (FEWZHUN-118: D8, S21, nits 7
// and 9). Only that the words are there: whether Claude follows them is the cold reader's job.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN } from './helpers.mjs';
import * as draft from '../../core/draft.mjs'; // whole, so the other tests also run against 0.2.4, which has no USE_QUESTION

const USE_QUESTION = 'Is this for internal use only, or are you using this as a reference guide for clients or external users?';

const read = (rel) => fs.readFileSync(path.join(PLUGIN, rel), 'utf8').replace(/\r\n/g, '\n');
const skill = (name) => read(`skills/fewzhun-${name}/SKILL.md`);

test('D8: every skill that creates or fills a spoke asks the owner, in Joe\'s words and in the question box, and stores the answer; the worker agents are told the answer', () => {
  assert.equal(draft.USE_QUESTION, USE_QUESTION);
  for (const name of ['build-spoke', 'setup', 'import']) {
    const line = skill(name).split('\n').find((l) => l.includes(USE_QUESTION));
    assert.ok(line, `fewzhun-${name} asks it`);
    for (const rx of [/question box/, /calls, meetings, emails or customer records/, /--use internal/, /--use reference/]) assert.match(line, rx, name);
  }
  for (const a of ['build-manager', 'note-writer', 'note-checker']) assert.match(read(`agents/fewzhun-${a}.md`), /`use` \(internal, reference or none\)/, a);
  assert.match(read('agents/fewzhun-note-writer.md'), /--people/);
  assert.match(read('references/build-and-content.md'), /## What a spoke is for \(`use`\)/);
  assert.match(read('config/CONFIG.md'), /`spokes\.<name>\.use`/);
});

test('S21: the careful build\'s offer says the accuracy check found both builds equal, beside its price', () => {
  const offer = /"There's also a careful build:[^"]*"/.exec(skill('build-spoke'))?.[0] ?? '';
  assert.match(offer, /accuracy check the two came out equal: 24 good, 1 weak and 0 wrong each/);
  assert.match(offer, /4 times as much/);
});

test('nit 7: the setup skill covers switching the stricter guard back on, through an approved card; nit 9: the build reference asks for the Relations the prompt asks for', () => {
  const s = skill('setup');
  assert.match(s, /"switch the stricter guard back on"/, 'it is found by those words');
  assert.match(s, /config propose guard\.mode strict/);
  const ref = read('references/build-and-content.md');
  assert.match(ref, /`## Relations`: a few plain sentences, only relations the source states/);
  assert.doesNotMatch(ref, /ONE line shape/);
});

// Skill text for lane C's fixes (S3, S4, S5, S18, S19, D11). The messages themselves are tested with that code.
test('skill text for the approval fixes: who approves at this computer, a new computer, the tap that starts the 10 minutes, a pane permission that does not run out, and no message quoted with a bare fewzhun', () => {
  const [approve, setup, use, check] = ['approve', 'setup', 'use', 'check'].map(skill);
  for (const [name, t] of [['approve', approve], ['setup', setup], ['check', check]]) assert.match(t, /the person who uses this computer/, name);
  for (const rx of [/nobody at this computer can/, /only the brain's owner should say yes/, /takes nobody off/, /A no is remembered/, /Nobody can answer that at this computer yet/, /approvals pull --channel telegram` applies it/,
    /10 minutes from the tap/, /not confirmed: \.\.\. the card may have reached the owner all the same/, /The permission does not run out/, /that was not moved in yet then stops counting, and that notes and rules already moved in stay/]) assert.match(approve, rx);
  assert.match(setup, /adds this computer and takes nobody off, and a no is remembered/);
  assert.match(use, /ask them to say when they have tapped: the permission lasts 10 minutes from the tap/);
  assert.doesNotMatch(use, /names `fewzhun guard/, 'a local install\'s message names the command by its path');
  for (const row of ['version: Fewzhun <x>', 'approvals: nobody at this computer can approve: <names> may, ...', 'approvals: nobody at this computer can answer; <name> answers in Telegram', '... the signer for this install has not been updated yet and does not know this kind of card']) assert.ok(check.includes(`| \`${row}\` |`), row);
});
