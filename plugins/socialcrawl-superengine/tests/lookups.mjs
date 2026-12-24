import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import * as lib from '../hooks/mod/lib.ts'
import { button, world } from './band.mjs'

const costs = JSON.parse(readFileSync(new URL('../hooks/costs.json', import.meta.url), 'utf8'))
const packages = 'plugin/skills/research-plays/references/packages.json'
const curated = 'plugin/skills/research-plays/curated-workflows.json'
const files = { 'plugin/hooks/costs.json': JSON.stringify(costs), [curated]: '{"workflows":[]}' }
const tabs = ['Lookups', 'Suggested', 'Round-up', 'Settings']
const sections = [
  ['sub-social', 'Social'], ['sub-search', 'Search'], ['sub-prism', 'Prism'], ['sub-web', 'Web scraping'],
  ['sub-mentions', 'Mentions'], ['sub-tools', 'Tools'], ['sub-combos', 'Combos'], ['sub-more', 'More platforms'],
]

function contrast(first, second) {
  const luminance = hex => {
    const rgb = hex.slice(1).match(/../g).map(byte => parseInt(byte, 16) / 255)
    const [r, g, b] = rgb.map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const [lo, hi] = [luminance(first), luminance(second)].sort((a, b) => a - b)
  return (hi + 0.05) / (lo + 0.05)
}

function inspect(tree) {
  if (typeof tree === 'string') return assert.doesNotMatch(tree, /Endpoints/)
  for (const word of [tree.props?.label, tree.props?.alt]) if (word) assert.doesNotMatch(word, /Endpoints/)
  if (tree.props?.color === 'warning') assert.equal(tree.type, 'Text')
  tree.children.forEach(inspect)
}

function nodes(node) {
  return node && typeof node === 'object' ? [node, ...node.children.flatMap(nodes)] : []
}
const byKey = (pane, key) => nodes(pane).find(n => n.props.key === key)
const desktop = (w, bodyColumns = 36) => w.run('Pane', { surface: 'desktop', props: { bodyColumns } })
const drawing = node => nodes(node).find(n => n.type === 'Svg')?.props
const colours = source => [...source.matchAll(/svg\{([^}]+)\}/g)].map(m =>
  Object.fromEntries(m[1].split(';').map(v => v.slice(2).split(':'))))

function lookupFiles() {
  const data = { ...files }
  for (const path of [packages, curated]) {
    data[path] = readFileSync(new URL('../' + path.slice('plugin/'.length), import.meta.url), 'utf8')
  }
  return data
}

/** Opens a call's drawer, types into its boxes (`second` into the second), and gives the drawn pane back. */
export async function openAndFill(draw, key, first, second = '2026-01-01') {
  if (!byKey(await draw(), 'drawer-' + key)) await button(await draw(), 'open-' + key).onPress()
  nodes(byKey(await draw(), 'drawer-' + key)).filter(n => n.type === 'Input').forEach((n, i) => n.props.onInput(i ? second : first))
  return draw()
}

const rows = pane => nodes(pane).filter(n => n.type === 'Box' && n.props.key?.startsWith('row-'))

// Include expanded groups, every available platform and the shipped combo options.
async function* lookupPanes(draw) {
  for (const [key] of sections) {
    await button(await draw(), key).onPress()
    const pane = await draw()
    if (key === 'sub-more') {
      for (const [group, platforms] of Object.entries(lib.platformGroups(costs))) {
        byKey(pane, 'more-group').props.onSelect(group)
        const select = byKey(await draw(), 'more-platform')
        for (const platform of platforms) {
          select.props.onSelect(platform)
          yield await draw()
        }
      }
    } else {
      for (const n of nodes(pane).filter(n => n.type === 'Button' && n.props.label.startsWith('More options'))) await n.props.onPress()
      yield await draw()
    }
  }
}

async function* lookupRows(bodyColumns) {
  const w = await world({ files: lookupFiles() })
  for await (const pane of lookupPanes(() => desktop(w, bodyColumns))) yield* rows(pane)
}

