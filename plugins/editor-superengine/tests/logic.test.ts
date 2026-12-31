import { test, expect } from 'claude-code/testing'
import {
  normPath, folderKey, homeDir, videosDir, reelNames, isReelName, reelOf, cockpit, openSends, probeOf, act, fill, parseJson,
  ok, missing, unreadable, STAGES, PARTS, stepOf, LABELS, TOGGLE, BOARDS, BATON_NONE, BATON_UNREAD, MASTER, type ActionId, type Entry,
} from '../hooks/mod/logic'
import { NOW, DAY, f, json, dir, reel, inputOf, reelIn, list, REEL_018, REEL_020, WALK, walk, CONFIG_FILE, type Tree } from './fixtures/reels'
import { MERGED_REEL, MERGED_STEPS, mergedReel } from './fixtures/merged-reel'

const view = (tree: Tree, o: Parameters<typeof inputOf>[1] = {}, picked?: string) => cockpit(inputOf(tree, o), picked)
const reelView = (tree: Tree, name: string, o: { baseline?: number; acked?: Record<string, number>; probe?: any } = {}) =>
  reelOf(reelIn(tree, name, o.probe), NOW, o.baseline, o.acked ?? {})
const names = (past: boolean[]) => PARTS.filter((_, i) => past[i]).map(s => s.name)

test('Record: RAW.mp4 at the top, one raw video or several raw videos; no take stays at Record', () => {
  for (const files of [{ 'RAW.mp4': f(1) }, { 'raw/x.mp4': f(1) }, { 'raw/x.mp4': f(1), 'raw/y.MOV': f(1) }]) {
    const r = reelView(reel('new', files), 'new')
    expect(r.past[0]).toBe(true)
    expect(PARTS[r.part]!.name).toBe('Cut')
  }
  expect(reelView({ 'videos/new/': dir }, 'new').past[0]).toBe(false)
  expect(reelView(reel('new', { 'RAW.mp4.prev': f(1), 'raw/x.mp4.tmp': f(1) }), 'new').past[0]).toBe(false)
})

test('paths: normPath, folderKey and homeDir', () => {
  expect(normPath('C:\\Users\\user\\ws\\')).toBe('C:/Users/user/ws')
  expect(normPath('/c/Users/user')).toBe('C:/Users/user')
  expect(folderKey('D:\\Clients\\Reel Studio')).toBe('d:/clients/reel studio')
  expect(homeDir({ USERPROFILE: 'C:\\Users\\user' })).toBe('C:/Users/user')
  expect(homeDir({})).toBeUndefined()
})

test('config: paths.videos, else videos; a missing, broken or unsafe value falls back to videos', () => {
  const cfg = (v: unknown) => ok({ paths: { videos: v } })
  expect(videosDir(missing())).toBe('videos')
  expect(videosDir(unreadable('EBUSY'))).toBe('videos')
  expect(videosDir(parseJson(ok('{not json')))).toBe('videos')
  expect(videosDir(ok(null))).toBe('videos')
  expect(videosDir(ok({ paths: 'x' }))).toBe('videos')
  expect(videosDir(cfg('clips'))).toBe('clips')
  expect(videosDir(cfg('media\\reels'))).toBe('media/reels')
  // read as board_sync.py reads it (PurePosixPath): empty and . segments drop out
  expect(videosDir(cfg('./clips'))).toBe('clips')
  expect(videosDir(cfg('clips/'))).toBe('clips')
  expect(videosDir(cfg('a//b'))).toBe('a/b')
  expect(videosDir(cfg('a/./b'))).toBe('a/b')
  for (const bad of ['', '/abs', '/x', '//x', 'C:/x', 'C:/videos', 'c:videos', '../x', '../videos', 'a/../b', '.', './', 5, null])
    expect(videosDir(cfg(bad))).toBe('videos')
})

test('reels: real folders with a name a board can open; junk, dot folders, links and files are not reels', () => {
  const tree: Tree = {
    'videos/reel-021/raw/a.mp4': f(1), 'videos/My Reel 2/': dir, 'videos/a_b.c/': dir,
    'videos/.hidden/': dir, 'videos/ends./': dir, 'videos/ends /': dir, 'videos/bad*name/': dir, [`videos/${'x'.repeat(121)}/`]: dir,
    'videos/-dash/': dir, 'videos/linked/': { link: true }, 'videos/loose-file.mp4': f(1),
  }
  expect(reelNames(ok(list(tree, 'videos')!))).toEqual(['My Reel 2', 'a_b.c', 'reel-021'])
  expect(isReelName('x'.repeat(120))).toBe(true)
  expect(reelNames(missing())).toEqual([])
  expect(reelNames(unreadable('EBUSY'))).toEqual([])
})

