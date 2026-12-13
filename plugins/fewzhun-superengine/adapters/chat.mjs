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
// who answered; Reject leaves every note to be asked one by one.
import os from 'node:os';
import { cardText, checkApprover, closeOwnerItem, closeRequest, newNonce, noteSha, openRequest, ownerItemText, readOwnerItem, readRequest, record, recordBuild, recordVouched, showText, signingRequired } from '../core/approvals.mjs';
import { applyChange } from '../core/spoke.mjs';
import { stripPrivate } from '../core/notes.mjs';

export const name = 'chat';
export const TAG_RX = /\[fz:([A-Za-z0-9_-]{8,64})\]/;
export const OPTIONS = { approve: 'Approve', reject: 'Reject' };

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
      const question = `Apply this owner setting change exactly as shown: ${c.key} (change ${c.id}, version ${c.sha.slice(0, 12)})? [fz:${nonce}]`;
      openRequest(cfg, c, 'chat', { nonce, extra: { question, kind: 'config_change' } }, opts);
      return { id: c.id, nonce, show: c.text, ask: { questions: [{ question, header: 'Setting', multiSelect: false,
        options: [{ label: OPTIONS.approve, description: 'Apply the change shown above' }, { label: OPTIONS.reject, description: 'Leave the setting as it is' }] }] } };
    }
    if (c.kind === 'guard_override') {
      // The call itself is in the question, so the person answers about exactly what runs (whatever Claude shows).
      const question = `Let Claude run this blocked call once, within 10 minutes: ${c.tool} ${showText(c.command)} in folder ${showText(c.cwd)} (${c.id}, version ${c.sha.slice(0, 12)})? [fz:${nonce}]`;
      openRequest(cfg, c, 'chat', { nonce, extra: { question, kind: 'guard_override' } }, opts);
      return { id: c.id, nonce, show: c.text, ask: { questions: [{ question, header: 'Allow once', multiSelect: false,
        options: [{ label: OPTIONS.approve, description: 'Allow exactly this call, once' }, { label: OPTIONS.reject, description: 'Keep it blocked' }] }] } };
    }
    if (c.kind === 'vouch') {
      const question = `Count these ${c.notes.length} imported note(s) as approved, exactly as listed (vouched for by ${String(c.by).replace(/["\r\n]+/g, ' ').slice(0, 60)}; ${c.id}, version ${c.sha.slice(0, 12)})? [fz:${nonce}]`;
      openRequest(cfg, c, 'chat', { nonce, extra: { question, kind: 'vouch' } }, opts);
      return { id: c.id, nonce, show: c.text, ask: { questions: [{ question, header: 'Vouched', multiSelect: false,
        options: [{ label: OPTIONS.approve, description: 'These versions were approved before Fewzhun' }, { label: OPTIONS.reject, description: 'They wait for approval one by one' }] }] } };
    }
    if (c.kind === 'build') {
      const question = `Approve these ${c.notes.length} note(s) in spoke ${String(c.spoke).slice(0, 60)} with this one approval, exactly the versions listed (plan and sample shown; ${c.id}, version ${c.sha.slice(0, 12)})? [fz:${nonce}]`;
      openRequest(cfg, c, 'chat', { nonce, extra: { question, kind: 'build' } }, opts);
      return { id: c.id, nonce, show: stripPrivate(c.text), ask: { questions: [{ question, header: 'Build', multiSelect: false,
        options: [{ label: OPTIONS.approve, description: 'These versions count as approved; promote then publishes them' }, { label: OPTIONS.reject, description: 'Each note waits to be asked one by one' }] }] } };
    }
    if (!opts.details) c = { ...c, plain: true }; // the plain card (title, spoke, note text, what it replaces) unless --details
    const title = stripPrivate(c.title).replace(/["\r\n]+/g, ' ').slice(0, 120);
    // A retire card (fewzhun approvals retire): the rule in force now; Reject takes it out of the rule files.
    const question = c.retire ? `Keep this rule in force, exactly as shown: ${title} (spoke ${c.spoke}, id ${c.id}, version ${c.sha.slice(0, 12)})? Reject retires it. [fz:${nonce}]`
      : `Approve this exact version of the note: ${title} (spoke ${c.spoke}, id ${c.id}, version ${c.sha.slice(0, 12)})? [fz:${nonce}]`;
    openRequest(cfg, c, 'chat', { nonce, extra: { question } }, opts);
    return { id: c.id, nonce, show: stripPrivate(cardText(c)), ask: { questions: [{
      question,
      header: c.retire ? 'Retire' : 'Approve', multiSelect: false,
      options: c.retire ? [{ label: OPTIONS.approve, description: 'Keep the rule in force' }, { label: OPTIONS.reject, description: 'Retire it: agents stop getting it at the next rules run' }]
        : [{ label: OPTIONS.approve, description: 'Approve the version shown above' }, { label: OPTIONS.reject, description: 'Set it aside' }],
    }] } };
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
  for (const { question, answer } of answersFrom(input)) {
    const m = TAG_RX.exec(question);
    if (!m) continue;
    if (offHere(cfg)) { res.push({ nonce: m[1], ok: false, reason: OFF }); continue; }
    const decision = Object.keys(OPTIONS).find((k) => OPTIONS[k].toLowerCase() === answer.trim().toLowerCase());
    if (!decision) { res.push({ nonce: m[1], ok: false, reason: `the answer "${answer}" is neither Approve nor Reject; nothing was recorded` }); continue; }
    const req = readRequest(cfg, m[1], opts);
    if (!req || req.channel !== 'chat') { res.push({ nonce: m[1], ok: false, reason: 'no open chat request for that nonce: it was already decided, or never sent' }); continue; }
    if (typeof req.question !== 'string' || req.question !== question) { res.push({ nonce: m[1], ok: false, reason: 'the question was not the exact one this install asked, so the answer records nothing' }); continue; }
    if (['config_change', 'vouch', 'build', 'guard_override'].includes(req.kind)) { res.push({ nonce: m[1], ...answerChange(cfg, req, decision, m[1], { session: input.session_id ?? null, tool_use_id: input.tool_use_id ?? null }, opts) }); continue; }
    const r = record(cfg, { id: req.id, sha: req.sha, spoke: req.spoke, decision, channel: 'chat', approver_id: opts.user ?? os.userInfo().username,
      nonce: m[1], receipt: { nonce: m[1], session: input.session_id ?? null, tool_use_id: input.tool_use_id ?? null } }, opts);
    res.push({ nonce: m[1], ...r });
  }
  return res;
}

// The person's answer to a setting change: a listed chat approver, and the stored change still renders
// to the version asked about. Approve applies it (only to the config version it was proposed against),
// Reject leaves the setting. Either way the request and the change are closed with the answer on record. A guard
// override applies nothing: its closed approve row is the one-time grant the guard reads (core/approvals useGuardGrant).
// channel: chat, or pane for a guard override pressed in the pane (adapters/pane.mjs, after its key check).
export function answerChange(cfg, req, decision, nonce, receipt, opts, channel = 'chat') {
  const who = checkApprover(cfg, channel, opts.user ?? os.userInfo().username);
  if (!who.ok) return who;
  const item = readOwnerItem(cfg, req.id, opts);
  if (!item || item.kind !== req.kind || noteSha(ownerItemText(item)) !== req.sha) return { ok: false, reason: `the change ${req.id} is missing or no longer the version asked about; nothing was applied` };
  if (decision === 'approve') {
    try {
      if (item.kind === 'vouch') recordVouched(cfg, item.notes, { by: item.by, listFile: null, listSha: item.list_sha }, opts);
      else if (item.kind === 'build') recordBuild(cfg, item, who.approver, { nonce, receipt }, opts);
      else if (item.kind === 'config_change') applyChange({ file: cfg.file, mode: cfg.mode, workspace: cfg.workspace }, item);
    } catch (e) { return { ok: false, reason: e.message }; }
  }
  closeRequest(cfg, nonce, opts);
  const row = { id: req.id, sha: req.sha, decision, channel, approver_id: who.approver.id, approver_name: who.approver.name, nonce, receipt };
  closeOwnerItem(cfg, row, opts);
  return { ok: true, row, change: true };
}
