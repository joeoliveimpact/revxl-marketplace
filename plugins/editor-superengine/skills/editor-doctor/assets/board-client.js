/* board-client.js: the shared include every editor board loads (S4a). board_sync.py copies it next to each board.

   <script src="./board-client.js"></script>
   const bc = BoardClient.create({board: "cut-board"});   // reel comes from the page's ?reel=<reel>
   const saved = await bc.load();                          // disk first, this browser's copy as the fallback
   bc.draft(state);                                        // on every edit, before a board's own save timer
   bc.save(state);                                         // POST to the board server + mirror to this browser

   Never lose the last edit: draft() and save() write this browser's copy at once; leaving the page sends what is not
   yet on disk; and if even that is lost, the next load() takes the draft, as long as disk has not moved since (once
   disk has moved, the draft is dropped for good). The Beat Map merges into disk itself, so nothing here writes it on
   the way out or puts a draft back: after load(), unsaved() hands it {state, from} to merge. draft(state, from) keeps
   what the edits were counted from.
   Never overwrite something newer: the server marks each board's files with a version (X-Board-Version:
   "<board> <when>.<content>"). This file remembers what the page read or wrote and says so on every write, a board's
   own fetch included, so no board has to. A save is refused (409) only when another page saved since; its change is
   kept here and the user is told what to do. A rewrite by Claude's scripts is not another page.

   Disk is the source of truth: /videos/<reel>/<board>.state.json, written by POST
   /videos/<reel>/__state?name=<board> (board_server.py). A heartbeat keeps the server alive. When the server is
   gone, a banner shows a line to paste into Claude, holding the unsaved state, so nothing is lost.
   bannerText() and mergeCues() are pure and exported for node tests. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else {
    root.BoardClient = api;
    if (root.fetch) root.fetch = api.tracked(root.fetch.bind(root), api.showStale);   // before any board reads
    var start = function () { api.controls = api.initControls(root); api.layout = api.initLayout(root); };
    api.initSound(root);
    if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", start);
    else start();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var HEARTBEAT_MS = 30000;
  var TRIGGER = "Restart my editor boards";
  var STOP_TOLD_MS = 1500;

  /* A Bluetooth speaker mutes the moment the computer says "paused", before it has played the last word it was sent.
     So every player on a board stops at once (sound and picture), and the computer is told 1.5 s later.
     A player has to be in the page for this: append an Audio() you make.
     ponytail: a video that runs to its own end is dropped by the browser at once; pause it a frame early if that is heard. */
  function initSound(env) {
    var session = env.navigator && env.navigator.mediaSession, timer = null;
    if (!session) return;
    env.document.addEventListener("play", function () {
      env.clearTimeout(timer);
      session.playbackState = "playing";
    }, true);
    env.document.addEventListener("pause", function () {
      env.clearTimeout(timer);
      timer = env.setTimeout(function () { session.playbackState = "none"; }, STOP_TOLD_MS);
    }, true);
  }

  /* One default for every board, including rows built after load. Only a mode change resets a manual toggle. */
  function initControls(env) {
    var mode = null, config = "simple", cacheWritable = true, seen = new WeakSet(), folds = new Map();
    var key = function (section) { return section.dataset && section.dataset.controlsKey; };
    var valid = function (v) { return v === "simple" || v === "advanced" ? v : null; };
    function resolve() {
      var local = null;
      try { local = valid(env.localStorage.getItem("editor-controls")); } catch (_) { /* blocked storage */ }
      return valid(new URLSearchParams(env.location.search).get("controls")) || (cacheWritable && local) || config;
    }
    function apply() {
      var next = resolve(), changed = next !== mode;
      mode = next;
      if (changed) folds.clear();
      env.document.querySelectorAll("details.advanced-controls").forEach(function (section) {
        if (changed || !seen.has(section))
          section.open = folds.has(key(section)) ? folds.get(key(section)) : mode === "advanced";
        seen.add(section);
      });
      if (changed && env.CustomEvent)
        env.document.dispatchEvent(new env.CustomEvent("editor-controls-change", {detail: mode}));
      return mode;
    }
    env.document.addEventListener("toggle", function (e) {
      if (seen.has(e.target) && key(e.target)) folds.set(key(e.target), e.target.open);
    }, true);
    env.addEventListener("storage", function (e) { if (e.key === "editor-controls" || e.key === null) apply(); });
    if (env.MutationObserver)
      new env.MutationObserver(apply).observe(env.document.documentElement, {childList: true, subtree: true});
    apply();
    var ready = Promise.resolve().then(function () {
      return env.fetch("/editor/hub/hub-data.json", {cache: "no-store"});
    }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (data) {
      config = valid(data && data.config && data.config.controls) || "simple";
      // The workspace config wins on every load. Storage then carries live hub changes to open iframes.
      if (data) {
        try { env.localStorage.setItem("editor-controls", config); } catch (_) { cacheWritable = false; }
      }
      return apply();
    });
    return {ready: ready, apply: apply, mode: function () { return mode; }};
  }

  /* Resizable layout, the same on every board. A board marks its two-column grid with data-split (its CSS sizes
     the right column with var(--split-right, <default>), so its own media queries still stack it on a narrow
     window) and its main picture with data-board-video. The user drags the divider between the columns and the
     bar under the picture; double-click either one to go back to the default. Sizes are kept per board in this
     browser, as fractions of the window, so they still fit when the window changes size. */
  var LAYOUT_CSS = "[data-split]{position:relative}" +
    ".board-split-handle{position:absolute;top:0;bottom:0;width:14px;cursor:col-resize;touch-action:none;z-index:30;" +
    "margin:0!important;padding:0!important;border:0!important;border-radius:0!important;background:none!important;" +
    "box-shadow:none!important;min-height:0!important}" +   // boards style every main>div as a panel; the handle is not one
    ".board-split-handle::before{display:none!important}" +
    ".board-split-handle::after{content:'';position:absolute;top:0;bottom:0;left:6px;width:2px;border-radius:2px;" +
    "background:rgba(255,255,255,.10);transition:background-color .2s}" +
    ".board-split-handle:hover::after,.board-split-handle.drag::after,.board-split-handle:focus-visible::after{background:#FF5A3C}" +
    "[data-board-video]{max-height:var(--board-video-h,56vh)!important;margin-left:auto!important;margin-right:auto!important}" +
    "video[data-board-video]{width:auto!important;max-width:100%!important}" +
    "video[data-board-video]:not([hidden]){display:block}" +   // inline by default, so margin:auto would not centre it
    ".board-video-handle{height:14px;margin:2px auto 0;max-width:120px;cursor:row-resize;touch-action:none;position:relative}" +
    ".board-video-handle::after{content:'';position:absolute;left:0;right:0;top:5px;height:4px;border-radius:4px;" +
    "background:rgba(255,255,255,.22);transition:background-color .2s}" +
    ".board-video-handle:hover::after,.board-video-handle.drag::after,.board-video-handle:focus-visible::after{background:#FF5A3C}";

  function initLayout(env) {
    var doc = env.document;
    var board = env.location.pathname.split("/").filter(Boolean)[1] || "board";
    var storeKey = "editor-layout:" + board, saved = {};
    try { saved = JSON.parse(env.localStorage.getItem(storeKey) || "{}") || {}; } catch (_) { saved = {}; }
    function keep() { try { env.localStorage.setItem(storeKey, JSON.stringify(saved)); } catch (_) { /* blocked */ } }
    function redraw() { env.dispatchEvent(new env.Event("resize")); }   // boards redraw canvases and waves on resize
    var split = doc.querySelector("[data-split]"), media = doc.querySelectorAll("[data-board-video]");
    if (!split && !media.length) return null;
    var style = doc.createElement("style");
    style.id = "board-layout-css"; style.textContent = LAYOUT_CSS;
    doc.head.appendChild(style);

    /* drag(handle, onMove(event, start), onReset): shared pointer + keyboard plumbing for both handles */
    function drag(handle, onMove, onReset, onKey) {
      handle.tabIndex = 0;
      handle.addEventListener("pointerdown", function (e) {
        if (e.button !== 0) return;
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        handle.classList.add("drag");
        var start = {x: e.clientX, y: e.clientY, h: handle.previousElementSibling ?
          handle.previousElementSibling.getBoundingClientRect().height : 0};
        var move = function (ev) { onMove(ev, start); redraw(); };
        var up = function () {
          handle.classList.remove("drag");
          handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up);
          handle.removeEventListener("pointercancel", up);
          keep();
        };
        handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", up);
        handle.addEventListener("pointercancel", up);
      });
      handle.addEventListener("dblclick", function () { onReset(); keep(); redraw(); });
      handle.addEventListener("keydown", function (e) {
        var step = {ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1}[e.key];
        if (!step) return;
        e.preventDefault(); e.stopPropagation();   // boards use the arrow keys for frames and cues
        onKey(step * (e.shiftKey ? 80 : 24)); keep(); redraw();
      });
    }

    var placeSplit = function () {};
    if (split && split.children.length >= 2) {
      var right = split.children[1];
      var handle = doc.createElement("div");
      handle.className = "board-split-handle";
      handle.setAttribute("role", "separator"); handle.setAttribute("aria-orientation", "vertical");
      handle.setAttribute("aria-label", "Drag to resize the picture and the list");
      handle.title = "Drag to resize the two sides. Double-click for the default size.";
      split.appendChild(handle);   // absolutely placed, so it never takes a grid cell
      var box = function () {
        var cs = env.getComputedStyle(split);
        return {cols: cs.gridTemplateColumns.split(" ").length, gap: parseFloat(cs.columnGap) || 0,
                width: split.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)};
      };
      var setRight = function (px) {
        var b = box(), most = Math.max(280, b.width - b.gap - 320);   // 280 px is the least either side keeps
        px = Math.round(Math.min(most, Math.max(280, px)));
        split.style.setProperty("--split-right", px + "px");
        saved.right = px / b.width;
      };
      placeSplit = function () {
        var b = box();
        handle.hidden = b.cols < 2;   // the board's own narrow layout stacks the columns: no divider then
        if (handle.hidden) return;
        if (saved.right) {
          var keepFrac = saved.right;
          setRight(saved.right * b.width);
          saved.right = keepFrac;   // a clamp on a small window never overwrites the chosen size
        }
        handle.style.left = (right.offsetLeft - b.gap / 2 - 7) + "px";
      };
      drag(handle, function (ev) {
        setRight(right.getBoundingClientRect().right - ev.clientX - box().gap / 2);
        placeSplit();
      }, function () {
        delete saved.right; split.style.removeProperty("--split-right"); placeSplit();
      }, function (d) {
        setRight(right.getBoundingClientRect().width - d); placeSplit();
      });
    }

    Array.prototype.forEach.call(media, function (el) {
      var bar = doc.createElement("div");
      bar.className = "board-video-handle";
      bar.setAttribute("role", "separator"); bar.setAttribute("aria-orientation", "horizontal");
      bar.setAttribute("aria-label", "Drag to resize the picture");
      bar.title = "Drag to make the picture bigger or smaller. Double-click for the default size.";
      el.insertAdjacentElement("afterend", bar);
      var setH = function (px) {
        var vh = Math.min(92, Math.max(20, px / env.innerHeight * 100));
        el.style.setProperty("--board-video-h", vh.toFixed(1) + "vh");
        saved.video = +vh.toFixed(1);
      };
      if (saved.video) el.style.setProperty("--board-video-h", saved.video + "vh");
      drag(bar, function (ev, start) {
        setH(start.h + ev.clientY - start.y); placeSplit();
      }, function () {
        delete saved.video; el.style.removeProperty("--board-video-h"); placeSplit();
      }, function (d) {
        setH(el.getBoundingClientRect().height + d); placeSplit();
      });
    });

    env.addEventListener("resize", placeSplit);
    if (env.ResizeObserver && split) new env.ResizeObserver(placeSplit).observe(split);
    placeSplit();
    return {place: placeSplit};
  }

  /* The paste-into-Claude line. Matches the editor-doctor router line ("start / restart my editor boards"). */
  function bannerText(board, reel, state) {
    if (state === undefined || state === null)
      return TRIGGER + " (the " + board + " for reel " + reel + " lost its connection).";
    return TRIGGER + " and save this " + board + " state for reel " + reel + ": " + JSON.stringify(state);
  }

  /* Refill match: every fresh cue takes the saved cue with the same id + beat, else the same beat (each saved cue
     used once; saved values win, the fresh id stays because ids are positional). A saved cue whose beat no longer
     exists is kept, flagged unmatched, never dropped. Cues the user added (user: true) are kept as they are.
     fields: optional list of the keys to carry over from a saved cue (default: all but id). */
  function mergeCues(saved, fresh, fields) {
    saved = saved || [];
    var used = saved.map(function () { return false; });
    function pick(f, sameId) {
      for (var i = 0; i < saved.length; i++) {
        var s = saved[i];
        if (!used[i] && !s.user && s.beat === f.beat && (!sameId || s.id === f.id)) { used[i] = true; return s; }
      }
      return null;
    }
    var out = (fresh || []).map(function (f) {
      var s = pick(f, true) || pick(f, false), o = {}, k;
      for (k in f) o[k] = f[k];
      if (s) {
        var keys = fields || Object.keys(s).filter(function (x) { return x !== "id" && x !== "unmatched"; });
        keys.forEach(function (x) { if (x in s) o[x] = s[x]; });
      }
      return o;
    });
    saved.forEach(function (s, i) {
      if (used[i]) return;
      var o = {}, k;
      for (k in s) o[k] = s[k];
      if (!s.user) o.unmatched = true;
      out.push(o);
    });
    return out;
  }

  /* ---- versions: what this page last read or wrote of each board's files */
  var memory = function () { return {tab: Math.random().toString(36).slice(2), versions: {}, savers: {}}; };
  var PAGE = memory();   // one per page: the page's own fetch and every board client on it share it

  /* fetch, with the version bookkeeping: reads are remembered, writes say what they were made from. A refused write
     goes to onStale with keep(): save this page's version over the newer one, on the user's press only. */
  function tracked(doFetch, onStale, mem) {
    mem = mem || PAGE;
    return function send(url, o) {
      var m = /^\/videos\/([^\/]+)\/([^?]*)(?:\?(.*))?$/.exec(String(url));
      if (!m) return doFetch(url, o);
      var reel = m[1], file = m[2], board = null, init = o;
      var write = o && o.method === "POST" && (file === "__state" || file === "__save");
      if (write) {
        var q = new URLSearchParams(m[3] || "");
        board = q.get(file === "__state" ? "name" : "board");
        var seen = mem.versions[reel + "/" + board];
        if (seen !== undefined) {
          var headers = {}, k;
          for (k in o.headers) headers[k] = o.headers[k];
          headers["X-Board-Base"] = seen; headers["X-Board-Tab"] = mem.tab;
          init = {}; for (k in o) init[k] = o[k];
          init.headers = headers;
        }
      }
      return doFetch(url, init).then(function (r) {
        var said = String((r.headers && r.headers.get("X-Board-Version")) || "").split(" ");
        if (said.length !== 2) return r;
        var at = reel + "/" + said[0];
        if (write && r.status === 409) {
          // keep: save what is on the screen NOW over the newer one. Resolves true only when that save worked.
          if (onStale) onStale({reel: decodeURIComponent(reel), board: said[0], url: String(url), options: o, state: file === "__state",
                                keep: function () {
                                  mem.versions[at] = said[1];
                                  var screen = mem.savers[at];
                                  var saved = screen ? screen() : file === "__state" ? send(url, o) : Promise.resolve({ok: true});
                                  return saved.then(function (x) { return !!(x && x.ok); }, function () { return false; });
                                }});
        } else if (write ? r.ok : file === said[0] + ".state.json" || mem.versions[at] === undefined) {
          // A page is up to date after its own save, or after reading the state again. A look at a Send file alone
          // (has Claude taken it?) is not that.
          mem.versions[at] = said[1];
        }
        return r;
      });
    };
  }

  function create(opts) {
    opts = opts || {};
    var board = opts.board;
    var reel = opts.reel || new URLSearchParams((typeof location !== "undefined" && location.search) || "").get("reel");
    if (!board || !reel) throw new Error("BoardClient needs a board and a reel (?reel=<reel> in the page URL)");
    var onStale = opts.onStale || showStale;
    // the page's own fetch is already tracked (above); one handed in is tracked here
    var mem = opts.fetch ? memory() : PAGE;
    var doFetch = opts.fetch ? tracked(opts.fetch, function (s) { onStale(s); }, mem) : function (u, o) { return fetch(u, o); };
    var env = opts.env !== undefined ? opts.env : (typeof window !== "undefined" ? window : null);
    var store = opts.storage !== undefined ? opts.storage : (typeof localStorage !== "undefined" ? localStorage : null);
    var onGone = opts.onGone || showBanner;
    var base = "/videos/" + encodeURIComponent(reel) + "/";
    var key = "editor-boards:" + reel + ":" + board;
    var last = null, timer = null, pending = null;   // pending: the newest state not yet known to be on disk
    var merges = opts.merges || board === "beat-map", lost = null, from = null;
    var draftKey = key + ":draft", keptKey = key + ":kept", versionKey = encodeURIComponent(reel) + "/" + board;
    function keepDraft() {
      try { if (store) store.setItem(draftKey, JSON.stringify({base: mem.versions[versionKey] || null, json: pending, from: from})); }
      catch (e) { /* full or blocked */ }
    }
    function draft(state, countedFrom) {
      var json = JSON.stringify(state);
      last = state; pending = json; from = countedFrom === undefined ? null : JSON.stringify(countedFrom);
      mirror(json); keepDraft();
      return json;
    }
    // One save at a time: a slow one that lands late must not put an older version over the newest edit.
    var going = null;
    function write(json, leaving) {
      var done = going && !leaving ? going.then(function () { return put(json); }) : put(json, leaving);
      var mine = going = done.then(function () {}, function () {}).then(function () { if (going === mine) going = null; });
      return done;
    }
    function put(json, leaving) {
      var o = {method: "POST", headers: {"Content-Type": "application/json"}, body: json};
      if (leaving && json.length < 60000) o.keepalive = true;   // a browser caps what a closing page may send
      return doFetch(base + "__state?name=" + encodeURIComponent(board), o).then(function (r) {
        if (r.ok && pending === json) { pending = null; try { store.removeItem(draftKey); } catch (e) { /* blocked */ } }
        else if (r.ok && pending !== null) keepDraft();   // a newer edit: it now follows this save
        else if (r.status === 409) {                      // behind: kept aside, never sent by itself
          pending = null;
          try { if (store) store.setItem(keptKey, json); } catch (e) { /* full or blocked */ }
        }
        return r;
      });
    }
    function flush() { if (pending !== null && !merges) write(pending, true).catch(function () { /* the draft stays */ }); }
    // what "Keep what is on this screen" saves: the board's newest state (opts.through: a board's own way to disk)
    mem.savers[versionKey] = opts.through || function () {
      return last === null ? Promise.resolve({ok: true}) : write(JSON.stringify(last));
    };
    // taken (and only then forgotten): a board that never asks leaves the draft where it was
    function unsaved() {
      var was = lost; lost = null;
      if (was) try { store.removeItem(draftKey); } catch (e) { /* blocked */ }
      return was;
    }
    if (env && env.addEventListener) {
      env.addEventListener("pagehide", flush);
      if (env.document && env.document.addEventListener)
        env.document.addEventListener("visibilitychange", function () { if (env.document.visibilityState === "hidden") flush(); });
    }

    function mirror(json) { try { if (store) store.setItem(key, json); } catch (e) { /* full or blocked */ } }
    function gone() { var t = bannerText(board, reel, last); onGone(t); return t; }
    function post(url, json) {
      return doFetch(url, {method: "POST", headers: {"Content-Type": "application/json"}, body: json});
    }

    function load() {
      return doFetch(base + board + ".state.json", {cache: "no-store"})
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; })   // server unreachable: this browser's copy below
        .then(function (disk) {
          // an edit that never reached disk, made from exactly what is there now: it is the newest
          var was = null;
          try { was = JSON.parse((store && store.getItem(draftKey)) || "null"); } catch (e) { was = null; }
          var content = function (v) { return String(v || "").split(".")[1]; };
          var now = content(mem.versions[versionKey]);
          if (was && now) {   // (no version: the server can't be asked, so the draft waits)
            try {
              if (merges) lost = {state: JSON.parse(was.json), from: was.from ? JSON.parse(was.from) : null};
              else if (content(was.base) === now) { disk = JSON.parse(was.json); save(disk); }
            } catch (e) { /* not readable: disk stands */ }
            if (!merges && content(was.base) !== now) try { store.removeItem(draftKey); } catch (e) { /* blocked */ }
          }
          if (disk === null) { try { disk = store && JSON.parse(store.getItem(key) || "null"); } catch (e) { disk = null; } }
          last = disk;
          return disk;
        });
    }

    /* Resolves {ok, status}; a server that is gone shows the banner (status 0). */
    function save(state) {
      return write(draft(state))
        .then(function (r) { return {ok: r.ok, status: r.status}; })
        .catch(function () { gone(); return {ok: false, status: 0}; });
    }

    function beat() { return post("/heartbeat", "{}").catch(function () { gone(); }); }
    if (opts.heartbeat !== false) { beat(); timer = setInterval(beat, opts.heartbeatMs || HEARTBEAT_MS); }

    return {load: load, save: save, draft: draft, flush: flush, unsaved: unsaved, heartbeat: beat, lost: gone,
            stop: function () { if (timer) clearInterval(timer); timer = null; }};
  }

  /* Refused as behind: say so in plain words, with both ways out. One bar; its buttons answer for the newest refusal. */
  var newest = null, refusals = 0;
  function showStale(s) {
    newest = s; refusals += 1;
    if (typeof document === "undefined" || document.getElementById("board-stale")) return;
    var bar = document.createElement("div");
    bar.id = "board-stale";
    bar.setAttribute("role", "alert");
    bar.style.cssText = "position:fixed;left:0;right:0;top:0;z-index:2147483646;padding:10px 14px;background:#5c3b00;color:#fff;" +
      "font:14px/1.4 system-ui,sans-serif;display:flex;flex-wrap:wrap;gap:8px;align-items:center";
    var msg = document.createElement("span");
    msg.style.flex = "1 1 240px";
    msg.textContent = "This screen was saved from another window after you opened it here, so your last change was not saved. " +
      "Nothing was overwritten.";
    var button = function (label, press) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = label; b.style.cssText = "min-height:44px;padding:6px 14px;font:inherit;color:#000";
      b.onclick = press; bar.appendChild(b);
    };
    bar.appendChild(msg);
    button("Show the newer one", function () { location.reload(); });
    button("Keep what is on this screen", function () {
      var s = newest, seen = refusals;
      s.keep().then(function (ok) {
        if (!ok || refusals !== seen) msg.textContent = "Still not saved: it was saved from another window again. Try once more.";
        else if (s.state) bar.remove();
        else { msg.textContent = "Press Send again to send what is on this screen."; setTimeout(function () { bar.remove(); }, 6000); }
      });
    });
    document.body.appendChild(bar);
  }

  function showBanner(text) {
    if (typeof document === "undefined") return;
    var bar = document.getElementById("board-server-gone");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "board-server-gone";
      bar.setAttribute("role", "alert");
      bar.style.cssText = "position:fixed;left:0;right:0;top:0;z-index:2147483647;padding:10px 14px;" +
        "background:#7a1f1f;color:#fff;font:14px/1.4 system-ui,sans-serif;display:flex;gap:10px;align-items:center";
      var msg = document.createElement("span");
      msg.textContent = "The editor boards stopped. Nothing is lost: copy this line and paste it into Claude.";
      var line = document.createElement("textarea");
      line.readOnly = true; line.rows = 2; line.setAttribute("aria-label", "Line to paste into Claude");
      line.style.cssText = "flex:1;font:12px/1.3 ui-monospace,monospace;color:#000";
      var btn = document.createElement("button");
      btn.type = "button"; btn.textContent = "Copy";
      btn.onclick = function () {
        var done = function () { btn.textContent = "Copied"; };
        if (navigator.clipboard && navigator.clipboard.writeText)
          navigator.clipboard.writeText(line.value).then(done, function () { line.select(); document.execCommand("copy"); done(); });
        else { line.select(); document.execCommand("copy"); done(); }
      };
      bar.appendChild(msg); bar.appendChild(line); bar.appendChild(btn);
      document.body.appendChild(bar);
    }
    bar.querySelector("textarea").value = text;   // always the latest unsaved state
  }

  return {create: create, bannerText: bannerText, mergeCues: mergeCues, initControls: initControls, initLayout: initLayout,
          tracked: tracked, showStale: showStale, initSound: initSound};
});
