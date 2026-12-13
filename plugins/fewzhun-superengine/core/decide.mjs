// decide.mjs: the four typed questions Fewzhun may put to Jev (core/jev.mjs), SHADOW BY DEFAULT.
// Jev answers the judgment; this code decides what happens. Each question is one judgment: labels
// that exclude each other are one pick-one with a catch-all (or exhaustive), and labels that can be
// true together are separate yes/no questions. Each criterion names something a person can point to,
// and the hard case is written into it. The state is what a person would need to answer (human test).
//
// Where each question is called (the callers run their normal path either way):
//   1. draftType + draftSpoke: the draft step and the import, with { title, body }, ONLY for an answer
//      the caller did not fix: a type or spoke given by a flag or set by a mapping (a note's own type,
//      its folder, a registry, a content spoke) sends no note text. Today that is draftType for a
//      model-drafted note (draft --material, not a content spoke) and for an imported note whose type
//      is only the default guess; the spoke is always the --spoke flag. The normal path is the
//      caller's own type and spoke.
//   2. relation + contradicts: the draft step and the approval card, once per draft, with
//      { draft: {title, body}, closest: {title, body} } (closest = the top search hit in that spoke).
//      Both are shown on the card; a person still confirms any `supersedes`.
//   3. harvestWorth: the harvest / import step, once per candidate passage, with { text, speaker }
//      (speaker: who wrote it, e.g. "person" or "assistant"). The normal path is the harvest model.
//   4. labelApplies: label.mjs shadowLabels, once per proposed inline label (capped by jev.label_cap).
//   5. searchNeeded + searchSpoke (0.2.3, Q18): a local `search`, with { question } (the first query), asked
//      beside the search, never instead of it. The normal result logged next to them is which spokes returned
//      hits, so a person can label whether the search could have been skipped or narrowed to one spoke.
//
// decide(name, state, { cfg, jev, log }) -> { id, jev: {answer, confidence} | {error} | null, acted }.
// Truth table (code decides, never the model):
//   Jev declined or no key/proxy          -> no call, no log row      -> jev null,  acted false
//   call failed (any error class)         -> row with the error class -> {error},   acted false
//   answered, jev.<name>.act false        -> row                      -> answer,    acted false
//   answered, act true, conf <  threshold -> row                      -> answer,    acted false
//   answered, act true, conf >= threshold -> row                      -> answer,    acted TRUE
// acted true is the only case where a caller may use Jev's answer instead of its normal path.
// A failed call is an error, never an answer. Every string in the state has <private> text removed
// and secrets masked before it is sent or logged. Node 20+, standard library only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { JevError, MODEL, jevCall, jevStatus, requestBody } from './jev.mjs';
import { stripPrivate } from './notes.mjs';
import { mask } from './scan.mjs';
import { typesOf } from './schema.mjs';
import { workDir } from './engine.mjs';
import { JEV_QUESTIONS } from './config.mjs';

export const EXCERPT = 4000; // characters per state string
// The catch-all labels claude-x-jev's lint knows (jev.py lint_preset).
export const CATCH_ALL = ['other', 'none', 'not_applicable', 'unclear', 'unspecified', 'unknown', 'non_pitch', 'noise', 'irrelevant', 'neither'];
const TELLS = ['etc', 'and so on', 'maybe', 'might', 'something like', 'various', 'general']; // jev.py LINT_TELLS

// Built-in criteria for the default note types (schema.mjs DEFAULT_TYPES). An install's own types
// are described in config jev.type_criteria.
export const TYPE_CRITERIA = {
  rule: 'States an instruction that must be followed every time (must, never, always, do not). A required step worded as advice is still a rule.',
  fact: 'States something true about the business, a product, a place, a price or a number, with no instruction to follow.',
  process: 'Gives ordered steps for doing one task from start to finish.',
  system: 'Describes how a tool, account, setup or integration is configured and how its parts connect.',
  decision: 'Records a choice that was made: what was chosen, and why or what was turned down.',
  lesson: 'Records what was learned from a mistake or an outcome, and what to do differently next time.',
  daily: 'A dated log of one day: meetings held, work done, events that happened.',
  person: 'Is about one named person: their role, preferences, history or how to work with them.',
  summary: 'Condenses a longer source (a meeting, document, call or thread) into its main points.',
  note: 'Reference text worth keeping that is not an instruction, steps, a decision, a lesson, a day log, a person or a summary.',
  tip: 'Optional practical advice for doing one thing better or faster. If it says must or never, it is a rule, not a tip.',
  // The content spoke types (schema.mjs CONTENT_TYPES); an install with a content spoke has them.
  distill: 'Condenses one published outside source (a video, podcast, post or article by a named creator) into its claims, steps and numbers, naming that source. A team\'s own meeting or call condensed is a summary, not a distill.',
  source: 'A raw capture of one published outside source (a transcript, post or page), kept as it was with its origin, not condensed.',
};

