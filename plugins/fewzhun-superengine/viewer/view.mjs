// viewer/view.mjs: the graph page. `fewzhun graph view [spoke]` writes it into the workspace's data folder; the
// brain server serves the same page at /graph/<spoke>/graph.html. It is ONE offline HTML file: the notes a spoke
// shows (core/search.mjs read(), so the show rule, private paths, <private> text and retired rules all apply)
// joined to the spoke's graphify graph.json, then the vendored 3D library (vendor/), the logic script and app.js,
// all inlined. No CDN, no fonts, no network. Search, walk and path run in the page: the logic script is built
// from the real functions' source text (core/search.mjs tokens/sharesStem, core/walk.mjs walk, and the page
// functions below), so the page and the CLI cannot drift. It lives here, not in core/, because it reads the
// page's files beside it (core/ stays the self-contained format contract). A graph node is kept only when its source_file is a shown note,
// so a hidden or private note (or a concept graphify took from one) never reaches the page.
// ponytail: the walk runs over the kept part of the graph, so a path through a hidden note's concept is not
// followed; a hub page ranks all spokes together by match score (search.mjs merges spokes by rank).
// Node 20+, standard library only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { listNotes, parseNote } from '../core/notes.mjs';
import { STOP, bases, relatedWords, sameStem, sharesStem, tagsOf, tokens } from '../core/search.mjs';
import { CAP, MAX_LINKS, SATURATION, cmp, graphFile, norm, readGraph, walk } from '../core/walk.mjs';

const VIEWER = path.dirname(fileURLToPath(import.meta.url));
export const VENDOR = path.join(VIEWER, 'vendor', 'fz-graph-lib.min.js');
const LABEL_CHARS = 120;

const unset = (v) => !String(v ?? '').trim() || /^(null|~|""|'')$/i.test(String(v).trim());
const idList = (v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => String(x).trim()).filter((x) => !unset(x));
// approved (status active), draft (draft or conflict), replaced (superseded, or superseded_by set), else the
// status as written ("no status" when there is none; a log spoke shows those).
export function statusOf(fm) {
  const s = String(fm.status ?? '').trim().toLowerCase();
  if (!unset(fm.superseded_by) || s === 'superseded') return 'replaced';
  if (s === 'draft' || s === 'conflict') return 'draft';
  if (s === 'active') return 'approved';
  return s || 'no status';
}

// The page's data for these spokes. read(rel, spoke) -> search.mjs read()'s answer (ok false: not shown).
// A note's body is its whole text after the frontmatter, as read() gives it: <private> parts already removed.
// -> { spokes: [{ name, description }], notes: [...], graphs: [{ spoke, nodes, links, hyperedges }], missing: [spoke] }
export function viewData(cfg, spokes, { read, env } = {}) {
  const notes = []; const graphs = []; const missing = [];
  spokes.forEach((spoke, si) => {
    const at = new Map(); // vault-relative path -> note index
    for (const rel of listNotes(cfg.vault, cfg.spokes[spoke].folders, { env })) {
      const r = read(rel, spoke);
      if (!r?.ok) continue;
      const { fm, body } = parseNote(r.text);
      at.set(r.path, notes.length);
      notes.push({ spoke: si, path: r.path, id: r.id, title: r.title, type: r.type || '', status: statusOf(fm), tags: tagsOf(fm), aliases: idList(fm.aliases),
        replaces: idList(fm.supersedes), replacedBy: idList(fm.superseded_by), body: String(body).replace(/\r\n?/g, '\n').trim() });
    }
    // Only a graph Fewzhun built (<data>/graphs/<spoke>; a server's <root>/graphs): graphFile's 0.2.1 fallback,
    // <workspace>/graphify-out, is graphify run over the raw notes, so its labels can carry <private> text.
    const file = graphFile(cfg, spoke, { env });
    const g = cfg.mode === 'local' && file === path.join(cfg.workspace, 'graphify-out', 'graph.json') ? null : readGraph(file);
    if (g) graphs.push(embedGraph(g, si, at, notes)); else missing.push(spoke);
  });
  return { spokes: spokes.map((name) => ({ name, description: cfg.spokes[name].description || '' })), notes, graphs, missing };
}

