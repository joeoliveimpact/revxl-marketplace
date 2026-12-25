// A finished Send stops showing as open; a new one never does. Runs the real mod hooks headless.
"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const {pathToFileURL} = require("node:url"), {stripTypeScriptTypes} = require("node:module");
const plugin = path.resolve(__dirname, "../../plugins/editor-superengine");

(async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "editor-sends-"));
  try {
    for (const n of ["logic", "register"]) fs.writeFileSync(path.join(temp, n + ".mjs"),
      stripTypeScriptTypes(fs.readFileSync(path.join(plugin, `hooks/mod/${n}.ts`), "utf8")).replace("from './logic'", "from './logic.mjs'"));
    const logic = await import(pathToFileURL(path.join(temp, "logic.mjs")).href);
    const {register} = await import(pathToFileURL(path.join(temp, "register.mjs")).href);

    const DAY = 86_400_000, NOW = 100 * DAY, at = (name, days) => ({name, kind: "file", size: 1, mtimeMs: NOW - days * DAY});
    const reel = (root, more = {}) => ({name: "R", json: {}, probe: {}, lists: {root: logic.ok(root), raw: logic.ok([]),
      work: logic.ok([]), renders: logic.ok(more.renders ?? []), sound: logic.ok(more.sound ?? [])}});
    const open = r => logic.openSends(r, 0, {}, NOW).map(s => s.board).sort();
    assert.deepEqual(open(reel([at("cut-selection.json", 20), at("tweak-selection.json", 19), at("sound-selection.json", 18)])),
      ["sound"], "older boards retire once a later board was sent");
    assert.deepEqual(open(reel([at("sound-selection.json", 20)], {renders: [at("R Master.mp4", 19)]})), [], "a finished render retires");
    assert.deepEqual(open(reel([at("sound-selection.json", 20)], {renders: [at("R Preview.partial.mp4", 19)]})), ["sound"]);
    assert.deepEqual(open(reel([at("sound-selection.json", 20)], {sound: [at("placement.json", 19)]})), [], "baked");
    assert.deepEqual(open(reel([at("grade-selection.json", 20), at("sound-selection.json", 19)])), ["grade", "sound"],
      "a later Send never retires Grade");
    assert.deepEqual(open(reel([at("tweak-selection.json", 1), at("sound-selection.json", 30)], {renders: [at("m.mp4", 25)]})),
      ["tweak"], "a new Send after the render stays");
    assert.deepEqual(open(reel([at("sound-selection.json", 1)], {renders: [at("m.mp4", 0.5)]})), ["sound"],
      "under two days old, a render finishing later never hides it");

    const many = [1, 2, 3, 4, 5].map(i => ({file: "cut-selection.json", board: "cut", mtimeMs: i, reel: "r" + i}));
    const brief = logic.sendBrief(many);
    assert.equal(brief.split("\n").length, 5, brief);
    assert.match(brief, /r5[\s\S]*r4[\s\S]*r3[\s\S]*Plus 2 older/);
    assert.doesNotMatch(brief, /r2|r1/);
    assert.equal(logic.sendBrief([]), "");

    const reels = ["R", "R-hb", "My Reel"];
    const read = c => logic.sendsReadBy(c, reels).map(x => `${x.reel}/${x.file}`);
    assert.deepEqual(read('cat "videos/R-hb/sound-selection.json"'), ["R-hb/sound-selection.json"]);
    assert.deepEqual(read('Get-Content "C:\\w\\videos\\My Reel\\cut-selection.json"'), ["My Reel/cut-selection.json"]);
    assert.deepEqual(read('"C:/e/venv/Scripts/python.exe" -X utf8 -I "x/bake.py" "videos/R"'), ["R/sound-selection.json"]);
    assert.deepEqual(read("cd videos/R && python -I x/selection_to_edl.py cut-selection.json c.json"), ["R/cut-selection.json"]);
    assert.deepEqual(read("ls -l videos/R/cut-selection.json"), [], "a listing is not a read");
    assert.deepEqual(read("cp videos/R/cut-selection.json /tmp/x"), []);
    assert.deepEqual(read("python x/bake_grade.py videos/R"), []);

    // the real hooks: a shell read and a subagent Read both mark the Send; a new Send shows again
    const root = path.join(temp, "ws").replaceAll("\\", "/");
    fs.mkdirSync(root + "/videos/R", {recursive: true});
    fs.mkdirSync(root + "/editor", {recursive: true});
    fs.writeFileSync(root + "/videos/R/sound-selection.json", "{}");
    fs.writeFileSync(root + "/videos/R/grade-selection.json", "{}");
    const hooks = [], store = new Map([["editorBaseline", {}]]);
    register((event, filter, handler) => hooks.push({event, filter: handler ? filter : {}, handler: handler || filter}));
    const hook = (event, tool) => hooks.find(h => h.event === event && h.filter.tool === tool).handler;
    const key = logic.folderKey(root);
    store.set("editorBaseline", {[key]: 0});
    const env = {session: {cwd: async () => root}, clock: {now: async () => Date.now()},
      store: {get: async k => store.get(k), set: async (k, v) => store.set(k, v)},
      fs: {read: async p => fs.readFileSync(p, "utf8"), write: async () => {},
        stat: async p => {const s = fs.statSync(p); return {kind: s.isFile() ? "file" : "dir", mtimeMs: s.mtimeMs, isLink: false};},
        list: async p => fs.readdirSync(p, {withFileTypes: true}).map(d => {const s = fs.statSync(path.join(p, d.name));
          return {name: d.name, kind: d.isDirectory() ? "dir" : "file", size: s.size, mtimeMs: s.mtimeMs, isLink: false};})}};
    const prompt = async () => (await hook("prompt.submit")(env, {text: "hi"}, async e => e)).context?.join("\n") ?? "";
    assert.match(await prompt(), /Sound Board Send for R[\s\S]*|Grade Board Send for R/);
    const readBoth = async who => {
      await hook("tool.call", "Bash")(env, {command: "cat videos/R/sound-selection.json", ...who}, async () => ({result: "ok"}));
      await hook("tool.call", "Read")(env, {file_path: root + "/videos/R/grade-selection.json", ...who}, async () => ({result: "ok"}));
    };
    await readBoth({agentId: "a"});
    assert.match(await prompt(), /Grade Board Send for R[\s\S]*Sound Board Send for R/, "a helper that only looks hides nothing");
    await readBoth({});
    assert.equal(await prompt(), "", "read by the main chat, in the shell or not = picked up");
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(root + "/videos/R/sound-selection.json", later, later);
    assert.match(await prompt(), /Sound Board Send for R/, "a new Send is never hidden by the old mark");
    // session start: a leftover .board-server.json brings the server back; none, no process
    const spawned = [], start = hooks.find(h => h.event === "session.start").handler;
    const boot = Object.assign({}, env, {clock: {now: async () => 1000, after: () => {}, every: () => ({cancel() {}})},
      command: {register: async () => {}}, ui: {log: () => {}, status: () => {}, open: async () => ({})},
      plugin: {root: "P"}, process: {run: async () => ({exitCode: 1, stdout: ""}), spawn: ({argv}) => { spawned.push(argv); return (async function* () {})(); }}});
    const settle = () => new Promise(r => setTimeout(r, 200));
    fs.writeFileSync(root + "/editor/.platform.json", JSON.stringify({state_folder: "C:\\state"}));
    await start(boot, {}, async () => ({})); await settle();
    assert.equal(spawned.length, 0);
    fs.writeFileSync(root + "/editor/.board-server.json", "{}");
    await start(boot, {}, async () => ({})); await settle();
    assert.equal(spawned.length, 1);
    assert.match(spawned[0][0], /^C:\/state\/venv\//);
    assert.ok(spawned[0].includes("P/skills/editor-doctor/scripts/board_server.py") && spawned[0].includes(root));
    console.log("ok test_open_sends.js");
  } finally {
    fs.rmSync(temp, {recursive: true, force: true});
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
