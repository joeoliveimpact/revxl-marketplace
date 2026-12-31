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
    // Dates inside the last 7 days: a reel untouched for longer is an older reel and offers nothing.
    assert.deepEqual(open(reel([at("cut-selection.json", 6), at("tweak-selection.json", 5), at("sound-selection.json", 4)])),
      ["sound"], "older boards retire once a later board was sent");
    assert.deepEqual(open(reel([at("sound-selection.json", 6)], {renders: [at("R Master.mp4", 5)]})), [], "a finished render retires");
    assert.deepEqual(open(reel([at("sound-selection.json", 6)], {renders: [at("R Preview.partial.mp4", 5)]})), ["sound"]);
    assert.deepEqual(open(reel([at("sound-selection.json", 6)], {sound: [at("placement.json", 5)]})), ["sound"], "placed but not mixed still waits");
    assert.deepEqual(open(reel([at("sound-selection.json", 6)], {sound: [at("final.mp4", 5)]})), [], "mixed");
    assert.deepEqual(open(reel([at("grade-selection.json", 6), at("sound-selection.json", 5)])), ["grade", "sound"],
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

    // only the editor's own consumer scripts, on the exact path they take, can mark a Send: a wrong mark hides it
    const W = "C:/w", reels = ["R", "R-hb", "My Reel", "Launch", "Launch 2", "2"];
    const read = c => logic.sendsReadBy(c, W, W + "/videos", reels).map(x => `${x.reel}/${x.file}`);
    const PY = '"$(H="$LOCALAPPDATA/revxl/editor-superengine"; P="$(cat "$H/home-pointer.txt" 2>/dev/null | tr -d \'\\r\\n\')"; [ -n "$P" ] && H="$P"; printf \'%s\' "$H")/venv/Scripts/python.exe"';
    for (const [command, want] of [
      [`${PY} -X utf8 -I "P/scripts/bake.py" --reel "videos/R-hb"`, ["R-hb/sound-selection.json"]],
      ['python -I x/selection_to_edl.py "C:\\w\\videos\\My Reel\\cut-selection.json" c.json', ["My Reel/cut-selection.json"]],
      ['py x/tweaks_to_edl.py /c/w/videos/R/tweak-selection.json w && echo ok', ["R/tweak-selection.json"]],
      ['python x/grade_from_selection.py --reel-dir="videos/Launch 2"', ["Launch 2/grade-selection.json"]],
      ['python x/selection_to_edl.py "videos/R/cut-selection.json" c.json --ending 2; ls videos/R-hb/', []],
      ['python x/selection_to_edl.py videos/R/cut-selection.json c.json --ending 2 2>&1', ["R/cut-selection.json"]],
    ]) assert.deepEqual(read(command), want, command);
    for (const command of [
      "cat videos/R/cut-selection.json", "ls videos/R/cut-selection.json | head",
      "git -C videos/R status | grep cut-selection.json", "test -f videos/R/cut-selection.json && python x.py",
      "python x/bake.py --help # videos/R", "python x/bake.py --reel videos/R --help", "echo python x/bake.py --reel videos/R",
      "rm videos/R/cut-selection.json", "python x/port_selection.py videos/R/cut-selection.json a b -o videos/R/cut-selection.json",
      "python x/bake.py --reel videos/R; echo done", "python x/bake.py --reel videos/R | tail -3",
      "python x/bake.py --reel videos/R || true", "cd other && python x/bake.py --reel videos/R",
      "python x/bake_grade.py videos/R", "python x/grade_from_selection.py --reel-dir videos/R --apply a.mp4",
      "python x/selection_to_edl.py cut-selection.json c.json", "python x/bake.py --reel elsewhere/videos/R",
      "cat <<EOF\npython x/bake.py --reel videos/R\nEOF",
    ]) assert.deepEqual(read(command), [], command);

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
      await hook("tool.call", "Bash")(env, {command: "python -I x/bake.py --reel videos/R", ...who}, async () => ({result: "ok"}));
      await hook("tool.call", "Read")(env, {file_path: root + "/videos/R/grade-selection.json", ...who}, async () => ({result: "ok"}));
    };
    await readBoth({agentId: "a"});
    const still = await prompt();   // two writes can share a millisecond, so the order is not checked
    for (const board of ["Grade Board", "Sound Board"]) assert.ok(still.includes(board + " Send for R"), "a helper that only looks hides nothing");
    await readBoth({});
    const afterRead = await prompt();
    assert.ok(!afterRead.includes("Grade Board Send for R"), "read by the main chat, in the shell or not = picked up");
    assert.ok(afterRead.includes("Sound Board Send for R"), "a sound Send waits until it is mixed, read or not");
    fs.mkdirSync(root + "/videos/R/sound", {recursive: true});
    fs.writeFileSync(root + "/videos/R/sound/final.mp4", "x");
    assert.equal(await prompt(), "", "mixed = picked up");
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
    // a file left days ago: no board was open recently, so nothing starts
    const stale = new Date(Date.now() - 5 * 3_600_000);
    fs.utimesSync(root + "/editor/.board-server.json", stale, stale);
    boot.clock.now = async () => Date.now();
    await start(boot, {}, async () => ({})); await settle();
    assert.equal(spawned.length, 1, "no board open in the last 4 h = no server");
    console.log("ok test_open_sends.js");
  } finally {
    fs.rmSync(temp, {recursive: true, force: true});
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
