// The graph page (0.2.2 task 16): `graph view` writes ONE offline page; hidden and private notes never reach it;
// the page's own search is core/search.mjs's stem rule plus core/walk.mjs's walk; the path is found; the 2D SVG
// map is there for a browser with no WebGL. Stand-in notes and graph.json; no graphify, no model, no network.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { execFile } from 'node:child_process';
import { PLUGIN } from './helpers.mjs';
import { checkConfig } from '../../core/config.mjs';
import { createSearch, sharesStem, tokens } from '../../core/search.mjs';
import { workDir } from '../../core/engine.mjs';
import { VENDOR, graphPage } from '../../viewer/view.mjs';

const CLI = path.join(PLUGIN, 'cli', 'fewzhun.mjs');
const SPOKE = 'detailing-tips';
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const put = (root, rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const md = (id, title, body, extra = '', status = 'active') => `---\nid: ${id}\ntype: rule\ntitle: ${title}\nstatus: ${status}\n${extra}---\n${body}\n`;
const doc = (rel) => ({ id: rel, file_type: 'document', label: rel, source_file: `/stage/${rel}`, community: 0 });
const concept = (id, from, community = 0) => ({ id, file_type: 'concept', label: id.replace(/-/g, ' '), source_file: `/stage/${from}`, community });
const edge = (source, target, relation = 'references') => ({ source, target, relation, confidence_score: 0.8 });
const R = (x) => `${SPOKE}/${x}.md`;
const MD = 'md-notes';
const BETA = ['# Heading one', 'Some **bold**, *italic*, `code`, ~~gone~~, ==lit==, a [site](https://example.com) and [bad](javascript:alert).',
  '- one', '  - nested', '- [x] done', '1. first', '> quoted', '', '| a | b |', '|---|---|', '| [[alpha-id]] | [[Alpha Title\\|the alpha]] |', '',
  'Links: [[First Letter]], [[alpha-file]], [[md-notes/alpha-file#Tail heading]], [[nowhere-note]].', '```', '**not bold** <b>x</b>', '```'].join('\n');
const EVIL = '<script>alert(1)</script> <img src=x onerror=alert(2)> [x](javascript:alert(3)) [[<img src=y onerror=alert(4)>]] <a href="https://e.com" onclick="z">a</a>';

// The walk's two notes (bug 6) plus four more shown notes, one replaced, one draft, one under private/, one with
// a <private> part, and a graph that links wheels -> paint care -> sun -> water spots -> glass. The draft, the
// replaced and the private notes are in the graph too (a graph built before they were hidden), with a concept each.
let ws; let data; let env; let cfg;
before(() => {
  ws = tmp('fz-view-ws-'); data = tmp('fz-view-data-');
  env = { ...process.env, LOCALAPPDATA: data, XDG_DATA_HOME: data };
  for (const k of ['FEWZHUN_CONFIG', 'FEWZHUN_BOX_CONFIG', 'FEWZHUN_URL', 'FEWZHUN_BOX_URL', 'NODE_OPTIONS', 'NODE_PATH']) delete env[k];
  put(ws, '.claude/revxl/fewzhun.json', `${JSON.stringify({ install_id: 'view-test-0001', spokes: { [SPOKE]: { folders: [SPOKE], policy: 'curated' } } }, null, 2)}\n`);
  put(ws, R('never-wash-in-direct-sun'), md('never-wash-in-direct-sun', 'Never wash in direct sun', 'Never wash in direct sun; soap dries and spots.'));
  put(ws, R('rinse-wheels-first'), md('rinse-wheels-first', 'Rinse wheels first', "Always rinse wheels first so brake dust doesn't splash onto clean paint."));
  put(ws, R('glass-last'), md('glass-last', 'Glass goes last', 'Clean the glass last with its own towel.', 'tags: [glass]\n'));
  put(ws, R('two-bucket'), md('two-bucket', 'Two-bucket wash', 'One bucket of suds, one of rinse water, so grit stays out of the mitt.'));
  put(ws, R('clay-after-wash'), md('clay-after-wash', 'Clay after the wash', 'Clay the panels once they are washed and dry.', 'supersedes: old-clay\n'));
  put(ws, R('towel-care'), md('towel-care', 'Towel care', 'Microfiber towels go in their own load. <private>axolotl secret code</private> No softener.'));
  put(ws, R('old-clay'), md('old-clay', 'Old quokka method', 'quokka words only', 'superseded_by: clay-after-wash\n', 'superseded'));
  put(ws, R('zeppelin-plan'), md('zeppelin-plan', 'Draft zeppelin plan', 'zeppelin draft words', '', 'draft'));
  put(ws, R('private/narwhal'), md('narwhal', 'Private narwhal note', 'narwhal words'));
  const docs = ['never-wash-in-direct-sun', 'rinse-wheels-first', 'glass-last', 'two-bucket', 'clay-after-wash', 'towel-care', 'old-clay', 'zeppelin-plan', 'private/narwhal'].map((x) => doc(R(x)));
  const graph = {
    nodes: [...docs, concept('paint-care', R('rinse-wheels-first')), concept('water-spots', R('never-wash-in-direct-sun'), 1),
      concept('quokka-trick', R('old-clay')), concept('zeppelin-engine', R('zeppelin-plan')), concept('narwhal-tusk', R('private/narwhal'))],
    links: [edge(R('rinse-wheels-first'), 'paint-care'), edge('paint-care', R('never-wash-in-direct-sun')), edge(R('never-wash-in-direct-sun'), 'water-spots'),
      edge('water-spots', R('glass-last')), edge('zeppelin-engine', R('never-wash-in-direct-sun')), edge('quokka-trick', R('glass-last')), edge('narwhal-tusk', R('two-bucket'))],
    hyperedges: [{ id: 'zeppelin-group', label: 'zeppelin group', nodes: ['zeppelin-engine', R('two-bucket')], source_file: `/stage/${R('zeppelin-plan')}` }],
  };
  // The reading panel's notes (a second spoke, not in fewzhun.json): a long note whose <private> part comes after
  // the preview's cut, a markdown note linking to it by id, title, alias, file name and path, and an HTML attack.
  put(ws, `${MD}/alpha-file.md`, md('alpha-id', 'Alpha Title', `${'Lead words for the preview. '.repeat(30)}\n\n<private>\nkiwibird secret line\nmore kiwibird\n</private>\n\n## Tail heading\nThe end.`, 'aliases: [First Letter]\n'));
  put(ws, `${MD}/beta.md`, md('beta', 'Beta', BETA));
  put(ws, `${MD}/evil.md`, md('evil', 'Evil', EVIL));
  cfg = checkConfig({ install_id: 'view-test-0001', spokes: { [SPOKE]: { folders: [SPOKE], policy: 'curated' } } }, { mode: 'local', workspace: ws });
  put(workDir(cfg, { env }), path.join('graphs', SPOKE, 'graph.json'), JSON.stringify(graph)); // where graph build puts it
  put(ws, 'graphify-out/graph.json', JSON.stringify(graph)); // core search's walk here reads graphFile with the process env: the 0.2.1 place
});
after(() => { for (const d of [ws, data]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

function fz(args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { cwd: ws, env, encoding: 'utf8', timeout: 120000, windowsHide: true }, (e, out, err) => resolve({ code: e ? (typeof e.code === 'number' ? e.code : 99) : 0, out, err }));
  });
}
const page = () => graphPage(cfg, [SPOKE], { read: (rel, spoke) => createSearch(cfg, { env }).read(rel, { spoke }), env });
const block = (html, id) => { const m = new RegExp(`<script id="${id}"[^>]*>([\\s\\S]*?)</script>`).exec(html); assert.ok(m, `no ${id} block`); return m[1]; };
const dataOf = (html) => JSON.parse(block(html, 'fz-data'));
const logicOf = (html) => vm.runInThisContext(`(() => { ${block(html, 'fz-logic')}\nreturn FZ; })()`); // this realm: deepEqual sees plain arrays
const mdPage = () => { const c = checkConfig({ spokes: { [MD]: { folders: [MD], policy: 'curated' } } }, { mode: 'local', workspace: ws }); return graphPage(c, [MD], { read: (rel, spoke) => createSearch(c, { env }).read(rel, { spoke }), env }); };
const TAGS_MADE = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr', 'strong', 'em', 'del', 'mark', 'a', 'button']);

test('graph view writes ONE self-contained page into <data>/viewer/<workspace folder>/ (not the guarded workspaces/) and prints its path; nothing is fetched (no script, link, font or import URL); --open opens it; there is no --publish', async () => {
  const r = await fz(['graph', 'view']);
  assert.equal(r.code, 0, r.err);
  const file = /Saved to (.+)$/m.exec(r.out)?.[1].trim();
  assert.equal(file, path.join(data, 'revxl', 'fewzhun-superengine', 'viewer', 'id-view-test-0001', 'all-spokes.html'), r.out);
  assert.ok(!file.includes(`${path.sep}workspaces${path.sep}`));
  const html = fs.readFileSync(file, 'utf8');
  for (const rx of [/<script\b[^>]*\bsrc\s*=/i, /<link\b/i, /@import/i, /@font-face/i, /url\(\s*['"]?\s*(https?:)?\/\//i, /\b(src|href)\s*=\s*['"]?\s*(https?:)?\/\//i, /<iframe/i, /import\(\s*['"`]https?:/i]) {
    assert.doesNotMatch(html, rx, String(rx));
  }
  assert.equal(block(html, 'fz-lib'), fs.readFileSync(VENDOR, 'utf8').replace(/\r\n/g, '\n'), 'the vendored bundle is inlined, byte for byte');
  assert.equal((html.match(/<script\b/g) || []).length, 4, 'data, library, logic, app');
  const out = path.join(ws, 'out', 'tips.html');
  const p = await fz(['graph', 'view', SPOKE, '--out', out]);
  assert.equal(p.code, 0, p.err);
  assert.ok(p.out.includes(`Saved to ${out}`) && fs.existsSync(out));
  assert.doesNotMatch(p.out, /default browser/);
  // --out must be an .html file outside Fewzhun's own files: the config, the guarded <data>/workspaces
  const cfgFile = path.join(ws, '.claude', 'revxl', 'fewzhun.json'); const cfgText = fs.readFileSync(cfgFile, 'utf8');
  for (const [bad, why] of [[cfgFile, /must be a file name ending in \.html/], [path.join(ws, 'out', 'tips.md'), /ending in \.html/],
    [path.join(workDir(cfg, { env }), 'x.html'), /may not be inside Fewzhun's own files/]]) {
    const b = await fz(['graph', 'view', SPOKE, '--out', bad]);
    assert.equal(b.code, 2, bad); assert.match(b.err, why);
  }
  // and not inside a rule output (a claude-rules folder)
  fs.writeFileSync(cfgFile, `${JSON.stringify({ install_id: 'view-test-0001', spokes: { [SPOKE]: { folders: [SPOKE], policy: 'curated', outputs: [{ kind: 'claude-rules', dir: '.claude/rules' }] } } }, null, 2)}\n`);
  try {
    const b = await fz(['graph', 'view', SPOKE, '--out', path.join(ws, '.claude', 'rules', 'x.html')]);
    assert.equal(b.code, 2, b.out + b.err); assert.match(b.err, /may not be inside Fewzhun's own files/);
  } finally { fs.writeFileSync(cfgFile, cfgText); }
  assert.equal(fs.readFileSync(cfgFile, 'utf8'), cfgText, 'the config is untouched');
  assert.ok(!fs.existsSync(path.join(workDir(cfg, { env }), 'x.html')) && !fs.existsSync(path.join(ws, 'out', 'tips.md')));
  assert.notEqual((await fz(['graph', 'view', SPOKE, '--publish'])).code, 0, '--publish is gone');
  // --open: the CLI opens the page itself (here a stand-in opener records the file)
  const opener = path.join(ws, 'opener.mjs'); const seen = path.join(ws, 'opened.txt');
  fs.writeFileSync(opener, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(seen)}, process.argv[2]);\n`);
  const o = await new Promise((resolve) => { execFile(process.execPath, [CLI, 'graph', 'view', SPOKE, '--open'], { cwd: ws, env: { ...env, FEWZHUN_OPENER: opener }, encoding: 'utf8', timeout: 120000 }, (e, out) => resolve({ code: e ? 1 : 0, out })); });
  assert.equal(o.code, 0);
  assert.match(o.out, /was opened in the default browser/);
  for (let i = 0; i < 50 && !fs.existsSync(seen); i++) await new Promise((res) => { setTimeout(res, 100); });
  assert.equal(fs.readFileSync(seen, 'utf8'), path.join(data, 'revxl', 'fewzhun-superengine', 'viewer', 'id-view-test-0001', `${SPOKE}.html`));
  assert.equal((await fz(['graph', 'view', 'nope'])).code, 2, 'an unknown spoke is refused');
  // --json (WSSE contract item 7, 0.2.3): { ok, file, opened, notes, links, missing }
  const j = JSON.parse((await fz(['graph', 'view', SPOKE, '--json'])).out);
  assert.deepEqual([j.ok, j.file, j.opened, typeof j.notes, Array.isArray(j.missing)], [true, path.join(data, 'revxl', 'fewzhun-superengine', 'viewer', 'id-view-test-0001', `${SPOKE}.html`), false, 'number', true]);
});

test('hidden and private notes never reach the page: not the draft, the replaced or the private/ note, not their concepts or hyperedge, not a <private> part', () => {
  const { html } = page();
  const d = dataOf(html);
  assert.deepEqual(d.notes.map((n) => n.path).sort(), ['clay-after-wash', 'glass-last', 'never-wash-in-direct-sun', 'rinse-wheels-first', 'towel-care', 'two-bucket'].map(R));
  for (const word of ['zeppelin', 'quokka', 'narwhal', 'axolotl', 'private/']) assert.ok(!html.toLowerCase().includes(word), `${word} leaked`);
  assert.deepEqual(d.graphs[0].nodes.filter((n) => n.file_type === 'concept').map((n) => n.id), ['paint-care', 'water-spots']);
  assert.deepEqual(d.graphs[0].hyperedges, []);
  const clay = d.notes.find((n) => n.id === 'clay-after-wash');
  assert.deepEqual([clay.status, clay.replaces], ['approved', ['old-clay']], 'what it replaces is named, the replaced note is not shown');
  assert.match(d.notes.find((n) => n.id === 'towel-care').body, /\[private part removed\]/);
});

test('a graph in the workspace\'s graphify-out/ (the 0.2.1 place, graphify over the raw notes) is never read: a label made from a <private> part never reaches the page; the spoke shows its notes with no links', () => {
  const w = tmp('fz-view-old-');
  try {
    put(w, R('towel-care'), md('towel-care', 'Towel care', 'Microfiber towels go in their own load. <private>pangolin vault combo</private> No softener.'));
    put(w, 'graphify-out/graph.json', JSON.stringify({ nodes: [doc(R('towel-care')), concept('pangolin-vault-combo', R('towel-care'))], links: [edge(R('towel-care'), 'pangolin-vault-combo')] }));
    const c = checkConfig({ install_id: 'view-test-0002', spokes: { [SPOKE]: { folders: [SPOKE], policy: 'curated' } } }, { mode: 'local', workspace: w });
    const p = graphPage(c, [SPOKE], { read: (rel, spoke) => createSearch(c, { env }).read(rel, { spoke }), env });
    assert.ok(!p.html.toLowerCase().includes('pangolin'), 'the private-made label never reaches the page');
    assert.deepEqual([p.graphs, p.missing, p.notes, p.links], [0, [SPOKE], 1, 0]);
  } finally { fs.rmSync(w, { recursive: true, force: true }); }
});

test('the page\'s search is core/search.mjs\'s stem rule and walk: the walk case finds nothing, a shared stem finds the note, and the walk adds the same note in the same place', async () => {
  const { html } = page();
  const d = dataOf(html); const FZ = logicOf(html);
  // The page has no engine: it checks every shown note. So core's engine here returns every shown note above
  // the meaning floor, and only the stem rule (and the walk) decide; the order is the engine's in core, the match
  // score's in the page, so the hits are compared as sets, and in order where there is one hit.
  const engine = () => d.notes.map((n, i) => ({ path: n.path, score: 1 - i / 100, scores: { semantic: 0.86 } })); // above the 0.85 floor
  const ids = (hits) => hits.map((h) => d.notes[h.k].id);
  const set = (a) => [...a].sort();
  for (const q of ['what should I do before polishing', 'when should I avoid washing', 'brake dust on the paint', 'towels', 'glass streaks', 'polish the clay']) {
    const off = await createSearch(cfg, { engine }).search(q);
    const on = await createSearch({ ...cfg, search: { walk: true } }, { engine }).search(q);
    const p = FZ.pageSearch(d, q).hits;
    assert.deepEqual(set(ids(p.filter((h) => !h.walk))), set(off.hits.map((h) => h.id)), `stem rule: ${q}`);
    assert.deepEqual(set(ids(p)), set(on.hits.map((h) => h.id)), `with the walk: ${q}`);
  }
  assert.deepEqual(FZ.pageSearch(d, 'what should I do before polishing').hits, [], 'the walk case (bug 6) finds nothing');
  for (const n of d.notes) for (const q of ['polishing', 'washing', 'brake', 'towels', 'glass']) assert.equal(FZ.sharesStem(tokens(q), [n.title, n.words, ...n.tags].join(' ')), sharesStem(tokens(q), [n.title, n.words, ...n.tags].join(' ')), `${q} / ${n.id}`);
  const walked = await createSearch({ ...cfg, search: { walk: true } }, { engine }).search('brake dust on the paint');
  const p = FZ.pageSearch(d, 'brake dust on the paint');
  assert.deepEqual(ids(p.hits), walked.hits.map((h) => h.id));
  assert.deepEqual(ids(p.hits), ['rinse-wheels-first', 'never-wash-in-direct-sun']);
  assert.deepEqual(p.hits[1].walk, walked.hits[1].walk, 'the walk\'s score and depth');
  const G = FZ.buildGraph(d);
  assert.deepEqual(FZ.walkVia(G, p.hits[1].k, [p.hits[0].k]).map((x) => G.by[x].label), ['Rinse wheels first', 'paint care', 'Never wash in direct sun'], 'the reason: the route the walk took');
  assert.deepEqual(ids(FZ.pageSearch(d, 'brake dust on the paint', (k) => d.notes[k].id !== 'never-wash-in-direct-sun').hits), ['rinse-wheels-first'], 'a filtered-out note is never added');
});

test('premortem 3: the page ships no per-note word lists; it rebuilds them from the bodies and its search answers exactly as with the shipped lists', () => {
  const { html } = page();
  const d = dataOf(html); const FZ = logicOf(html);
  assert.ok(d.notes.every((n) => !('words' in n)), 'no words in the page data');
  const old = structuredClone(d);
  for (const n of old.notes) n.words = [...new Set(tokens(n.body))].join(' '); // what 0.2.2 shipped before
  for (const q of ['what should I do before polishing', 'when should I avoid washing', 'brake dust on the paint', 'towels', 'glass streaks', 'polish the clay', 'microfiber load', 'soap spots']) {
    assert.deepEqual(FZ.pageSearch(structuredClone(d), q), FZ.pageSearch(old, q), q);
  }
});

test('premortem 8: an error from the 3D renderer after it started switches the page to the 2D map once; later errors and other errors do nothing', () => {
  const { html } = page();
  const FZ = logicOf(html);
  let n = 0;
  const h = FZ.fallbackOnce(() => { n++; });
  assert.deepEqual([h(), h(), h(), n], [true, false, false, 1]);
  const bad = FZ.fallbackOnce(() => { throw new Error('no 2D either'); });
  assert.deepEqual([bad(), bad()], [true, false], 'a switch that throws is left at that, never a loop');
  const ev = (stack, message = 'x') => ({ message, error: { stack } });
  assert.equal(FZ.from3d(ev("TypeError: Cannot read properties of undefined (reading 'tick')\n    at i (p.html:1:9)\n    at A.tickFrame (p.html:1:8)\n    at A._animationCycle (p.html:1:7)")), true, 'three\'s tick in the render frame');
  assert.equal(FZ.from3d({ message: 'Error creating WebGL context.', error: null }), true, 'WebGL itself');
  assert.equal(FZ.from3d(ev('TypeError: x is undefined\n    at renderPanel (p.html:9:9)\n    at HTMLButtonElement.onclick (p.html:9:1)')), false, 'an unrelated page error leaves the 3D view alone');
  assert.equal(FZ.from3d({ message: 'Script error.', error: null }), false, 'a cross-origin error with no stack too');
  const app = block(html, 'fz-app');
  assert.match(app, /if \(!SVG\) \{\n {4}const to2d = FZ\.fallbackOnce\(\(\) => \{[\s\S]*?R = viewSvg\(\$\('#graph'\)\);[\s\S]*?window\.addEventListener\('error', \(e\) => \{ if \(FZ\.from3d\(e\)\) to2d\(\); \}\);/, 'the page wires it to the 3D renderer\'s window errors, only when the 3D view started');
  assert.doesNotMatch(app, /\.d3ReheatSimulation\(/, 'graphData and numDimensions reheat in the digest that builds the layout; a reheat before it lets a frame tick no layout');
});

test('the path between two notes is found through the graph; none when an end or the middle is filtered out, or nothing links them', () => {
  const { html } = page();
  const d = dataOf(html); const FZ = logicOf(html);
  const G = FZ.buildGraph(d);
  const at = (id) => G.noteNode[d.notes.findIndex((n) => n.id === id)];
  const p = FZ.findPath(G.adj, at('rinse-wheels-first'), at('glass-last'));
  assert.deepEqual(p.map((x) => G.by[x].label), ['Rinse wheels first', 'paint care', 'Never wash in direct sun', 'water spots', 'Glass goes last']);
  assert.equal(FZ.findPath(G.adj, at('rinse-wheels-first'), at('glass-last'), (x) => x !== at('never-wash-in-direct-sun')), null);
  assert.equal(FZ.findPath(G.adj, at('rinse-wheels-first'), at('two-bucket')), null);
  assert.ok(G.adj[at('clay-after-wash')], 'a shown note the graph does not hold is still drawn');
});

test('the 2D SVG map is there for a browser with no WebGL (or #svg in the address), with the same search, filters and path', () => {
  const { html } = page();
  const app = block(html, 'fz-app');
  assert.match(app, /getContext\('webgl2'\) \|\| c\.getContext\('webgl'\)/);
  assert.match(app, /svg\(&\|\$\)\/\.test\(location\.hash\) \|\| !L \|\| !webgl\(\)/);
  assert.match(app, /function viewSvg\(el\)/);
  assert.match(app, /createElementNS\(NS, t\)/);
  assert.match(app, /'http:\/\/www\.w3\.org\/2000\/svg'/);
  assert.match(app, /if \(SVG\) \{ R = viewSvg\(/);
});

test('the reading panel\'s history works like a browser: the starting view is the first entry, so back always reaches home; back and forward stop at the ends, the same note twice is one entry, a new note after going back drops the forward history; the page has both buttons', () => {
  const { html } = page();
  const { historyStep: s } = logicOf(html);
  let h = s({ list: [], at: -1 }, 'back');
  assert.deepEqual(h, { list: [''], at: 0 }, 'a fresh history starts at home');
  assert.equal(s(h, 'back'), h, 'nothing before home');
  for (const id of ['a', 'b', 'b', 'c']) h = s(h, 'open', id);
  assert.deepEqual(h, { list: ['', 'a', 'b', 'c'], at: 3 });
  assert.equal(s(h, 'forward'), h, 'nothing ahead');
  h = s(s(s(h, 'back'), 'back'), 'back');
  assert.deepEqual(h, { list: ['', 'a', 'b', 'c'], at: 0 }, 'back enough lands on home');
  assert.equal(s(h, 'back'), h, 'never past the start');
  h = s(s(h, 'forward'), 'forward');
  assert.deepEqual(h, { list: ['', 'a', 'b', 'c'], at: 2 });
  h = s(h, 'open', 'd');
  assert.deepEqual(h, { list: ['', 'a', 'b', 'd'], at: 3 }, 'c, the forward history, is dropped');
  assert.deepEqual(s(h, 'open', ''), { list: ['', 'a', 'b', 'd', ''], at: 4 }, 'the home button is a step too');
  assert.deepEqual(s({ list: [], at: -1 }, 'open', 'a'), { list: ['', 'a'], at: 1 });
  assert.match(html, /<button type="button" class="btn" id="bBack" aria-label="Back to the previous note"[^>]*disabled>/);
  assert.match(html, /<button type="button" class="btn" id="bFwd" aria-label="Forward to the next note"[^>]*disabled>/);
  const app = block(html, 'fz-app');
  assert.match(app, /e\.altKey[\s\S]*ArrowLeft[\s\S]*step\(e\.key === 'ArrowLeft' \? 'back' : 'forward'\)/);
  assert.match(app, /let hist = \{ list: \[''\], at: 0 \};/, 'the page starts its history at home');
  assert.match(app, /if \(hist\.list\[hist\.at\]\) select\(hist\.list\[hist\.at\], true, true\); else home\(true\);/, 'stepping onto home shows the starting view');
});

test('the home button (⌂ beside ← →) returns to the starting view: no note open, search, filters and path cleared, camera fit to everything', () => {
  const { html } = page();
  assert.match(html, /id="bFwd"[^>]*>→<\/button><button type="button" class="btn" id="bHome" aria-label="Home: the starting view"[^>]*>⌂<\/button>/);
  const app = block(html, 'fz-app');
  assert.match(app, /\$\('#bHome'\)\.onclick = \(\) => home\(false\);/);
  const fn = /function home\(fromHistory\) \{([\s\S]*?)\n  \}/.exec(app)?.[1];
  assert.ok(fn, 'no home()');
  for (const rx of [/historyStep\(hist, 'open', ''\)/, /clearFilters\(\)/, /q: '', sel: null, from: '', to: ''/, /\$\('#q'\)\.value = ''/, /R\.fit\(null, 900\)/]) assert.match(fn, rx);
  assert.match(app, /const clearFilters = \(\) => Object\.assign\(st, \{ spoke: 'all', types: new Set\(TYPES\), status: 'all', tag: 'all' \}\);/);
});

test('the reading panel shows a preview and a "Show full note" button; the page holds the whole note, without its frontmatter, and a <private> section never reaches the page', () => {
  const { html } = mdPage();
  const d = dataOf(html); const FZ = logicOf(html);
  const a = d.notes.find((n) => n.id === 'alpha-id');
  assert.ok(a.body.length > 600 && a.body.endsWith('## Tail heading\nThe end.'), 'the whole body is embedded, past the old 600-character cut');
  assert.match(a.body, /\[private part removed\]/);
  assert.ok(!/kiwibird/i.test(html), 'the <private> section leaked into the page');
  assert.ok(!/^id: alpha-id/m.test(a.body) && !a.body.startsWith('---'), 'frontmatter stays out of the body');
  const cut = FZ.cutBody(a.body);
  assert.ok(cut.length <= 601 && cut.endsWith('…') && a.body.startsWith(cut.slice(0, -1)), 'a cut preview');
  assert.equal(FZ.cutBody('short note'), 'short note', 'a short note is its own preview: no button');
  const app = block(html, 'fz-app');
  assert.match(app, /data-full aria-expanded="\$\{st\.full\}">\$\{st\.full \? 'Show less' : 'Show full note'\}/);
  assert.match(app, /FZ\.mdHtml\(st\.full \? n\.body : cut, link\)/);
  assert.match(app, /if \('full' in d\) \{ st\.full = !st\.full; return renderPanel\(\); \}/);
  assert.match(html, /\.body\.full\{max-height:60vh;overflow:auto\}/, 'the full note scrolls');
});

test('a note\'s markdown is rendered (headings, lists, task boxes, bold, italic, code, strike, highlight, quotes, tables, links), and a fenced block stays literal', () => {
  const { html } = mdPage();
  const d = dataOf(html); const FZ = logicOf(html);
  const out = FZ.mdHtml(d.notes.find((n) => n.id === 'beta').body);
  for (const s of ['<h1>Heading one</h1>', '<strong>bold</strong>', '<em>italic</em>', '<code>code</code>', '<del>gone</del>', '<mark>lit</mark>',
    '<a href="https://example.com" target="_blank" rel="noopener noreferrer">site</a>', '<ul><li>one<ul><li>nested</li></ul></li><li>☑ done</li></ul>', '<ol><li>first</li></ol>',
    '<blockquote><p>quoted</p></blockquote>', '<table><thead><tr><th>a</th><th>b</th></tr></thead>', '<pre><code>**not bold** &lt;b&gt;x&lt;/b&gt;</code></pre>']) assert.ok(out.includes(s), `missing ${s} in ${out}`);
  assert.ok(!/javascript:/i.test(out.match(/href="[^"]*"/g).join(' ')), 'only http(s) and mailto links get an address');
  assert.match(out, /and bad\./, 'a javascript: link shows its text only');
});

test('no HTML from a note ever reaches the DOM: <script>, an onerror image and an onclick link render as text', () => {
  const { html } = mdPage();
  const d = dataOf(html); const FZ = logicOf(html);
  const evil = d.notes.find((n) => n.id === 'evil').body;
  assert.equal(evil, EVIL, 'the note is embedded as written (as JSON text)');
  assert.ok(!/<script>alert|<img/i.test(html), 'the page holds no note markup');
  for (const link of [() => null, () => 'x" onclick="y']) {
    const out = FZ.mdHtml(evil, link);
    for (const m of out.matchAll(/<\/?([a-z0-9]+)/gi)) assert.ok(TAGS_MADE.has(m[1].toLowerCase()), `made a <${m[1]}> tag: ${out}`);
    assert.ok(!/<(script|img)|<a href="https:\/\/e\.com"|href="javascript/i.test(out), out);
    assert.ok(out.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && out.includes('&lt;img src=x onerror=alert(2)&gt;'), out);
    assert.ok(!/ on\w+="/.test(out.replace(/data-id="[^"]*"/g, '')), `an event attribute: ${out}`);
  }
  assert.match(FZ.mdHtml('[[a]]', () => 'x" onclick="y'), /^<p><button class="lnk" data-id="x&quot; onclick=&quot;y">a<\/button><\/p>$/, 'a node id is escaped too');
});

test('[[target]] and [[target|label]] open the note they name (by id, title, alias, file name or path; the same spoke first) through the history; an unresolved one is plain text', () => {
  const { html } = mdPage();
  const d = dataOf(html); const FZ = logicOf(html);
  const a = d.notes.findIndex((n) => n.id === 'alpha-id');
  for (const t of ['alpha-id', 'Alpha Title', 'first letter', 'alpha-file', 'md-notes/alpha-file', 'md-notes/alpha-file.md', 'alpha-file#Tail heading', 'Alpha Title^block']) assert.equal(FZ.resolveLink(d, 0, t), a, t);
  for (const t of ['nowhere-note', '', '#Tail heading']) assert.equal(FZ.resolveLink(d, 0, t), -1, t);
  const two = { notes: [{ ...d.notes[a], spoke: 0 }, { ...d.notes[a], spoke: 1 }] };
  assert.equal(FZ.resolveLink(two, 1, 'alpha-id'), 1, 'the same spoke first');
  const link = (t) => { const k = FZ.resolveLink(d, 0, t); return k < 0 ? null : `n:${k}`; };
  const out = FZ.mdHtml(d.notes.find((n) => n.id === 'beta').body, link);
  const btn = (label) => `<button class="lnk" data-id="n:${a}">${label}</button>`;
  for (const s of [`<td>${btn('alpha-id')}</td><td>${btn('the alpha')}</td>`, `Links: ${btn('First Letter')}, ${btn('alpha-file')}, ${btn('md-notes/alpha-file#Tail heading')}, nowhere-note.`]) assert.ok(out.includes(s), `missing ${s} in ${out}`);
  const app = block(html, 'fz-app');
  assert.match(app, /const link = \(t\) => \{ const o = FZ\.resolveLink\(D, n\.spoke, t\); return o < 0 \? null : noteNode\[o\]; \};/);
  assert.match(app, /if \(d\.id\) return select\(d\.id, true\);/, 'a link button opens the note through select(), which records it in the history');
  assert.match(app, /if \(!fromHistory\) hist = FZ\.historyStep\(hist, 'open', id\);/);
});

test('filters show when on: "Filters (N)" and a Clear button; a note hidden by filters offers "Show it anyway", which turns off just the filters hiding it', () => {
  const { html } = page();
  const FZ = logicOf(html);
  const T = ['decision', 'rule', 'idea'];
  const f = { spoke: 'all', types: new Set(T), status: 'all', tag: 'all' };
  assert.equal(FZ.filterCount(f, T), 0);
  const on = { spoke: '1', types: new Set(['rule']), status: 'draft', tag: 'glass' };
  assert.equal(FZ.filterCount(on, T), 5, 'the spoke, the status, the tag and two types turned off');
  const n = { spoke: 0, type: 'rule', status: 'approved', tags: ['glass'] };
  assert.deepEqual(FZ.filtersHiding(f, n), []);
  assert.deepEqual(FZ.filtersHiding(on, n), ['spoke', 'status']);
  assert.deepEqual(FZ.filtersHiding({ ...on, spoke: 'all', status: 'all' }, { ...n, type: 'decision', tags: [] }), ['types', 'tag']);
  assert.match(html, /<button type="button" class="trig" id="bF" data-open="pF"[^>]*>[\s\S]*?<span class="tl">Filters<\/span><span class="fcount" id="fN"><\/span>/, 'the Filter button carries the count');
  assert.match(html, /<div class="fly pop" id="pF"[\s\S]*?<button type="button" class="btn" id="bFClear"[^>]*hidden>Clear every filter<\/button>/);
  const app = block(html, 'fz-app');
  assert.match(app, /\$\('#fN'\)\.textContent = nf \|\| ''; \$\('#bF'\)\.setAttribute\('aria-label', nf \? `Filters \(\$\{nf\}\)` : 'Filters'\); \$\('#bFClear'\)\.hidden = !nf;/);
  assert.match(app, /\$\('#bFClear'\)\.onclick = \(\) => \{ clearFilters\(\); render\(\); \};/);
  assert.match(app, /const why = st\.on\.includes\(x\.spoke\) \? 'Hidden by the current filters\.' : `Its spoke, \$\{esc\(SPN\[x\.spoke\]\)\}, is turned off\.`;/);
  assert.match(app, /<p class="mute small">\$\{why\} <button class="btn" data-unhide="\$\{esc\(x\.id\)\}">Show it anyway<\/button>/);
  assert.match(app, /for \(const f of FZ\.filtersHiding\(st, n\)\) \{ if \(f === 'types'\) st\.types\.add\(n\.type \|\| 'note'\); else if \(f === 'spokes'\) saveOn\(FZ\.spokeStep\(st\.on, SPN\.length, 'toggle', n\.spoke\)\); else st\[f\] = 'all'; \}/, 'a note of a spoke turned off: its spoke turns on');
  assert.match(app, /const noteOk = \(k\) => !FZ\.filtersHiding\(st, D\.notes\[k\]\)\.length;/, 'the page filters by the same rule');
});

test('one set of controls, three layouts: Deck, Rails and Dock each place the Ask, View, Filter, Path, Go and Key sections and the reading panel; the View section switches layout and names; no inline handler', () => {
  const { html } = page();
  const at = (id) => { const m = new RegExp(`<section class="sec[^"]*" id="${id}" data-sec="(\\w+)"`).exec(html); assert.ok(m, `no section ${id}`); return m[1]; };
  assert.deepEqual(['sAsk', 'sView', 'sSpokes', 'sFilter', 'sPath', 'sGo', 'sKey'].map(at), ['ask', 'view', 'spokes', 'filter', 'path', 'nav', 'key']);
  for (const id of ['res', 'vw', 'pS', 'pF', 'pP', 'kp']) assert.match(html, new RegExp(`<div class="fly[^"]*" id="${id}"`), `menu ${id}`);
  for (const id of ['res', 'vw', 'pS', 'pF', 'pP', 'kp']) assert.match(html, new RegExp(`data-open="${id}" aria-controls="${id}" aria-expanded="false"`), `a button opens ${id}`);
  assert.match(html, /<aside id="panel" class="glass" data-sec="read" aria-label="Note reader">/);
  assert.match(html, /<button type="button" id="ptab"[^>]*data-panel[^>]*>/, 'the folded panel\'s tab');
  assert.match(html, /<button type="button" class="btn ronly" id="bPanel" data-panel/, 'Rails: the panel toggle on the Go rail');
  assert.match(html, /<div id="rail" aria-hidden="true"><\/div>/, 'Rails: the left rail');
  for (const v of ['deck', 'rails', 'dock']) {
    assert.match(html, new RegExp(`<button type="button" data-lay="${v}" aria-pressed="false"`), `the switch offers ${v}`);
    assert.ok((html.match(new RegExp(`\\[data-layout=${v}\\]`, 'g')) || []).length >= 10, `${v} has its own placement rules`);
  }
  for (const v of ['all', 'hover', 'none']) assert.match(html, new RegExp(`<button type="button" data-labels="${v}" aria-pressed="false"`));
  assert.match(html, /<div class="seg3" role="group" aria-label="Layout">/);
  assert.match(html, /<div class="seg3" role="group" aria-label="Note names">/);
  for (const hue of ['ask', 'view', 'spokes', 'filter', 'path', 'nav']) assert.match(html, new RegExp(`--${hue}:light-dark\\(#[0-9a-f]{6},#[0-9a-f]{6}\\)`), `${hue}: a color in each theme`);
  const tpl = fs.readFileSync(path.join(PLUGIN, 'viewer', 'page.html'), 'utf8');
  assert.doesNotMatch(tpl, /\son[a-z]+\s*=/i, 'no inline event handler (the CSP allows the page\'s scripts by hash only)');
  assert.doesNotMatch(tpl, /<script/i, 'no script in the template');
  const app = block(html, 'fz-app');
  assert.match(app, /function setLayout\(v\) \{ st\.layout = v; store\('layout', v\); root\.dataset\.layout = v;/);
  assert.match(app, /function setLabels\(v\) \{ st\.labels = v; store\('labels', v\);/);
  assert.match(app, /s\.getItem\(`fz\.viewer\.\$\{k\}`\)[\s\S]*?s\.setItem\(`fz\.viewer\.\$\{k\}`, v\); \} catch/, 'namespaced keys; a sandboxed page (no storage) falls back to the defaults');
  assert.match(app, /const pref = FZ\.viewPrefs\(\{ layout: store\('layout'\), labels: store\('labels'\) \}, location\.hash\);/);
});

test('the layout and the names mode are remembered: the address (#layout=rails, #labels=all) first, then the saved choice, then Deck and Hover; an unknown value is ignored', () => {
  const { viewPrefs: p } = logicOf(page().html);
  assert.deepEqual(p(null, ''), { layout: 'deck', labels: 'hover' }, 'the defaults');
  assert.deepEqual(p({ layout: null, labels: null }, ''), { layout: 'deck', labels: 'hover' });
  assert.deepEqual(p({ layout: 'dock', labels: 'none' }, ''), { layout: 'dock', labels: 'none' }, 'the saved choice');
  assert.deepEqual(p({ layout: 'dock', labels: 'none' }, '#layout=rails'), { layout: 'rails', labels: 'none' }, 'the address wins');
  assert.deepEqual(p({}, '#svg&layout=dock&labels=all'), { layout: 'dock', labels: 'all' }, 'beside #svg');
  assert.deepEqual(p({ layout: 'sideways', labels: 'some' }, '#layout=upside&labels=x'), { layout: 'deck', labels: 'hover' }, 'unknown values fall back');
  assert.deepEqual(p({ layout: 'rails' }, '#xlayout=dock'), { layout: 'rails', labels: 'hover' }, 'only a whole key counts');
});

test('names on the graph: None shows none; Hover shows only the pointed-at node and the search hits, walk notes, path notes and open note; All adds every note but not the graph ideas', () => {
  const { labelShown: s } = logicOf(page().html);
  const off = { hit: false, walk: false, path: false, sel: false };
  for (const k of ['hit', 'walk', 'path', 'sel']) {
    assert.equal(s('hover', true, { ...off, [k]: true }, false), true, `hover keeps ${k}`);
    assert.equal(s('hover', false, { ...off, [k]: true }, false), true, `an idea that is ${k} keeps its name`);
    assert.equal(s('none', true, { ...off, [k]: true }, true), false, `none hides ${k}`);
  }
  assert.equal(s('hover', true, off, false), false, 'hover: a plain note is unnamed');
  assert.equal(s('hover', true, off, true), true, 'hover: until it is pointed at');
  assert.equal(s('hover', false, off, true), true);
  assert.equal(s('all', true, off, false, true), true, 'all, zoomed in close: every note');
  assert.equal(s('all', true, off, false, false), false, 'all, farther out: no plain note (0.2.3 task 5b)');
  assert.equal(s('all', false, off, false, true), false, 'all: not the graph ideas');
  assert.equal(s('all', false, off, true), true);
  assert.equal(s('none', true, off, true, true), false, 'none: not even the pointed-at node');
  const app = block(page().html, 'fz-app');
  assert.match(app, /const show = V\.has\(n\.id\) && FZ\.labelShown\(st\.labels, n\.kind === 'note', f, hv, lod\.notes\);/, '3D uses the rule');
  assert.match(app, /if \(!V\.has\(x\.id\) \|\| !FZ\.labelShown\(st\.labels, x\.kind === 'note', f, hv, lod\.notes\) \|\| !inView\(/, '2D uses the rule');
  assert.match(app, /v\.glow\.scale\.setScalar\(v\.r \* \(hv \? 10 :/, '3D: the pointed-at node glows bigger');
  assert.match(app, /c\.style\.filter = hv \? `drop-shadow/, '2D: the pointed-at dot glows');
});

test('0.2.3 task 5b: zoom labels, per setting x zoom band: None nothing; Hover only the pointed-at, hit, walk, path and open notes; All spokes out, the top groups fading in, then note names; group names obey the setting', () => {
  const { zoomLabels: z, labelShown: s, topGroups, ZOOM } = logicOf(page().html);
  const off = { hit: false, walk: false, path: false, sel: false };
  const bands = { out: 1, mid: (ZOOM.groups + ZOOM.notes) / 2, near: ZOOM.notes * 2 };
  assert.ok(ZOOM.groups > 1 && ZOOM.notes > ZOOM.groups && ZOOM.top === 20, JSON.stringify(ZOOM));
  // What each note shows: a plain note, the pointed-at one, a search hit, a walk note, a path note and the open one.
  const notes = (mode, l) => [s(mode, true, off, false, l.notes), s(mode, true, off, true, l.notes), ...['hit', 'walk', 'path', 'sel'].map((k) => s(mode, true, { ...off, [k]: true }, false, l.notes))];
  for (const [band, zoom] of Object.entries(bands)) {
    const none = z('none', zoom); const hover = z('hover', zoom); const all = z('all', zoom);
    assert.deepEqual(none, { spokes: false, groups: 0, notes: false }, `none, ${band}: no spoke or group names`);
    assert.deepEqual(notes('none', none), [false, false, false, false, false, false], `none, ${band}: no note names`);
    assert.deepEqual(hover, { spokes: false, groups: 0, notes: false }, `hover, ${band}: zooming adds no text`);
    assert.deepEqual(notes('hover', hover), [false, true, true, true, true, true], `hover, ${band}: only the pointed-at, hit, walk, path and open notes`);
    assert.deepEqual(notes('all', all).slice(1), [true, true, true, true, true], `all, ${band}: the pointed-at note and the hits always keep their names`);
    assert.equal(notes('all', all)[0], band === 'near', `all, ${band}: a plain note's name only zoomed in close`);
    assert.equal(all.spokes, band === 'out', `all, ${band}: spoke names only zoomed out`);
    assert.equal(all.groups > 0, band === 'mid', `all, ${band}: group names only in between`);
  }
  assert.equal(z('all', ZOOM.groups).groups, 0.25, 'group names start faint');
  assert.ok(z('all', ZOOM.groups * 1.2).groups > 0.25 && z('all', ZOOM.groups * 1.2).groups < 1, 'and fade in as you zoom');
  assert.equal(z('all', ZOOM.notes - 0.01).groups, 1);
  assert.deepEqual(z('all', 0), z('all', 1), 'no zoom yet (before the first fit) counts as fitted');
  assert.deepEqual(z('all', ZOOM.groups - 0.01), { spokes: true, groups: 0, notes: false });
  assert.deepEqual(z('all', ZOOM.notes), { spokes: false, groups: 0, notes: true });
  // The largest groups on screen, by shown notes; off-screen and empty groups never count; ties by key.
  const gs = Array.from({ length: 30 }, (x, i) => ({ key: `g${String(i).padStart(2, '0')}`, notes: i % 15, on: i !== 29 }));
  const top = [...topGroups(gs, 20)];
  assert.equal(top.length, 20);
  assert.ok(!top.includes('g29'), 'off screen');
  assert.ok(!top.includes('g00') && !top.includes('g15'), 'no shown notes');
  assert.deepEqual(top.slice(0, 3), ['g14', 'g13', 'g28'], 'most notes first, ties by key');
  const app = block(page().html, 'fz-app');
  assert.match(app, /const z = FZ\.zoomLabels\(st\.labels, zoomNow\(\)\);/, '3D: each frame follows the zoom');
  assert.match(app, /const lod = FZ\.zoomLabels\(st\.labels, fitW \? fitW \/ vb\.w : 1\);/, '2D: each redraw follows the zoom');
  assert.equal((app.match(/FZ\.topGroups\(/g) || []).length, 2, 'both views name only the top groups');
  assert.doesNotMatch(app, /o\.lab\.visible = m\.length > 0/, 'a group name is no longer shown just because its group shows');
});

// Two spokes in one page (the hub page, `graph view` with no spoke): detailing-tips and md-notes, each with its own
// graph; md-notes' graph has "Paint  Care!" (the same idea as detailing-tips' "paint care"), "Water-Spots" and a
// stop-word-only "The".
const hubPage = () => {
  const c = checkConfig({ install_id: 'view-test-0003', spokes: { [SPOKE]: { folders: [SPOKE], policy: 'curated' }, [MD]: { folders: [MD], policy: 'curated' } } }, { mode: 'local', workspace: ws });
  const g = (spoke) => path.join(workDir(c, { env }), 'graphs', spoke, 'graph.json');
  if (!fs.existsSync(g(MD))) {
    put(path.dirname(g(SPOKE)), 'graph.json', fs.readFileSync(path.join(workDir(cfg, { env }), 'graphs', SPOKE, 'graph.json'), 'utf8'));
    const mdoc = (x) => ({ id: x, file_type: 'document', label: x, source_file: `/stage/${MD}/${x}.md`, community: 0 });
    const idea = (id, label, from) => ({ id, file_type: 'concept', label, source_file: `/stage/${MD}/${from}.md`, community: 0 });
    put(path.dirname(g(MD)), 'graph.json', JSON.stringify({
      nodes: [mdoc('alpha-file'), mdoc('beta'), mdoc('evil'), idea('pc', 'Paint  Care!', 'beta'), idea('ws', 'Water-Spots', 'alpha-file'), idea('the', 'The', 'beta')],
      links: [edge('beta', 'pc'), edge('alpha-file', 'ws'), edge('beta', 'the')],
    }));
  }
  return graphPage(c, [SPOKE, MD], { read: (rel, spoke) => createSearch(c, { env }).read(rel, { spoke }), env });
};

test('spokes: #spokes=a,b in the address first, then the saved choice, then the whole hub; a list naming no spoke counts as none; a click toggles, "only" or the whole hub, and the last spoke on stays on', () => {
  const { spokeSel: s, spokeStep: t, filtersHiding: fh } = logicOf(page().html);
  const names = ['obsidian', 'revup', 'client-work'];
  assert.deepEqual(s(names, null, ''), [0, 1, 2], 'the whole hub by default (a page with no storage too)');
  assert.deepEqual(s(names, 'revup', ''), [1], 'the saved choice');
  assert.deepEqual(s(names, 'revup', '#spokes=client-work,obsidian'), [0, 2], 'the address wins, in page order');
  assert.deepEqual(s(names, null, '#svg&spokes=revup&layout=dock'), [1], 'beside other keys');
  assert.deepEqual(s(names, null, '#spokes=client%2Dwork%2Crevup'), [1, 2], 'URL-encoded');
  assert.deepEqual(s(names, 'revup', '#spokes=nope'), [1], 'an address naming no spoke of the page falls to the saved choice');
  assert.deepEqual(s(names, 'gone,also-gone', '#spokes='), [0, 1, 2], 'nothing usable: the whole hub');
  assert.deepEqual(s(names, null, '#xspokes=revup'), [0, 1, 2], 'only a whole key counts');
  assert.deepEqual(s(names, null, '#spokes=%E0%A4%A'), [0, 1, 2], 'a broken escape is not an error');
  assert.deepEqual(t([0, 1, 2], 3, 'toggle', 1), [0, 2]);
  assert.deepEqual(t([0, 2], 3, 'toggle', 1), [0, 1, 2]);
  const one = [2];
  assert.equal(t(one, 3, 'toggle', 2), one, 'the last spoke on stays on');
  assert.deepEqual(t([0, 1, 2], 3, 'only', 1), [1]);
  assert.deepEqual(t([1], 3, 'all'), [0, 1, 2]);
  for (const bad of [-1, 3, NaN, undefined]) assert.deepEqual(t([0], 3, 'toggle', bad), [0], `no spoke ${bad}`);
  // which notes show for a selection: a note of a spoke turned off is hidden, by the same rule as the filters
  const f = { on: [0, 2], spoke: 'all', types: new Set(['rule', 'idea']), status: 'all', tag: 'all' };
  assert.deepEqual(fh(f, { spoke: 1, type: 'rule', status: 'approved', tags: [] }), ['spokes']);
  assert.deepEqual(fh(f, { spoke: 2, type: 'rule', status: 'approved', tags: [] }), []);
  assert.deepEqual(fh({ ...f, spoke: '0' }, { spoke: 1, type: 'rule', status: 'approved', tags: [] }), ['spokes', 'spoke'], '"Show it anyway" turns the spoke on and ends the spoke filter');
  assert.deepEqual(fh({ ...f, on: undefined }, { spoke: 1, type: 'rule', status: 'approved', tags: [] }), [], 'no selection given: every spoke');
});

test('bridges: one graph idea in two spokes (the same name after case, spaces and punctuation) is joined once; never inside one spoke, never a document, never a stop-word name; the same answer for any node order', () => {
  const { bridges: b } = logicOf(page().html);
  const c = (id, label, file_type = 'concept') => ({ id, label, file_type });
  const graphs = [
    { spoke: 0, nodes: [c('a1', 'Paint care'), c('a2', 'paint-care'), c('a3', 'The'), c('a4', 'of the 2024'), c('a5', 'Glass'), c('a6', 'AI'), c('d', 'Glass', 'document')] },
    { spoke: 1, nodes: [c('b1', '  PAINT  care!! '), c('b2', 'the'), c('b3', 'of the 2024'), c('b4', 'glass'), c('b5', 'ai'), c('d', 'glass', 'document')] },
    { spoke: 2, nodes: [c('c1', 'Paint, Care'), c('c2', 'Water spots')] },
  ];
  const want = [
    { source: '0:a5', target: '1:b4', label: 'glass' },
    { source: '0:a1', target: '1:b1', label: 'paint care' }, { source: '0:a1', target: '2:c1', label: 'paint care' }, { source: '1:b1', target: '2:c1', label: 'paint care' },
  ];
  assert.deepEqual(b(graphs), want, 'the first node by id stands for its spoke; "the", "of the 2024" and "ai" never bridge');
  const shuffled = graphs.map((g) => ({ ...g, nodes: [...g.nodes].reverse() }));
  assert.deepEqual(b(shuffled), want, 'deterministic: node order changes nothing');
  assert.deepEqual(b(graphs), b(graphs));
  assert.deepEqual(b([{ spoke: 0, nodes: [c('x', 'Paint care'), c('y', 'paint care')] }]), [], 'no bridge inside one spoke');
  assert.ok(b(graphs).every((x) => x.source.split(':')[0] !== x.target.split(':')[0]), 'no self-bridge');
});

test('the hub page: bridges are drawn links ("also in <spoke>"); search and path keep to the spokes that are on, and a path may cross spokes over a bridge; the walk never does', () => {
  const { html } = hubPage();
  const d = dataOf(html); const FZ = logicOf(html);
  assert.deepEqual(d.spokes.map((s) => s.name), [SPOKE, MD]);
  assert.deepEqual(FZ.bridges(d.graphs).map((x) => x.label), ['paint care', 'water spots']);
  const G = FZ.buildGraph(d);
  const br = G.links.filter((l) => l.rel === 'bridge');
  assert.deepEqual(br.map((l) => [G.by[l.source].label, G.by[l.target].label]), [['paint care', 'Paint  Care!'], ['water spots', 'Water-Spots']]);
  const at = (id) => G.noteNode[d.notes.findIndex((n) => n.id === id)];
  const on = (sel) => (x) => sel.includes(G.by[x].spoke);
  assert.deepEqual(FZ.findPath(G.adj, at('rinse-wheels-first'), at('beta'), on([0, 1])).map((x) => G.by[x].label), ['Rinse wheels first', 'paint care', 'Paint  Care!', 'Beta'], 'across the bridge');
  assert.equal(FZ.findPath(G.adj, at('rinse-wheels-first'), at('beta'), on([0])), null, 'beta\'s spoke off: no path');
  assert.equal(FZ.findPath(G.adj, at('rinse-wheels-first'), at('glass-last'), on([1])), null, 'their spoke off: no path');
  const spokesOf = (sel) => [...new Set(FZ.pageSearch(d, 'glass bold', (k) => sel.includes(d.notes[k].spoke)).hits.map((h) => d.notes[h.k].spoke))].sort();
  assert.deepEqual(spokesOf([0, 1]), [0, 1], 'both spokes on: hits from both');
  assert.deepEqual(spokesOf([0]), [0], 'only the spokes that are on');
  assert.deepEqual(spokesOf([1]), [1]);
  // the walk stays inside one spoke: no reason routed over a bridge
  const via = FZ.walkVia(G, d.notes.findIndex((n) => n.id === 'beta'), [d.notes.findIndex((n) => n.id === 'rinse-wheels-first')]);
  assert.equal(via, null);
  const app = block(html, 'fz-app');
  assert.match(app, /const relText = \(e\) => \(e\.rel === 'bridge' \? `also in \$\{esc\(SPN\[by\[e\.o\]\.spoke\]\)\}`/, 'Connections and the path name the other spoke');
  assert.match(app, /const all = adj\[x\.id\]\.filter\(\(e\) => e\.rel !== 'bridge' \|\| st\.on\.includes\(by\[e\.o\]\.spoke\)\);/, 'a bridge to a spoke turned off is not listed');
  assert.match(app, /on: FZ\.spokeSel\(SPN, store\('spokes'\), location\.hash\) \}/, 'the address, the saved choice (namespaced, try/catch store), the whole hub');
  assert.match(app, /store\('spokes', on\.map\(\(i\) => SPN\[i\]\)\.join\(','\)\)/, 'saved by name');
  assert.match(app, /const vis = \(x\) => \(x\.kind === 'note' \? noteOk\(x\.k\) : st\.on\.includes\(x\.spoke\) &&/, 'an idea follows its spoke');
  assert.match(app, /'stroke-dasharray': '5 4'/, '2D: a bridge is dashed');
  assert.match(app, /s2 === 'br' \? rgba\(p\.br, 0\.85\)/, 'a bridge has its own color');
  assert.match(app, /\$\('#sSpokes'\)\.hidden = SPN\.length < 2;/, 'one spoke: no Spokes section');
  assert.match(html, /<section class="sec" id="sSpokes" data-sec="spokes" aria-label="Spokes" hidden>/);
  for (const v of ['deck', 'rails', 'dock']) assert.match(html, new RegExp(`\\[data-layout=${v}\\][^{]*#(pS|sSpokes)`), `${v} places the Spokes section`);
});

test('Space held is the hand tool (drag moves the view), except while the focus is on a button, link, field, checkbox, select, summary or editable text, where Space keeps its own job; the key shows how', () => {
  const { spacePans: s } = logicOf(page().html);
  for (const tag of ['BODY', 'CANVAS', 'svg', 'DIV', '']) assert.equal(s(tag, false), true, tag);
  for (const tag of ['BUTTON', 'button', 'A', 'INPUT', 'input', 'TEXTAREA', 'SELECT', 'SUMMARY']) assert.equal(s(tag, false), false, tag);
  assert.equal(s('DIV', true), false, 'editable text');
  const app = block(page().html, 'fz-app');
  assert.match(app, /if \(!FZ\.spacePans\(a \? a\.tagName : '', !!\(a && a\.isContentEditable\)\)\) return;\n\s*e\.preventDefault\(\); if \(!space\) handTool\(true\);/, 'no page scroll, no button press');
  assert.match(app, /pan: \(on\) => \{ ctrl\.mouseButtons\.LEFT = on \? THREE\.MOUSE\.PAN : THREE\.MOUSE\.ROTATE; \}/, '3D: a left drag pans while Space is held');
  assert.match(app, /Hold Space and drag to move · drag to turn · scroll to zoom/);
  assert.match(page().html, /\.space #graph,\.space #graph \*\{cursor:grab!important\}/);
});

test('a name near the edge of the map is moved back inside it (a phone at 375px wide), 4px in; one that fits stays; one wider than the map keeps its left edge in; one wholly off the map stays; the 2D and 3D names and the 2D pill use it', () => {
  const { clampBox: c } = logicOf(page().html);
  const area = { left: 0, top: 0, right: 375, bottom: 667 };
  const box = (left, top, w = 120, h = 20) => ({ left, top, right: left + w, bottom: top + h });
  assert.deepEqual(c(box(100, 300), area), [0, 0], 'fits: stays');
  assert.deepEqual(c(box(300, 300), area), [-49, 0], 'past the right edge: moved left');
  assert.deepEqual(c(box(-60, 300), area), [64, 0], 'past the left edge: moved right');
  assert.deepEqual(c(box(100, -12), area), [0, 16], 'above the top: moved down');
  assert.deepEqual(c(box(100, 660), area), [0, -17], 'below the bottom: moved up');
  assert.deepEqual(c(box(320, 655), area), [-69, -12], 'a corner: both');
  assert.deepEqual(c(box(50, 300, 500), area), [-46, 0], 'wider than the map: left edge in');
  assert.deepEqual(c(box(300, 300), area, 0), [-45, 0], 'no pad: flush with the edge');
  assert.deepEqual(c(box(20, 300), { left: 40, top: 60, right: 375, bottom: 667 }), [24, 0], 'an area that does not start at 0');
  assert.deepEqual(c(box(400, 300), area), [0, 0], 'wholly off the screen (its node is too): left there');
  assert.deepEqual(c(box(100, -40), area), [0, 0], 'wholly above: left there');
  const app = block(page().html, 'fz-app');
  assert.match(app, /const d = FZ\.clampBox\(\{ left: r\.left - o\[0\]/, 'declutter moves each name first');
  assert.match(app, /items\.push\(\{ el: lb, p: prio\(x\), move: /, '2D: the name and its pill move together');
  assert.match(app, /declutter\(items, svg\);/);
  assert.match(app, /items\.push\(\{ el: o\.div, p: 5 \}\); \} \}\r?\n\s+declutter\(items, el\);/, '3D: names and group names');
});
