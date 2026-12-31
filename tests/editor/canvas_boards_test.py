"""S6a done-test: the Beat Map and Sketches boards end to end, plus the ways they must refuse.

  EDITOR_SE_HOME=<state> python -X utf8 -I tests/editor/canvas_boards_test.py
  python -X utf8 -I tests/editor/canvas_boards_test.py --data-only  # static controls + Send, with mutants; no browser
  ... --only "<part of a case name>"                                 # that case (and the seed it needs)

<state> is an installed editor state folder (node, chrome-headless-shell, puppeteer-core); it is only read.
Prints one "✓ <case>" / "✗ <case>: <why>" line per case, then "N passed, M failed". Exit 0 only when all pass.
The browser work runs through canvas_boards_click.js (puppeteer-core, headless shell, a fresh profile per browser).
"""
import base64, contextlib, copy, datetime, hashlib, http.client, io, json, os, re, shutil, socket, subprocess, sys, tempfile, threading, time
from pathlib import Path
from html.parser import HTMLParser

sys.path.insert(0, str(Path(__file__).resolve().parent))
from editor_test_state import isolated_home

PLUGIN = Path(__file__).resolve().parents[2] / "plugins/editor-superengine"
DOCTOR = PLUGIN / "skills/editor-doctor/scripts"
CANVAS = PLUGIN / "skills/reel-canvas-build/scripts"
sys.path.insert(0, str(PLUGIN / "skills/_shared"))
sys.path.insert(0, str(DOCTOR))
from win_encoding import ensure_utf8_output  # noqa: E402
import runtime as rt  # noqa: E402
import check_deps  # noqa: E402  (writes editor.config.json the way the doctor does)
TOOL_HOME = rt.state_dir()

SERVER = DOCTOR / "board_server.py"
SEED = CANVAS / "make_beat_map.py"
SCHEMA = CANVAS / "beat_schema.py"
CLICK = Path(__file__).resolve().parent / "canvas_boards_click.js"
PNG_1X1 = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP438AAAAQBAYDFKhhdAAAAAElFTkSuQmCC")
WORDS = ["Three", "big", "wins", "for", "your", "next", "reel", "today.",
         "First,", "cut", "the", "silence.", "Then", "follow", "for", "more."]
FPS, TOTAL_F = 30, 270
PLAN = {"beats": [{"w0": 0, "w1": 3, "layout": "full", "shows": "the title", "why": "the opening line"},
                  {"w0": 4, "w1": 7, "layout": "full"},
                  {"w0": 8, "w1": 11, "layout": "stack", "why": "two steps"},
                  {"w0": 9, "w1": 10, "layout": "overlay", "value": 2, "shows": "a counter", "why": "a number"},
                  {"w0": 12, "w1": 15, "layout": "pip"}],
        "word_marks": [{"w": 0, "mark": "num"}, {"w": 13, "mark": "cta"}],
        "needs": ""}
D1, D2 = "d_bold", "d_calm"

# Specialized iframe proofs share the installed browser and board server.
# Uses the same puppeteer install, run(), fixture and board server as the existing cases.
SCENE_BROWSER = r"""
const fs = require('fs'), {pathToFileURL} = require('url');
(async () => {
  const [pup, chrome, jobPath] = process.argv.slice(1);
  const job = JSON.parse(fs.readFileSync(jobPath, 'utf8'));
  const {default: puppeteer} = await import(pathToFileURL(pup).href);
  const browser = await puppeteer.launch({executablePath: chrome, headless: 'shell',
    args: ['--no-sandbox'], userDataDir: job.userDataDir});
  const errors = [];
  let step = 'open';
  const need = (ok, why) => { if (!ok) throw new Error(why); };
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(String(e)));
    async function open() {
      await page.goto(job.url, {waitUntil: 'load'});
      await page.waitForFunction('window.Hub && Hub.ready');
      // Sketches has no step of its own: a user finds it under More options, All boards.
      await page.click('#more > summary');
      await page.click('#tab-sketches');
      const handle = await page.waitForSelector('iframe');
      const frame = await handle.contentFrame();
      await frame.waitForSelector('#status[data-state=saved], #status[data-state=sent]');
      return frame;
    }
    let frame = await open();
    async function click(selector) {
      if (selector === '#send') await frame.waitForSelector('#send:not([disabled])');
      await frame.$eval(selector, e => {
        for(let p=e.parentElement;p;p=p.parentElement) if(p.matches('details.advanced-controls, details.more-controls')) p.open=true;
        e.scrollIntoView({block:'center'});
        // A fixed footer inside the hub iframe also needs the outer page to scroll.
        parent.scrollBy(0, window.frameElement.getBoundingClientRect().top + e.getBoundingClientRect().top - parent.innerHeight / 2);
      });
      try { await frame.click(selector); }
      catch (e) {
        const geometry = await frame.$eval(selector, e => ({rect:e.getBoundingClientRect().toJSON(),
          innerHeight, parentHeight:parent.innerHeight, iframe:window.frameElement.getBoundingClientRect().toJSON(),
          parentScroll:parent.scrollY, disabled:e.disabled}));
        throw new Error(e.message + ': ' + JSON.stringify(geometry));
      }
    }
    const row = '.scene-controls[data-beat="b_001"]';
    const input = row + ' textarea[data-slot="text"]';
    step = 'open picker'; await click(row + ' .add-scene');
    await frame.waitForSelector(row + ' .scene-choice[data-scene="callout"]');
    need(await frame.$eval(row + ' .scene-choice', e => !e.disabled), 'suggested scenes must be first');
    const reason = JSON.parse(fs.readFileSync(require('path').join(require('path').dirname(job.selection), 'scenes/why.json'), 'utf8')).b_001.counter;
    need(await frame.$eval(row + ' .scene-choice[data-scene="counter"]', (e, why) => e.disabled &&
      e.textContent.includes(why), reason), 'unfit scene must explain why');
    await frame.waitForFunction(s => [...document.querySelectorAll(s + ' img')].every(i => i.complete && i.naturalWidth), {}, row);
    step = 'pick callout'; await click(row + ' .scene-choice[data-scene="callout"]');
    need(await frame.$eval(input, e => e.value) === 'Three big wins for', 'suggestion was not prefilled');
    await frame.evaluate(skip => { window.__testSkipSceneMaxChars = skip; }, job.skipGuard);
    async function type(text) {
      await frame.focus(input);
      await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
      await page.keyboard.press('Backspace'); await frame.type(input, text);
    }
    await type('x'.repeat(40));
    need(await frame.$eval(input, e => e.value.length) === 32, 'overflow guard failed');
    need(await frame.$eval(row + ' .slot-count', e => e.textContent) === '32 / 32', 'live counter is wrong');
    async function send() {
      step = 'send'; await click('#send'); await frame.waitForSelector('#status[data-state=sent]');
      need(errors.length === 0, 'page errors: ' + errors.join('; '));
    }
    await send();
    need(JSON.parse(fs.readFileSync(job.selection, 'utf8')).scenes.b_001.slots.text === 'x'.repeat(32),
      'Send carried an overflow');
    await type('Edited words'); await send();
    step = 'reload'; frame = await open();
    need(await frame.$eval(input, e => e.value) === 'Edited words', 'scene was not restored');
    const sent = JSON.parse(fs.readFileSync(job.selection, 'utf8'));
    need(JSON.stringify(sent.scenes.b_001) === JSON.stringify({id:'callout', slots:{text:'Edited words'}, params:{}}),
      'sent scene shape differs');
    step = 'remove'; await click(row + ' .remove-scene'); await send();
    need(!('b_001' in JSON.parse(fs.readFileSync(job.selection, 'utf8')).scenes), 'removed scene was sent');
    step = 'enum control';
    await click(row + ' .add-scene'); await click(row + ' .scene-choice[data-scene="hook-title"]');
    await frame.select(row + ' select[data-param="entrance"]', '1'); await send();
    frame = await open();
    need(await frame.$eval(row + ' select[data-param="entrance"]', e => e.selectedOptions[0].textContent) === 'none',
      'enum param did not survive Send and reload');
    need(JSON.parse(fs.readFileSync(job.selection, 'utf8')).scenes.b_001.params.entrance === 'none', 'enum param sent incorrectly');
    await click(row + ' .remove-scene');
    step = 'number control';
    await click(row + ' .add-scene'); await click(row + ' .scene-choice[data-scene="hf-callout"]');
    const number = row + ' input[data-param="sweep"]';
    need(await frame.$eval(number, e => e.min === '0.5' && e.max === '7'), 'number bounds differ from catalog');
    const beforeInvalid = fs.readFileSync(job.selection, 'utf8');
    for (const value of ['0.1', '8']) {
      await frame.$eval(number, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', {bubbles:true})); }, value);
      await click('#send'); await frame.waitForSelector('#status[data-state=error]');
      need(fs.readFileSync(job.selection, 'utf8') === beforeInvalid, 'Send accepted an out-of-range number');
    }
    await frame.$eval(number, e => { e.value = '1.5'; e.dispatchEvent(new Event('input', {bubbles:true})); });
    await send(); frame = await open();
    need(await frame.$eval(number, e => e.value) === '1.5', 'number param was not restored');
    need(JSON.parse(fs.readFileSync(job.selection, 'utf8')).scenes.b_001.params.sweep === 1.5, 'number param sent as wrong type');
    // ---- G2-c: Fine-tune writes the selected beat through the existing Send ----
    await frame.select('#fine-beat', 'b_001');
    await click('#fine-pane .tp-rotv_b');
    const slider = '#fine-pane .tp-sldv';
    await frame.waitForSelector(slider, {visible:true});
    need(Math.abs(await frame.$eval('#fine-pane input', e => Number(e.value)) - 1.5) < 0.001,
      'Fine-tune did not reflect the existing number control');
    await frame.$eval(slider, e => {
      e.scrollIntoView({block:'center'});
      parent.scrollBy(0, window.frameElement.getBoundingClientRect().top + e.getBoundingClientRect().top - parent.innerHeight / 2);
    });
    const bounds = await (await frame.$(slider)).boundingBox();
    await page.mouse.move(bounds.x + bounds.width * 0.25, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * 0.65, bounds.y + bounds.height / 2, {steps:8});
    await page.mouse.up();
    const fineValue = await frame.$eval(number, e => Number(e.value));
    need(fineValue > 1.5 && fineValue <= 7, 'Fine-tune slider did not update the existing control');
    await send();
    need(JSON.parse(fs.readFileSync(job.selection, 'utf8')).scenes.b_001.params.sweep === fineValue,
      'Fine-tune slider value did not travel through Send');
    await click(row + ' .remove-scene'); await send();
    step = 'locked counter';
    const counterRow = '.scene-controls[data-beat="b_002"]';
    await click(counterRow + ' .add-scene'); await click(counterRow + ' .scene-choice[data-scene="counter"]');
    const counterValue = counterRow + ' input[data-param="value"]';
    need(await frame.$eval(counterValue, e => e.readOnly && e.value === '47'), 'counter is not locked to beat');
    need(await frame.$eval(counterRow, e => e.textContent.includes("from the number for this line")), 'counter label missing');
    await frame.evaluate(() => { doc.scenes.b_002.params.value = 48; });
    await click('#send'); await frame.waitForSelector('#status[data-state=error]');
    await frame.evaluate(() => { doc.scenes.b_002.params.value = 47; });
    await send();
    console.log(JSON.stringify({ok:true, sent, errors}));
  } catch (e) { console.log(JSON.stringify({ok:false, error:e.message, step, errors})); process.exitCode = 1; }
  finally { await browser.close(); }
})().catch(e => { console.error(String(e.stack || e)); process.exit(1); });
"""


PICK_BROWSER = r"""
const fs = require('fs'), {pathToFileURL} = require('url');
(async () => {
  const [pup, chrome, jobPath] = process.argv.slice(1), job = JSON.parse(fs.readFileSync(jobPath, 'utf8'));
  const {default: puppeteer} = await import(pathToFileURL(pup).href);
  const browser = await puppeteer.launch({executablePath:chrome, headless:'shell', args:['--no-sandbox'],
    userDataDir:job.userDataDir});
  const need = (ok, why) => { if (!ok) throw new Error(why); }, errors = [];
  try {
    const page = await browser.newPage(); page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(job.url, {waitUntil:'load'});
    await page.waitForSelector('#board:not([hidden]) #edit-style');
    need(await page.$eval('#edit-style', e => e.value === '' &&
      e.selectedOptions[0].textContent === 'Claude asks before the preview'), 'remembered style was preselected');
    need(await page.$eval('#edit-style', e => [...e.options].filter(o=>o.textContent.includes('Your last pick'))
      .map(o=>o.value).join() === 'layout-switch'), 'badge is missing or on the wrong style');
    need(!fs.existsSync(job.selection), 'opening the Beat Map sent a choice');
    await page.waitForSelector('#send:not([disabled])');
    await page.$eval('#send', e => e.scrollIntoView({block:'center'}));
    await page.click('#send'); await page.waitForSelector('#status[data-state=sent]');
    need(!('edit_style' in JSON.parse(fs.readFileSync(job.selection,'utf8'))), 'untouched Style menu sent edit_style');
    need(errors.length === 0, 'page errors: ' + errors.join('; '));
    console.log(JSON.stringify({ok:true}));
  } finally { await browser.close(); }
})().catch(e=>{console.error(String(e.stack||e));process.exit(1);});
"""


BEATMAP_BROWSER = r"""
const fs = require('fs'), {pathToFileURL} = require('url');
(async () => {
  const [pup, chrome, jobPath] = process.argv.slice(1), job = JSON.parse(fs.readFileSync(jobPath, 'utf8'));
  const {default: puppeteer} = await import(pathToFileURL(pup).href);
  const browser = await puppeteer.launch({executablePath:chrome, headless:'shell', args:['--no-sandbox'],
    userDataDir:job.userDataDir});
  const need = (ok, why) => { if (!ok) throw new Error(why); }, errors = [];
  let step = 'open';
  try {
    const page = await browser.newPage(); page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(String(e)));
    async function open() {
      await page.goto(job.url, {waitUntil:'load'}); await page.waitForFunction('window.Hub && Hub.ready');
      await page.click('#tab-beat-map');
      const frame = await (await page.waitForSelector('iframe')).contentFrame();
      await frame.waitForSelector('#status[data-state=saved], #status[data-state=sent]'); return frame;
    }
    let frame = await open();
    let line = 'b_001';
    async function openLine(id) {
      line = id;
      await frame.evaluate(() => document.querySelector('#sheet').close());
      await click('#storyboard .tile[data-beat="' + id + '"]');
    }
    async function click(s) {
      if (s === '#send') await frame.waitForSelector('#send:not([disabled])');
      await frame.$eval(s, e => {
        for(let p=e.parentElement;p;p=p.parentElement) if(p.matches('details')) p.open=true;
        e.scrollIntoView({block:'center'});
        parent.scrollBy(0, window.frameElement.getBoundingClientRect().top + e.getBoundingClientRect().top - parent.innerHeight/2); });
      await frame.click(s);
    }
    const row = '.scene-controls[data-beat="b_001"]', input = row + ' textarea[data-slot="text"]';
    async function press() { await frame.evaluate(() => document.querySelector('#sheet').close()); await click('#send'); }
    async function send() { await press(); await frame.waitForSelector('#status[data-state=sent]'); await openLine(line); }
    async function text(value) {
      await frame.$eval(input, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', {bubbles:true})); }, value);
    }
    step = 'picker'; await openLine('b_001'); await click(row + ' .add-scene');
    need(await frame.$eval(row + ' .scene-choice', e => !e.disabled), 'suggested scenes must be first');
    const reason = JSON.parse(fs.readFileSync(require('path').join(require('path').dirname(job.selection), 'scenes/why.json'), 'utf8')).b_001.counter;
    need(await frame.$eval(row + ' .scene-choice[data-scene="counter"]', (e, why) => e.disabled &&
      e.textContent.includes(why), reason), 'unfit scene reason missing');
    await frame.waitForFunction(s => [...document.querySelectorAll(s + ' img')].every(i => i.complete && i.naturalWidth), {}, row);
    await click(row + ' .scene-choice[data-scene="callout"]');
    need(await frame.$eval(input, e => e.value) === 'Three big wins for', 'prefill missing');
    step = 'overflow'; await frame.evaluate(skip => { window.__testSkipSceneMaxChars = skip; }, job.skipGuard);
    await text('x'.repeat(40));
    need(await frame.$eval(input, e => e.value.length) === 32, 'overflow guard failed');
    need(await frame.$eval(row + ' .slot-count', e => e.textContent) === '32 / 32', 'counter wrong');
    await send(); need(JSON.parse(fs.readFileSync(job.selection,'utf8')).beats[0].scene.slots.text.length === 32,
      'overflow sent');
    // A hand-planted overflow still cannot Send, even though no input event runs the guard.
    const before = fs.readFileSync(job.selection,'utf8');
    await frame.evaluate(() => { doc.beats[0].scene.slots.text = 'x'.repeat(40); });
    await press(); await frame.waitForSelector('#status[data-state=error]');
    need(fs.readFileSync(job.selection,'utf8') === before, 'Send accepted planted overflow');
    await text('Edited words'); await send();
    const sent = JSON.parse(fs.readFileSync(job.selection,'utf8'));
    need(JSON.stringify(sent.beats[0].scene) === JSON.stringify({id:'callout',slots:{text:'Edited words'},params:{}}), 'shape differs');
    step = 'restore'; frame = await open(); await openLine('b_001'); need(await frame.$eval(input,e=>e.value) === 'Edited words', 'restore failed');
    step = 'remove'; await click(row + ' .remove-scene'); await send();
    need(JSON.parse(fs.readFileSync(job.selection,'utf8')).beats[0].scene === null, 'remove failed');
    step = 'enum and bounds';
    await click(row + ' .add-scene'); await click(row + ' .scene-choice[data-scene="hook-title"]');
    await frame.select(row + ' select[data-param="entrance"]', '1'); await send(); frame = await open(); await openLine('b_001');
    need(await frame.$eval(row + ' select[data-param="entrance"]',e=>e.selectedOptions[0].textContent) === 'none',
      'enum was not restored');
    await click(row + ' .remove-scene'); await click(row + ' .add-scene');
    await click(row + ' .scene-choice[data-scene="hf-callout"]');
    const sweep = row + ' input[data-param="sweep"]', previous = fs.readFileSync(job.selection,'utf8');
    need(await frame.$eval(sweep,e=>e.min==='0.5' && e.max==='7'), 'catalog bounds missing');
    for (const value of ['0.1','8']) {
      await frame.$eval(sweep,(e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));},value);
      await press(); await frame.waitForSelector('#status[data-state=error]');
      need(fs.readFileSync(job.selection,'utf8')===previous, 'Send accepted bad bounds');
    }
    await frame.$eval(sweep,e=>{e.value='1.5';e.dispatchEvent(new Event('input',{bubbles:true}));});
    await send(); frame=await open(); await openLine('b_001'); need(await frame.$eval(sweep,e=>e.value)==='1.5', 'numeric param not restored');
    await click(row + ' .remove-scene'); await send();
    step = 'Sketches offer';
    need(await frame.$eval(row + ' .use-sketch-scene',e=>e.textContent.includes('picked in Sketches')), 'Sketches offer missing');
    await click(row + ' .use-sketch-scene'); need(await frame.$eval(input,e=>e.value) === 'From Sketches', 'Sketches fill lost');
    await send(); await click(row + ' .remove-scene');
    await openLine('b_002');
    step = 'counter lock'; const cr = '.scene-controls[data-beat="b_002"]';
    await click(cr + ' .add-scene'); await click(cr + ' .scene-choice[data-scene="counter"]');
    const number = cr + ' input[data-param="value"]';
    need(await frame.$eval(number,e=>e.readOnly && e.value === '47'), 'counter is not locked to beat');
    need(await frame.$eval(cr,e=>e.textContent.includes("from the number for this line")), 'counter label missing');
    await frame.evaluate(() => { doc.beats.find(b=>b.id==='b_002').scene.params.value = 48; });
    await press(); await frame.waitForSelector('#status[data-state=error]');
    await frame.evaluate(() => { doc.beats.find(b=>b.id==='b_002').scene.params.value = 47; });
    await send();
    // Editing the beat updates its locked scene number.
    await frame.$eval('#focus[data-beat="b_002"] input[name=value]', e => {
      e.value='48'; e.dispatchEvent(new Event('input',{bubbles:true})); });
    need(await frame.$eval(number,e=>e.value) === '48', 'beat edit did not update scene');
    await frame.$eval('#focus[data-beat="b_002"] input[name=value]', e => {
      e.value='47'; e.dispatchEvent(new Event('input',{bubbles:true})); });
    step = 'numeric compositor fixture';
    const label = cr + ' textarea[data-slot="label"]';
    await frame.$eval(label,e=> { e.value='47 people'; e.dispatchEvent(new Event('input',{bubbles:true})); }); await send();
    need(!errors.length, 'page errors: '+errors.join(';'));
    console.log(JSON.stringify({ok:true, sent, errors}));
  } catch(e) { console.log(JSON.stringify({ok:false,error:e.message,step,errors})); process.exitCode=1; }
  finally { await browser.close(); }
})().catch(e=>{console.error(String(e.stack||e));process.exit(1);});
"""


class Fail(Exception):
    pass


def need(ok, why):
    if not ok:
        raise Fail(why)


def check_send_loading(html, board):
    class SendParser(HTMLParser):
        attrs = None
        inside = False

        def handle_starttag(self, tag, attrs):
            if tag == "button" and dict(attrs).get("id") == "send":
                self.attrs = dict(attrs)
                self.inside = True

        def handle_endtag(self, tag):
            if tag == "button":
                self.inside = False

        def handle_data(self, data):
            if self.inside:
                self.text.append(data)

    parser = SendParser()
    parser.text = []
    parser.feed(html)
    need(parser.attrs is not None and "disabled" in parser.attrs, f"{board}: Send is live during load")
    need("Loading..." in "".join(parser.text), f"{board}: Send has no loading cue")


def send_loading_case():
    for board in ("beat-map", "sketches", "motion-review"):
        html = (PLUGIN / "skills/reel-canvas-build/boards" / board / "index.html").read_text(encoding="utf-8")
        check_send_loading(html, board)
        if board == "beat-map":
            anchor = 'id="send" disabled'
            need(html.count(anchor) == 1, "loading mutant anchor differs")
            try:
                check_send_loading(html.replace(anchor, 'id="send"', 1), board)
            except Fail as e:
                need(str(e) == "beat-map: Send is live during load", f"wrong mutant rejection: {e}")
            else:
                raise Fail("loading mutant survived: Send enabled before init")


def motion_review_controls_case():
    html = (PLUGIN / "skills/reel-canvas-build/boards/motion-review/index.html").read_text(encoding="utf-8")

    def check(source):
        check_send_loading(source, "motion-review")
        functions = re.search(r"function reviewed\(section\).*?\nfunction canSend\(sections\).*?\n", source)
        need(functions is not None, "motion-review: review guard missing")
        script = functions[0] + """
const empty = {note:'  ', leave:false}, note = {note:'Pull back less', leave:false}, leave = {note:'', leave:true};
const cases = [[[],false], [[empty],false], [[note,empty],false], [[leave,empty],false], [[note,leave],true]];
for (const [sections,want] of cases) if (canSend(sections)!==want) throw Error('Send enabled before every card answered');
"""
        result = subprocess.run([rt.tool("node"), "-e", script], capture_output=True, text=True, timeout=15)
        need(result.returncode == 0, "motion-review: Send enabled before every card answered")
        need('!canSend(sections)' in source and 'sections.filter(reviewed)' in source, "motion-review: guard not wired")
        need(re.search(r'\$\("#send"\)\.disabled\s*=\s*busy\s*\|\|\s*!ready\s*\|\|\s*!canSend\(sections\)', source),
             "motion-review: button enabled before every card answered")
        need('__save?board=motion-review&name=motion-review-selection.json' in source, "motion-review: wrong Send path")
        need('IntersectionObserver' in source and 'entry.target.pause()' in source, "motion-review: off-screen loops keep playing")
        need('if (!locked)' in source and 'text:locked ? "Locked"' in source, "motion-review: locked card has inputs")
        need('No graphics to review yet. Ask Claude to build the motion.' in source, "motion-review: empty state missing")
    check(html)
    mutant = html.replace('sections.every(reviewed)', 'sections.some(reviewed)', 1)
    need(mutant != html, "motion-review: mutant anchor missing")
    try:
        check(mutant)
    except Fail as error:
        need("before every card answered" in str(error), "motion-review: wrong mutant rejection")
    else:
        raise Fail("motion-review: early Send mutant survived")
    mutant = html.replace('disabled = busy || !ready || !canSend(sections)', 'disabled = busy || !ready', 1)
    need(mutant != html, "motion-review: button mutant anchor missing")
    try:
        check(mutant)
    except Fail as error:
        need("button enabled before every card answered" in str(error), "motion-review: wrong button mutant rejection")
    else:
        raise Fail("motion-review: enabled-button mutant survived")


# Every control the old Beat Map had, and where it lives now. "main" is on the storyboard page, "sheet" is built in
# the panel for one line (renderSheet), so it is looked for in the script.
CONTROL_PLACES = (
    ("Timeline of beats", "main", 'id="storyboard"'),
    ("Five layout buttons", "sheet", 'class: "layout-choice"'),
    ("Tap a word to mark it", "sheet", "wordCell(b)"),
    ("Number shown", "sheet", 'name: "value"'),
    ("Add a scene", "sheet", 'class: "add-scene"'),
    ("Scene words", "sheet", '"data-slot": slot.name'),
    ("Scene settings", "sheet", '"data-param": param.name'),
    ("Picked in Sketches", "sheet", 'class: "use-sketch-scene"'),
    ("Graphics take the whole screen", "sheet", '"data-cover-face"'),
    ("Remove scene", "sheet", 'class: "remove-scene"'),
    ("B-roll clip", "sheet", 'name: "broll-" + i'),
    ("B-roll fit", "sheet", 'name: "broll-fit"'),
    ("B-roll start time", "sheet", 'name: "broll-start"'),
    ("Hide private details", "sheet", 'id: "hide-private-" + i'),
    ("Transition", "sheet", 'name: "transition"'),
    ("Note on a beat", "sheet", 'name: "note"'),
    ("Editing style", "main", 'id="edit-style"'),
    ("Word punches", "main", 'id="word-punches"'),
    ("Camera move", "main", 'id="camera-move"'),
    ("Punch level", "main", 'id="punch-scale"'),
    ("Settle in at the start", "main", 'id="opening-settle"'),
    ("Follow my face", "main", 'id="follow-cam"'),
    ("How punches land", "main", 'id="punch-shape"'),
    ("Open loops", "main", 'id="open-loops"'),
    ("Reminder", "main", 'id="reminder-enabled"'),
    ("Quiet stretches", "main", 'id="hold-rows"'),
    ("Strong beats", "main", 'id="strong-beat-suggestions"'),
    ("Anything you need from Claude", "main", 'id="needs"'),
    ("Send", "main", 'id="send"'),
    ("Flag reason", "sheet", 'class: "flag-reason"'),
)