// The kept part of one graph: nodes whose source_file is a shown note (matched the way walk.mjs matches a hit:
// the same path, or a path ending in /<it>), with that note's path as source_file so the page's walk matches it
// exactly; links between kept nodes; hyperedges by index, never by their (content-made) ids or labels.
const noteFinder = (at) => (file) => {
  const f = norm(file);
  if (!f) return undefined;
  const parts = f.split('/');
  for (let i = 0; i < parts.length; i++) { const k = at.get(parts.slice(i).join('/')); if (k !== undefined) return k; }
  return undefined;
};
function embedGraph(g, si, at, notes) {
  const noteOf = noteFinder(at);
  const nodes = []; const kept = new Set();
  for (const n of g.nodes || []) {
    if (n?.id == null || kept.has(String(n.id))) continue;
    const k = noteOf(n.source_file);
    if (k === undefined) continue;
    kept.add(String(n.id));
    nodes.push({ id: String(n.id), file_type: String(n.file_type ?? ''), source_file: notes[k].path, note: k,
      ...(n.file_type === 'document' ? {} : { label: String(n.label ?? n.id).slice(0, LABEL_CHARS) }), ...(Number.isFinite(n.community) ? { community: n.community } : {}) });
  }
  const links = [];
  for (const l of g.links || g.edges || []) {
    if (!l || !kept.has(String(l.source)) || !kept.has(String(l.target))) continue;
    const w = typeof l.confidence_score === 'number' ? l.confidence_score : typeof l.weight === 'number' && l.weight <= 1 ? l.weight : null;
    links.push({ source: String(l.source), target: String(l.target), relation: String(l.relation ?? ''), ...(w === null ? {} : { w }) });
  }
  const hyperedges = [];
  (g.hyperedges || []).forEach((h, i) => {
    if (h?.source_file && noteOf(h.source_file) === undefined) return;
    const members = (h?.nodes || []).map(String).filter((m) => kept.has(m));
    if (members.length >= 2) hyperedges.push({ id: `h${i}`, nodes: members });
  });
  return { spoke: si, nodes, links, hyperedges };
}

// A spoke's graph.json as a reader may get it (the server's /graph/<spoke>/graph.json, which `graph query|path|explain`
// hands to graphify): graphify's own format, holding only what the page holds. Nodes whose source_file is a note
// read() shows, links between them (from a shown note, or naming none), hyperedges from a shown note with their kept
// members (two or more). Nothing else: graphify's own "graph" part repeats every hyperedge, so it gets the kept
// ones only. -> graph or null
export function shownGraph(cfg, spoke, { read, env } = {}) {
  const g = readGraph(graphFile(cfg, spoke, { env }));
  if (!g) return null;
  const at = new Map();
  for (const rel of listNotes(cfg.vault, cfg.spokes[spoke].folders, { env })) { const r = read(rel, spoke); if (r?.ok) at.set(r.path, 0); }
  const noteOf = noteFinder(at);
  const shown = (file) => noteOf(file) !== undefined;
  const nodes = (g.nodes || []).filter((n) => n?.id != null && shown(n.source_file));
  const kept = new Set(nodes.map((n) => String(n.id)));
  const lk = g.links ? 'links' : 'edges';
  const links = (g[lk] || []).filter((l) => l && kept.has(String(l.source)) && kept.has(String(l.target)) && (l.source_file == null || shown(l.source_file)));
  const hyperedges = (g.hyperedges || []).filter((h) => h && shown(h.source_file)).map((h) => ({ ...h, nodes: (h.nodes || []).filter((m) => kept.has(String(m))) }))
    .filter((h) => h.nodes.length >= 2);
  return { directed: !!g.directed, multigraph: !!g.multigraph, graph: { hyperedges }, nodes, [lk]: links, hyperedges };
}

// ---------- the page's logic: these run in the browser (by their source text) and in the tests ----------
// Only STOP, tokens, relatedWords, sharesStem, walk and cmp may be named inside them (the logic script defines those).

