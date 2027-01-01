// node tests/editor/sound_board_click.js <puppeteer-core.js> <chrome> <job.json>
// Drives the Sound Board for sound_board_test.py. job = {url, userDataDir, actions:[...]}:
//   {do: "goto"}                  open job.url, wait for the sound rows, then show the list (before: true stays on
//                                 the "Play it once" screen; noRows: true waits for nothing)
//   {do: "frame", sel}            switch every later action into the iframe at sel, wait for its rows, show the list
//   {do: "click", sel}            centre it, then click (inside the current frame)
//   {do: "dialog", accept}        answer every later confirm() with OK (true) or Cancel (false)
//   {do: "gain", row, db}         drag-equivalent on sound <row>'s loudness slider (Fine-tune): set it, fire "input"
//   {do: "set", sel, value}       set any input's value, fire "input" then "change"
//   {do: "waitFor", sel}          wait until sel exists; {do: "waitNone", sel} wait until it doesn't
//   {do: "waitSaved"}             wait for "Saved ..." in the save status (not pending, not an error)
//   {do: "waitSent"}              wait for the Send message; an error message fails the run
//   {do: "sleep", ms}
//   {do: "read"}                  push the board's rows + status lines onto reads
//   {do: "fetchState"}            push /videos/<reel>/sound-board.state.json (null on 404) onto reads
//   {do: "eval", js}              evaluate the expression js in the current frame, push its value onto reads
//   {do: "run", js}               the same, pushing nothing
//   {do: "waitTrue", js}          wait until the expression js is truthy in the current frame
//   {do: "drag", sel, dx, dy}     press the mouse near the top of sel (page frame only), move by dx/dy, release
// Prints {reads, errors, dialogs} as JSON. On a timeout or error: also {error, last} and exit code 1.
"use strict";
const fs = require("fs");
const {pathToFileURL} = require("url");

function readBoard() {
  const t = (s) => { const e = document.querySelector(s); return e ? e.textContent.trim() : null; };
  return {
    rows: typeof CUES === "undefined" ? [] : CUES.map((c) => ({
      beat: c.beat, state: c.state, gain: String(cueLevel(c).gain), time: c.time.toFixed(3),
      tips: tipsFor(c)})),
    shown: [...document.querySelectorAll("#rows li.cuerow")].map((li) => ({ids: li.dataset.ids,
      name: li.querySelector(".name").textContent, sub: li.querySelector(".sub").textContent,
      button: li.querySelector(".sw").textContent, off: li.classList.contains("off")})),
    view: typeof view === "undefined" ? null : view,
    savest: t("#savest"), sendmsg: t("#sendmsg"),
    gone: !!document.getElementById("board-server-gone"),
    music: document.getElementById("musiclist") && {
      lines: [...document.querySelectorAll("#musiclist .mline")].map((l) => l.textContent.trim()),
      empty: document.getElementById("musiclist").textContent.trim(),
      bed: document.getElementById("bedsel").value, vol: document.getElementById("bedvol").value,
      duck: document.getElementById("bedduck").value, entry: document.getElementById("bentry").value,
      carve: {on: document.getElementById("bedcarve").checked,
              strength: +document.getElementById("carvestrength").value,
              visible: getComputedStyle(document.getElementById("carvestrengthwrap")).display !== "none",
              preview: typeof previewCarve === "function" && !!previewCarve()},
      offset: document.getElementById("boffset").value,
      gainDb: typeof bedGainDb === "function" ? bedGainDb() : null,   // the gain the bed preview plays at
      ticks: [...document.querySelectorAll("#musiclist input.mrights")].map((c) => c.checked),
      request: [...document.querySelectorAll("#mfree.on, #mown.on")].map((b) => b.id),
      note: t("#mreqnote"),
      sync: {checked: document.getElementById("bsync").checked, disabled: document.getElementById("bsync").disabled,
             note: t("#bsyncnote"), snapDisabled: document.getElementById("bsnap").disabled},
      beatTicks: document.querySelectorAll("#tl .btick").length},
  };
}

