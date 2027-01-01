// node tests/editor/test_board_client.js : board-client.js without a browser (S4a). Exit 0 = every assert held.
"use strict";
const assert = require("assert");
const path = require("path");
const BC = require(path.join(__dirname, "..", "..", "plugins", "editor-superengine", "skills", "editor-doctor", "assets", "board-client.js"));

(async () => {
  // Controls resolve once per mode change; manual disclosure choices survive same-mode events.
  async function controls(query, local, config, fail = false, refuseCacheWrite = false) {
    const sections = [{open: true}, {open: true}], events = {}, values = new Map();
    if (local !== undefined) values.set("editor-controls", local);
    let added;
    const env = {
      location: {search: query},
      localStorage: {getItem: k => values.get(k) ?? null, setItem: (k, v) => {
        if (refuseCacheWrite) throw Error("blocked storage");
        values.set(k, v);
      }},
      document: {querySelectorAll: selector => { assert.strictEqual(selector, "details.advanced-controls"); return sections; },
        documentElement: {}, dispatchEvent: () => {},
        addEventListener: (name, fn) => { events[name] = fn; }},
      addEventListener: (name, fn) => { events[name] = fn; },
      MutationObserver: class {constructor(fn) { added = fn; } observe() {}},
      fetch: async url => {
        assert.strictEqual(url, "/editor/hub/hub-data.json");
        if (fail) throw new Error("offline");
        return {ok: true, json: async () => ({config: {controls: config}})};
      }
    };
    const controller = BC.initControls(env);
    await controller.ready;
    return {controller, sections, values, events, added};
  }
  for (const [query, local, config, expected] of [
    ["?controls=simple", "advanced", "advanced", "simple"],
    ["?controls=advanced", "simple", "simple", "advanced"],
    ["", "advanced", "simple", "simple"],
    ["", "simple", "advanced", "advanced"],
    ["", undefined, "advanced", "advanced"],
    ["", undefined, undefined, "simple"],
    ["?controls=invalid", "invalid", "advanced", "advanced"],
    ["?controls=ADVANCED", "", "invalid", "simple"]
  ]) {
    const c = await controls(query, local, config);
    assert.strictEqual(c.controller.mode(), expected);
    assert.strictEqual(c.values.get("editor-controls"), config === "advanced" ? "advanced" : "simple", "config refreshes the cache even with a query override");
    assert.ok(c.sections.every(s => s.open === (expected === "advanced")));
  }
  const offline = await controls("", undefined, "advanced", true);
  assert.strictEqual(offline.controller.mode(), "simple", "fetch failure folds sections");
  const offlineLocal = await controls("", "advanced", undefined, true);
  assert.strictEqual(offlineLocal.controller.mode(), "advanced", "offline still honors a valid local default");
  const readOnlyCache = await controls("", "advanced", "simple", false, true);
  assert.strictEqual(readOnlyCache.controller.mode(), "simple", "config still wins if its cache write is refused");
  const cleared = await controls("", "simple", "advanced");
  cleared.values.delete("editor-controls"); cleared.events.storage({key: null});
  assert.strictEqual(cleared.controller.mode(), "advanced", "clearing storage falls back to config");
  const c = await controls("", "simple", "simple");
  c.sections[0].open = true;
  c.events.storage({key: "editor-controls"});
  assert.strictEqual(c.sections[0].open, true, "same mode keeps a hand-opened section");
  c.values.set("editor-controls", "advanced");
  c.events.storage({key: "unrelated"});
  assert.strictEqual(c.sections[1].open, false);
  c.events.storage({key: "editor-controls"});
  assert.ok(c.sections.every(s => s.open));
  c.sections.push({open: false}); c.added();
  assert.strictEqual(c.sections[2].open, true, "generated row inherits current mode");
  c.sections[0].open = false; c.added();
  assert.strictEqual(c.sections[0].open, false, "DOM updates keep a hand-closed section");
  c.sections[0].dataset = {controlsKey: "row-1"};
  c.events.toggle({target: c.sections[0]});
  c.sections[0] = {open: true, dataset: {controlsKey: "row-1"}};
  c.added();
  assert.strictEqual(c.sections[0].open, false, "rebuilt row keeps its manual fold");
  c.values.set("editor-controls", "simple"); c.events.storage({key: null});
  assert.ok(c.sections.every(s => !s.open), "storage clear and mode changes re-apply");
  const pinned = await controls("?controls=simple", "simple", "advanced");
  pinned.values.set("editor-controls", "advanced"); pinned.events.storage({key: "editor-controls"});
  assert.strictEqual(pinned.controller.mode(), "simple", "query wins on storage events too");
  // a server that is gone: fetch rejects, so save() raises the banner with the unsaved state in the paste line
  const shown = [], store = new Map();
  const storage = {getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v)};
  const failing = () => Promise.reject(new TypeError("Failed to fetch"));
  const bc = BC.create({board: "cut-board", reel: "reel-07", fetch: failing, storage, heartbeat: false,
                        onGone: (t) => shown.push(t)});
  const state = {lines: [{pick: 2}], note: "keep the second take"};
  const r = await bc.save(state);
  assert.deepStrictEqual(r, {ok: false, status: 0});
  assert.strictEqual(shown.length, 1, "banner shown once");
  assert.ok(shown[0].startsWith("Restart my editor boards and save this cut-board state for reel reel-07: "), shown[0]);
  assert.ok(shown[0].includes(JSON.stringify(state)), "paste line carries the unsaved state");
  assert.strictEqual(shown[0], BC.bannerText("cut-board", "reel-07", state));
  assert.strictEqual(store.get("editor-boards:reel-07:cut-board"), JSON.stringify(state), "mirrored to localStorage");
  await bc.heartbeat();
  assert.strictEqual(shown.length, 2, "a failed heartbeat shows the banner too");
  // load() with the server gone falls back to this browser's copy
  assert.deepStrictEqual(await bc.load(), state);
  assert.ok(BC.bannerText("hub", "r", null).startsWith("Restart my editor boards"));

  // a working server: the POST carries the JSON content type to the reel's __state endpoint
  const calls = [];
  const ok = (u, o) => { calls.push([u, o]); return Promise.resolve({ok: true, status: 200, json: () => Promise.resolve({a: 1})}); };
  const bc2 = BC.create({board: "sound-board", reel: "reel 8", fetch: ok, storage, heartbeat: false, onGone: () => assert.fail()});
  assert.deepStrictEqual(await bc2.load(), {a: 1});
  await bc2.save({b: 2});
  assert.strictEqual(calls[0][0], "/videos/reel%208/sound-board.state.json");
  assert.strictEqual(calls[1][0], "/videos/reel%208/__state?name=sound-board");
  assert.strictEqual(calls[1][1].method, "POST");
  assert.strictEqual(calls[1][1].headers["Content-Type"], "application/json");

  // mergeCues: refill by beat (id+beat first), saved values win, unmatched kept + flagged, user cues kept
  const saved = [
    {id: "c01", beat: "hook", gain: -3, state: "keep"},
    {id: "c02", beat: "turn", gain: -6, state: "rej"},
    {id: "c03", beat: "gone-beat", gain: -1, state: "keep"},
    {id: "u1", beat: "user added sound 1", user: true, gain: 0},
  ];
  const fresh = [
    {id: "c01", beat: "intro", gain: 0, why: "new"},
    {id: "c02", beat: "hook", gain: 0, why: "fresh why"},
    {id: "c03", beat: "turn", gain: 0},
  ];
  const m = BC.mergeCues(saved, fresh);
  assert.strictEqual(m.length, 5, "nothing dropped");
  assert.deepStrictEqual(m[0], {id: "c01", beat: "intro", gain: 0, why: "new"}, "no saved cue for this beat");
  assert.deepStrictEqual(m[1], {id: "c02", beat: "hook", gain: -3, why: "fresh why", state: "keep"}, "matched by beat");
  assert.strictEqual(m[2].gain, -6);
  assert.deepStrictEqual(m[3], {id: "c03", beat: "gone-beat", gain: -1, state: "keep", unmatched: true});
  assert.ok(!m[4].unmatched && m[4].user, "user cue kept, not flagged");
  assert.ok(!("unmatched" in m[1]));
  const only = BC.mergeCues(saved, fresh, ["state"]);
  assert.deepStrictEqual(only[1], {id: "c02", beat: "hook", gain: 0, why: "fresh why", state: "keep"}, "fields limits the carry-over");
  assert.strictEqual(BC.mergeCues(null, fresh).length, 3);

  // The two review pages don't load this file, so each carries the same rule.
  for (const [file, skill] of [["boards/hub/review.js", "editor-doctor"], ["scripts/review_page.py", "reel-first-cuts"]]) {
    const src = require("fs").readFileSync(path.join(__dirname, "..", "..", "plugins", "editor-superengine", "skills", skill, file), "utf8");
    const rule = /\/\* stop told late[^]*?\}\)\(\);/.exec(src);
    assert.ok(rule, file + " tells a stop late");
    const on = {}, timers = [], session = {playbackState: "none"};
    new Function("navigator", "document", "setTimeout", "clearTimeout", rule[0])({mediaSession: session},
      {addEventListener: (n, fn) => { on[n] = fn; }}, (fn, ms) => timers.push({fn, ms}), id => { if (id) timers[id - 1].fn = () => {}; });
    on.play(); on.pause(); assert.strictEqual(session.playbackState, "playing", file);
    assert.strictEqual(timers[0].ms, 1500, file);
    timers[0].fn(); assert.strictEqual(session.playbackState, "none", file);
  }

  // A stop is told to the computer 1.5 s late, or a Bluetooth speaker drops the end of the last word.
  {
    const on = {}, timers = [], session = {playbackState: "none"};
    BC.initSound({navigator: {mediaSession: session}, document: {addEventListener: (n, fn, capture) => { assert.ok(capture); on[n] = fn; }},
                  setTimeout: (fn, ms) => timers.push({fn, ms}), clearTimeout: id => { if (id) timers[id - 1].fn = () => {}; }});
    on.play(); assert.strictEqual(session.playbackState, "playing");
    on.pause(); assert.strictEqual(session.playbackState, "playing", "a stop is not passed on yet");
    assert.strictEqual(timers[0].ms, 1500);
    on.play(); timers[0].fn(); assert.strictEqual(session.playbackState, "playing", "the next line started: the old stop is dropped");
    on.pause(); timers[1].fn(); assert.strictEqual(session.playbackState, "none", "then the computer hears that it stopped");
    BC.initSound({navigator: {}, document: {}});   // a browser without media sessions: nothing to do, no error
  }

  // ---- a board that is behind, and the last edit -------------------------------------------------------
  // The server's rule in small: versions are "<when>.<content>"; a write is refused when another page saved after it.
  const server = {state: null, v: 0, at: 0, tab: null, log: []};
  let clock = 0, seenV = 0;
  const headersOf = url => ({get: k => {
    if (k !== "X-Board-Version") return null;
    if (server.v !== seenV) { seenV = server.v; server.at = ++clock; }   // a write made behind the fake's back
    return (/beat-map/.test(url || "") ? "beat-map " : "cut-board ") + (++clock) + ".c" + server.v;
  }});
  const serve = async (url, o) => {
    server.log.push({url, o: o || {}});
    if (!o || o.method !== "POST")
      return {ok: server.state !== null, status: server.state !== null ? 200 : 404, headers: headersOf(url),
              json: async () => JSON.parse(server.state)};
    const base = o.headers["X-Board-Base"], tab = o.headers["X-Board-Tab"];
    headersOf(url).get("X-Board-Version");   // stamp anything written behind its back
    if (base !== undefined && server.tab !== null && server.tab !== tab && server.at > +base.split(".")[0])
      return {ok: false, status: 409, headers: headersOf(url)};
    server.v += 1; seenV = server.v; server.at = ++clock; server.tab = tab; server.state = o.body;
    return {ok: true, status: 200, headers: headersOf(url)};
  };
  const page = (mem, extra) => {
    const events = {};
    const env = {addEventListener: (n, f) => { events[n] = f; }, document: {visibilityState: "visible", addEventListener: (n, f) => { events[n] = f; }}};
    const stale = [];
    const b = BC.create(Object.assign({board: "cut-board", reel: "r", fetch: serve, heartbeat: false, env,
      storage: {getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k)},
      onGone: () => {}, onStale: s => stale.push(s)}, extra));
    return {b, events, stale};
  };
  const settle = () => new Promise(r => setTimeout(r, 0));

  // the last edit is in this browser at once, and goes to disk when the page is left
  const mem = new Map(), one = page(mem);
  await one.b.load();
  one.b.draft({pick: 1});
  assert.strictEqual(mem.get("editor-boards:r:cut-board"), '{"pick":1}', "written here before any timer");
  assert.strictEqual(server.state, null);
  one.events.pagehide();
  await settle();
  assert.strictEqual(server.state, '{"pick":1}', "flushed on leaving");
  assert.strictEqual(server.log.at(-1).o.keepalive, true);

  // the flush never arrived (the page died): the next page takes the draft, because disk has not moved since
  one.b.draft({pick: 2});
  const two = page(mem);
  assert.deepStrictEqual(await two.b.load(), {pick: 2}, "the unsaved edit comes back");
  await settle();
  assert.strictEqual(server.state, '{"pick":2}', "and is saved");
  assert.deepStrictEqual(await page(mem).b.load(), {pick: 2});

  // ...but never over something newer
  two.b.draft({pick: 3});
  server.v += 1; server.tab = "someone"; server.state = '{"pick":9}';
  assert.deepStrictEqual(await page(mem).b.load(), {pick: 9}, "disk moved on: the old draft is not put back");

  // two pages: the one that is behind is refused, keeps its draft, and is told
  const a = page(new Map()), mine = new Map(), behind = page(mine);
  await a.b.load(); await behind.b.load();
  assert.deepStrictEqual(await a.b.save({who: "a"}), {ok: true, status: 200});
  assert.deepStrictEqual(await behind.b.save({who: "c"}), {ok: false, status: 409});
  assert.strictEqual(server.state, '{"who":"a"}');
  assert.strictEqual(behind.stale.length, 1);
  assert.strictEqual(mine.get("editor-boards:r:cut-board:kept"), '{"who":"c"}', "the refused draft is kept");
  await behind.stale[0].keep();
  assert.strictEqual(server.state, '{"who":"c"}', "keep this page's version: saved over, on a press only");
  // two saves in flight from one page never refuse each other
  const both = await Promise.all([behind.b.save({n: 1}), behind.b.save({n: 2})]);
  assert.deepStrictEqual(both.map(x => x.status), [200, 200]);

  // a board's own re-read of the state file (the Beat Map merges Claude's and another window's changes this way) lets
  // it save again; a look at a Send file alone (a status check) must not, or a page behind would count as up to date
  const real = globalThis.fetch;
  globalThis.fetch = BC.tracked(serve);   // what the include does to the page's fetch
  try {
    const beat = BC.create({board: "cut-board", reel: "r2", heartbeat: false, storage: null, env: null});
    await beat.load();
    server.v += 1; server.tab = "other"; server.state = '{"by":"other"}';
    await fetch("/videos/r2/cut-selection.json");
    assert.strictEqual((await beat.save({mine: 1})).status, 409, "a Send file read is not a re-read");
    await fetch("/videos/r2/cut-board.state.json");
    assert.strictEqual((await beat.save({merged: 1})).status, 200);
  } finally { globalThis.fetch = real; }

  // ---- "Keep what is on this screen" saves what is on the screen NOW, however many edits were refused since
  server.tab = null; server.state = '{"start":1}'; server.v += 1;
  const lead = page(new Map()), late = page(new Map());
  await lead.b.load(); await late.b.load();
  await lead.b.save({who: "lead"});
  await late.b.save({effect: "out"});                       // refused: the banner comes up
  await late.b.save({effect: "out", music: -20});           // refused again, newer
  assert.strictEqual(await late.stale[0].keep(), true);
  assert.strictEqual(server.state, '{"effect":"out","music":-20}', "the newest screen, not the first refused one");
  await lead.b.load(); await lead.b.save({who: "lead again"});
  await late.b.save({music: -12});                          // behind again
  await lead.b.load(); await lead.b.save({who: "lead once more"});
  const stale = late.stale.at(-1);
  server.tab = "third"; server.v += 1; server.state = '{"who":"third"}';
  assert.strictEqual(await stale.keep(), false, "a save that did not work says so, so the banner stays");
  assert.strictEqual(server.state, '{"who":"third"}');

  // the banner itself: one bar, its buttons answer for the newest refusal, and it goes only when that save worked
  const nodes = [];
  const make = tag => ({tag, style: {}, children: [], textContent: "", setAttribute() {}, appendChild(c) { this.children.push(c); c.parent = this; },
    remove() { nodes.splice(nodes.indexOf(this), 1); }, set onclick(f) { this.press = f; }});
  global.document = {createElement: make, getElementById: id => nodes.find(n => n.id === id) || null, body: {appendChild: n => nodes.push(n)}};
  let answer = false;
  BC.showStale({state: true, keep: async () => answer});
  const newest = {state: true, keep: async () => { newest.pressed = true; return answer; }};
  BC.showStale(newest);
  assert.strictEqual(nodes.length, 1);
  const keepButton = nodes[0].children.find(c => c.textContent === "Keep what is on this screen");
  keepButton.press(); await settle();
  assert.ok(newest.pressed, "the newest refusal is the one kept");
  assert.strictEqual(nodes.length, 1, "it did not save: the banner stays and says so");
  assert.ok(/not saved/i.test(nodes[0].children[0].textContent));
  answer = true; keepButton.press(); await settle();
  assert.strictEqual(nodes.length, 0);
  delete global.document;

  // ---- a draft that disk has moved past is dropped for good, never put back when disk happens to look the same again
  const old = new Map(), first = page(old);
  server.tab = null; server.state = '{"n":0}'; server.v += 1;
  const atStart = server.v;
  await first.b.load();
  first.b.draft({n: 1});
  server.v += 1; server.state = '{"n":1,"landed":true}';
  assert.deepStrictEqual(await page(old).b.load(), {n: 1, landed: true});
  server.v = atStart; server.state = '{"n":0}';             // undone or reset elsewhere
  assert.deepStrictEqual(await page(old).b.load(), {n: 0}, "the abandoned draft came back");
  await settle();
  assert.strictEqual(server.state, '{"n":0}');

  // ---- a board that merges (the Beat Map): leaving writes nothing to disk; the next opening hands the board its edit
  const map = new Map(), events = {};
  const env = {addEventListener: (n, f) => { events[n] = f; }, document: {visibilityState: "hidden", addEventListener: (n, f) => { events[n] = f; }}};
  const beatBoard = extra => BC.create(Object.assign({board: "beat-map", reel: "r3", fetch: serve, heartbeat: false, env,
    storage: {getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k)}, onStale: () => {}}, extra));
  server.tab = null; server.state = '{"line":"old"}'; server.v += 1;
  const open = beatBoard();
  await open.load();
  open.draft({line: "old", mark: "keep"}, {line: "old"});
  const writes = () => server.log.filter(x => x.o.method === "POST").length, sofar = writes();
  events.pagehide(); events.visibilitychange(); await settle();
  assert.strictEqual(writes(), sofar, "nothing writes a Beat Map but its own merge");
  server.v += 1; server.state = '{"line":"redrawn"}';       // Claude redraws
  const untaken = beatBoard(); await untaken.load();         // a board that has not asked keeps it for the next opening
  const again = beatBoard();
  assert.deepStrictEqual(await again.load(), {line: "redrawn"});
  assert.deepStrictEqual(again.unsaved(), {state: {line: "old", mark: "keep"}, from: {line: "old"}});
  assert.strictEqual(beatBoard().unsaved(), null);
  await settle();
  assert.strictEqual(server.state, '{"line":"redrawn"}');

  // ---- a slow save is never overtaken: the next one waits, or an older version could land on top of the newest edit
  for (const fails of [false, true]) {
    const landed = [], waiting = [];
    const slow = BC.create({board: "grade-board", reel: "r4", heartbeat: false, env: null, storage: null, onGone: () => {},
      fetch: (u, o) => new Promise((ok, no) => waiting.push(() => { if (fails && landed.length === 0) { landed.push("lost"); no(new Error("offline")); }
        else { landed.push(JSON.parse(o.body).n); ok({ok: true, status: 200, headers: {get: () => null}}); } }))});
    const first = slow.save({n: 1}).catch(() => {}), second = slow.save({n: 2});
    await settle();
    assert.strictEqual(waiting.length, 1, "a second save went out before the first had landed");
    waiting[0](); await first; await settle();
    assert.strictEqual(waiting.length, 2, "the second save never went out");
    waiting[1](); await second;
    assert.deepStrictEqual(landed, [fails ? "lost" : 1, 2]);
  }

  console.log("ok test_board_client.js: controls + banner + mergeCues + stale page + last edit checks passed");
})().catch((e) => { console.error(e); process.exit(1); });
