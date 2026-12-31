"use strict";
let DATA, CUR, TAB = null, layoutState = {}, queue = Promise.resolve();
const Hub = window.Hub = {ready: false, pending: 0};
const $ = id => document.getElementById(id), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const current = () => DATA.reels.find(r => r.id === CUR);
const part = () => DATA.parts[current().part];
const ago = at => !at ? "never" : Math.max(0, Math.round((Date.now() - new Date(at).getTime())/60000)) + " min ago";
const skillLabels = {captions:"Create captions", cover:"Pick a cover", qa:"Run QA", broll:"Add your clips", trial:"Create a trial version", style:"Save this style", styles:"My styles", health:"Check my editor", goldmine:"Run Goldmine", handoff:"Hand off to your editor"};
// The same three words as the side panel.
const STATE = {you: "Your turn", claude: "Claude is working", done: "Done"};
// Each part's short name inside step 5.
const SUB = {beatmap: "Pictures", sketches: "Opening look", motionreview: "Watch it move"};
// Boards made from an older cut: what the user calls them, and the words to type for a fresh one.
const STALE = {"beat-map": ["The pictures", "update What's on screen for the new cut"],
  "tweak-board": ["The listening screen", "rebuild the Tweak Board for the new cut"],
  "sound-board": ["The sound screen", "rebuild the Sound Board for the new cut"]};
// A link names a reel and a board: applied once that reel shows up, then left where it is.
const asked = new URLSearchParams(location.search);
let wanted = asked.get("board") ? {reel: asked.get("reel"), board: asked.get("board"), view: asked.get("view")} : null;
let linked = false, layoutRead = false;
// A working note older than this means whoever wrote it is gone (logic.ts WORKING_MS).
const working = r => r.working && Date.now() - r.working.beat < 120000 ? r.working.what : "";
// Untouched for a week and not posted: no turn to claim.
const older = r => r.idle && !r.finished && !working(r);
const stateOf = r => working(r) ? "claude" : r.finished ? "done" : r.idle ? "" : "you";
const adjustments = {};
let fullScroll = [0, 0], fullRegions = [], fullEntry = 0, fullExit = null, finishExit, fullSteps = "", opener = "";
const isFull = () => document.body.dataset.boardview === "full";
function address() {
  const url = new URL(location);
  if (CUR) url.searchParams.set("reel", CUR); else url.searchParams.delete("reel");
  if (TAB) url.searchParams.set("board", TAB); else url.searchParams.delete("board");
  if (isFull()) url.searchParams.set("view", "full"); else url.searchParams.delete("view");
  history.replaceState(history.state, "", url);
}
function boardFor(s) {
  // action ids are the Cockpit's; tab.stages belongs to the board's owning skill. A step carries its first part's id.
  if (s.id === "master" || s.id === "post") return "review";
  return DATA.boards.find(b => b.id.replace(/-board$/, "").replace(/-/g, "") === s.id)?.id ||
    DATA.boards.find(b => b.stages.includes(s.id))?.id;
}
const isBuilt = id => id === "review" || DATA.boards.some(b => b.id === id && b.built);
const boardLabel = id => id === "review" ? "Final check" : DATA.boards.find(b => b.id === id)?.label || "";
// The board's own name, small beside the step's name (drawn by the style sheet, so the name itself stays the label).
const ALSO = {"cut-board": "Cut Board", "tweak-board": "Tweak Board", "grade-board": "Grade Board", "beat-map": "Beat Map",
  "sketches": "Sketches", "motion-review": "Motion review", "look-picker": "Look Picker", "sound-board": "Sound Board",
  "cover-picker": "Cover Picker", "review": "Master review"};
// Something to show: without its files a board is one calm screen, so the hub does not offer it.
const boardReady = id => !!current().boards[id]?.ready;
// What to type when Claude has not made the next board yet (the Cockpit's own phrases).
const MAKE = {"cut-board": "Open my Cut Board for ", "tweak-board": "Open my Tweak Board for ", "beat-map": "Open What's on screen for ",
  "motion-review": "Open my Motion review for ", "sound-board": "Open my Sound Board for ", "review": "Render the master for "};