// Exercise the registered pane with a held submit and an answered Suggested refresh.
async function pressPane() {
  const source = readFileSync(new URL('../hooks/mod/register.tsx', import.meta.url), 'utf8')
  const libUrl = new URL('../hooks/mod/lib.ts', import.meta.url).href
  const js = stripTypeScriptTypes(source).replaceAll("from './lib'", 'from ' + JSON.stringify(libUrl))
  const { register } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
  let render
  register((name, filter, handler) => {
    if (name === 'ui.render' && filter.component === 'Pane') render = handler
    return { catch() {} }
  })
  const elements = Object.fromEntries(['Box', 'Text', 'Svg', 'Button', 'Select', 'Input'].map(type =>
    [type, ({ children = [], ...props }) => ({ type, props, children })]))
  const data = lookupFiles()
  const picks = ['instagram-profile', 'website:web-scrape']
  const api = {
    ui: { resolve: () => elements, invalidate() {} },
    prompt: { submit: () => gate.promise },
    plugin: { root: 'plugin' }, session: { id: async () => 's1', root: async () => null },
    env: { get: async () => 'revxl' }, store: { get: async () => undefined },
    fs: { exists: async path => Object.hasOwn(data, path), list: async () => [], read: async path => {
      if (!Object.hasOwn(data, path)) throw Error('missing file')
      return data[path]
    } },
    clock: { now: async () => Date.UTC(2026, 9, 15, 12), after: (_, fn) => fn() },
    model: { complete: async () => ({ isAnswered: true, text: picks.map(id => JSON.stringify({ id, why: 'Sample' })).join('\n') }) },
  }
  let gate
  const draw = bodyColumns => render(api, { surface: 'desktop', props: { bodyColumns } })
  const whileQueued = async (action, check) => {
    gate = Promise.withResolvers()
    const press = action.onPress()
    try { await check() } finally { gate.resolve({}); await press }
  }
  return { draw, picks, whileQueued }
}

function rowGeometry(row) {
  const holder = row.children[0]
  const { width, height } = drawing(holder)
  return [row.props.flexDirection, width, height, holder.props.key]
}