// search.mjs's stem rule over the embedded notes, then search.mjs's walk merge: a note is a hit when it shares a
// word stem with the question (its title, aliases, tags or body); best first by where the stems match (title 3,
// tags 2, body 1), ties by path; with hits, the walk's two best notes take places limit-1 and limit.
// show(k): note k passes the page's filters. -> { hits: [{ k, score, why } | { k, walk: { score, depth } }], walk }
export function pageSearch(data, query, show = () => true, limit = 6) {
  const qt = [...new Set(tokens(query))];
  if (!qt.length) return { hits: [], walk: {} };
  const scored = [];
  data.notes.forEach((n, k) => {
    n.words ??= [...new Set(tokens(n.body))].join(' '); // the body's distinct words, made once on the page (not shipped: a smaller page)
    if (!show(k) || n.status === 'replaced' || !sharesStem(qt, [n.title, n.words, ...n.tags, ...n.aliases].join(' '))) return;
    const f = { title: tokens([n.title, ...n.aliases].join(' ')), tags: tokens(n.tags.join(' ')), body: tokens(n.words) };
    const m = { title: [], tags: [], body: [] };
    let score = 0;
    for (const q of qt) {
      const where = ['title', 'tags', 'body'].find((x) => f[x].some((w) => relatedWords(q, w)));
      if (where) { score += { title: 3, tags: 2, body: 1 }[where]; m[where].push(q); }
    }
    scored.push({ k, score, why: `Matched ${Object.entries(m).filter(([, v]) => v.length).map(([x, v]) => `${x}: ${v.join(', ')}`).join('; ')}` });
  });
  scored.sort((a, b) => b.score - a.score || cmp(data.notes[a.k].path, data.notes[b.k].path));
  const top = scored.slice(0, limit);
  const at = new Map(data.notes.map((n, k) => [`${n.spoke}\0${n.path}`, k]));
  const found = []; const why = {};
  for (const g of data.graphs) {
    const paths = top.filter((h) => data.notes[h.k].spoke === g.spoke).map((h) => data.notes[h.k].path);
    if (!paths.length) continue;
    const w = walk(g, paths);
    why[data.spokes[g.spoke].name] = w.reason;
    for (const p of w.paths) {
      const k = at.get(`${g.spoke}\0${p.path}`);
      if (k !== undefined && show(k) && data.notes[k].status !== 'replaced') found.push({ k, walk: { score: p.score, depth: p.depth } });
    }
  }
  found.sort((a, b) => b.walk.score - a.walk.score || a.walk.depth - b.walk.depth || cmp(data.notes[a.k].path, data.notes[b.k].path));
  const seen = new Set(top.map((h) => h.k));
  const extra = found.filter((h) => !seen.has(h.k)).slice(0, 2);
  const hits = limit > 2 && extra.length ? [...top.slice(0, limit - 2), ...extra, ...top.slice(limit - 2)].slice(0, limit) : top;
  return { hits, walk: why };
}

// Bridges: a graph idea (a concept node) in one spoke and one with the same name in another spoke are one idea
// seen twice, so a bridge joins them. Names match after lowercasing and folding every run of spaces and
// punctuation into one space; a name with no word of three or more letters that is not a stop word or a number
// never bridges (the stop word guard). Per spoke and name, the node first by id stands for the name, so a spoke
// never bridges to itself and the order of the nodes changes nothing. graphs: viewData's graphs. No model call.
// -> [{ source, target, label }]: drawn ids ("<graph>:<node id>"), the lower spoke first; by name, then spokes.
export function bridges(graphs) {
  const at = new Map(); // name -> Map(spoke -> drawn id)
  graphs.forEach((g, gi) => {
    for (const n of [...g.nodes].sort((a, b) => cmp(String(a.id), String(b.id)))) {
      if (n.file_type !== 'concept') continue;
      const name = String(n.label ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      if (!name.split(' ').some((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w))) continue;
      if (!at.has(name)) at.set(name, new Map());
      if (!at.get(name).has(g.spoke)) at.get(name).set(g.spoke, `${gi}:${n.id}`);
    }
  });
  const out = [];
  for (const [label, m] of [...at].sort((a, b) => cmp(a[0], b[0]))) {
    const ends = [...m].sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) out.push({ source: ends[i][1], target: ends[j][1], label });
  }
  return out;
}