// When a step that has not come yet will.
const WHEN = ["", "After your recording", "After your cut", "Optional", "After your cut is set", "After your pictures are in", "After the sound"];
const also = id => ALSO[id] ? ` data-also="${ALSO[id]}"` : "";
// The board a step's row opens: the step's first. The main button and the small ones go to its other parts.
const rowBoard = i => boardFor(DATA.stages[i]);
// The step an open board belongs to, so the marked step is the screen on show.
function stepOfBoard(id) {
  if (id === "review" || id === "cover-picker" || id === "trials") return DATA.stages.length - 1;
  if (id === "look-picker") return 4;
  return DATA.parts.find(p => boardFor(p) === id)?.step ?? -1;
}
function drawFullBar() {
  const r = current(), here = stepOfBoard(TAB);
  $("fullreel").textContent = r.title;
  $("fullboard").textContent = boardLabel(TAB);
  $("fullboard").dataset.also = ALSO[TAB] || "";
  const steps = DATA.stages.map((s, i) => {
    const state = i === r.cur && !r.finished ? "current" : r.done[i] ? "done" : "to do";
    return `<button type="button" data-step="${i}" ${isBuilt(rowBoard(i)) ? "" : "disabled"} class="${r.done[i] ? "done" : ""}" ${i === here ? 'aria-current="step"' : ""} title="${esc(s.name)}" aria-label="Step ${i+1} of ${DATA.stages.length}: ${esc(s.name)}, ${state}"><span>${i+1}</span>${r.done[i] ? '<span aria-hidden="true">&#10003;</span>' : ""}</button>`;
  }).join("");
  // A data refresh must not replace a focused step button.
  if (fullSteps !== steps) {
    const focused = document.activeElement?.closest("#fullsteps button")?.dataset.step;
    $("fullsteps").innerHTML = steps;
    fullSteps = steps;
    if (focused != null) $("fullsteps").querySelector(`[data-step="${focused}"]`)?.focus({preventScroll:true});
  }
}
// A board inside the hub has no top row of its own: its whose-turn word shows in the slim bar (and the board's heading).
const TURN = {you: "Your turn", claude: "Claude is working", done: "Done"};
Hub.turn = key => ["fullstate", "boardstate"].forEach(id => {
  if (key === "you" && current() && older(current())) key = "";   // a board of a reel nobody has touched: no one's turn
  if (key === "you" && current() && stepOfBoard(TAB) > current().cur) key = "";   // a later step opened early: its turn has not come
  $(id).className = "chip-state " + (key || "");
  $(id).textContent = TURN[key] || "";
});
Hub.back = () => { if (isFull()) leaveFull(); else scrollTo(0, 0); };
function boardEscape(e) {
  if (e.key !== "Escape" || e.defaultPrevented || !isFull()) return;
  if (e.target.closest?.('dialog[open], [role="dialog"], input, textarea, select')) return;   // or they are typing
  e.preventDefault(); leaveFull();
}
function listenFrame() {
  const frame = $("panel").querySelector("iframe");
  if (!frame?.dataset.loaded) return;
  try { frame.contentDocument?.addEventListener("keydown", boardEscape); } catch (_) { /* same origin boards only */ }
}
function boardFieldFocused() {
  const frame = $("panel").querySelector("iframe");
  return document.activeElement === frame;
}
async function enterFull(push = true) {
  if (fullExit) await fullExit;
  if (isFull() || !$("panel").querySelector("iframe")) return;
  fullScroll = [scrollX, scrollY];
  if (push) history.pushState({boardview:"full", hubFull:++fullEntry}, "");
  document.body.style.setProperty("--hub-scroll", -fullScroll[1] + "px");
  document.body.dataset.boardview = "full";
  $("fullbar").hidden = false;
  $("fullview").setAttribute("aria-pressed", "true");
  // Inert only siblings along the panel's ancestor chain, never the live iframe's ancestors.
  for (let node = $("panel"); node !== document.body; node = node.parentElement) {
    for (const sibling of node.parentElement.children) {
      if (sibling === node || sibling === $("fullbar") || sibling === $("delivery") || sibling.inert) continue;
      sibling.inert = true; sibling.setAttribute("data-full-hidden", ""); fullRegions.push(sibling);
    }
  }
  history.scrollRestoration = "manual";
  drawFullBar(); listenFrame(); address();
  $("fullback").focus({preventScroll:true});
}
function restoreFullScroll() {
  scrollTo(...fullScroll);
  // Back to what was pressed; opened from an address, to that board's step (the board itself is put away).
  [opener, "#fullview", `#steps [data-open="${TAB}"]`, "#steps button[data-open]:not([disabled])"]
    .map(q => q ? document.querySelector(q) : null).find(e => e?.checkVisibility())?.focus({preventScroll:true});   // no opener is "", not an element
}
function leaveFull(back = true) {
  if (!isFull()) return fullExit;
  delete document.body.dataset.boardview;
  document.body.style.removeProperty("--hub-scroll");
  for (const region of fullRegions) { region.inert = false; region.removeAttribute("data-full-hidden"); }
  fullRegions = [];
  $("fullbar").hidden = true;
  $("fullview").setAttribute("aria-pressed", "false");
  restoreFullScroll();
  if (back && history.state?.boardview === "full" && history.state?.hubFull === fullEntry && fullEntry > 0) {
    fullExit = new Promise(resolve => { finishExit = resolve; });
    history.back();
  } else address();
  return fullExit;
}
addEventListener("popstate", () => {
  const exiting = isFull() || !!fullExit;
  if (isFull()) leaveFull(false);
  address();
  if (exiting) restoreFullScroll();
  if (finishExit) { const done = finishExit; finishExit = null; fullExit = null; done(); }
});
document.addEventListener("keydown", boardEscape);
$("fullview").onclick = () => enterFull();
$("fullback").onclick = () => leaveFull();

function pending(fn) {
  Hub.pending++;
  // Serialize whole-list Sends, including rapid double clicks. Re-read disk before each append.
  const work = queue.catch(() => {}).then(fn);
  queue = work.finally(() => { Hub.pending--; });
  return queue;
}
document.addEventListener("editor-controls-change", e => { $("controls").value = e.detail; });
if (window.BoardClient?.controls) $("controls").value = BoardClient.controls.mode();  // resolved before this script ran
$("controls").onchange = async e => {
  const value = e.target.value;
  try { localStorage.setItem("editor-controls", value); } catch (_) { /* blocked storage */ }
  BoardClient.controls.apply();
  await append(CUR || DATA.state_reel, "hub-requests.json", {kind:"controls", value, at:new Date().toISOString()});
};
function applyLayout(layout) {
  document.body.dataset.layout = layout === "full" ? "full" : "guided";
  $("layout").setAttribute("aria-pressed", String(layout === "full"));
}
async function saveLayout() {
  const state = {...layoutState, layout: document.body.dataset.layout === "full" ? "guided" : "full"};
  applyLayout(state.layout);
  await pending(async () => {
    try {
      const old = await HubIO.json(HubIO.base(DATA.state_reel) + "hub.state.json", {});
      Object.assign(state, old, {layout: state.layout});
      const res = await fetch(HubIO.base(DATA.state_reel) + "__state?name=hub", {method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(state)});
      if (!res.ok) throw new Error("State was not saved");
      layoutState = state; HubIO.status("Workspace view saved.");
    } catch (_) { HubIO.failed(DATA.state_reel, "hub.state.json", state); }
  });
}
async function append(reel, name, entry) {
  return pending(async () => {
    let body = [entry];
    try {
      const previous = await HubIO.json(HubIO.base(reel) + name, []);
      if (!Array.isArray(previous)) throw new Error("Saved list is not readable");
      const list = previous.concat(entry);
      body = list;
      await HubIO.send(reel, name, list);
      $("fallback").hidden = true; HubIO.status("Sent to Claude.");
      if (reel === CUR) await drawSaved(reel);
      return true;
    } catch (_) { HubIO.failed(reel, name, body); return false; }
  });
}