test('REEL-018 and REEL-020 shapes (old per-board folders): discovered without a throw; only Record, and Master for REEL-018 by its ruled name', () => {
  const tree = { ...REEL_018, ...REEL_020 }
  const input = inputOf(tree)
  expect(input.reels.map(r => r.name)).toEqual(['reel-018', 'reel-020'])
  const r18 = reelOf(input.reels[0]!, NOW, undefined, {}), r20 = reelOf(input.reels[1]!, NOW, undefined, {})
  expect(names(r18.past)).toEqual(['Record', 'Cut', 'Listen', 'Pick the pictures', 'Opening look', 'Watch it move', 'Sound', 'Final video'])   // later proof
  expect(names(r20.past)).toEqual(['Record'])
  expect([r18.cur, r20.cur]).toEqual([6, 1])
  expect([r18.idle, r20.idle]).toEqual([true, true])
  expect(names(reelView(REEL_018, 'reel-018', { probe: { 'REEL-018 Master - 10.07.26.mp4': 'video' } }).past)).toContain('Final video')
  expect(names(reelView(REEL_018, 'reel-018', { probe: { 'REEL-018 Master - 10.07.26.mp4': 'novideo' } }).past)).toEqual(['Record'])
  // Old Send files never open a Send, whatever the baseline.
  expect(reelView(tree, 'reel-018', { baseline: 0 }).sends).toEqual([])
  expect(reelView(tree, 'reel-020', { baseline: 0 }).sends).toEqual([])
  const v = cockpit(input)
  expect(v.state).toBe('nothing')   // both idle, none picked
  expect(v.latest).toEqual(['reel-020', 'reel-018'])
  expect(cockpit(input, 'reel-018').baton).toBe('Your turn: post (reel-018)')
})

test('stages: 0.2.0-named reels walk every stage; the current one is the first not done, Grade skipped', () => {
  for (const [name, , cur] of WALK) {
    const r = reelView(walk(WALK.findIndex(w => w[0] === name)), name)
    expect([name, r.cur]).toEqual([name, cur])
    expect(r.done.slice(0, cur).filter((d, i) => !d && !STAGES[i]!.optional)).toEqual([])
    expect(r.past[3]).toBe(false)   // no Grade Send in the walk
  }
  // an empty reel folder is a reel at Record, with no activity
  const empty = reelView({ 'videos/new/': dir }, 'new')
  expect([empty.cur, empty.activity, empty.idle]).toEqual([0, undefined, true])
})

test('Grade is optional: never current, never blocks Master; its Send marks it done', () => {
  const files = WALK[6]![1]
  expect(reelView(reel('g', files), 'g').cur).toBe(6)
  const graded = reelView(reel('g', { ...files, 'grade-selection.json': f(1) }), 'g')
  expect([graded.done[3], graded.cur]).toEqual([true, 6])
  expect(PARTS[reelView(reel('g', { ...WALK[7]![1] }), 'g').part]!.name).toBe('Post')
})

test('Motion: a recording alone leaves every later stage unticked', () => {
  const r = reelView(reel('new', { 'RAW.mp4': f(1) }), 'new')
  expect(PARTS[r.part]!.name).toBe('Cut')
  expect(names(r.past)).toEqual(['Record'])
})

test('Motion: a sent beat map with no scenes stays at Motion and a re-Send with a scene reopens Look', () => {
  const tree = walk(4), path = 'videos/r4/sketches.state.json'
  delete tree[path]
  for (const beats of [[], [{ scene: null }, {}]]) {
    tree['videos/r4/beat-map.state.json'] = json(1, { sent_at: 0, beats })
    const r = reelView(tree, 'r4')
    expect(r.past[5]).toBe(true)
    expect(r.past[6]).toBe(false)
    expect(PARTS[r.part]!.name).toBe('Watch it move')
  }
  tree[path] = json(1, {})
  expect(reelView(tree, 'r4').past[5]).toBe(true)
  delete tree[path]
  tree['videos/r4/beat-map.state.json'] = json(0, { sent_at: 'later', beats: [{ scene: null }, { scene: 'title' }] })
  expect(reelView(tree, 'r4').past[5]).toBe(false)
  expect(PARTS[reelView(tree, 'r4').part]!.name).toBe('Watch it move')   // no opening looks were drawn: that part does not apply
  tree[path] = json(1, {})
  expect(PARTS[reelView(tree, 'r4').part]!.name).toBe('Opening look')
})

test('Look: missing or malformed beat plans do not replace locked sketches', () => {
  const tree = walk(4)
  delete tree['videos/r4/sketches.state.json']
  delete tree['videos/r4/beat-map.state.json']
  expect(reelView(tree, 'r4').past[5]).toBe(false)
  for (const state of [null, [], {}, { sent_at: null, beats: [] }, { beats: [] }, { sent_at: 'now' },
    { sent_at: 'now', beats: {} }, { sent_at: 'now', beats: [null] },
    ...['title', false, 0, ''].map(scene => ({ sent_at: 'now', beats: [{ scene }] }))]) {
    tree['videos/r4/beat-map.state.json'] = json(1, state)
    expect(reelView(tree, 'r4').past[5]).toBe(false)
  }
  tree['videos/r4/sketches.state.json'] = json(1, { locked_at: 'now' })
  expect(reelView(tree, 'r4').past[5]).toBe(true)
})