def check_editing_style_controls(html):
    class StyleParser(HTMLParser):
        void = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}

        def __init__(self):
            super().__init__()
            self.stack, self.nodes, self.ids = [], [], {}

        def handle_starttag(self, tag, attrs):
            attrs = dict(attrs)
            index = len(self.nodes)
            self.nodes.append((tag, attrs, tuple(self.stack)))
            if "id" in attrs:
                need(attrs["id"] not in self.ids, f"beat-map: duplicate id #{attrs['id']}")
                self.ids[attrs["id"]] = index
            if tag not in self.void:
                self.stack.append(index)

        def handle_endtag(self, tag):
            need(self.stack and self.nodes[self.stack[-1]][0] == tag,
                 f"beat-map: mismatched closing tag </{tag}>")
            self.stack.pop()

        def handle_startendtag(self, tag, attrs):
            self.handle_starttag(tag, attrs)
            if tag not in self.void:
                self.handle_endtag(tag)

    parser = StyleParser()
    parser.feed(html.split("<script", 1)[0])
    parser.close()
    need("options" in parser.ids, "beat-map: missing More options")
    options = parser.ids["options"]
    for id_, folded in (("word-punches", False), ("camera-move", False), ("punch-hint", False), ("needs", False),
                        ("edit-style", False), ("punch-scale", True), ("opening-settle", True), ("follow-cam", True),
                        ("punch-shape", True), ("open-loops", True), ("reminder-holds", True)):
        need(id_ in parser.ids, f"beat-map: missing #{id_}")
        parents = parser.nodes[parser.ids[id_]][2]
        need(options in parents or parser.ids[id_] == options, f"beat-map: #{id_} is outside More options")
        chain = parents + (parser.ids[id_],)
        folded_parents = [i for i in chain if parser.nodes[i][0] == "details" and
                          "advanced-controls" in parser.nodes[i][1].get("class", "").split()]
        need(bool(folded_parents) == folded,
             f"beat-map: #{id_} must be {'inside' if folded else 'outside'} Advanced controls")
    order = [parser.ids[i] for i in ("storyboard", "captions-row", "options", "send", "sheet")]
    need(order == sorted(order), "beat-map: order must be storyboard, captions, More options, Send, panel")


def editing_style_controls_case():
    html = (PLUGIN / "skills/reel-canvas-build/boards/beat-map/index.html").read_text(encoding="utf-8")
    check_editing_style_controls(html)
    start = '<select id="word-punches">'
    need(html.count(start) == 1, "Editing style mutant anchor differs")
    control = start + html.split(start, 1)[1].split("</select>", 1)[0] + "</select>"
    toggle = '<summary>More zoom settings</summary>'
    need(html.count(toggle) == 1, "Editing style toggle mutant anchor differs")
    mutant = html.replace(control, "", 1).replace(toggle, toggle + control, 1)
    try:
        check_editing_style_controls(mutant)
    except Fail as e:
        need(str(e) == "beat-map: #word-punches must be outside Advanced controls", f"wrong mutant rejection: {e}")
    else:
        raise Fail("Editing style mutant survived: Word punches folded in Simple mode")


def check_control_places(html):
    markup, script = html.split("<dialog", 1)[0], html.split("<script", 1)[1]
    for old, place, token in CONTROL_PLACES:
        need(token in (markup if place == "main" else script), f"beat-map: the old control '{old}' has no new place")


def control_places_case():
    html = (PLUGIN / "skills/reel-canvas-build/boards/beat-map/index.html").read_text(encoding="utf-8")
    check_control_places(html)
    mutant = html.replace('name: "note"', 'name: "gone"')
    try:
        check_control_places(mutant)
    except Fail as e:
        need("Note on a beat" in str(e), f"wrong mutant rejection: {e}")
    else:
        raise Fail("a dropped note box was not noticed")


def plain_words_case():
    """The words a user reads never use editor jargon (brief rule 6)."""
    html = (PLUGIN / "skills/reel-canvas-build/boards/beat-map/index.html").read_text(encoding="utf-8")

    class Words(HTMLParser):
        skip = 0
        found = []

        def handle_starttag(self, tag, attrs):
            self.skip += tag in ("style", "script")
            self.found += [v for k, v in attrs if k in ("aria-label", "placeholder", "title", "alt")]

        def handle_endtag(self, tag):
            self.skip -= tag in ("style", "script")

        def handle_data(self, data):
            if not self.skip:
                self.found.append(data)

    parser = Words()
    parser.feed(html.split("<script", 1)[0])
    banned = re.compile(r"\b(beats?|overlay|pip|split|stack|scenes?|b-roll|transitions?|ratchet|ken burns|milliseconds|decibels)\b", re.I)
    bad = [t.strip() for t in parser.found if banned.search(t.replace("Beat Map", ""))]
    need(not bad, f"beat-map: jargon on the page: {bad[:5]}")


def check_sketch_geometry(html):
    match = re.search(r"const LAYOUT_BOXES = (\{.*?\n\});", html, re.S)
    need(match, "beat-map: missing LAYOUT_BOXES")
    boxes = json.loads(re.sub(r"\b([a-z]+):", r'"\1":', match[1]).replace(",\n}", "\n}"))
    need(set(boxes) == {"full", "split", "stack", "pip", "overlay"}, "sketch layout set differs")
    need(boxes["full"] == {"face": [0, 0, 1080, 1920], "graphic": None}, "full sketch differs")
    for name in ("split", "stack", "pip", "overlay"):
        template = (PLUGIN / "skills/reel-canvas-build/layouts" / (name + ".html")).read_text(encoding="utf-8")
        face = list(map(int, re.search(r'data-box="([\d ]+)"', template)[1].split()))
        plate = re.search(r'class="layout-plate" style="([^"]+)"', template)[1]
        graphic = [int(re.search(r"\b" + key + r":\s*(\d+)px", plate)[1])
                   for key in ("left", "top", "width", "height")]
        need(boxes[name]["face"] == face, f"{name} sketch face differs from compose")
        need(boxes[name]["graphic"] == graphic, f"{name} sketch graphic differs from compose")


def sketch_geometry_case():
    html = (PLUGIN / "skills/reel-canvas-build/boards/beat-map/index.html").read_text(encoding="utf-8")
    check_sketch_geometry(html)
    mutant = html.replace("face: [0, 0, 1080, 844], graphic: [0, 858, 1080, 1062]",
                          "face: [0, 858, 1080, 1062], graphic: [0, 0, 1080, 844]", 1)
    need(mutant != html, "stack geometry mutant anchor differs")
    try:
        check_sketch_geometry(mutant)
    except Fail as e:
        need(str(e) == "stack sketch face differs from compose", f"wrong geometry mutant rejection: {e}")
    else:
        raise Fail("swapped stack geometry mutant survived")


def beat_map_reference_case():
    text = (PLUGIN / "skills/reel-canvas-build/references/beat-map.md").read_text(encoding="utf-8")
    for required in ('scene_fill.py" catalog', '### Editing style', '"check"', "keeps your face"):
        need(required in text, f"Beat Map reference lost {required}")
    # BL.4: Claude asks about private details before the Beat Map Send and never answers for the user.
    for required in ("Before Send, ask whether any B-roll shows private details", "Hide private details",
                     "Never answer for them"):
        need(required in text, f"Beat Map reference lost the private-details ask: {required}")
    skill = (PLUGIN / "skills/reel-broll/SKILL.md").read_text(encoding="utf-8")
    for required in ("Does any of your B-roll show private details", "Never answer for them",
                     "**Hide private details**", "screenshots (png, jpg, webp)", "never decide for the client"):
        need(required in skill, f"reel-broll SKILL.md lost the private-details ask: {required}")


def free_port(*taken):
    while True:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        if port not in taken:
            return port


def find_tools():
    found, missing = {}, []
    for name in ("node", "chrome"):
        try:
            found[name] = rt.tool(name)
            if not Path(found[name]).is_file():
                missing.append(name)
        except (KeyError, OSError, ValueError):
            missing.append(name)
    pup = TOOL_HOME / "hyperframes/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"
    if not pup.is_file():
        missing.append("puppeteer-core")
    found["pup"] = str(pup)
    return found, missing


def run(args, cwd=None, env=None):
    return subprocess.run(args, cwd=cwd, env=env, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", timeout=120)


def iso(v):
    try:
        datetime.datetime.fromisoformat(v.replace("Z", "+00:00"))
        return True
    except (AttributeError, TypeError, ValueError):
        return False


def write_json(p, obj):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, indent=1), encoding="utf-8")


