import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const API_HOST = ['social', 'crawl.dev'].join('')

const root = 'revxl'
const state = root + '/sessions/socialcrawl-s1.json'
const record = root + '/socialcrawl-calls.jsonl'
const below = { type: 'Text', children: ['lower band'] }
const now = Date.UTC(2026, 9, 15, 12, 3)
const line = (extra = {}) => JSON.stringify({ sid: 's1', ts: new Date(now - 180000).toISOString(),
  paths: ['/v1/tiktok/search/users'], worst: 1, limit: 500, decision: 'pass', ...extra })
let generation = 0

// Load the registered handlers afresh for each world, including their module-lifetime switches.
export async function world({ files = {}, stored, home = 'home', runProcess } = {}) {
  const src = readFileSync(new URL('../hooks/mod/register.tsx', import.meta.url), 'utf8')
  const lib = new URL('../hooks/mod/lib.ts', import.meta.url).href
  const js = stripTypeScriptTypes(src).replaceAll("from './lib'", 'from ' + JSON.stringify(lib))
  const { register } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64') + '#' + ++generation)
  const hooks = new Map(), commands = [], reads = [], sets = [], redraws = [], opens = [], writes = []
  const elements = Object.fromEntries(['Box', 'Text', 'Svg', 'Button', 'Select', 'Input'].map(type =>
    [type, ({ children = [], ...props }) => ({ type, props, children })]))
  const submits = []
  const $ = {
    process: { run: runProcess },
    prompt: { submit: async request => { submits.push(request); return {} } },
    env: { get: async name => name === 'SC_REVXL_HOME' ? (home && root) : home },
    session: { id: async () => 's1' }, plugin: { root: 'plugin' },
    fs: {
      exists: async path => Object.hasOwn(files, path),
      read: async (path, options) => {
        if (typeof files[path] !== 'string') throw new Error('read refused')
        return options?.as === 'bytes' ? { base64: Buffer.from(files[path]).toString('base64') } : files[path]
      },
      stat: async () => { throw new Error('no record stat') },
      write: async path => { writes.push(path); throw new Error('write refused') },
    },
    clock: { now: async () => now, after: () => {}, every: () => {} },
    store: { get: async key => { reads.push(key); return stored }, set: async (key, v) => { sets.push([key, v]); stored = v } },
    command: { register: async ({ name }) => { commands.push(name) } },
    ui: { resolve: () => elements, open: e => opens.push(e), invalidate: target => redraws.push(target) },
  }
  register((name, filter, handler) => {
    hooks.set(filter.command ?? filter.component ?? name, handler ?? filter)
    return { catch() {} }
  })
  const run = (name, event = {}, next = async () => below) => hooks.get(name)($, event, next)
  const draw = (surface = 'desktop', event = {}) => run('AbovePrompt', { surface, props: { bodyColumns: 20 }, plugin: 'sc', ...event })
  return { files, commands, reads, sets, redraws, opens, writes, submits, run, draw,
    command: args => run('socialcrawl-band', { args }).then(r => r.text) }
}

function nodes(tree, type) {
  if (typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...tree.children.flatMap(child => nodes(child, type))]
}
export function button(tree, key) {
  const found = nodes(tree, 'Button').find(n => n.props.key === key)
  assert.ok(found, 'missing button ' + key)
  return found.props
}
const fixture = (name, fn) => ({ id: 'M1-mod-' + name, desc: name.replaceAll('-', ' '), fn })