(async () => {
  const [pup, chrome, jobPath] = process.argv.slice(2);
  const job = JSON.parse(fs.readFileSync(jobPath, "utf8"));
  const {default: puppeteer} = await import(pathToFileURL(pup).href);
  const browser = await puppeteer.launch({executablePath: chrome, headless: "shell", args: ["--no-sandbox"],
                                          userDataDir: job.userDataDir, defaultViewport: job.viewport || {width: 1300, height: 1000}});
  const out = {reads: [], errors: [], dialogs: []};
  let page, ctx, step = "start", accept = false;
  try {
    page = await browser.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (e) => out.errors.push(String(e)));
    page.on("dialog", (d) => { out.dialogs.push(d.message()); (accept ? d.accept() : d.dismiss()).catch(() => {}); });
    ctx = page;
    for (const [i, a] of job.actions.entries()) {
      step = `action ${i} ${JSON.stringify(a)}`;
      if (a.do === "goto") {
        await page.goto(job.url, {waitUntil: "load"});
        ctx = page;
        if (!a.noRows) {
          await page.waitForSelector("#rows li");
          if (!a.before) await page.evaluate(() => setView("list"));
        }
      } else if (a.do === "frame") {
        const h = await page.waitForSelector(a.sel);
        ctx = await h.contentFrame();
        await ctx.waitForSelector("#rows li");
        if (!a.before) await ctx.evaluate(() => setView("list"));
      } else if (a.do === "click") {
        await ctx.$eval(a.sel, (e) => {
          for (let p=e.parentElement; p; p=p.parentElement) if (p.matches("details.advanced-controls")) p.open=true;
          e.scrollIntoView({block: "center"});
        });
        // the bar is fixed inside the board: in the hub, the user scrolls the hub page until the frame's foot shows
        if (ctx !== page && await ctx.$eval(a.sel, (e) => !!e.closest("footer")))
          await (await ctx.frameElement()).evaluate((f) => f.scrollIntoView({block: "nearest"}));
        await ctx.click(a.sel);
      } else if (a.do === "dialog") {
        accept = !!a.accept;
      } else if (a.do === "gain") {
        await ctx.evaluate((row, db) => {
          const back = view;
          focusIdx = row - 1; setView("fine");
          const e = document.getElementById("level");
          e.value = String(db); e.dispatchEvent(new Event("input", {bubbles: true}));
          setView(back);
        }, a.row, a.db);
      } else if (a.do === "set") {
        await ctx.$eval(a.sel, (e, v) => {
          e.value = String(v); e.dispatchEvent(new Event("input", {bubbles: true})); e.dispatchEvent(new Event("change", {bubbles: true}));
        }, a.value);
      } else if (a.do === "waitFor") {
        await ctx.waitForSelector(a.sel);
      } else if (a.do === "waitNone") {
        await ctx.waitForFunction((s) => !document.querySelector(s), {polling: 100}, a.sel);
      } else if (a.do === "waitSaved") {
        await ctx.waitForFunction(() => {
          const s = document.querySelector("#savest");
          return s && s.className === "" && s.textContent.startsWith("Saved");
        }, {polling: 100});
      } else if (a.do === "waitSent") {
        await ctx.waitForFunction(() => !document.querySelector("#sent-panel").hidden
                                  || document.querySelector("#sendmsg").className === "err", {polling: 100});
        const msg = await ctx.$eval("#sendmsg", (e) => e.className === "err" ? e.textContent : "");
        if (msg) throw new Error(msg);
      } else if (a.do === "sleep") {
        await new Promise((r) => setTimeout(r, a.ms));
      } else if (a.do === "read") {
        out.reads.push(await ctx.evaluate(readBoard));
      } else if (a.do === "fetchState") {
        out.reads.push(await ctx.evaluate(async () => {
          const reel = new URLSearchParams(location.search).get("reel");
          const r = await fetch("/videos/" + encodeURIComponent(reel) + "/sound-board.state.json", {cache: "no-store"});
          return r.ok ? r.json() : null;
        }));
      } else if (a.do === "run") {
        await ctx.evaluate(a.js);
      } else if (a.do === "eval") {
        out.reads.push(await ctx.evaluate(a.js));
      } else if (a.do === "drag") {
        const box = await (await ctx.$(a.sel)).boundingBox();
        const x = box.x + box.width / 2, y = box.y + Math.min(box.height, 100) / 2;   // the divider runs the page's height
        await page.mouse.move(x, y); await page.mouse.down();
        await page.mouse.move(x + (a.dx || 0), y + (a.dy || 0), {steps: 6}); await page.mouse.up();
      } else if (a.do === "waitTrue") {
        await ctx.waitForFunction(a.js, {polling: 100});
      } else {
        throw new Error("unknown action");
      }
    }
  } catch (e) {
    out.error = `${step}: ${e.message}`;
    try { out.last = await ctx.evaluate(readBoard); } catch (e2) { /* page gone */ }
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(out));
})().catch((e) => { console.error(String((e && e.stack) || e)); process.exit(1); });