// The drawn graph: one node per kept graph node (id "<graph>:<node id>"; a note's first document node is the
// note, every other node is an idea), one node per shown note no graph holds ("n:<k>"), the graph's links plus
// a "replaces" link between two shown notes and a "bridge" link between one idea in two spokes (bridges()).
// -> { N, by, adj, links, noteNode }
export function buildGraph(data) {
  const N = []; const by = {}; const adj = {}; const E = []; const noteNode = {};
  const add = (x) => { N.push(x); by[x.id] = x; adj[x.id] = []; };
  data.graphs.forEach((g, gi) => {
    for (const n of g.nodes) {
      const id = `${gi}:${n.id}`;
      const isNote = n.file_type === 'document' && noteNode[n.note] === undefined;
      if (isNote) noteNode[n.note] = id;
      add({ id, kind: isNote ? 'note' : 'idea', k: n.note, spoke: g.spoke, transit: n.file_type === 'concept', comm: `${g.spoke}:${n.community ?? '-'}`, label: isNote ? data.notes[n.note].title : String(n.label ?? n.id) });
    }
    for (const l of g.links) E.push({ source: `${gi}:${l.source}`, target: `${gi}:${l.target}`, rel: l.relation || 'related', c: typeof l.w === 'number' ? l.w : 0.5 });
  });
  data.notes.forEach((n, k) => {
    if (noteNode[k] !== undefined) return;
    noteNode[k] = `n:${k}`;
    add({ id: `n:${k}`, kind: 'note', k, spoke: n.spoke, transit: false, comm: `${n.spoke}:none`, label: n.title });
  });
  data.notes.forEach((n, k) => {
    for (const old of n.replaces) {
      const o = data.notes.findIndex((x) => x.spoke === n.spoke && x.id === old);
      if (o >= 0) E.push({ source: noteNode[k], target: noteNode[o], rel: 'replaces', c: 1 });
    }
  });
  for (const b of bridges(data.graphs)) E.push({ source: b.source, target: b.target, rel: 'bridge', c: 1 });
  const links = []; const seen = new Set();
  for (const l of E) {
    const kk = `${l.source}\0${l.target}\0${l.rel}`;
    if (!by[l.source] || !by[l.target] || l.source === l.target || seen.has(kk)) continue;
    seen.add(kk);
    links.push(l);
    adj[l.source].push({ o: l.target, rel: l.rel, c: l.c, out: true });
    adj[l.target].push({ o: l.source, rel: l.rel, c: l.c, out: false });
  }
  return { N, by, adj, links, noteNode };
}

// The shortest path between two drawn nodes over the nodes ok() lets through, or null.
export function findPath(adj, a, b, ok = () => true) {
  if (!adj[a] || !adj[b] || !ok(a) || !ok(b)) return null;
  const prev = new Map([[a, null]]); const q = [a];
  for (let i = 0; i < q.length && !prev.has(b); i++) for (const e of adj[q[i]]) if (ok(e.o) && !prev.has(e.o)) { prev.set(e.o, q[i]); q.push(e.o); }
  if (!prev.has(b)) return null;
  const p = [];
  for (let x = b; x !== null; x = prev.get(x)) p.unshift(x);
  return p;
}

// Why the walk brought note k: the drawn route from a hit's note through one or two concepts (the walk's own
// transit nodes) to it, as node ids [hit, concept, (concept), k], or null (a route through a hyperedge only).
// Never over a bridge: the walk runs inside one spoke's graph.
export function walkVia(G, k, hitKs) {
  const goal = new Set(hitKs.map((h) => G.noteNode[h]));
  const start = G.noteNode[k];
  const prev = new Map([[start, null]]);
  let front = [start]; let end = null;
  for (let d = 0; d < 3 && front.length && end === null; d++) {
    const next = [];
    for (const x of front) {
      for (const e of G.adj[x]) {
        if (end !== null || prev.has(e.o) || e.rel === 'bridge') continue;
        if (d > 0 && goal.has(e.o)) { prev.set(e.o, x); end = e.o; } else if (d < 2 && G.by[e.o].transit) { prev.set(e.o, x); next.push(e.o); }
      }
    }
    front = next;
  }
  if (end === null) return null;
  const ids = [];
  for (let x = end; x !== null; x = prev.get(x)) ids.push(x);
  return ids;
}

// The reading panel's history, as a browser keeps it. h = { list: [node ids], at: index of the open one }. The
// starting view (no note open) is '' and always the first entry, so going back far enough lands on it.
// open: a note ('' = the starting view) after the open one (forward history dropped; the same again changes
// nothing); back / forward: one step, never past either end. -> the new h (h itself when nothing moves).
export function historyStep(h, action, id) {
  if (!h.list.length) h = { list: [''], at: 0 };
  if (action === 'open') {
    if (h.list[h.at] === id) return h;
    const list = [...h.list.slice(0, h.at + 1), id];
    return { list, at: list.length - 1 };
  }
  if (action === 'back') return h.at > 0 ? { list: h.list, at: h.at - 1 } : h;
  if (action === 'forward') return h.at < h.list.length - 1 ? { list: h.list, at: h.at + 1 } : h;
  return h;
}