// name -> { key (the question key sent to Jev and used by tune), description, need (state fields),
//           question(cfg) -> { type, instructions, criteria?, exhaustive? }, extra(cfg) -> more state }
export const QUESTIONS = {
  draftType: {
    key: 'draft_type', need: ['title', 'body'],
    description: 'A draft note written for a team knowledge base, before anyone approved it.',
    question(cfg) {
      const types = typesOf(cfg);
      const own = cfg.jev?.type_criteria || {};
      const criteria = {};
      for (const t of types) {
        const c = own[t] || TYPE_CRITERIA[t];
        if (!c) throw new JevError('other', `note type "${t}" has no criterion; describe it in config jev.type_criteria`);
        criteria[t] = c;
      }
      criteria[types.includes('other') ? 'not_applicable' : 'other'] = 'Fits none of the types above, or is not note material: a question, a greeting, or an empty or cut-off fragment.';
      return { type: 'choice', instructions: 'Which note type fits the draft in `title` and `body`? Judge by what the body does, not by the words in the title.', criteria };
    },
  },
  draftSpoke: {
    key: 'draft_spoke', need: ['title', 'body'],
    description: 'A draft note for a knowledge base split into spokes (topic areas), and what each spoke holds.',
    extra: (cfg) => ({ spokes: spokeCriteria(cfg) }),
    question(cfg) {
      const criteria = spokeCriteria(cfg);
      if (Object.hasOwn(criteria, 'none')) throw new JevError('other', 'a spoke is named none, which is the catch-all label');
      criteria.none = 'Its main subject is not what any spoke above holds.';
      return { type: 'choice', instructions: 'Which spoke in `spokes` should hold the draft in `title` and `body`? Choose by the main subject of the body; a spoke named only in passing does not count.', criteria };
    },
  },
  relation: {
    key: 'relation', need: ['draft', 'closest'],
    description: 'A draft note for a knowledge base, and the existing note closest to it.',
    question: () => ({
      type: 'choice', exhaustive: true,
      instructions: 'How does the draft in `draft` relate to the existing note in `closest`?',
      criteria: {
        new: 'Covers a different subject from `closest`, or a point that stands as its own note: `closest` would not need any edit.',
        update: 'Same subject as `closest`, and it changes, corrects or extends what `closest` says: `closest` would need an edit to stay right or complete.',
        duplicate: 'Says what `closest` already says: no fact, step or instruction in the draft is missing from `closest`. Different wording alone does not make it an update.',
      },
    }),
  },
  contradicts: {
    key: 'contradicts', need: ['draft', 'closest'],
    description: 'A draft note for a knowledge base, and the existing note closest to it.',
    question: () => ({
      type: 'noul',
      instructions: 'Does the draft in `draft` state something that cannot be true at the same time as something the note in `closest` states? '
        + 'Yes when the two give different values, dates, steps or instructions for the same point, including a newer value that replaces an older one (a changed price, a reversed rule). '
        + 'No when they agree, cover different points, or one only adds detail.',
    }),
  },
  harvestWorth: {
    key: 'harvest_worth', need: ['text', 'speaker'],
    description: 'One message or passage from a team chat or work log, considered for saving as a note. `speaker` says who wrote it.',
    question: () => ({
      type: 'noul',
      instructions: 'Does `text` hold a lasting lesson, fact or decision that a person would want an agent to know or follow later? '
        + 'Yes when it states something that will still be true or binding next month: a rule, a fact about the business, a decision with its reason, or a lesson from a mistake. '
        + 'No for chatter, greetings, thanks, status pings (done, on it, running now), questions with no answer, and text the assistant or bot wrote itself '
        + '(its own summaries, suggestions or replies, as `speaker` shows), even when that text sounds like a rule.',
    }),
  },
  labelApplies: {
    key: 'label_applies', need: ['line', 'term'],
    description: 'One line from a knowledge-base note (with the note title), and one term from the base controlled vocabulary: its id, name, aliases and category.',
    question: () => ({
      type: 'noul',
      instructions: 'Does the term in `term` apply to `line`: is `line` about the thing that term names? '
        + 'Yes when the line talks about that thing by its name or one of its aliases. '
        + 'No when the word appears with a different meaning, only as part of a longer name for something else, or only inside a link, file path or code.',
    }),
  },
  searchNeeded: {
    key: 'search_needed', need: ['question'],
    description: 'A question an assistant is about to look up in a small business\'s own knowledge base (its approved notes: prices, procedures, policies, customers, suppliers, its content and calls), and what each spoke of that base holds.',
    extra: (cfg) => ({ spokes: spokeCriteria(cfg) }),
    question: () => ({
      type: 'noul',
      instructions: 'Could the answer to `question` be in this business\'s own notes, as `spokes` describes them? '
        + 'Yes when it asks about this business: its prices, rules, steps, offers, people, tools, past decisions or anything a spoke in `spokes` holds, even when it does not name the business. '
        + 'No when it asks only for public knowledge no business would write down (a definition, world facts, maths, how a public tool works) and names nothing a spoke holds.',
    }),
  },
  searchSpoke: {
    key: 'search_spoke', need: ['question'],
    description: 'A question to look up in a knowledge base split into spokes (topic areas), and what each spoke holds.',
    extra: (cfg) => ({ spokes: spokeCriteria(cfg) }),
    question(cfg) {
      const criteria = spokeCriteria(cfg);
      if (Object.hasOwn(criteria, 'all_spokes')) throw new JevError('other', 'a spoke is named all_spokes, which is the catch-all label');
      criteria.all_spokes = 'The answer could sit in more than one spoke above, or `question` does not point at one spoke\'s subject.';
      return { type: 'choice', exhaustive: true, instructions: 'Which one spoke in `spokes` would hold the answer to `question`? Choose by what the question asks about, not by a word it shares with a spoke name.', criteria };
    },
  },
};
if (JSON.stringify(Object.keys(QUESTIONS)) !== JSON.stringify(JEV_QUESTIONS)) throw new Error('decide.mjs QUESTIONS and config.mjs JEV_QUESTIONS differ');

