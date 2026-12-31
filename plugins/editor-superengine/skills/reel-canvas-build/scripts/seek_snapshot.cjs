// Exact seek-state proof using the editor's installed Puppeteer and Chrome (no downloads).
const {readFileSync, writeFileSync, renameSync} = require('fs');
const {pathToFileURL} = require('url');

// --shots <puppeteer> <chrome> <jobs.json>: still pictures of seeked pages, one browser for all of them.
// A job: {html, sid, seconds, out, scale, variables?}; a .png out keeps the alpha. One line per job.
// {times, frames}: half-size alpha shots at those seconds too, into frames (a %03d path), to measure what moves.
// {grid}: the times always shot when they look new; any other is shot only when something reaches further there.
async function shots(puppeteerPath, chrome, jobsPath) {
  const {default: puppeteer} = await import(pathToFileURL(puppeteerPath).href);
  const browser = await puppeteer.launch({executablePath: chrome, headless: 'shell',
    args: ['--no-sandbox', '--allow-file-access-from-files']});
  try {
    for (const [i, job] of JSON.parse(readFileSync(jobsPath, 'utf8')).entries()) {
      const page = await browser.newPage();
      try {
        await page.setViewport({width: 1080, height: 1920, deviceScaleFactor: job.scale || 1});
        await page.setRequestInterception(true);
        page.on('request', r => /^https?:/i.test(r.url()) ? r.abort() : r.continue());
        const errors = [];
        page.on('pageerror', error => errors.push(String(error)));
        await page.evaluateOnNewDocument(values => {
          window.__hyperframes = {getVariables: () => ({...values})};
        }, job.variables || {});
        await page.goto(pathToFileURL(job.html).href, {waitUntil: 'load', timeout: 30000});
        await page.waitForFunction(id => !!window.__timelines?.[id], {timeout: 10000}, job.sid);
        await page.evaluate(async (id, seconds) => {
          await document.fonts.ready;
          await Promise.all(Array.from(document.images, img => img.decode()));
          window.__timelines[id].pause().seek(seconds, false);
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }, job.sid, job.seconds);
        if (errors.length) throw new Error(errors.join('; '));
        const png = job.out.endsWith('.png');
        const still = await page.screenshot({omitBackground: png, ...(png ? {} : {type: 'jpeg', quality: 82})});
        if (job.times) await page.setViewport({width: 1080, height: 1920, deviceScaleFactor: 0.5});
        const drawn = new Set();  // a moment that looks like one already shot is not shot again
        const grid = new Set(job.grid || job.times);
        const reached = [1e9, 1e9, 1e9, 1e9];  // left, top, -right, -bottom of everything shot so far
        for (const seconds of job.times || []) {
          const [state, reach] = await page.evaluate((id, at) => {
            window.__timelines[id].pause().seek(at, false);
            const reach = [1e9, 1e9, 1e9, 1e9];
            const state = Array.from(document.querySelectorAll('*'), el => {
              const box = el.getBoundingClientRect(), css = getComputedStyle(el);
              const paints = !el.children.length || css.backgroundImage !== 'none' || css.backgroundColor !== 'rgba(0, 0, 0, 0)';
              if (paints && box.width && box.height && (box.width < 1080 || box.height < 1920)
                  && el.checkVisibility({opacityProperty: true, visibilityProperty: true})) {
                [box.left, box.top, -box.right, -box.bottom].forEach((v, k) => { reach[k] = Math.min(reach[k], v); });
              }
              return [box.x | 0, box.y | 0, box.width | 0, box.height | 0, Math.round(css.opacity * 8),
                css.visibility, css.clipPath, css.backgroundSize].join();
            }).join(';');
            return [state, reach];
          }, job.sid, seconds);
          // a fast move or a brief flash between two tenths of a second still counts
          if (drawn.has(state) || !grid.has(seconds) && !reach.some((v, k) => v < reached[k] - 2)) continue;
          reach.forEach((v, k) => { reached[k] = Math.min(reached[k], v); });
          const path = job.frames.replace('%03d', String(drawn.size).padStart(3, '0'));
          drawn.add(state);
          await page.screenshot({path, omitBackground: true});
        }
        // written last and in one step: a picture that exists was captured to its end
        writeFileSync(job.out + '.part', still);
        renameSync(job.out + '.part', job.out);
        console.log(`shot ${i} ok`);
      } catch (error) {
        console.log(`shot ${i} fail ${String(error).split('\n')[0]}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

async function main() {
  const [puppeteerPath, chrome, html, variables, sid, frame, rate] = process.argv.slice(2);
  const {default: puppeteer} = await import(pathToFileURL(puppeteerPath).href);
  const fill = JSON.parse(readFileSync(variables, 'utf8'));
  const browser = await puppeteer.launch({executablePath: chrome, headless: 'shell',
    args: ['--no-sandbox', '--allow-file-access-from-files'],
    defaultViewport: {width: 1080, height: 1920, deviceScaleFactor: 1}});
  try {
    async function snapshot(sequential) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(String(error)));
      await page.setRequestInterception(true);
      page.on('request', request => {
        if (/^https?:/i.test(request.url())) {
          errors.push('network request: ' + request.url());
          request.abort();
        } else request.continue();
      });
      try {
        await page.evaluateOnNewDocument(values => {
          window.__hyperframes = {getVariables: () => ({...values})};
        }, fill);
        await page.goto(pathToFileURL(html).href, {waitUntil: 'load'});
        await page.waitForFunction(id => !!window.__timelines?.[id], {}, sid);
        const size = await page.evaluate(id => {
          const root = document.querySelector(`[data-composition-id="${id}"]`);
          return {width: Number(root.dataset.width), height: Number(root.dataset.height)};
        }, sid);
        await page.setViewport({...size, deviceScaleFactor: 1});
        await page.evaluate(async id => {
          await document.fonts.ready;
          window.__timelines[id].pause();
          window.gsap.ticker.sleep();
        }, sid);
        // Match the GSAP frame adapter: pause, then seek with callbacks enabled.
        // Yield between frames, allowing hidden clock/callback dependence to surface.
        for (let f = sequential ? 0 : Number(frame); f <= Number(frame); f++) {
          await page.evaluate(async (id, seconds) => {
            window.__timelines[id].pause().seek(seconds, false);
            await new Promise(resolve => requestAnimationFrame(resolve));
            document.documentElement.getBoundingClientRect();
          }, sid, f / Number(rate));
        }
        if (errors.length) throw new Error(errors.join('; '));
        return await page.evaluate(() => Array.from(document.querySelectorAll('*'), (el, i) => {
          const computed = getComputedStyle(el);
          const state = {element: `${el.localName}${el.id ? '#' + el.id : ''} (element ${i})`,
            style: el.getAttribute('style'), transform: computed.transform,
            opacity: computed.opacity, visibility: computed.visibility, textContent: el.textContent};
          // All SVG attributes includes geometry, paths, paint, viewBox and animated attribute targets.
          if (el.namespaceURI === 'http://www.w3.org/2000/svg') {
            for (const attr of Array.from(el.attributes).sort((a, b) => a.name.localeCompare(b.name))) {
              state['svg.' + attr.name] = attr.value;
            }
          }
          return state;
        }));
      } finally {
        await page.close();
      }
    }
    const straight = await snapshot(true);
    const jump = await snapshot(false);
    process.stdout.write(JSON.stringify({straight, jump}));
  } finally {
    await browser.close();
  }
}
const args = process.argv.slice(2);
(args[0] === '--shots' ? shots(...args.slice(1)) : main()).catch(error => { console.error(error); process.exitCode = 1; });
