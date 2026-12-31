// chat.mjs: approve in the Claude chat. Claude shows the card, then asks with the question box
// (AskUserQuestion); the question carries a one-time nonce tag [fz:<nonce>]. The plugin's PostToolUse
// hook (hooks/approval-answer.mjs) reads the person's answer and records it, so Claude never writes a
// decision itself. The PreToolUse guard (hooks/guard.mjs) refuses Claude's own tool calls that could
// record one, and a question sent with its answers already filled in. The answer is read only from the
// tool's response (what the person chose), never from the tool's input (what Claude sent).
// The answer counts only for the EXACT question this install asked (kept on the request): a reworded
// question carrying a real nonce records nothing. The approver is this computer's signed-in user, so
// chat is LOCAL ONLY: refused on a server and whenever signed approvals are required (not safe against root on the box).
// Known limit: something running as the same user outside Claude's tools can still get around it.
// The question box is not available to subagents: in-chat approval needs the main session.
// An owner setting change (fewzhun config propose, local) is asked the same way, with its own exact
// question; the hook applies it once the person answers Approve (core spoke applyChange). So is a
// vouched import list (fewzhun import --vouched --apply, local): Approve records each listed version as
// approved by import:vouched, under the vouching person's name. So is a build (one approval for an
// initial build or import): Approve records each listed version as approved in the chat, by the person
// who answered; Reject leaves the notes of a build to be asked one by one, and those of a vouched list out of search.
import os from 'node:os';
import { isDeepStrictEqual as same } from 'node:util';
import { OUTDATED, alsoAdded, cardHides, cardText, checkApprover, closeOwnerItem, closedOwnerItems, closeRequest, editedSince, mayAnswerFirst, newNonce, noteSha, openRequest, ownerItemText, readOwnerItem, readRequest, record, recordBuild, recordVouched, registerPaneKey, showText, signingRequired, whoAnswers } from '../core/approvals.mjs';
import { addPaneApprover, applyChange } from '../core/spoke.mjs';
import { reloadConfig } from '../core/config.mjs';
import { publicNote, stripPrivate } from '../core/notes.mjs';

