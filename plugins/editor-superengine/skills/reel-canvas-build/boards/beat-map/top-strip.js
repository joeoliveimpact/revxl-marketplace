/* top-strip.js: the one top strip the boards share. Another board uses it with
     <script src="../beat-map/top-strip.js"></script>
     const strip = TopStrip.mount(document.querySelector("#strip"), {reel: "my-reel", step: 5, small: "Beat Map"});
     strip.set("you");      // "you" Your turn, "claude" Claude is working, "done" Done
   While Claude's working note in the reel folder is fresh the strip says Claude is working, whatever was set.
   Opened on its own, it shows Hub back, the reel's name, whose turn it is and the seven steps. Inside the hub,
   which has its own bar, it is one small line, so the user never sees two headers. */
window.TopStrip = (function () {
  "use strict";
  const STEPS = ["Record", "Cut", "Listen", "Colour", "What's on screen", "Sound", "Finish"];
  const STATES = {you: "Your turn", claude: "Claude is working", done: "Done"};
  const CSS = ".top-strip{padding:10px 16px 12px;border-bottom:1px solid #2c313c;color:#e7e9ee;" +
    "font:14px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif}" +
    ".top-strip .ts-row{display:flex;align-items:center;gap:10px;min-width:0}" +
    ".top-strip .ts-back{display:inline-flex;align-items:center;gap:4px;min-height:44px;padding:0 14px 0 10px;" +
    "border:1px solid #3a4150;border-radius:8px;color:#e7e9ee;text-decoration:none;font-weight:600;flex:none}" +
    ".top-strip .ts-reel{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#b4bccb}" +
    ".top-strip .ts-state{flex:none;margin-left:auto;padding:4px 12px;border-radius:999px;font-weight:600;" +
    "background:#4a2a17;color:#ffcda8}" +
    ".top-strip .ts-state[data-state=claude]{background:#1f3357;color:#cfe0ff}" +
    ".top-strip .ts-state[data-state=done]{background:#17402c;color:#b8efd0}" +
    ".top-strip .ts-bars{display:flex;gap:5px;margin:10px 0 8px;padding:0;list-style:none}" +
    ".top-strip .ts-bars li{flex:1;height:5px;border-radius:3px;background:#3a4150}" +
    ".top-strip .ts-bars li.past{background:#ff815f}" +
    ".top-strip .ts-bars li.now{background:none;box-shadow:inset 0 0 0 1.5px #ff815f}" +
    ".top-strip .ts-name{font-weight:700;min-width:0}" +
    ".top-strip .ts-small{color:#9aa3b2;margin-left:auto;flex:none;font-size:13px}" +
    ".top-strip.ts-inhub{padding:8px 16px}" +
    ".top-strip.ts-inhub .ts-small{margin-left:0}" +
    ".top-strip.ts-inhub .ts-state{font-size:13px;padding:2px 10px}";

  function make(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function inHub() {
    try { return window.parent !== window && !!window.parent.Hub; } catch (e) { return false; }
  }

  /* What the hub knows about this board: {ready, done, waiting}; null when it can't be read. */
  function facts(reel) {
    const board = location.pathname.split("/").filter(Boolean)[1];
    return fetch("/editor/hub/hub-data.json?reel=" + encodeURIComponent(reel || ""), {cache: "no-store"})
      .then(r => r.ok ? r.json() : null)
      .then(d => d && d.reels.find(r => r.id === reel)?.boards?.[board] || null)
      .catch(() => null);
  }

  /* The one rule every board shares, in state(asked, edited):
       asked  = the board shows exactly what was last sent; edited = the person changed it since then.
     "" their turn (an edit is waiting to be sent), "go" a Send is waiting, "done" the Send was used or the step
     is behind the reel. The facts are read again while the board stays open, and onChange(facts) says so. */
  const DONE = "Done. Change something? Edit it and send again.";
  function watch(reel, button, onChange) {
    let known = null, readAt = 0, pressedAt = 0;
    const refresh = () => {
      const at = Date.now();
      return facts(reel).then(f => {
        if (f) { known = f; readAt = at; }
        if (onChange) onChange(f);
        return f;
      });
    };
    /* a Send from this page reached the disk (a press alone says nothing: it may fail): facts read before it no
       longer count, and they are read again soon */
    if (button) {
      const send = window.fetch;
      window.fetch = (url, o) => send(url, o).then(r => {
        if (r.ok && o && o.method === "POST" && String(url).includes("__save?")) { pressedAt = Date.now(); setTimeout(refresh, 3000); }
        return r;
      });
    }
    setInterval(() => { if (!document.hidden) refresh(); }, 15000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
    return {
      load: refresh(),
      state(asked, edited) {
        if (edited && !asked) return "";
        /* facts read before this page's own Send reached the disk say nothing about it */
        const old = pressedAt > 0 && readAt < pressedAt + 2000;
        if (asked && (old || !known || known.waiting)) return "go";
        return !old && known && known.done ? "done" : "";
      },
    };
  }

  function mount(host, opts) {
    const step = opts.step, name = STEPS[step - 1];
    if (!document.getElementById("top-strip-css")) {
      const style = make("style", "", CSS);
      style.id = "top-strip-css";
      document.head.append(style);
    }
    const state = make("span", "ts-state");
    state.setAttribute("role", "status");
    host.className = "top-strip";
    if (inHub()) {
      host.classList.add("ts-inhub");
      const row = make("div", "ts-row");
      row.append(make("span", "ts-name", name), make("span", "ts-small", opts.small || ""), state);
      host.replaceChildren(row);
      /* the hub's slim bar already names the step: the board only tells it whose turn it is */
      host.hidden = !!window.parent.Hub.turn;
    } else {
      const top = make("div", "ts-row");
      const back = make("a", "ts-back");
      back.href = "/editor/hub/?reel=" + encodeURIComponent(opts.reel || "");
      back.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" ' +
        'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      back.append("Hub");
      top.append(back, make("span", "ts-reel", String(opts.reel || "").replace(/[-_]+/g, " ")), state);
      const bars = make("ol", "ts-bars");
      bars.setAttribute("aria-label", "Step " + step + " of " + STEPS.length + ": " + name);
      STEPS.forEach((label, i) => {
        const li = make("li", i + 1 < step ? "past" : i + 1 === step ? "now" : "");
        li.title = label;
        bars.append(li);
      });
      const bottom = make("div", "ts-row");
      bottom.append(make("span", "ts-name", "Step " + step + " of " + STEPS.length + ": " + name),
        make("span", "ts-small", opts.small || ""));
      host.replaceChildren(top, bars, bottom);
    }
    let wanted = "you", working = false, off = false;
    const paint = () => {
      const key = working ? "claude" : wanted;
      state.dataset.state = key; state.textContent = STATES[key] || STATES.you;
      if (!off && inHub() && window.parent.Hub.turn && window.frameElement?.closest("#panel")) window.parent.Hub.turn(key);
    };
    const set = key => { wanted = key; paint(); };
    set("you");
    /* "Claude is working" is true only while Claude's own working note in the reel folder is fresh */
    const look = () => fetch("/videos/" + encodeURIComponent(opts.reel || "") + "/working.json", {cache: "no-store"})
      .then(r => r.ok ? r.json() : null)
      .then(n => !!(n && typeof n.what === "string" && n.what && Date.now() - n.beat < 120000))
      .catch(() => false)
      .then(busy => { if (busy !== working) { working = busy; paint(); } });
    if (opts.reel) {
      look();
      setInterval(() => { if (!document.hidden) look(); }, 15000);
      window.addEventListener("focus", look);
    }
    /* off(): a board with nothing to show stops speaking for the hub's bar */
    return {set, off: () => { off = true; }};
  }

  return {facts, watch, DONE, mount, STEPS, STATES};
})();
