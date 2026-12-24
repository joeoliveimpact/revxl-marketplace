// 0.2.5 lane D: words the skills, the worker agents and the build reference must carry (FEWZHUN-118). Only that the words are there: whether Claude follows them is the cold reader's job.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLUGIN } from './helpers.mjs';

const read = (rel) => fs.readFileSync(path.join(PLUGIN, rel), 'utf8').replace(/\r\n/g, '\n');
const skill = (name) => read(`skills/fewzhun-${name}/SKILL.md`);

test('S21: the careful build\'s offer says the accuracy check found both builds equal, beside its price', () => {
  const offer = /"There's also a careful build:[^"]*"/.exec(skill('build-spoke'))?.[0] ?? '';
  assert.match(offer, /accuracy check the two came out equal: 24 good, 1 weak and 0 wrong each/);
  assert.match(offer, /4 times as much/);
});