// The reading panel's preview: the note's first n characters, cut at a space, then "…"; the whole note when short.
export function cutBody(body, n = 600) {
  const t = String(body);
  return t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, '')}…`;
}

// A [[link]] target -> the index of the note it names, or -1: a note in the same spoke first, then any. A note
// matches by its id, title, an alias, its file name or its vault path (any case, ".md" optional); a "#heading"
// or "^block" part is ignored. ponytail: a scan per link; a name -> note map if a brain gets big.
export function resolveLink(data, spoke, target) {
  const t = String(target).replace(/[#^].*$/, '').replace(/\.md$/i, '').trim().toLowerCase();
  if (!t) return -1;
  const names = (n) => { const p = n.path.replace(/\.md$/i, ''); return [n.id, n.title, ...n.aliases, p, p.split('/').pop()].map((x) => String(x).toLowerCase()); };
  const ks = [];
  data.notes.forEach((n, k) => { if (names(n).includes(t)) ks.push(k); });
  return ks.find((k) => data.notes[k].spoke === spoke) ?? ks[0] ?? -1;
}

// A note's markdown as HTML, safely: every & < > " ' is escaped FIRST, so no HTML a note holds ever becomes page
// markup; then only these tags are made: headings, paragraphs, lists (task boxes as ☐ ☑), quotes, code, tables,
// rules, bold, italic, strike, highlight and links. A web link keeps an http(s) or mailto address only (an image
// shows its alt text); [[target|label]] is a button for the drawn node link(target) names, or plain text when
// link() names none. ponytail: line-based, no nesting inside quotes' lists or HTML blocks; enough for notes.
export function mdHtml(src, link = () => null) {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const un = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[e]));
  const btn = (id, label) => (id ? `<button class="lnk" data-id="${esc(id)}">${label}</button>` : label);
  function inline(s) {
    const keep = []; const put = (h) => `\u0001${keep.push(h) - 1}\u0002`;
    const back = (x) => x.replace(/\u0001(\d+)\u0002/g, (m, i) => back(keep[i]));
    s = s.replace(/`([^`]+)`/g, (m, c) => put(`<code>${c}</code>`))
      .replace(/!?\[\[([^\]]+?)\]\]/g, (m, x) => {
        const i = x.indexOf('|'); const t = (i < 0 ? x : x.slice(0, i)).replace(/\\$/, '');
        return put(btn(link(un(t)), i < 0 ? t : x.slice(i + 1)));
      })
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, (m, alt) => put(alt))
      .replace(/\[([^\]]+)\]\(\s*([^)\s]+)[^)]*\)/g, (m, t, u) => put(/^(https?:|mailto:)/i.test(un(u))
        ? `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>` : btn(link(un(u).replace(/%20/g, ' ')), t)))
      .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>').replace(/__(?=\S)([\s\S]*?\S)__/g, '<strong>$1</strong>')
      .replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?![*\w])/g, '$1<em>$2</em>').replace(/(^|\W)_(?=\S)([^_]*?\S)_(?!\w)/g, '$1<em>$2</em>')
      .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>').replace(/==(?=\S)([\s\S]*?\S)==/g, '<mark>$1</mark>');
    return back(s);
  }
  const cells = (r) => r.trim().replace(/^\|/, '').replace(/\|$/, '').split(/\|(?![^[]*\]\])/).map((c) => inline(c.trim()));
  function blocks(lines) {
    let out = ''; let para = [];
    const flush = () => { if (para.length) out += `<p>${para.map(inline).join('<br>')}</p>`; para = []; };
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]; let m;
      if ((m = /^\s*(`{3,}|~{3,})/.exec(l))) {
        flush(); const code = [];
        for (i++; i < lines.length && !lines[i].trim().startsWith(m[1]); i++) code.push(lines[i]);
        out += `<pre><code>${code.join('\n')}</code></pre>`;
      } else if (!l.trim()) flush();
      else if ((m = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(l))) { flush(); out += `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`; }
      else if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out += '<hr>'; }
      else if (/^\s*&gt;/.test(l)) {
        flush(); const q = [];
        for (; i < lines.length && /^\s*&gt;/.test(lines[i]); i++) q.push(lines[i].replace(/^\s*&gt;\s?/, ''));
        i--; out += `<blockquote>${blocks(q)}</blockquote>`;
      } else if (l.includes('|') && (lines[i + 1] || '').includes('|') && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1])) {
        flush(); const head = cells(l); let rows = '';
        for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) rows += `<tr>${cells(lines[i]).map((c) => `<td>${c}</td>`).join('')}</tr>`;
        i--; out += `<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
      } else if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
        flush(); const stack = [];
        for (; i < lines.length; i++) {
          const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
          if (!li) { if (stack.length && /^\s+\S/.test(lines[i])) { out += ` ${inline(lines[i].trim())}`; continue; } break; }
          const ind = li[1].replace(/\t/g, '    ').length; const tag = /\d/.test(li[2]) ? 'ol' : 'ul';
          while (stack.length && (ind < stack.at(-1).ind || (ind === stack.at(-1).ind && tag !== stack.at(-1).tag))) out += `</li></${stack.pop().tag}>`;
          if (!stack.length || ind > stack.at(-1).ind) { out += `<${tag}><li>`; stack.push({ ind, tag }); } else out += '</li><li>';
          out += inline(li[3].replace(/^\[([ xX])\](\s+|$)/, (m, x) => (x === ' ' ? '☐ ' : '☑ ')));
        }
        i--;
        while (stack.length) out += `</li></${stack.pop().tag}>`;
      } else para.push(l.trim());
    }
    flush();
    return out;
  }
  return blocks(esc(String(src).replace(/[\u0001\u0002]/g, '')).split('\n'));
}

