/* board-bar.js: the shared top and bottom of the boards (all but the Beat Map and the Sound Board, which have
   their own). Another board uses it with
     <div id="strip"></div>
     <script src="../beat-map/top-strip.js"></script>
     <script src="../cut-board/board-bar.js"></script>
     const bar = BoardBar.mount({reel, step: 2, small: "Cut Board", send: theSendButton, label: "Looks right, send",
       next: "Next: ...", then: "Claude then ...", status: theStatusLine, extra: [otherNotes]});
   It moves the Send button (and the status line) into one bar that is always on screen.
   bar.sent(asked, edited): asked = the board shows exactly what was last sent; edited = the person changed it
   since (top-strip.js watch turns the two into Sent/go, Done, or their turn). bar.next(text) rewords the
   line under the button; bar.done(true) when the board can see there is nothing left for anyone to do;
   bar.older("words to type") when the board can tell it was built from an older cut.
   What the hub knows wins: a board with nothing to show becomes one calm screen, and a finished step's board says
   Done instead of asking for go (top-strip.js watch). */
window.BoardBar = (function () {
  "use strict";
  const CSS = ".board-bar{position:fixed;left:0;right:0;bottom:0;z-index:35;margin:0;padding:10px 16px 12px;" +
    "background:#0f1116;border-top:1px solid #2c313c;color:#e7e9ee;text-align:center;max-height:70vh;overflow:auto;" +
    "font:14px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif}" +
    ".board-bar>*{max-width:460px;margin-left:auto;margin-right:auto}" +
    ".board-bar p{margin-top:0;margin-bottom:6px;color:inherit}" +
    ".board-bar button#send{display:block;width:100%;min-height:48px;padding:9px 16px!important;cursor:pointer;" +
    "border-radius:10px!important;background:#ff815f!important;border:1px solid #ff815f!important;" +
    "color:#1c0b05!important;font:600 16px system-ui,-apple-system,'Segoe UI',sans-serif!important}" +
    ".board-bar button#send:disabled{opacity:.5;cursor:default}" +
    ".board-bar button#send.bb-again{background:#12141a!important;border-color:#454d5e!important;color:#e7e9ee!important}" +
    ".board-bar .bb-next{margin:6px auto 0;font-size:13px;color:#9aa3b2}" +
    ".board-bar .bb-msg{display:block;margin-bottom:6px;font:13px/1.45 system-ui,sans-serif!important;text-transform:none!important;" +
    "letter-spacing:0!important;max-height:4.6em;overflow:auto;overflow-wrap:anywhere}" +
    ".board-bar .bb-msg:empty{margin:0}" +
    ".board-bar .bb-extra{margin:0 auto 6px;display:block;width:fit-content}" +
    ".board-bar .bb-extra[hidden]{display:none!important}" +
    /* the panel already says Sent: the status line stays for screen readers only, unless it reports a problem */
    ".board-bar.bb-sent .bb-msg:not(.err):not([data-state=error]){position:absolute;width:1px;height:1px;overflow:hidden;" +
    "clip-path:inset(50%)}" +
    ".board-bar .bb-go{display:flex;gap:8px;justify-content:center;align-items:stretch;margin:0 auto 6px}" +
    ".board-bar code{flex:0 1 160px;display:flex;align-items:center;justify-content:center;border-radius:8px;" +
    "background:#000;font:700 20px ui-monospace,Consolas,monospace}" +
    ".board-bar .bb-go button{min-height:44px;min-width:72px;padding:0 16px;border:1px solid #454d5e;border-radius:8px;" +
    "background:#12141a;color:#e7e9ee;font:600 14px system-ui,sans-serif;cursor:pointer}" +
    ".bb-old{margin:12px auto;max-width:760px;width:calc(100% - 32px);box-sizing:border-box;border:1px solid #ffd166;" +
    "border-radius:10px;padding:12px;color:#e7e9ee}" +
    ".bb-old code{display:block;margin:6px 0;padding:8px 12px;border-radius:8px;background:#000;overflow-wrap:anywhere}" +
    ".bb-old button{min-height:44px;padding:0 16px;border:1px solid #454d5e;border-radius:8px;background:#12141a;" +
    "color:#e7e9ee;font:600 14px system-ui,sans-serif;cursor:pointer}" +
    ".board-bar .bb-then{font-size:13px;color:#9aa3b2}" +
    /* nothing to show yet: this screen and nothing else */
    "body.bb-empty{padding-bottom:0!important}body.bb-empty>:not(.bb-nothing){display:none!important}" +
    /* each board styles its own tags, so this screen starts from nothing and states everything */
    "body>.bb-nothing{all:initial;display:block;box-sizing:border-box;max-width:420px;margin:0 auto;padding:14vh 22px 40px;" +
    "text-align:center;color:#e7e9ee;font:16px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif}" +
    "body>.bb-nothing *{all:revert!important;box-sizing:border-box!important;font-family:inherit!important}" +
    "body>.bb-nothing h1{margin:0 0 10px!important;font-size:22px!important}" +
    "body>.bb-nothing p{margin:0 0 10px!important;color:#9aa3b2!important}" +
    "body>.bb-nothing button{display:block!important;width:100%!important;min-height:54px!important;margin:14px 0 0!important;" +
    "border-radius:12px!important;border:1px solid #ff815f!important;background:#ff815f!important;color:#1c0b05!important;" +
    "font-size:16px!important;font-weight:600!important;cursor:pointer!important}";

  /* board folder: the step, what happens here, and when Claude makes it */
  const NOTHING = {
    "cut-board": ["Cut", "Here you pick your best takes.", "Claude makes it after you drop your recording in."],
    "tweak-board": ["Listen", "Here you hear your cut and mark what to fix.",
      "Claude makes it when your cut is ready. If you already said the cut is good in the chat, you are done here."],
    "grade-board": ["Colour", "Here you pick the colour of your video.", "This step is optional. Claude makes it when you ask for colour."],
    "sketches": ["Opening look", "Here you pick how your video opens.", "Claude makes it when your video needs an opening look."],
    "motion-review": ["Watch it move", "Here you watch each graphic move on your video.", "Claude makes it after your pictures are sent."],
    "look-picker": ["Captions", "Here you pick how the words on your video look.", "Claude makes it after your pictures are sent."],
    "cover-picker": ["Cover", "Here you pick the picture people see before they press play.", "Claude makes it near the end."],
    "trials": ["Trial reels", "Here you compare a few versions of your video.", "Claude makes them after your final video is ready."],
    "review": ["Final check", "Here you watch your finished video and say it is good.", "Claude makes it after the sound is in."],
  };

  function make(tag, attrs, text) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }

  function copy(words, button) {
    const done = () => { button.textContent = "Copied"; setTimeout(() => { button.textContent = "Copy"; }, 2000); };
    const byHand = () => {
      const box = make("textarea", {"aria-hidden": "true"});
      box.value = words; button.after(box); box.select();
      try { document.execCommand("copy"); done(); } catch (e) { /* the word stays on screen to type */ }
      box.remove();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(words).then(done, byHand);
    else byHand();
  }

  function styles() {
    if (!document.getElementById("board-bar-css")) document.head.append(make("style", {id: "board-bar-css"}, CSS));
  }

  /* The one screen of a board with nothing to show: what the step is, when it comes, and the way back. */
  function nothing(board, reel) {
    const words = NOTHING[board];
    if (!words) return false;
    styles();
    const box = make("div", {class: "bb-nothing", role: "main"}), back = make("button", {type: "button"}, "Back to hub");
    box.append(make("h1", null, words[0]), make("p", null, words[1]), make("p", null, words[2]), back);
    back.addEventListener("click", () => {
      let hub = null;
      try { hub = window.parent !== window && window.parent.Hub; } catch (e) { /* not inside the hub */ }
      if (hub && hub.back) hub.back();
      else location.href = "/editor/hub/?reel=" + encodeURIComponent(reel || "");
    });
    document.body.classList.add("bb-empty");
    document.body.append(box);
    try { if (window.frameElement) window.parent.Hub.turn(""); } catch (e) { /* not inside the hub */ }
    return true;
  }

  function mount(opts) {
    styles();
    const host = document.getElementById("strip");
    const strip = window.TopStrip && host ?
      window.TopStrip.mount(host, {reel: opts.reel, step: opts.step, small: opts.small}) : null;

    const bar = make("footer", {class: "board-bar"});
    const panel = make("div", {id: "sent-panel", hidden: ""});
    const said = make("p");
    said.append(make("strong", null, "Sent."), " One more thing: go to the chat and type");
    const go = make("div", {class: "bb-go"}), button = make("button", {type: "button", id: "copy-go"}, "Copy");
    button.addEventListener("click", () => copy("Go ahead with my " + opts.small + " Send for " + opts.reel, button));
    go.append(make("code", {id: "go-word"}, "go"), button);
    panel.append(said, go, make("p", {class: "bb-then"}, opts.then));
    bar.append(panel);
    for (const note of opts.extra || []) { note.classList.add("bb-extra"); bar.append(note); }
    if (opts.status) { opts.status.classList.add("bb-msg"); bar.append(opts.status); }
    const line = make("p", {class: "bb-next"}, opts.next);
    bar.append(opts.send, line);
    document.body.append(bar);

    /* the page ends above the bar, so nothing hides under it */
    new ResizeObserver(() => {
      document.body.style.paddingBottom = document.documentElement.style.scrollPaddingBottom = bar.offsetHeight + "px";
    }).observe(bar);

    let finished = false, asked = false, edited = false, stale = false, empty = false, shown = "", next = opts.next;
    let watch = null;
    const paint = () => {
      if (strip && !empty) strip.set(shown === "done" || finished && !edited && shown !== "go" ? "done" : "you");
    };
    /* "go" only while a Send is really waiting; a finished step says Done; otherwise the board's own words */
    const show = () => {
      const state = stale ? "" : watch ? watch.state(asked, edited) : asked ? "go" : "";
      if (state !== shown) {
        const on = state === "go", sent = state !== "";
        panel.hidden = !on;
        line.hidden = on;
        line.textContent = state === "done" ? window.TopStrip.DONE : next;
        bar.classList.toggle("bb-sent", sent);
        opts.send.classList.toggle("bb-again", sent);
        const cue = opts.send.querySelector("[data-loading]");   // the board removes it itself: never drop it here
        opts.send.textContent = sent ? "Send again" : opts.label;
        if (cue) opts.send.append(" ", cue);
        button.textContent = "Copy";
        shown = state;
      }
      paint();
    };
    watch = window.TopStrip && window.TopStrip.watch(opts.reel, opts.send, f => {
      if (!watch) return;
      if (empty) { if (f && f.ready) location.reload(); return; }   // Claude made it while this screen was up
      show();
    });
    if (watch) watch.load.then(f => {
      if (f && f.ready === false) {
        empty = nothing(location.pathname.split("/").filter(Boolean)[1], opts.reel);
        if (empty && strip) strip.off();
      }
      if (!empty) show();
    });

    return {
      /* this page was built from an older cut: say so at the top, with what to type; never "go" over a new cut */
      older(phrase) {
        stale = true;
        const note = make("div", {id: "stale", class: "bb-old", role: "alert"});
        const again = make("button", {type: "button"}, "Copy");
        again.addEventListener("click", () => copy(phrase, again));
        note.append("Your cut changed after this was made. You can still look. To get the new one, type this in the chat:",
          make("code", null, phrase), again);
        if (host) host.after(note); else document.body.prepend(note);
        this.sent(false);
      },
      sent(value, changed) {
        asked = !!value && !stale;
        edited = !value && !!changed;
        show();
      },
      next(text) { next = text; if (shown !== "done") line.textContent = text; },
      done(value) { finished = !!value; paint(); },
    };
  }

  return {mount, nothing};
})();