export default [
  fixture('column-sources', async () => {
    const lib = await import('../hooks/mod/lib.ts')
    assert.equal(typeof lib.bandColumns, 'function')
    const rows = lib.callRows([line({ decision: 'deny' }), ...Array(6).fill(line())].join('\n'), 's1')
    const columns = (snap, fail, last) => lib.bandColumns(500, false, rows, false, snap, fail, last, 0, now)
    const paid = columns({ balance: 4210, at: now - 120000 }, null, lib.newestFor(line(), 's1'))
    assert.deepEqual(paid.map(lib.columnText), [
      'Session limit: 500 cr · change: Limit button', 'Calls: 6 · 1 refused', 'Account balance: 4,210 cr · checked 2 min ago',
      'Last call: TikTok search · 1 cr · 3 min ago', 'Counted in full: 0 · all settled',
    ])
    const path = 'long-<&>-unlisted-endpoint'
    const denied = columns(null, 'no-key', lib.newestFor(line({ decision: 'deny', kind: 'over-limit', paths: ['/v1/' + path] }), 's1'))
    assert.equal(lib.columnText(denied[2]), 'Account balance: unavailable · no usable SocialCrawl key found')
    assert.equal(lib.columnText(denied[3]), 'Last call: ' + path + ' · refused: over the limit')
    assert.equal(denied[3].warn, true)
    const strip = lib.detailStrip(denied)
    assert.ok(strip.alt.includes(path))
    assert.ok(strip.source.includes('long-&lt;&amp;&gt;-unlis…'))
    assert.match(strip.source, /fill="var\(--warn,[^"]+"[^>]*>refused: over the l…</)
  }),
  ...['desktop', 'terminal'].map(surface => fixture('toggle-' + surface, async () => {
    const w = await world({ files: { [state]: '{"spent":6}', [record]: line({ decision: 'deny', kind: 'over-limit' }) + '\n' + line() } })
    let frame = await w.draw(surface)
    assert.equal(frame.children.length, 1)
    const desktop = surface === 'desktop'
    if (desktop) assert.match(nodes(frame, 'Svg')[0].props.source, /height="26"/)
    assert.equal(button(frame, 'sc-details').label, 'Details')
    await button(frame, 'sc-details').onPress()
    frame = await w.draw(surface)
    assert.equal(button(frame, 'sc-details').label, 'Compact')
    const lines = ['Session limit: 500 cr · change: Limit button', 'Calls: 1 · 1 refused', 'Account balance: not checked yet',
      'Last call: TikTok search · 1 cr · 3 min ago', 'Counted in full: 0 · all settled']
    if (desktop) {
      assert.equal(frame.children.length, 2)
      const { type, props } = frame.children[1]
      assert.equal(type, 'Svg')
      assert.deepEqual([props.width, props.height], [720, 64])
      assert.match(props.source, /viewBox="0 0 720 64"/)
      assert.equal(props.alt, lines.join('; ') + '.')
    } else {
      assert.deepEqual(frame.children.slice(1).map(c => [c.type, c.children[0]]), lines.map(l => ['Text', l]))
    }
    await button(frame, 'sc-details').onPress()
    frame = await w.draw(surface)
    assert.equal(frame.children.length, 1)
    assert.equal(button(frame, 'sc-details').label, 'Details')
    assert.deepEqual(w.redraws, ['ui.render', 'ui.render'])
    assert.deepEqual([...w.writes, ...w.sets], [])
  })),
  fixture('narrow-frame', async () => {
    const w = await world({ files: { [state]: '{"spent":0}' } })
    const frame = await w.draw()
    assert.equal(frame.type, 'Box')
    assert.deepEqual(frame.props, { key: 'sc-band', flexDirection: 'column', borderStyle: 'round', borderColor: 'claude', paddingX: 1, gap: 0 })
    const [line] = frame.children
    assert.equal(line.props.flexWrap, 'wrap')
    const [status, buttons] = line.children
    assert.deepEqual([status.props.flexShrink, status.props.minWidth], [1, 26])
    assert.deepEqual([buttons.props.flexGrow, buttons.props.flexShrink, buttons.props.justifyContent], [1, 0, 'flex-end'])
    assert.deepEqual(buttons.children.map(c => [c.props.key, c.props.plain]), [['sc-limit', true], ['sc-open', true], ['sc-details', true]])
  }),
  fixture('wake-prompt', async () => {
    const w = await world()
    await w.run('prompt.submit', { origin: { kind: 'plugin' }, text: 'research something' })
    assert.equal(await w.draw(), below)
    await w.run('prompt.submit', { origin: { kind: 'plugin' }, text: 'try SOCIAL-CRAWL' })
    assert.equal((await w.draw()).props?.key, 'sc-band')
    assert.deepEqual(w.redraws, ['ui.render'])
    assert.deepEqual(w.writes, [])
  }),
  fixture('wake-free-bash', async () => {
    const w = await world()
    await w.run('tool.call', { command: 'curl https://' + API_HOST.toUpperCase() + '/v1/account/balance' }, async () => {
      assert.equal((await w.draw()).props?.key, 'sc-band')
      return { deny: 'refused' }
    })
    assert.deepEqual(w.redraws, ['ui.render'])
    assert.deepEqual(w.writes, [])
  }),
  fixture('wake-paid-after-reload', async () => {
    const w = await world({ files: { [record]: line(), [state]: '{"spent":1}' } })
    assert.equal((await w.draw()).props.key, 'sc-band')
    delete w.files[state]
    delete w.files[record]
    assert.equal((await w.draw()).props?.key, 'sc-band')
    assert.deepEqual(w.writes, [])
  }),
  fixture('setup-files-alone', async () => {
    const w = await world({ files: { 'home/.claude/socialcrawl-superengine/.superengine': '', 'home/.config/socialcrawl/api_key': '' } })
    assert.equal(await w.draw(), below)
    assert.deepEqual(w.writes, [])
  }),
  fixture('plugin-and-chained-mounts', async () => {
    const w = await world({ files: { [record]: line() } })
    const frame = await w.draw()
    assert.equal(frame.props.borderStyle, 'round')
    assert.equal(frame.props.key, 'sc-band')
    assert.ok(!frame.children.includes(below))
    const chain = await w.draw('desktop', { plugin: undefined })
    assert.equal(chain.props.flexDirection, 'column')
    assert.equal(chain.children.length, 2)
    assert.deepEqual(chain.children[0].props, frame.props)
    assert.equal(chain.children[1], below)
  }),
  fixture('band-mode', async () => {
    for (const stored of ['on', 'off', undefined, 'garbage']) {
      const w = await world({ stored })
      await w.run('session.start')
      assert.deepEqual(w.commands, ['socialcrawl-budget', 'socialcrawl-band'])
      assert.equal((await w.draw()) !== below, stored === 'on')
      const current = stored === 'on' ? 'Always on' : stored === 'off' ? 'Off' : 'Auto'
      assert.equal(await w.command('?'), 'Use /socialcrawl-band auto, on or off. Now: ' + current + '.')
      assert.equal(await w.command(' ON '), 'SocialCrawl band: Always on.')
      assert.notEqual(await w.draw(), below)
      assert.equal(await w.command('auto'), 'SocialCrawl band: Auto.')
      assert.equal(await w.draw(), below)
      await w.run('prompt.submit', { text: 'SocialCrawl', origin: { kind: 'composer' } })
      assert.notEqual(await w.draw(), below)
      assert.equal(await w.command('Off'), 'SocialCrawl band: Off.')
      assert.equal(await w.draw(), below)
      assert.deepEqual(w.reads, ['band-mode'])
      assert.deepEqual(w.sets, ['on', 'auto', 'off'].map(v => ['band-mode', v]))
      assert.deepEqual(w.redraws, Array(4).fill('ui.render'))
    }
    const w = await world({ home: '', stored: 'on' })
    await w.run('session.start')
    assert.equal(await w.draw(), below)
  }),
  fixture('unknown-and-missing', async () => {
    const w = await world({ stored: 'on', files: { [state]: null, [record]: null } })
    await w.run('session.start')
    await button(await w.draw(), 'sc-details').onPress()
    const frame = await w.draw()
    const [dial, strip] = nodes(frame, 'Svg').map(n => n.props)
    assert.match(dial.source, />not checked yet</)
    assert.equal(dial.source.split('<circle').length - 1, 1)
    assert.equal(dial.alt, 'not checked yet; Usage: not checked yet')
    for (const label of ['Session limit', 'Calls', 'Last call', 'Counted in full']) {
      assert.ok(strip.alt.includes(label + ': not checked yet'))
    }
    await button(frame, 'sc-limit').onPress()
    const pane = () => w.run('Pane', { surface: 'terminal', props: {} })
    assert.deepEqual((await pane()).children, ["SocialCrawl couldn't draw this pane. Close and reopen it."])
    w.files[state] = '{"spent":20,"full":2}'
    w.files[root + '/socialcrawl-budget.json'] = '{"sessionBudget":500}'
    assert.ok(nodes(await pane(), 'Text').some(n => n.children.includes('20 of 500 cr counted')))
    const recordOnly = nodes(await w.draw(), 'Svg').map(n => n.props.alt)
    assert.match(recordOnly[0], /^480 of 500 credits left/)
    assert.match(recordOnly[1], /Calls: not checked yet;.*Last call: not checked yet; Counted in full: 2 · still counted in full/)
    delete w.files[root + '/socialcrawl-budget.json']
    const statusText = async () => nodes((await w.draw('terminal')).children[0], 'Text').map(n => n.children[0]).join('')
    for (const bad of [null, '', '{', '{}', '{"spent":-1}', '{"spent":1.5}', '{"spent":"0"}']) {
      w.files[state] = bad
      if (bad !== null) delete w.files[record]
      assert.equal(await statusText(), '░'.repeat(10) + ' not checked yet · Usage: not checked yet')
    }
    delete w.files[state]
    assert.match(await statusText(), /0 cr counted this session/)
    const empty = nodes(await w.draw(), 'Svg')[1].props.alt
    for (const part of ['Session limit: automatic cap', 'Calls: 0 · 0 refused', 'Last call: none yet', 'Counted in full: 0 · all settled']) assert.ok(empty.includes(part))
  }),
  fixture('limit-opens-settings', async () => {
    const w = await world({ files: { [record]: line() } })
    await button(await w.draw(), 'sc-limit').onPress()
    assert.deepEqual(w.opens, [{ id: 'sc-pane', title: 'SocialCrawl' }])
    const pane = await w.run('Pane', { surface: 'terminal', props: {} })
    assert.equal(button(pane, 'tab-Settings').variant, 'primary')
    assert.deepEqual(w.writes, [])
  }),
]
