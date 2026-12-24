#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

const labels = ['positive', 'negative', 'neutral', 'no_opinion', 'uncertain'];
const tags = ['article:published_time', 'og:published_time', 'datePublished', 'date_published', 'pubdate'];
const dayMs = 86_400_000;

async function lookupItem(id) {
  try {
    const response = await fetch(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, {
      signal: AbortSignal.timeout(5000), redirect: 'error'
    });
    if (response.ok) return (await response.json())?.time;
  } catch { /* Missing items, timeouts and network failures leave the row undated. */ }
}

// A numeric unix time: seconds, or milliseconds when it is too large to be seconds.
// ponytail: the 1e11 cut misreads seconds after the year 5138 and milliseconds before 1973.
const unixMs = value => (value > 1e11 ? value : value * 1000);
const xEpoch = 1288834974657;

async function dateRow(row, source, lookup, now) {
  if (![row.date_confidence, source.date_confidence].includes('none')) {
    for (const value of [source.published_at, row.published_at, row.created_at, row.date]) {
      const ms = typeof value === 'string' ? Date.parse(value)
        : typeof value === 'number' && value > 0 ? unixMs(value) : NaN;
      if (Number.isFinite(ms) && Number.isFinite(new Date(ms).getTime())) return { ms, method: 'reply' };
    }
  }

  const urls = [row.url, source.url].filter(url => URL.canParse(url)).map(url => new URL(url));
  for (const url of urls) {
    if (!/(^|\.)(twitter|x)\.com$/i.test(url.hostname)) continue;
    const id = /\/status\/(\d{1,20})(?:\/|$)/.exec(url.pathname)?.[1];
    const ms = id && Number((BigInt(id) >> 22n) + BigInt(xEpoch));
    // Ids from before snowflakes (late 2010) or past now are not dates: leave the row undated.
    if (ms && ms > xEpoch + dayMs && ms <= now) return { ms, method: 'x-snowflake' };
  }

  for (const metadata of [row.metadata, source.metadata]) {
    for (const tag of tags) {
      const value = metadata?.[tag];
      const ms = typeof value === 'string' ? Date.parse(value) : NaN;
      if (Number.isFinite(ms)) return { ms, method: 'page-tag' };
    }
  }

  if (!lookup) return;
  const item = urls.find(url => url.hostname === 'news.ycombinator.com' && url.pathname === '/item'
    && /^\d+$/.test(url.searchParams.get('id')));
  const id = item?.searchParams.get('id') ?? (platformOf(row, source) === 'hackernews'
    ? (source.item_id ?? source.id ?? row.item_id ?? row.id) : null);
  if (id != null && /^\d+$/.test(id)) {
    const seconds = await lookup(String(id));
    if (Number.isFinite(seconds) && Number.isFinite(new Date(seconds * 1000).getTime()))
      return { ms: seconds * 1000, method: 'hn-api' };
  }
}

// The reply names the platform `source`; older saved shapes used `platform`.
function platformOf(row, source) {
  return row.source ?? row.platform ?? source.source ?? source.platform;
}

// Counts live in source_items[0].engagement; the item-level `engagement` is a 0-100 score, never a count.
function interactions(row, source) {
  const fields = [source.engagement, row.engagement, row, source, row.metadata, source.metadata]
    .filter(level => level && typeof level === 'object');
  function count(key) {
    for (const fieldsAtLevel of fields) {
      const value = fieldsAtLevel[key];
      if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, value);
    }
  }
  const talk = ['comments', 'num_comments', 'replies'];
  const keys = [...talk, 'likes', 'num_likes', 'score', 'points', 'reposts', 'shares', 'num_shares'];
  if (keys.every(key => count(key) === undefined)) return (count('views') ?? 0) / 100;
  return keys.reduce((sum, key) => sum + (count(key) ?? 0) * (talk.includes(key) ? 2 : 1), 0);
}

function percentages(split) {
  const counts = labels.map(label => {
    const value = split[label];
    return Number(value?.count ?? value ?? 0);
  });
  const total = counts.reduce((sum, n) => sum + n, 0);
  return Object.fromEntries(labels.map((label, i) => [label, total ? 100 * counts[i] / total : 0]));
}

async function rerank(reply, halfLife, now, lookup) {
  const rows = [reply?.data?.items, reply?.items, reply].find(Array.isArray);
  if (!rows || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row)))
    throw new Error('Expected a saved reply with an array of items.');
  const ranked = [], undated = [];
  const raw = {}, weighted = {};
  let dropped = 0;
  for (const row of rows) {
    if (row.computed?.relevance?.on_topic === false) {
      dropped++;
      continue;
    }
    const source = row.source_items?.[0] ?? {};
    const suppliedLabel = row.computed?.stance?.label;
    const label = labels.includes(suppliedLabel) ? suppliedLabel : 'uncertain';
    raw[label] = (raw[label] ?? 0) + 1;
    const title = String(row.title || row.text || source.title || source.text || '').replace(/\s+/g, ' ').trim();
    const entry = { platform: String(platformOf(row, source) ?? ''), title: [...title].slice(0, 80).join('') };
    const date = await dateRow(row, source, lookup, now);
    if (!date) {
      undated.push({ ...entry, method: 'undated' });
      continue;
    }
    const age = Math.max(0, now - date.ms) / dayMs;
    const weight = 0.5 ** (age / halfLife) * (1 + Math.log10(1 + interactions(row, source)));
    weighted[label] = (weighted[label] ?? 0) + weight;
    ranked.push({ ...entry, date: new Date(date.ms).toISOString().slice(0, 10), weight, method: date.method });
  }
  ranked.sort((a, b) => b.weight - a.weight);
  ranked.forEach((row, i) => { row.rank = i + 1; });
  const supplied = reply?.data?.stance_split;
  const overall = supplied?.overall ?? (labels.some(label => supplied?.[label] != null) ? supplied : undefined);
  return { ranked, undated, dropped, stance: { raw: percentages(overall?.counts ?? overall ?? raw), weighted: percentages(weighted) } };
}