// The page's filters f = { on (the spokes turned on, as indices; none given: every spoke), spoke ('all' or a spoke
// index as text), types (a Set), status, tag ('all' or one) }. Which of them hide note n ({ spoke, type, status,
// tags }; an idea passes type 'idea' and no status or tags): 'spokes' when its spoke is turned off.
export function filtersHiding(f, n) {
  const out = [];
  if (f.on && !f.on.includes(n.spoke)) out.push('spokes');
  if (f.spoke !== 'all' && String(n.spoke) !== f.spoke) out.push('spoke');
  if (!f.types.has(n.type || 'note')) out.push('types');
  if (f.status !== 'all' && n.status !== f.status) out.push('status');
  if (f.tag !== 'all' && !(n.tags || []).includes(f.tag)) out.push('tag');
  return out;
}
// How many filters are on: the spoke, the status, the tag, and each type turned off.
export function filterCount(f, types) {
  return (f.spoke !== 'all') + (f.status !== 'all') + (f.tag !== 'all') + types.filter((t) => !f.types.has(t)).length;
}

// The page's layout and names mode: a #layout=... or #labels=... in the address first, then the last choice saved
// (saved = { layout, labels } as localStorage holds them, null when none), then Deck and Hover. -> { layout, labels }
export function viewPrefs(saved, hash) {
  const pick = (k, ok, dflt) => {
    const h = (new RegExp(`(?:^|[#&])${k}=([a-z]+)`).exec(String(hash || '')) || [])[1];
    return ok.includes(h) ? h : ok.includes(saved && saved[k]) ? saved[k] : dflt;
  };
  return { layout: pick('layout', ['deck', 'rails', 'dock'], 'deck'), labels: pick('labels', ['all', 'hover', 'none'], 'hover') };
}