function spokeCriteria(cfg) {
  const out = {};
  for (const [s, v] of Object.entries(cfg.spokes || {})) {
    out[s] = typeof v.description === 'string' && v.description.trim() ? v.description.trim() : `Holds the notes filed under the ${s} spoke (folders: ${(v.folders || []).join(', ') || 'the whole vault'}).`;
  }
  return out;
}

// Every string: <private> removed, secrets masked, cut to EXCERPT characters.
const clean = (v) => (typeof v === 'string' ? mask(stripPrivate(v)).slice(0, EXCERPT)
  : Array.isArray(v) ? v.map(clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)])) : v);

// The full request for one question. A missing state field is a caller bug: it throws.
export function buildRequest(name, state, cfg) {
  const def = QUESTIONS[name];
  if (!def) throw new Error(`unknown Jev question: ${name} (use ${JEV_QUESTIONS.join(', ')})`);
  for (const f of def.need) if (state?.[f] === undefined || state[f] === null) throw new Error(`${name} needs state.${f}`);
  const q = def.question(cfg);
  const { exhaustive, ...sent } = q; // exhaustive is a lint flag (claude-x-jev presets), not sent
  const st = { description: def.description, ...state, ...(def.extra ? def.extra(cfg) : {}) };
  st.description = def.description;
  return requestBody(clean(st), { [def.key]: sent }, MODEL);
}

// The criteria version: model + description + question text, so answers from different wordings never pool.
export const versionOf = (body) => crypto.createHash('sha256').update(JSON.stringify({ m: body.model, d: body.state.description, q: body.questions })).digest('hex').slice(0, 12);

// Jev's answer, checked. Anything outside what it was asked is an error, never an answer.
function readAnswer(def, body, answers) {
  const q = body.questions[def.key];
  const a = answers?.[def.key];
  if (!a || typeof a !== 'object') throw new JevError('other', 'Jev returned no answer for the question');
  const num = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
  if (q.type === 'choice') {
    const conf = num(a.confidence) ? a.confidence : a.probabilities?.[a.choice];
    if (!Object.hasOwn(q.criteria, a.choice) || !num(conf)) throw new JevError('other', 'Jev answered outside the options it was given');
    return { answer: a.choice, confidence: conf };
  }
  if (!num(a.noul)) throw new JevError('other', 'a Jev yes/no answer is missing its probability');
  return { answer: a.noul >= 0.5, confidence: Math.max(a.noul, 1 - a.noul), p: a.noul };
}

export const shadowFile = (cfg, opts = {}) => path.join(workDir(cfg, opts), 'jev-shadow.jsonl');
const append = (file, row) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, `${JSON.stringify(row)}\n`); };

// jev = { transport, env, home, timeoutMs } (core/jev.mjs jevCall options; env/home also place the log).
// log = the shadow log file (default: <install work folder>/jev-shadow.jsonl).
export async function decide(name, state, { cfg, jev = {}, log } = {}) {
  if (!cfg) throw new Error('decide needs cfg');
  if (!['proxy', 'key'].includes(jevStatus(jev))) return { id: null, jev: null, acted: false };
  let body = null; let gap = null;
  try { body = buildRequest(name, state, cfg); } catch (e) { if (!(e instanceof JevError)) throw e; gap = e; } // a config gap is logged, a caller bug throws
  const row = { v: 1, id: crypto.randomUUID(), ts: new Date().toISOString(), question: name, key: QUESTIONS[name].key,
    version: body && versionOf(body), request: body, jev: null, normal: null };
  try {
    if (gap) throw gap;
    row.jev = readAnswer(QUESTIONS[name], body, await jevCall(body, jev));
  } catch (e) {
    row.jev = { error: e instanceof JevError ? e.kind : 'other', message: String(e?.message || e).slice(0, 300) };
  }
  append(log || shadowFile(cfg, jev), row);
  const set = cfg.jev?.[name] || {};
  const acted = !row.jev.error && set.act === true && typeof set.threshold === 'number' && row.jev.confidence >= set.threshold;
  return { id: row.id, jev: row.jev, acted };
}

