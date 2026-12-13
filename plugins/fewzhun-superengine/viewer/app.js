// app.js: the graph page's screen, direction A "Living galaxy" (the 12.04.26 mockup). Every note value reaches
// innerHTML only through esc(), a note's body through FZ.mdHtml (which escapes it first). Data: the #fz-data JSON block. Search, walk and path: FZ (the logic script, built
// from core/search.mjs and core/walk.mjs). 3D: FZLIB (three r162 + 3d-force-graph 1.73.3, viewer/vendor).
// No WebGL, a 3D start that fails, or #svg in the address: a 2D SVG map with the same panel, search, filters
// and path. Labels never overlap: each frame, every label is moved back inside the visible map (FZ.clampBox), then the
// most important label wins and any label that would overlap it is hidden (declutter). Motion (orbit, particles,
// flowing path lines) is on unless the system asks for less.
// The controls are one set in colored sections; the layout (Deck, Rails or Dock, page.html's CSS) only places them.
// Labels: All, Hover or None (FZ.labelShown); under All the text follows the zoom (FZ.zoomLabels: spoke names, then
// the largest groups' names, then note names on screen). Hold Space and drag: the hand tool (FZ.spacePans).
// Spokes (a page of two or more): the spokes turned on (st.on) hide the others like a filter (FZ.filtersHiding),
// so the galaxy, search, path, labels, filter counts and key follow them; a bridge (FZ.bridges) joins one idea
// in two spokes and shows only while both are on.
(() => {
  'use strict';
  const D = JSON.parse(document.getElementById('fz-data').textContent);
  const L = window.FZLIB; const FZ = window.FZ;
  const GR = FZ.buildGraph(D);
  const { N, by, adj, links, noteNode } = GR;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const sid = (l) => (typeof l.source === 'object' ? l.source.id : l.source);
  const tid = (l) => (typeof l.target === 'object' ? l.target.id : l.target);
  const rgba = (hex, a) => { const v = parseInt(hex.slice(1), 16); return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${a})`; };
  const root = document.documentElement; const mq = matchMedia('(prefers-color-scheme: dark)');
  const isDark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : mq.matches);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DEG = Object.fromEntries(N.map((x) => [x.id, adj[x.id].length]));
  const SPN = D.spokes.map((s) => s.name);
  const note = (x) => D.notes[x.k];

  // Graph groups (graphify's communities, per spoke), biggest first, each named after its best-linked node.
  const CM = {};
  for (const x of N) (CM[x.comm] ||= { key: x.comm, m: [] }).m.push(x);
  const COMMS = Object.values(CM).sort((a, b) => b.m.length - a.m.length || (a.key < b.key ? -1 : 1));
  COMMS.forEach((c, i) => { c.i = i; c.name = c.key.endsWith(':none') ? 'Not in the graph yet' : short([...c.m].sort((a, b) => DEG[b.id] - DEG[a.id])[0].label, 28); });
  // The order the groups get their places on the map: by spoke, so each spoke's groups sit side by side and its name
  // can sit at its centre (zoomed out under Labels All).
  const PLACE = [...COMMS].sort((a, b) => a.m[0].spoke - b.m[0].spoke || a.i - b.i);

  // WebGL needs real colours: one set per theme. Twelve group hues, reused in order.
  const PAL = {
    dark: { bg: '#05060e', ink: '#ffffff', grey: '#5d6280', hit: '#ffe600', walk: '#ffe600', rep: '#ff7a70', br: '#2be8c4', base: 0.3, dim: 0.04,
      cl: ['#5b8cff', '#3fd6e8', '#ff7657', '#ffb547', '#b18cff', '#ff6fb1', '#6fdc8c', '#9be15d', '#4fc3ff', '#ff9e5e', '#d38cff', '#5fe0c8'] },
    light: { bg: '#e9ebf3', ink: '#14151c', grey: '#a3a6b5', hit: '#e2b600', walk: '#a88400', rep: '#c0392b', br: '#0d8a73', base: 0.42, dim: 0.07,
      cl: ['#2f63e0', '#0e98ad', '#de4b2a', '#d08310', '#7a52e3', '#d23d88', '#2f9e55', '#6a9a1f', '#1b8ac4', '#c8641c', '#9b4fd1', '#16a08a'] },
  };
  const pal = () => PAL[isDark() ? 'dark' : 'light'];
  const colOf = (x) => pal().cl[CM[x.comm].i % 12];
  const rad = (x) => (x.kind === 'note' ? 3 + Math.sqrt(Math.min(DEG[x.id], 40)) * 1.5 : 1.6 + Math.sqrt(Math.min(DEG[x.id], 40)) * 0.7);

  const TYPES = [...new Set(D.notes.map((n) => n.type || 'note'))].sort();
  if (N.some((x) => x.kind === 'idea')) TYPES.push('idea');
  const ORDER = ['approved', 'draft', 'replaced'];
  const STATUSES = [...new Set(D.notes.map((n) => n.status))].sort((a, b) => ((ORDER.indexOf(a) + 1 || 9) - (ORDER.indexOf(b) + 1 || 9)) || (a < b ? -1 : 1));
  const SL = { approved: 'Approved', draft: 'Draft', replaced: 'Replaced' };

  // The layout and the labels last chosen (localStorage; a sandboxed page has none: the defaults), or #layout=rails
  // / #labels=all in the address (FZ.viewPrefs).
  const store = (k, v) => { try { const s = window.localStorage; if (v === undefined) return s.getItem(`fz.viewer.${k}`); s.setItem(`fz.viewer.${k}`, v); } catch { /* no storage here */ } return null; };
  const pref = FZ.viewPrefs({ layout: store('layout'), labels: store('labels') }, location.hash);
  const st = { q: '', sel: null, from: '', to: '', spoke: 'all', types: new Set(TYPES), status: 'all', tag: 'all', flat: false, motion: !reduce, step: -1, hover: null, full: false, layout: pref.layout, labels: pref.labels,
    on: FZ.spokeSel(SPN, store('spokes'), location.hash) }; // the spokes shown: #spokes=a,b, the saved choice, or the whole hub
  let V = new Set(); let H = []; let Wk = []; let WE = new Set(); let P = null; let PE = new Set();

  const noteOk = (k) => !FZ.filtersHiding(st, D.notes[k]).length;
  const clearFilters = () => Object.assign(st, { spoke: 'all', types: new Set(TYPES), status: 'all', tag: 'all' });
  // An idea shows with its spoke and the "idea" type; under a status or tag filter, only next to a note that shows.
  const vis = (x) => (x.kind === 'note' ? noteOk(x.k) : st.on.includes(x.spoke) && (st.spoke === 'all' || String(x.spoke) === st.spoke) && st.types.has('idea')
    && ((st.status === 'all' && st.tag === 'all') || adj[x.id].some((e) => by[e.o].kind === 'note' && noteOk(by[e.o].k))));

  function compute() {
    V = new Set(N.filter(vis).map((x) => x.id));
    H = []; Wk = []; WE = new Set();
    if (st.q.trim()) {
      const r = FZ.pageSearch(D, st.q, (k) => V.has(noteNode[k]), 6);
      const hitKs = r.hits.filter((h) => !h.walk).map((h) => h.k);
      const top = Math.max(1, ...r.hits.filter((h) => !h.walk).map((h) => h.score));
      for (const h of r.hits) {
        const id = noteNode[h.k];
        if (!h.walk) { H.push({ id, k: h.k, score: h.score / top, why: h.why }); continue; }
        const via = FZ.walkVia(GR, h.k, hitKs);
        if (via) via.forEach((x, i) => { if (i) WE.add(key(via[i - 1], x)); });
        const why = via ? `Path: ${via.map((x) => by[x].label).join(' → ')}` : `Reached by ${h.walk.score} path(s) through the graph, ${h.walk.depth} steps from the hits`;
        Wk.push({ id, k: h.k, score: h.walk.score, depth: h.walk.depth, why });
      }
    }
    P = null; PE = new Set();
    if (st.from && st.to && V.has(st.from) && V.has(st.to)) {
      P = FZ.findPath(adj, st.from, st.to, (x) => V.has(x));
      if (P) for (let i = 1; i < P.length; i++) PE.add(key(P[i - 1], P[i]));
    }
  }
  const anyHL = () => H.length > 0 || !!P;
  const flags = (id) => ({ hit: H.some((h) => h.id === id), walk: Wk.some((w) => w.id === id), path: !!P && P.includes(id), sel: st.sel === id });
  const onSet = (x) => H.some((h) => h.id === x) || Wk.some((w) => w.id === x) || (P && P.includes(x));
  function linkState(l) {
    const a = sid(l); const b = tid(l); const k = key(a, b);
    if (PE.has(k)) return 'path';
    if (WE.has(k)) return 'walk';
    if (anyHL()) return onSet(a) && onSet(b) ? 'hl' : 'dim';
    if (st.sel === a || st.sel === b) return 'sel';
    return l.rel === 'replaces' ? 'rep' : l.rel === 'bridge' ? 'br' : 'base';
  }
  const rank = (id) => { const i = H.findIndex((h) => h.id === id); return i < 0 ? '' : `${i + 1}. `; };
  // Higher wins a place on screen: hover, the selected note, hits by rank, path and walk, then group names.
  const prio = (x) => { const f = flags(x.id); const i = H.findIndex((h) => h.id === x.id); return st.hover === x.id ? 100 : f.sel ? 90 : i >= 0 ? 80 - i : f.path ? 50 : f.walk ? 40 : 3; };
  // items: { el, p, move(dx, dy) }, move by default a CSS translate (a 3D name, which keeps its element between frames);
  // box: the map's element, whose part on screen is the visible area.
  function declutter(items, box) {
    const placed = [];
    items.sort((a, b) => b.p - a.p);
    const g = box.getBoundingClientRect();
    const area = { left: Math.max(0, g.left), top: Math.max(0, g.top), right: Math.min(innerWidth, g.right), bottom: Math.min(innerHeight, g.bottom) };
    const rs = items.map((it) => it.el.getBoundingClientRect()); // every box read first, then moved and hidden: one layout, not one per name
    items.forEach((it, i) => {
      const r = rs[i];
      if (!r.width) return;
      const o = it.el.fzShift || [0, 0]; // the move on it now
      // A name whose own place is off the map stays hidden and takes no room: only names on screen count.
      if (r.right - o[0] <= area.left || r.left - o[0] >= area.right || r.bottom - o[1] <= area.top || r.top - o[1] >= area.bottom) { it.el.style.visibility = 'hidden'; return; }
      const d = FZ.clampBox({ left: r.left - o[0], right: r.right - o[0], top: r.top - o[1], bottom: r.bottom - o[1] }, area);
      if (d[0] !== o[0] || d[1] !== o[1]) { it.el.fzShift = d; if (it.move) it.move(d[0], d[1]); else it.el.style.translate = d[0] || d[1] ? `${d[0]}px ${d[1]}px` : ''; }
      const q = { left: r.left - o[0] + d[0], right: r.right - o[0] + d[0], top: r.top - o[1] + d[1], bottom: r.bottom - o[1] + d[1] };
      const clash = placed.some((s) => q.left < s.right && q.right > s.left && q.top < s.bottom && q.bottom > s.top);
      it.el.style.visibility = clash ? 'hidden' : '';
      if (!clash) placed.push(q);
    });
  }

  // ---------- the side panel ----------
  const mk = (x) => `<i class="mk st-${esc(x.kind === 'note' ? note(x).status : 'idea')}" style="--c:${colOf(x)}"></i>`;
  const stLabel = (s) => SL[s] || s.charAt(0).toUpperCase() + s.slice(1);
  const relText = (e) => (e.rel === 'bridge' ? `also in ${esc(SPN[by[e.o].spoke])}` : `${e.out ? '' : '← '}${esc(e.rel)}${e.out ? ' →' : ''}`);
  const byId = (spoke, id) => { const k = D.notes.findIndex((n) => n.spoke === spoke && n.id === id); return k < 0 ? null : noteNode[k]; };
  function resultsHTML() {
    if (!st.q.trim()) return '<p class="mute small" style="margin:0">Ask a question: the notes that match light up in the galaxy, each with the reason it matched.</p>';
    const head = (t) => `<div class="rhead"><h3>${t}</h3><button type="button" class="btn mini" data-clearq>Clear</button></div>`;
    if (!H.length) return `<section class="blk">${head(`No notes match “${esc(st.q)}”`)}<p class="mute small" style="margin:0">Try other words, or loosen the filters.</p></section>`;
    return `<section class="blk">${head(`${H.length} ${H.length === 1 ? 'hit' : 'hits'}, ${Wk.length} walk ${Wk.length === 1 ? 'note' : 'notes'}`)}<ul class="res">${
      H.map((h, i) => `<li><button data-id="${esc(h.id)}"><span class="rk">${i + 1}</span><span class="t">${esc(by[h.id].label)}</span><span class="sc">${h.score.toFixed(2)}</span><span class="why">${esc(h.why)}</span></button></li>`).join('')}${
      Wk.map((w) => `<li><button data-id="${esc(w.id)}"><span class="rk wk">walk</span><span class="t">${esc(by[w.id].label)}</span><span class="sc">${w.score}</span><span class="why">${esc(w.why)}</span></button></li>`).join('')}</ul></section>`;
  }
  function noteHTML() {
    const x = by[st.sel];
    if (!x) return '<section class="blk mute">Click any note to read it.</section>';
    const all = adj[x.id].filter((e) => e.rel !== 'bridge' || st.on.includes(by[e.o].spoke)); // a bridge only to a spoke that is on
    const cn = [...all].sort((a, b) => b.c - a.c).slice(0, 40);
    const conn = `<h3>Connections (${all.length})</h3><ul class="conn">${cn.map((e) => `<li><button data-id="${esc(e.o)}"><em>${relText(e)}</em><span>${esc(by[e.o].label)}</span><span class="c">${e.c.toFixed(2)}</span></button></li>`).join('')}</ul>`;
    const acts = `<div class="acts" data-sec="path"><button class="btn" data-from="${esc(x.id)}">Path from here</button><button class="btn" data-to="${esc(x.id)}">Path to here</button></div>`;
    const crumb = (kind) => `<div class="crumb">${mk(x)}<span>${esc(SPN[x.spoke])}</span><span>›</span><span>${esc(CM[x.comm].name)}</span><span>›</span><span>${esc(kind)}</span></div>`;
    const why = st.on.includes(x.spoke) ? 'Hidden by the current filters.' : `Its spoke, ${esc(SPN[x.spoke])}, is turned off.`;
    const hidden = V.has(x.id) ? '' : `<p class="mute small">${why} <button class="btn" data-unhide="${esc(x.id)}">Show it anyway</button></p>`;
    if (x.kind === 'idea') {
      return `<article class="blk note">${crumb('graph idea')}<h2>${esc(x.label)}</h2><p class="mute small">An idea graphify found in <button class="lnk" data-id="${esc(noteNode[x.k])}">${esc(note(x).title)}</button>.</p>${hidden}${conn}${acts}</article>`;
    }
    const n = note(x); const h = H.find((y) => y.id === x.id); const w = Wk.find((y) => y.id === x.id);
    const ref = (id) => { const o = byId(n.spoke, id); return o ? `<button class="lnk" data-id="${esc(o)}">${esc(by[o].label)}</button>` : `<b>${esc(id)}</b>`; };
    // The preview, or the whole note after "Show full note"; a [[link]] opens the note it names.
    const link = (t) => { const o = FZ.resolveLink(D, n.spoke, t); return o < 0 ? null : noteNode[o]; };
    const cut = FZ.cutBody(n.body);
    const more = cut === n.body ? '' : `<button class="btn" data-full aria-expanded="${st.full}">${st.full ? 'Show less' : 'Show full note'}</button>`;
    return `<article class="blk note">${crumb(n.type || 'note')}<h2>${esc(n.title)}</h2>
 <div class="badges"><span class="badge b-${SL[n.status] ? n.status : 'other'}">${esc(stLabel(n.status))}</span>${n.tags.map((t) => `<button class="tag" data-tag="${esc(t)}" title="Filter by this tag">#${esc(t)}</button>`).join('')}</div>
 ${n.replaces.map((id) => `<p class="rep">Replaces ${ref(id)}, kept for history${byId(n.spoke, id) ? '' : ' (not shown in this brain)'}.</p>`).join('')}
 ${n.replacedBy.map((id) => `<p class="rep by">Replaced by ${ref(id)}. Search skips it.</p>`).join('')}
 <div class="body md${st.full ? ' full' : ''}">${FZ.mdHtml(st.full ? n.body : cut, link)}</div>${more}
 ${h ? `<p class="why1"><b>Search hit ${H.indexOf(h) + 1}</b> (score ${h.score.toFixed(2)}). ${esc(h.why)}.</p>` : ''}${w ? `<p class="why1"><b>Added by the walk</b> (${w.score} ${w.score === 1 ? 'path' : 'paths'}). ${esc(w.why)}.</p>` : ''}
 ${hidden}${conn}${acts}</article>`;
  }
  function pathHTML() {
    if (!st.from && !st.to) return '';
    if (!st.from || !st.to) return '<section class="blk"><h3>Path between two notes</h3><p class="mute small" style="margin:0">Now pick the other end.</p></section>';
    if (!P) return `<section class="blk"><h3>No path</h3><p class="mute small">${V.has(st.from) && V.has(st.to) ? 'These two are not connected.' : 'One end is hidden by the filters.'}</p><button class="btn" data-clear>Clear path</button></section>`;
    let h = '';
    P.forEach((id, i) => {
      if (i) { const e = adj[P[i - 1]].find((y) => y.o === id); h += `<li class="rel">${relText(e)}, ${e.c.toFixed(2)}</li>`; }
      h += `<li class="${st.step === i ? 'cur' : ''}"><button class="lnk" data-id="${esc(id)}">${mk(by[id])} ${esc(by[id].label)}</button></li>`;
    });
    return `<section class="blk"><h3>Path: ${P.length - 1} ${P.length === 2 ? 'hop' : 'hops'}</h3><ul class="path">${h}</ul><div class="acts"><button class="btn pri" data-play>Fly the path</button><button class="btn" data-clear>Clear</button></div></section>`;
  }
  // The notes opened in the panel, back and forward like a browser (FZ.historyStep).
  let hist = { list: [''], at: 0 };
  const renderPanel = () => {
    $('#resB').innerHTML = resultsHTML();
    $('#pBody').innerHTML = noteHTML() + pathHTML();
    $('#ptT').textContent = by[st.sel] ? by[st.sel].label : 'Reading';
    $('#bBack').disabled = hist.at <= 0; $('#bFwd').disabled = hist.at >= hist.list.length - 1;
  };
  function renderKey() {
    const p = pal(); const cs = COMMS.filter((c) => st.on.includes(c.m[0].spoke)); const show = cs.slice(0, 8);
    const nOn = D.notes.filter((n) => st.on.includes(n.spoke)).length; const bOn = links.filter((l) => l.rel === 'bridge' && st.on.includes(by[sid(l)].spoke) && st.on.includes(by[tid(l)].spoke)).length;
    $('#key').innerHTML = `<div class="row">${show.map((c) => `<span><i style="background:${p.cl[c.i % 12]}"></i>${esc(c.name)}</span>`).join('')}${cs.length > 8 ? `<span>and ${cs.length - 8} more groups</span>` : ''}</div>
 ${SPN.length > 1 ? `<div class="row more"><span>${nOn} of ${D.notes.length} notes, ${st.on.length} of ${SPN.length} spokes on</span><span><i style="background:none;border:2px dashed ${p.br}"></i>bridge: one idea in two spokes (${bOn})</span></div>` : ''}
 <div class="row more"><span>Approved: solid glow</span><span>Draft: wire sphere</span><span>Replaced: small grey</span><span>Graph idea: small dot</span></div>
 <div class="row more"><span><i style="background:none;border:2px solid ${p.hit}"></i>search hit</span><span><i style="background:none;border:2px dashed ${p.walk}"></i>walk</span><span>bright line: path</span><span>size: links</span>${SVG ? '<span>2D map: this browser cannot draw 3D</span>' : ''}</div>
 <div class="row tip">${SVG ? 'Drag, or hold Space and drag, to move · scroll to zoom' : 'Hold Space and drag to move · drag to turn · scroll to zoom'}</div>`;
  }
  function syncCtl() {
    const opts = (sel) => '<option value="">choose a note</option>' + D.spokes.map((sp, i) => `<optgroup label="${esc(sp.name)}">${
      N.filter((x) => x.kind === 'note' && x.spoke === i && V.has(x.id)).sort((a, b) => (a.label < b.label ? -1 : 1)).map((x) => `<option value="${esc(x.id)}"${x.id === sel ? ' selected' : ''}>${esc(short(x.label, 60))}</option>`).join('')}</optgroup>`).join('');
    $('#pFrom').innerHTML = opts(st.from); $('#pTo').innerHTML = opts(st.to);
    // The Spokes chips; the filters list and count only the notes of the spokes that are on.
    document.querySelectorAll('#sChips [data-spoke]').forEach((b) => b.setAttribute('aria-pressed', st.on.includes(Number(b.dataset.spoke))));
    $('#bHub').setAttribute('aria-pressed', st.on.length === SPN.length);
    $('#sN').textContent = st.on.length < SPN.length ? `${st.on.length}/${SPN.length}` : ''; $('#bS').setAttribute('aria-label', `Spokes (${st.on.length} of ${SPN.length} on)`);
    const ons = D.notes.filter((n) => st.on.includes(n.spoke)); const C = { type: {}, status: { all: ons.length }, tag: {} };
    for (const n of ons) { C.type[n.type || 'note'] = (C.type[n.type || 'note'] || 0) + 1; C.status[n.status] = (C.status[n.status] || 0) + 1; for (const t of n.tags) C.tag[t] = (C.tag[t] || 0) + 1; }
    C.type.idea = N.filter((x) => x.kind === 'idea' && st.on.includes(x.spoke)).length;
    document.querySelectorAll('#pF [data-type] .cn, #pF [data-status] .cn').forEach((c) => { const d = c.parentNode.dataset; c.textContent = (d.type ? C.type[d.type] : C.status[d.status]) || 0; });
    $('#fSpoke').innerHTML = `<option value="all">All spokes</option>${st.on.map((i) => `<option value="${i}">${esc(SPN[i])}</option>`).join('')}`; $('#lSpoke').hidden = st.on.length < 2;
    const tags = [...new Set([...Object.keys(C.tag), ...(st.tag === 'all' ? [] : [st.tag])])].sort();
    $('#fTag').innerHTML = `<option value="all">Any tag</option>${tags.map((t) => `<option value="${esc(t)}">#${esc(t)} (${C.tag[t] || 0})</option>`).join('')}`;
    $('#fSpoke').value = st.spoke; $('#fTag').value = st.tag;
    const nf = FZ.filterCount(st, TYPES); $('#fN').textContent = nf || ''; $('#bF').setAttribute('aria-label', nf ? `Filters (${nf})` : 'Filters'); $('#bFClear').hidden = !nf;
    document.querySelectorAll('[data-type]').forEach((b) => b.setAttribute('aria-pressed', st.types.has(b.dataset.type)));
    document.querySelectorAll('[data-status]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.status === st.status));
    $('#b2d').setAttribute('aria-pressed', st.flat); $('#b2d').textContent = st.flat ? '3D' : '2D';
    $('#bMotion').setAttribute('aria-pressed', st.motion);
    $('#bTheme .bt').textContent = isDark() ? 'Light' : 'Dark'; $('#bTheme').setAttribute('aria-label', isDark() ? 'Switch to light' : 'Switch to dark');
    document.querySelectorAll('[data-labels]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.labels === st.labels));
    document.querySelectorAll('[data-lay]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.lay === st.layout));
    $('#bKey').setAttribute('aria-expanded', !$('#sKey').classList.contains('min'));
    $('#stage').style.setProperty('--stage', pal().bg);
  }

  // How much of each edge the controls and the panel cover, from offset sizes (where the layout puts them, never a
  // slide half done), so the picture centres and fits in the part left free. -> { l, t, r, b } in px
  function insets() {
    const ch = $('#chrome'); const W = ch.clientWidth; const Hh = ch.clientHeight; const pm = root.classList.contains('pmin');
    const right = (el) => (el.offsetParent ? W - el.offsetLeft : 0); const edge = (el) => (el.offsetParent ? el.offsetLeft + el.offsetWidth : 0);
    const I = { l: 0, t: 0, r: pm ? 0 : right($('#panel')), b: 0 };
    if (st.layout === 'deck') { I.t = $('#sAsk').offsetTop + $('#sAsk').offsetHeight; I.b = Hh - $('#sKey').offsetTop; if (pm) I.r = right($('#ptab')); }
    else if (st.layout === 'rails') { const d = ch.querySelector(':is(#res,#vw,#pS,#pF,#pP).open'); I.l = edge(d || $('#rail')); I.t = $('#qf').offsetTop + $('#qf').offsetHeight; if (pm) I.r = right($('#sGo')); }
    else I.b = Hh - $('#sAsk').offsetTop + 20; // dock: the pods and the names above them
    for (const k in I) if (I[k] > 0) I[k] += 8;
    return I;
  }

  // ---------- 3D (direction A) ----------
  function view3d(el) {
    const { THREE, ForceGraph3D, UnrealBloomPass, CSS2DRenderer, CSS2DObject } = L;
    let needFit = true; let playT = 0;
    // fitD: the camera's distance when the whole map (what is on) last fitted; zoom = fitD / the distance now.
    let fitD = 0; let lod = FZ.zoomLabels(st.labels, 1);
    const shown = new Set();
    const tex = (draw) => { const c = document.createElement('canvas'); c.width = c.height = 128; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
    const TEX = {
      glow: tex((g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); }),
      ring: tex((g) => { g.strokeStyle = '#fff'; g.lineWidth = 9; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.stroke(); }),
      dash: tex((g) => { g.strokeStyle = '#fff'; g.lineWidth = 8; g.setLineDash([16, 11]); g.beginPath(); g.arc(64, 64, 52, 0, 7); g.stroke(); }),
    };
    const SPH = new THREE.SphereGeometry(1, 24, 16); const SPHW = new THREE.SphereGeometry(1, 10, 7);
    const css2d = new CSS2DRenderer(); css2d.domElement.style.pointerEvents = 'none';
    const FG = ForceGraph3D({ extraRenderers: [css2d], controlType: 'orbit' })(el)
      .showNavInfo(false).enableNodeDrag(false).nodeLabel(() => '').nodeThreeObjectExtend(false)
      .warmupTicks(90).cooldownTicks(140)
      .linkDirectionalParticleSpeed((l) => 0.003 + l.c * 0.004).linkDirectionalParticleResolution(6)
      .onNodeClick((n) => select(n.id, true))
      .onNodeHover((n) => { const was = st.hover; st.hover = n ? n.id : null; el.style.cursor = n ? 'pointer' : ''; for (const id of [was, st.hover]) if (id && by[id]) styleNode(by[id]); })
      .onBackgroundClick(() => closeFlies())
      .onEngineTick(updateClusters)
      .onEngineStop(() => { updateClusters(); if (needFit) fit(null, 900, true); });
    const same = (l) => by[sid(l)].comm === by[tid(l)].comm;
    FG.d3Force('charge').strength(N.length > 300 ? -60 : -110);
    FG.d3Force('link').distance((l) => (same(l) ? 38 : 90)).strength((l) => (same(l) ? 0.6 * l.c : 0.05));
    // Each group pulls toward its own point on a sphere (golden-angle spread), so groups read as galaxies.
    const R = 40 + 7 * Math.sqrt(N.length) + 12 * Math.sqrt(COMMS.length); const CEN = {};
    PLACE.forEach((c, i) => { const n = PLACE.length; const y = n === 1 ? 0 : 1 - (2 * i) / (n - 1); const r = Math.sqrt(1 - y * y); CEN[c.key] = [R * r * Math.cos(i * 2.39996), R * y, R * r * Math.sin(i * 2.39996)]; });
    FG.d3Force('cluster', (alpha) => { const k = 0.07 * alpha; for (const n of N) { const c = CEN[n.comm]; n.vx += (c[0] - n.x) * k; n.vy += (c[1] - n.y) * k; if (!st.flat) n.vz += (c[2] - (n.z || 0)) * k; } });
    FG.graphData({ nodes: N, links });
    const ctrl = FG.controls(); ctrl.enableDamping = true;
    const orbitSync = () => { ctrl.autoRotateSpeed = 1.4; ctrl.autoRotate = st.motion && !st.flat; };
    let resumeT; ctrl.addEventListener('start', () => { ctrl.autoRotate = false; clearTimeout(resumeT); resumeT = setTimeout(orbitSync, 4000); });
    const bloom = new UnrealBloomPass(new THREE.Vector2(el.clientWidth || 1, el.clientHeight || 1), 0.85, 0.5, 0.12);
    FG.postProcessingComposer().addPass(bloom);
    const sg = new THREE.BufferGeometry(); const spts = []; let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 900; i++) { const u = rnd() * 2 - 1; const a = rnd() * Math.PI * 2; const r = R * 3 + rnd() * R * 5; const q = Math.sqrt(1 - u * u); spts.push(r * q * Math.cos(a), r * u, r * q * Math.sin(a)); }
    sg.setAttribute('position', new THREE.Float32BufferAttribute(spts, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 2, transparent: true, opacity: 0.55, depthWrite: false }));
    FG.scene().add(stars);
    const CL = {};
    const label = (text, cls) => { const div = document.createElement('div'); div.className = cls; div.textContent = text; const lab = new CSS2DObject(div); lab.visible = false; FG.scene().add(lab); return { div, lab, has: false }; };
    for (const c of COMMS) CL[c.key] = label(c.name, 'clab');
    const SPL = SPN.map((s) => label(s, 'clab spk')); // each spoke's name, at its centre
    // Where each group's and spoke's name goes (has: it has a node that shows), and each group's shown note count.
    function updateClusters() {
      for (const c of COMMS) {
        const o = CL[c.key]; const m = c.m.filter((n) => V.has(n.id) && n.x !== undefined);
        o.has = m.length > 0; c.nv = m.filter((n) => n.kind === 'note').length;
        if (!m.length) continue;
        const cx = m.reduce((t, n) => t + n.x, 0) / m.length; const cy = m.reduce((t, n) => t + n.y, 0) / m.length; const cz = m.reduce((t, n) => t + (n.z || 0), 0) / m.length;
        const r = Math.max(...m.map((n) => Math.hypot(n.x - cx, n.y - cy))) + 16;
        o.lab.position.set(cx, cy + r + 4, cz);
      }
      SPL.forEach((o, i) => {
        const m = N.filter((n) => n.spoke === i && V.has(n.id) && n.x !== undefined); o.has = m.length > 0;
        if (m.length) o.lab.position.set(...['x', 'y', 'z'].map((k) => m.reduce((t, n) => t + (n[k] || 0), 0) / m.length));
      });
    }
    // Each frame: the zoom's text (FZ.zoomLabels). Note names change band only when the zoom crosses a threshold; spoke
    // names zoomed out; in between the largest groups on screen (FZ.topGroups), faded in by the zoom.
    const PV = new THREE.Vector3();
    const onScreen = (p) => { PV.copy(p).project(FG.camera()); return PV.z < 1 && Math.abs(PV.x) <= 1 && Math.abs(PV.y) <= 1; };
    const zoomNow = () => { const d = FG.camera().position.distanceTo(ctrl.target); return fitD && d ? fitD / d : 1; };
    function frameLabels() {
      const z = FZ.zoomLabels(st.labels, zoomNow());
      const band = z.notes !== lod.notes; lod = z;
      if (band) N.forEach(styleNode);
      const items = [...shown].map((n) => ({ el: n.__v.div, p: prio(n) }));
      for (const o of SPL) { o.lab.visible = lod.spokes && o.has; if (o.lab.visible) items.push({ el: o.div, p: 6 }); }
      const top = lod.groups ? FZ.topGroups(COMMS.map((c) => ({ key: c.key, notes: c.nv || 0, on: CL[c.key].has && onScreen(CL[c.key].lab.position) })), FZ.ZOOM.top) : new Set();
      for (const c of COMMS) { const o = CL[c.key]; o.lab.visible = top.has(c.key); if (o.lab.visible) { o.div.style.opacity = lod.groups; items.push({ el: o.div, p: 5 }); } }
      declutter(items, el);
    }
    function build(n) {
      const p = pal(); const r = rad(n); const g = new THREE.Group(); const stt = n.kind === 'note' ? note(n).status : 'idea';
      const col = new THREE.Color(stt === 'replaced' ? p.grey : colOf(n));
      const core = new THREE.Mesh(stt === 'draft' ? SPHW : SPH, new THREE.MeshBasicMaterial({ color: col, wireframe: stt === 'draft', transparent: true }));
      core.scale.setScalar(stt === 'replaced' ? r * 0.65 : r); g.add(core);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow, color: col, transparent: true, depthWrite: false, blending: isDark() ? THREE.AdditiveBlending : THREE.NormalBlending })); g.add(glow);
      const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.ring, transparent: true, depthWrite: false })); ring.scale.setScalar(r * 2.8); g.add(ring);
      const div = document.createElement('div'); div.className = 'lbl'; const lbl = new CSS2DObject(div); lbl.position.set(0, r + 6, 0); g.add(lbl);
      n.__v = { core, glow, ring, div, lbl, r, stt }; styleNode(n); return g;
    }
    function styleNode(n) {
      const v = n.__v; if (!v) return;
      const p = pal(); const f = flags(n.id); const on = f.hit || f.walk || f.path || f.sel; const hv = st.hover === n.id; const dim = anyHL() && !on && !hv;
      v.core.material.opacity = (v.stt === 'idea' ? 0.55 : 1) * (dim ? 0.14 : 1);
      v.core.scale.setScalar((v.stt === 'replaced' ? v.r * 0.65 : v.r) * (hv ? 1.4 : 1)); // the pointed-at node: bigger, brighter
      v.glow.material.opacity = hv ? 0.95 : dim ? 0.03 : f.hit ? 0.8 : f.walk || f.path ? 0.6 : v.stt === 'replaced' ? 0.12 : v.stt === 'idea' ? 0.12 : 0.3;
      v.glow.scale.setScalar(v.r * (hv ? 10 : f.hit ? 8 : 5.5));
      const rc = f.hit ? p.hit : f.walk ? p.walk : f.path || f.sel ? p.ink : null;
      v.ring.visible = !!rc;
      if (rc) { v.ring.material.color.set(rc); v.ring.material.map = f.hit || f.path ? TEX.ring : TEX.dash; v.ring.material.opacity = f.sel && !f.hit && !f.path && !f.walk ? 0.6 : 1; }
      const show = V.has(n.id) && FZ.labelShown(st.labels, n.kind === 'note', f, hv, lod.notes);
      v.lbl.visible = show;
      if (show) shown.add(n); else shown.delete(n);
      v.lbl.position.y = f.hit || f.sel ? v.r + 6 : -(v.r + 6) * (hv ? 1.4 : 1);
      if (show) { v.div.className = `lbl${f.hit ? ' hit' : f.walk ? ' walk' : ''}${hv ? ' hov' : on ? '' : ' pl'}`; v.div.style.setProperty('--c', colOf(n)); v.div.textContent = rank(n.id) + short(n.label, innerWidth < 520 ? 22 : 34); }
    }
    // The picture's centre sits in the part of the screen the controls leave free (insets()); it eases there.
    let off = [0, 0]; let offT = [0, 0];
    const setOff = () => FG.camera().setViewOffset(el.clientWidth || 1, el.clientHeight || 1, off[0], off[1], el.clientWidth || 1, el.clientHeight || 1);
    const relayout = () => { const I = insets(); offT = [(I.r - I.l) / 2, (I.b - I.t) / 2]; };
    const ease = () => { if (Math.abs(offT[0] - off[0]) + Math.abs(offT[1] - off[1]) < 0.5) return; off = off.map((v, i) => (reduce ? offT[i] : v + (offT[i] - v) * 0.14)); setOff(); };
    const loop = () => { requestAnimationFrame(loop); ease(); if (!document.hidden) frameLabels(); };
    requestAnimationFrame(loop);
    const BASE_PARTICLES = links.length <= 500; // ponytail: a big graph moves only its lit links; per-link LOD if needed
    function paint() {
      const p = pal();
      FG.nodeVisibility((n) => V.has(n.id)).linkVisibility((l) => V.has(sid(l)) && V.has(tid(l)))
        .linkColor((l) => { const s2 = linkState(l); const c = colOf(by[sid(l)]); return s2 === 'path' ? p.ink : s2 === 'walk' ? p.walk : s2 === 'hl' || s2 === 'sel' ? rgba(p.ink, 0.55) : s2 === 'dim' ? rgba(c, p.dim) : s2 === 'rep' ? rgba(p.rep, 0.6) : s2 === 'br' ? rgba(p.br, 0.85) : rgba(c, p.base); })
        .linkWidth((l) => { const s2 = linkState(l); return s2 === 'path' ? 2.4 : s2 === 'walk' ? 1.3 : s2 === 'hl' || s2 === 'sel' ? 0.7 : s2 === 'br' ? 0.45 : 0; })
        .linkDirectionalParticles((l) => { if (!st.motion) return 0; const s2 = linkState(l); return s2 === 'path' ? 6 : s2 === 'walk' ? 4 : s2 === 'hl' || s2 === 'sel' ? 3 : s2 === 'br' ? 2 : BASE_PARTICLES ? (s2 === 'dim' ? 1 : 2) : 0; })
        .linkDirectionalParticleWidth((l) => { const s2 = linkState(l); return s2 === 'path' ? 2.6 : s2 === 'dim' ? 0.9 : 1.7; })
        .linkDirectionalParticleColor((l) => { const s2 = linkState(l); return s2 === 'path' ? p.ink : s2 === 'walk' ? p.walk : s2 === 'br' ? p.br : colOf(by[sid(l)]); });
      lod = FZ.zoomLabels(st.labels, zoomNow());
      N.forEach(styleNode); updateClusters();
    }
    function applyTheme(refit) {
      const p = pal(); const dk = isDark();
      N.forEach((n) => n.__v && n.__v.div.remove()); shown.clear();
      FG.backgroundColor(p.bg); bloom.enabled = dk;
      stars.material.color.set(dk ? '#9aa6ff' : '#7a7f99'); stars.material.opacity = dk ? 0.55 : 0.35;
      for (const c of COMMS) CL[c.key].div.style.color = p.cl[c.i % 12];
      FG.nodeThreeObject((n) => build(n));
      ctrl.enableRotate = !st.flat; orbitSync();
      // No d3ReheatSimulation: graphData / numDimensions already reheat in three-forcegraph's 1 ms digest, the one that
      // builds its layout. A reheat before that digest let a first frame tick a layout that did not exist yet, which
      // threw in the render loop and left the 3D view blank.
      if (refit) { needFit = true; setTimeout(() => fit(null, 0, true), 80); }
      paint();
    }
    // camera: keep the current viewing direction (the preset on a reset) and move along it
    const PRESET = { A: [0, 0.12, 1], F: [0, 0, 1] };
    function viewDir(reset) { const p = FG.camera().position; const t = ctrl.target; const v = st.flat ? PRESET.F : reset ? PRESET.A : [p.x - t.x, p.y - t.y, p.z - t.z]; const l = Math.hypot(...v); return l ? v.map((x) => x / l) : [0, 0, 1]; }
    function aim(c, d, reset, ms) { const v = viewDir(reset); needFit = false; FG.cameraPosition({ x: c[0] + v[0] * d, y: c[1] + v[1] * d, z: c[2] + v[2] * d }, { x: c[0], y: c[1], z: c[2] }, reduce ? 0 : ms); }
    function fit(f, ms, reset) {
      const m = N.filter((n) => V.has(n.id) && n.x !== undefined && (!f || f(n))); if (!m.length) return;
      const c = ['x', 'y', 'z'].map((k) => m.reduce((t, n) => t + (n[k] || 0), 0) / m.length); const r = Math.max(40, ...m.map((n) => Math.hypot(n.x - c[0], n.y - c[1], (n.z || 0) - c[2]))) + 24;
      const cam = FG.camera(); const W = el.clientWidth || 1; const Hh = el.clientHeight || 1; const I = insets(); const t = Math.tan((cam.fov * Math.PI) / 360);
      const hv = Math.atan(t * Math.max(0.25, (Hh - I.t - I.b) / Hh)); const hh = Math.atan(t * cam.aspect * Math.max(0.25, (W - I.l - I.r) / W));
      const d = r / Math.sin(Math.min(hv, hh));
      if (!f) fitD = d;
      aim(c, d, reset, ms);
    }
    function flyTo(id) { const n = by[id]; if (!n || n.x === undefined) return; aim([n.x, n.y, st.flat ? 0 : n.z || 0], 150, false, 1300); }
    const ro = new ResizeObserver(() => { FG.width(el.clientWidth).height(el.clientHeight); relayout(); off = [...offT]; setOff(); });
    ro.observe(el);
    applyTheme(true);
    return {
      paint, flyTo, fit: (f, ms) => fit(f, ms, false), theme: () => applyTheme(false), motion: () => { orbitSync(); paint(); },
      flat: () => { FG.numDimensions(st.flat ? 2 : 3); applyTheme(true); },
      play: (step, done) => { clearTimeout(playT); let i = 0; const go = () => { step(i); flyTo(P[i]); i++; playT = setTimeout(i < P.length ? go : done, 1700); }; go(); },
      stop: () => clearTimeout(playT), fg: FG, relayout,
      // the hand tool: while Space is held a left drag pans instead of turning
      pan: (on) => { ctrl.mouseButtons.LEFT = on ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE; },
    };
  }

  // ---------- 2D SVG map (no WebGL) ----------
  function viewSvg(el) {
    const NS = 'http://www.w3.org/2000/svg';
    const make = (t, a, parent) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (parent) parent.append(e); return e; };
    const svg = make('svg', { id: 'svgmap', role: 'img', 'aria-label': '2D map of the notes' }, el);
    const gL = make('g', {}, svg); const gN = make('g', {}, svg); const gT = make('g', {}, svg);
    let playT = 0;
    // layout: d3-force-3d in 2 dimensions (from the vendored bundle), each group pulled to its own point
    const sim = N.map((x) => ({ id: x.id, comm: x.comm }));
    // Each group's point: in spoke order round the circle (so each spoke is one wedge, its name at its centre), at a
    // golden-ratio spread of distances from the middle.
    const R2 = 40 + 10 * Math.sqrt(N.length); const C2 = {};
    PLACE.forEach((c, i) => { const n = PLACE.length; const r = n === 1 ? 0 : R2 * Math.sqrt(0.1 + 0.9 * ((i * 0.618034) % 1)) * 1.6; const a = (2 * Math.PI * (i + 0.5)) / n; C2[c.key] = [r * Math.cos(a), r * Math.sin(a)]; });
    if (L && L.forceSimulation) {
      const lk = links.map((l) => ({ source: sid(l), target: tid(l), c: l.c }));
      const sm = L.forceSimulation(sim, 2)
        .force('link', L.forceLink(lk).id((d) => d.id).distance((l) => (l.source.comm === l.target.comm ? 30 : 80)).strength((l) => (l.source.comm === l.target.comm ? 0.5 * l.c : 0.03)))
        .force('charge', L.forceManyBody().strength(-45))
        .force('cluster', (a) => { for (const n of sim) { const c = C2[n.comm]; n.vx += (c[0] - n.x) * 0.08 * a; n.vy += (c[1] - n.y) * 0.08 * a; } })
        .stop();
      for (let i = 0; i < 300; i++) sm.tick();
    } else sim.forEach((n, i) => { const c = C2[n.comm]; const r = 6 * Math.sqrt((i % 60) + 1); n.x = c[0] + r * Math.cos(i * 2.39996); n.y = c[1] + r * Math.sin(i * 2.39996); });
    const P2 = Object.fromEntries(sim.map((n) => [n.id, n]));
    const lineOf = links.map((l) => { const a = P2[sid(l)]; const b = P2[tid(l)]; return make('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, ...(l.rel === 'bridge' ? { 'stroke-dasharray': '5 4' } : {}) }, gL); }); // a bridge: dashed
    const dotOf = Object.fromEntries(N.map((x) => [x.id, make('circle', { cx: P2[x.id].x, cy: P2[x.id].y, 'data-id': x.id }, gN)]));
    gN.addEventListener('pointerover', (e) => { const id = e.target.getAttribute('data-id'); if (id) { st.hover = id; paint(); } });
    gN.addEventListener('pointerout', (e) => { if (e.target.getAttribute('data-id')) { st.hover = null; paint(); } });
    // view box: pan by dragging, zoom with the wheel or two fingers
    let vb = { x: -R2, y: -R2, w: 2 * R2, h: 2 * R2 };
    const setVb = () => { svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); labels(); };
    const scale = () => vb.w / (svg.clientWidth || 1);
    const toUser = (cx, cy) => { const r = svg.getBoundingClientRect(); return [vb.x + ((cx - r.left) / r.width) * vb.w, vb.y + ((cy - r.top) / r.height) * vb.h]; };
    const zoomAt = (cx, cy, f) => { const [ux, uy] = toUser(cx, cy); vb = { x: ux - (ux - vb.x) * f, y: uy - (uy - vb.y) * f, w: vb.w * f, h: vb.h * f }; setVb(); };
    svg.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(e.deltaY * 0.0015)); }, { passive: false });
    const ptr = new Map(); let moved = 0; let pinch = 0;
    svg.addEventListener('pointerdown', (e) => { ptr.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; if (ptr.size === 2) { const [a, b] = [...ptr.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
    svg.addEventListener('pointermove', (e) => {
      const last = ptr.get(e.pointerId); if (!last) return;
      if (ptr.size === 2) {
        ptr.set(e.pointerId, [e.clientX, e.clientY]); const [a, b] = [...ptr.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch && d) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, pinch / d); pinch = d; moved += 10; return;
      }
      const k = scale(); vb.x -= (e.clientX - last[0]) * k; vb.y -= (e.clientY - last[1]) * k; moved += Math.abs(e.clientX - last[0]) + Math.abs(e.clientY - last[1]);
      ptr.set(e.pointerId, [e.clientX, e.clientY]); if (moved > 4) { svg.setPointerCapture(e.pointerId); setVb(); }
    });
    const up = (e) => { ptr.delete(e.pointerId); if (ptr.size < 2) pinch = 0; };
    svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
    svg.addEventListener('click', (e) => { if (moved > 4) e.stopPropagation(); }, true); // a drag is not a click
    svg.addEventListener('click', (e) => { if (moved <= 4 && !e.target.closest('circle')) closeFlies(); }); // a click on the empty map
    function fitBox(ids) {
      const m = ids.map((id) => P2[id]); if (!m.length) return null;
      const xs = m.map((n) => n.x); const ys = m.map((n) => n.y); const pad = 30;
      let x = Math.min(...xs) - pad; let y = Math.min(...ys) - pad; let w = Math.max(...xs) - x + pad; let h = Math.max(...ys) - y + pad;
      const W = svg.clientWidth || 1; const Hh = svg.clientHeight || 1; const I = insets(); // keep clear of the controls and the panel
      const fw = Math.max(50, W - I.l - I.r); const fh = Math.max(50, Hh - I.t - I.b);
      const k = Math.max(w / fw, h / fh); const cx = x + w / 2; const cy = y + h / 2;
      return { x: cx - (I.l + fw / 2) * k, y: cy - (I.t + fh / 2) * k, w: W * k, h: Hh * k };
    }
    let anim = 0;
    function go(to, ms) {
      cancelAnimationFrame(anim); if (!to) return;
      if (reduce || !ms) { vb = to; setVb(); return; }
      const from = { ...vb }; const t0 = performance.now();
      const step = (t) => { const u = Math.min(1, (t - t0) / ms); const e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2; vb = Object.fromEntries(Object.keys(from).map((k) => [k, from[k] + (to[k] - from[k]) * e])); setVb(); if (u < 1) anim = requestAnimationFrame(step); };
      anim = requestAnimationFrame(step);
    }
    let fitW = 0; // the map's width when everything on last fitted; zoom = fitW / the width now
    const fit = (f, ms) => { const b = fitBox(N.filter((x) => V.has(x.id) && (!f || f(x))).map((x) => x.id)); if (!f && b) fitW = b.w; go(b, ms ?? 600); };
    function flyTo(id) {
      const n = P2[id]; if (!n) return;
      const W = svg.clientWidth || 1; const Hh = svg.clientHeight || 1; const k = Math.min(scale(), 260 / Math.min(W, Hh)); const I = insets();
      go({ x: n.x - (I.l + (W - I.l - I.r) / 2) * k, y: n.y - (I.t + (Hh - I.t - I.b) / 2) * k, w: W * k, h: Hh * k }, 900);
    }
    function labels() {
      const k = scale(); gT.replaceChildren(); gT.style.fontSize = `${12.5 * k}px`; gT.style.strokeWidth = `${3 * k}px`;
      const items = [];
      const lod = FZ.zoomLabels(st.labels, fitW ? fitW / vb.w : 1);
      const inView = (x, y) => x >= vb.x && x <= vb.x + vb.w && y >= vb.y && y <= vb.y + vb.h; // only names on screen are made
      for (const x of N) {
        const f = flags(x.id); const on = f.hit || f.walk || f.path || f.sel; const hv = st.hover === x.id;
        if (!V.has(x.id) || !FZ.labelShown(st.labels, x.kind === 'note', f, hv, lod.notes) || !inView(P2[x.id].x, P2[x.id].y)) continue;
        const n = P2[x.id]; const r = rad(x) * (hv ? 1.5 : 1);
        const lb = make('g', {}, gT); // the name and its pill move together
        const t = make('text', { x: n.x, y: f.hit || f.sel ? n.y - r - 6 * k : n.y + r + 14 * k, 'text-anchor': 'middle', class: f.hit ? 'hit' : hv ? 'hov' : on ? '' : 'pl' }, lb);
        t.textContent = rank(x.id) + short(x.label, innerWidth < 520 ? 22 : 34);
        if (hv && !f.hit) { const b = t.getBBox(); const pill = make('rect', { x: b.x - 7 * k, y: b.y - 3 * k, width: b.width + 14 * k, height: b.height + 6 * k, rx: (b.height + 6 * k) / 2, class: 'pill' }); pill.style.stroke = colOf(x); lb.insertBefore(pill, t); }
        items.push({ el: lb, p: prio(x), move: (dx, dy) => lb.setAttribute('transform', `translate(${dx * k} ${dy * k})`) });
      }
      // The zoom's text (FZ.zoomLabels): each spoke's name at its centre zoomed out, the largest groups on screen
      // (FZ.topGroups) faded in between.
      const put = (x, y, cls, fill, text, p, op) => {
        const t = make('text', { x, y, 'text-anchor': 'middle', class: cls }, gT);
        if (fill) t.style.fill = fill;
        if (op < 1) t.style.opacity = op;
        t.textContent = text;
        items.push({ el: t, p, move: (dx, dy) => t.setAttribute('transform', `translate(${dx * k} ${dy * k})`) });
        return t;
      };
      if (lod.spokes) {
        SPN.forEach((s, i) => {
          const m = N.filter((x) => x.spoke === i && V.has(x.id)); if (!m.length) return;
          put(m.reduce((t, x) => t + P2[x.id].x, 0) / m.length, m.reduce((t, x) => t + P2[x.id].y, 0) / m.length, 'spk2', null, s, 6, 1).style.fontSize = `${20 * k}px`;
        });
      }
      if (lod.groups) {
        const at = [];
        for (const c of COMMS) {
          const m = c.m.filter((x) => V.has(x.id)); if (!m.length) continue;
          const cx = m.reduce((t, x) => t + P2[x.id].x, 0) / m.length; const top = Math.min(...m.map((x) => P2[x.id].y));
          at.push({ c, cx, top, key: c.key, notes: m.filter((x) => x.kind === 'note').length, on: inView(cx, top) });
        }
        const keep = FZ.topGroups(at, FZ.ZOOM.top);
        for (const a of at) if (keep.has(a.key)) put(a.cx, a.top - 12 * k, 'clab2', pal().cl[a.c.i % 12], a.c.name, 5, lod.groups);
      }
      declutter(items, svg);
    }
    function paint() {
      const p = pal(); const lit = anyHL();
      N.forEach((x) => {
        const c = dotOf[x.id]; const f = flags(x.id); const on = f.hit || f.walk || f.path || f.sel; const stt = x.kind === 'note' ? note(x).status : 'idea';
        c.style.display = V.has(x.id) ? '' : 'none';
        const col = stt === 'replaced' ? p.grey : colOf(x); const hv = st.hover === x.id; const r = rad(x) * (stt === 'replaced' ? 0.65 : 1) * (hv ? 1.5 : 1);
        c.setAttribute('r', r); c.style.filter = hv ? `drop-shadow(0 0 ${4 * r}px ${col})` : '';
        c.setAttribute('fill', stt === 'draft' ? 'none' : col);
        c.setAttribute('fill-opacity', stt === 'idea' ? 0.55 : 1);
        const ring = f.hit ? p.hit : f.walk ? p.walk : f.path || f.sel ? p.ink : stt === 'draft' ? col : null;
        c.setAttribute('stroke', ring || 'none'); c.setAttribute('stroke-width', f.hit || f.path ? 3 : 2);
        c.setAttribute('stroke-dasharray', f.walk || (stt === 'draft' && !on) ? '3 2' : 'none');
        c.setAttribute('opacity', lit && !on && st.hover !== x.id ? 0.18 : 1);
      });
      links.forEach((l, i) => {
        const e = lineOf[i]; const s2 = linkState(l); const c = colOf(by[sid(l)]);
        e.style.display = V.has(sid(l)) && V.has(tid(l)) ? '' : 'none';
        e.setAttribute('stroke', s2 === 'path' ? p.ink : s2 === 'walk' ? p.walk : s2 === 'hl' || s2 === 'sel' ? rgba(p.ink, 0.6) : s2 === 'dim' ? rgba(c, p.dim) : s2 === 'rep' ? rgba(p.rep, 0.6) : s2 === 'br' ? rgba(p.br, 0.85) : rgba(c, p.base));
        e.setAttribute('stroke-width', s2 === 'path' ? 3 : s2 === 'walk' ? 2 : s2 === 'hl' || s2 === 'sel' || s2 === 'br' ? 1.4 : 0.8);
        e.setAttribute('class', st.motion && ['path', 'walk', 'hl', 'sel'].includes(s2) ? 'flow' : '');
      });
      labels();
    }
    new ResizeObserver(() => labels()).observe(svg);
    setVb(); requestAnimationFrame(() => fit(null, 0));
    return {
      paint, flyTo, fit, theme: paint, motion: paint, flat: null, relayout: () => {}, pan: () => {}, // plain drag already moves the 2D map
      play: (step, done) => { clearTimeout(playT); let i = 0; const nx = () => { step(i); flyTo(P[i]); i++; playT = setTimeout(i < P.length ? nx : done, 1500); }; nx(); },
      stop: () => clearTimeout(playT),
    };
  }

  // ---------- start ----------
  const webgl = () => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } };
  let SVG = /(^|[#&])svg(&|$)/.test(location.hash) || !L || !webgl();
  let R = null;
  root.dataset.layout = st.layout;
  compute();
  if (!SVG) { try { R = view3d($('#graph')); } catch { $('#graph').replaceChildren(); SVG = true; } }
  if (SVG) { R = viewSvg($('#graph')); $('#b2d').hidden = true; }
  window.__fz = { st, R, svg: SVG };
  // The 3D renderer throwing in its own frame after it started: the 2D map instead, once. Other errors leave it be.
  if (!SVG) {
    const to2d = FZ.fallbackOnce(() => {
      try { R.stop(); R.fg.pauseAnimation(); R.fg._destructor(); } catch { /* going to 2D anyway */ }
      SVG = true; $('#graph').replaceChildren(); R = viewSvg($('#graph')); $('#b2d').hidden = true;
      Object.assign(window.__fz, { R, svg: true }); render();
    });
    window.addEventListener('error', (e) => { if (FZ.from3d(e)) to2d(); });
  }

  function render() { compute(); syncCtl(); renderPanel(); R.paint(); }
  // Every note opened in the panel goes into the history, except a step back or forward through it.
  function select(id, fly, fromHistory) {
    if (!fromHistory) hist = FZ.historyStep(hist, 'open', id);
    if (id !== st.sel) st.full = false;
    st.sel = id; render(); if (root.classList.contains('pmin')) { root.classList.remove('pmin'); R.relayout(); } if (fly) R.flyTo(id); $('#panel').scrollTop = 0;
  }
  function step(dir) { const h = FZ.historyStep(hist, dir); if (h === hist) return; hist = h; if (hist.list[hist.at]) select(hist.list[hist.at], true, true); else home(true); }
  // The starting view ('' in the history): no note open, no search, no filters, no path, everything in view.
  function home(fromHistory) {
    if (!fromHistory) hist = FZ.historyStep(hist, 'open', '');
    clearFilters(); Object.assign(st, { q: '', sel: null, from: '', to: '', step: -1, full: false });
    $('#q').value = ''; R.stop(); render(); R.fit(null, 900); $('#panel').scrollTop = 0;
  }
  const pathSet = () => { render(); if (P) R.fit((x) => P.includes(x.id), 1100); };
  const playPath = () => { R.stop(); if (!P) return; R.play((i) => { st.step = i; renderPanel(); }, () => { st.step = -1; renderPanel(); }); };
  // An example path: from the best-linked note that shows to the farthest note it reaches.
  function example() {
    const start = N.filter((x) => x.kind === 'note' && V.has(x.id)).sort((a, b) => DEG[b.id] - DEG[a.id])[0]; if (!start) return;
    const seen = new Set([start.id]); let q = [start.id]; let far = null;
    while (q.length) { const nx = []; for (const x of q) for (const e of adj[x]) if (V.has(e.o) && !seen.has(e.o)) { seen.add(e.o); nx.push(e.o); if (by[e.o].kind === 'note') far = e.o; } q = nx; }
    if (far) { st.from = start.id; st.to = far; }
  }

  // The spoke and tag menus are filled by syncCtl (only the spokes that are on, and their tags).
  $('#fTypes').innerHTML = TYPES.map((t) => `<button type="button" class="chip" data-type="${esc(t)}">${t === 'idea' ? 'graph ideas' : esc(t)}<span class="cn"></span></button>`).join('');
  $('#fStatus').innerHTML = ['all', ...STATUSES].map((s) => `<button type="button" class="chip" data-status="${esc(s)}">${s === 'all' ? 'Any status' : esc(stLabel(s))}<span class="cn"></span></button>`).join('');
  // The Spokes section: the whole hub, then each spoke (with its note count) and its "only" button.
  $('#sChips').innerHTML = `<button type="button" class="chip" id="bHub" data-hub aria-pressed="false" title="Every spoke on">Whole hub</button>${SPN.map((s, i) => `<span class="spk"><button type="button" class="chip" data-spoke="${i}" aria-pressed="false" title="Turn ${esc(s)} on or off">${esc(s)}<span class="cn">${D.notes.filter((n) => n.spoke === i).length}</span></button><button type="button" class="btn mini" data-only="${i}" aria-label="Only ${esc(s)}" title="Show only ${esc(s)}">only</button></span>`).join('')}`;
  $('#sSpokes').hidden = SPN.length < 2;
  // Saved by name, so the choice still reads right on a page with other spokes. A filter on a spoke now off ends.
  const saveOn = (on) => { st.on = on; store('spokes', on.map((i) => SPN[i]).join(',')); if (st.spoke !== 'all' && !on.includes(Number(st.spoke))) st.spoke = 'all'; renderKey(); };
  $('#sChips').addEventListener('click', (e) => {
    const t = e.target.closest('[data-hub],[data-spoke],[data-only]'); if (!t) return;
    const d = t.dataset; const on = FZ.spokeStep(st.on, SPN.length, 'hub' in d ? 'all' : d.only !== undefined ? 'only' : 'toggle', Number(d.only ?? d.spoke));
    if (on === st.on) return;
    saveOn(on); render(); R.fit(null, 900);
  });
  $('#q').addEventListener('input', (e) => { st.q = e.target.value; render(); openFly('res', true); });
  $('#q').addEventListener('focus', () => { if (st.layout !== 'rails') openFly('res', true); });
  $('#qf').addEventListener('submit', (e) => { e.preventDefault(); st.q = $('#q').value; compute(); openFly('res', true); if (H.length) select(H[0].id, true); else render(); });
  $('#fSpoke').addEventListener('change', (e) => { st.spoke = e.target.value; render(); });
  $('#fTag').addEventListener('change', (e) => { st.tag = e.target.value; render(); });
  $('#pFrom').addEventListener('change', (e) => { st.from = e.target.value; pathSet(); });
  $('#pTo').addEventListener('change', (e) => { st.to = e.target.value; pathSet(); });
  // The menus (results, view, filters, path, key): one open at a time; its button says so (aria-expanded).
  function openFly(id, open) {
    document.querySelectorAll('#chrome .fly').forEach((f) => f.classList.toggle('open', f.id === id && (open ?? !f.classList.contains('open'))));
    document.querySelectorAll('[data-open]').forEach((b) => b.setAttribute('aria-expanded', $(`#${b.dataset.open}`).classList.contains('open')));
    if (R) R.relayout();
  }
  function closeFlies() { openFly(null, false); }
  function setLayout(v) { st.layout = v; store('layout', v); root.dataset.layout = v; closeFlies(); syncCtl(); }
  function setLabels(v) { st.labels = v; store('labels', v); syncCtl(); R.paint(); }
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-open],[data-panel],[data-labels],[data-lay],[data-clearq]'); if (!t) return;
    const d = t.dataset;
    if (d.open) openFly(d.open);
    else if ('panel' in d) { root.classList.toggle('pmin'); R.relayout(); } else if (d.labels) setLabels(d.labels); else if (d.lay) setLayout(d.lay);
    else { st.q = ''; $('#q').value = ''; render(); }
  });
  $('#bKey').onclick = () => { $('#sKey').classList.toggle('min'); syncCtl(); R.relayout(); };
  // Space held: the hand tool, a drag moves the view; never while the focus is on a button, link, field, checkbox, select,
  // summary or editable text, where Space keeps its own job (FZ.spacePans).
  let space = false;
  const handTool = (on) => { space = on; root.classList.toggle('space', on); if (!on) root.classList.remove('grabbing'); R.pan(on); };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return closeFlies();
    if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey) return;
    const a = document.activeElement;
    if (!FZ.spacePans(a ? a.tagName : '', !!(a && a.isContentEditable))) return;
    e.preventDefault(); if (!space) handTool(true); // no page scroll
  });
  document.addEventListener('keyup', (e) => { if (e.code === 'Space' && space) { e.preventDefault(); handTool(false); } });
  addEventListener('blur', () => { if (space) handTool(false); });
  $('#graph').addEventListener('pointerdown', () => { if (space) root.classList.add('grabbing'); }, true);
  addEventListener('pointerup', () => root.classList.remove('grabbing'));
  $('#b2d').onclick = () => { st.flat = !st.flat; if (R.flat) R.flat(); syncCtl(); };
  $('#bMotion').onclick = () => { st.motion = !st.motion; R.motion(); syncCtl(); };
  $('#bFit').onclick = () => R.fit(null, 900);
  $('#bTheme').onclick = () => { root.dataset.theme = isDark() ? 'light' : 'dark'; };
  $('#bBack').onclick = () => step('back');
  $('#bFwd').onclick = () => step('forward');
  $('#bHome').onclick = () => home(false);
  $('#bFClear').onclick = () => { clearFilters(); render(); };
  document.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault(); step(e.key === 'ArrowLeft' ? 'back' : 'forward');
  });
  const retheme = () => { R.theme(); syncCtl(); renderKey(); renderPanel(); };
  new MutationObserver(retheme).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  mq.addEventListener('change', () => { if (!root.dataset.theme) retheme(); });
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-id],[data-from],[data-to],[data-ex],[data-clear],[data-play],[data-type],[data-status],[data-tag],[data-full],[data-unhide]'); if (!t) return;
    const d = t.dataset;
    if (d.id) return select(d.id, true);
    if ('full' in d) { st.full = !st.full; return renderPanel(); }
    // "Show it anyway": turn off just the filters that hide the open note (an idea: its status and tag filters too).
    if (d.unhide) { const x = by[d.unhide]; const n = x.kind === 'note' ? note(x) : { spoke: x.spoke, type: 'idea' }; for (const f of FZ.filtersHiding(st, n)) { if (f === 'types') st.types.add(n.type || 'note'); else if (f === 'spokes') saveOn(FZ.spokeStep(st.on, SPN.length, 'toggle', n.spoke)); else st[f] = 'all'; } }
    if ('play' in d) { if (!P) { example(); render(); } return playPath(); }
    if (d.type) { if (st.types.has(d.type)) st.types.delete(d.type); else st.types.add(d.type); } else if (d.status) st.status = d.status; else if (d.tag) st.tag = d.tag;
    else if (d.from) { st.from = d.from; return pathSet(); } else if (d.to) { st.to = d.to; return pathSet(); } else if ('ex' in d) { example(); return pathSet(); } else if ('clear' in d) { st.from = st.to = ''; st.step = -1; R.stop(); }
    render();
  });
  syncCtl(); renderKey(); renderPanel(); R.paint();
  if (!N.length) { const f = $('#fail'); f.hidden = false; f.textContent = 'This brain has no notes to show yet.'; }
})();
