// The Beat Map refuses a Send whose beats overlap (an overlay changed to Full screen), naming both beats.
"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const html = fs.readFileSync(path.resolve(__dirname,
  "../../plugins/editor-superengine/skills/reel-canvas-build/boards/beat-map/index.html"), "utf8").replace(/\r\n/g, "\n");
const overlapProblem = new Function(html.match(/\nfunction overlapProblem\(beats\) \{\n[\s\S]*?\n\}\n/)[0] + "return overlapProblem;")();
assert.match(html, /return overlapProblem\(doc\.beats\) \|\| sceneProblem\(\);/, "Send's check uses it");
const beat = (start_f, end_f, layout) => ({start_f, end_f, layout});
const map = third => [beat(0, 90, "full"), beat(90, 296, "split"), beat(184, 293, third)];
assert.equal(overlapProblem(map("overlay")), "", "an overlay may sit over another beat");
const msg = overlapProblem(map("full"));
assert.match(msg, /^Line 3 overlaps line 2: /, msg);
assert.equal(overlapProblem([beat(0, 90, "full"), beat(90, 120, "full")]), "", "touching beats are fine");
assert.match(overlapProblem([beat(0, 100, "full"), beat(10, 20, "overlay"), beat(50, 120, "pip")]), /^Line 3 overlaps line 1: /);
console.log("ok test_beat_overlap.js");