test('Motion: all Leave it sections and a selection at least as new as the review; Look alone does not approve motion', () => {
  const tree = walk(5), selection = 'videos/r5/motion-review-selection.json'
  expect(names(reelView(tree, 'r5').past)).toContain('Opening look')
  expect(reelView(tree, 'r5').past[6]).toBe(true)
  tree[selection] = json(3, { sections: [{ leave: true }] })
  expect(reelView(tree, 'r5').past[6]).toBe(false)
  tree[selection] = json(2, { sections: [{ leave: true }] })
  expect(reelView(tree, 'r5').past[6]).toBe(true)
  for (const sections of [[{ leave: true }, { leave: false }], [{ leave: 1 }], [null], 'bad']) {
    tree[selection] = json(1, { sections })
    expect(reelView(tree, 'r5').past[6]).toBe(false)
  }
  delete tree[selection]
  expect(PARTS[reelView(tree, 'r5').part]!.name).toBe('Watch it move')
})

test('Look: unreadable sketches still block a sent beat map with no scenes', () => {
  const tree = walk(4), path = 'videos/r4/sketches.state.json'
  tree['videos/r4/beat-map.state.json'] = json(1, { sent_at: 'now', beats: [{ scene: null }] })
  tree[path] = f(1, { busy: true })
  expect(reelView(tree, 'r4').past[5]).toBe(false)
  tree[path] = f(1, { text: 'bad JSON' })
  expect(reelView(tree, 'r4').past[5]).toBe(false)
  const unread = reelIn(tree, 'r4')
  unread.lists.root = unreadable('EBUSY')
  unread.json['sketches.state.json'] = missing()
  expect(reelOf(unread, NOW, undefined, {}).past[5]).toBe(false)
})

test('Sound: a voice-only final mix alone completes Sound; temporary mixes do not', () => {
  expect(reelView(reel('voice', { 'sound/final.mp4': f(1) }), 'voice').past[7]).toBe(true)
  expect(reelView(reel('voice', { 'sound/final.mp4.tmp': f(1), 'sound/final.mp4.prev': f(1) }), 'voice').past[7]).toBe(false)
})

test('Ear pass: a selection counts only after an equal or newer EDL or cuts file', () => {
  const tree = { ...walk(2), ...reel('r2', { 'tweak-selection.json': f(1), 'work/cuts.json': f(2) }) }
  expect(reelView(tree, 'r2').past[2]).toBe(false)
  expect(PARTS[reelView(tree, 'r2').part]!.name).toBe('Listen')
  for (const file of ['work/edl.json', 'work/cuts.json']) {
    for (const age of [1, 0]) {
      const applied = { ...tree, ...reel('r2', { [file]: f(age) }) }
      expect(reelView(applied, 'r2').past[2]).toBe(true)
    }
  }
})

test('Master: the ruled name directly in renders/, .mp4, more than 0 bytes, not "no video"; nothing else lights it', () => {
  const base = WALK[6]![1]
  const master = (files: Record<string, any>, probe: any = {}) => reelView(reel('m', { ...base, ...files }), 'm', { probe }).past[8]
  expect(master({ 'renders/m Master - 11.03.26.mp4': f(1) })).toBe(true)
  expect(master({ 'renders/M MASTER - 11.03.26.MP4': f(1) })).toBe(true)
  expect(master({ 'renders/Any Name Master - 01.02.26.mp4': f(1) }, { 'Any Name Master - 01.02.26.mp4': 'video' })).toBe(true)
  expect(master({ 'renders/m Master - 11.03.26.mp4': f(1) }, { 'm Master - 11.03.26.mp4': 'unknown' })).toBe(true)
  expect(master({ 'renders/m Master - 11.03.26.mp4': f(1) }, { 'm Master - 11.03.26.mp4': 'novideo' })).toBe(false)
  expect(master({ 'renders/m Master - 11.03.26.mp4': f(1, { size: 0 }) })).toBe(false)
  expect(master({ 'renders/m Master - 11.03.26.mov': f(1) })).toBe(false)
  expect(master({ 'renders/m Master mastered - 11.03.26.mp4': f(1) })).toBe(false)
  expect(master({ 'renders/master-x.mp4': f(1) })).toBe(false)
  expect(master({ 'work/renders/master-x.mp4': f(1), 'work/renders/m Master - 11.03.26.mp4': f(1) })).toBe(false)
  expect(master({ 'raw/m Master - 11.03.26.mp4': f(1) })).toBe(false)
  expect(master({ 'renders/review/m Master - 11.03.26.mp4': f(1) })).toBe(false)
  expect(master({ 'renders/m Master - 11.03.26.mp4.tmp': f(1) })).toBe(false)
  expect(MASTER.test('REEL-018 Master - 10.07.26.mp4')).toBe(true)
})

test('beat map and motion: the state JSON must parse to an object and carry sent_at / locked_at; an unreadable one is not done', () => {
  const at = (files: Record<string, any>) => reelView(reel('b', { ...WALK[3]![1], ...files }), 'b')
  expect(at({ 'beat-map.state.json': json(1, { sent_at: null }) }).past[4]).toBe(false)
  expect(at({ 'beat-map.state.json': json(1, { sent: true }) }).past[4]).toBe(false)
  expect(at({ 'beat-map.state.json': json(1, [1]) }).past[4]).toBe(false)
  expect(at({ 'beat-map.state.json': f(1, { text: '{"sent_at": "x"' }) }).past[4]).toBe(false)
  const busy = at({ 'beat-map.state.json': f(1, { busy: true }) })
  expect([busy.past[4], busy.unread]).toEqual([false, true])
  expect(at({ 'beat-map.state.json': json(1, { sent_at: 0 }) }).past[4]).toBe(true)
  expect(at({ 'beat-map.state.json': json(1, { sent_at: 'x' }), 'sketches.state.json': json(1, { locked_at: '' }) }).past[5]).toBe(false)
  expect(at({ 'beatmap.state.json': json(1, { sent_at: 'x' }) }).past[4]).toBe(false)   // the old name
})