function drawWall() {
  const reels = DATA.reels;
  const ordered = reels.filter(r => !older(r)).sort((a, b) => !!a.finished - !!b.finished);   // done ones drop below the open ones
  $("reels-sum").textContent = `All my reels (${reels.length})`;
  const line = r => r.finished ? "Done" : r.ready_to_post ? "Ready to post" : `Step ${r.cur+1} of ${DATA.stages.length}: ${DATA.stages[r.cur].name}`;
  drawOlder(reels.filter(older).sort((a, b) => b.activity - a.activity));
  $("wall").innerHTML = ordered.map(r => `<button class="rc" data-reel="${esc(r.id)}" data-wait="${stateOf(r)}" aria-current="${r.id===CUR}">
    <span class="thumb">${r.frames[0] ? `<img src="${esc(r.frames[0])}" alt="">` : ""}${r.render_url ? `<video muted loop playsinline preload="none" src="${esc(r.render_url)}"></video>` : ""}</span>
    <span class="txt"><span class="ttl">${esc(r.title)}</span><span class="stg">${esc(line(r))}</span><span class="tag ${stateOf(r)}">${STATE[stateOf(r)]}</span></span></button>`).join("") ||
    (reels.length ? "" : '<p class="hint">Your next reel shows up here once its folder is in videos.</p>');
  $$("#wall .rc").forEach(el => {
    const v = el.querySelector("video"), th = el.querySelector(".thumb");
    if (!v || reduced) return;
    const on = () => v.play().then(() => th.classList.add("playing")).catch(() => {});
    const off = () => { v.pause(); th.classList.remove("playing"); };
    el.addEventListener("mouseenter", on); el.addEventListener("mouseleave", off);
    el.addEventListener("focus", on); el.addEventListener("blur", off);
  });
}
let justPosted = [];   // what the last press marked, so it can be taken back
function drawOlder(reels) {
  const when = at => new Date(at).toLocaleDateString(undefined, {day: "numeric", month: "short",
    ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : {year: "numeric"})});
  const many = reels.length > 1;
  const html = (reels.length ? `<h3>Older reels</h3><ul>${reels.map(r => `<li><button type="button" class="old" data-reel="${esc(r.id)}" aria-current="${r.id===CUR}">${esc(r.title)}<small>${r.activity ? `Last worked on ${esc(when(r.activity))}` : "Nothing in it yet"}</small></button><button type="button" class="btn" data-posted="${esc(r.id)}">This one is posted</button></li>`).join("")}</ul>` : "") +
    (many ? `<button type="button" class="btn" id="all-posted">All ${reels.length} of these are posted</button>` : "") +
    (justPosted.length ? `<button type="button" class="btn" id="undo-posted">Undo: ${justPosted.length === 1 ? "that one is" : `those ${justPosted.length} are`} not posted</button>` : "");
  // A refresh must not replace a button that has focus.
  if ($("older").dataset.html !== html) { $("older").innerHTML = html; $("older").dataset.html = html; }
}
// The one place a reel is marked: the list's presses, "All of these", Undo, and the open reel's own buttons.
async function setPosted(ids, done, link = "") {
  await pending(async () => {
    const now = new Date(), two = n => String(n).padStart(2, "0");
    const body = done ? {done, date: `${now.getFullYear()}-${two(now.getMonth()+1)}-${two(now.getDate())}`, link, note: ""} : {done};
    for (const reel of ids) {
      try { await HubIO.send(reel, "reel-done.json", body); }
      catch (_) { HubIO.failed(reel, "reel-done.json", body); return; }
    }
    $("fallback").hidden = true;
    justPosted = done ? ids : [];
    HubIO.status(!done ? "Reopened." : ids.length > 1 ? `Marked ${ids.length} reels as posted.` : "Marked as posted.");
  });
  await load();
}
function hintFor(r, s) {
  if (s.id === "sound" && !r.sound_pass_ran && r.sound_pack_installed)
    return "No sound pass yet. The sound pass is next: Claude adds effects and music from your starter pack, then you listen to them here.";
  if (s.id === "sound" && r.sound_board === false && (!r.sound_pack_installed || r.sound_voice_only))
    return "There are no sounds to check because this reel's sound is voice only. Ask Claude for sound effects or music to add some.";
  return s.hint;
}
/** The words of the next thing and its one button. */
function nextThing(r) {
  const s = part(), n = `${r.cur+1} of ${DATA.stages.length}`, step = DATA.stages[r.cur].name, busy = working(r);
  const copy = (text, label = "Copy what to type") => `<button class="btn primary main" data-copy="${esc(text)}">${esc(label)}</button>`;
  const open = (id, label) => isBuilt(id) && boardReady(id) ? `<button class="btn primary main" data-open="${esc(id)}">${esc(label)}</button>`
    : MAKE[id] ? copy(MAKE[id] + r.id) : "";
  if (busy) return {over: `Step ${n}: ${step}`, head: busy, what: "Claude is working. Nothing for you to do right now.", button: ""};
  if (r.finished) return {over: "All done", head: "This reel is done", what: r.posted?.date ? `Posted ${r.posted.date}.` : "Marked as posted.",
    button: open("review", "Watch it"), extra: '<button class="btn" data-skill="style">Save this style</button>'};
  // A Send from a screen made on an older cut is not asked for: the screen comes first.
  if (r.open_sends.some(x => !r.stale.includes(boardFor({id: x.board})))) return {over: `Step ${n}: ${step}`, head: "Your Send is ready for Claude",
    what: "Type go in the chat and Claude picks it up. Nothing happens until then.", button: copy("go", "Copy the word: go")};
  const unmade = s.id === "sound" && r.sound_board === false;
  const bid = unmade ? null : boardFor(s);
  if (bid && r.stale.includes(bid)) return {over: `Next, step ${n}`, head: "Your cut changed",
    what: `This screen was made from an older cut. Type this in the chat: ${STALE[bid][1]}`, button: copy(STALE[bid][1]),
    extra: boardReady(bid) ? `<button class="btn" data-open="${esc(bid)}">Open it anyway</button>` : ""};
  // The same words as the side panel's button, so there is always something to type.
  const button = s.id === "record" ? copy(`edit ${r.id}`) : s.id === "post" ? open("review", "Watch or post it")
    : unmade ? copy(`Go ahead with the sound for ${r.id}`) : s.id === "master" ? copy(MAKE.review + r.id)
    : bid ? open(bid, `Open ${boardLabel(bid)}`) : "";
  return {over: r.ready_to_post ? "Ready to post" : `Next, step ${n}`, head: r.again ? "Your cut changed" : s.head,
    what: r.again || hintFor(r, s), button};
}
function stepLine(r, i) {
  if (DATA.parts.some(p => p.step === i && r.stale.includes(boardFor(p)))) return "Made from an older cut";
  if (i === r.cur && !r.finished) return STATE[stateOf(r)] || "Next";
  if (!r.done[i]) return WHEN[i];
  // Done with nothing to look at: it was settled by talking to Claude.
  if (rowBoard(i) && !boardReady(rowBoard(i))) return "Done in the chat";
  if (i === 1 && r.seconds) return `Done. ${r.seconds} seconds`;
  if (i === 3 && r.colour) return `Done. You picked ${r.colour}`;
  if (i === 6 && r.posted?.date) return `Done. Posted ${r.posted.date}`;
  return "Done";
}
function subSteps(r, i) {
  if (!(i === r.cur || r.done[i])) return "";
  if (i === DATA.stages.length - 1) {
    const cover = DATA.boards.find(b => b.stages.includes("cover"));
    return cover && cover.built && boardReady(cover.id) ? `<div class="subs"><button type="button" class="chip" data-open="${esc(cover.id)}">${r.cover_url ? "Change your cover" : "Pick your cover"}</button></div>` : "";
  }
  if (i !== 4) return "";
  // The opening look shows only when Claude drew one to pick.
  const parts = DATA.stages[i].parts.filter(n => boardReady(boardFor(DATA.parts[n])));
  return parts.length && `<div class="subs">${parts.map(n => {
    const p = DATA.parts[n], id = boardFor(p);
    return `<button type="button" class="chip" data-open="${esc(id)}" ${isBuilt(id) ? "" : "disabled"} ${n === r.part && !r.finished ? 'aria-current="step"' : ""}>${r.past[n] ? "&#10003; " : ""}${esc(SUB[p.id] || p.name)}</button>`;
  }).join("")}</div>` || "";
}
function drawHead() {
  const r = current(), state = stateOf(r);
  $("rhead").innerHTML = `<h1>${esc(r.title)}</h1>${["resolve","mcp"].includes(DATA.config.nle) ? `<p id="nle">edits in ${esc(DATA.config.nle)}</p>` : ""}`;
  $("baton").className = "chip-state " + state;
  $("baton").textContent = STATE[state] || "";
  const next = nextThing(r);
  $("move").innerHTML = `<p class="over">${esc(next.over)}</p><h2>${esc(next.head)}</h2><p class="what">${esc(next.what)}</p>`;
  const act = next.button + (next.extra || "");
  // A refresh must not replace a button that has focus.
  if ($("mainact").dataset.html !== act) { $("mainact").innerHTML = act; $("mainact").dataset.html = act; }
  $("steps").innerHTML = DATA.stages.map((st, i) => {
    const bid = rowBoard(i), can = !!bid && isBuilt(bid) && boardReady(bid), now = i === r.cur && !r.finished;
    return `<li class="${r.done[i] ? "done" : ""} ${now ? "now" : ""}"><button type="button" class="step" ${bid ? `id="tab-${esc(bid)}" data-open="${esc(bid)}"` : ""} ${can ? "" : "disabled"} ${now ? 'aria-current="step"' : ""}><span class="n">${r.done[i] ? "&#10003;" : i+1}</span><span class="lb">${esc(st.name)}<small>${esc(stepLine(r, i))}</small></span><span class="open">${can && (r.done[i] || now) ? "Open" : ""}</span></button>${subSteps(r, i)}</li>`;
  }).join("");
  const blocks = r.blocks;
  const old = r.stale.filter(b => !next.what.includes(STALE[b][1]));
  $("attention-card").hidden = !blocks.length && !old.length;
  $("attention").innerHTML = old.map(b => `<li>${esc(STALE[b][0])} came from an older cut. Type in the chat: ${esc(STALE[b][1])}</li>`).join("") +
    blocks.map(b=>`<li>${esc(b.msg)}${b.where ? " · " + esc(typeof b.where === "string" ? b.where : JSON.stringify(b.where)) : ""}</li>`).join("");
  const v = $("vid"), src = r.play_url || "", poster = r.cover_url || r.frames[0] || "";
  if ((v.getAttribute("src") || "") !== src) {
    if (src) v.src = src; else { v.removeAttribute("src"); v.load(); }
    v.controls = false; $("next").classList.remove("playing"); $("playtime").textContent = "\u25B6";
  }
  if (poster) v.poster = poster; else v.removeAttribute("poster");
  $("picture").hidden = !src && !poster;
  $("vidcap").textContent = r.play_label || "";
  $("play").hidden = !src || v.controls;
  const cover = DATA.boards.find(b=>b.stages.includes("cover"));
  $("coverbox").innerHTML = (r.cover_url ? `<img src="${esc(r.cover_url)}" alt="Your cover">` : "") +
    `<button class="btn" ${cover && boardReady(cover.id) ? `data-open="${esc(cover.id)}"` : 'data-skill="cover"'}>${r.cover_url ? "Change your cover" : "Pick your cover"}</button>${cover && !cover.built ? '<p class="hint">Cover Picker is not built yet</p>' : ""}`;
  drawPosted(r);
  $("actions").innerHTML = ["captions", "cover", "qa", "broll", "trial"].map(k=>`<button class="act" data-skill="${k}">${skillLabels[k]}</button>`).join("");
  if (["resolve", "mcp"].includes(DATA.config.nle)) {
    const choices = DATA.config.nle === "resolve" ? ["DaVinci Resolve", "Another editor (files)"] : ["Another editor (files)"];
    $("actions").insertAdjacentHTML("beforeend", `<label for="handoff-editor">Your editor</label><select id="handoff-editor">${choices.map(c=>`<option>${esc(c)}</option>`).join("")}</select><button class="act" data-skill="handoff">${skillLabels.handoff} · Send</button>`);
    $("handoff-editor").value = adjustments[CUR]?.handoffEditor || choices[0];
    $("handoff-editor").onchange = e => { (adjustments[CUR] ||= {}).handoffEditor = e.target.value; };
  }
}
function drawPosted(r) {
  const box = $("posted-box"), key = `${r.id}|${r.finished}|${r.posted?.date || ""}`;
  if (box.dataset.key === key) return;   // a refresh must not wipe a link being typed
  box.dataset.key = key;
  const link = r.posted?.link || "";
  box.innerHTML = r.finished
    ? `<p>Marked posted${r.posted?.date ? " on " + esc(r.posted.date) : ""}.</p>${/^https?:\/\//i.test(link) ? `<p><a href="${esc(link)}">${esc(link)}</a></p>` : link ? `<p>${esc(link)}</p>` : ""}${r.posted?.note ? `<p>${esc(r.posted.note)}</p>` : ""}<button class="btn" id="reopen">Reopen this reel</button>`
    : '<p class="hint">Posted it already? This moves the reel to Done.</p><label for="posted-link">Link to the post (you can leave this empty)</label><input id="posted-link" type="url"><button class="btn" id="posted">This one is posted</button>';
}
const markPosted = done => setPosted([CUR], done, done ? $("posted-link").value.trim() : "");
function drawTabs() {
  const tabs = DATA.boards;
  const inRows = new Set(DATA.stages.map((s, i) => rowBoard(i)));
  const link = (id, label, built) => `<a id="${inRows.has(id) ? "all" : "tab"}-${esc(id)}" data-board="${esc(id)}"${also(id)} class="${boardReady(id) ? "" : "later"}" aria-current="${TAB===id}" ${built ? `href="/editor/${id === "review" ? "hub/review.html" : encodeURIComponent(id) + "/"}?reel=${encodeURIComponent(CUR)}"` : 'aria-disabled="true"'}>${esc(label)}${built ? "" : " · not built yet"}</a>`;
  $("tabs").innerHTML = tabs.map(b => link(b.id, b.label, b.built)).join("") + link("review", "Final check", true);
  if (TAB) openBoard(TAB);
}
function openBoard(id) {
  const r = current(), b = id === "review" ? {id, label:"Final check", built:true} : DATA.boards.find(b=>b.id===id);
  if (!b) return;
  if (!b.built) leaveFull();
  TAB = id;
  $$("#tabs [data-board]").forEach(el => el.setAttribute("aria-current", String(el.dataset.board === id)));
  const full = $("fullview"), panel = $("panel"); full.hidden = !b.built;
  $("boards").hidden = false;
  $("boardname").textContent = b.label;
  $("boardname").dataset.also = ALSO[id] || "";
  if (!b.built) { panel.innerHTML = `<p class="empty">${esc(b.label)} is not built yet.</p>`; }
  else {
    const path = id === "review" ? "/editor/hub/review.html" : "/editor/" + encodeURIComponent(id) + "/";
    const src = path + "?reel=" + encodeURIComponent(CUR);
    // Preserve the board and its unsaved work whenever its URL is unchanged.
    // The new board says whose turn it is; until then the bar says nothing.
    if (panel.querySelector("iframe")?.getAttribute("src") !== src) Hub.turn("");
    if (panel.querySelector("iframe")?.getAttribute("src") !== src)
      panel.innerHTML = `<div class="frame"><iframe src="${esc(src)}" title="${esc(b.label)}"></iframe></div>`;
    // Listen once the board has loaded: reading a new frame's document before then swaps the page it starts on.
    panel.querySelector("iframe").onload = e => { e.currentTarget.dataset.loaded = "true"; listenFrame(); };
  }
  const stamps = r.boards[id];
  const sent = stamps ? Math.max(0, ...Object.values(stamps.sends).filter(v=>v!=null)) : 0;
  $("bhint").textContent = (r.stale.includes(id) ? `This screen was made from an older cut. Type in the chat: ${STALE[id][1]}. ` : "") +
    `${b.label}${b.built ? " saves as you work" : " is not built yet"} · last auto-save ${ago(stamps?.saved_at)} · last sent ${ago(sent)}`;
  drawAdjust();
  drawFullBar(); address();
}
function drawAdjust() {
  const r=current(), a=adjustments[CUR] || (adjustments[CUR]={pause:0.28,music:-18,duck:true,look:"",strength:0.6});
  const stages=DATA.boards.find(b=>b.id===TAB)?.stages || [part().id];
  let kind=stages.includes("grade") ? "grade" : stages.includes("sound") ? "sound" : stages.includes("cut") ? "cut" : null;
  $("adjust").dataset.kind = kind || "";
  const field=(label,key,min,max,step)=>`<label class="field">${label}<input type="range" data-adjust="${key}" min="${min}" max="${max}" step="${step}" value="${a[key]}"><output data-output="${key}">${a[key]}</output></label>`;
  fill("adjust", (kind === "grade" ? `<label>Look<select data-adjust="look"><option value="">Choose a look</option>${["none","natural","warm","punchy","soft-matte","mono"].map(l=>`<option value="${l}" ${a.look===l ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>${field("Strength", "strength",0,1,0.05)}<p class="hint">Ask for a look; the Grade Board shows the real colour.</p>` :
    kind === "sound" ? `${field("Music level (lower is quieter)","music",-30,-6,1)}<label><input type="checkbox" data-adjust="duck" ${a.duck ? "checked" : ""}> Lower the music while you talk</label>` :
    kind === "cut" ? field("Pause after commas (seconds)","pause",0.20,0.40,0.01) : '<p class="hint">Open a board for its controls.</p>') +
    (kind ? `<button class="btn" id="adjust-send" ${kind==='grade'&&!a.look ? "disabled" : ""}>Send adjustment</button>` : ""));
}
async function drawSaved(reel) {
  const [notes, requests] = await Promise.all([HubIO.json(HubIO.base(reel)+"reel-notes.json",[]),HubIO.json(HubIO.base(reel)+"hub-requests.json",[])]);
  if (reel !== CUR) return;
  $("note-list").innerHTML = (Array.isArray(notes) ? notes : []).map(n=>`<li>${esc(n.kind || "Note")} · ${Math.floor(n.at||0)}s · ${esc(n.text)}</li>`).join("") || '<li class="empty">No notes yet.</li>';
  $("queue").innerHTML = (Array.isArray(requests) ? requests : []).slice().reverse().map(q=>`<li>${esc(q.ask || (q.kind === "controls" ? "Controls: " + q.value : ""))}<small>Sent · ${esc(ago(q.at))}</small></li>`).join("") || '<li class="empty">Nothing sent yet.</li>';
}
function drawPages() {
  fill("styles", (DATA.styles || []).map(s=>`<form data-style-id="${esc(s.id)}"><p>${esc(s.label)}${s.default ? " (default)" : ""}</p><label class="dfield" for="style-${esc(s.id)}">New name for ${esc(s.label)}<input id="style-${esc(s.id)}" name="label" type="text" size="12" maxlength="40" value="${esc(s.label)}" required></label><button class="btn" type="submit">Rename</button>${s.default ? "" : '<button class="btn" type="button" data-style-action="default">Make default</button>'}${s.auto && (s.auto.ready || s.auto.on) ? `<button class="btn" type="button" data-style-action="auto" aria-pressed="${!!s.auto.on}" aria-label="Auto edit for ${esc(s.label)}">Auto edit: ${s.auto.on ? "On" : "Off"}</button>` : `<small>Auto edit unlocks after ${esc(s.auto ? s.auto.threshold : 3)} smooth reels (${esc(s.auto ? s.auto.good_in_a_row : 0)} so far)</small>`}</form>`).join("") || '<p class="empty">No saved styles yet.</p>');
  const health = DATA.health;
  $("health-list").innerHTML = health.map(h=>{
    if (typeof h === "string") { const m=h.match(/^STATUS (\S+) (ok|warn|missing) (.*)$/); h=m ? {component:m[1],level:m[2],detail:m[3]} : {detail:h}; }
    return `<li><span class="word" data-state="${h.matters === false ? "optional" : esc(h.level)}">${h.matters === false ? "Optional" : esc(({ok:"✓ OK",warn:"⚠ Needs a look",missing:"✗ Missing"})[h.level] || "Check")}</span><div><b>${esc(h.label || h.component)}</b><span class="dt">${esc(h.detail)}</span>${h.fix ? `<span class="dt">${esc(h.fix)}</span>` : ""}</div></li>`;
  }).join("") || '<li>No health check yet. Ask Claude to check my editor.</li>';
  $("healthwarn").hidden = !health.some(h=>typeof h === "string" ? / (warn|missing) /.test(h) : h.matters !== false && h.level !== "ok");
  const gold = DATA.goldmine;
  $("gold-data").innerHTML = gold ? `<p>From n = ${esc(gold.n)} reels · ${esc(gold.breakouts)} breakouts</p><table><thead><tr><th>Breakout</th><th>Compared with baseline</th><th>Comment rate</th></tr></thead><tbody>${gold.ranking.map((x,i)=>`<tr><td>${esc(x.title || x.label || (x.handle ? "@"+String(x.handle).replace(/^@+/, "") : "") || "Breakout "+(i+1))}</td><td>${x.benchmark_x == null ? "Not enough baseline reels" : esc(typeof x.benchmark_x === "number" ? x.benchmark_x.toFixed(x.benchmark_x >= 10 ? 0 : 1) : x.benchmark_x)+"×"}</td><td>${x.comment_rate == null ? "Not measured" : esc(typeof x.comment_rate === "number" ? (x.comment_rate*100).toFixed(2)+"%" : x.comment_rate)}</td></tr>`).join("")}</tbody></table><p class="writes">CTA comment rates are upper bounds.</p>` : '<div class="empty"><b>No Goldmine run yet.</b> A run uses your SocialCrawl credits; Claude shows the cost and asks first.</div>';
}
const drafts = {};   // typed for a reel and not sent yet
/** A refresh must not wipe what is being typed, picked or dragged. */
function fill(id, html) {
  const el = $(id);
  if (el.dataset.html === html || el.contains(document.activeElement)) return false;
  el.innerHTML = html; el.dataset.html = html;
  return true;
}
async function selectReel(id) {
  if (!DATA.reels.some(r=>r.id===id)) return;
  const changed=CUR!==id;
  if (changed) await leaveFull();
  const typed = () => [$("note").value, $("request-detail").value, $("posted-link")?.value || ""];
  if (changed && CUR) drafts[CUR] = typed();
  if (changed) [$("note").value, $("request-detail").value] = drafts[id] || ["", "", ""];
  CUR=id;
  $("error").hidden=true; $("work").hidden=false;
  if (changed) { TAB=null; linked=false; $("panel").innerHTML=""; $("boards").hidden=true; }
  address();
  drawWall(); drawHead(); drawTabs(); drawAdjust();
  if (changed && $("posted-link")) $("posted-link").value = drafts[id]?.[2] || "";
  await drawSaved(id);
}
function request(skill) {
  if (!current()) { HubIO.status("Add a reel folder before sending a request."); return; }
  const reel=CUR, a=adjustments[reel] || {}, details=$("request-detail").value.trim();
  if (["trial","broll"].includes(skill) && !details) { $("advanced-request").open=true; $("request-detail").focus(); HubIO.status("Add the details, then send."); return; }
  const ask=skill === "goldmine" ? "Run Goldmine for my niche. Show me the SocialCrawl credit cost and ask before spending anything." :
    skill === "health" ? "Check my editor and fix what's missing." : `${skillLabels[skill] || "Adjust " + skill} for ${reel}.${details ? " " + details : ""}`;
  const entry={at:new Date().toISOString(),reel,skill,ask,choices:{...a}};
  if (skill === "handoff") {
    if (!["resolve", "mcp"].includes(DATA.config.nle)) return;
    const editor = $("handoff-editor").value;
    entry.choices = {editor};
    entry.ask = `${skillLabels.handoff} for ${reel}: ${editor}.${details ? " " + details : ""}`;
  }
  return append(reel,"hub-requests.json",entry);
}
function requestStyle(form, action) {
  if (!current()) { HubIO.status("Add a reel folder before sending a request."); return; }
  const style = DATA.styles.find(s=>s.id===form.dataset.styleId), id = style.id;
  const label = action === "rename" ? form.elements.label.value.trim() : style.label;
  if (!label) { form.elements.label.focus(); return; }
  if (action === "auto") {
    const on = !style.auto.on, ask = `Turn Auto edit ${on ? "on" : "off"} for ${style.label}`;
    return append(CUR,"hub-requests.json",{at:new Date().toISOString(),reel:CUR,skill:"styles",ask,choices:{action,id,label,on}});
  }
  const ask = action === "rename" ? `Rename ${style.label} to ${label}` : `Make ${style.label} my default`;
  return append(CUR,"hub-requests.json",{at:new Date().toISOString(),reel:CUR,skill:"styles",ask,choices:{action,id,label}});
}
function route() {
  const page=["health","goldmine"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "reels";
  ["reels","health","goldmine"].forEach(k=>$("v-"+k).hidden=k!==page);
  $$(".views a").forEach(a=>a.setAttribute("aria-current",a.hash==="#"+page ? "page" : "false"));
}
async function load() {
  try {
    const previous = DATA?.reels.find(r => r.id === CUR), previousBoard = previous && boardFor(DATA.parts[previous.part]);
    const requested = CUR || new URLSearchParams(location.search).get("reel");
    const next=await HubIO.json("/editor/hub/hub-data.json?reel=" + encodeURIComponent(requested || ""));
    if (requested && (!next || Array.isArray(next.reels) && !next.reels.some(r => r.id === requested))) {
      CUR=requested; DATA=next || {reels:[]};
      await leaveFull(false);
      $("work").hidden=true; $("panel").innerHTML=""; $("fullview").hidden=true;
      $("error").hidden=false;
      $("error").textContent=`I can't find the reel "${requested}" yet. Ask Claude to set it up.`;
      $("rhead").textContent=""; $("baton").textContent=""; $("status").textContent="";
      route(); Hub.ready=true; return;
    }
    if (!next || !Array.isArray(next.reels)) throw new Error("No hub data");
    DATA=next; $("error").hidden=true; drawPages();
    if (!layoutRead && DATA.state_reel) { layoutState=await HubIO.json(HubIO.base(DATA.state_reel)+"hub.state.json",{}); layoutRead=true; applyLayout(layoutState.layout); }
    $("layout").disabled=!DATA.state_reel;
    $("controls").disabled=!DATA.state_reel;
    $("work").hidden=!DATA.reels.length;
    if (DATA.reels.length) {
      // No reel asked for: the newest one really in progress.
      const rank = r => r.finished ? 2 : older(r) ? 1 : 0;
      const chosen=DATA.reels.find(r=>r.id===requested) || [...DATA.reels].sort((a,b)=>rank(a)-rank(b) || b.activity-a.activity)[0];
      await selectReel(chosen.id);
      if (wanted && (!wanted.reel || wanted.reel === chosen.id)) {
        const {board: id, view} = wanted; wanted = null;
        if (isBuilt(id)) {
          linked = true;
          openBoard(id);
          if (view === "full" || document.body.dataset.layout !== "full") {
            // Keep a hub entry beneath Full view so Back preserves this document and its draft.
            address();
            await enterFull();
          }
        } else HubIO.status("That board isn't ready yet, so the hub opened instead.");
      } else if (!linked && previous && previous.id === CUR && previous.part !== chosen.part && !boardFieldFocused() && TAB && TAB === previousBoard
                 && (isFull() || document.body.dataset.layout === "full")) {
        // A board you tapped moves on with your step; a board a link named stays.
        const id = boardFor(part());
        if (id && id !== TAB) {
          openBoard(id);
          HubIO.status(`Moved to ${boardLabel(id)} for the next step.`);
        }
      }
    } else { CUR=null; $("rhead").innerHTML="<h1>Your reels</h1>"; $("baton").textContent=""; $("error").hidden=false; $("error").innerHTML='Add your first reel folder to videos. <a href="#health">Health</a> · <a href="#goldmine">Goldmine</a>'; }
    $("fresh").textContent="Refreshed " + ago(DATA.refreshed);
    route(); Hub.ready=true;
  } catch (_) { $("error").hidden=false; $("error").textContent="Couldn't read the hub's data. Ask Claude to refresh your editor hub, then press Reload."; }
}
async function copyWords(text) {
  try { await navigator.clipboard.writeText(text); HubIO.status("Copied. Paste it into the chat."); }
  catch (_) { HubIO.status(`Type this in the chat: ${text}`); }
}
document.addEventListener("click",e=>{
  if (e.target.id === "posted") { markPosted(true); return; }
  if (e.target.id === "reopen") { markPosted(false); return; }
  if (e.target.dataset?.posted) { setPosted([e.target.dataset.posted], true); return; }
  if (e.target.id === "all-posted") { setPosted(DATA.reels.filter(older).map(r => r.id), true); return; }
  if (e.target.id === "undo-posted") { setPosted(justPosted, false); return; }
  const el=e.target.closest("[data-reel],[data-board],[data-open],[data-copy],[data-skill],[data-step],[data-filter]");
  if (!el) return;
  const d=el.dataset;
  if (d.reel) {
    // The reel shows at the top: fold the list away and go there.
    wanted=null; $("reels-box").open=false; scrollTo(0, 0);
    selectReel(d.reel).catch(()=>HubIO.status("Could not read saved notes.")); return;
  }
  const id = d.board || d.open || (d.step ? rowBoard(+d.step) : null);
  if (id) {
    e.preventDefault(); linked=false;
    if (!isFull()) opener = d.open ? `[data-open="${d.open}"]` : "";
    openBoard(id);
    if (d.step || isFull()) return;
    // A board fills the pane; only Full workspace keeps it beside the reel.
    if (document.body.dataset.layout !== "full") enterFull();
    else if (e.isTrusted && innerWidth < 1000) enterFull();
    return;
  }
  if (d.copy) { copyWords(d.copy); return; }
  if (d.skill) { request(d.skill); return; }
  if (d.filter) { $("wall").dataset.filter=d.filter; $$("[data-filter].chip").forEach(b=>b.setAttribute("aria-pressed",String(b===el))); }
});
$("adjust").oninput=e=>{
  const k=e.target.dataset.adjust;if(!k)return;
  adjustments[CUR][k]=e.target.type==="checkbox" ? e.target.checked : ["look"].includes(k) ? e.target.value : +e.target.value;
  const out=$("adjust").querySelector(`[data-output="${k}"]`); if(out)out.textContent=adjustments[CUR][k];
  if(k==="look")$("adjust-send").disabled=!e.target.value;
};
$("adjust").onclick=e=>{if(e.target.id==="adjust-send")request("adjust-"+$("adjust").dataset.kind);};
$("notes-form").onsubmit=e=>{
  e.preventDefault();const text=$("note").value.trim();if(!text)return;
  const reel=CUR;append(reel,"reel-notes.json",{text,kind:$("note-kind").value,at:$("vid").currentTime || 0,sent_at:new Date().toISOString()}).then(ok=>{if(ok&&CUR===reel&&$("note").value.trim()===text)$("note").value="";});
};
$("styles").onsubmit=e=>{e.preventDefault();requestStyle(e.target,"rename");};
$("styles").onclick=e=>{if(e.target.dataset.styleAction)requestStyle(e.target.closest("form"),e.target.dataset.styleAction);};
$("layout").onclick=saveLayout;
$("reload").onclick=()=>load();
$("play").onclick=()=>{ const v=$("vid"); v.controls=true; $("next").classList.add("playing"); $("play").hidden=true; v.play().catch(()=>{}); };
$("vid").onloadedmetadata=()=>{ const s=Math.round($("vid").duration||0); $("playtime").textContent=`\u25B6 ${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}`; };
addEventListener("hashchange",route);
setInterval(()=>load(),15000);
load();