// The normal path's result for a shadow row, appended (the log is append-only; readShadow pairs them).
export function logNormal(id, result, { cfg, jev = {}, log } = {}) {
  if (!id) return;
  append(log || shadowFile(cfg, jev), { v: 1, kind: 'normal', id, ts: new Date().toISOString(), normal: result });
}

// The shadow rows with their normal results filled in.
export function readShadow(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const rows = new Map(); const normals = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    if (r.kind === 'normal') normals.set(r.id, r.normal); else if (r.id) rows.set(r.id, r);
  }
  for (const [id, n] of normals) if (rows.has(id)) rows.get(id).normal = n;
  return [...rows.values()];
}

// claude-x-jev `jev.py tune --results R --truth T --question <key>` input, from the shadow log:
//   results rows { _id, <key>: answer, <key>_conf: confidence }   (what `jev.py ask` writes)
//   truth rows   { _id, <key>: the normal path's result }          (replace with labelled truth when tuning)
// Yes/no answers become the strings "true"/"false" (tune compares with str()), with confidence
// max(p, 1 - p). Rows that failed are left out and counted. -> { key, results, truth, rows, truth_rows, errors }.
export function exportForTune(file, { question, dir } = {}) {
  const def = QUESTIONS[question];
  if (!def) throw new Error(`unknown Jev question: ${question}`);
  if (!dir) throw new Error('exportForTune needs dir (where the two files go)');
  const asText = (v) => (typeof v === 'boolean' ? String(v) : String(v ?? ''));
  const results = []; const truth = []; let errors = 0;
  for (const r of readShadow(file).filter((x) => x.question === question)) {
    if (!r.jev || r.jev.error) { errors++; continue; }
    results.push({ _id: r.id, [def.key]: asText(r.jev.answer), [`${def.key}_conf`]: r.jev.confidence, _version: r.version });
    if (r.normal !== null && r.normal !== undefined) truth.push({ _id: r.id, [def.key]: asText(r.normal) });
  }
  fs.mkdirSync(dir, { recursive: true });
  const out = { key: def.key, results: path.join(dir, `${def.key}.results.jsonl`), truth: path.join(dir, `${def.key}.truth.jsonl`) };
  fs.writeFileSync(out.results, results.map((r) => `${JSON.stringify(r)}\n`).join(''));
  fs.writeFileSync(out.truth, truth.map((r) => `${JSON.stringify(r)}\n`).join(''));
  return { ...out, rows: results.length, truth_rows: truth.length, errors };
}

// The lint claude-x-jev's runner applies (jev.py lint_preset), on every question this install would
// ask. -> [] when clean; any entry is a stop.
export function lintQuestions(cfg) {
  const out = [];
  for (const [name, def] of Object.entries(QUESTIONS)) {
    let q;
    try { q = def.question(cfg); } catch (e) { out.push(`${name}: ${e.message}`); continue; }
    const ins = String(q.instructions || '').trim();
    if (ins.length < 15) out.push(`${name}: instructions are missing or very short`);
    if (q.type === 'choice') {
      const crit = q.criteria || {};
      if (Object.keys(crit).length < 2) out.push(`${name}: a pick-one needs 2+ labels`);
      if (!q.exhaustive && !Object.keys(crit).some((k) => CATCH_ALL.includes(k))) out.push(`${name}: no catch-all label and not marked exhaustive`);
      for (const [label, desc] of Object.entries(crit)) {
        if (!desc || desc.trim().length < 12) out.push(`${name}.${label}: criterion is too thin`);
        const tells = TELLS.filter((w) => desc.toLowerCase().includes(w));
        if (tells.length) out.push(`${name}.${label}: vague words (${tells.join(', ')})`);
      }
    } else if (q.type === 'noul') {
      if ('criteria' in q) out.push(`${name}: a yes/no question takes only instructions`);
      if (!/[?`]/.test(ins)) out.push(`${name}: a yes/no question must read as a question that names its field`);
      const tells = TELLS.filter((w) => ins.toLowerCase().includes(w));
      if (tells.length) out.push(`${name}: vague words (${tells.join(', ')})`);
    } else out.push(`${name}: type must be choice or noul`);
  }
  return out;
}
