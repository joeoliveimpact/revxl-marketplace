// board_bar_test.py's browser half: each board's strip, bottom bar, words and Send at 360, 420, 900 and 1380 px.
"use strict";
const fs = require("fs"), path = require("path"), {pathToFileURL} = require("url");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const WIDTHS = [[360, 740], [420, 800], [900, 800], [1380, 900]];
/* the main actions of each board: 44 px or more */
const MAIN = {
  "cut-board": ".topbits button, .att .ctl button, .line h2 button, #reset",
  "tweak-board": ".tools > button[data-add], .mark [data-play], .mark .del",
  "grade-board": "#frames button, #play, #suggest",
  "sketches": "#lock, label.pick, .add-scene",
  "look-picker": "#none, #replay, .look-card",
  "motion-review": "label.leave",
  "cover-picker": "#candidates button, #title",
  "trials": "#watch-opening, select[id^=choice]",
};
/* side by side cards: a longer title or description must not push this part out of line */
const LEVEL = {"cover-picker": "#candidates img", "sketches": "#directions .pick", "trials": "#versions select"};
const BANNED = /\b(beats?|overlays?|cues?|pips?|scenes?|b-roll|mattes?|dB|bytes?)\b|\btake ?\d|\d ?ms\b|\.(json|mp4|wav)\b/i;
/* what a board needs before its Send is live */
const READY = {
  "motion-review": f => f.click(".leave input"),
  "look-picker": f => f.click("#none"),
  "trials": async f => { await f.select("#choice-t1", "keep"); await f.select("#choice-t2", "skip"); },
};