test('*.tmp and *.prev are never artifacts and never activity', () => {
  const r = reelView(reel('t', { 'raw/take.mp4': f(20), 'sound-selection.json.tmp': f(0), 'beat-map.state.json.prev': f(0), 'work/edl.json.tmp': f(0) }), 't')
  expect(r.cur).toBe(1)
  expect(r.past[7]).toBe(false)
  expect(r.activity).toBe(NOW - 20 * DAY)
  expect(r.idle).toBe(true)
})

test('idle: newest file in the reel, raw/, work/, renders/ older than 7 days; the current reel is the newest active one or the picked one', () => {
  const tree: Tree = {
    ...reel('old', { 'raw/a.mp4': f(8) }), ...reel('recent', { 'raw/a.mp4': f(6) }), ...reel('newest', { 'raw/a.mp4': f(10), 'renders/x.txt': f(2) }),
    ...reel('deep', { 'raw/a.mp4': f(30), 'sketches/new.html': f(0) }),   // a subfolder the rules don't list: not activity
  }
  expect(reelView(tree, 'old').idle).toBe(true)
  expect(reelView(tree, 'recent').idle).toBe(false)
  expect(reelView(tree, 'newest').activity).toBe(NOW - 2 * DAY)
  expect(reelView(tree, 'deep').idle).toBe(true)
  expect(view(tree).reel).toBe('newest')
  expect(view(tree, {}, 'old').reel).toBe('old')   // picked, though idle
  expect(view(tree, {}, 'gone').reel).toBe('newest')   // a pick that no longer exists is ignored
  expect(view(tree).latest).toEqual(['newest', 'recent', 'old'])
  expect(view(reel('old', { 'raw/a.mp4': f(8) })).state).toBe('nothing')
})

test('open Sends: newer than the baseline, the ack and the downstream file; no baseline, nothing open; newest first', () => {
  const B = NOW - 10 * DAY
  const base = { 'raw/a.mp4': f(12), 'work/edl.json': f(5) }
  const sends = (files: Record<string, any>, acked: Record<string, number> = {}, baseline: number | null = B) =>
    openSends(reelIn(reel('s', { ...base, ...files }), 's'), baseline ?? undefined, acked).map(s => s.file)
  expect(sends({ 'cut-selection.json': f(3) })).toEqual(['cut-selection.json'])
  expect(sends({ 'cut-selection.json': f(6) })).toEqual([])   // the EDL is newer: acted on
  expect(sends({ 'tweak-selection.json': f(3) })).toEqual(['tweak-selection.json'])
  expect(sends({ 'tweak-selection.json': f(3), 'work/cuts.json': f(2) })).toEqual([])   // re-cut since
  expect(sends({ 'sound-selection.json': f(11) })).toEqual([])   // older than the baseline
  expect(sends({ 'sound-selection.json': f(3) }, {}, null)).toEqual([])   // no baseline yet
  expect(sends({ 'sound-selection.json': f(3) }, { 's/sound-selection.json': NOW - 3 * DAY })).toEqual(['sound-selection.json'])   // read, not mixed
  expect(sends({ 'sound-selection.json': f(3), 'sound/placement.json': f(3), 'sound/final.mp4': f(2) })).toEqual([])   // mixed
  expect(sends({ 'sound-selection.json': f(1) }, { 's/sound-selection.json': NOW - 3 * DAY })).toEqual(['sound-selection.json'])   // sent again
  expect(sends({ 'sound-selection.json': f(3), 'grade-selection.json': f(1) })).toEqual(['grade-selection.json', 'sound-selection.json'])
  expect(sends({ 'sound-selection.json.tmp': f(1) })).toEqual([])
})

const B = NOW - 10 * DAY
const newSends = (files: Record<string, any>, acked: Record<string, number> = {}) =>
  openSends(reelIn(reel('s', { 'raw/a.mp4': f(12), ...files }), 's'), B, acked).map(s => [s.file, s.board])

test('Beat Map Send (H-S15a-7): open after the baseline; closed by its ack, or by a newer sketches.state.json', () => {
  const open = [['beat-map-selection.json', 'beatmap']]
  expect(newSends({ 'beat-map-selection.json': f(3) })).toEqual(open)
  expect(newSends({ 'beat-map-selection.json': f(11) })).toEqual([])   // older than the baseline
  expect(newSends({ 'beat-map-selection.json': f(3) }, { 's/beat-map-selection.json': NOW - 3 * DAY })).toEqual([])   // acked
  expect(newSends({ 'beat-map-selection.json': f(3), 'sketches.state.json': json(2, {}) })).toEqual([])   // acted on
  expect(newSends({ 'beat-map-selection.json': f(3), 'sketches.state.json': json(4, {}) })).toEqual(open)   // sketches older
})