// The spokes shown, as indices into names (the page's spokes): #spokes=a,b in the address first, then the last
// choice saved (the same comma list, as localStorage holds it; null when none), then every spoke (the whole hub).
// A list that names no spoke of the page counts as none, so at least one spoke is always on. -> [indices], ascending
export function spokeSel(names, saved, hash) {
  const pick = (s) => {
    let t = String(s);
    try { t = decodeURIComponent(t); } catch { /* left as written */ }
    const want = t.split(',').map((x) => x.trim());
    return names.map((n, i) => (want.includes(n) ? i : -1)).filter((i) => i >= 0);
  };
  const h = (/(?:^|[#&])spokes=([^&]*)/.exec(String(hash || '')) || [])[1];
  for (const s of [h, saved]) if (s != null) { const on = pick(s); if (on.length) return on; }
  return names.map((n, i) => i);
}

// One click in the Spokes section: 'all' (the whole hub), 'only' spoke i, or 'toggle' spoke i on or off; the last
// spoke on never turns off. on: the spokes on now; n: how many the page has. -> [indices], ascending (on itself when
// nothing changes)
export function spokeStep(on, n, action, i) {
  if (action === 'all') return Array.from({ length: n }, (x, k) => k);
  if (!(Number.isInteger(i) && i >= 0 && i < n)) return on;
  if (action === 'only') return [i];
  if (action !== 'toggle') return on;
  const next = on.includes(i) ? on.filter((x) => x !== i) : [...on, i].sort((a, b) => a - b);
  return next.length ? next : on;
}

// Whether a drawn node shows its name. 'none': no names at all. 'hover': the pointed-at node, the search hits, the
// walk's notes, the path's notes and the open note, at every zoom. 'all': those, and every note once zoomed in close
// (near: zoomLabels(...).notes; a graph idea only when lit or pointed at). f = { hit, walk, path, sel }; isNote: a
// note, not a graph idea; hover: the pointer is on it.
export function labelShown(mode, isNote, f, hover, near) {
  if (mode === 'none') return false;
  return !!(hover || f.hit || f.walk || f.path || f.sel || (mode === 'all' && isNote && near));
}

// What text the map shows at this zoom (level of detail), in 3D and 2D alike. zoom: how much closer the view is than
// the whole graph fitted on screen (1 = fitted, 2 = twice as close: the 3D camera's distance to its target, the 2D
// map's width). Only Labels All follows the zoom; Hover and None add nothing by zooming (labelShown keeps the
// pointed-at, hit, walk, path and open notes' names under Hover and All). All: zoomed out, each spoke's name at its
// centre; from ZOOM.groups, the names of the ZOOM.top largest groups on screen (topGroups) fade in (opacity from 0.25
// to 1 over the next ZOOM.fade of zoom); from ZOOM.notes, the names of the notes on screen, decluttered, instead.
// Thresholds from the repro page's real camera (C:/fzwg/view/all-spokes.html, 12.12.26: 3 spokes, 1,619 notes,
// 5,849 nodes, 1,212 groups; fitted at distance 7,207, fov 50, 1024x768): every group is on screen up to zoom 1.5,
// about 1,060 at 2; 480 notes on screen at 6, 400 at 8 (their names, decluttered, still fill the map), 310 at 12;
// clicking a note flies to distance 150 (zoom 48). Checked in the Browser pane at zoom 1, 3 and 8 (3D)
// and 1, 2 and 11 (2D).
// -> { spokes: bool, groups: 0..1 (the group names' opacity; 0 = none), notes: bool }
export const ZOOM = { groups: 1.5, notes: 10, fade: 0.5, top: 20 };
export function zoomLabels(mode, zoom) {
  const z = Number(zoom) > 0 ? Number(zoom) : 1;
  if (mode !== 'all') return { spokes: false, groups: 0, notes: false };
  if (z >= ZOOM.notes) return { spokes: false, groups: 0, notes: true };
  if (z < ZOOM.groups) return { spokes: true, groups: 0, notes: false };
  return { spokes: false, groups: Math.min(1, 0.25 + (0.75 * (z - ZOOM.groups)) / (ZOOM.groups * ZOOM.fade)), notes: false };
}

// The groups whose names show in the middle band: the n with the most shown notes among those on screen (ties: by
// key). groups: [{ key, notes (shown notes in it), on (its name's anchor is on screen) }]. -> Set of keys
export function topGroups(groups, n = 20) {
  return new Set(groups.filter((g) => g.on && g.notes > 0).sort((a, b) => b.notes - a.notes || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).slice(0, n).map((g) => g.key));
}

// Whether holding Space turns on the hand tool (a drag moves the view): not while the focus is on a control, where
// Space keeps its own job: it presses a button, ticks a checkbox, opens a summary or a list, or types a space (a link,
// a field, editable text). tag: the focused element's tagName.
export function spacePans(tag, editable) {
  return !editable && !['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT', 'SUMMARY'].includes(String(tag || '').toUpperCase());
}

// How far to move a name so it sits inside the visible area, pad px in from each edge (a name at the screen's edge on
// a phone). box, area: { left, top, right, bottom } in screen px. -> [dx, dy], 0 when it fits or is wholly outside (its
// node is off screen: it stays there); a name wider or taller than the area keeps its left or top edge in.
export function clampBox(box, area, pad = 4) {
  if (box.right <= area.left || box.left >= area.right || box.bottom <= area.top || box.top >= area.bottom) return [0, 0];
  const one = (lo, hi, min, max) => (lo < min + pad || hi - lo > max - min - 2 * pad ? min + pad - lo : hi > max - pad ? max - pad - hi : 0);
  return [one(box.left, box.right, area.left, area.right), one(box.top, box.bottom, area.top, area.bottom)];
}

// The 3D view throwing after it started (three's tick in a headless or software-WebGL browser): the page switches
// to the 2D map, once. to2d: the switch. -> the window error handler: its first call switches (true), later calls
// do nothing (false); a switch that throws too is left at that.
export function fallbackOnce(to2d) {
  let done = false;
  return () => { if (done) return false; done = true; try { to2d(); } catch { /* the 2D map failed too */ } return true; };
}

// Whether a window error came from the 3D renderer's own frame (three-forcegraph's tickFrame, 3d-force-graph's
// _animationCycle) or WebGL, the errors that stop the 3D view. Any other page error leaves a working 3D view alone.
export function from3d(ev) {
  return /tickFrame|_animationCycle|WebGL/.test(`${ev && ev.message} ${ev && ev.error && ev.error.stack}`);
}

// The logic script: the functions above and the ones they use, by their own source text.
export function logicScript() {
  return ['"use strict";', 'var FZ = (() => {',
    `const STOP = new Set(${JSON.stringify([...STOP])});`, String(tokens), `const bases = ${bases};`, `const sameStem = ${sameStem};`, `const relatedWords = ${relatedWords};`, String(sharesStem),
    `const MAX_LINKS = ${MAX_LINKS}; const CAP = ${CAP}; const SATURATION = ${SATURATION};`, `const norm = ${norm};`, `const cmp = ${cmp};`, `const ZOOM = ${JSON.stringify(ZOOM)};`,
    String(walk), String(pageSearch), String(bridges), String(buildGraph), String(findPath), String(walkVia), String(historyStep),
    String(cutBody), String(resolveLink), String(mdHtml), String(filtersHiding), String(filterCount), String(viewPrefs), String(spokeSel), String(spokeStep), String(labelShown), String(zoomLabels), String(topGroups), String(spacePans), String(clampBox), String(fallbackOnce), String(from3d),
    'return { tokens, sharesStem, walk, pageSearch, bridges, buildGraph, findPath, walkVia, historyStep, cutBody, resolveLink, mdHtml, filtersHiding, filterCount, viewPrefs, spokeSel, spokeStep, labelShown, ZOOM, zoomLabels, topGroups, spacePans, clampBox, fallbackOnce, from3d };', '})();'].join('\n').replace(/\r\n/g, '\n');
}

const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'); // the same bytes from a Windows or a Unix checkout
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sha = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('base64');

// -> { html, hashes }: hashes are the base64 sha256 of each inline script, for a CSP script-src (the server's).
// The notes go in a JSON block (never run; every < escaped), so no note text can become page code.
export function viewPage(data, { title = 'Brain graph', lede = '' } = {}) {
  const scripts = [read(VENDOR), logicScript(), read(path.join(VIEWER, 'app.js'))];
  if (scripts.some((s) => /<\/script|<!--/i.test(s))) throw new Error('a page script holds </script or <!--');
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const tags = [`<script id="fz-data" type="application/json">${json}</script>`, ...['fz-lib', 'fz-logic', 'fz-app'].map((id, i) => `<script id="${id}">${scripts[i]}</script>`)].join('\n');
  const html = read(path.join(VIEWER, 'page.html')).replaceAll('{{TITLE}}', () => escHtml(title)).replace('{{LEDE}}', () => escHtml(lede)).replace('<!--FZ-SCRIPTS-->', () => tags);
  return { html, hashes: scripts.map(sha) };
}

// The page for these spokes with its title and lede. -> { html, hashes, notes, links, missing }
export function graphPage(cfg, spokes, { read: readNote, env } = {}) {
  const data = viewData(cfg, spokes, { read: readNote, env });
  const links = data.graphs.reduce((a, g) => a + g.links.length, 0);
  const lede = `${data.notes.length} notes and ${links} links in ${spokes.length === 1 ? 'this spoke' : `${spokes.length} spokes`}.${data.missing.length ? ` No graph yet for: ${data.missing.join(', ')}.` : ''} Read-only: nothing here changes the brain.`;
  const page = viewPage(data, { title: `Brain graph: ${spokes.length === 1 ? spokes[0] : 'all spokes'}`, lede });
  return { ...page, notes: data.notes.length, links, missing: data.missing, graphs: data.graphs.length };
}