export const name = 'chat';
// The LAST tag of a question is the real one: a title or a blocked command can hold another before it.
export const TAG_RX = /\[fz:([A-Za-z0-9_-]{8,64})\](?![\s\S]*\[fz:)/;
export const OPTIONS = { approve: 'Approve', reject: 'Reject' };
const opt2 = (yes, no) => [{ label: OPTIONS.approve, description: yes }, { label: OPTIONS.reject, description: no }];
const ASK = {
  config_change: opt2('Apply the change shown above', 'Leave the setting as it is'),
  // the change that adds the person at this computer while nobody can answer (approvals firstApprovers)
  first_none: opt2('Yes: this login may approve here from now on', 'No: nobody can approve here yet'),
  first_here: opt2('Yes, I am the owner: add this computer', 'No: change nothing, and do not ask again here'),
  guard_override: opt2('Allow exactly this call, once', 'Keep it blocked'),
  vouch: opt2('These versions were approved before Fewzhun', 'They stay out of search; status: draft in one asks for it'),
  pane_approver: opt2('The pane\'s buttons record decisions as this person, until it is taken back', 'Nothing is added; a pane approved here before keeps working'),
  build: opt2('These versions count as approved; promote then publishes them', 'Each note waits to be asked one by one'),
  retire: opt2('Keep the rule in force', 'Retire it: agents stop getting it at the next rules run'),
  note: opt2('Approve this version', 'Set it aside'),
};
// The note's own words, for the question itself: Claude does not always show the card first, and nobody should say yes to a
// title (cold reader, 12.25.26). One line, no double quotes (answersFrom reads up to one), no tag but the real one.
const IN_QUESTION = 1500;
const noTag = (t) => t.replace(/\[fz:/gi, '[fz ');
// What the card says besides the words, for the same reason (0.2.5 final review): the note it retires, that agents must
// follow it, the names still in it, and first that a yes would do nothing. Nothing for an ordinary note.
const facts = (c) => {
  const { fm } = publicNote(c.text); const old = String(fm.supersedes ?? '').trim(); const one = (t, n = 300) => noTag(t).replace(/["\s]+/g, ' ').slice(0, n);
  return [c.blocked ? `${one(c.blocked, 900)} ` : '', /^(|null|~)$/i.test(old) ? '' : `It replaces the note ${one(old)}, which is archived then. `, String(fm.type ?? '').trim().toLowerCase() === 'rule' ? 'It is a rule your agents must follow. ' : '', c.names ? `${one(c.names)} ` : ''].join('');
};
const cut = (t) => (t.length > IN_QUESTION ? `${t.slice(0, IN_QUESTION).replace(/\s+\S{0,50}$/, '')} ... (cut here. If you have not seen the rest above, type 'show me' instead of answering)` : t);
const words = (text) => cut(noTag(publicNote(text).body.trim()).replace(/"/g, "'").replace(/\s*\n\s*/g, ' / ').replace(/[ \t]+/g, ' '));
// What a setting change does, for the question itself: the owner may see nothing else, and it can decide who approves here
// (Joe, 12.31.26). Every difference is named: what a list gains and loses, each part of an object, else the old and the new
// value. A name or a text can hold anything, so it stands between marks it can't hold itself, and only a plain word (a
// channel, an id, a key) stands bare. Characters that do not show, or turn the text around, are written out.
const code = (c) => { const n = c.codePointAt(0).toString(16); return n.length > 4 ? `\\u{${n}}` : `\\u${n.padStart(4, '0')}`; };
const quote = (v, max = Infinity) => { const t = String(v); return `“${(t.length > max ? `${t.slice(0, max)}...` : t).replace(/"/g, "'").replace(/[\u201c-\u201f\u00ab\u00bb\u2033\u2036\u301d-\u301f\uff02]/g, code)}”`; };
const bare = (v) => (/^[\w.@+-]{1,80}$/.test(String(v)) ? String(v) : quote(v, 80));
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const person = (v) => isObj(v) && typeof v.channel === 'string' && ['string', 'number'].includes(typeof v.id) && Object.keys(v).every((k) => ['channel', 'id', 'name'].includes(k));
function value(v) {
  if (v == null) return 'nothing set';
  if (typeof v === 'string') return quote(v);
  if (Array.isArray(v)) return v.length ? `[${v.map(value).join(', ')}]` : 'an empty list';
  if (person(v)) return `${quote(v.name || v.id, 80)} (${bare(v.channel)}, ${bare(v.id)})`;
  return isObj(v) ? `{${Object.entries(v).map(([k, x]) => `${bare(k)}: ${value(x)}`).join(', ')}}` : String(v);
}
function differences(before, after, name = '') {
  const at = name ? `${name}: ` : '';
  if (isObj(before) && isObj(after)) return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !same(before[k], after[k])).flatMap((k) => differences(before[k], after[k], name ? `${name}.${bare(k)}` : bare(k)));
  // An empty list can mean the reverse of a short one (approvals.channels), and an order can count: then both lists are shown whole.
  if (Array.isArray(before) && Array.isArray(after) && before.length && after.length) {
    const split = (a, b, on) => a.filter((x) => b.some((y) => same(x, y)) === on); const [add, off] = [split(after, before, false), split(before, after, false)];
    if (add.length + off.length && same(split(before, after, true), split(after, before, true))) return [`${at}${[add.length && `adds ${add.map(value).join(', ')}`, off.length && `takes off ${off.map(value).join(', ')}`].filter(Boolean).join('; ')}`];
  }
  return [`${at}from ${value(before)} to ${value(after)}`];
}
const PLAIN = { 'approvals.approvers': 'Who may approve here', 'approvals.allow_any': 'Whether anyone at all may approve here', 'approvals.channels': 'Which ways to approve are open here; an empty list, or nothing set, opens all of them' };
const changes = (c) => cut(noTag(`${PLAIN[c.key] ? `${PLAIN[c.key]} (${c.key})` : c.key}: ${differences(c.before, c.value).join('; ')}`).replace(/[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, code));

// The question box is part of Claude Code itself; local installs without signed approvals only.
export const offHere = (cfg) => cfg.mode === 'server' || signingRequired(cfg);
export const detect = (cfg) => !offHere(cfg || {});
const OFF = 'chat approval is local only, and off when signed approvals are required';

// -> per card: { id, nonce, show (the card text to put in chat first), ask (the AskUserQuestion input) }.
// <private> text is removed from both, so it never reaches the model; the version (sha) stays the
// whole note's. A note's card is plain unless opts.details (then the whole note, frontmatter too).
export function send(cards, cfg, opts = {}) {
  if (offHere(cfg)) throw new Error(OFF);
  return cards.map((c) => {
    const nonce = newNonce();
    if (c.kind === 'config_change') {
      const ver = `change ${c.id}, version ${c.sha.slice(0, 12)}`; const f = c.first;
      const question = f?.open === 'here' ? `Are you ${f.name}, the owner of this brain? A yes lets whoever uses this computer's login (${f.user}) approve here, next to ${f.now.join('; ')}; nobody is taken off (${ver}). [fz:${nonce}]`
        : f ? `Let whoever uses this computer's login (${f.user}) approve notes and settings here, recorded as ${f.name}${alsoAdded(c).length ? `, and also let ${alsoAdded(c).join('; ').replace(/["\r\n]+/g, ' ')} approve` : ''} (${ver})? [fz:${nonce}]`
          : `Apply this owner setting change? ${changes(c)} (${ver}). [fz:${nonce}]`;
      const options = f ? ASK[`first_${f.open}`] : ASK.config_change;
      openRequest(cfg, c, 'chat', { nonce, extra: { question, kind: 'config_change', options } }, opts);
      return { id: c.id, nonce, show: c.text, ask: { questions: [{ question, header: f ? 'Approver' : 'Setting', multiSelect: false, options }] } };
    }
    if (c.kind === 'guard_override') {
      // The call itself, and what it would do, is in the question, so the person answers about exactly what runs.
      const question = `Let Claude run this blocked call once, within 10 minutes${c.danger ? ` (it is ${c.danger})` : ''}: ${c.tool} ${showText(c.command)} in folder ${showText(c.cwd)} (${c.id}, version ${c.sha.slice(0, 12)})? [fz:${nonce}]`;
      openRequest(cfg, c, 'chat', { nonce, extra: { question, kind: 'guard_override', options: ASK.guard_override } }, opts);
      return { id: c.id, nonce, show: c.text, ask: { questions: [{ question, header: 'Allow once', multiSelect: false, options: ASK.guard_override }] } };
    }
    if (c.kind === 'pane_approver') {
      const question = `${c.first?.open === 'here' ? 'Are you the owner of this brain? ' : ''}Let the Approve and Reject buttons in the Fewzhun pane record decisions as ${c.name}, for whoever uses this computer's login (${c.user}; ${c.id}, version ${c.sha.slice(0, 12)})? It does not run out. [fz:${nonce}]`;
      openRequest(cfg, c, 'chat', { nonce, extra: { question, kind: 'pane_approver', options: ASK.pane_approver } }, opts);
      return { id: c.id, nonce, show: c.text, ask: { questions: [{ question, header: 'Pane', multiSelect: false, options: ASK.pane_approver }] } };
    }
    if (c.kind === 'vouch') {
      const question = `Count these ${c.notes.length} imported note(s) as approved, exactly as listed (vouched for by ${String(c.by).replace(/["\r\n]+/g, ' ').slice(0, 60)}; ${c.id}, version ${c.sha.slice(0, 12)})? [fz:${nonce}]`;
      openRequest(cfg, c, 'chat', { nonce, extra: { question, kind: 'vouch', options: ASK.vouch } }, opts);
      return { id: c.id, nonce, show: c.text, ask: { questions: [{ question, header: 'Vouched', multiSelect: false, options: ASK.vouch }] } };
    }
    if (c.kind === 'build') {
      const question = `Approve these ${c.notes.length} note(s) in spoke ${String(c.spoke).slice(0, 60)} with this one approval, exactly the versions listed (plan and sample shown; ${c.id}, version ${c.sha.slice(0, 12)})? [fz:${nonce}]`;
      openRequest(cfg, c, 'chat', { nonce, extra: { question, kind: 'build', options: ASK.build } }, opts);
      return { id: c.id, nonce, show: c.text, ask: { questions: [{ question, header: 'Build', multiSelect: false, options: ASK.build }] } };
    }
    if (!opts.details) c = { ...c, plain: true }; // the plain card (title, spoke, note text, what it replaces) unless --details
    const title = noTag(stripPrivate(c.title)).replace(/["\r\n]+/g, ' ').slice(0, 120);
    // A retire card (fewzhun approvals retire): the rule in force now; Reject takes it out of the rule files.
    const question = c.retire ? `Keep this rule in force, exactly as shown: ${title} (spoke ${c.spoke}, id ${c.id}, version ${c.sha.slice(0, 12)})? Reject retires it. It says: ${words(c.text)} [fz:${nonce}]`
      : `Approve this exact version of the note: ${title} (spoke ${c.spoke}, id ${c.id}, version ${c.sha.slice(0, 12)})? ${facts(c)}It says: ${words(c.text)} [fz:${nonce}]`;
    const options = c.retire ? ASK.retire : ASK.note;
    openRequest(cfg, c, 'chat', { nonce, extra: { question, options } }, opts);
    return { id: c.id, nonce, show: stripPrivate(cardText(c)), ask: { questions: [{ question, header: c.retire ? 'Retire' : 'Approve', multiSelect: false, options }] } };
  });
}

// The hook records answers as they happen; there is nothing to poll.
export const collect = () => [];
export const identify = (d) => ({ channel: 'chat', id: d.approver_id ?? null, name: d.approver_name ?? null });

// [{ question, answer }] from a PostToolUse input for AskUserQuestion, read ONLY from tool_response
// (never tool_input, which Claude wrote): the structured form { questions, answers: { <question>:
// <answer> } }, else the text form `"<question>"="<answer>"` in a string or text blocks.
export function answersFrom(input) {
  const out = [];
  const src = input?.tool_response;
  const a = src && typeof src === 'object' && !Array.isArray(src) ? src.answers : null;
  if (a && typeof a === 'object') for (const [q, v] of Object.entries(a)) out.push({ question: q, answer: Array.isArray(v) ? v.join(', ') : String(v) });
  if (out.length) return out;
  const r = input?.tool_response;
  const text = typeof r === 'string' ? r : Array.isArray(r) ? r.map((b) => (typeof b === 'string' ? b : b?.text || '')).join('\n') : typeof r?.content === 'string' ? r.content : '';
  for (const m of text.matchAll(/"([^"]*\[fz:[A-Za-z0-9_-]{8,64}\][^"]*)"="([^"]*)"/g)) out.push({ question: m[1], answer: m[2] });
  return out;
}

// Records every tagged answer. The decision comes from the person's answer, the note from the open
// request; an answer that is neither Approve nor Reject records nothing. -> [{ nonce, ok, reason?, row? }].
export function fromHook(cfg, input, opts = {}) {
  const res = [];
  // Nobody on the list can answer here (a new computer, or nobody named): the refusal says what opens it.
  const why = (r) => (!r.ok && opts.telegramUnsure && /is not an approver/.test(r.reason) ? { ...r, reason: `${r.reason}. Telegram could not be asked just now whether it still refuses the bot (${opts.telegramUnsure}), so nobody was added. Once this computer is online, ask the same question again` } : !r.ok && /is not an approver/.test(r.reason) && whoAnswers(cfg, opts).open ? { ...r, reason: `${r.reason}. Nobody can answer that at this computer yet: first the owner answers the card that adds them (fewzhun check gives the command)` } : r);
  for (const { question, answer } of answersFrom(input)) {
    const m = TAG_RX.exec(question);
    if (!m) continue;
    if (res.some((r) => r.ok && r.settings)) cfg = reloadConfig(cfg); // an answer just before this one can have changed who may approve
    if (offHere(cfg)) { res.push({ nonce: m[1], ok: false, reason: OFF }); continue; }
    const decision = Object.keys(OPTIONS).find((k) => OPTIONS[k].toLowerCase() === answer.trim().toLowerCase());
    if (!decision) { res.push({ nonce: m[1], ok: false, reason: `the answer "${answer}" is neither Approve nor Reject; nothing was recorded` }); continue; }
    const req = readRequest(cfg, m[1], opts);
    if (!req || req.channel !== 'chat') { res.push({ nonce: m[1], ok: false, reason: 'no open chat request for that nonce: it was already decided, or never sent' }); continue; }
    if (typeof req.question !== 'string' || req.question !== question) { res.push({ nonce: m[1], ok: false, reason: 'the question was not the exact one this install asked, so the answer records nothing' }); continue; }
    // 0.2.3 round 2 (EGM S-G2): the options shown must be the ones stored with the request (labels and descriptions, in
    // order), so a "keep it blocked" option cannot be labelled Approve. Claude Code always passes the tool's input.
    const shown = Array.isArray(input?.tool_input?.questions) ? input.tool_input.questions.find((q) => q?.question === question) : undefined;
    if (Array.isArray(req.options) && Array.isArray(input?.tool_input?.questions)
      && JSON.stringify((shown?.options || []).map((o) => [o?.label, o?.description])) !== JSON.stringify(req.options.map((o) => [o.label, o.description]))) {
      res.push({ nonce: m[1], ok: false, reason: 'the options shown were not the ones this install asked with, so the answer records nothing' }); continue;
    }
    if (['config_change', 'vouch', 'build', 'guard_override', 'pane_approver'].includes(req.kind)) {
      // A No adds nobody, so it is written down also when Telegram could not be asked.
      res.push({ nonce: m[1], ...why(answerChange(cfg, req, decision, m[1], { session: input.session_id ?? null, tool_use_id: input.tool_use_id ?? null }, decision === 'reject' ? { ...opts, telegramUnsure: undefined } : opts)) });
      continue;
    }
    const r = record(cfg, { id: req.id, sha: req.sha, spoke: req.spoke, decision, channel: 'chat', approver_id: opts.user ?? os.userInfo().username,
      nonce: m[1], receipt: { nonce: m[1], session: input.session_id ?? null, tool_use_id: input.tool_use_id ?? null } }, opts);
    res.push({ nonce: m[1], ...why(r) });
  }
  return res;
}

// The person's answer to a setting change: a listed chat approver, and the stored change still renders
// to the version asked about. Approve applies it (only to the config version it was proposed against),
// Reject leaves the setting. Either way the request and the change are closed with the answer on record. A guard
// override applies nothing: its closed approve row is the one-time grant the guard reads (core/approvals useGuardGrant).
// channel: chat, pane for a guard override pressed in the pane (adapters/pane.mjs, after its key check), or telegram for
// a setting change, a build or a vouched list answered there because nobody at this computer can (opts.user: the tapper's id).
// A change that no longer fits the config is closed with the reason, so it is not asked again.
export function answerChange(cfg, req, decision, nonce, receipt, opts, channel = 'chat') {
  const user = opts.user ?? os.userInfo().username;
  let who = checkApprover(cfg, channel, user);
  const item = readOwnerItem(cfg, req.id, opts);
  // 0.2.4 (FEWZHUN-105), 0.2.5 (D11): with nobody able to answer, the person at this computer answers the one card that adds them.
  if (!who.ok && channel === 'chat' && mayAnswerFirst(cfg, item, opts)) who = { ok: true, approver: { channel, id: user, name: String((item.kind === 'pane_approver' ? item.name : item.first?.name) || user) } };
  if (!who.ok) return who;
  if (!item || item.kind !== req.kind || noteSha(ownerItemText(item)) !== req.sha) return { ok: false, reason: `the change ${req.id} is missing or no longer the version asked about; nothing was applied` };
  // 0.2.3 round 2 (EGM S-G8): an item is decided once; an answer on another of its requests (chat, then the pane) records nothing.
  const rows = closedOwnerItems(cfg, opts);
  if (cardHides(item, rows)) { closeRequest(cfg, nonce, opts); return { ok: false, reason: `${req.id}: ${OUTDATED}` }; }
  if (rows.some((r) => r.id === req.id && r.decision)) { closeRequest(cfg, nonce, opts); return { ok: false, reason: `${req.id} was already decided; nothing was recorded` }; }
  if (rows.some((r) => r.id === req.id && (r.stale || r.unsent))) { closeRequest(cfg, nonce, opts); return { ok: false, reason: `${req.id} was closed before this answer, so nothing was recorded; propose it again` }; }
  const edited = decision === 'approve' && item.kind === 'vouch' ? editedSince(cfg, item.notes, opts) : {};
  if (decision === 'approve') {
    try {
      if (item.kind === 'vouch') recordVouched(cfg, item.notes.filter((n) => !edited.changed?.includes(n.id)), { by: item.by, listFile: null, listSha: item.list_sha }, opts);
      else if (item.kind === 'build') recordBuild(cfg, item, who.approver, { nonce, receipt, channel }, opts);
      else if (item.kind === 'config_change') applyChange({ file: cfg.file, mode: cfg.mode, workspace: cfg.workspace }, item);
      else if (item.kind === 'pane_approver') { addPaneApprover({ file: cfg.file, mode: cfg.mode, workspace: cfg.workspace }, item); registerPaneKey(cfg, item, opts); }
    } catch (e) {
      if (e.stale) { closeRequest(cfg, nonce, opts); closeOwnerItem(cfg, { id: item.id, stale: true, reason: e.message }, opts); }
      return { ok: false, reason: e.message };
    }
  }
  closeRequest(cfg, nonce, opts);
  const row = { id: req.id, sha: req.sha, decision, channel, approver_id: who.approver.id, approver_name: who.approver.name, nonce, receipt, ...edited };
  closeOwnerItem(cfg, row, opts);
  return { ok: true, row, change: true, ...(decision === 'approve' && ['config_change', 'pane_approver'].includes(item.kind) ? { settings: true } : {}) };
}