function markdown({ ranked, undated, dropped, stance }) {
  const cell = text => String(text).replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/\s+/g, ' ');
  const lines = ['## Ranked', '', '| Rank | Date | Platform | Title | Weight | Date method |', '|---:|---|---|---|---:|---|'];
  for (const row of ranked) lines.push(`| ${row.rank} | ${row.date} | ${cell(row.platform)} | ${cell(row.title)} | ${row.weight.toFixed(3)} | ${row.method} |`);
  lines.push('', '## Undated', '');
  for (const row of undated) lines.push(`- ${cell(row.platform)} — ${cell(row.title)} (undated)`);
  if (!undated.length) lines.push('None.');
  lines.push('', '## Stance', '', '| Label | Raw | Weighted |', '|---|---:|---:|');
  for (const label of labels) lines.push(`| ${label} | ${stance.raw[label].toFixed(1)}% | ${stance.weighted[label].toFixed(1)}% |`);
  return [...lines, '', `Off-topic rows dropped: ${dropped}`].join('\n');
}

async function selfCheck() {
  const fixture = JSON.parse(await readFile(new URL('./fixtures/rerank-sample.json', import.meta.url)));
  const now = Date.parse('2026-12-12T00:00:00Z');
  const calls = [];
  const out = await rerank(fixture, 7, now, async id => {
    calls.push(id);
    return Date.parse('2026-12-08T00:00:00Z') / 1000;
  });
  assert.deepEqual(calls, ['90001']);
  assert.deepEqual(out.ranked.map(r => r.title), ['Fresh launch', 'Page announcement', 'Status update', 'Item discussion', 'Unix stamp', 'Unrelated thread', 'Milli stamp', 'Older spike']);
  assert.deepEqual(out.ranked.map(r => r.platform), ['reddit', 'web', 'x', 'hackernews', 'tiktok', 'threads', 'tiktok', 'reddit']);
  assert.deepEqual(out.ranked.map(r => r.weight.toFixed(4)), ['3.0000', '2.1346', '1.4860', '1.0781', '0.6095', '0.5520', '0.5000', '0.0119']);
  assert.deepEqual(out.ranked.slice(1, 5).map(r => [r.method, r.date]), [
    ['page-tag', '2026-12-10'], ['x-snowflake', '2026-12-09'], ['hn-api', '2026-12-08'], ['reply', '2026-12-07']
  ]);
  assert.deepEqual([out.ranked[6].method, out.ranked[6].date], ['reply', '2026-12-05']);
  assert.deepEqual(out.undated, [
    { platform: 'web', title: 'Undated note', method: 'undated' },
    { platform: 'x', title: 'Early status id', method: 'undated' },
    { platform: 'x', title: 'Far status id', method: 'undated' },
    { platform: 'tiktok', title: 'Negative stamp', method: 'undated' }
  ]);
  assert.equal(out.dropped, 1);
  assert.equal(out.ranked[0].weight, 3);
  assert.equal(out.stance.raw.negative, 25);
  const sum = out.ranked.reduce((acc, r) => acc + r.weight, 0);
  assert.ok(Math.abs(out.stance.weighted.negative - 100 * out.ranked.at(-1).weight / sum) < 1e-12);
  const table = markdown(out);
  assert.match(table, /## Undated[\s\S]*Undated note/);
  assert.match(table, /\| Label \| Raw \| Weighted \|/);
  assert.match(table, /\| negative \| 25\.0% \| [\d.]+% \|/);
  console.log('rerank self-check OK: 8 ranked, 4 undated, 1 dropped, all date methods and both stance splits.');
}

if (process.argv.slice(2).join(' ') === '--self-check') {
  try { await selfCheck(); }
  catch (err) { console.error('rerank self-check failed:', err.message); process.exitCode = 1; }
} else {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: {
      'half-life': { type: 'string' }, now: { type: 'string' }, offline: { type: 'boolean' }, json: { type: 'boolean' }
    } });
    if (positionals.length !== 1 || !['7', '14', '30'].includes(values['half-life']))
      throw new Error('Usage: node rerank.mjs <saved-reply.json> --half-life 7|14|30 [--json] [--now <ISO>] [--offline]');
    const now = values.now === undefined ? Date.now() : Date.parse(values.now);
    if (!Number.isFinite(now)) throw new Error('Expected an ISO date for --now.');
    let reply;
    try { reply = JSON.parse(await readFile(positionals[0], 'utf8')); }
    catch { throw new Error('Could not read the saved reply as JSON.'); }
    const result = await rerank(reply, Number(values['half-life']), now, values.offline ? undefined : lookupItem);
    console.log(values.json ? JSON.stringify(result) : markdown(result));
  } catch (err) {
    console.error(err.message.replace(/\s+/g, ' '));
    process.exitCode = 2;
  }
}
