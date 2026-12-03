#!/usr/bin/env node
// fewzhun-box: the 0.1.0 name of bin/fewzhun.mjs, kept so existing wrappers, timers and agents keep
// working. It runs fewzhun.mjs with the same arguments and says once (on stderr) that the name changed.
process.stderr.write('fewzhun-box is now fewzhun (bin/fewzhun.mjs); this old name still works for now.\n');
await import('./fewzhun.mjs');