test('Sketches Send (H-S15a-7): open after the baseline; no downstream file, so it stays open until its ack', () => {
  const open = [['sketches-selection.json', 'sketches']]
  expect(newSends({ 'sketches-selection.json': f(3) })).toEqual(open)
  expect(newSends({ 'sketches-selection.json': f(11) })).toEqual([])   // older than the baseline
  expect(newSends({ 'sketches-selection.json': f(3), 'sketches.state.json': json(1, {}), 'work/edl.json': f(1), 'sound-selection.json.tmp': f(1) }))
    .toEqual(open)   // newer files elsewhere never close it
  expect(newSends({ 'sketches-selection.json': f(3) }, { 's/sketches-selection.json': NOW - 3 * DAY })).toEqual([])   // acked
})

test("three states, their hero, main move and baton", () => {
  const none = view(CONFIG_FILE)
  expect([none.state, none.main, none.baton, none.head, none.cur]).toEqual(['nothing', 'start', BATON_NONE, 'Nothing in the edit', -1])
  expect(cockpit({ ...inputOf({}), videos: unreadable('EBUSY') }).baton).toBe(BATON_UNREAD)
  expect(cockpit({ ...inputOf({}), videos: unreadable('EBUSY') }).sub[0]).toBe("I couldn't read your videos folder.")
  const expected: [number, ActionId, string][] = [
    [0, 'record', 'Your turn: record (r0)'], [1, 'cut', 'Your turn: Cut Board (r1)'], [2, 'tweak', 'Your turn: Tweak Board (r2)'],
    [3, 'beatmap', "Your turn: What's on screen (r3)"], [4, 'sketches', 'Your turn: Sketches (r4)'], [5, 'sound', 'Your turn: Sound Board (r5)'],
    [6, 'master', 'Your turn: render the master (r6)'], [7, 'post', 'Your turn: post (r7)'],
  ]
  for (const [i, main, baton] of expected) {
    const v = view(walk(i))
    expect([v.state, v.main, v.baton]).toEqual(['yours', main, baton])
    expect(v.eyebrow).toBe(`${WALK[i]![0]} · YOUR TURN`)
  }
  const sent = view({ ...walk(5), ...reel('r5', { 'sound-selection.json': f(0.5) }) }, { baseline: NOW - 3 * DAY })
  expect([sent.state, sent.main, sent.baton, sent.head, sent.cur]).toEqual(['claude', 'send', "Your turn: go for your Sound Board Send (r5)", 'Sound Board sent', 5])
  expect(act('send', sent)).toEqual({ label: 'Use my Send', phrase: 'Go ahead with my Sound Board Send for r5' })
  expect(view(walk(3)).board).toBe('beatmap')
  expect(view(walk(0)).board).toBeUndefined()
})

test('missing config: defaults, never a throw; a custom videos folder is followed', () => {
  expect(view(reel('r1', WALK[1]![1])).reel).toBe('r1')
  const clips: Tree = { 'editor/editor.config.json': { text: '{"paths":{"videos":"clips"}}' }, ...reel('c1', { 'raw/a.mp4': f(1) }, 'clips') }
  expect(view(clips, { videos: videosDir(parseJson(ok(clips['editor/editor.config.json']!.text!))) }).reel).toBe('c1')
})

test('ffprobe answers: a video stream, none, or a failure', () => {
  expect(probeOf({ exitCode: 0, stdout: 'video\n' })).toBe('video')
  expect(probeOf({ exitCode: 0, stdout: '' })).toBe('novideo')
  expect(probeOf({ exitCode: 1, stdout: '' })).toBe('unknown')
})

test('phrases: slots filled; with no reel " for <reel>" drops out', () => {
  expect(act('next', { reel: 'reel-021' }).phrase).toBe("What's next in editing reel-021?")
  expect(act('next', {}).phrase).toBe("What's next in editing?")
  expect(act('cut', {}).phrase).toBe('Open my Cut Board')
  expect(act('record', { reel: 'reel-021' }).phrase).toBe("I'm about to record reel-021")
  expect(act('switch', { reel: 'x' })).toEqual({ label: 'Switch reel' })
  expect(fill('a <reel> b', 'r$&')).toBe('a r$& b')
})

test('LABELS guard: every label 22 chars or fewer, never "Make", no long dash; every action the view uses exists', () => {
  const labels = [...Object.values(LABELS).map(a => a.label), TOGGLE.on, TOGGLE.off]
  for (const l of labels) {
    expect(l.length <= 22).toBe(true)
    expect(/\bmake\b/i.test(l)).toBe(false)
    expect(/[–—]/.test(l)).toBe(false)
  }
  for (const a of Object.values(LABELS)) if (a.phrase) expect(/[–—]/.test(a.phrase)).toBe(false)
  const used: ActionId[] = ['start', 'next', 'hub', 'switch', 'send', 'cockpit', ...PARTS.map(s => s.action), ...BOARDS]
  for (const id of used) expect(LABELS[id]?.label).toBeTruthy()
  for (const s of PARTS) if (s.board) expect(s.action).toBe(s.board)
  expect(BOARDS.map(stepOf)).toEqual([1, 2, 4, 4, 4, 5, 3])
})