/* one small change on each board, the kind a person makes before sending */
const EDIT = {
  "cut-board": f => f.click("[data-drop]"),
  "tweak-board": f => f.click("[data-add=note]"),
  "grade-board": f => f.$eval('#rail figure[data-look="warm"]', e => e.click()),
  "sketches": f => f.$eval("#directions input[type=radio]", e => e.click()),
  "look-picker": f => f.$eval('#looks [data-look="boxed"]', e => e.click()),
  "motion-review": f => f.click(".leave input"),
  "cover-picker": f => f.$eval("#candidates button:last-child", e => e.click()),
  "trials": f => f.select("#choice-t1", "skip"),
};
/* something on the board that Esc closes or stops: then the hub must not also leave full view */
const ESC = {
  "cut-board": f => f.$eval("[data-play]", e => e.click()),
  "tweak-board": f => f.click("[data-add=cut]"),
  "grade-board": f => f.$eval("#sheetBtn", e => e.click()),
  "sketches": f => f.$eval(".frames img", e => e.click()),
};
/* a second change that is surely new, made just before leaving the page */
const LEAVE = {
  "cut-board": f => f.click("[data-drop]"),
  "tweak-board": f => f.click("[data-add=note]"),
  "grade-board": f => f.$eval("#rail figure:not(.on):not(.bad)", e => e.click()),
  "sketches": f => f.type("#note", "one more thing"),
  "look-picker": f => f.$eval("#looks [aria-checked=false]", e => e.click()),
  "cover-picker": f => f.$eval("#candidates button[aria-pressed=false]", e => e.click()),
  "trials": f => f.type("#note-t1", "one more thing"),
};
const escape = page => page.evaluate(() => {
  window.__left = null;
  (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
  return window.__left;
});

(async () => {
  const [pup, chrome, jobPath] = process.argv.slice(2), job = JSON.parse(fs.readFileSync(jobPath, "utf8"));
  const {default: puppeteer} = await import(pathToFileURL(pup).href);
  const browser = await puppeteer.launch({executablePath: chrome, headless: "shell", args: ["--no-sandbox"],
    userDataDir: job.userDataDir});
  const lines = [];
  const check = (name, ok, detail) => lines.push((ok ? "PASS " : "FAIL ") + name + (ok ? "" : "  [" + detail + "]"));
  const shot = async (page, name) => job.shots && page.screenshot({path: path.join(job.shots, name + ".png")});
  /* text the user can see right now: closed sections, hidden rows and option lists are left out */
  const words = page => page.evaluate(() => {
    const out = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode());) {
      const e = n.parentElement;
      if (!e || e.closest("script,style,option,.bb-msg") || !n.textContent.trim()) continue;
      if (e.checkVisibility({checkVisibilityCSS: true}) && e.getBoundingClientRect().width > 1) out.push(n.textContent.trim());
    }
    for (const e of document.querySelectorAll("input[placeholder],textarea[placeholder]"))
      if (e.checkVisibility()) out.push(e.placeholder);
    return out.join(" | ");
  });
  /* the one main button: on screen, 44 px or more, nothing on top of it */
  const button = page => page.evaluate(() => {
    const e = document.querySelector("#send"), r = e.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return {on: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && e.contains(top),
      height: r.height, wide: document.documentElement.scrollWidth - innerWidth,
      mains: [...document.querySelectorAll(".board-bar button.bb-again, .board-bar button#send")].length};
  });
  try {
    for (const [board, [step, name]] of Object.entries(job.boards)) {
      const page = await browser.newPage(), errors = [];
      page.setDefaultTimeout(8000);
      page.on("pageerror", e => errors.push(String(e.message || e)));
      await page.evaluateOnNewDocument(() => window.addEventListener("load", () => document.addEventListener("keydown",
        e => { if (e.key === "Escape") window.__left = !e.defaultPrevented; })));
      try {
        await page.setViewport({width: 360, height: 740});
        const url = job.base + "/editor/" + board + "/?reel=reel-01";
        await page.goto(url, {waitUntil: "load"});
        if (READY[board]) { await page.waitForSelector(board === "motion-review" ? ".leave input" : board === "trials" ?
          "#choice-t1" : "#board:not([hidden]) #none"); }
        else await page.waitForSelector("#send:not([disabled])");
        await sleep(600);
        const strip = await page.evaluate(() => document.querySelector("#strip")?.textContent || "");
        /* a step the reel is already past says Done, on the strip and under the button */
        const done = await page.evaluate(() => (document.querySelector(".board-bar .bb-next")?.textContent || "").startsWith("Done."));
        check(board + " strip says step " + step, strip.includes("Step " + step + " of 7: " + name) && strip.includes(done ? "Done" : "Your turn"), strip);
        check(board + " has no header of its own", await page.evaluate(() =>
          ![...document.querySelectorAll("h1")].some(e => e.checkVisibility() && e.getBoundingClientRect().top < 200 &&
            /board|picker|review|sketches|trial|cover/i.test(e.textContent))), "a second title is on screen");
        for (const [w, h] of WIDTHS) {
          await page.setViewport({width: w, height: h});
          await sleep(250);
          const top = await button(page);
          await shot(page, board + "-" + w);
          if (board === "cut-board") {
            const head = await page.evaluate(() => {
              const h = document.querySelector(".line h2"), w = s => h.querySelector(s)?.getBoundingClientRect().width || 0;
              return [w(".name") / h.getBoundingClientRect().width, w(".flag") / h.getBoundingClientRect().width,
                h.querySelector("button").getBoundingClientRect().height, h.querySelector(".id").getBoundingClientRect().height];
            });
            check(board + " @" + w + " a long title and warning do not squeeze the line head",
              head[0] > 0.45 && head[1] > 0.45 && head[2] < 50 && head[3] < 30, JSON.stringify(head));
          }
          if (LEVEL[board]) {
            const off = await page.evaluate(s => {
              const rows = {};
              for (const e of document.querySelectorAll(s)) {
                const card = e.closest("button, section, article"), y = Math.round(card.getBoundingClientRect().top);
                (rows[y] = rows[y] || []).push(Math.round(e.getBoundingClientRect().top));
              }
              return Object.values(rows).filter(v => Math.max(...v) - Math.min(...v) > 1);
            }, LEVEL[board]);
            check(board + " @" + w + " side by side cards stay level", !off.length, JSON.stringify(off));
          }
          await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
          await sleep(120);
          const end = await button(page);
          await shot(page, board + "-" + w + "-end");
          await page.evaluate(() => scrollTo(0, 0));
          check(board + " @" + w + " button always on screen, 44 px, no sideways scroll",
            top.on && end.on && top.height >= 44 && top.wide <= 0, JSON.stringify([top, end]));
        }
        await page.setViewport({width: 420, height: 800});
        const small = await page.evaluate(s => [...document.querySelectorAll(s)].filter(e => e.checkVisibility() &&
          e.getBoundingClientRect().height < 43.5).map(e => (e.id || e.textContent.trim().slice(0, 20)) + " " +
          Math.round(e.getBoundingClientRect().height)), MAIN[board]);
        check(board + " main actions are 44 px or more", !small.length, small.join(", "));
        const before = await words(page);
        check(board + " plain words", !BANNED.test(before), (before.match(BANNED) || [])[0] + " in: " + before.slice(Math.max(0, before.search(BANNED) - 60), before.search(BANNED) + 60));
        /* a finished step that is edited is the person's turn again, with the board's own button */
        if (done) {
          await EDIT[board](page);
          await sleep(300);
          const turn = await page.evaluate(() => [document.querySelector("#strip").textContent,
            document.querySelector("#send").textContent.trim(), document.querySelector("#send").classList.contains("bb-again")]);
          check(board + " finished step, then an edit: Your turn", turn[0].includes("Your turn") && turn[1] !== "Send again" && !turn[2],
            JSON.stringify(turn));
        }
        if (ESC[board]) {
          await ESC[board](page);
          await sleep(200);
          const first = await escape(page), second = await escape(page);
          check(board + " Esc closes the board's own thing first, then the hub may leave", first === false && second === true,
            JSON.stringify([first, second]));
        }
        if (board === "sketches") {
          const stripSays = () => page.$eval("#strip", e => e.textContent);
          const done = async () => {
            await sleep(1500);
            await page.evaluate(() => window.dispatchEvent(new Event("focus")));
            await page.waitForFunction(() => document.querySelector("#strip").textContent.includes("Done"), {timeout: 6000}).catch(() => {});
            return stripSays();
          };
          /* stand in for a hub that counts the step as done: the board must not override that with Your turn */
          await page.setRequestInterception(true);
          const behind = r => r.url().includes("hub-data.json") ? r.respond({status: 200, contentType: "application/json",
            body: JSON.stringify({reels: [{id: "reel-01", boards: {sketches: {ready: true, waiting: false, done: true}}}]})})
            : r.continue();
          page.on("request", behind);
          await page.$eval("#directions input[type=radio]", e => e.click());
          await page.$eval("#lock", e => e.click());
          let said = await done();
          check(board + " look locked: the finished step says Done", said.includes("Done"), said);
          await page.reload({waitUntil: "load"});
          await page.waitForSelector("#send:not([disabled])");
          said = await done();
          check(board + " look locked, opened again: still Done", said.includes("Done"), said);
          await page.$eval("#lock", e => e.click());   // unlock for the rest of this board's checks
          await sleep(900);
          page.off("request", behind);
          await page.setRequestInterception(false);
          await page.reload({waitUntil: "load"});
          await page.waitForSelector("#send:not([disabled])");
        }
        if (READY[board]) await READY[board](page);
        await page.waitForSelector("#send:not([disabled])");
        const next = await page.evaluate(() => document.querySelector(".board-bar .bb-next")?.textContent || "");
        check(board + " says what happens next", next.startsWith("Next: ") ||
          done && next === "Done. Change something? Edit it and send again.", next);
        await page.click("#send");
        await page.waitForSelector("#sent-panel:not([hidden])");
        await sleep(200);
        await shot(page, board + "-sent");
        const sent = await page.evaluate(() => [document.querySelector("#sent-panel").innerText,
          document.querySelector("#go-word").textContent, document.querySelector("#send").textContent,
          document.querySelector("#strip").textContent]);
        check(board + " after Send: Sent, the word go, Send again",
          sent[0].startsWith("Sent. One more thing: go to the chat and type") && sent[1] === "go" &&
          sent[2].trim() === "Send again" && sent[3].includes("Your turn"), JSON.stringify(sent));
        const after = await words(page);
        check(board + " plain words after Send", !BANNED.test(after), (after.match(BANNED) || [])[0]);
        /* a page opened again after a Send still says Sent, and its button still works */
        await page.reload({waitUntil: "load"});
        await page.waitForSelector("#sent-panel:not([hidden])").catch(() => {});
        await sleep(400);
        const again = await page.evaluate(() => [!document.querySelector("#sent-panel").hidden,
          !document.querySelector("#send").disabled]);
        check(board + " reopened after Send: still Sent, button live", again[0] && again[1] && !errors.length,
          JSON.stringify(again) + " " + errors.join("; "));
        /* Claude uses the Send while the board stays open: it stops asking for go on its own */
        if (board === "cut-board") {
          await sleep(2500);
          const now = new Date();
          for (const f of ["work/edl.json", "work/cuts.json"]) {
            const p = path.join(job.reel, f);
            if (!fs.existsSync(p)) fs.writeFileSync(p, "{}");
            fs.utimesSync(p, now, now);
          }
          await page.evaluate(() => window.dispatchEvent(new Event("focus")));
          await page.waitForFunction(() => document.querySelector("#strip").textContent.includes("Done"), {timeout: 6000}).catch(() => {});
          const used = await page.evaluate(() => [document.querySelector("#strip").textContent,
            document.querySelector("#sent-panel").hidden]);
          check(board + " used while open: Done, no more go", used[0].includes("Done") && used[1], JSON.stringify(used));
          await page.setRequestInterception(true);
          const fail = r => r.url().includes("__save?") ? r.respond({status: 500, body: "{}"}) : r.continue();
          page.on("request", fail);
          await page.click("#send");   // "Send again" on a finished step
          await sleep(400);
          await page.evaluate(() => window.dispatchEvent(new Event("focus")));   // the board looks again right away
          await sleep(1100);
          const failed = await page.evaluate(() => [document.querySelector("#sent-panel").hidden,
            document.querySelector("#saved").textContent]);
          check(board + " Send again fails: no Sent, no go", failed[0] && /FAILED/.test(failed[1]), JSON.stringify(failed));
          page.off("request", fail);
          await page.setRequestInterception(false);
        }
        if (board === "tweak-board") {
          const stale = () => page.evaluate(() => { const e = document.querySelector("#stale"); return e && !e.hidden ? e.textContent : ""; });
          check(board + " current cut: no old-cut warning", (await stale()) === "", await stale());
          const cuts = path.join(job.reel, "work/cuts.json"), old = fs.readFileSync(cuts);
          fs.writeFileSync(cuts, Buffer.concat([old, Buffer.from("\n")]));
          await page.reload({waitUntil: "load"});
          await page.waitForSelector("#stale:not([hidden])").catch(() => {});
          const said = await stale();
          await shot(page, board + "-old-cut");
          check(board + " older cut: says so and what to type, still opens",
            said.includes("update the Tweak Board for the new cut") && await page.$eval("#send", e => !e.disabled), said);
          fs.writeFileSync(cuts, old);
        }
        if (board === "trials") {
          const note = path.join(job.reel, "working.json");
          fs.writeFileSync(note, JSON.stringify({what: "Making your preview", started: Date.now(), beat: Date.now()}));
          await page.reload({waitUntil: "load"});
          await page.waitForFunction(() => document.querySelector("#strip").textContent.includes("Claude is working"))
            .catch(() => {});
          const s = await page.$eval("#strip", e => e.textContent);
          check(board + " a fresh working note: Claude is working", s.includes("Claude is working"), s);
          fs.unlinkSync(note);
        }
        check(board + " no page errors", !errors.length, errors.join("; "));
        if (LEAVE[board]) {
          const file = path.join(job.reel, board + ".state.json");
          const read = () => fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
          await page.goto(url, {waitUntil: "load"});
          await page.waitForSelector("#send:not([disabled]), #choice-t1, #none");
          await sleep(900);
          const before = read();
          await LEAVE[board](page);
          await page.goto("about:blank");   // well inside the board's own save delay
          await sleep(900);
          check(board + " a change made just before leaving is saved", read() !== before, "state file unchanged");
        }
        if (board === "motion-review") {
          const sel = path.join(job.reel, "motion-review-selection.json");
          const open = async p => { await p.goto(url, {waitUntil: "load"}); await p.waitForSelector("#cards textarea"); await sleep(900); };
          const note = async (p, text) => { await p.$eval("#cards textarea", e => { e.value = ""; }); await p.type("#cards textarea", text); };
          const old = await browser.newPage();
          old.setDefaultTimeout(8000);
          await open(old);
          await open(page);
          await note(page, "newer window");
          await page.click("#send");
          await page.waitForSelector("#sent-panel:not([hidden])");
          await sleep(900);
          const newer = fs.readFileSync(sel, "utf8");
          await old.bringToFront();
          await note(old, "older window");
          await old.click("#send");
          await sleep(1500);
          const seen = await old.evaluate(() => [!document.querySelector("#sent-panel").hidden, !!document.querySelector("#board-stale"),
            document.querySelector("#status").textContent]);
          check(board + " older window: its Send is refused and the newer one stays on disk",
            fs.readFileSync(sel, "utf8") === newer && !seen[0] && seen[1], JSON.stringify(seen));
          await old.close();
          await page.bringToFront();
        }
        /* two real windows: the one opened first Sends after the other has saved, and must not get through */
        if (/^(cut|tweak|grade)-board$/.test(board)) {
          const sel = path.join(job.reel, board.replace("-board", "") + "-selection.json");
          const disk = () => fs.existsSync(sel) ? fs.readFileSync(sel, "utf8") : "";
          const open = async p => {
            await p.goto(url, {waitUntil: "load"});
            await p.waitForSelector("#send:not([disabled])");
            await sleep(900);
          };
          const old = await browser.newPage();
          old.setDefaultTimeout(8000);
          old.on("pageerror", e => errors.push(String(e.message || e)));
          await open(old);
          await open(page);
          await LEAVE[board](page);
          await sleep(900);
          await page.click("#send");
          await page.waitForSelector("#sent-panel:not([hidden])");
          await sleep(900);
          const newer = disk();
          await old.bringToFront();
          for (const press of ["first", "second"]) {
            await old.click("#send");
            await sleep(1500);
            const seen = await old.evaluate(() => [document.querySelector("#saved").textContent,
              !document.querySelector("#sent-panel").hidden, !!document.querySelector("#board-stale")]);
            check(board + " older window, " + press + " Send: refused in plain words, the newer Send stays on disk",
              disk() === newer && seen[0] !== "" && !/409|FAILED \(|^Sent/.test(seen[0]) && !seen[1] && seen[2],
              JSON.stringify([seen, disk() === newer]));
          }
          await old.close();
          await page.bringToFront();
          /* a script rewriting the file is not another window: the next Send is taken */
          await open(page);
          const state = path.join(job.reel, board + ".state.json");
          fs.writeFileSync(state, fs.readFileSync(state, "utf8") + "\n");
          await page.click("#send");
          await page.waitForSelector("#sent-panel:not([hidden])").catch(() => {});
          const took = await page.evaluate(() => !document.querySelector("#board-stale") &&
            !document.querySelector("#sent-panel").hidden);
          check(board + " after a script rewrote the file: Send is taken", took, "refused");
        }
      } catch (e) {
        check(board + " runs", false, String(e.message).split("\n")[0] + (errors.length ? " | " + errors[0] : ""));
        await shot(page, board + "-broke");
      }
      await page.close();
    }
    for (const board of Object.keys(job.boards)) {
      const page = await browser.newPage();
      page.setDefaultTimeout(8000);
      try {
        await page.setViewport({width: 420, height: 800});
        await page.goto(job.base + "/editor/hub/?reel=reel-01", {waitUntil: "load"});
        await page.waitForFunction("window.Hub && Hub.ready");
        await page.$eval("#tab-" + board, e => e.click());
        const frame = await (await page.waitForSelector("#panel iframe[src*='/editor/" + board + "/']")).contentFrame();
        await frame.waitForSelector(".top-strip");
        await sleep(600);
        const seen = await frame.evaluate(() => {
          const s = document.querySelector("#strip"), r = document.querySelector("#send").getBoundingClientRect();
          return [s.classList.contains("ts-inhub"), Math.round(s.getBoundingClientRect().height),
            r.top >= 0 && r.bottom <= innerHeight];
        });
        await shot(page, board + "-hub");
        check(board + " in the hub: one small line, button inside the frame", seen[0] && seen[1] <= 60 && seen[2], JSON.stringify(seen));
      } catch (e) { check(board + " in the hub runs", false, String(e.message).split("\n")[0]); }
      await page.close();
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify({lines}));
})().catch(e => { console.error(e.stack); process.exit(1); });