def load(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def reel_fixture(reel):
    words = [{"id": f"w_{i:04d}", "word": w, "start": round(0.1 + 0.5 * i, 3), "end": round(0.5 + 0.5 * i, 3),
              "parakeet_start": round(0.1 + 0.5 * i, 3), "status": "aligned", "score_min": 0.9}
             for i, w in enumerate(WORDS)]
    write_json(reel / "work/edit_map.cut.json", {"words": words})
    write_json(reel / "work/cuts.json", {"fps": FPS, "segments": [
        {"src_in_f": 0, "src_out_f": 120, "out_in_f": 0, "out_out_f": 120},
        {"src_in_f": 150, "src_out_f": 300, "out_in_f": 120, "out_out_f": TOTAL_F}]})
    write_json(reel / "work/plan.json", PLAN)
    for d in (D1, D2):
        (reel / f"work/sketches/{d}.png").parent.mkdir(parents=True, exist_ok=True)
        (reel / f"work/sketches/{d}.png").write_bytes(PNG_1X1)
    write_json(reel / "sketches.state.json", {
        "schema": 1, "reel": reel.name, "rough": None,
        "directions": [{"id": D1, "name": "Bold", "why": "fast cuts", "frames": [f"work/sketches/{D1}.png"], "note": ""},
                       {"id": D2, "name": "Calm", "why": "room to breathe", "frames": [f"work/sketches/{D2}.png"], "note": ""}],
        "pick": None,
        "sketches": [{"id": "s_001", "beat": "b_001", "title": "Three wins", "media": None, "note": ""},
                     {"id": "s_002", "beat": "b_002", "title": "Next reel", "media": None, "note": ""}],
        "note": "", "sent_at": None, "locked_at": None})


def privacy_clip_fixture(reel):
    """Only generated pixels; no real reel media or committed binary."""
    clip = {"ledger_id": "f01", "src": "broll/ingested/privacy-test.mp4",
            "name": "Private details test.mp4", "frames": 120, "width": 320, "height": 180, "origin": "own"}
    target = reel / clip["src"]
    target.parent.mkdir(parents=True, exist_ok=True)
    p = run([rt.tool("ffmpeg"), "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi",
             "-i", "testsrc=size=320x180:rate=30", "-t", "4", "-c:v", "libx264",
             "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(target)])
    need(p.returncode == 0, f"synthetic privacy clip: {p.stderr}")
    return clip


def assert_privacy_send(doc):
    boxes = doc.get("broll_masks", {}).get("f01", [])
    need(len(boxes) == 1, "Send lost the hidden box")
    box = boxes[0]
    need(all(abs(box[k] - value) < .01 for k, value in dict(x=.1, y=.2, w=.5, h=.3).items()),
         f"box fractions differ from the picture drag: {box}")
    need(box["kind"] == "fill" and box.get("from") == .5 and box.get("to") == 2,
         f"box kind or range differs: {box}")


def scene_fill_case():
    sys.path.insert(0, str(CANVAS))
    sys.path.insert(0, str(PLUGIN / "scripts"))
    import scene_fill
    import scene_check
    from unittest.mock import patch
    words = "We helped 47 people make their next reel with clear words and useful examples today".split()
    beat = {"id": "b_001", "start_f": 0, "end_f": 120, "value": 47,
            "speech_anchor": {"w0": 0, "w1": len(words) - 1}}

    def reason(scene, b, heard, *phrases):
        need(scene_fill.suggest(scene, b, heard, FPS) is None, "refused card got a fill")
        why = scene_fill.why_not(scene, b, heard, FPS)
        need(why and all(p in why for p in phrases), f"wrong card reason: {why}")
        return why

    for end_f, duration in ((30, "1 second;"), (31, "1 second;"), (37, "1.2 seconds;")):
        why = reason("counter", dict(beat, end_f=end_f), words, "too short", duration,
                     "2 seconds to 6 seconds", "Pick another card, or ask Claude to change this line's length.")
        need("Move the beat's edges" not in why, "card points at missing timing controls")
    reason("counter", dict(beat, end_f=240), words, "too long", "8 seconds", "2 seconds to 6 seconds")
    reason("hf-list", dict(beat, end_f=60), words, "too short", "2 seconds;", "3 seconds to 10 seconds")
    for missing in (None, float("inf"), True):
        reason("counter", dict(beat, value=missing), words, "No number is set", "47", '"Number shown"', "Send", "rebuild")
    reason("counter", dict(beat, value=None), ["three"] * len(words), "needs a number you say", '"three"',
           '"Number shown"', "setting it alone will not enable")
    reason("counter", dict(beat, value=48), words, "48", "must match a number you say", '"Number shown"')
    for spoken, shown in (("1,234,567", "1234567"), ("12.5", "12.5"), ("0.0000001", "0.0000001")):
        why = reason("counter", dict(beat, value=None, speech_anchor={"w0": 0, "w1": 0}), [spoken], shown)
        need("e+" not in why and "e-" not in why, "spoken number uses scientific notation")
    why = reason("counter", dict(beat, value=7654321), words, "7654321")
    need("e+" not in why, "set number uses scientific notation")
    long_words = ["1234567890123"]
    long_beat = dict(beat, value=1234567890123, speech_anchor={"w0": 0, "w1": 0})
    for scene in ("counter", "stat-card"):
        reason(scene, long_beat, long_words, "number is too long", "Pick a card")
    reason("hook-title", dict(beat, speech_anchor={"w0": 0, "w1": 0}), ["x" * 100], '"title" text box is required')
    with patch.object(scene_check, "fill_problems", return_value=["The words do not fit. Shorten the sentence."]):
        reason("callout", beat, words, "The words do not fit. Shorten the sentence.")
    with patch.object(scene_check, "fill_problems", return_value=["param value 10000 must be between 0 and 9999 (F-11)"]):
        reason("hf-stat-card", beat, words, 'The "value" setting 10000 must be between 0 and 9999')
        need("F-11" not in scene_fill.why_not("hf-stat-card", beat, words, FPS), "card exposed a check code")
    reason("absent-card", beat, words, "card is unavailable", "Pick another card")
    need(scene_fill.suggest("counter", beat, words, FPS) is not None and
         scene_fill.why_not("counter", beat, words, FPS) is None, "fitting card got a reason")
    tight_head, high_head = (0, 386, 1080, 1692), (200, 150, 880, 700)
    tight_reason = "This shot is too tight for the 3D card; pick another card."
    need(scene_fill.suggest("glass-card-3d", beat, words, FPS, tight_head) is None,
         "3D close-up got a fill")
    need(scene_fill.why_not("glass-card-3d", beat, words, FPS, tight_head) == tight_reason,
         "3D close-up got the wrong reason")
    need(scene_fill.suggest("glass-card-3d", beat, words, FPS, high_head)["params"] == {"place": "bottom"},
         "3D fill did not select clear bottom")
    need(scene_fill.suggest("glass-card-3d", beat, words, FPS)["params"] == {},
         "3D unknown head changed the default fill")

    def honest(fill, b=beat, heard=words):
        spec = load(scene_check.SCENES / fill["id"] / "scene.json")
        need(not scene_check.fill_problems(fill["id"], dict(b, scene=fill), words=heard), "invalid suggestion")
        remaining = heard[b["speech_anchor"]["w0"]:b["speech_anchor"]["w1"] + 1]
        for name, slot in spec["slots"].items():
            text = fill["slots"][name]
            need(len(text) <= slot["maxChars"], "over maxChars")
            if spec["category"] in ("stat-card", "stat") and name in ("stat", "value", "number"):
                need(scene_check.said(b["value"], scene_check.numbers(text)), "stat slot lost the beat number")
                continue
            used = text.split()
            need(used == remaining[:len(used)], "slot is not a word-boundary prefix/continuation")
            remaining = remaining[len(used):]

    with tempfile.TemporaryDirectory() as tmp:
        reel = Path(tmp) / "demo"
        reel_fixture(reel)
        cat = scene_fill.catalog()
        expected = {d.name for d in scene_check.SCENES.iterdir()
                    if d.is_dir() and not scene_check.scene_problems(d)} - {"cover-title"}  # G6: cover only, not a Beat Map scene
        need({s["id"] for s in cat} == expected, "catalog must list every shippable Beat Map scene")
        for item in cat:
            spec = load(scene_check.SCENES / item["id"] / "scene.json")
            want = {k: spec[k] for k in ("id", "kind", "category", "dur")}
            want["layer"] = spec.get("layer", "front")
            if spec["kind"] == "world":
                want["area"] = spec.get("area")
            want["slots"] = [{"name": n, "maxChars": s["maxChars"]} for n, s in spec["slots"].items()]
            want["params"] = [dict(name=n, **{k: p[k] for k in ("type", "min", "max", "enum", "default") if k in p})
                              for n, p in spec["params"].items()]
            want["preview"] = (scene_check.SCENES / item["id"] / "preview.png").as_posix()
            need(item == want, f"catalog differs from scene.json: {item['id']}")
            fill = scene_fill.suggest(item["id"], beat, words, FPS)
            if fill is not None:
                honest(fill)
            short = dict(beat, end_f=1)
            need(scene_fill.suggest(item["id"], short, words, FPS) is None, "short beat accepted")
            need(scene_fill.suggest(item["id"], dict(beat, end_f=9999), words, FPS) is None, "long beat accepted")
        counter = scene_fill.suggest("counter", beat, words, FPS)
        need(counter is not None and counter["params"] == {"value": 47}, "said counter missing or wrong")
        need(scene_fill.suggest("counter", dict(beat, value=48), words, FPS) is None, "unsaid counter accepted")
        for item in cat:
            if item["category"] != "stat-card" or any(x["name"] == "quiet" for x in item["params"]):
                continue   # the new looks are filled only from Claude's picks (looks_test.py)
            need(scene_fill.suggest(item["id"], dict(beat, value=48), words, FPS) is None,
                 "unsaid stat-card accepted")
            fill = scene_fill.suggest(item["id"], beat, words, FPS)
            need(fill is not None, "said stat-card missing")
            if "stat" in fill["slots"]:
                need(fill["slots"]["stat"] == "47", "big-number slot lost the said number")
        outside = ["47", "nothing", "numeric", "here"]
        local = dict(beat, speech_anchor={"w0": 1, "w1": 3})
        need(scene_fill.suggest("counter", local, outside, FPS) is None, "number outside beat accepted")
        need(scene_fill.suggest("counter", beat, ["forty-seven"] * len(words), FPS) is None,
             "spelled-out number accepted despite scene_check")
        for planted in (dict(counter, slots={"label": "x" * 31}), dict(counter, params={"value": 48})):
            try:
                honest(planted)
            except Fail:
                pass
            else:
                raise Fail("the same honesty assertions accepted a planted bad fill")
        scene_fill.write_catalog(reel, [beat], words, FPS)
        saved = load(reel / "scenes/catalog.json")
        fills = load(reel / "scenes/suggest.json")[beat["id"]]
        reasons = load(reel / "scenes/why.json")[beat["id"]]
        need(set(reasons) == {s["id"] for s in saved} - set(fills), "reason keys differ from missing fills")
        need(all(reasons[sid] == scene_fill.why_not(sid, beat, words, FPS) for sid in reasons),
             "written reason differs from the fill checks")
        need(fills["counter"] == counter, "written counter differs")
        for item in saved:
            need(item["preview"] == f"scenes/{item['id']}.png", "preview is not reel-relative")
            need((reel / item["preview"]).read_bytes() ==
                 (scene_check.SCENES / item["id"] / "preview.png").read_bytes(), "preview copy differs")
        for fill in fills.values():
            honest(fill)
        for head in (tight_head, high_head, None):
            with patch.object(scene_fill.placer, "load_ctx", return_value={}), \
                    patch.object(scene_fill.placer, "visible_head_box_at", return_value=head) as at:
                scene_fill.write_catalog(reel, [beat], words, FPS)
            at.assert_called_once_with({"beats": [beat]}, beat["start_f"], beat["end_f"] - 1)
            filled = load(reel / "scenes/suggest.json")[beat["id"]]
            refused = load(reel / "scenes/why.json")[beat["id"]]
            if head == tight_head:
                need("glass-card-3d" not in filled and refused["glass-card-3d"] == tight_reason,
                     "catalog did not grey the too-tight 3D choice")
            else:
                need(filled["glass-card-3d"]["params"] == ({"place": "bottom"} if head else {}),
                     "catalog did not preserve the clear or unknown place")
        for error in (ValueError("not ready"), FileNotFoundError("not ready"), KeyError("fps")):
            with patch.object(scene_fill.placer, "load_ctx", side_effect=error):
                scene_fill.write_catalog(reel, [beat], words, FPS)
            need(load(reel / "scenes/suggest.json")[beat["id"]]["glass-card-3d"]["params"] == {},
                 "initial catalog requires placement inputs before Send")
        # The CLI must use the newer board file, and always the cut transcript.
        import make_beat_map
        items = load(reel / "work/edit_map.cut.json")["words"]
        state = make_beat_map.build_doc(reel, PLAN, WORDS, items, "work/edit_map.cut.json",
                                       reel / "work/edit_map.cut.json", FPS, TOTAL_F)
        state_path, send_path = reel / "beat-map.state.json", reel / "beat-map-selection.json"
        write_json(state_path, state)
        sent = copy.deepcopy(state)
        sent["beats"][0]["speech_anchor"] = {"w0": 1, "w1": 3, "text": "big wins for"}
        write_json(send_path, sent)
        stamp = state_path.stat().st_mtime_ns
        os.utime(send_path, ns=(stamp + 2000000000, stamp + 2000000000))

        def cli(*args):
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                code = scene_fill.main(list(args))
            return code, buf.getvalue().strip()

        args = ("--reel-dir", str(reel), "--beat", "b_001", "--scene", "callout")
        rc, out = cli("suggest", *args)
        need(rc == 0 and json.loads(out)["slots"]["text"] == "big wins for", "CLI ignored the newer Send")
        os.utime(state_path, ns=(stamp + 4000000000, stamp + 4000000000))
        rc, out = cli("suggest", *args)
        need(rc == 0 and json.loads(out)["slots"]["text"] == "Three big wins for", "CLI ignored the newer state")
        rc, out = cli("catalog", "--reel-dir", str(reel))
        need(rc == 0 and len(out.splitlines()) == 1, "catalog CLI did not print one summary line")
        need(load(reel / "scenes/suggest.json")["b_001"]["callout"]["slots"]["text"] == "Three big wins for",
             "catalog CLI did not use the cut transcript")
        for bad_args in (("catalog", "--reel-dir", str(reel / "missing")),
                         ("suggest", "--reel-dir", str(reel), "--beat", "absent", "--scene", "callout")):
            rc, out = cli(*bad_args)
            need(rc == 2 and len(out.splitlines()) == 1 and "Traceback" not in out, "CLI error is not one plain exit-2 line")
        state_path.write_bytes(b"{broken\njson")
        send_path.unlink()  # the deliberately corrupt state must be the file selected
        rc, out = cli("catalog", "--reel-dir", str(reel))
        need(rc == 2 and len(out.splitlines()) == 1, "unexpected CLI error was not flattened to one exit-2 line")


def reel_scene_catalog_case():
    sys.path.insert(0, str(CANVAS))
    import scene_fill
    import scene_check
    with tempfile.TemporaryDirectory() as tmp:
        reel = Path(tmp)
        shutil.copytree(Path(__file__).parent / "fixtures/reel-motion/motion", reel / "motion")
        good = reel / "motion/reel-good-world"
        (good / "preview.png").unlink()
        # A source without a beat falls back to the beat already holding this scene.
        spec = load(reel / "motion/reel-seek-world/scene.json")
        spec["source"] = "Own text-only fixture, locked direction"
        write_json(reel / "motion/reel-seek-world/scene.json", spec)
        bad = reel / "motion/reel-band-world/scene.html"
        bad.write_bytes(b"broken scene")
        need(scene_check.scene_problems(bad.parent), "invalid scene fixture unexpectedly passes")
        beats = [{"id": f"b_00{i}", "start_f": (i - 1) * 90, "end_f": i * 90,
                  "speech_anchor": {"w0": 0, "w1": 1}, "value": None,
                  "scene": {"id": "reel-seek-world", "slots": {"text": "Clear world"}, "params": {}}
                  if i == 2 else None} for i in (1, 2, 3)]
        # Explicit source ownership takes precedence over a scene planted on another beat.
        beats[2]["scene"] = {"id": "reel-good-world", "slots": {"text": "Clear world"}, "params": {}}
        scene_fill.write_catalog(reel, beats, ["Clear", "world"], FPS)
        items = {s["id"]: s for s in load(reel / "scenes/catalog.json")}
        need("reel-good-world" in items, "reel scene missing from catalog")
        need("reel-band-world" not in items, "scene_check failure offered in catalog")
        for sid, owner in (("reel-good-world", "b_001"), ("reel-seek-world", "b_002")):
            item = items[sid]
            need(item["reel"] is True and item["area"] == "full" and item["beats"] == [owner],
                 "reel metadata or beat ownership missing")
            need(next(p for p in item["params"] if p["name"] == "t1") ==
                 {"name": "t1", "type": "number", "default": 1.5, "min": 1.4, "max": 1.6},
                 "reel t param lost its type or bounds")
            for beat in beats:
                fills = load(reel / "scenes/suggest.json")[beat["id"]]
                need((sid in fills) == (beat["id"] == owner), "reel scene suggested on the wrong beat")
        need("preview" not in items["reel-good-world"], "missing preview was fabricated")
        need(items["reel-seek-world"]["preview"] == "motion/reel-seek-world/preview.png",
             "reel preview does not point at its own folder")


def schema_scene_case():
    sys.path.insert(0, str(CANVAS))
    import beat_schema as bs
    import make_beat_map
    with tempfile.TemporaryDirectory() as tmp:
        reel = Path(tmp) / "schema"
        reel_fixture(reel)
        items = load(reel / "work/edit_map.cut.json")["words"]
        bm = make_beat_map.build_doc(reel, PLAN, WORDS, items, bs.DEFAULT_WORDS,
                                    reel / bs.DEFAULT_WORDS, FPS, TOTAL_F)
        sketches = load(reel / "sketches.state.json")
        fills = [None, {"id": "callout", "slots": {"text": "Hi"}},
                 {"id": "counter", "slots": {"label": ""}, "params": {"value": 3, "dark": True, "font": "Inter"}}]
        for fill in fills:
            bm["beats"][0]["scene"] = fill
            bs.validate_beat_map(bm, WORDS)
            if fill is not None:
                bs.validate_sketches(dict(sketches, scenes={"b_001": fill}), bm)
        for fill, field in [({}, "id"), ({"id": " ", "slots": {}}, "id"),
                            ({"id": "x", "slots": {"text": 3}}, "slots"),
                            ({"id": "x", "slots": {}, "other": 1}, "other"),
                            ({"id": "x", "slots": {}, "params": {"x": []}}, "params")]:
            bm["beats"][0]["scene"] = fill
            for problems in [bs.beat_map_problems(bm),
                             bs.sketches_problems(dict(sketches, scenes={"b_001": fill}), bm)]:
                need(problems and any("b_001" in p and field in p and "\n" not in p for p in problems),
                     f"scene error must name beat and field: {problems}")
        problems = bs.sketches_problems(dict(sketches, scenes={"absent": fills[1]}), bm)
        need(any("absent" in p and "beat id" in p for p in problems), "unknown sketches scene beat accepted")
        need(bs.sketches_problems(dict(sketches, scenes=[]), bm), "non-object scenes accepted")
        need(bs.sketches_problems(dict(sketches, scenes={"b_001": None}), bm), "null sketches scene accepted")


@isolated_home()
def main():
    ensure_utf8_output()
    if "--schema-scene-only" in sys.argv:
        schema_scene_case()
        print("schema_scene passed")
        return 0
    if "--scene-fill-only" in sys.argv:
        scene_fill_case()
        reel_scene_catalog_case()
        print("scene_fill passed")
        return 0
    if "--data-only" in sys.argv:
        from world_face_test import cover_control_case
        results = []
        for name, fn in (("Send loading static check + enabled-button mutant", send_loading_case),
                         ("Motion review every-card guard + early Send mutant", motion_review_controls_case),
                         ("Editing style static check + folded Word punches mutant", editing_style_controls_case),
                         ("Every old control has a new place", control_places_case),
                         ("Plain words on the page", plain_words_case),
                         ("Sketch geometry check + swapped stack mutant", sketch_geometry_case),
                         ("Beat Map planner reference guidance", beat_map_reference_case),
                         ("World face choice + dropped-choice mutants", cover_control_case)):
            try:
                fn()
                results.append(True)
                print(name + " passed")
            except Exception as e:
                results.append(False)
                print(f"✗ {name}: {e}")
        print(f"{sum(results)} passed, {len(results) - sum(results)} failed")
        return 0 if all(results) else 1
    tools, missing = find_tools()
    if missing:
        print(f"✗ This test needs an installed editor state: set EDITOR_SE_HOME to one "
              f"(node, chrome and puppeteer-core missing: {', '.join(missing)})")
        return 1
    scratch = Path(tempfile.mkdtemp(prefix="s6a_boards_"))
    env = dict(os.environ, HOME=str(scratch), USERPROFILE=str(scratch))  # H-R16; EDITOR_SE_HOME/LOCALAPPDATA kept
    ws = scratch / "ws"
    check_deps.atomic_write(rt.config_path(ws), json.dumps({"ports": {"board": free_port()}}))
    assert check_deps.write_config(ws, engine=None, nle="none")
    videos = ws / rt.read_config(ws)["paths"]["videos"]
    reel = videos / "demo-reel"
    reel_fixture(reel)
    py = [sys.executable, "-X", "utf8", "-I"]
    S = {"server": None, "port": None, "browsers": 0}
    procs, results = [], []

    only = sys.argv[sys.argv.index("--only") + 1] if "--only" in sys.argv else None

    def case(name, fn):
        if only and only not in name and not name.startswith("1 seed"):
            return
        try:
            fn()
            results.append(True)
            print(f"✓ {name}", flush=True)
        except Exception as e:  # any crash in a case is that case's failure, the rest still run
            results.append(False)
            print(f"✗ {name}: {e.__class__.__name__ + ': ' if not isinstance(e, Fail) else ''}{e}", flush=True)

    def start(port):
        if S["server"]:
            S["server"].terminate()
            S["server"].wait(10)
        need(check_deps.write_config(ws, ports={"board": port}), "could not set the board port")
        p = subprocess.Popen(py + [str(SERVER), "--root", str(ws)], env=env, stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, text=True, encoding="utf-8")
        procs.append(p)
        t = threading.Timer(20, p.kill)  # a hung start fails the case instead of blocking the test
        t.start()
        line = p.stdout.readline().strip()
        t.cancel()
        need(line.startswith("Editor boards: http://127.0.0.1:") and line.endswith("/"), f"server said {line!r}")
        S["server"], S["port"] = p, int(line.rsplit(":", 1)[1].rstrip("/"))
        return S["port"]

    def url(board, reel_name="demo-reel"):
        return f"http://127.0.0.1:{S['port']}/editor/{board}/?reel={reel_name}&controls=advanced"

    def refresh_hub():
        for name in ("board_sync.py", "hub_rows.py"):
            p = run(py + ["-B", str(DOCTOR / name), "--root", str(ws)], env=env)
            need(p.returncode == 0, f"hub setup {name}: {p.stdout} {p.stderr}")

    def browse(page_url, actions, viewport=None, profile=None):
        """A new browser runs the actions; reuse a profile only for the storage proof."""
        S["browsers"] += 1
        job = scratch / f"job-{S['browsers']}.json"
        write_json(job, {"url": page_url, "userDataDir": str(scratch / f"profile-{profile or S['browsers']}"),
                         "actions": actions, "viewport": viewport})
        p = run([tools["node"], str(CLICK), tools["pup"], tools["chrome"], str(job)])
        try:
            out = json.loads(p.stdout.strip().splitlines()[-1])
        except (IndexError, ValueError):
            out = {}
        need(p.returncode == 0, f"browser: {out.get('error') or p.stderr.strip()[-500:]}; "
                                f"page showed {json.dumps(out.get('last'))[:600]}; page errors {out.get('errors')}")
        return out["reads"]

    def check(*args):
        p = run(py + [str(SCHEMA), *map(str, args)], env=env)
        return p.returncode, p.stdout + p.stderr

    def seed(*extra):
        return run(py + [str(SEED), "--reel-dir", str(reel), "--plan", "work/plan.json", "--words",
                         "work/edit_map.cut.json", "--cuts", "work/cuts.json", *extra], cwd=reel, env=env)

    state = reel / "beat-map.state.json"
    sel = reel / "beat-map-selection.json"

    # ---- forward ----
    def c1():
        p = seed()
        need(p.returncode == 0, f"make_beat_map exit {p.returncode}: {(p.stdout + p.stderr).strip()[-500:]}")
        rc, out = check("check", state)
        need(rc == 0, f"beat_schema check exit {rc}: {out.strip()[-500:]}")
        S["seeded"] = state.read_bytes()
        beats = load(state)["beats"]
        tiled = [b for b in beats if b["layout"] != "overlay"]
        need(len(tiled) == 4 and len(beats) == 5, f"{len(tiled)} tiled + {len(beats) - len(tiled)} overlay beats")
        need(tiled[0]["start_f"] == 0, f"first beat starts at {tiled[0]['start_f']}")
        gaps = [(a["id"], a["end_f"], b["start_f"]) for a, b in zip(tiled, tiled[1:]) if a["end_f"] != b["start_f"]]
        need(not gaps, f"beats don't tile: {gaps}")
        need(tiled[-1]["end_f"] == TOTAL_F, f"last beat ends at {tiled[-1]['end_f']}, not {TOTAL_F}")
        S["bid"] = beats[1]["id"]

    def edits_shown(r, bid):
        row = next((x for x in r["rows"] if x["beat"] == bid), None)
        need(row, f"no row for {bid}: {r['rows']}")
        need((row["layout"], row["value"], row["note"], row["changed"]) == ("split", "3", "tighter here", True),
             f"row {bid} shows {row}")
        need(r["marks"].get("5") == "key", f"word 5 mark is {r['marks'].get('5')!r}")
        need(r["needs"] == "logo please", f"needs shows {r['needs']!r}")
        need(not r["empty"], "#empty is showing")

    def c2():
        start(S["A"])
        narrow = browse(url("beat-map"), [{"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"},
                        {"do": "click", "sel": tile(S["bid"])}, {"do": "click", "sel": "#more > summary"}, {"do": "read"}],
                        viewport={"width": 1024, "height": 768})[0]["narrow"]
        need(narrow == {"width": 1024, "pageFits": True, "notesVisible": True},
             f"Beat Map must show Your note without horizontal scrolling: {narrow}")
        bid = S["bid"]
        # The number box shows only where a line has a number.
        seeded = load(state)
        next(b for b in seeded["beats"] if b["id"] == bid)["value"] = 1
        write_json(state, seeded)
        row = f'#focus[data-beat="{bid}"]'
        reads = browse(url("beat-map"), [
            {"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"},
            {"do": "click", "sel": tile(bid)},
            {"do": "click", "sel": f'{row} .layout-choice[data-layout="split"]'},
            {"do": "type", "sel": f"{row} input[name=value]", "text": "3"},
            {"do": "type", "sel": f"{row} textarea[name=note]", "text": "tighter here"},
            {"do": "click", "sel": '#focus span.word[data-w="5"]'},
            {"do": "click", "sel": '#focus span.word[data-w="5"]'},
            {"do": "click", "sel": "#done"},
            {"do": "type", "sel": "#needs", "text": "logo please"},
            {"do": "waitState", "state": "saved", "change": True},
            {"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"},
            {"do": "click", "sel": tile(bid)}, {"do": "read"},
            {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"}, {"do": "read"}])
        edits_shown(reads[0], bid)
        S["sent_read"] = reads[1]

    def c3():
        need(S.get("sent_read"), "the Send step did not run (case 2 failed first)")
        need(sel.is_file(), "no beat-map-selection.json")
        rc, out = check("check", sel)
        need(rc == 0, f"beat_schema check exit {rc}: {out.strip()[-500:]}")
        doc, bid = load(sel), S["bid"]
        beat = next((b for b in doc["beats"] if b["id"] == bid), {})
        need((beat.get("layout"), beat.get("value")) == ("split", 3), f"beat {bid} sent as {beat}")
        need(doc["notes"].get(bid) == "tighter here", f"notes sent as {doc['notes']}")
        need({"w": 5, "mark": "key"} in doc["word_marks"], f"word_marks sent as {doc['word_marks']}")
        need(doc["needs"] == "logo please", f"needs sent as {doc['needs']!r}")
        need(iso(doc.get("sent_at")), f"selection sent_at is {doc.get('sent_at')!r}")
        need(iso(load(state).get("sent_at")), f"beat-map.state.json on disk has sent_at {load(state).get('sent_at')!r}")

    def c4():
        got = start(S["B"])
        need(got != S["A"], f"restarted on port {got}, the same as before")
        reads = browse(url("beat-map"), [{"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"},
                                         {"do": "click", "sel": tile(S["bid"])},
                                         {"do": "read"}])
        edits_shown(reads[0], S["bid"])
        need((reads[0]["status"] or {}).get("state") == "sent", f"status is {reads[0]['status']}")

    def c5():
        need(S["port"] != S["A"], "case 4 did not restart the server on a new port")
        dsel = '#directions section.direction[data-id="%s"]'
        reads = browse(url("sketches"), [
            {"do": "goto"}, {"do": "wait", "sel": dsel % D2}, {"do": "wait", "sel": "#lock"}, {"do": "read"},
            {"do": "type", "sel": (dsel % D1) + " textarea[name=note]", "text": "brighter"},
            {"do": "type", "sel": "#note", "text": "ok"},
            {"do": "click", "sel": (dsel % D2) + ' input[type=radio][name=pick]'},
            {"do": "click", "sel": "#lock"},
            {"do": "waitState", "state": "saved", "change": True},
            {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"}])
        need(reads[0]["lock"] == {"disabled": True}, f"before a pick #lock is {reads[0]['lock']}")
        locked = load(reel / "sketches.state.json").get("locked_at")
        need(iso(locked), f"sketches.state.json on disk has locked_at {locked!r}")
        ssel = reel / "sketches-selection.json"
        need(ssel.is_file(), "no sketches-selection.json")
        rc, out = check("check-sketches", ssel, "--beat-map", state)
        need(rc == 0, f"check-sketches exit {rc}: {out.strip()[-500:]}")
        need(load(ssel)["pick"] == D2, f"pick sent as {load(ssel)['pick']!r}")
        prev = S["port"]
        got = start(free_port(prev))
        need(got != prev, f"restarted on port {got}, the same as before")
        r = browse(url("sketches"), [{"do": "goto"}, {"do": "wait", "sel": dsel % D2}, {"do": "read"}])[0]
        picked = [d["id"] for d in r["directions"] if d["picked"]]
        need(picked == [D2], f"picked directions shown: {picked}")
        need(r["locked"], "#directions is not .locked after the restart")
        d1 = next((d for d in r["directions"] if d["id"] == D1), {})
        need(d1.get("note") == "brighter" and r["note"] == "ok", f"notes shown: {D1} {d1.get('note')!r}, page {r['note']!r}")

    def c6():
        (videos / "empty-reel").mkdir()
        for board in ("beat-map", "sketches"):
            live = ws / "editor" / board / "index.html"
            for state_name, reel_name, message in (
                    ("error", "", "This board needs to be opened by Claude."),
                    ("empty", "empty-reel", "Nothing to send yet.")):
                def check_init():
                    r, calm = browse(url(board, reel_name), [{"do": "goto"},
                                     {"do": "waitState", "state": state_name}, {"do": "read"},
                                     {"do": "eval", "js": "!!document.querySelector('.bb-nothing')"}])[:2]
                    need(r["status"]["state"] == state_name and message in r["status"]["text"],
                         f"{board} {state_name}: wrong status {r['status']}")
                    need(r["send"] and r["send"]["disabled"], f"{board} {state_name}: Send is enabled")
                    need(not r["send"]["loading"], f"{board} {state_name}: loading cue survived")
                    if state_name == "empty":
                        # the shared calm screen takes the place of a board's own empty line
                        need(r["empty"] or calm, f"{board}: #empty is hidden and there is no calm screen")
                check_init()
                original = live.read_bytes()
                html = original.decode("utf-8")
                # Remove only the cleanup on this exit path; keep its status and disabled state.
                if state_name == "error":
                    anchor = next(line for line in html.splitlines() if 'catch (e) { setStatus("error", "This board' in line)
                else:
                    anchor = html.split('  if (!doc) {', 1)[1].split('    return;', 1)[0]
                cleanup = 'sendBtn.querySelector("[data-loading]").remove();'
                need(anchor.count(cleanup) == 1, f"{board} {state_name}: cleanup mutant anchor differs")
                live.write_bytes(html.replace(anchor, anchor.replace(cleanup, "", 1), 1).encode("utf-8"))
                try:
                    try:
                        check_init()
                    except Fail as e:
                        need(str(e) == f"{board} {state_name}: loading cue survived", f"wrong mutant rejection: {e}")
                    else:
                        raise Fail(f"{board} {state_name}: loading cue mutant survived")
                finally:
                    live.write_bytes(original)

    # ---- reverse ----
    def c7():
        need(S.get("seeded"), "no seeded doc (case 1 failed)")
        good = json.loads(S["seeded"])
        planted = scratch / "planted"
        planted.mkdir()

        def plant(name, fn):
            d = copy.deepcopy(good)
            fn(d["beats"][0])
            write_json(planted / name, d)
            return check("check", planted / name)
        write_json(planted / "valid.json", good)
        rc, out = check("check", planted / "valid.json")
        need(rc == 0, f"the unplanted doc exit {rc}: {out.strip()[-300:]}")
        for name, fn, words in (("no-id.json", lambda b: b.pop("id"), ("missing id",)),
                                ("grid.json", lambda b: b.update(layout="grid"), ("layout 'grid'",)),
                                ("start-after-end.json", lambda b: b.update(start_f=b["end_f"] + 5),
                                 ("start_f", "after end_f"))):
            rc, out = plant(name, fn)
            need(rc == 1 and all(w in out for w in words), f"{name}: exit {rc}, output {out.strip()[-300:]!r}")

    def c8():
        need(S.get("seeded"), "no seeded doc (case 1 failed)")
        bad_reel = videos / "broken-reel"
        shutil.copytree(reel / "work", bad_reel / "work")
        doc = json.loads(S["seeded"])
        doc["reel"] = "broken-reel"
        doc["beats"][0]["layout"] = "grid"
        write_json(bad_reel / "beat-map.state.json", doc)
        browse(url("beat-map", "broken-reel"), [{"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"},
                                                {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "error"}])
        need(not (bad_reel / "beat-map-selection.json").exists(), "beat-map-selection.json was written")

    def c9():
        need(state.is_file(), "no beat-map.state.json to protect (case 1 failed)")
        before = state.read_bytes()
        p = seed()
        need(p.returncode == 1, f"a second run exit {p.returncode}, not 1")
        need(state.read_bytes() == before, "the second run changed beat-map.state.json")
        p = seed("--replace")
        need(p.returncode == 0, f"--replace exit {p.returncode}: {(p.stdout + p.stderr).strip()[-300:]}")
        prev = reel / "beat-map.state.json.prev"
        need(prev.is_file() and prev.read_bytes() == before, "beat-map.state.json.prev is not the old file")

    def c10():
        port = S["port"]
        c = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
        c.request("POST", "/videos/demo-reel/__save?board=beat-map&name=other.json", body=b'{"v": 1}',
                  headers={"Origin": f"http://127.0.0.1:{port}", "Content-Type": "application/json"})
        status = c.getresponse().status
        c.close()
        need(status == 403, f"HTTP {status}, not 403")
        need(not (reel / "other.json").exists(), "other.json was written")

    def sketches_scene(skip_guard=False):
        name = "scene-reverse" if skip_guard else "scene-forward"
        sr = videos / name
        reel_fixture(sr)
        scene_fixture(sr)
        p = run(py + [str(SEED), "--reel-dir", str(sr), "--plan", str(sr / "work/plan.json")], env=env)
        need(p.returncode == 0, f"scene fixture seed: {p.stdout} {p.stderr}")
        refresh_hub()
        S["browsers"] += 1
        job = scratch / f"scene-job-{S['browsers']}.json"
        write_json(job, {"url": url("hub", name), "userDataDir": str(scratch / f"profile-{S['browsers']}"),
                         "selection": str(sr / "sketches-selection.json"), "skipGuard": skip_guard})
        p = run([tools["node"], "-e", SCENE_BROWSER, tools["pup"], tools["chrome"], str(job)])
        try:
            result = json.loads(p.stdout.strip().splitlines()[-1])
        except (IndexError, ValueError):
            result = {"error": p.stderr[-500:]}
        if skip_guard:
            need(p.returncode != 0 and result.get("error") == "overflow guard failed",
                 f"skipping the guard did not fail the overflow assertion: {result}")
        else:
            need(p.returncode == 0 and result.get("ok"), f"scene iframe: {result}")
            sent = result["sent"]
            import beat_schema
            beat_schema.validate_sketches(sent, load(sr / "beat-map.state.json"))
            beat_schema.validate_sketches(load(sr / "sketches-selection.json"), load(sr / "beat-map.state.json"))
            need(sent["scenes"]["b_001"] == {"id": "callout", "slots": {"text": "Edited words"}, "params": {}},
                 "sent scene differs")
            need(sent["directions"] == load(sr / "sketches.state.json")["directions"], "existing directions changed")
            need("b_001" not in load(sr / "sketches-selection.json")["scenes"], "scene removal not saved")

    def scene_fixture(sr):
        words = load(sr / "work/edit_map.cut.json")
        words["words"][4]["word"] = "47"
        write_json(sr / "work/edit_map.cut.json", words)
        plan = copy.deepcopy(PLAN)
        plan["beats"][1]["value"] = 47
        write_json(sr / "work/plan.json", plan)

    def beatmap_scene(skip_guard=False, source="state"):
        name = "beatmap-" + ("reverse" if skip_guard else source)
        sr = videos / name
        reel_fixture(sr)
        scene_fixture(sr)
        p = run(py + [str(SEED), "--reel-dir", str(sr), "--plan", str(sr / "work/plan.json")], env=env)
        need(p.returncode == 0, f"beatmap fixture seed: {p.stdout} {p.stderr}")
        sk = load(sr / "sketches.state.json")
        sk["scenes"] = {"b_001": {"id": "callout", "slots": {"text": "From Sketches"}, "params": {}}}
        write_json(sr / ("sketches.state.json" if source == "state" else "sketches-selection.json"), sk)
        refresh_hub()
        S["browsers"] += 1
        job = scratch / f"beatmap-job-{S['browsers']}.json"
        write_json(job, {"url": url("hub", name), "userDataDir": str(scratch / f"profile-{S['browsers']}"),
                         "selection": str(sr / "beat-map-selection.json"), "skipGuard": skip_guard})
        p = run([tools["node"], "-e", BEATMAP_BROWSER, tools["pup"], tools["chrome"], str(job)])
        try:
            result = json.loads(p.stdout.strip().splitlines()[-1])
        except (IndexError, ValueError):
            result = {"error": p.stderr[-500:]}
        if skip_guard:
            need(p.returncode != 0 and result.get("error") == "overflow guard failed", f"reverse plant: {result}")
            return
        need(p.returncode == 0 and result.get("ok"), f"beatmap iframe: {result}")
        import beat_schema, compose
        from fractions import Fraction
        heard = beat_schema.load_words(sr / beat_schema.DEFAULT_WORDS)
        sent = load(sr / "beat-map-selection.json")
        beat_schema.validate_beat_map(result["sent"], heard)
        beat_schema.validate_beat_map(sent, heard)

        def preflight(doc):
            inp = {"beats": copy.deepcopy(doc["beats"]), "rate": Fraction(FPS), "words": heard,
                   "total": TOTAL_F, "cut_frames": [120], "fps": "30/1"}
            with contextlib.redirect_stdout(io.StringIO()):
                compose.plan(inp, None)
        preflight(sent)
        # Run the actual Send through the compositor, then plant an unsaid slot number in that Send.
        sent["beats"][1]["scene"]["slots"]["label"] = "999 people"
        write_json(sr / "beat-map-selection.json", sent)
        try:
            preflight(load(sr / "beat-map-selection.json"))
        except compose.Stop as e:
            need(any("not said" in p or "not in" in p for p in e.lines), f"wrong compositor refusal: {e.lines}")
        else:
            raise Fail("compositor accepted an unsaid slot number")

    def remembered_style():
        sr = videos / "remembered-style"
        reel_fixture(sr)
        own_env = dict(env, EDITOR_SE_HOME=str(scratch / "pick-state"))
        p = run(py + [str(PLUGIN / "skills/_shared/standing_notes.py"), "pick", "edit_style.style",
                      "--value", '"layout-switch"', "--note", "Let the layout do it"], env=own_env)
        need(p.returncode == 0, f"remembered pick: {p.stdout} {p.stderr}")
        p = run(py + [str(PLUGIN / "skills/_shared/saved_style.py"), "pick", str(sr), "fresh"], env=own_env)
        need(p.returncode == 0, f"reel style pick: {p.stdout} {p.stderr}")
        p = run(py + [str(SEED), "--reel-dir", str(sr), "--plan", str(sr / "work/plan.json")], env=own_env)
        need(p.returncode == 0, f"remembered fixture seed: {p.stdout} {p.stderr}")
        selection = sr / "beat-map-selection.json"
        selection.unlink(missing_ok=True)
        S["browsers"] += 1
        job = scratch / f"pick-job-{S['browsers']}.json"
        write_json(job, {"url": url("beat-map", sr.name), "selection": str(selection),
                         "userDataDir": str(scratch / f"profile-{S['browsers']}")})
        p = run([tools["node"], "-e", PICK_BROWSER, tools["pup"], tools["chrome"], str(job)])
        need(p.returncode == 0, f"remembered style browser: {p.stdout} {p.stderr}")
        need("edit_style" not in load(selection), "untouched Send wrote edit_style")

    def reminder_choices():
        sr = videos / "reminder-choices"
        reel_fixture(sr)
        write_json(sr / "work/plan.json", {"beats": [{"w0": 0, "w1": 7, "layout": "full"},
                                                     {"w0": 8, "w1": 15, "layout": "full"}]})
        p = run(py + [str(SEED), "--reel-dir", str(sr), "--plan", str(sr / "work/plan.json")], env=env)
        need(p.returncode == 0, f"reminder fixture seed: {p.stdout} {p.stderr}")
        saved = load(sr / "beat-map.state.json")
        saved["cta_reminder"] = dict(at_s=.5, hold_s=.25, gain=0, keyword="NOTES")
        write_json(sr / "beat-map-selection.json", saved)
        (sr / "beat-map.state.json").unlink()
        row = '.scene-controls[data-beat="b_001"]'
        line1 = [{"do": "click", "sel": tile("b_001")}, {"do": "click", "sel": "#fix > summary"}]
        done = {"do": "click", "sel": "#done"}
        reads = browse(url("beat-map", sr.name), [{"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"},
            {"do": "click", "sel": "#options > summary"}, {"do": "click", "sel": "#reminder-holds summary"}, {"do": "read"},
            *line1, {"do": "click", "sel": row + " .add-scene"},
            {"do": "click", "sel": row + ' .scene-choice[data-scene="cta-reminder"]'}, {"do": "read"},
            {"do": "click", "sel": row + " .remove-scene"}, {"do": "read"}, done,
            {"do": "type", "sel": "#reminder-at", "text": "8"}, {"do": "read"},
            {"do": "type", "sel": "#reminder-at", "text": "0.5"},
            {"do": "click", "sel": "#reminder-enabled"}, {"do": "read"},
            {"do": "waitState", "state": "saved", "change": True}])
        initial = reads[0]["reminder"]
        title = "Comment reminder"
        need(initial["enabled"] and (initial["keyword"], initial["at"], initial["hold"]) == ("NOTES", "0.5", "0.25"),
             "saved reminder did not load")
        need("Show a short" not in initial["label"] and "timing" in initial["label"], "reminder label promises drawing")
        need(initial["hint"] == "To put your reminder on screen, open line 1, then Fix the words, then See every graphic, then choose Comment reminder.", "reminder hint lacks the exact pick")
        need(initial["outside"], "outside-window note disappeared")
        need(not reads[1]["reminder"]["hint"], "picked reminder still has a hint")
        need(reads[2]["reminder"]["hint"], "removal did not refresh reminder hint")
        need("line 2" in reads[3]["reminder"]["hint"], "time edit did not refresh the line")
        need(not reads[4]["reminder"]["hint"], "unchecked reminder still has a hint")
        other_row = '.scene-controls[data-beat="b_002"]'
        line2 = [{"do": "click", "sel": tile("b_002")}, {"do": "click", "sel": "#fix > summary"}]
        reads = browse(url("beat-map", sr.name), [{"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"},
            {"do": "click", "sel": "#options > summary"}, {"do": "click", "sel": "#reminder-holds summary"},
            {"do": "click", "sel": "#reminder-enabled"},
            {"do": "type", "sel": "#reminder-at", "text": "0.5"},
            {"do": "type", "sel": "#reminder-hold", "text": "5"},
            *line2, {"do": "click", "sel": other_row + " .add-scene"},
            {"do": "click", "sel": other_row + ' .scene-choice[data-scene="cta-reminder"]'}, done, {"do": "read"},
            {"do": "type", "sel": "#reminder-hold", "text": "0.25"}, {"do": "read"},
            *line2, {"do": "click", "sel": other_row + " .remove-scene"},
            {"do": "waitState", "state": "saved", "change": True}])
        need(not reads[0]["reminder"]["hint"], "a picked card on another overlapping beat was ignored")
        need("line 1" in reads[1]["reminder"]["hint"], "length edit did not exclude a card outside the window")
        # A shorter beat greys the card and must explain what to do there.
        short = load(sr / "beat-map.state.json")
        short["cta_reminder"] = saved["cta_reminder"]
        short["beats"][0]["end_f"] = 60
        short["beats"][1]["start_f"] = 60
        write_json(sr / "beat-map.state.json", short)
        sys.path.insert(0, str(CANVAS))
        import scene_fill
        scene_fill.write_catalog(sr, short["beats"], WORDS, FPS)
        reads = browse(url("beat-map", sr.name), [{"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"}, {"do": "read"}])
        reason = load(sr / "scenes/why.json")["b_001"]["cta-reminder"]
        need(reads[0]["reminder"]["hint"] == "Open line 1, then Fix the words, then See every graphic. The Comment reminder card is greyed out. " + reason,
             "grey reminder hint lacks the next step")
        (sr / "scenes/why.json").unlink()
        reads = browse(url("beat-map", sr.name), open_focus() + line1 + [{"do": "read"}])
        counter = next(c for c in reads[0]["scenes"][0]["choices"] if c["id"] == "counter")
        need(counter["disabled"] and "doesn't fit this line's words or length" in counter["text"], "missing reasons broke the fallback")
        (sr / "scenes/catalog.json").unlink()
        reads = browse(url("beat-map", sr.name), open_focus() + [{"do": "read"}])
        need(reads[0]["reminder"]["hint"] == "The reminder card isn't ready. Ask Claude to prepare the graphics, then open line 1, then Fix the words, then See every graphic.",
             "unprepared reminder hint lacks the exact next step")

    def focus_fixture(name, change=None, selection_only=False):
        sr = videos / name
        reel_fixture(sr)
        doc = json.loads(S["seeded"])
        doc["reel"] = name
        if change:
            change(doc)
        write_json(sr / ("beat-map-selection.json" if selection_only else "beat-map.state.json"), doc)
        return sr, doc

    def open_focus():
        return [{"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"}]

    def tile(beat):
        return f'#storyboard .tile[data-beat="{beat}"]'

    def timeline_case():
        sr, doc = focus_fixture("timeline-proof")
        reads = browse(url("beat-map", sr.name), open_focus() + [{"do": "read"},
            {"do": "click", "sel": tile("b_003")}, {"do": "read"}])
        tiles = reads[0]["timeline"]
        lines = ["b_001", "b_002", "b_003", "b_005"]   # b_004 is a card lying over b_003: it joins that line
        need(not reads[0]["open"], "a panel was open before a tile was tapped")
        need([t["beat"] for t in tiles] == lines, f"the storyboard must show lines, in order: {tiles}")
        for i, t in enumerate(tiles):
            said = next(b for b in doc["beats"] if b["id"] == t["beat"])["speech_anchor"]["text"]
            need(t["number"] == str(i + 1) and t["label"].startswith(f"Line {i + 1}: {said} On screen: {t['name']}."),
                 f"tile number or label differs: {t}")
        need(tiles[2]["name"] == "You on top, graphic below", f"the line's choice is not named: {tiles[2]}")
        need(reads[1]["focus"] == "Line 3" and reads[1]["open"] and reads[1]["active"] == "focus-h",
             f"tapping a tile did not open line 3 with focus inside: {reads[1]['focus']}, {reads[1]['active']}")
        need([r["beat"] for r in reads[1]["rows"]] == ["b_003"], "another line's panel is shown")
        need("Also on this line" in reads[1]["focusText"], "the card lying over the line is not reachable")

    def storyboard_layout_case():
        sr, _ = focus_fixture("storyboard-layout")
        sizes = """(() => {
          const tiles = [...document.querySelectorAll('#storyboard .tile')].map(e => Math.round(e.getBoundingClientRect().left));
          const send = document.querySelector('#send').getBoundingClientRect();
          const small = [...document.querySelectorAll('button, summary, select, input:not([type=checkbox]):not([type=radio]), textarea, a.btn, a.ts-back, .word, label.check, .clip')]
            .filter(e => e.checkVisibility() && (!document.querySelector('#sheet').open || e.closest('#sheet')))
            .map(e => [e.id || e.className || e.textContent.slice(0, 20), e.getBoundingClientRect().height, e.getBoundingClientRect().width])
            .filter(x => x[1] < 43.5 || x[2] < 31);
          return {columns: new Set(tiles).size, sendInView: send.top >= 0 && send.bottom <= innerHeight, small,
                  fits: document.documentElement.scrollWidth <= innerWidth};
        })()"""
        actions = open_focus()
        widths = (375, 420, 1100)
        for width in widths:
            actions += [{"do": "viewport", "width": width, "height": 812}, {"do": "eval", "js": sizes},
                        {"do": "eval", "js": "scrollTo(0, 1e6), 0"}, {"do": "eval", "js": sizes},
                        {"do": "click", "sel": tile("b_003")}, {"do": "click", "sel": "#fix > summary"},
                        {"do": "click", "sel": "#more > summary"}, {"do": "eval", "js": sizes},
                        {"do": "key", "key": "Escape"}, {"do": "waitFn", "js": "!document.querySelector('#sheet').open"}]
        reads = browse(url("beat-map", sr.name), actions)
        views = [r for r in reads if isinstance(r, dict)]
        for n, width in enumerate(widths):
            top, bottom, panel = views[n * 3:n * 3 + 3]
            need(top["columns"] == 2 if width < 700 else top["columns"] >= 3, f"{width}px: {top['columns']} columns")
            need(top["sendInView"] and bottom["sendInView"], f"{width}px: the main button is not always visible")
            need(all(v["fits"] for v in (top, bottom, panel)), f"{width}px: sideways scroll")
            need(not (top["small"] or panel["small"]), f"{width}px: controls under 44 px: {top['small']} {panel['small']}")

    PICS = {"just-me": ("Just you", "you", None), "label": ("Key words label", "card", "callout"),
            "count-up": ("Number counts up", "card", "counter"), "move-in": ("Slowly move closer", "camera", None),
            "panel": ("Words on a low panel", "layout", "callout")}

    def storyboard_fixture(name, **level):
        """A reel as the picks engine leaves it: every line has a pick, others and pictures."""
        sr = videos / name
        reel_fixture(sr)
        privacy_clip_fixture(sr)
        write_json(sr / "broll/clips.json", {"fps": FPS, "clips": [{"ledger_id": "f01", "src": "broll/ingested/privacy-test.mp4",
            "name": "Wall.mp4", "frames": 120, "width": 320, "height": 180, "origin": "own"}]})
        media = (sr / "broll/ingested/privacy-test.mp4").read_bytes()
        write_json(sr / "footage/ledger.json", [{"id": "f01", "path": "broll/ingested/privacy-test.mp4",
            "sha256": hashlib.sha256(media).hexdigest(), "size": len(media), "role": "broll", "origin": "own", "licence": "own"}])
        doc = json.loads(S["seeded"])
        doc["reel"] = name
        doc["beats"] = [b for b in doc["beats"] if b["id"] != "b_004"]
        doc["proposed"].pop("b_004")
        doc["edit_style"] = {"style": "punch-in", "moves": {"push": {"segments": [1], "to": 1.06}}}
        rows = []
        for beat in doc["beats"]:
            beat.update(layout="full", scene=None, broll=None, value=None)
            entries = {}
            for option, (title, kind, scene) in PICS.items():
                preview = f"work/previews/pick/{beat['id']}-{option}.png"
                (sr / preview).parent.mkdir(parents=True, exist_ok=True)
                (sr / preview).write_bytes(PNG_1X1)
                entries[option] = {"option": option, "name": title, "description": title, "kind": kind,
                    "layout": "overlay" if option == "panel" else "full", "value": None,
                    "scene": scene and {"id": scene, "slots": {"text": "wins"}, "params": {}}, "broll": None,
                    "camera": {"move": "push", "segments": [1]} if option == "move-in" else None,
                    "transition": None, "preview": preview, "card_box": None, "problem": None}
            first = "move-in" if beat["id"] == "b_005" else "just-me"
            others = [o for o in ("just-me", "label", "count-up", "move-in") if o != first][:3]
            doc["proposed"][beat["id"]] = {"layout": "full", "value": None, "shows": "you", "why": "w", "pick":
                {k: entries[first][k] for k in ("layout", "value", "scene", "broll")}}
            rows.append({"beat_id": beat["id"], "line": beat["speech_anchor"]["text"], "job": "plain",
                "job_label": "Keeps talking", "job_source": "rule", "user": False, "why": "A connecting line.",
                "pick": entries[first], "alts": [entries[o] for o in others], "more": [entries["panel"]]})
        write_json(sr / "work/auto-pick.json", {"schema": 1, "level": "medium", "nothing_to_pick": False,
            "reel": {"caption": "bold-pop", "colour": None, "edit_style": doc["edit_style"]}, "beats": rows, **level})
        write_json(sr / "beat-map.state.json", doc)
        return sr, doc

    def engine_keeps(doc, beat_id):
        """auto_pick.run's own rule for "this line is the user's"."""
        import beat_schema
        beat = next(b for b in doc["beats"] if b["id"] == beat_id)
        return bool(doc["sent_at"]) or beat_id in doc["notes"] or beat_schema.users_choice(beat, doc["proposed"].get(beat_id))

    def preflight(sr, doc):
        """What compose checks before it renders."""
        sys.path[:0] = [str(CANVAS), str(PLUGIN / "scripts")]
        import beat_schema, compose
        from fractions import Fraction
        heard = beat_schema.load_words(sr / beat_schema.DEFAULT_WORDS)
        beat_schema.validate_beat_map(doc, heard)
        inp = {"beats": copy.deepcopy(doc["beats"]), "rate": Fraction(FPS), "words": heard, "reel_dir": sr,
               "total": TOTAL_F, "cut_frames": [120], "fps": "30/1"}
        with contextlib.redirect_stdout(io.StringIO()):
            compose.plan(inp, None)

    def one_press_case():
        sr, before = storyboard_fixture("one-press")
        reads = browse(url("beat-map", sr.name), open_focus() + [{"do": "read"}, {"do": "click", "sel": "#send"},
            {"do": "waitState", "state": "sent"},
            {"do": "eval", "js": "[document.querySelector('#sent-panel').checkVisibility(), document.querySelector('#go-word').textContent, "
             "!!document.querySelector('#copy-go'), document.querySelector('#send-label').textContent, "
             "[...document.querySelectorAll('#storyboard .tile-name')].map(e => e.textContent), "
             "document.querySelector('#captions-name').textContent]"},
            {"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"},
            {"do": "eval", "js": "[document.querySelector('#sent-panel').checkVisibility(), document.querySelector('#status').dataset.state]"}])
        shown, sent_again = reads[1], reads[2]
        need(shown[:4] == [True, "go", True, "Send again"], f"after Send the board must say to type go: {shown[:4]}")
        need(shown[4] == ["Just you", "Just you", "Just you", "Slowly move closer"], f"tile names: {shown[4]}")
        need(shown[5] == "Captions: Bold pop", f"caption row: {shown[5]}")
        picks = load(sr / "work/auto-pick.json")   # no look chosen yet: the next step will ask, so the row says so
        picks["reel"]["caption"] = None
        write_json(sr / "work/auto-pick.json", picks)
        row = [{"do": "eval", "js": "[document.querySelector('#captions-name').textContent, "
                "document.querySelector('#captions-change').checkVisibility(), document.querySelector('#captions-change').textContent]"}]
        unset = browse(url("beat-map", sr.name), open_focus() + row)[0]
        need(unset[:2] == ["Captions: you pick them after you send", False],
             f"a look nobody chose is shown as chosen, or a button leads to an empty page: {unset}")
        write_json(sr / "work/look-picker.json", {"schema": 1})
        ready = browse(url("beat-map", sr.name), open_focus() + row)[0]
        need(ready == ["Captions: not picked yet", True, "Pick"], f"with the looks ready: {ready}")
        need(sent_again == [True, "sent"], f"a reopened board lost its Sent state: {sent_again}")
        sent = load(sr / "beat-map-selection.json")
        sys.path.insert(0, str(CANVAS))
        import styles
        # Send fills the zoom settings' blanks, as it always has; the engine must still read them as its own.
        same = lambda es: styles.check_style(es, "reel", len(WORDS))
        need(same(sent["edit_style"]) == same(before["edit_style"]), f"one press changed the zooms: {sent['edit_style']}")
        before.update(sent_at=sent["sent_at"], edit_style=sent["edit_style"])
        need(sent == before, "one press changed more than sent_at")
        rc, out = check("check", sr / "beat-map-selection.json")
        need(rc == 0, out)
        preflight(sr, sent)

    # ---- Keep, Change, Drop, waiting pictures, and the second round -------------------------------------------
    def mark(beat, what):
        return {"do": "click", "sel": f'.marks button[data-line="{beat}"][data-mark="{what}"]'}

    def carded(name):
        """The storyboard fixture with a graphic as line 2's pick, so dropping and keeping have something to move."""
        sr, doc = storyboard_fixture(name)
        picks = load(sr / "work/auto-pick.json")
        row = picks["beats"][1]
        row["pick"], row["alts"] = row["alts"][1], [row["pick"], row["alts"][0], row["alts"][2]]
        doc["beats"][1].update(scene=row["pick"]["scene"])
        doc["proposed"][row["beat_id"]]["pick"]["scene"] = row["pick"]["scene"]
        write_json(sr / "work/auto-pick.json", picks)
        write_json(sr / "beat-map.state.json", doc)
        return sr, doc, [r["beat_id"] for r in picks["beats"]]

    PRESSED = ("[...document.querySelectorAll('.marks button[aria-pressed=true]')].map(b => b.dataset.line + ':' + b.dataset.mark)")
    NARROW = """(() => ({fits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      small: [...document.querySelectorAll('button, textarea, summary')].filter(e => e.checkVisibility()
        && !e.closest('dialog:not([open])')).map(e => [e.textContent.slice(0, 16), e.getBoundingClientRect().height,
        e.getBoundingClientRect().width]).filter(x => x[1] < 43.5 || x[2] < 43.5)}))()"""

    def aligned_case():
        """A title on two lines, or a line still waiting for a picture, moves nothing beside it; each line has its box."""
        sr, _, ids = carded("aligned")
        look = """(() => { const li = [...document.querySelectorAll('#storyboard > li')];
          li[1].querySelector('.tile-name').textContent = 'Huge word behind your head, said over two whole lines';
          const need = document.createElement('div'); need.className = 'need'; need.textContent = 'Needs a picture';
          li[0].querySelector('.tile').after(need);
          const top = s => li.map(x => Math.round(x.querySelector(s).getBoundingClientRect().top));
          const rows = {}; const at = li.map(x => Math.round(x.getBoundingClientRect().top));
          for (const s of ['.pic', '.tile-words', '.marks']) top(s).forEach((y, i) => (rows[at[i] + s] ||= new Set()).add(y));
          return {uneven: Object.entries(rows).filter(([, ys]) => ys.size > 1).map(([k, ys]) => [k, ...ys]),
            perRow: at.filter(y => y === at[0]).length, boxed: li.every(x => parseFloat(getComputedStyle(x).borderTopWidth) >= 1),
            wrapped: li[1].querySelector('.tile-head').offsetHeight > li[0].querySelector('.tile-name').offsetHeight * 1.5,
            fits: document.documentElement.scrollWidth <= document.documentElement.clientWidth}; })()"""
        for width in (390, 900, 1380):
            got = browse(url("beat-map", sr.name), open_focus() + [{"do": "eval", "js": look}],
                         viewport={"width": width, "height": 900})[0]
            need(got["wrapped"] and got["perRow"] > 1, f"{width}: the check needs a title on two lines beside another: {got}")
            need(got["uneven"] == [] and got["boxed"] and got["fits"], f"{width}: lines are not level or have no box: {got}")

    def marks_case():
        sr, before, ids = carded("marks")
        a, b, c = ids[0], ids[1], ids[2]
        write_json(sr / "motion/review/review.json", {"schema": 1, "cards": []})   # graphics were built once already
        reads = browse(url("beat-map", sr.name), open_focus() + [
            {"do": "eval", "js": "[...document.querySelectorAll('.marks')].map(m => [...m.children].map(x => x.textContent).join())"},
            *[step for width in (320, 360, 375, 390) for step in ({"do": "viewport", "width": width, "height": 844},
              {"do": "eval", "js": "(all => all.length ? all.map(b => { const r = document.createRange(); r.selectNodeContents(b);"
                                   " return [b.textContent, Math.round(r.getBoundingClientRect().width), b.clientWidth, r.getClientRects().length]; })"
                                   ".filter(x => x[1] > x[2] || x[3] > 1).slice(0, 3) : 'no marks on show')"
                                   "([...document.querySelectorAll('.marks button')].filter(b => b.offsetParent))"})],
            mark(c, "change"), {"do": "type", "sel": f"#why-{c}", "text": "make it warmer"},
            mark(b, "drop"), mark(a, "keep"), {"do": "waitState", "state": "saved", "change": True},
            {"do": "eval", "js": "document.querySelector('#send-next').textContent"},
            {"do": "eval", "js": NARROW},
            {"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"},
            {"do": "eval", "js": f"[{PRESSED}, document.querySelector('#why-{c}').value]"},
            {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"},
            {"do": "eval", "js": "document.querySelector('#strip').textContent"}], viewport={"width": 390, "height": 844})
        buttons, clipped, coming, narrow, again = reads[0], reads[1:5], reads[5], reads[6], reads[7]
        need(clipped == [[]] * 4, f"a mark's word is cut off or broken over two lines at 320, 360, 375 or 390 px: {clipped}")
        need(buttons == ["Keep,Change,Drop"] * len(ids), f"every line needs the three marks: {buttons}")
        need("1 line" in coming and "Change" in coming, f"the bar must say what happens to a Changed line: {coming}")
        need(narrow == {"fits": True, "small": []}, f"at 390 px: {narrow}")
        need(sorted(again[0]) == sorted([f"{a}:keep", f"{b}:drop", f"{c}:change"]) and again[1] == "make it warmer",
             f"marks lost on reload: {again}")
        sent = load(sr / "beat-map-selection.json")
        need(sent["notes"] == {a: "[keep]", b: "[drop]", c: "[change] make it warmer"}, f"marks sent: {sent['notes']}")
        beats = {x["id"]: x for x in sent["beats"]}
        need(beats[b]["scene"] is None and beats[b]["broll"] is None, f"Drop must leave just you: {beats[b]}")
        rc, out = check("check", sr / "beat-map-selection.json")
        need(rc == 0, out)
        need("Your turn" in reads[8] and "Done" not in reads[8], f"a Send that is waiting must not read Done: {reads[8]}")
        now = int(time.time() * 1000)
        write_json(sr / "working.json", {"what": "Making your preview", "started": now, "beat": now})
        busy = browse(url("beat-map", sr.name), open_focus() + [
            {"do": "waitFn", "js": "document.querySelector('#strip').textContent.includes('Claude is working')"},
            {"do": "eval", "js": "document.querySelector('#strip').textContent"}])
        need("Claude is working" in busy[0], f"Claude's working note is not shown: {busy}")
        (sr / "working.json").unlink()
        # Keep after Drop puts the line's look back; pressing a mark again takes it off.
        browse(url("beat-map", sr.name), open_focus() + [mark(b, "keep"), mark(a, "keep"),
               {"do": "waitState", "state": "saved", "change": True}])
        state = load(sr / "beat-map.state.json")
        back = next(x for x in state["beats"] if x["id"] == b)
        need(back["scene"] == before["beats"][1]["scene"] and state["notes"][b] == "[keep]" and a not in state["notes"],
             f"Keep after Drop: {back['scene']}, notes {state['notes']}")

    def plain(name):
        sr, doc = storyboard_fixture(name)
        return sr, doc, [r["beat_id"] for r in load(sr / "work/auto-pick.json")["beats"]]

    def old_notes_case():
        sr, doc, ids = plain("old-notes")
        doc["notes"] = {ids[0]: "keep this one simple"}
        write_json(sr / "beat-map.state.json", doc)
        reads = browse(url("beat-map", sr.name), open_focus() + [{"do": "eval", "js": PRESSED},
            {"do": "click", "sel": tile(ids[0])}, {"do": "click", "sel": "#more > summary"},
            {"do": "eval", "js": "document.querySelector('#focus textarea[name=note]').value"},
            {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"}])
        need(reads[:2] == [[], "keep this one simple"], f"a board saved before the marks: {reads[:2]}")
        need(load(sr / "beat-map-selection.json")["notes"] == doc["notes"], "an old note changed on Send")

    def second_round_case():
        sr, doc, ids = plain("second-round")
        picks = load(sr / "work/auto-pick.json")
        picks["beats"][2].update(new=True, mark="change", mark_note="make it warmer")
        write_json(sr / "work/auto-pick.json", picks)
        doc["notes"] = {i: "[keep]" for i in ids if i != ids[2]}
        write_json(sr / "beat-map.state.json", doc)
        seen = ("[[...document.querySelectorAll('#storyboard li')].filter(e => e.checkVisibility())"
                ".map(e => e.querySelector('.tile').dataset.beat), document.querySelector('.badge.fresh')?.textContent || null]")
        reads = browse(url("beat-map", sr.name), open_focus() + [{"do": "eval", "js": seen},
            {"do": "click", "sel": tile(ids[2])}, {"do": "eval", "js": "document.querySelector('#current').textContent"},
            {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#show-all"}, {"do": "eval", "js": seen},
            {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"},
            {"do": "eval", "js": seen}], viewport={"width": 390, "height": 844})
        need(reads[0] == [[ids[2]], "New"], f"the second round shows only the redrawn line: {reads[0]}")
        need("You asked: make it warmer" in reads[1], f"the panel must say what they asked: {reads[1]}")
        need(reads[2][0] == ids, f"Show all lines: {reads[2]}")
        need(reads[3][0] == ids, f"after the Send every line is back: {reads[3]}")
        need(load(sr / "beat-map-selection.json")["notes"] == doc["notes"], "the locked lines changed on Send")

    def ai_picture_case():
        sr, doc, ids = plain("ai-picture")
        clips = load(sr / "broll/clips.json")
        clips["clips"][0].update(origin="ai", still=True)
        write_json(sr / "broll/clips.json", clips)
        beat = doc["beats"][0]
        beat["broll"] = {"src": clips["clips"][0]["src"], "in": 0, "out": beat["end_f"] - beat["start_f"],
                         "fit": "cover", "ledger_id": "f01"}
        doc["proposed"][beat["id"]]["pick"]["broll"] = beat["broll"]  # Claude's own line, not their change
        write_json(sr / "beat-map.state.json", doc)
        reads = browse(url("beat-map", sr.name), open_focus() + [{"do": "eval", "js":
            f"[document.querySelector('{tile(ids[0])} .badge').textContent, "
            f"document.querySelector('{tile(ids[0])}').getAttribute('aria-label')]"}])
        need(reads[0][0] == "AI picture" and "On screen: AI picture." in reads[0][1], f"an AI picture's tile: {reads[0]}")
        # A line with a number: AI ones aren't offered, the one already there is explained, and Send says why not.
        doc["beats"][0]["value"] = doc["beats"][1]["value"] = 12
        write_json(sr / "beat-map.state.json", doc)
        picks = "[...document.querySelectorAll('#focus .broll-controls input[type=radio]')].map(x => x.value)"
        note = "document.querySelector('#focus .ai-off')?.textContent || ''"
        reads = browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile(ids[1])},
            {"do": "click", "sel": "#own-clip"}, {"do": "eval", "js": picks}, {"do": "eval", "js": note},
            {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "error"},
            {"do": "eval", "js": "document.querySelector('#status').textContent"}])
        need(reads[0] == [] and "aren't offered" in reads[1], f"an AI clip is offered behind a number: {reads[:2]}")
        need("Line 1" in reads[2] and "made with AI" in reads[2], f"Send must say why it can't go: {reads[2]}")

    def waiting_case():
        sr, doc, ids = carded("waiting")
        picks = load(sr / "work/auto-pick.json")
        row, other = picks["beats"][0], picks["beats"][2]
        wait = lambda option, name, what: {"option": option, "name": name, "description": name, "kind": "footage",
            "layout": "full", "value": None, "scene": None, "broll": None, "camera": None, "transition": None,
            "preview": row["pick"]["preview"], "card_box": None, "problem": None, "waiting": True,
            "picture": {"what": what, "have": False}}
        row["alts"] = [row["pick"], *row["alts"][:2]]
        row["pick"] = wait("clip-box", "A picture, you in a small box", "a photo of the dough")
        # The same kind of waiting look, offered but not picked, on another line; and a look that places you.
        other["alts"] = [wait("phone", "On a phone", "a screenshot"), *other["alts"][:2]]
        other["alts"][0]["picture"]["real"] = "A before and after has to be your real photos"
        stood = dict(wait("glow", "Lit word behind you", ""), kind="behind", you="front", slow="about 2 minutes", waiting=False,
                     scene={"id": "callout", "slots": {"text": "wins"}, "params": {}})
        del stood["picture"]
        picks["beats"][3]["alts"] = [stood, *picks["beats"][3]["alts"][:2]]
        write_json(sr / "work/auto-pick.json", picks)
        a, c, d = ids[0], ids[2], ids[3]
        need_at = "document.querySelector('#storyboard li:first-child')"
        reads = browse(url("beat-map", sr.name), open_focus() + [
            {"do": "eval", "js": f"[{need_at}.querySelector('.badge').textContent, {need_at}.querySelector('.need p').textContent, "
             f"[...{need_at}.querySelectorAll('.need button')].map(b => b.textContent), {need_at}.querySelector('.tile-name').textContent]"},
            {"do": "eval", "js": NARROW},
            {"do": "click", "sel": "#storyboard li:first-child .need button[data-add=ai]"},
            {"do": "eval", "js": "document.querySelector('#add-picture').textContent"},
            {"do": "click", "sel": '#add-picture button[data-add="own"]'},
            {"do": "eval", "js": "document.querySelector('#add-picture code').textContent"}, {"do": "click", "sel": "#done"},
            {"do": "click", "sel": tile(c)}, {"do": "click", "sel": '#others .choice[data-option="phone"]'},
            {"do": "eval", "js": "[document.querySelector('#current h3').textContent, !!document.querySelector('#add-picture')]"},
            {"do": "eval", "js": "[[...document.querySelectorAll('#add-picture button[data-add]')].map(b => b.textContent), "
             "document.querySelector('#add-picture').textContent]"},
            {"do": "click", "sel": "#done"},
            {"do": "click", "sel": tile(d)}, {"do": "click", "sel": '#others .choice[data-option="glow"]'},
            {"do": "eval", "js": "document.querySelector('#current').textContent"}, {"do": "click", "sel": "#done"},
            {"do": "waitState", "state": "saved", "change": True}], viewport={"width": 390, "height": 844})
        need(reads[0] == ["Needs a picture", "Add: a photo of the dough", ["Add my own", "Make one with AI"],
                          "A picture, you in a small box"], f"a waiting line's card: {reads[0]}")
        need(reads[1] == {"fits": True, "small": []}, f"at 390 px: {reads[1]}")
        need("price first" in reads[2] and "make a picture for line 1 with AI" in reads[2], f"the AI way: {reads[2]}")
        need(reads[3] == "add my picture for line 1", f"the own-picture words: {reads[3]}")
        need(reads[4] == ["On a phone", True], f"choosing a waiting look: {reads[4]}")
        need(reads[5][0] == ["Add my own"] and "has to be your real photos" in reads[5][1],
             f"a line that needs real pictures offers no AI: {reads[5]}")
        need("about 2 minutes longer to make" in reads[6], f"a cutout look must say how long it takes: {reads[6]}")
        state = load(sr / "beat-map.state.json")
        beats = {x["id"]: x for x in state["beats"]}
        need(state["notes"].get(c) == "[keep=phone]" and beats[c]["scene"] is None and beats[c]["broll"] is None,
             f"a waiting choice is built as just you and remembered: {state['notes']}, {beats[c]}")
        need(beats[d].get("you") == "front", f"a look that places you: {beats[d]}")
        browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile(d)},
               {"do": "click", "sel": "#just-me"}, {"do": "click", "sel": "#done"},
               {"do": "waitState", "state": "saved", "change": True}])
        need("you" not in next(x for x in load(sr / "beat-map.state.json")["beats"] if x["id"] == d),
             "Just me must take the place-you choice off")

    def change_case():
        sr, before = storyboard_fixture("change")
        def pick(beat, what):
            return [{"do": "click", "sel": tile(beat)}, {"do": "click", "sel": what}, {"do": "read"},
                    {"do": "click", "sel": "#done"}]
        actions = open_focus() + [
            *pick("b_001", '#others .choice[data-option="label"]'),   # a picture
            *pick("b_005", "#just-me"),                               # only the zoom changes
            {"do": "click", "sel": tile("b_002")}, {"do": "click", "sel": "#own-clip"},   # their own clip
            {"do": "click", "sel": 'input[name=broll-1][value=f01]'}, {"do": "read"}, {"do": "click", "sel": "#done"},
            {"do": "click", "sel": tile("b_003")}, {"do": "click", "sel": "#fix > summary"},
            {"do": "click", "sel": '#fix .choice[data-option="panel"]'}, {"do": "read"},   # from See all
            {"do": "set", "sel": '#fix textarea[data-slot="text"]', "value": "Follow along"},           # fix the words
            {"do": "read"}, {"do": "click", "sel": "#done"},
            {"do": "waitState", "state": "saved", "change": True}, {"do": "read"},
            {"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"}, {"do": "read"},
            {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"}]
        write_json(sr / "scenes/catalog.json", [{"id": "callout", "title": "Callout", "params": [],
            "slots": [{"name": "text", "maxChars": 32}]}])
        reads = browse(url("beat-map", sr.name), actions)
        final, reloaded = reads[-2], reads[-1]
        names = [t["name"] for t in final["timeline"]]
        # The fixed words are not the ones in the picture any more, so the line is named by what it is.
        need(names == ["Key words label", "Your clip", "A card over you", "Just you"] or
             names == ["Key words label", "Your clip", "Key words label", "Just you"], f"tiles after the changes: {names}")
        need(reloaded["timeline"] == final["timeline"], f"a reload lost a change: {reloaded['timeline']}")
        need(all("You changed this." in t["label"] for t in reloaded["timeline"]), "changed lines are not marked")
        sent = load(sr / "beat-map-selection.json")
        by = {b["id"]: b for b in sent["beats"]}
        need(by["b_001"]["scene"] == {"id": "callout", "slots": {"text": "wins"}, "params": {}}, f"picture pick: {by['b_001']}")
        need(by["b_002"]["broll"] == {"src": "broll/ingested/privacy-test.mp4", "in": 0,
             "out": by["b_002"]["end_f"] - by["b_002"]["start_f"], "fit": "cover", "ledger_id": "f01"}, f"own clip: {by['b_002']}")
        need((by["b_003"]["layout"], by["b_003"]["scene"]["slots"]) == ("overlay", {"text": "Follow along"}),
             f"see-all pick and fixed words: {by['b_003']}")
        need("push" not in (sent["edit_style"].get("moves") or {}), f"the zoom was not taken off line 4: {sent['edit_style']}")
        need(by["b_005"] == next(b for b in before["beats"] if b["id"] == "b_005"), "only the zoom should change on line 4")
        need(sent["proposed"] == before["proposed"], "Claude's own picks were rewritten")
        unsent = dict(load(sr / "beat-map.state.json"), sent_at=None)
        need(all(engine_keeps(unsent, b) for b in by), f"a new engine run would overwrite a change: {unsent['notes']}")
        rc, out = check("check", sr / "beat-map-selection.json")
        need(rc == 0, out)
        preflight(sr, sent)

    def back_to_claude_case():
        sr, before = storyboard_fixture("back-to-claude")
        browse(url("beat-map", sr.name), open_focus() + [
            {"do": "click", "sel": tile("b_005")}, {"do": "click", "sel": "#just-me"},
            {"do": "click", "sel": '#others .choice[data-option="move-in"]'}, {"do": "click", "sel": "#done"},
            {"do": "waitState", "state": "saved", "change": True}])
        saved = load(sr / "beat-map.state.json")
        need(saved["notes"] == {} and saved["edit_style"]["moves"]["push"]["segments"] == [1],
             f"picking Claude's choice again must give the line back: {saved['notes']} {saved['edit_style']}")

    def word_zoom_case():
        sr, _ = storyboard_fixture("word-zoom")
        doc = load(sr / "beat-map.state.json")
        doc["edit_style"] = {"style": "punch-in", "moves": {"word_punches": {"preset": "dramatic", "shape": "eased", "picks": [5]}}}
        doc["word_marks"] = [{"w": 5, "mark": "emph"}, {"w": 13, "mark": "emph"}]
        write_json(sr / "beat-map.state.json", doc)
        browse(url("beat-map", sr.name), open_focus() + [{"do": "type", "sel": "#needs", "text": "hi"},
            {"do": "waitState", "state": "saved", "change": True}])
        saved = load(sr / "beat-map.state.json")["edit_style"]["moves"]["word_punches"]
        need(saved["picks"] == [5], f"a save spread the engine's one-word zoom to every stressed word: {saved}")

    # ---- a card never lands on the face or under Instagram's buttons ----
    HEAD = [0.09, 0.14, 0.86, 0.59]                      # the head box the face step measured, as fractions
    LOW, ON_FACE = [278, 1100, 742, 1251], [278, 483, 742, 634]   # card boxes: under the face, across the mouth
    SPECS = [{"id": "callout", "title": "Callout", "category": "callout", "kind": "overlay",
              "slots": [{"name": "text", "maxChars": 32}], "params": [{"name": "dy", "type": "number", "min": -1400, "max": 1400, "default": 0}]},
             {"id": "list", "title": "List", "category": "list", "kind": "overlay",
              "slots": [{"name": n, "maxChars": 34} for n in ("title", "item1", "item2", "item3")],
              "params": [{"name": "dy", "type": "number", "min": -1400, "max": 1400, "default": 0}]}]

    def card(text, dy=None):
        return {"id": "callout", "slots": {"text": text}, "params": {} if dy is None else {"dy": dy}}

    def card_fixture(name):
        """b_001: the user's own card with no place (the engine drew it on the mouth). b_002: Claude's card, placed."""
        sr, doc = storyboard_fixture(name)
        write_json(sr / "work/anchors.json", {"schema": 1, "fps": FPS, "segments": [
            {"seg": i, "samples": [{"f": f, "x": .45, "y": .22, "box": HEAD}]} for i, f in enumerate((40, 180))]})
        write_json(sr / "scenes/catalog.json", SPECS)
        write_json(sr / "scenes/suggest.json", {b["id"]: {"callout": card("wins")} for b in doc["beats"]})
        picks = load(sr / "work/auto-pick.json")
        rows = {r["beat_id"]: r for r in picks["beats"]}
        for bid, scene, box in (("b_001", card("wins"), ON_FACE), ("b_002", card("wins", 501), LOW)):
            beat = next(b for b in doc["beats"] if b["id"] == bid)
            beat["scene"] = scene
            # span: the free height the picks engine found, zooms counted, which is less than the face box alone says
            entry = dict(rows[bid]["alts"][0], option="label", name="Key words label", kind="card", scene=scene, card_box=box,
                         span=[1000, 1470],
                         camera=None, preview=rows[bid]["alts"][0]["preview"])
            rows[bid]["alts"] = [a for a in [rows[bid]["pick"], *rows[bid]["alts"]] if a["option"] != "label"][:3]
            rows[bid].update(pick=entry, user=bid == "b_001")
            if bid == "b_002":
                doc["proposed"][bid]["pick"] = {k: beat[k] for k in ("layout", "value", "scene", "broll")}
        stage = dict(rows["b_003"]["alts"][0], option="x-stage", name="Number on a dark screen", kind="layout", layout="full",
                     scene={"id": "callout", "slots": {"text": "wins"}, "params": {"stage": "dark"}}, camera=None, card_box=None)
        bare = dict(rows["b_003"]["alts"][0], preview=None, card_box=None, scene=None)
        rows["b_003"]["more"] = [stage, dict(bare, option="x-you", name="Just you", kind="you", camera=None),
                                 dict(bare, option="x-zoom", name="Jump closer on one word", kind="camera",
                                      camera={"move": "word_punch", "word": 9})]
        write_json(sr / "work/auto-pick.json", picks)
        write_json(sr / "beat-map.state.json", doc)
        return sr, doc

    PICTURES = ("[...document.querySelectorAll('#storyboard .tile')].map(t => ({beat: t.dataset.beat, "
                "src: decodeURIComponent(t.querySelector('.pic img')?.getAttribute('src') || ''), "
                "note: t.querySelector('.placing')?.textContent || '', covered: [...t.querySelectorAll('.badge')].some(b => { "
                "const n = t.querySelector('.placing')?.getBoundingClientRect(), r = b.getBoundingClientRect(); "
                "return !!n && r.left < n.right && r.right > n.left && r.top < n.bottom && r.bottom > n.top; })}))")

    def on_face(sr, beat, box):
        """The card box against the face box, with the placer's own face band."""
        sys.path.insert(0, str(CANVAS))
        import placer
        head = load(sr / "work/anchors.json")["segments"][0]["samples"][0]["box"]
        band = placer.face_band([head[0] * 1080, head[1] * 1920, head[2] * 1080, head[3] * 1920])
        return placer.hits(box, band, placer.CAPTION_PAD)

    def card_picture_case():
        sr, doc = card_fixture("card-pictures")
        need(on_face(sr, "b_001", ON_FACE) and not on_face(sr, "b_002", LOW), "the fixture's boxes are not what they claim")
        view = browse(url("beat-map", sr.name), open_focus() + [{"do": "eval", "js": PICTURES},
            {"do": "click", "sel": tile("b_001")}, {"do": "eval", "js": "document.querySelector('#current').textContent"}])
        tiles = {t["beat"]: t for t in view[0]}
        rows = {r["beat_id"]: r for r in load(sr / "work/auto-pick.json")["beats"]}
        for bid, t in tiles.items():
            for entry in [rows[bid]["pick"], *rows[bid]["alts"]]:
                if entry["card_box"] and entry["preview"] in t["src"]:
                    need(not on_face(sr, bid, entry["card_box"]), f"{bid} shows a picture with a card across the face: {t}")
        need(tiles["b_001"]["note"] == "Claude will place this" and "b_001-label" not in tiles["b_001"]["src"],
             f"a card on the face is still pictured: {tiles['b_001']}")
        need(not tiles["b_001"]["covered"], "a tag sits on top of 'Claude will place this'")
        need(tiles["b_002"]["note"] == "" and "b_002-label" in tiles["b_002"]["src"], f"Claude's placed card lost its picture: {tiles['b_002']}")
        need("Claude will place this" in view[1], f"the panel does not say so: {view[1]}")
        seen = browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile("b_003")},
            {"do": "eval", "js": "document.querySelector('#fix .choice[data-option=\\\"x-stage\\\"]')?.innerHTML || ''"}])[0]
        need("<img" in seen and "Claude will place" not in seen, f"a full-screen choice lost its picture: {seen}")
        (sr / "work/renders").mkdir(parents=True, exist_ok=True)   # the cut, for the still of the line
        shutil.copyfile(sr / "broll/ingested/privacy-test.mp4", sr / "work/renders/master-100x.mp4")
        also = browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile("b_003")},
            {"do": "click", "sel": "#fix > summary"},
            {"do": "waitFn", "js": "[...document.querySelectorAll('#fix .choice')].some(c => c.textContent.includes('one word') && c.querySelector('img'))"},
            {"do": "eval", "js": "[...document.querySelectorAll('#fix .choice')].map(c => [c.textContent, c.querySelector('.nopic')?.textContent || ''])"}])[0]
        need(not any("Just you" in c[0] for c in also), f"'Just you' is offered again under Also fits: {also}")
        need(any(c[0].endswith("Jump closer on one word") and c[1] != "No picture yet" for c in also),
             f"a zoom choice with no picture shows a blank box: {also}")

    def card_place_case():
        sr, before = card_fixture("card-places")
        words = '#fix textarea[data-slot="text"]'
        up, down = '#fix button[data-move="up"]', '#fix button[data-move="down"]'
        press = lambda sel: {"do": "eval", "js": f"(() => {{ for (let n = 0; n < 40; n++) document.querySelector('{sel}').click(); return 1; }})()"}
        sent = lambda: {b["id"]: b for b in load(sr / "beat-map.state.json")["beats"]}
        def line(bid, *steps):
            return [{"do": "click", "sel": tile(bid)}, {"do": "click", "sel": "#fix > summary"}, *steps,
                    {"do": "click", "sel": "#done"}, {"do": "waitState", "state": "saved", "change": True}]
        def after(*steps):
            browse(url("beat-map", sr.name), open_focus() + list(steps))
            return sent()
        dy = lambda b: (b["scene"] or {}).get("params", {}).get("dy")

        got = after(*line("b_002", {"do": "set", "sel": words, "value": "A much longer set of words here"}))
        need(dy(got["b_002"]) is None, f"changed words kept the old place: {got['b_002']['scene']}")
        need(dy(got["b_001"]) is None and got["b_001"]["scene"] == before["beats"][0]["scene"], "an untouched line changed")
        got = after(*line("b_002", {"do": "set", "sel": words, "value": "wins"}))
        need(dy(got["b_002"]) == 501, f"the engine's own words did not get its place back: {got['b_002']['scene']}")
        got = after(*line("b_002", {"do": "click", "sel": '#fix .layout-choice[data-layout="split"]'}))
        need(dy(got["b_002"]) is None, f"a layout change kept the old place: {got['b_002']['scene']}")
        got = after(*line("b_002", {"do": "click", "sel": '#fix .layout-choice[data-layout="full"]'}))
        need(dy(got["b_002"]) == 501, f"back to the engine's layout lost its place: {got['b_002']['scene']}")

        raw = browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile("b_002")},
            {"do": "click", "sel": "#fix > summary"}, {"do": "eval", "js":
            "[!!document.querySelector('#fix input[data-param=\\\"dy\\\"]'), "
            "[...document.querySelectorAll('#fix button[data-move]')].map(b => b.textContent)]"}])[0]
        need(raw == [False, ["Up", "Down"]], f"moving a card is not two plain buttons: {raw}")
        def at(shift):   # the card's box with this place: the engine drew it at dy 501
            return [LOW[0], LOW[1] + shift - 501, LOW[2], LOW[3] + shift - 501]
        got = after(*line("b_002", press(up)))
        high = dy(got["b_002"])
        need(high is not None and high < 501 and not on_face(sr, "b_002", at(high)),
             f"Up did not stop short of the face: {got['b_002']['scene']}")
        need(1000 <= at(high)[1] < 1020, f"Up does not stop where the picks engine says the card must: {at(high)}")
        got = after(*line("b_002", press(down)))
        low = dy(got["b_002"])
        need(low is not None and low > high and at(low)[3] <= 1470, f"Down went under Instagram's buttons: {low}")
        need(at(low)[3] > 1390, f"Down stopped well before the buttons: {low}")
        stuck = browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile("b_002")},
            {"do": "click", "sel": "#fix > summary"}, {"do": "eval", "js": f"document.querySelector('{down}').disabled"}])[0]
        need(stuck is True, "Down is still pressable at the limit")
        got = after(*line("b_002", press(up)))
        need(dy(got["b_002"]) == high, f"the card moved past the face on the second go: {dy(got['b_002'])}")

        got = after(*line("b_002", {"do": "click", "sel": "#fix .remove-scene"}, {"do": "click", "sel": "#fix .add-scene"},
                          {"do": "click", "sel": '#fix .scene-choice[data-scene="callout"]'}))
        need(dy(got["b_002"]) in (None, 501, high), f"See every graphic took an unchecked place: {got['b_002']['scene']}")

        # A zoom moves the face, so a place worked out without it is handed back to the engine.
        got = after({"do": "select", "sel": "#camera-move", "value": "push"}, {"do": "waitState", "state": "saved", "change": True})
        need(dy(got["b_002"]) is None, f"a zoom change kept the old place: {got['b_002']['scene']}")

        sr, before = card_fixture("card-again")   # the board opens on a bad saved place; picking the card again drops it
        doc = load(sr / "beat-map.state.json")
        doc["beats"][1]["scene"]["params"]["dy"] = 300
        write_json(sr / "beat-map.state.json", doc)
        browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile("b_002")},
            {"do": "click", "sel": "#just-me"}, {"do": "click", "sel": '#others .choice[data-option="label"]'},
            {"do": "click", "sel": "#done"}, {"do": "waitState", "state": "saved", "change": True}])
        got = {b["id"]: b for b in load(sr / "beat-map.state.json")["beats"]}
        need(dy(got["b_002"]) == 501, f"picking the card again kept the old bad place: {got['b_002']['scene']}")

        sr, before = card_fixture("card-clip")
        doc = load(sr / "beat-map.state.json")
        beat = doc["beats"][1]
        beat["broll"] = {"src": "broll/ingested/privacy-test.mp4", "in": 0, "out": beat["end_f"] - beat["start_f"],
                         "fit": "cover", "ledger_id": "f01"}
        write_json(sr / "beat-map.state.json", doc)
        browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile("b_002")},
            {"do": "click", "sel": 'input[name=broll-1][value=""]'}, {"do": "click", "sel": "#done"},
            {"do": "waitState", "state": "saved", "change": True}])
        got = {b["id"]: b for b in load(sr / "beat-map.state.json")["beats"]}
        need(got["b_002"]["broll"] is None and dy(got["b_002"]) in (None, 501), f"clip removed: {got['b_002']}")

    def line_zoom_case():
        """A choice with no camera move takes the line's slow zoom off: its card is placed on that assumption."""
        def run(name):
            sr, _ = storyboard_fixture(name)
            browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile("b_005")},
                {"do": "click", "sel": '#others .choice[data-option="label"]'}, {"do": "click", "sel": "#done"},
                {"do": "waitState", "state": "saved", "change": True}])
            return (load(sr / "beat-map.state.json")["edit_style"].get("moves") or {}).get("push")
        left = run("line-zoom")
        need(left is None, f"the line kept its zoom under a card: {left}")
        board = ws / "editor/beat-map/index.html"
        original = board.read_bytes()
        anchor = "setCamera(beat, entry.camera || null);"
        need(original.decode("utf-8").count(anchor) == 1, "zoom mutant anchor differs")
        board.write_bytes(original.decode("utf-8").replace(anchor, "", 1).encode("utf-8"))
        try:
            need(run("line-zoom-mutant") is not None, "a board that keeps the zoom was not noticed")
        finally:
            board.write_bytes(original)

    def no_option_ids_case():
        """The picks engine renames its options; the board goes by what an option is, never by its id."""
        sr, _ = storyboard_fixture("renamed-options")
        picks = load(sr / "work/auto-pick.json")
        for row in picks["beats"]:
            for n, entry in enumerate([row["pick"], *row["alts"], *row.get("more", [])]):
                entry["option"] = f"z{n}-{row['beat_id']}"
        write_json(sr / "work/auto-pick.json", picks)
        browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile("b_005")},
            {"do": "click", "sel": "#just-me"}, {"do": "click", "sel": "#done"},
            {"do": "click", "sel": tile("b_001")}, {"do": "click", "sel": "#just-me"}, {"do": "click", "sel": "#done"},
            {"do": "waitState", "state": "saved", "change": True}])
        saved = load(sr / "beat-map.state.json")
        need(set(saved["notes"]) == {"b_005"} and "push" not in (saved["edit_style"].get("moves") or {}),
             f"renamed options changed what the board does: {saved['notes']} {saved['edit_style']}")
        board = (PLUGIN / "skills/reel-canvas-build/boards/beat-map/index.html").read_text(encoding="utf-8")
        # Comparing with an id the engine itself wrote (a waiting choice, kept in the note) still survives a rename.
        by_id = re.search(r'\.option\s*[!=]==\s*["\'`]|\boption:\s*"', board)
        need(not by_id, f"the board still goes by an option id: {by_id and by_id[0]}")

    def plain_names_case():
        sr, doc = card_fixture("plain-names")
        doc["beats"][2]["scene"] = {"id": "list", "slots": {"title": "", "item1": "First, cut", "item2": "the silence", "item3": ""},
                                    "params": {}}
        write_json(sr / "beat-map.state.json", doc)
        shown = ("(() => { const fix = document.querySelector('#fix'); const seen = [...fix.querySelectorAll('label, p, h3, button, span')]"
                 ".filter(e => e.checkVisibility()).map(e => e.textContent.trim()); return {seen, "
                 "counters: [...fix.querySelectorAll('.slot-count')].filter(e => e.checkVisibility()).length, "
                 "number: !!fix.querySelector('input[name=value]')}; })()")
        view = browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile("b_003")},
            {"do": "click", "sel": "#fix > summary"}, {"do": "eval", "js": shown},
            {"do": "set", "sel": '#fix textarea[data-slot="item1"]', "value": "x" * 30}, {"do": "eval", "js": shown}])
        first, near = view
        for raw in ("title", "item1", "item2", "item3", "dy", "List", "Callout", "Number shown", "Remove scene"):
            need(raw not in first["seen"], f"the raw name {raw!r} is on screen: {first['seen']}")
        for plain_name in ("Heading", "First point", "Second point", "Third point", "Move it up or down", "Take the graphic off"):
            need(plain_name in first["seen"], f"{plain_name!r} is missing: {first['seen']}")
        need(first["counters"] == 0 and near["counters"] == 1, f"counters show only near the limit: {first['counters']} {near['counters']}")
        need(not first["number"], "an empty number box shows on a graphic with no number")
        # The new looks' own fields (versus, big number, headline): words and settings, never their code names.
        looks = {"id": "versus", "category": "callout", "kind": "overlay",
                 "slots": [{"name": n, "maxChars": 30} for n in ("no", "yes", "question", "words", "key", "ask", "reward")],
                 "params": [{"name": n, "type": "number", "default": 1} for n in ("t1", "t2", "t3")] + [
                     {"name": "stage", "type": "string", "enum": ["chest", "light", "dark"], "default": "chest"},
                     {"name": "card", "type": "string", "enum": ["paper", "dark", "colour"], "default": "paper"}]}
        write_json(sr / "scenes/catalog.json", [*SPECS, looks])
        doc["beats"][3]["scene"] = {"id": "versus", "slots": {"no": "a", "yes": "b"}, "params": {}}
        write_json(sr / "beat-map.state.json", doc)
        view = browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile("b_005")},
            {"do": "click", "sel": "#fix > summary"}, {"do": "eval", "js": "[...document.querySelectorAll('#fix label, #fix option')]"
             ".map(e => e.tagName === 'LABEL' && e.querySelector('input,select') ? e.textContent.trim() : e.textContent.trim())"}])[0]
        for raw in ("no", "yes", "question", "words", "key", "ask", "reward", "t1", "t2", "t3", "stage", "card", "chest", "paper"):
            need(raw not in view, f"the raw name {raw!r} is on screen: {view}")
        for plain_name in ("The wrong one", "The right one", "First part lands at (seconds)", "Background", "Card colour",
                           "A card over you", "Dark screen, you in a window"):
            need(plain_name in view, f"{plain_name!r} is missing: {view}")

    def after_send_case():
        sr, doc = storyboard_fixture("after-send")
        doc = load(sr / "beat-map.state.json")
        beat = doc["beats"][1]
        beat["broll"] = {"src": "broll/ingested/privacy-test.mp4", "in": 0, "out": beat["end_f"] - beat["start_f"],
                         "fit": "cover", "ledger_id": "f01"}
        write_json(sr / "beat-map.state.json", doc)
        remind = "document.querySelector('#privacy-reminder').checkVisibility()"
        view = browse(url("beat-map", sr.name), open_focus() + [{"do": "eval", "js": remind}, {"do": "click", "sel": "#send"},
            {"do": "waitState", "state": "sent"}, {"do": "eval", "js": remind},
            {"do": "eval", "js": "(navigator.clipboard.writeText = async t => { window.__copied = t; }, 0)"},
            {"do": "click", "sel": "#copy-go"}, {"do": "eval", "js": "[window.__copied, document.querySelector('#go-word').textContent]"}])
        need(view[0] is True and view[1] is False, f"the private-details line: before {view[0]}, after Send {view[1]}")
        need(view[3] == ["Go ahead with my What's on screen Send for after-send", "go"], f"Copy gives {view[3]}")

    def first_screen_case():
        sr, doc = storyboard_fixture("first-screen")
        doc = load(sr / "beat-map.state.json")
        beat = doc["beats"][1]
        beat["broll"] = {"src": "broll/ingested/privacy-test.mp4", "in": 0, "out": beat["end_f"] - beat["start_f"],
                         "fit": "cover", "ledger_id": "f01"}
        write_json(sr / "beat-map.state.json", doc)
        (sr / "work/renders").mkdir(parents=True, exist_ok=True)   # the cut is solid red: a still of it says so
        p = run([rt.tool("ffmpeg"), "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=270x480:r=30:d=10",
                 "-pix_fmt", "yuv420p", sr / "work/renders/master-100x.mp4"], None)
        red = ("(() => { const i = document.querySelector('#storyboard .tile[data-beat=b_002] .pic img'); "
               "const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d'); "
               "g.drawImage(i, i.naturalWidth / 2, i.naturalHeight / 2, 1, 1, 0, 0, 1, 1); "
               "const [r, gr, b] = g.getImageData(0, 0, 1, 1).data; return r > 200 && gr < 60 && b < 60; })()")
        shows = browse(url("beat-map", sr.name), open_focus() + [
            {"do": "waitFn", "js": "!!document.querySelector('#storyboard .tile[data-beat=b_002] .pic img')"},
            {"do": "eval", "js": red}])
        need(shows[0] is False, "a line with your own clip is pictured as you talking, not as the clip")
        seen = ("(() => { const bar = document.querySelector('.bar').getBoundingClientRect().top; return "
                "[...document.querySelectorAll('#storyboard .tile')].filter(t => t.querySelector('.tile-name')"
                ".getBoundingClientRect().bottom <= bar && t.querySelector('.pic').getBoundingClientRect().top < bar - 20).length; })()")
        size = "parseFloat(getComputedStyle(document.querySelector('.tile-words')).fontSize)"
        under = ("[...document.querySelectorAll('#storyboard .tile')].map(t => { const w = t.querySelector('.said'), "
                 "r = w.getBoundingClientRect(), p = t.querySelector('.pic').getBoundingClientRect(); return "
                 "[r.top >= p.bottom - 1, Math.round(r.height / parseFloat(getComputedStyle(w).lineHeight))]; })")
        view = browse(url("beat-map", sr.name), open_focus() + [{"do": "viewport", "width": 420, "height": 860},
            {"do": "eval", "js": seen}, {"do": "eval", "js": size}, {"do": "eval", "js": under}])
        need(all(clear and lines <= 2 for clear, lines in view[2]), f"a line's words cover its picture or run long: {view[2]}")
        need(view[0] >= 4, f"only {view[0]} tiles show with their names on the first screen")
        need(view[1] >= 13, f"the words on the pictures got smaller: {view[1]}px")

    def states_case():
        sr, _ = storyboard_fixture("state-no-picks")
        (sr / "work/auto-pick.json").unlink()
        look = ("[document.querySelectorAll('#storyboard .tile').length, document.querySelector('#ask-pictures').textContent, "
                "document.querySelector('#simple').checkVisibility(), document.querySelector('#stale').checkVisibility()]")
        view = browse(url("beat-map", sr.name), open_focus() + [{"do": "eval", "js": look}])[0]
        need(view[0] == 4 and "pick what's on screen for every line" in view[1] and not view[2], f"no picks yet: {view}")
        sr, _ = storyboard_fixture("state-simple", nothing_to_pick=True, level="low")
        view = browse(url("beat-map", sr.name), open_focus() + [{"do": "eval", "js": look},
            {"do": "eval", "js": "document.querySelector('#send-next').textContent"},
            {"do": "click", "sel": "#want-pictures"}, {"do": "eval", "js": look}])
        need(view[0][2] and view[1] == "Next: Claude makes your preview.", f"nothing to pick: {view[:2]}")
        need(not view[2][2] and "add pictures to every line" in view[2][1], f"'I want pictures too': {view[2]}")
        sr, _ = storyboard_fixture("state-broken-picture")
        (sr / "work/previews/pick/b_001-just-me.png").write_bytes(b"not a picture")
        (sr / "work/previews/pick/b_002-just-me.png").unlink()
        view = browse(url("beat-map", sr.name), open_focus() + [
            {"do": "waitFn", "js": "document.querySelectorAll('#storyboard .nopic').length === 2"},
            {"do": "eval", "js": "[...document.querySelectorAll('#storyboard .tile-name')].map(e => e.textContent)"}])[0]
        need(view == ["Just you", "Just you", "Just you", "Slowly move closer"], f"broken pictures: {view}")
        sr, _ = storyboard_fixture("state-recut")
        words = load(sr / "work/edit_map.cut.json")
        words["words"][1]["word"] = "huge"
        write_json(sr / "work/edit_map.cut.json", words)
        view = browse(url("beat-map", sr.name), open_focus() + [{"do": "eval", "js": look},
            {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "error"}, {"do": "read"}])
        need(view[0][3] and "cut changed" in view[1]["status"]["text"] and not (sr / "beat-map-selection.json").exists(),
             f"a changed cut: {view}")

    def reel_scene_fixture(name, owner="b_002"):
        sr = videos / name
        reel_fixture(sr)
        p = run(py + [str(SEED), "--reel-dir", str(sr), "--plan", str(sr / "work/plan.json")], env=env)
        need(p.returncode == 0, f"reel scene seed: {p.stdout} {p.stderr}")
        doc = load(sr / "beat-map.state.json")
        shutil.copytree(Path(__file__).parent / "fixtures/reel-motion/motion", sr / "motion")
        spec = load(sr / "motion/reel-good-world/scene.json")
        spec["source"] = f"Own scene for beat {owner}, locked direction"
        write_json(sr / "motion/reel-good-world/scene.json", spec)
        doc["beats"][1]["scene"] = {"id": "reel-good-world", "slots": {"text": "Clear world"}, "params": {"t1": 1.5}}
        write_json(sr / "beat-map.state.json", doc)
        sys.path.insert(0, str(CANVAS))
        import scene_fill
        scene_fill.write_catalog(sr, doc["beats"], WORDS, FPS)
        return sr, doc

    def reel_scene_cover_case():
        sr, doc = reel_scene_fixture("reel-scene-cover")
        S["browsers"] += 1
        job = scratch / "reel-scene-cover-job.json"
        row = '.scene-controls[data-beat="b_002"]'
        done = {"do": "domclick", "sel": "#done"}
        reopen = {"do": "domclick", "sel": tile("b_002")}
        actions = [
            {"do": "goto", "path": "", "wait": "#send:not([disabled])"},
            {"do": "domclick", "sel": tile("b_001")},
            {"do": "waitFn", "js": "!document.querySelector('.scene-choice[data-scene=\"reel-good-world\"]')"},
            done, reopen, {"do": "domclick", "sel": "#fix > summary"},
            {"do": "domclick", "sel": row + ' input[data-cover-face="b_002"]'},
            done, {"do": "domclick", "sel": "#send"},
            {"do": "waitState", "board": "beat-map",
             "js": "s.beats.find(b=>b.id==='b_002').cover_face===true && s.sent_at!==null"},
            {"do": "waitFn", "js": "document.querySelector('#status').dataset.state==='sent'"}, reopen,
            {"do": "waitFn", "js": "document.querySelector('[data-param=\"t1\"]').type==='number' && "
             "document.querySelector('[data-param=\"t1\"]').min==='1.4' && "
             "document.querySelector('[data-param=\"t1\"]').max==='1.6'"}]
        for value in ("1.3", "1.7", ""):
            actions += [
                {"do": "set", "sel": row + ' input[data-param="t1"]', "value": value},
                done, {"do": "domclick", "sel": "#send"},
                {"do": "waitFn", "js": "document.querySelector('#status').dataset.state==='error'"},
                {"do": "eval", "js": "fetch('/videos/" + sr.name +
                 "/beat-map-selection.json', {cache:'no-store'}).then(r=>r.json()).then(s=>"
                 "s.beats.find(b=>b.id==='b_002').scene.params.t1)"}]
        actions += [
            {"do": "set", "sel": row + ' input[data-param="t1"]', "value": "1.6"},
            done, {"do": "domclick", "sel": "#send"},
            {"do": "waitState", "board": "beat-map",
             "js": "s.beats.find(b=>b.id==='b_002').scene.params.t1===1.6"},
            {"do": "waitFn", "js": "document.querySelector('#status').dataset.state==='sent'"}]
        write_json(job, {"base": url("beat-map", sr.name),
            "userDataDir": str(scratch / f"profile-{S['browsers']}"), "actions": actions})
        p = run([tools["node"], str(Path(__file__).parent / "boards_click.js"),
                 tools["pup"], tools["chrome"], str(job)])
        need(p.returncode == 0, f"reel scene cover browser: {p.stdout} {p.stderr}")
        result = json.loads(p.stdout.strip().splitlines()[-1])
        need(not result["errors"] and result["reads"] == [1.5, 1.5, 1.5], "invalid t param reached the Send")
        for name in ("beat-map.state.json", "beat-map-selection.json"):
            saved = load(sr / name)
            need(saved["beats"][1].get("cover_face") is True and saved["sent_at"], "reel scene cover choice not sent")
            need(saved["beats"][1]["scene"]["params"]["t1"] == 1.6, "valid t param was not sent as a number")

    def reel_scene_refusal_case(missing=False):
        sr, doc = reel_scene_fixture("reel-scene-missing" if missing else "reel-scene-wrong-beat",
                                     owner="b_002" if missing else "b_001")
        message = ("The graphic for line 2 is missing. Ask Claude to rebuild the motion." if missing else
                   "The graphic on line 2 was written for another line. Ask Claude to rebuild the motion for line 2.")
        if missing:
            # Keep the built catalog: the board must notice the deleted folder itself.
            shutil.rmtree(sr / "motion/reel-good-world")
        else:
            need("reel-good-world" not in load(sr / "scenes/suggest.json")["b_002"],
                 "wrong-beat reel scene offered in suggestions")
        S["browsers"] += 1
        job = scratch / f"reel-scene-refusal-{S['browsers']}.json"
        write_json(job, {"base": url("beat-map", sr.name),
            "userDataDir": str(scratch / f"profile-{S['browsers']}"), "actions": [
                {"do": "goto", "path": "", "wait": "#send:not([disabled])"},
                {"do": "domclick", "sel": tile("b_002")},
                {"do": "eval", "js": "document.querySelector('#focus .flag-reason')?.textContent ?? null"},
                {"do": "domclick", "sel": "#done"}, {"do": "domclick", "sel": "#send"},
                {"do": "waitFn", "js": "['error','sent'].includes(document.querySelector('#status').dataset.state)"},
                {"do": "eval", "js": "document.querySelector('#status').textContent"}]})
        p = run([tools["node"], str(Path(__file__).parent / "boards_click.js"),
                 tools["pup"], tools["chrome"], str(job)])
        need(p.returncode == 0, f"reel scene refusal browser: {p.stdout} {p.stderr}")
        result = json.loads(p.stdout.strip().splitlines()[-1])
        need(not result["errors"] and result["reads"] == ["Please check: " + message, message],
             f"reel scene refusal must name the beat and next step: {result['reads']}")
        need(not (sr / "beat-map-selection.json").exists(), "invalid scene was sent")
        need(load(sr / "beat-map.state.json")["beats"][1]["scene"] == doc["beats"][1]["scene"],
             "unavailable scene was silently dropped or changed")

    def layout_contract_case():
        sr, before = focus_fixture("layout-contract", lambda d: d["proposed"]["b_001"].update(
            check="A/B test <b>your layout</b>?"))
        reads = browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile("b_001")},
            {"do": "click", "sel": "#fix > summary"},
            {"do": "click", "sel": '#focus .layout-choice[data-layout="split"]'},
            {"do": "waitState", "state": "saved", "change": True}, {"do": "click", "sel": "#done"}, {"do": "read"}])
        saved = load(sr / "beat-map.state.json")
        expected = copy.deepcopy(before)
        expected["beats"][0]["layout"] = "split"
        need(saved == expected, "autosave changed more than one layout")
        browse(url("beat-map", sr.name), open_focus() + [
            {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"}])
        saved, sent = load(sr / "beat-map.state.json"), load(sr / "beat-map-selection.json")
        expected["sent_at"] = sent["sent_at"]
        need(saved == sent == expected, "layout swap or Send changed unrelated data")
        for path in (sr / "beat-map.state.json", sr / "beat-map-selection.json"):
            doc = load(path)
            need(set(doc) == set(before) and all(set(a) == set(b) for a, b in zip(doc["beats"], before["beats"])),
                 "layout swap added saved keys")
            rc, out = check("check", path)
            need(rc == 0, out)
        need(not reads[0]["timeline"][0]["flagged"] and "You changed this." in reads[0]["timeline"][0]["label"],
             "a looked-at line kept its flag, or the change is not marked")

    def flags_case():
        reason = "I wanted the graphic alone here. Stack keeps your face on top."

        def fixture(name):
            sr = videos / name
            reel_fixture(sr)
            plan = copy.deepcopy(PLAN)
            plan["beats"][0]["shows"] = "GRAPHIC ONLY: two cards"
            plan["beats"][2]["check"] = reason
            write_json(sr / "work/plan.json", plan)
            p = run(py + [str(SEED), "--reel-dir", str(sr), "--plan", str(sr / "work/plan.json")], env=env)
            need(p.returncode == 0, f"check fixture seed: {p.stdout} {p.stderr}")
            return sr, load(sr / "beat-map.state.json")

        for mode in ("look", "layout"):
            sr, before = fixture("explicit-check-" + mode)
            actions = open_focus() + [{"do": "read"}, {"do": "click", "sel": tile("b_003")}, {"do": "read"}]
            if mode == "look":
                actions += [{"do": "click", "sel": "#done"}, {"do": "read"}]
            else:
                actions += [{"do": "click", "sel": "#fix > summary"},
                            {"do": "click", "sel": '#focus .layout-choice[data-layout="split"]'},
                            {"do": "waitState", "state": "saved", "change": True}, {"do": "click", "sel": "#done"}, {"do": "read"}]
            actions += [{"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"}, {"do": "read"},
                        {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"}]
            reads = browse(url("beat-map", sr.name), actions)
            reviewed_profile = S["browsers"]
            need([t["beat"] for t in reads[0]["timeline"] if t["flagged"]] == ["b_003"] and
                 "1 line says Check" in reads[0]["intro"], "wrong initial flag")
            need(reads[1]["reason"] == "Please check: " + reason, f"explicit flag reason differs: {reads[1]['reason']}")
            need(all(not any(t["flagged"] for t in view["timeline"]) for view in reads[2:]), "flag did not clear or came back")
            for path in (sr / "beat-map.state.json", sr / "beat-map-selection.json"):
                saved = load(path)
                expected = copy.deepcopy(before)
                if mode == "layout":
                    expected["beats"][2]["layout"] = "split"
                expected["sent_at"] = saved["sent_at"]
                need(saved == expected and saved["proposed"]["b_003"]["check"] == reason, "review changed the saved check or unrelated data")
                rc, out = check("check", path)
                need(rc == 0, out)
            # A rebuilt layout proposal resets review in the same browser profile.
            changed = load(sr / "beat-map.state.json")
            changed["proposed"]["b_003"]["layout"] = "pip" if mode == "look" else "split"
            changed["beats"][2]["layout"] = changed["proposed"]["b_003"]["layout"]
            write_json(sr / "beat-map.state.json", changed)
            view = browse(url("beat-map", sr.name), open_focus() + [{"do": "read"}], profile=reviewed_profile)[0]
            need(view["timeline"][2]["flagged"], "rebuilt proposal did not reset review storage")

        sr, _ = focus_fixture("missing-layout", lambda d: d["beats"][2].update(layout="grid"))
        reads = browse(url("beat-map", sr.name), open_focus() + [{"do": "click", "sel": tile("b_003")}, {"do": "read"},
            {"do": "click", "sel": "#done"}, {"do": "read"}, {"do": "click", "sel": "#send"},
            {"do": "waitState", "state": "error"}, {"do": "read"}])
        need(reads[0]["reason"] == "Please check: This line has nothing picked yet. Pick a picture below." and
             reads[0]["timeline"][2]["name"] == "Nothing picked yet", f"missing choice not flagged: {reads[0]}")
        need(reads[1]["timeline"][2]["flagged"] and reads[2]["focus"] == "Line 3" and reads[2]["open"] and
             reads[2]["status"]["text"] == "Line 3 has nothing picked yet. Tap it and pick a picture.",
             "missing choice review or Send failed to reopen the line")
        need(not (sr / "beat-map-selection.json").exists(), "missing layout was sent")

    def scene_flags_case():
        title = "Callout"
        spec = {"id": "callout", "title": title, "kind": "overlay", "slots": [], "params": []}
        reason = "This line is too short."
        for name, catalog, reasons, suggestions, expected in (
                ("grey", [spec], {"callout": reason}, {}, "The Key words label card doesn't fit this line: " + reason),
                ("grey-no-stop", [spec], {"callout": reason[:-1]}, {}, "The Key words label card doesn't fit this line: " + reason),
                ("missing", [], {}, {}, "This line's graphic isn't available any more. Open Fix the words and pick another, or press Take the graphic off."),
                ("not-loaded", None, {"callout": reason}, {}, None),
                ("suggested", [spec], {"callout": reason}, {"callout": {"id": "callout", "slots": {}}}, None),
                ("no-reason", [spec], {"callout": "  "}, {}, "The Key words label card doesn't fit this line's words or length. Open Fix the words and pick another, or press Take the graphic off."),
                ("no-suggestions-file", [spec], {"callout": reason}, None, None),
                ("no-suggestions-beat", [spec], {"callout": reason}, "missing", None)):
            def prepare(d):
                d["beats"][2]["scene"] = {"id": "callout", "slots": {}}
                d["beats"][2]["layout"] = "pip"  # Scene facts are independent of the proposed layout.
            sr, _ = focus_fixture("scene-flag-" + name, prepare)
            if catalog is not None:
                write_json(sr / "scenes/catalog.json", catalog)
            write_json(sr / "scenes/why.json", {"b_003": reasons})
            if suggestions is not None:
                write_json(sr / "scenes/suggest.json", {} if suggestions == "missing" else {"b_003": suggestions})
            actions = open_focus() + [{"do": "click", "sel": tile("b_003")}, {"do": "read"}]
            if expected:
                actions += [{"do": "click", "sel": "#done"}, {"do": "read"},
                            {"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"}, {"do": "read"}]
            reads = browse(url("beat-map", sr.name), actions)
            need(reads[0]["timeline"][2]["flagged"] == bool(expected), f"wrong scene flag: {name}")
            need(reads[0]["reason"] == ("Please check: " + expected if expected else None), f"wrong scene reason: {name}")
            for view in reads[1:]:
                need(not any(t["flagged"] for t in view["timeline"]), f"looked-at scene flag returned: {name}")
            if expected:
                # Removing or changing the saved scene clears its hard-fact flag too.
                for action in ("remove", "change"):
                    steps = open_focus() + [{"do": "click", "sel": '#fix > summary'}, {"do": "click", "sel": '#fix .remove-scene'}]
                    if action == "change":
                        write_json(sr / "scenes/catalog.json", [spec])
                        write_json(sr / "scenes/suggest.json", {"b_003": {"callout": {"id": "callout", "slots": {}}}})
                        steps += [{"do": "click", "sel": '#fix .add-scene'},
                                  {"do": "click", "sel": '#fix .scene-choice[data-scene="callout"]'}]
                    # Restore the state between fresh profiles; neither action marks a beat looked at.
                    doc = load(sr / "beat-map.state.json")
                    doc["beats"][2]["scene"] = {"id": "callout" if catalog else "retired", "slots": {}}
                    write_json(sr / "beat-map.state.json", doc)
                    steps[2:2] = [{"do": "click", "sel": tile("b_003")}]
                    view = browse(url("beat-map", sr.name), steps + [
                        {"do": "waitState", "state": "saved", "change": True}, {"do": "read"}])[0]
                    need(not view["timeline"][2]["flagged"] and view["reason"] is None, f"{action} left a scene flag")

    def old_state_case():
        for name in ("base", "optional", "selection"):
            def prepare(d):
                for key in ("edit_style", "loops", "cta_reminder", "holds"):
                    d.pop(key, None)
                if name == "optional":
                    d.update(edit_style={"style": "layout-switch"}, loops=[], holds=[],
                             cta_reminder={"at_s": 1, "hold_s": .25, "gain": 0, "keyword": "NOTES"})
            sr, before = focus_fixture("old-" + name, prepare, selection_only=name == "selection")
            view = browse(url("beat-map", sr.name), open_focus() + [{"do": "read"},
                {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"}])[0]
            need(len(view["timeline"]) == 4 and not view["open"], f"old {name} failed to load")
            need(not any(t["flagged"] for t in view["timeline"]), f"old {name} acquired a flag")
            sent = load(sr / "beat-map-selection.json")
            need(set(sent) == set(before), f"old {name} acquired keys")
            before["sent_at"] = sent["sent_at"]
            need(sent == before, f"old {name} round-trip changed data")
            rc, out = check("check", sr / "beat-map-selection.json")
            need(rc == 0, out)

    def focus_layout_case():
        sr, _ = focus_fixture("focus-layout-proof")
        actions = open_focus()
        for width, height in ((1024, 768), (560, 800), (470, 800), (400, 800)):
            actions += [{"do": "viewport", "width": width, "height": height}, {"do": "read"}]
        reads = browse(url("beat-map", sr.name), actions, viewport={"width": 1024, "height": 768})
        desktop = reads[0]["focusLayout"]
        # A short scroll is at most 160px, measured above the fixed Send bar.
        need(desktop["pickerBottom"] <= desktop["usableHeight"] + 160,
             f"default Layout picker needs more than one short scroll: {desktop}")
        for view in reads:
            width, layout = view["narrow"]["width"], view["focusLayout"]
            sketch, meta, columns = layout["sketch"], layout["meta"], layout["columns"]
            need(abs(sketch["width"] - (120 if width >= 560 else 72)) < 1,
                 f"wrong focused sketch width at {width}: {sketch}")
            if width < 560:
                need(meta["left"] >= sketch["right"] and meta["top"] < sketch["bottom"] and
                     meta["bottom"] > sketch["top"], f"mobile time/chip is not beside sketch: {layout}")
                need(all(abs(r["left"] - columns["left"]) < 1 and abs(r["right"] - columns["right"]) < 1 and
                         r["top"] >= sketch["bottom"] for r in layout["rest"]),
                     f"mobile content must run full width below the sketch: {layout}")

    def word_marks_case(with_neighbours=False):
        w = 5

        def prepare(d):
            # Also test existing neighbour marks different from W's first mark.
            if with_neighbours:
                d["word_marks"] += [{"w": w - 1, "mark": "emph"}, {"w": w + 1, "mark": "cta"}]
            d["word_marks"].sort(key=lambda m: m["w"])

        sr, before = focus_fixture("word-marks-proof-" + str(with_neighbours).lower(), prepare)
        state_path, send_path = sr / "beat-map.state.json", sr / "beat-map-selection.json"
        original = before["word_marks"]
        word = f'#focus .word[data-w="{w}"]'
        beat = tile("b_002")
        actions = open_focus() + [{"do": "click", "sel": beat}]
        for mark in ("num", "key", "emph", "cta", None):
            actions += [{"do": "click", "sel": word}, {"do": "waitState", "state": "saved", "change": True},
                        {"do": "readJson", "path": str(state_path)}]
            if mark == "cta":
                actions += [{"do": "click", "sel": "#done"}, {"do": "click", "sel": beat},
                            {"do": "read"}, {"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"},
                            {"do": "click", "sel": beat}, {"do": "read"},
                            {"do": "readJson", "path": str(state_path)},
                            {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"},
                            {"do": "readJson", "path": str(send_path)}, {"do": "click", "sel": beat}]
        actions += [{"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"},
                    {"do": "readJson", "path": str(send_path)}]
        reads = browse(url("beat-map", sr.name), actions)
        snapshots = [view["json"] for view in reads if "json" in view]
        expected_marks = ("num", "key", "emph", "cta", "cta", "cta", None, None)
        need(len(snapshots) == len(expected_marks), "missing word-mark save snapshots")
        entry_bytes = lambda m: json.dumps(m, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        for doc, mark in zip(snapshots, expected_marks):
            marks = doc["word_marks"]
            indices = [m["w"] for m in marks]
            need(indices == sorted(set(indices)), f"word indices must be sorted and unique after {mark}: {marks}")
            own = [m for m in marks if m["w"] == w]
            need(own == ([{"w": w, "mark": mark}] if mark else []), f"wrong mark for W after {mark}: {own}")
            need([entry_bytes(m) for m in marks if m["w"] != w] == [entry_bytes(m) for m in original],
                 f"marking W changed another entry after {mark}: {marks}")
            for neighbour in (w - 1, w + 1):
                need([entry_bytes(m) for m in marks if m["w"] == neighbour] ==
                     [entry_bytes(m) for m in original if m["w"] == neighbour],
                     f"marking W changed neighbour {neighbour}")
            expected = sorted(original + ([{"w": w, "mark": mark}] if mark else []), key=lambda m: m["w"])
            need(marks == expected, f"word marks differ after {mark}")
            if mark is None:
                need(marks == original, "off did not restore the original list")
            # Validate each saved snapshot, including the marked and off Send snapshots.
            snapshot_path = scratch / "word-marks-snapshot.json"
            write_json(snapshot_path, doc)
            rc, out = check("check", snapshot_path, "--words", sr / "work/edit_map.cut.json")
            need(rc == 0, out)
        views = [view for view in reads if "marks" in view]
        need(len(views) == 2, "missing re-render/reload word-mark views")
        original_by_word = {str(m["w"]): m["mark"] for m in original}
        for view in views:
            need(view["focus"] == "Line 2" and view["marks"].get(str(w)) == "cta" and
                 all(view["marks"].get(str(n)) == original_by_word.get(str(n)) for n in (w - 1, w + 1)),
                 f"re-render or reload lost a word's own mark: {view['marks']}")
        need(load(state_path)["word_marks"] == load(send_path)["word_marks"] == original,
             "final saved and sent marks differ from the original")

    def overflow_case():
        sr, _ = focus_fixture("overflow-proof", lambda d: d["proposed"]["b_001"].update(shows="Long" * 400))
        actions = open_focus()
        for width, height in ((1024, 768), (470, 800), (400, 800)):
            actions += [{"do": "viewport", "width": width, "height": height}, {"do": "click", "sel": tile("b_001")},
                        {"do": "read"}, {"do": "click", "sel": "#more > summary"}, {"do": "read"},
                        {"do": "click", "sel": "#more > summary"}, {"do": "click", "sel": "#done"}]
        reads = browse(url("beat-map", sr.name), actions)
        need(all(v["narrow"]["pageFits"] for v in reads), f"sideways page scroll: {reads}")
        need(all(v["narrow"]["notesVisible"] for v in reads[1::2]), "open More hides notes")
        need(all(not v["moreOpen"] for v in reads[::2]) and all(v["moreOpen"] for v in reads[1::2]), "More state differs")

    def keyboard_case():
        sr, _ = focus_fixture("keyboard-proof")
        focused = ("[document.querySelector('#sheet').open, document.activeElement.id || document.activeElement.dataset.beat "
                   "|| document.activeElement.textContent]")
        reached = """(async () => 0)()"""
        tabs = [a for _ in range(14) for a in ({"do": "key", "key": "Tab"}, {"do": "eval", "js":
                "(e => e.id || e.dataset.layout || (e.matches('summary') ? e.parentElement.id : e.textContent))(document.activeElement)"})]
        reads = browse(url("beat-map", sr.name), open_focus() + [
            {"do": "key", "sel": tile("b_002"), "key": "Enter"}, {"do": "eval", "js": focused}, *tabs,
            {"do": "key", "key": "Escape"}, {"do": "waitFn", "js": "!document.querySelector('#sheet').open"},
            {"do": "eval", "js": focused},
            {"do": "key", "key": "Enter"}, {"do": "key", "sel": "#fix > summary", "key": "Enter"},
            {"do": "key", "sel": '#focus .layout-choice[data-layout="split"]', "key": "Enter"},
            {"do": "waitState", "state": "saved", "change": True}, {"do": "read"}])
        need(reads[0] == [True, "focus-h"], f"Enter on a tile did not open its panel: {reads[0]}")
        order = reads[1:15]
        for stop in ("close", "just-me", "own-clip", "fix", "more", "done"):
            need(stop in order, f"Tab never reaches {stop}: {order}")
        need(reads[15] == [False, "b_002"], f"Escape must close and return to the tile: {reads[15]}")
        need(reads[16]["rows"][0]["layout"] == "split", f"keyboard did not pick: {reads[16]['rows']}")
        need(load(sr / "beat-map.state.json")["beats"][1]["layout"] == "split", "keyboard layout did not save")

    def review_navigation_case():
        sr, before = focus_fixture("review-navigation")
        def visit(beat, *steps):
            return [{"do": "click", "sel": tile(beat)}, *steps, {"do": "read"}, {"do": "click", "sel": "#done"}]
        actions = open_focus() + visit("b_001") + visit("b_002", {"do": "click", "sel": "#more > summary"}) + visit("b_001")
        actions += visit("b_003") + visit("b_005") + [{"do": "read"}, {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"}]
        reads = browse(url("beat-map", sr.name), actions)
        need(not reads[0]["moreOpen"] and reads[1]["moreOpen"] and reads[2]["moreOpen"], "More did not remember this visit's state")
        need("Check" not in reads[-1]["intro"] and not reads[-1]["open"], "review completion differs")
        sent = load(sr / "beat-map-selection.json")
        before["sent_at"] = sent["sent_at"]
        need(sent == before, "review-only navigation changed saved data")

    def pending_values_case():
        for kind, bad_text, fixed_text, message, reason in (
                ("value", "unfinished", "3", "Line 2: the number shown isn't a number yet. Fix the box marked in red first.",
                 "The number shown isn't a number yet."),
                ("broll-start", "-1", "0", "Line 2: your clip needs a start time of zero seconds or more.",
                 "Your clip's start time isn't valid.")):
            sr, before = focus_fixture("pending-" + kind, lambda d: d["beats"][1].update(value=1))
            if kind == "broll-start":
                # Supply a clip so the real B-roll controls can be exercised in this fixture.
                write_json(sr / "broll/clips.json", {"clips": [{"ledger_id": "f01", "src": "broll/clip.mp4",
                    "name": "clip.mp4", "frames": 900, "origin": "own"}]})
                before["beats"][1]["broll"] = {"ledger_id": "f01", "src": "broll/clip.mp4", "in": 0,
                    "out": before["beats"][1]["end_f"] - before["beats"][1]["start_f"], "fit": "cover"}
                write_json(sr / "beat-map.state.json", before)
            box = '#focus input[name=' + kind + ']'
            line2 = [{"do": "click", "sel": tile("b_002")}] + ([{"do": "click", "sel": "#fix > summary"}] if kind == "value" else [])
            done = {"do": "click", "sel": "#done"}
            actions = open_focus() + [*line2,
                {"do": "type", "sel": box, "text": bad_text},
                {"do": "waitState", "state": "error", "change": True}, {"do": "read"},
                *([{"do": "waitFn", "js": "fetch('/videos/' + new URLSearchParams(location.search).get('reel') + '/beat-map.state.json',"
                   " {cache: 'no-store'}).then(r => r.json()).then(s => s.beats[1].value === null)"}] if kind == "value" else []),   # the emptied box has landed
                {"do": "readJson", "path": str(sr / "beat-map.state.json")}, done,
                {"do": "type", "sel": "#needs", "text": "Keep this valid edit."},
                {"do": "waitState", "state": "error", "change": True}, {"do": "read"},
                {"do": "readJson", "path": str(sr / "beat-map.state.json")},
                # Looking at the line and pressing Done must not clear a pending hard error.
                {"do": "click", "sel": tile("b_002")}, done, {"do": "read"},
                {"do": "click", "sel": "#send"}, {"do": "wait", "sel": box}, {"do": "waitState", "state": "error"}, {"do": "read"},
                {"do": "readExists", "path": str(sr / "beat-map-selection.json")},
                {"do": "type", "sel": box, "text": fixed_text},
                {"do": "waitState", "state": "saved", "change": True}, {"do": "read"},
                done, {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"}]
            reads = browse(url("beat-map", sr.name), actions)
            pending_message = ("Line 2's number isn't a number yet. It isn't saved." if kind == "value" else
                               "Line 2's clip needs a start time of zero seconds or more. It isn't saved.")
            for view in (reads[0], reads[2], reads[4]):
                need(view["status"] == {"state": "error", "text": pending_message},
                     f"pending {kind} claimed saved: {view['status']}")
            if kind == "value":
                before["beats"][1]["value"] = None   # emptying the box, on the way to typing, saves "no number"
            need(reads[1]["json"] == before, f"pending {kind} text changed the saved document")
            before["needs"] = "Keep this valid edit."
            need(reads[3]["json"] == before, "valid edit did not save while bad value was pending")
            need(not reads[4]["open"] and reads[4]["timeline"][1]["flagged"],
                 "pending error disappeared after Done")
            view = reads[5]
            row = view["rows"][0]
            need(view["status"] == {"state": "error", "text": message} and view["focus"] == "Line 2" and
                 view["fixOpen"] and view["reason"] == "Please check: " + reason,
                 f"Send did not reopen the pending {kind} error: {view}")
            prefix = "value" if kind == "value" else "broll"
            need(row["value" if kind == "value" else "brollStart"] == bad_text and
                 row[prefix + "Invalid"] == "true" and row[prefix + "Error"], "pending text/error was not restored")
            need(not reads[6]["exists"], "Send accepted a pending bad value")
            fixed = reads[7]
            need(fixed["status"] == {"state": "saved", "text": "All changes saved."}, "fixed value did not restore saved status")
            need(not fixed["timeline"][1]["flagged"] and fixed["reason"] is None, "fixed value stayed flagged")
            sent = load(sr / "beat-map-selection.json")
            expected = copy.deepcopy(before)
            if kind == "value":
                expected["beats"][1]["value"] = 3
            expected["sent_at"] = sent["sent_at"]
            need(sent == expected, "fixing a pending value changed unrelated saved data")
            rc, out = check("check", sr / "beat-map-selection.json")
            need(rc == 0, out)

    def empty_beats_case():
        def prepare(d):
            d.update(beats=[], proposed={}, word_marks=[], notes={})
        sr, before = focus_fixture("empty-beats", prepare)
        rc, out = check("check", sr / "beat-map.state.json")
        need(rc == 0, out)
        reads = browse(url("beat-map", sr.name), open_focus() + [{"do": "read"},
            {"do": "type", "sel": "#needs", "text": "Please build my beat map."},
            {"do": "waitState", "state": "saved", "change": True}, {"do": "read"},
            {"do": "select", "sel": "#edit-style", "value": "layout-switch"},
            {"do": "waitState", "state": "saved", "change": True}, {"do": "read"}])
        need(reads[0]["timeline"] == [] and reads[0]["rows"] == [], "empty beat map drew tiles")
        need(all(v["status"]["text"] == "All changes saved." for v in reads[1:]), "empty beat edits did not save")
        before.update(needs="Please build my beat map.", edit_style={"style": "layout-switch"})
        need(load(sr / "beat-map.state.json") == before, "empty beat edits changed unrelated data")

    def strong_beats_accessibility_case():
        sr, before = focus_fixture("strong-beats-accessibility")
        write_json(sr / "sound/placement.json", {"bed": {"beat": {"big_hits_s": [.5, 1.25]}}})
        reads = browse(url("beat-map", sr.name), open_focus() + [{"do": "read"}])
        view = reads[0]
        need(len(view["strongBeats"]) == 2, "strong beat marks missing")
        for mark in view["strongBeats"]:
            need(mark["role"] is None and mark["hidden"] == "true" and
                 mark["title"] == "big music hit: a good spot for a zoom or a new look" and
                 mark["label"] == f'{float(mark["time"]):.2f} s: ' + mark["title"] and
                 f' Big music hit at {float(mark["time"]):.2f} seconds.' in mark["owner"],
                 f"strong beat accessibility differs: {mark}")

    def privacy_fixture(name):
        sr, before = focus_fixture("privacy-" + name)
        clip = privacy_clip_fixture(sr)
        write_json(sr / "broll/clips.json", {"fps": FPS, "clips": [clip]})
        # An unknown clip's saved masks must survive every edit and Send untouched.
        before["broll_masks"] = {"f99": [{"x": .2, "y": .3, "w": .4, "h": .1, "kind": "blur"}]}
        write_json(sr / "beat-map.state.json", before)
        return sr, before

    def privacy_open():
        return open_focus() + [{"do": "click", "sel": tile("b_001")}, {"do": "click", "sel": "#own-clip"},
            {"do": "click", "sel": "input[name=broll-0][value=f01]"},
            {"do": "read"}, {"do": "click", "sel": "#hide-private-0"},
            {"do": "waitFn", "js": "document.querySelector('#mask-video').videoWidth === 320"}]

    def privacy_send():
        return [{"do": "click", "sel": "#mask-done"}, {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"},
                {"do": "waitState", "state": "sent"}]

    def privacy_draw_case(mutant=False):
        sr, before = privacy_fixture("draw-mutant" if mutant else "draw")
        actions = privacy_open() + [
            {"do": "drag", "sel": "#mask-overlay", "from": [.1, .2], "to": [.6, .5]},
            {"do": "click", "sel": "#mask-kind-0-fill"},
            {"do": "click", "sel": "#mask-whole-0"},
            {"do": "set", "sel": "#mask-from-0", "value": ".5"},
            {"do": "set", "sel": "#mask-to-0", "value": "2"},
            {"do": "eval", "js": "document.querySelector('#mask-video').currentTime=1; 0"},
            {"do": "waitFn", "js": "!document.querySelector('#mask-overlay .mask-box').hidden"},
            {"do": "read"},
            {"do": "eval", "js": "document.querySelector('#mask-video').currentTime=3; 0"},
            {"do": "waitFn", "js": "document.querySelector('#mask-overlay .mask-box').hidden"},
            {"do": "read"}] + privacy_send()
        board = ws / "editor/beat-map/index.html"
        original = board.read_bytes()
        if mutant:
            anchor = "body: JSON.stringify(doc)"
            text = original.decode("utf-8")
            need(text.count(anchor) == 1, "privacy Send mutant anchor differs")
            board.write_bytes(text.replace(anchor,
                'body: JSON.stringify(Object.fromEntries(Object.entries(doc).filter(([k]) => k !== "broll_masks")))').encode("utf-8"))
        try:
            reads = browse(url("beat-map", sr.name), actions, viewport={"width": 400, "height": 800})
            need(reads[0]["privacy"]["reminder"], "privacy reminder missing before drawing")
            view = reads[2]  # eval(1) is read 1, then the visible-box snapshot
            need(view["narrow"]["pageFits"] and view["privacy"]["panelFits"], "privacy panel overflows at 400 px")
            need(not view["privacy"]["reminder"] and view["privacy"]["visible"] == 1,
                 "privacy reminder or timed preview differs")
            picture = view["privacy"]["picture"]
            need(abs(picture["width"] / picture["height"] - 320/180) < .01,
                 f"overlay includes letterboxing: {picture}")
            need(reads[4]["privacy"]["visible"] == 0, "range preview did not hide after To")
            sent = load(sr / "beat-map-selection.json")
            if mutant:
                try:
                    assert_privacy_send(sent)
                except Fail as e:
                    need(str(e) == "Send lost the hidden box", f"wrong privacy mutant rejection: {e}")
                else:
                    raise Fail("privacy Send mutant survived")
            else:
                assert_privacy_send(sent)
                need(sent["broll_masks"]["f99"] == before["broll_masks"]["f99"], "unknown clip masks changed")
                rc, output = check("check", sr / "beat-map-selection.json")
                need(rc == 0, f"privacy Send fails beat_schema: {output}")
        finally:
            if mutant:
                board.write_bytes(original)

    def privacy_pictures_case():
        sr, doc = storyboard_fixture("privacy-pictures")
        box = {"x": 0, "y": 0, "w": 1, "h": 1, "kind": "blur"}
        clip = {"src": "broll/ingested/privacy-test.mp4", "in": 0, "out": 60, "fit": "cover", "ledger_id": "f01"}
        picks = load(sr / "work/auto-pick.json")
        line = doc["beats"][0]
        line["broll"] = clip
        picks["beats"][0]["pick"]["broll"] = clip
        doc["proposed"][line["id"]]["pick"]["broll"] = clip
        preview = picks["beats"][0]["pick"]["preview"]
        write_json(sr / "work/auto-pick.json", picks)
        write_json(sr / "beat-map.state.json", dict(doc, broll_masks={"f01": [box]}))
        src = f"document.querySelector('{tile(line['id'])} .pic img')?.getAttribute('src') || ''"
        # The middle of the board's own still: black where the area is hidden.
        dot = f"""(() => {{ const i = document.querySelector('{tile(line['id'])} .pic img');
            const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
            const d = c.getContext('2d'); d.drawImage(i, 0, 0);
            return Math.max(...d.getImageData(c.width / 2, c.height / 2, 1, 1).data.slice(0, 3)); }})()"""
        ready = {"do": "waitFn", "js": f"({src}).startsWith('data:image/jpeg')"}
        reads = browse(url("beat-map", sr.name), open_focus() + [ready, {"do": "eval", "js": src},
            {"do": "eval", "js": dot}, {"do": "click", "sel": tile(line["id"])},   # its clips are open already
            {"do": "eval", "js": "document.querySelectorAll('.clip .pic .hid').length"}])
        need(preview not in reads[0], f"a picture drawn before the area was hidden is still shown: {reads[0]}")
        need(reads[1] < 24, f"the board's own still shows the hidden area: {reads[1]}")
        need(reads[2] == 1, f"the clip's small picture shows the hidden area: {reads[2]}")
        picks["beats"][0]["pick"]["hidden"] = {"f01": [box]}   # drawn again since
        write_json(sr / "work/auto-pick.json", picks)
        reads = browse(url("beat-map", sr.name), open_focus() + [{"do": "eval", "js": src}])
        need(preview in reads[0], f"a picture drawn with the area hidden is not used: {reads[0]}")

    def privacy_keyboard_case():
        sr, before = privacy_fixture("keyboard")
        reads = browse(url("beat-map", sr.name), privacy_open() + [
            {"do": "key", "sel": "#mask-add", "key": "Enter"},
            {"do": "click", "sel": "#mask-position-0 > summary"}] + [
            {"do": "set", "sel": "#mask-" + key + "-0", "value": str(value)}
            for key, value in (("x", 12), ("y", 34), ("w", 56), ("h", 10))] + [
            {"do": "waitState", "state": "saved", "change": True},
            {"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"},
            {"do": "click", "sel": tile("b_001")}, {"do": "click", "sel": "#hide-private-0"}, {"do": "read"}])
        view = reads[-1]["privacy"]
        need(view["boxes"][0]["position"] == [12, 34, 56, 10] and view["boxes"][0]["whole"],
             f"keyboard box was not restored: {view}")
        need(view["status"] == "1 area hidden", f"restored area status differs: {view}")
        sent_path = sr / "beat-map-selection.json"
        shared = browse(url("beat-map", sr.name), open_focus() + [
            {"do": "click", "sel": tile("b_002")}, {"do": "click", "sel": "#own-clip"},
            {"do": "click", "sel": "input[name=broll-1][value=f01]"},
            {"do": "click", "sel": "#hide-private-1"}, {"do": "read"},
            {"do": "key", "sel": "#mask-add", "key": "Enter"}, {"do": "read"},
            {"do": "click", "sel": "#mask-delete-1"}, {"do": "click", "sel": "#mask-done"}, {"do": "click", "sel": "#done"},
            {"do": "click", "sel": tile("b_001")}, {"do": "read"},
            {"do": "click", "sel": "#hide-private-0"}, {"do": "click", "sel": "#mask-delete-0"}]
            + [{"do": "read"}] + privacy_send())   # the reminder is for before Send; after it, it goes
        need(shared[0]["privacy"]["boxes"][0]["position"] == [12, 34, 56, 10],
             "another beat did not edit the same clip's box")
        need(shared[1]["privacy"]["status"] == "2 areas hidden" and
             shared[2]["privacy"]["status"] == "1 area hidden", "shared clip status did not update on both beats")
        need(shared[3]["privacy"]["reminder"], "deleting the last placed box did not restore the reminder")
        sent = load(sent_path)
        need("f01" not in sent["broll_masks"], "Delete kept the empty clip key")
        need(sent["broll_masks"]["f99"] == before["broll_masks"]["f99"], "Delete dropped unknown clip masks")

    def privacy_bad_range_case():
        sr, _ = privacy_fixture("bad-range")
        reads = browse(url("beat-map", sr.name), privacy_open() + [
            {"do": "key", "sel": "#mask-add", "key": "Enter"},
            {"do": "click", "sel": "#mask-whole-0"},
            {"do": "set", "sel": "#mask-from-0", "value": "2"},
            {"do": "set", "sel": "#mask-to-0", "value": "1"}, {"do": "read"},
            {"do": "click", "sel": "#mask-done"}, {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"},
            {"do": "wait", "sel": "#hide-private-0"}, {"do": "waitState", "state": "error"},
            {"do": "readExists", "path": str(sr / "beat-map-selection.json")},
            {"do": "click", "sel": "#hide-private-0"},
            {"do": "set", "sel": "#mask-to-0", "value": "5"}, {"do": "read"},
            {"do": "set", "sel": "#mask-to-0", "value": "3"}, {"do": "read"}] + privacy_send())
        need(reads[1]["privacy"]["boxes"][0]["error"], "bad range has no inline error")
        need(not reads[2]["exists"], "bad range was sent")
        need(reads[3]["privacy"]["boxes"][0]["error"], "range beyond clip length was accepted")
        need(not reads[4]["privacy"]["boxes"][0]["error"], "fixing range kept the error")
        need(load(sr / "beat-map-selection.json")["broll_masks"]["f01"][0]["to"] == 3,
             "fixed range was not sent")

    # ---- council 1: the board never loses a mark or a pick, and never sends what the render refuses ----------
    def drop_back_case():
        sr, doc, ids = plain("drop-back")
        seeded = json.loads(S["seeded"])
        card = next(b for b in seeded["beats"] if b["id"] == "b_004")
        card["scene"] = {"id": "callout", "slots": {"text": "cut"}, "params": {}}
        doc["beats"].insert(3, card)
        doc["proposed"]["b_004"] = seeded["proposed"]["b_004"]
        doc["beats"][0].update(scene={"id": "callout", "slots": {"text": "wins"}, "params": {}}, cover_face=True)
        write_json(sr / "beat-map.state.json", doc)
        a, c, d = ids[0], ids[2], ids[3]
        saved = {"do": "waitState", "state": "saved", "change": True}
        # Drop, reload, then Keep: all of it comes back, not only the graphic.
        reads = browse(url("beat-map", sr.name), open_focus() + [mark(a, "drop"), mark(c, "drop"), mark(d, "drop"), saved,
            {"do": "readJson", "path": str(sr / "beat-map.state.json")},
            {"do": "goto"}, {"do": "wait", "sel": "#send:not([disabled])"},
            mark(a, "keep"), mark(c, "keep"), mark(d, "keep"), saved])
        mid = {x["id"]: x for x in reads[0]["json"]["beats"]}
        need(mid[a]["scene"] is None and mid["b_004"]["scene"] is None, "Drop left something on the line")
        state = load(sr / "beat-map.state.json")
        now = {x["id"]: x for x in state["beats"]}
        need(now[a]["scene"] == doc["beats"][0]["scene"] and now[a].get("cover_face") is True,
             f"taking Drop back lost the whole-screen tick or the graphic: {now[a]}")
        need(now["b_004"]["scene"] == card["scene"], f"the card on top did not come back: {now['b_004']}")
        need(state["edit_style"]["moves"].get("push", {}).get("segments") == [1],
             f"the zoom did not come back: {state['edit_style']}")

    def you_rules_case():
        sr, doc, ids = plain("you-rules")
        a, b, c, d = ids[:4]
        clip = lambda x: {"src": "broll/ingested/privacy-test.mp4", "in": 0, "out": x["end_f"] - x["start_f"],
                          "fit": "cover", "ledger_id": "f01"}
        doc["beats"][0].update(scene={"id": "glow-word", "slots": {"word": "wins"}, "params": {}}, you="front")
        doc["beats"][2].update(broll=clip(doc["beats"][2]), you="front")
        doc["beats"][1].update(scene={"id": "glow-word", "slots": {"word": "reel"}, "params": {}}, you="front")
        # A full screen that doesn't go behind you: only the render knew this one. Any change on the board clears it.
        doc["beats"][3].update(scene={"id": "phone-demo", "slots": {"word": "follow"}, "params": {}}, you="front")
        write_json(sr / "beat-map.state.json", doc)
        sys.path[:0] = [str(CANVAS), str(PLUGIN / "scripts")]
        import beat_schema, scene_fill   # the graphics the board knows about, as the real map build writes them
        scene_fill.write_catalog(sr, doc["beats"], beat_schema.load_words(sr / beat_schema.DEFAULT_WORDS), FPS)
        reads = browse(url("beat-map", sr.name), open_focus() + [
            {"do": "click", "sel": tile(a)}, {"do": "click", "sel": '.layout-choice[data-layout="split"]'},
            {"do": "click", "sel": "#done"},
            {"do": "click", "sel": tile(b)}, {"do": "click", "sel": "#focus .remove-scene"}, {"do": "click", "sel": "#done"},
            {"do": "click", "sel": tile(c)},
            {"do": "eval", "js": "[...document.querySelector('#focus select[name=transition]').options].map(o => o.value)"},
            {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"}])
        need(not {"fade", "push", "wipe", "shader"} & set(reads[0]),
             f"a way in that would move the picture from under them is offered: {reads[0]}")
        sent = load(sr / "beat-map-selection.json")
        beats = {x["id"]: x for x in sent["beats"]}
        need("you" not in beats[a] and "you" not in beats[b], f"a place the video can't be made with: {beats}")
        need(beats[c].get("you") == "front", f"a good one was taken away: {beats[c]}")
        need("you" not in beats[d], f"a graphic in front that fills the screen kept you behind it: {beats[d]}")
        rc, out = check("check", sr / "beat-map-selection.json")
        need(rc == 0, out)
        import compose
        bad = [compose.you_problem(x, compose.scene_spec(x["scene"]["id"], sr), sr)
               for x in sent["beats"] if x.get("you") and x.get("scene")]
        need(not any(bad), f"the render would refuse what was sent: {bad}")

    def retired_and_swapped_case():
        sr, doc, ids = plain("retired")
        clips = load(sr / "broll/clips.json")
        clips["clips"].append(dict(clips["clips"][0], ledger_id="f02", src="broll/ingested/ai-old.mp4",
                                   name="ai-old.png", origin="ai", still=True, retired=True))
        write_json(sr / "broll/clips.json", clips)
        picks = load(sr / "work/auto-pick.json")
        row = picks["beats"][0]
        row["alts"] = [dict(row["pick"], option="idea-old", name="A picture", kind="footage", broll={
            "src": "broll/ingested/ai-old.mp4", "in": 0, "out": 30, "fit": "cover", "ledger_id": "f02"})] + row["alts"]
        write_json(sr / "work/auto-pick.json", picks)
        beat = doc["beats"][1]
        beat.update(broll={"src": "broll/ingested/privacy-test.mp4", "in": 0, "out": beat["end_f"] - beat["start_f"],
                           "fit": "cover", "ledger_id": "f01", "focus": "top"}, you="front")
        doc["notes"] = {ids[2]: "[keep=my_look]"}
        beat["scene"] = {"id": "glow-word", "slots": {"word": "reel"}, "params": {"back": "place"}}   # its own backdrop
        write_json(sr / "beat-map.state.json", doc)
        sys.path[:0] = [str(CANVAS), str(PLUGIN / "scripts")]
        import beat_schema, scene_fill
        scene_fill.write_catalog(sr, doc["beats"], beat_schema.load_words(sr / beat_schema.DEFAULT_WORDS), FPS)
        reads = browse(url("beat-map", sr.name), open_focus() + [{"do": "eval", "js": PRESSED},
            {"do": "click", "sel": tile(ids[0])},
            {"do": "eval", "js": "[...document.querySelectorAll('#others .choice')].map(e => e.dataset.option)"},
            {"do": "click", "sel": "#done"}, {"do": "click", "sel": tile(ids[1])},
            {"do": "set", "sel": "#broll-start-1", "value": "0.5"},
            {"do": "waitState", "state": "saved", "change": True},
            {"do": "readJson", "path": str(sr / "beat-map.state.json")},
            {"do": "click", "sel": '#focus input[name="broll-1"][value=""]'},
            {"do": "waitState", "state": "saved", "change": True}])
        need(reads[0] == [f"{ids[2]}:keep"], f"a kept look with an underscore in its name: {reads[0]}")
        need(reads[1] and "idea-old" not in reads[1], f"a retired picture is still offered: {reads[1]}")
        got = reads[2]["json"]["beats"][1]["broll"]
        need(got["in"] == 15 and got.get("focus") == "top", f"starting the clip later lost where the subject sits: {got}")
        bare = load(sr / "beat-map.state.json")["beats"][1]
        need(bare["broll"] is None and bare["scene"] == beat["scene"] and bare.get("you") == "front",
             f"No clip took away a graphic that has its own backdrop: {bare}")

    def stale_page_case():
        sr, doc, ids = plain("stale-page")
        a, b, c = ids[0], ids[1], ids[2]
        picks = load(sr / "work/auto-pick.json")
        redrawn, again = copy.deepcopy(doc), copy.deepcopy(picks)
        redrawn["beats"][1]["scene"] = {"id": "callout", "slots": {"text": "next"}, "params": {}}
        redrawn["notes"] = {a: "[keep]"}
        again["beats"][1].update(new=True, mark="change", pick=dict(again["beats"][1]["pick"],
                                                                     scene=redrawn["beats"][1]["scene"]))
        noted = copy.deepcopy(picks)
        noted["beats"][0]["mark"] = "keep"   # a run that drew nothing again still rewrites the picks file
        quiet = {"do": "waitState", "state": "saved", "change": True}
        reads = browse(url("beat-map", sr.name), open_focus() + [
            {"do": "writeJson", "path": str(sr / "work/auto-pick.json"), "json": noted},
            mark(b, "keep"), quiet, mark(b, "keep"), quiet,
            {"do": "writeJson", "path": str(sr / "beat-map.state.json"), "json": redrawn},
            {"do": "writeJson", "path": str(sr / "work/auto-pick.json"), "json": again},
            mark(c, "change"), {"do": "type", "sel": f"#why-{c}", "text": "warmer"},
            {"do": "waitState", "state": "error"}, {"do": "click", "sel": "#send"},
            {"do": "eval", "js": "new Promise(r => setTimeout(() => r(document.querySelector('#status').textContent), 800))"},
            {"do": "readExists", "path": str(sr / "beat-map-selection.json")}])
        state = load(sr / "beat-map.state.json")
        need(state["beats"][1]["scene"] == redrawn["beats"][1]["scene"],
             f"a page left open put the old pick back over the redraw: {state['beats'][1]}")
        need(state["notes"] == {a: "[keep]", c: "[change] warmer"}, f"the marks made meanwhile: {state['notes']}")
        need("reload" in reads[0].lower() and not reads[1]["exists"], f"an old page was sent: {reads}")

    def left_page_case():
        sr, doc, ids = plain("left-page")
        a, b, c = ids[0], ids[1], ids[2]
        redrawn = copy.deepcopy(doc)
        redrawn["beats"][1]["scene"] = {"id": "callout", "slots": {"text": "next"}, "params": {}}
        # Claude redraws line 2; one click on the old page, and the page is left well inside its save delay
        browse(url("beat-map", sr.name), open_focus() + [
            {"do": "writeJson", "path": str(sr / "beat-map.state.json"), "json": redrawn},
            mark(c, "drop"), {"do": "eval", "js": "location.href = 'about:blank', 0"}], profile="left-page")
        time.sleep(1)
        need(load(sr / "beat-map.state.json")["beats"][1]["scene"] == redrawn["beats"][1]["scene"],
             "leaving the page wrote the old lines back over the redraw")
        reads = browse(url("beat-map", sr.name), open_focus() + [
            {"do": "eval", "js": "new Promise(r => setTimeout(() => r(document.querySelector('#status').textContent), 1200))"}],
            profile="left-page")
        state = load(sr / "beat-map.state.json")
        need(state["beats"][1]["scene"] == redrawn["beats"][1]["scene"], f"the redraw is gone: {state['beats'][1]}")
        need(state.get("notes", {}).get(c) == "[drop]", f"the last click is gone: {state.get('notes')}; page said {reads}")

    def moved_cut_case():
        seen = [{"do": "eval", "js": "[document.querySelector('#stale').checkVisibility(), "
                                     "document.querySelector('#stale').textContent]"}]
        for legacy in (False, True):
            sr, doc = focus_fixture(f"moved-{legacy}", (lambda d: d.pop("cut", None)) if legacy else None)
            need(legacy or "cut" in doc, "the map does not say which cut it was made on")
            fine = browse(url("beat-map", sr.name), open_focus() + seen + [{"do": "click", "sel": "#send"},
                {"do": "waitState", "state": "sent"}])[0]
            need(not fine[0], f"a board on its own cut is called changed: {fine}")
            (sr / "beat-map-selection.json").rename(sr / "sent-before-the-recut.json")
            # The pause moves from before line 2 to after it: same words, order and length.
            heard = load(sr / "work/edit_map.cut.json")
            for w in heard["words"][4:8]:
                w.update(start=round(w["start"] - 0.4, 3), end=round(w["end"] - 0.4, 3))
            write_json(sr / "work/edit_map.cut.json", heard)
            cuts = load(sr / "work/cuts.json")
            cuts["segments"][0].update(src_in_f=12, src_out_f=132)
            write_json(sr / "work/cuts.json", cuts)
            stale = browse(url("beat-map", sr.name), open_focus() + seen + [{"do": "click", "sel": "#send"},
                {"do": "waitState", "state": "error"}, {"do": "readExists", "path": str(sr / "beat-map-selection.json")}])
            need(stale[0][0] and not stale[1]["exists"],
                 f"{'an older' if legacy else 'a'} map was sent over a new cut: {stale}")
            (sr / "sent-before-the-recut.json").rename(sr / "beat-map-selection.json")   # they had sent it before
            panel = browse(url("beat-map", sr.name), open_focus() + [{"do": "eval", "js":
                "[document.querySelector('#sent-panel').checkVisibility(), document.querySelector('#status').dataset.state]"}])
            need(panel[0] == [False, "error"], f"'Sent, type go' over the board's own cut warning: {panel}")

    # ---- council 2: only what was changed on the page joins a newer draft, and never more than is true -----------
    PAUSE = {"do": "eval", "js": "new Promise(r => setTimeout(r, 900))"}
    STATUS = {"do": "eval", "js": "document.querySelector('#status').textContent"}
    SHOTS = os.environ.get("EDITOR_SE_TEST_SHOTS")
    shot = lambda name: [{"do": "screenshot", "path": str(Path(SHOTS) / name)}] if SHOTS else []  # noqa: E731

    def sent_page_case():
        sr, doc, ids = plain("sent-page")
        b, c = ids[1], ids[2]
        redrawn = copy.deepcopy(doc)
        redrawn["beats"][1]["scene"] = {"id": "callout", "slots": {"text": "next"}, "params": {}}
        # Send before the draft's own save has run, then Claude's redraw, then another click on the same page.
        reads = browse(url("beat-map", sr.name), open_focus() + [
            mark(b, "change"), {"do": "type", "sel": f"#why-{b}", "text": "make it a sign"},
            {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "sent"},
            {"do": "writeJson", "path": str(sr / "beat-map.state.json"), "json": redrawn},
            mark(c, "keep"), {"do": "waitState", "state": "error"}, PAUSE, STATUS])
        state = load(sr / "beat-map.state.json")
        need(state["beats"][1]["scene"] == redrawn["beats"][1]["scene"] and state["notes"] == {c: "[keep]"},
             f"the sent Change came back over the redraw: {state['notes']} {state['beats'][1]['scene']}")
        need("Your changes are saved" in reads[-1], reads[-1])

    def rebuilt_page_case():
        sr, doc, ids = plain("rebuilt-page")
        a, b, c, d = ids[:4]
        new = copy.deepcopy(doc)   # line 1 is gone, the rest move up a number and start earlier
        new["beats"] = new["beats"][1:]
        for i, beat in enumerate(new["beats"], 1):
            beat.update(id=f"b_00{i}", start_f=beat["start_f"] - 20, end_f=beat["end_f"] - 25)
        new["proposed"] = {f"b_00{i}": doc["proposed"][x] for i, x in enumerate((b, c, d), 1)}
        new["word_marks"], new["notes"] = [], {}
        new["cut"] = {"speed": 1.0, "segments": [[1, 30, 270]]}
        reads = browse(url("beat-map", sr.name), open_focus() + [
            {"do": "writeJson", "path": str(sr / "beat-map.state.json"), "json": new},
            mark(c, "keep"), {"do": "waitState", "state": "error"}, PAUSE, STATUS,
            mark(a, "change"), {"do": "type", "sel": f"#why-{a}", "text": "warmer"}, PAUSE,
            mark(d, "change"), {"do": "type", "sel": f"#why-{d}", "text": "a stamp"}, PAUSE, STATUS,
            *shot("rebuilt-page.png")])
        said = [r for r in reads if isinstance(r, str)]   # the pauses read nothing
        state = load(sr / "beat-map.state.json")
        need([(x["id"], x["start_f"], x["end_f"], x["speech_anchor"]) for x in state["beats"]] ==
             [(x["id"], x["start_f"], x["end_f"], x["speech_anchor"]) for x in new["beats"]],
             f"old timing, words or numbers were written into the new cut: {state['beats']}")
        need(state["notes"] == {"b_002": "[keep]", "b_003": "[change] a stamp"} and state["cut"] == new["cut"],
             f"the marks did not follow their words: {state['notes']}")
        need("Your changes are saved" in said[0], said[0])
        need("Not saved" in said[1] and "line 1" in said[1] and "Three big wins" in said[1]
             and "Your changes are saved" not in said[1], said[1])

    def drop_renumbered_case():
        sr, doc, ids = plain("drop-renumbered")
        a = ids[0]
        first = doc["beats"][0]
        first.update(scene={"id": "callout", "slots": {"text": "wins"}, "params": {}}, cover_face=True,
                     broll={"src": "broll/ingested/privacy-test.mp4", "in": 0, "out": first["end_f"] - first["start_f"],
                            "fit": "cover", "ledger_id": "f01"})
        write_json(sr / "beat-map.state.json", doc)
        browse(url("beat-map", sr.name), open_focus() + [mark(a, "drop"),
               {"do": "waitState", "state": "saved", "change": True}], profile="drop-renumbered")
        # A rebuild: the same sentences under new numbers, the first one 6 frames shorter.
        state = load(sr / "beat-map.state.json")
        picks = load(sr / "work/auto-pick.json")
        new = {x["id"]: f"b_1{n}" for n, x in enumerate(state["beats"], 10)}
        for x in state["beats"]:
            x["id"] = new[x["id"]]
        state["beats"][0]["end_f"] -= 6
        state["notes"] = {new[k]: v for k, v in state["notes"].items()}
        state["proposed"] = {new[k]: v for k, v in state["proposed"].items()}
        for row in picks["beats"]:
            row["beat_id"] = new[row["beat_id"]]
        write_json(sr / "beat-map.state.json", state)
        write_json(sr / "work/auto-pick.json", picks)
        browse(url("beat-map", sr.name), open_focus() + [mark(new[a], "keep"),
               {"do": "waitState", "state": "saved", "change": True}], profile="drop-renumbered")
        back = load(sr / "beat-map.state.json")["beats"][0]
        need(back["scene"] == first["scene"] and back.get("cover_face") is True,
             f"taking Drop back after a rebuild lost their look: {back}")
        need(back["broll"] and back["broll"]["out"] - back["broll"]["in"] == back["end_f"] - back["start_f"],
             f"the clip that came back does not fit the line: {back['broll']}")

    def claude_list_case():
        sr, doc, ids = plain("claude-list")
        clips = load(sr / "broll/clips.json")
        clips["clips"][0]["origin"] = "ai"
        write_json(sr / "broll/clips.json", clips)
        first = doc["beats"][0]
        first["broll"] = {"src": "broll/ingested/privacy-test.mp4", "in": 0, "out": first["end_f"] - first["start_f"],
                          "fit": "cover", "ledger_id": "f01"}
        write_json(sr / "beat-map.state.json", doc)
        reads = browse(url("beat-map", sr.name), open_focus() + [
            {"do": "writeJson", "path": str(sr / "work/line-jobs.json"), "json": {ids[0]: {"need": "review"}}},
            {"do": "click", "sel": "#send"}, {"do": "waitState", "state": "error"}, STATUS,
            {"do": "readExists", "path": str(sr / "beat-map-selection.json")}])
        need("review" in reads[0] and not reads[1]["exists"], f"an AI clip on a review line was sent: {reads}")

    def same_key_case():
        sr, _, _ = plain("same-key")
        sys.path[:0] = [str(CANVAS), str(PLUGIN / "scripts")]
        import beat_schema
        lines = ["We saved $50.", "We saved 50%", "We saved 50", "It's -5 out", "It's 5 out", "9-5, $4.50 or 4,500!",
                 "Today... \u201cyou\u2019re\u201d \u2014 in!", "\u2212\u00a340 e-mail +2"]
        got = browse(url("beat-map", sr.name), open_focus() + [{"do": "eval", "js": f"{json.dumps(lines)}.map(plain)"}])[0]
        need(got == [beat_schema.said_key(x) for x in lines], f"the board and the engine differ: {got} "
             f"{[beat_schema.said_key(x) for x in lines]}")
        need(len(set(got[:5])) == 5, got)

    S["A"] = free_port()
    S["B"] = free_port(S["A"])
    try:
        if only:
            sys.path[:0] = [str(CANVAS), str(PLUGIN / "scripts")]   # earlier cases import from these
            start(S["A"])   # the server the later cases share is started by case 2
        if "--reel-scenes-only" in sys.argv:
            start(S["A"])
            selected = sys.argv[sys.argv.index("--reel-case") + 1] if "--reel-case" in sys.argv else None
            for name, fn in (("cover", reel_scene_cover_case),
                             ("wrong-beat", reel_scene_refusal_case),
                             ("missing", lambda: reel_scene_refusal_case(True))):
                if selected is None or selected == name:
                    case("beatmap_reel_scene: " + name, fn)
            return 0 if results and all(results) else 1
        case("Send starts disabled with a loading cue; enabling it early is rejected", send_loading_case)
        case("Motion review every-card guard + early Send mutant", motion_review_controls_case)
        case("Editing style structure and folded-control mutant", editing_style_controls_case)
        case("every old control has a new place; a dropped one is noticed", control_places_case)
        case("plain words on the page", plain_words_case)
        case("Sketch geometry matches compose; swapped stack fails", sketch_geometry_case)
        case("Beat Map planner reference guidance", beat_map_reference_case)
        case("schema_scene: scene shapes and Sketches beat keys", schema_scene_case)
        case("scene_fill: catalog, honest fills, timing and planted bad suggestions", scene_fill_case)
        case("scene_fill: reel scenes stay on their beat and invalid scenes are omitted", reel_scene_catalog_case)
        if "--scenes-only" in sys.argv:
            start(S["A"])
            case("beatmap_reel_scene: cover checkbox and Send", reel_scene_cover_case)
            case("beatmap_reel_scene: wrong beat refuses Send", reel_scene_refusal_case)
            case("beatmap_reel_scene: deleted folder refuses Send", lambda: reel_scene_refusal_case(True))
            case("sketches_scene: iframe picker, maxChars, Send, restore and remove", sketches_scene)
            case("sketches_scene reverse: skipping maxChars fails the same overflow assertion", lambda: sketches_scene(True))
            case("beatmap_scene: iframe picker, Sketches state, Send and compositor", beatmap_scene)
            case("beatmap_scene: Sketches Send offered in one click", lambda: beatmap_scene(source="selection"))
            case("beatmap_scene reverse: skipping maxChars fails", lambda: beatmap_scene(True))
            case("reminder choices: saved timing, exact pick, removal, grey card and missing reasons", reminder_choices)
            return 0 if all(results) else 1
        case("1 seed: make_beat_map writes a valid map whose beats tile 0..end", c1)
        case("7 schema rejects a beat with no id, layout grid, start_f > end_f", c7)
        case("2 edit + reload: layout, value, note, word mark and needs survive a reload", c2)
        case("3 Send: beat-map-selection.json is valid and carries the edits and sent_at", c3)
        case("4 port change + new browser: the edits and sent come back from disk", c4)
        case("storyboard: one numbered tile per line, a card on top joins it, tap opens the panel", timeline_case)
        case("storyboard at 375, 420 and 1100: columns, main button always visible, 44 px targets", storyboard_layout_case)
        case("one press sends; say go; reopened board; Send passes the schema and compose", one_press_case)
        case("storyboard: every line in its box, level with the lines beside it", aligned_case)
        case("marks: Keep, Change with a note, Drop; 390 px; reload and Send carry them", marks_case)
        case("marks: a board saved before them opens and sends as before", old_notes_case)
        case("second round: only the redrawn lines, marked New; the rest stay locked", second_round_case)
        case("an AI picture says so, never \"your clip\"", ai_picture_case)
        case("waiting pictures: the card says what to add, two ways, and nothing is built without it", waiting_case)
        case("change a line: picture, just me, own clip, see all and fix the words; reload keeps all", change_case)
        case("picking Claude's choice again gives the line back", back_to_claude_case)
        case("a save keeps the engine's one-word zoom", word_zoom_case)
        case("states: no picks yet, nothing to pick, broken picture, changed cut", states_case)
        case("cards: no picture shows a card box across the face box", card_picture_case)
        case("cards: no change on the board leaves a card on the face or under the buttons", card_place_case)
        case("plain names in Fix the words; counters near the limit; no empty number box", plain_names_case)
        case("after Send: no private-details line; Copy gives the side panel's words", after_send_case)
        case("first screen at 420: four tiles with their names", first_screen_case)
        case("zoom: a choice without one takes the line's zoom off", line_zoom_case)
        case("council: Drop taken back returns the tick, the card and the zoom, after a reload too", drop_back_case)
        case("council: the board never holds a place for you that the render refuses", you_rules_case)
        case("council: a retired picture is not offered; a later start keeps the subject's spot", retired_and_swapped_case)
        case("council: marks on a page left open during a redraw join the new draft; it is not sent", stale_page_case)
        case("council: leaving right after a click on an old page keeps the redraw and the click", left_page_case)
        case("council: a cut that only moved the timing is not sent", moved_cut_case)
        case("council: after Send, the page's next click leaves Claude's redraw alone", sent_page_case)
        case("council: a page left open over a rebuild adds only its marks, by words, and names what it can't",
             rebuilt_page_case)
        case("council: Drop taken back after lines are renumbered returns their look", drop_renumbered_case)
        case("council: Claude's line list keeps AI pictures off a review line on the board too", claude_list_case)
        case("council: the board and the engine tell sentences apart the same way", same_key_case)
        case("options renamed by the engine: the board behaves the same", no_option_ids_case)
        case("beatmap_reel_scene: cover checkbox and Send", reel_scene_cover_case)
        case("beatmap_reel_scene: wrong beat refuses Send", reel_scene_refusal_case)
        case("beatmap_reel_scene: deleted folder refuses Send", lambda: reel_scene_refusal_case(True))
        case("layout swap preserves the state and Send contracts", layout_contract_case)
        case("word marks cycle on one word, preserve neighbours, survive reload and Send", word_marks_case)
        case("word marks preserve existing different marks on adjacent words", lambda: word_marks_case(True))
        case("explicit checks, free-text exclusion, review storage and missing layouts", flags_case)
        case("saved scene facts, punctuation, catalog loading and flag clearing", scene_flags_case)
        case("old base, optional and selection-only state round-trip", old_state_case)
        case("no page overflow at 1024, 470 and 400 with More open and closed", overflow_case)
        case("keyboard: Enter opens a line, Tab stays in the panel, Escape returns to the tile", keyboard_case)
        case("More persists and review finishes without document edits", review_navigation_case)
        case("pending number and B-roll errors survive navigation, block Send and clear on fixing", pending_values_case)
        case("hide private details: draw a box, pick solid, set a range, Send writes broll_masks", privacy_draw_case)
        case("hide private details: keyboard Add box, exact position, delete, reload restores", privacy_keyboard_case)
        case("hide private details: bad range blocks Send and clears on fixing", privacy_bad_range_case)
        case("hide private details: no picture made before the hiding is shown, and the board's own are covered", privacy_pictures_case)
        case("hide private details reverse: a board that drops broll_masks fails the Send assertion", lambda: privacy_draw_case(True))
        case("empty beats show a message and save needs and style", empty_beats_case)
        case("strong beats have accessible labels", strong_beats_accessibility_case)
        case("remembered style: badge, Ask default and untouched Send", remembered_style)
        case("5 sketches: lock waits for a pick; pick, lock, notes saved, Send valid, restored on a new port", c5)
        case("6 init exits: empty and failed boards clear Loading, keep Send disabled; cleanup mutants fail", c6)
        case("8 the board won't send a broken doc", c8)
        case("10 __save refuses a name outside the board's writes list", c10)
        case("9 seed refuses to overwrite; --replace keeps .prev", c9)
        case("sketches_scene: iframe picker, maxChars, Send, restore and remove", sketches_scene)
        case("sketches_scene reverse: skipping maxChars fails the same overflow assertion", lambda: sketches_scene(True))
        case("beatmap_scene: iframe picker, Sketches state, Send and compositor", beatmap_scene)
        case("beatmap_scene: Sketches Send offered in one click", lambda: beatmap_scene(source="selection"))
        case("beatmap_scene reverse: skipping maxChars fails", lambda: beatmap_scene(True))
        case("reminder choices: saved timing, exact pick, removal, grey card and missing reasons", reminder_choices)
    finally:
        for p in procs:
            if p.poll() is None:
                p.kill()
                p.wait(10)
            p.stdout.close()
        shutil.rmtree(scratch, ignore_errors=True)
    passed = sum(results)
    print(f"{passed} passed, {len(results) - passed} failed")
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