test('LABELS frozen snapshot: all action ids, labels and phrases', () => {
  expect(LABELS).toEqual({
    start: { label: 'Start a reel', phrase: 'Start a new reel in the editor' },
    next: { label: "What's next?", phrase: "What's next in editing <reel>?" },
    hub: { label: 'Editor hub', phrase: 'Open my editor hub' },
    switch: { label: 'Switch reel' },
    record: { label: 'Check my setup', phrase: "I'm about to record <reel>" },
    cut: { label: 'Open Cut Board', phrase: 'Open my Cut Board for <reel>' },
    tweak: { label: 'Open Tweak Board', phrase: 'Open my Tweak Board for <reel>' },
    beatmap: { label: "Open What's on screen", phrase: "Open What's on screen for <reel>" },
    sketches: { label: 'Open Sketches', phrase: 'Open my Sketches for <reel>' },
    motionreview: { label: 'Open Motion review', phrase: 'Open my Motion review for <reel>' },
    sound: { label: 'Open Sound Board', phrase: 'Open my Sound Board for <reel>' },
    grade: { label: 'Open Grade Board', phrase: 'Grade <reel>' },
    captions: { label: 'Open Look Picker', phrase: 'Open my Look Picker for <reel>' },
    cover: { label: 'Open Cover Picker', phrase: 'Open my Cover Picker for <reel>' },
    trials: { label: 'Open Trial reels', phrase: 'Open my Trial reels for <reel>' },
    master: { label: 'Render the master', phrase: 'Render the master for <reel>' },
    post: { label: 'Write my caption', phrase: 'Write the post caption for <reel>' },
    send: { label: 'Use my Send', phrase: 'Go ahead with my <board> Send for <reel>' },
    cockpit: { label: 'Cockpit' },
  })
})

test('H-UI-11: merged skill outputs light each stage in turn, then a fresh Send opens until acked', () => {
  for (let i = 0; i <= MERGED_STEPS.length; i++) {
    const r = reelView(mergedReel(i), MERGED_REEL)
    // The sent empty beat list completes Look; the fixture's explicit, fresh Leave it Send completes Motion.
    expect(names(r.past)).toEqual(MERGED_STEPS.slice(0, i >= 5 && i <= 7 ? 7 : i).map(([stage]) => stage))
    expect(r.part).toBe(i >= 5 && i <= 7 ? 7 : i === 3 ? 4 : i)   // Colour (part 3) is never next
  }
  const tree = { ...mergedReel(), ...reel(MERGED_REEL, { 'sound-selection.json': { at: NOW + 1, size: 10 } }) }
  expect(reelView(tree, MERGED_REEL, { baseline: NOW }).sends).toEqual([{ file: 'sound-selection.json', board: 'sound', mtimeMs: NOW + 1 }])
  const acked = { [`${MERGED_REEL}/sound-selection.json`]: NOW + 1 }
  expect(reelView(tree, MERGED_REEL, { baseline: NOW, acked }).sends).toHaveLength(1)   // read, not mixed
  Object.assign(tree, reel(MERGED_REEL, { 'sound/placement.json': { at: NOW + 1, size: 10 }, 'sound/final.mp4': { at: NOW + 2, size: 10 } }))
  expect(reelView(tree, MERGED_REEL, { baseline: NOW, acked }).sends).toEqual([])
})

test('Entry shape: list() gives files their size and mtime, folders 0', () => {
  const l = list({ 'videos/a/raw/x.mp4': f(1, { size: 5 }) }, 'videos/a') as Entry[]
  expect(l).toEqual([{ name: 'raw', kind: 'dir', size: 0, mtimeMs: 0, isLink: false }])
  expect(list({ 'videos/a/raw/x.mp4': f(1, { size: 5 }) }, 'videos/a/raw')).toEqual([{ name: 'x.mp4', kind: 'file', size: 5, mtimeMs: NOW - DAY, isLink: false }])
})

test('later proof: a finished part means the ones before it are past, unless the cut is newer than the proof', () => {
  const done = (files: Record<string, any>) => names(reelView(reel('p', files), 'p').past)
  expect(done({ 'work/cuts.json': f(5), 'sound/final.mp4': f(1) }))
    .toEqual(['Record', 'Cut', 'Listen', 'Pick the pictures', 'Opening look', 'Watch it move', 'Sound'])
  expect(done({ 'renders/p Master - 11.03.26.mp4': f(1) })[0]).toBe('Record')   // no recording left: still never "Record"
  expect(done({ 'work/cuts.json': f(1), 'sound/final.mp4': f(5) })).toEqual(['Record', 'Cut'])   // re-cut since: an older mix
  expect(done({ 'work/cuts.json': f(5), 'sound/final.mp4': f(3), 'tweak-selection.json': f(1) })).toEqual(['Record', 'Cut', 'Sound'])
})

