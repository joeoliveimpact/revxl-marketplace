/* top-strip.js: the one top strip the boards share. Another board uses it with
     <script src="../beat-map/top-strip.js"></script>
     const strip = TopStrip.mount(document.querySelector("#strip"), {reel: "my-reel", step: 5, small: "Beat Map"});
     strip.set("you");      // "you" Your turn, "claude" Claude is working, "done" Done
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

  /* The one rule for "type go": ask for it only while a Send is really waiting.
     state(asked), where asked = the board shows exactly what was last sent: "go", "done" or "". */
  const DONE = "Done. Change something? Edit it and send again.";
  function watch(reel, button) {
    let known = null, pressed = false;
    if (button) button.addEventListener("click", () => { pressed = true; });
    return {
      load: facts(reel).then(f => (known = f)),
      state(asked) {
        if (asked && (pressed || !known || known.waiting)) return "go";
        return !pressed && known && known.done ? "done" : "";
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
    const set = key => {
      state.dataset.state = key; state.textContent = STATES[key] || STATES.you;
      if (inHub() && window.parent.Hub.turn && window.frameElement?.closest("#panel")) window.parent.Hub.turn(key);
    };
    set("you");
    return {set};
  }

  return {facts, watch, DONE, mount, STEPS, STATES};
})();