export default [
  { id: 'M5-mod-control-labels', desc: 'Desktop controls keep fitting labels on one line and wrap at word boundaries', async fn() {
    const labels = ['Automatic', ...lib.SESSION_PRESETS.map(lib.fmt), ...lib.STYLES, 'Blocked · not saved', 'Blocked',
      'Allowed', 'Save  →', 'Run', 'Run  →', 'Queued', 'Summarize  →', 'Show how everything works', 'Show sites and sources',
      'Hide', 'Fewer options', ...Object.values(lib.GROUP_PLATFORMS).map(ids => 'More options · ' + lib.moreOf(costs, ids).length)]
    for (const cols of [60, 100, 36]) for (const label of labels) {
      const face = lib.controlFace(label, cols * 7 - 28)
      const lines = [...face.source.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map(m => m[1])
      if (cols > 36) assert.deepEqual(lines, [label], label)
      else assert.equal(lines.join(' '), label, label)
    }
    const narrow = lib.controlFace('Automatic', 48)
    assert.match(narrow.source, /<text\b[^>]*font-size="9"[^>]*>Automatic<\/text>/)

    const w = await world({ files })
    await button(await desktop(w), 'tab-Settings').onPress()
    await button(await desktop(w), 'style-chips').onPress()
    await button(await desktop(w), 'tab-Lookups').onPress()
    await button(await desktop(w), 'more-Instagram').onPress()
    for (const cols of [36, 60, 100]) {
      const pane = await desktop(w, cols)
      for (const n of nodes(pane).filter(n => n.type === 'Button' && !/^(tab|sub)-/.test(n.props.key))) {
        const face = drawing(n)
        const lines = [...face.source.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map(m => m[1])
        assert.equal(lines.join(' '), lib.esc(n.props.label), n.props.key)
        assert.ok(face.width <= Math.min(340, cols * 7 - 28))
      }
    }
  } },
  { id: 'M5-mod-row-height', desc: 'Wide Lookups cards use the available space and keep fitting names beside their price', async fn() {
    for (const cols of [60, 100]) {
      let profile = false
      for await (const row of lookupRows(cols)) {
        const card = drawing(row.children[0])
        const gap = row.props.gap * 7
        const available = cols * 7 - 28
        const reserved = lib.controlFace('Queued', available).width
        const split = card.alt.lastIndexOf(', ')
        const name = card.alt.slice(0, split), price = card.alt.slice(split + 2)
        if (row.props.key === 'row-instagram-profile') profile = true
        // At 300px the card budgets 12px per name glyph, 32px for gutters and a padded price pill.
        if (row.props.key === 'row-instagram-profile' || name.length * 12 + 32 + Math.ceil(price.length * 6.8) + 16 <= 300) {
          assert.equal(card.height, 28, card.alt)
          const lines = [...card.source.matchAll(/<text x="([^"]+)" y="([^"]+)"[^>]*>([^<]*)<\/text>/g)]
          assert.deepEqual(lines.map(m => m[3]), [lib.esc(name), lib.esc(price)], card.alt)
          assert.equal(lines[0][2], lines[1][2], card.alt)
          assert.ok(Number(lines[1][1]) > Number(lines[0][1]), card.alt)
        }
        assert.equal(row.props.flexDirection, 'row', card.alt)
        assert.equal(card.width, Math.min(340, available - gap - reserved), card.alt)
        assert.ok(card.width + gap + reserved <= available, card.alt)
      }
      assert.ok(profile, 'missing Instagram Profile row')
    }
  } },
  { id: 'M5-mod-press-steady', desc: 'A pending desktop launcher keeps its idle layout', async fn() {
    const host = await pressPane()
    for (const cols of [37, 38, 60, 36, 48, 63, 100]) {
      const draw = () => host.draw(cols)
      const check = async row => {
        let action = row.children[1].props
        assert.equal(action.label, 'Run')
        const key = action.key
        if (row.children[0].type === 'Button') {
          // Opening moves Run into the drawer and leaves the row's own card where it was.
          // This runs for every row at seven widths, so it draws once per state and presses the handlers it already has.
          await row.children[0].props.onPress()
          const open = await draw()
          nodes(byKey(open, 'drawer-' + key)).filter(n => n.type === 'Input').forEach((n, i) => n.props.onInput(i ? '2026-01-01' : 'https://example.org/post'))
          assert.deepEqual(rowGeometry(byKey(open, row.props.key)), rowGeometry(row), cols + ' columns, open: ' + key)
          action = button(open, key)
        }
        await host.whileQueued(action, async () => {
          const pane = await draw()
          assert.equal(button(pane, key).label, 'Queued', key)
          assert.deepEqual(rowGeometry(byKey(pane, row.props.key)), rowGeometry(row), cols + ' columns: ' + key)
        })
        if (row.children[0].type === 'Button') await row.children[0].props.onPress()
      }
      await button(await draw(), 'tab-Lookups').onPress()
      await button(await draw(), 'sub-social').onPress()
      const social = await draw()
      await check(byKey(social, 'row-instagram-profile'))
      for await (const pane of lookupPanes(draw)) for (const row of rows(pane)) await check(row)
      await button(await draw(), 'tab-Suggested').onPress()
      await new Promise(resolve => setImmediate(resolve))
      const suggested = rows(await draw())
      assert.deepEqual(suggested.map(row => row.children[1].props.key), host.picks)
      for (const row of suggested) await check(row)
      await button(await draw(), 'tab-Round-up').onPress()
      const idle = await draw()
      const key = 'sc-roundup-summarize'
      const standalone = pane => {
        const body = pane.children.at(-1)
        const face = byKey(body, key).children[0]
        const { width, height } = drawing(face)
        return [body.props.flexDirection, width, height, face.props.key]
      }
      assert.equal(button(idle, key).label, 'Summarize  →')
      await host.whileQueued(button(idle, key), async () => {
        const queued = await draw()
        assert.equal(button(queued, key).label, 'Queued · Summarize')
        assert.deepEqual(standalone(queued), standalone(idle), cols + ' columns: ' + key)
      })
    }
  } },
  { id: 'M5-mod-stacking', desc: 'Run sits below every narrow lookup card and beside every wide one', async fn() {
    for (const cols of [36, 100]) {
      let count = 0
      for await (const row of lookupRows(cols)) {
        const [card, run] = row.children.map(drawing)
        assert.equal(run.alt, 'Run')
        assert.equal(row.props.flexDirection, cols === 36 ? 'column' : 'row', row.props.key)
        assert.ok(card.width >= 160, card.alt)
        count++
      }
      assert.ok(count > 0)
    }
  } },
  { id: 'M5-mod-width', desc: 'Framed Prism rows and Run fit 36 columns', async fn() {
    const w = await world({ files })
    await button(await desktop(w), 'sub-prism').onPress()
    const pane = await desktop(w)
    for (const key of ['prism-creators', 'prism-discover']) {
      const row = byKey(pane, 'row-' + key)
      assert.equal(button(pane, key).label, 'Run')
      const [card, run] = row.children.map(drawing)
      assert.match(card.source, />up to 500 cr · default cap</)
      assert.ok((row.props.flexDirection === 'column' ? Math.max(card.width, run.width) : card.width + 7 + run.width) <= 224)
    }
  } },
  { id: 'M5-mod-strokes', desc: 'Only the four flat tabs omit the button outline', async fn() {
    const w = await world({ files })
    for (const tab of tabs) {
      await button(await desktop(w), 'tab-' + tab).onPress()
      for (const n of nodes(await desktop(w)).filter(n => n.type === 'Button')) {
        const { source } = drawing(n)
        if (tabs.some(tab => n.props.key === 'tab-' + tab)) {
          assert.doesNotMatch(source, /<(?:rect|path|polygon|polyline)\b/, n.props.key)
          assert.equal((source.match(/<line\b/g) ?? []).length, n.props.key === 'tab-' + tab ? 1 : 0)
          continue
        }
        const shape = source.match(/<(?:rect|line|path)\b[^>]*>/)?.[0] ?? ''
        assert.match(shape, / stroke="/, n.props.key)
        if (n.props.key.startsWith('sub-')) {
          assert.ok(shape.includes('stroke="var(--amberEdge,'))
          for (const vars of colours(source).filter(v => v.card)) assert.ok(contrast(vars.amberEdge, vars.card) >= 1.5)
        } else {
          // A closed row keeps the card's own outline; it takes the accent when open.
          assert.ok(shape.includes(n.props.key.startsWith('open-') ? 'stroke="var(--line,' : 'stroke="var(--acc,'))
          const fill = shape.match(/fill="var\(--(\w+),/)[1]
          assert.ok(source.match(/<text[^>]+>/)[0].includes('fill="var(--ink,'))
          for (const vars of colours(source)) assert.ok(contrast(vars.ink, vars[fill]) >= 4.5)
        }
      }
    }
  } },
  { id: 'M5-mod-help', desc: 'Group selection shows the exact help on desktop and terminal', async fn() {
    const expected = [
      'Public profiles, posts and comments, by platform. Press a call to see what it does and what it needs.',
      'Search engines, news and forums. Press a call, type your search, then press Run.',
      'Finds and sizes up creators and posts across platforms. Find creators and Discover stop at the cap shown on their row.',
      'Reads web pages and searches the web. Press a call, fill in what it asks for, then press Run.',
      'Who talks about a brand, product or category online, and how that changes over time.',
      'Helper calls. The first three are free.',
      'A combo is a research package of one or more calls. Press one to see what it does; Claude asks for anything missing and shows the price first.',
      'Pick a platform, then press a call. Claude asks you for anything it still needs.',
    ]
    for (const surface of ['desktop', 'terminal']) {
      const w = await world({ files })
      const draw = () => w.run('Pane', { surface, props: { bodyColumns: 60 } })
      for (const [i, [key]] of sections.entries()) {
        await button(await draw(), key).onPress()
        const body = (await draw()).children.at(-1).children
        assert.equal(nodes(await draw()).some(n => n.type === 'Input'), false, 'no shared box')
        assert.deepEqual(body[1].children, [expected[i]], key)
      }
    }
  } },
  { id: 'M5-mod-summary', desc: 'One compact drawing preserves all three alts in each state', async fn() {
    const pane = await desktop(await world({ files }))
    assert.equal(pane.children[0].props.key, 'summary-card-hold')
    for (const [spent, limit, balance, usage, full] of [[0, 1000, null, null, 0], [8, null, 400, 4, 2], [null, 50, null, null, null]]) {
      const args = [3, 1, balance, 'just now', 'last check failed', usage, full]
      const card = lib.summaryCard(spent, limit, 'success', ...args)
      const words = card.source.replace(/<[^>]+>/g, '')
      for (const fact of ['THIS SESSION', 'USAGE', 'ACCOUNT BALANCE', '3 calls · 1 refused on record',
        usage === null ? 'none read yet' : '4 cr', balance === null ? 'last check failed' : 'checked just now']) assert.ok(words.includes(fact), fact)
      if (full) assert.ok(words.includes('2 still counted in full'))
      if (limit === null) assert.ok(words.includes('the guard has no balance it can use'))
      if (spent === null) assert.ok(words.includes('not checked yet'))
      assert.equal(card.width, 340)
      assert.ok(card.height <= 170)
      assert.equal(card.alt, lib.sessionCard(spent, limit, 'success').alt + ' ' + lib.detailCards(...args).alt)
      assert.equal((card.source.match(/rx="2.3"/g) ?? []).length, 48)
    }
  } },
  { id: 'M5-mod-price-tiers', desc: 'Price edges choose readable tier colours in both modes', fn() {
    for (const [price, stroke, ink] of [
      ['5–8 cr · varies', 'muted', 'ink'], ['20 cr', 'muted', 'ink'], ['21 cr', 'warn', 'amberInk'],
      ['200 cr', 'warn', 'amberInk'], ['201 cr', 'acc', 'acc2'], ['up to 1,000 cr', 'acc', 'acc2'],
      ['up to 500 cr · default cap', 'acc', 'acc2'], ['no price', 'acc', 'acc2'], ['limit reached', 'acc', 'acc2'], ['from 10 cr', 'acc', 'acc2'],
    ]) {
      const { source } = lib.rowCard('Sample', price)
      assert.ok(source.includes('stroke="var(--' + stroke + ','), price)
      assert.ok(source.match(/<text[^>]*>/g).at(-1).includes('fill="var(--' + ink + ','), price)
      for (const vars of colours(source)) assert.ok(contrast(vars[ink], vars.card) >= 4.5, price)
    }
  } },
  { id: 'M5-mod-tabs', desc: 'Flat readable tabs and active underline above a continuous hairline', async fn() {
    const w = await world({ files })
    for (const selected of tabs) {
      await button(await desktop(w), 'tab-' + selected).onPress()
      const pane = await desktop(w)
      assert.equal(byKey(pane, 'tab-rule')?.props.height, 1 / 20, 'continuous tab hairline')
      for (const t of tabs) {
        const { source } = drawing(byKey(pane, 'tab-' + t))
        assert.doesNotMatch(source, /<rect[^>]* fill="(?!none")/)
        assert.equal(source.includes('stroke-width="3"'), t === selected)
        const ink = t === selected ? 'ink' : 'acc2'
        assert.ok(source.match(/<text[^>]+>/)[0].includes('fill="var(--' + ink + ','))
        for (const vars of colours(source)) assert.ok(contrast(vars[ink], vars.card) >= 4.5)
      }
    }
  } },
  { id: 'M2a-mod-pill-contrast', desc: 'Eight text/fill pairs and both amber selection contrasts', fn() {
    for (const theme of ['dark', 'light']) {
      for (const tone of ['coral', 'amber']) for (const state of ['selected', 'tinted']) {
        const pair = lib.PILL_COLOURS[tone][state][theme]
        assert.ok(contrast(...pair) >= 4.5, [tone, state, theme].join(' '))
        const { source } = lib.pill('Run', tone, state === 'selected', 100, 11)
        assert.ok(source.includes(`--fill:${pair[0]};--ink-pill:${pair[1]}`))
      }
      const { selected, tinted } = lib.PILL_COLOURS.amber
      assert.ok(contrast(selected[theme][0], tinted[theme][0]) >= 1.5)
    }
  } },
  { id: 'M2a-mod-lookup-navigation', desc: 'Four tabs and eight section keys, fixed grid, note placement and section memory', async fn() {
    for (const surface of ['desktop', 'terminal', 'vscode', 'mobile']) {
      const w = await world({ files, stored: 'on' })
      await w.run('session.start')
      const draw = (bodyColumns = 100) => w.run('Pane', { surface, props: { bodyColumns } })
      let pane = await draw()
      assert.equal(button(pane, 'instagram-profile').key, 'instagram-profile')
      for (const cols of [36, 48, 60, 100]) {
        pane = await draw(cols)
        const row = byKey(pane, 'tabs'), grid = pane.children.at(-1).children[0]
        assert.equal(row.props.key, 'tabs')
        assert.equal(row.props.flexDirection, 'row')
        assert.equal(row.props.gap, 1)
        assert.deepEqual(row.children.map(b => [b.props.key, b.props.label]),
          tabs.map(t => ['tab-' + t, cols === 36 && t === 'Suggested' ? 'Picks' : t]))
        assert.equal(grid.props.key, 'submenu')
        assert.equal(grid.props.flexDirection, 'column')
        assert.deepEqual(grid.children.map(r => [r.props.key, r.props.flexDirection, r.props.gap, r.children.length]),
          [['submenu-1', 'row', 1, 4], ['submenu-2', 'row', 1, 4]])
        const width = Math.min(340, Math.max(6, Math.floor((cols - 3) / 4)) * 7)
        const subs = grid.children.flatMap(r => r.children)
        const shorts = cols === 36 ? { 'sub-web': 'Web', 'sub-more': 'More' } : cols === 48 ? { 'sub-more': 'More' } : {}
        assert.deepEqual(subs.map(b => [b.props.key, b.props.label]), sections.map(([key, full]) => [key, shorts[key] ?? full]))
        for (const b of [...row.children, ...subs]) {
          assert.equal(b.type, 'Button')
          if (surface === 'desktop') {
            assert.equal(b.props.plain, true)
            const [holder] = b.children
            assert.deepEqual(b.children.map(n => n.type), ['Box'])
            assert.deepEqual(holder.children.map(n => n.type), ['Svg'])
            assert.deepEqual([holder.props.height, holder.props.flexShrink, holder.props.overflow], [1, 0, 'hidden'])
            const svg = holder.children[0].props
            assert.deepEqual([svg.width, svg.height, svg.alt], [width, 20, b.props.label])
            const tab = b.props.key.startsWith('tab-')
            const label = b.props.label
            const size = Number(/<text\b[^>]*\bfont-size="(\d+)"/.exec(svg.source)?.[1])
            const start = tab ? 12 : 11
            assert.ok(size >= 9 && size <= start, `${cols} columns: ${label} at ${size}px`)
            assert.ok(label.length * size * 0.6 + 12 <= svg.width, `${cols} columns: ${label} exceeds ${svg.width}px`)
            assert.ok(svg.source.includes(`>${label}</text>`))
            if (['Picks', 'Web', 'More'].includes(label)) assert.equal(size, 9)
            else if (size < start) assert.ok(label.length * (size + 1) * 0.6 + 12 > svg.width)
            if (tab) assert.doesNotMatch(svg.source, /<rect[^>]* fill="(?!none")/)
            else assert.ok(svg.source.includes('rx="10"'))
          } else {
            assert.deepEqual(b.children, [])
            assert.equal(b.props.variant, ['tab-Lookups', 'sub-social'].includes(b.props.key) ? 'primary' : 'secondary')
          }
        }
      }
      for (const [key] of sections) {
        await button(pane, key).onPress()
        pane = await draw()
        inspect(pane)
        for (const item of pane.children.at(-1).children[0].children.flatMap(r => r.children)) {
          const selected = item.props.key === key
          if (surface === 'desktop') {
            const pair = lib.PILL_COLOURS.amber[selected ? 'selected' : 'tinted'].dark
            assert.ok(item.children[0].children[0].props.source.includes(`--fill:${pair[0]};--ink-pill:${pair[1]}`))
          } else assert.equal(item.props.variant, selected ? 'primary' : 'secondary')
        }
        if (key === 'sub-prism') {
          // Run opens the drawer; an empty box is then named beside Run (a phone has none, so Claude is asked to ask).
          await button(pane, 'prism-creators').onPress()
          assert.equal(w.submits.length, 0)
          await button(await draw(), 'prism-creators').onPress()
          pane = await draw()
          inspect(pane)
          const last = byKey(pane, 'inside-prism-creators').children.at(-1)
          assert.equal(last.type, 'Text')
          assert.deepEqual(last.children, [surface === 'mobile' ? lib.SENT : 'Fill in: Topic.'])
          assert.equal(last.props.color, surface === 'mobile' ? 'success' : 'warning')
          assert.equal(w.submits.length, surface === 'mobile' ? 1 : 0)
          await button(pane, 'open-prism-creators').onPress()
          pane = await draw()
        }
      }
      await button(pane, 'sub-prism').onPress()
      for (const tab of tabs.slice(1)) {
        await button(await draw(), 'tab-' + tab).onPress()
        pane = await draw()
        inspect(pane)
        if (surface !== 'desktop') assert.equal(button(pane, 'tab-' + tab).variant, 'primary')
        if (tab === 'Settings') {
          await button(pane, 'help-toggle').onPress()
          inspect(await draw())
        }
      }
      await button(pane, 'tab-Lookups').onPress()
      assert.equal(button(await draw(), 'prism-lookup').key, 'prism-lookup')
      await button(await w.draw('terminal', { plugin: 'sc' }), 'sc-open').onPress()
      assert.equal(button(await draw(), 'prism-lookup').key, 'prism-lookup')
    }
  } },
  { id: 'M2b-mod-cap-boundaries', desc: 'Both Prism labels, fallback, exhausted limits and a third range-less row', async fn() {
    const noRange = { ...costs, 'GET prism/creator-card': { range: null } }
    for (const [limit, spent, price] of [[3000, 2, 'up to 2,998 cr'], [20, null, 'up to 500 cr · default cap'],
      [500, 500, 'limit reached'], [500, 501, 'limit reached']]) {
      const w = await world({ files: { ...files, 'plugin/hooks/costs.json': JSON.stringify(noRange),
        'revxl/socialcrawl-budget.json': JSON.stringify({ sessionBudget: limit }),
        'revxl/sessions/socialcrawl-s1.json': JSON.stringify({ spent }) } })
      const draw = () => w.run('Pane', { surface: 'desktop', props: { bodyColumns: 100 } })
      await button(await draw(), 'sub-prism').onPress()
      let pane = await draw()
      for (const [key, name] of [['prism-creators', 'Find creators'], ['prism-discover', 'Discover across platforms']]) {
        pane = await openAndFill(draw, key, 'two words')
        const pick = button(pane, key)
        assert.equal(pick.label, 'Run')
        assert.equal(drawing(byKey(pane, 'row-' + key)).alt, name + ', ' + price)
        const before = w.submits.length
        await pick.onPress()
        pane = await draw()
        if (price === 'limit reached') {
          assert.equal(w.submits.length, before)
          assert.deepEqual(byKey(pane, 'inside-' + key).children.at(-1).children, ["This session's credit limit is used up, so this can't run from here. Raise the limit in Settings."])
        } else {
          const n = spent === null ? 500 : 2998
          assert.equal(w.submits.length, before + 1)
          assert.ok(w.submits.at(-1).text.includes('priced ' + price.split(' · ')[0] + ':'))
          assert.ok(w.submits.at(-1).text.includes('?query=two%20words&max_credits=' + n + '.'))
        }
      }
      const before = w.submits.length
      await button(await openAndFill(draw, 'prism-creator-card', '@nike'), 'prism-creator-card').onPress()
      assert.deepEqual(byKey(await draw(), 'inside-prism-creator-card').children.at(-1).children, [lib.NO_PRICE])
      assert.equal(w.submits.length, before)
    }
    assert.equal(lib.capOf('GET prism/creators', 3, 0.5).n, 2)
  } },
  { id: 'M2a-mod-H22', desc: 'A scroll retries the failed package read without a press or invalidation', async fn() {
    const w = await world({ files: { ...files } })
    const draw = offset => w.run('Pane', { surface: 'terminal', props: { bodyColumns: 60, scroll: { offset } } })
    await button(await draw(0), 'sub-combos').onPress()
    assert.ok(JSON.stringify(await draw(0)).includes("The research packages couldn't be read."))
    w.files[packages] = JSON.stringify({ rows: [{ id: 'sample', options: [{ id: 'one', label: 'One call', quote: { low: 1 }, ceiling: 1 }] }] })
    assert.equal(button(await draw(1), 'open-sample:one').label, '▸ One call · 1 cr')
  } },
  { id: 'M2a-mod-gated-prices', desc: 'Social More rows and every gated ceiling use the live ranges', async fn() {
    const w = await world({ files })
    const draw = () => w.run('Pane', { surface: 'terminal', props: { bodyColumns: 60 } })
    await button(await draw(), 'sub-social').onPress()
    for (const [group, key, price] of [
      ['Instagram', 'more-get-instagram-media-transcript', '10–59 cr · varies'],
      ['Facebook ads', 'more-get-facebook-post-transcript', '10–64 cr · varies'],
    ]) {
      await button(await draw(), 'more-' + group).onPress()
      assert.ok(button(await draw(), 'open-' + key).label.endsWith(' · ' + price))
    }
    for (const call of Object.keys(costs._gated)) {
      const row = lib.moreOf(costs, [call.split(' ')[1].split('/')[0]]).find(r => r.call === call)
      const [, low, high] = /^(\d+)(?:–(\d+))? cr(?: · varies)?$/.exec(row.price)
      assert.ok(Number(high ?? low) >= costs[call].range[1], call)
    }
  } },
]