test('posted marker: the reel is done, drops below the open ones, and can be reopened', () => {
  const tree = { ...walk(2), ...reel('posted', { 'work/cuts.json': f(0.1), 'reel-done.json': json(0.1, { done: true, date: '2026-11-04' }) }) }
  expect(view(tree).reel).toBe('r2')
  expect(view(tree).latest).toEqual(['r2', 'posted'])
  const v = view(tree, {}, 'posted')
  expect([v.state, v.head, v.baton, v.board, v.cur]).toEqual(['done', 'This reel is done', 'Done (posted)', undefined, 6])
  expect(v.done).toEqual([true, true, true, false, true, true, true])
  const open = view({ ...tree, 'videos/posted/reel-done.json': json(0, { done: false }) }, {}, 'posted')
  expect([open.state, open.main]).toEqual(['yours', 'tweak'])
})

test('working note: "Claude is working" only while its beat is under two minutes old', () => {
  const at = (beat: number) => view({ ...walk(2), ...reel('r2', { 'working.json': json(0, { what: 'Making your preview', beat }) }) })
  const v = at(NOW - 60_000)
  expect([v.state, v.head, v.baton]).toEqual(['working', 'Making your preview', 'Claude is working: Making your preview (r2)'])
  expect(at(NOW - 121_000).state).toBe('yours')
})

// A finished reel on a cut made 5 days ago, every Send on it.
const sentReel = (more: Record<string, any> = {}) => reel('rc', {
  'raw/a.mp4': f(12), 'work/cuts.json': f(5), 'tweak-selection.json': f(5.5), 'grade.json': f(4.9), 'grade-selection.json': f(4.95),
  'beat-map.state.json': json(4, { sent_at: 'x', beats: [{ scene: 'title' }] }), 'beat-map-selection.json': f(4),
  'sketches.state.json': json(4, { locked_at: 'x' }), 'motion-review-selection.json': json(3.5, { sections: [{ leave: true }] }),
  'sound-selection.json': json(3, { cues: [{ id: 'c1' }] }), 'sound/placement.json': f(3), 'sound/final.mp4': f(2.9),
  'renders/rc Master - 11.01.26.mp4': f(2.5), ...more,
})

test('after a re-cut every step tied to the cut needs another look; picks, colour, the look and a posted reel stay', () => {
  expect(names(reelView(sentReel(), 'rc').past)).toContain('Final video')
  const recut = reelView(sentReel({ 'work/cuts.json': f(1) }), 'rc')   // no Send of theirs: a change asked in chat
  expect(names(recut.past)).toEqual(['Record', 'Cut', 'Listen', 'Colour', 'Opening look'])
  expect([PARTS[recut.part]!.name, recut.again]).toEqual(['Pick the pictures', true])
  const v = view(sentReel({ 'work/cuts.json': f(1) }))
  expect([v.head, v.sub[0], v.main]).toEqual(['Your cut changed', 'Check your pictures again.', 'beatmap'])
  // the map rebuilt for the new cut (not sent yet) is the same question, not a new one
  const rebuilt = reelView(sentReel({ 'work/cuts.json': f(1), 'beat-map.state.json': json(0.9, { sent_at: null, beats: [] }) }), 'rc')
  expect([PARTS[rebuilt.part]!.name, rebuilt.again]).toEqual(['Pick the pictures', true])
  // the ear pass made this cut: Listen is done, the pictures are next; a new Cut Board Send asks to listen again
  expect(PARTS[reelView(sentReel({ 'tweak-selection.json': f(1.1), 'work/cuts.json': f(1) }), 'rc').part]!.name).toBe('Pick the pictures')
  expect(PARTS[reelView(sentReel({ 'cut-selection.json': f(1.1), 'work/cuts.json': f(1) }), 'rc').part]!.name).toBe('Listen')
  expect(PARTS[reelView(sentReel({ 'cut-selection.json': f(1.1) }), 'rc').part]!.name).toBe('Post')   // same picks sent again, same cut
  const posted = reelView(sentReel({ 'work/cuts.json': f(1), 'reel-done.json': json(2, { done: true }) }), 'rc')
  expect([posted.finished, posted.done.filter(Boolean).length, posted.again]).toEqual([true, 7, false])
  // "no graphics" is a choice, not a picture of one cut
  expect(names(reelView(sentReel({ 'work/cuts.json': f(1), 'motion-review-selection.json': json(3.5, { none: true, sections: [] }) }), 'rc').past))
    .toContain('Watch it move')
})

test('Sound is done when the Send was mixed, asked for no sound, or a final video came after it', () => {
  const base = { 'raw/a.mp4': f(12), 'work/cuts.json': f(9), 'beat-map.state.json': json(8, { sent_at: 'x', beats: [] }) }
  const at = (files: Record<string, any>, read = false) => reelView(reel('s', { ...base, ...files }), 's', { baseline: NOW - 10 * DAY, acked: read ? { 's/sound-selection.json': NOW } : {} })
  const sound = (files: Record<string, any>, read = false) => [at(files, read).past[7], at(files, read).sends.map(x => x.board)]
  const send = { 'sound-selection.json': json(3, { cues: [{ id: 'c1' }] }) }
  expect(sound(send)).toEqual([false, ['sound']])   // never mixed: go again
  expect(sound({ ...send, 'sound/placement.json': f(3) })).toEqual([false, ['sound']])   // killed after the bake
  expect(sound({ ...send, 'sound/placement.json': f(3), 'sound/final.mp4': f(4) })).toEqual([false, ['sound']])   // the older mix
  expect(sound({ ...send, 'sound/placement.json': f(3), 'sound/final.mp4': f(2) })).toEqual([true, []])
  expect(sound({ ...send, 'sound/placement.json': f(4), 'sound/final.mp4': f(2) })).toEqual([false, ['sound']])   // sent again while mixing
  expect(sound({ ...send, 'renders/s Master - 11.03.26.mp4': f(2) })).toEqual([true, []])
  expect(sound({ 'sound-selection.json': json(3, { cues: [], bed: null }) }, true)).toEqual([true, []])   // "no sound"
  // a final video made before the latest Send is not the final video
  expect(at({ ...send, 'sound/placement.json': f(3), 'sound/final.mp4': f(2), 'renders/s Master - 11.03.26.mp4': f(4) }).past[8]).toBe(false)
})

test('no Send of theirs: the "no graphics" note, a Send from an older cut; a posted reel never asks for go', () => {
  const base = { 'raw/a.mp4': f(12), 'work/cuts.json': f(5) }
  const sends = (files: Record<string, any>) => openSends(reelIn(reel('s', { ...base, ...files }), 's'), NOW - 10 * DAY, {}).map(x => x.board)
  expect(sends({ 'motion-review-selection.json': json(3, { none: true, sections: [] }) })).toEqual([])
  expect(sends({ 'motion-review-selection.json': json(3, { sections: [{ leave: false }] }) })).toEqual(['motionreview'])
  for (const file of ['beat-map-selection.json', 'sound-selection.json', 'motion-review-selection.json']) {
    expect(sends({ [file]: json(6, { cues: [{}] }) })).toEqual([])   // the cut changed after it
    expect(sends({ [file]: json(4, { cues: [{}] }) })).toHaveLength(1)
  }
  expect(sends({ 'grade-selection.json': f(6) })).toEqual(['grade'])   // colour is not tied to the cut
  const posted = view(reel('s', { ...base, 'grade-selection.json': f(1), 'reel-done.json': json(0.5, { done: true }) }), { baseline: NOW - 10 * DAY }, 's')
  expect([posted.state, posted.head]).toEqual(['done', 'This reel is done'])
})

test('every board with a Send is in the waiting list, and go can name it', () => {
  const base = { 'raw/a.mp4': f(12), 'work/cuts.json': f(5) }
  for (const [file, name, used] of [['look-picker-selection.json', 'Look Picker', 'work/captions.json'],
    ['cover-picker-selection.json', 'Cover Picker', 'cover.json'], ['trials-selection.json', 'Trial reels', undefined]] as const) {
    const at = (more: Record<string, any> = {}) => view(reel('s', { ...base, [file]: f(1), ...more }), { baseline: NOW - 10 * DAY })
    expect([at().state, at().head]).toEqual(['claude', `${name} sent`])
    expect(act('send', at()).phrase).toBe(`Go ahead with my ${name} Send for s`)
    if (used) expect(at({ [used]: f(0.5) }).state).toBe('yours')
  }
})

test('no timers: a step is done only by its proof; posted and untouched reels have nothing waiting', () => {
  const base = { 'raw/a.mp4': f(40), 'work/cuts.json': f(30), 'beat-map.state.json': json(29, { sent_at: 'x', beats: [] }) }
  const at = (files: Record<string, any>, read = false) => {
    const r = reelView(reel('o', { ...base, ...files }), 'o', { baseline: NOW - 60 * DAY, acked: read ? { 'o/sound-selection.json': NOW } : {} })
    return [r.sends.map(x => x.board), r.past[7], r.past[8]]
  }
  const send = (days: number, more: Record<string, unknown> = {}) => ({ 'sound-selection.json': json(days, { cues: [{ id: 'c1' }], ...more }) })
  // read days ago, never mixed: still waiting, and an older final video is not the final video
  expect(at({ ...send(3), 'renders/o Master - 11.03.26.mp4': f(12) }, true)).toEqual([['sound'], false, false])
  // nobody has touched the reel for over a week: nothing is asked of them, and nothing turns done by itself
  expect(at(send(9), true)).toEqual([[], false, false])
  expect(at({ 'look-picker-selection.json': f(9) })[0]).toEqual([])
  expect(at({ 'look-picker-selection.json': f(3) })[0]).toEqual(['captions'])
  // posted: nothing waiting, however new the Send
  expect(at({ ...send(1), 'reel-done.json': json(0.5, { done: true }) })[0]).toEqual([])
  // "no sound" only when nothing is still to be chosen
  const empty = (more: Record<string, unknown>) => ({ 'sound-selection.json': json(3, { cues: [], bed: null, ...more }) })
  expect(at(empty({ unassigned: [] }), true)).toEqual([[], true, false])
  expect(at(empty({ music_request: 'own' }), true)).toEqual([['sound'], false, false])
  expect(at(empty({ unassigned: [{ beat: 'x', time: 1 }] }), true)).toEqual([['sound'], false, false])
})
