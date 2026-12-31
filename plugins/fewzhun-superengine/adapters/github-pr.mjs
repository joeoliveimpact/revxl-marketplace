// github-pr.mjs: a merged pull request approves the notes it adds or changes, as merged. Drafts go to
// a branch, and the client's own agent pushes and opens the PR with its own access; Fewzhun never
// pushes. The merge is read straight from the GitHub API over HTTPS (node fetch), never through a `gh`
// binary, so a fake `gh` on PATH cannot answer for GitHub. Config approvals.github:
//   { repo: "owner/name", token_file }  a READ-ONLY token (fine-grained: Pull requests + Contents, read)
//                                       in a file only the owner and Fewzhun can read; never in an error.
// Calls: GET /repos/<repo>/pulls/<n> (merged, merged_by.login, merge_commit_sha), .../pulls/<n>/files
// (paged), and .../contents/<path>?ref=<merge commit> (the note as merged). The approver is the
// merged_by login (checked against approvals.approvers); the receipt is the repo, PR number and merge
// commit; verified_at is when GitHub said so. Each note's version is the sha of the file at the merge
// commit, so a later edit needs a new approval. Where the vault sits in the repo comes from local git
// (rev-parse --show-toplevel); it only maps paths, never decides who approved what.
// With signed approvals required, a GitHub row counts only after verify() re-reads it in that run.
import fs from 'node:fs';
import path from 'node:path';
import { run } from '../core/engine.mjs';
import { isValidId } from '../core/ids.mjs';
import { inFolders, parseNote } from '../core/notes.mjs';
import { folderFor } from '../core/schema.mjs';
import { checkApprover, noteSha } from '../core/approvals.mjs';

export const name = 'github';
export const API = 'https://api.github.com';
const gh = (cfg) => cfg.approvals?.github || {};

export function detect(cfg) {
  const g = gh(cfg);
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(g.repo ?? '')) || !g.token_file) return false;
  try { fs.accessSync(g.token_file, fs.constants.R_OK); return true; } catch { return false; }
}

function readToken(cfg) {
  let tok = '';
  try { tok = fs.readFileSync(gh(cfg).token_file, 'utf8').trim(); } catch (e) { throw new Error(`approvals.github.token_file cannot be read (${e.code || 'error'})`); }
  if (!tok) throw new Error('approvals.github.token_file is empty');
  return tok;
}

// One GET. -> parsed JSON (or text with raw), or null on 404. opts.fetch: a fetch-compatible transport (tests).
async function api(tok, pathq, { fetch: f = globalThis.fetch, raw = false } = {}) {
  let res;
  try {
    res = await f(`${API}${pathq}`, { headers: { authorization: `Bearer ${tok}`, accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'fewzhun' }, signal: AbortSignal.timeout(30000) });
  } catch (e) { throw new Error(`GitHub is not answering (${String(e?.message || e).split(tok).join('<token>')})`); }
  if (res.status === 404) return null;
  if (res.status !== 200) throw new Error(`GitHub answered HTTP ${res.status} for ${pathq.split('?')[0]}`);
  return raw ? res.text() : res.json();
}

// A server's staged draft sits outside the notes, where a merge approves nothing: it goes to the place promote gives it.
export function send(cards, cfg) {
  const at = (c) => (c.staged ? [folderFor(parseNote(c.text).fm.type, cfg), `${c.id}.md`].filter(Boolean).join('/').replace(/\/{2,}/g, '/') : c.path);
  return { files: cards.map(at).filter(Boolean),
    text: ['Commit these draft notes on a new branch and open a pull request with your own GitHub access. Fewzhun never pushes. A merge by a listed GitHub login approves the notes exactly as merged.',
      ...cards.filter((c) => c.staged).map((c) => `${c.id}: copy ${c.path} to ${at(c)} first, as it is`), ...cards.filter((c) => c.blocked).map((c) => `${c.id}: ${c.blocked}`)].join('\n') };
}

// opts.prs = PR numbers to read; opts.fetch (tests); opts.runner (local git, tests).
// -> decisions for core record(); .problems lists what was skipped and why.
export async function collect(cfg, { prs = [], fetch, runner = run } = {}) {
  const out = []; out.problems = [];
  const skip = (pr, why) => out.problems.push({ pr, reason: why });
  const repo = gh(cfg).repo;
  if (!detect(cfg)) { for (const pr of prs) skip(pr, 'approvals.github needs repo (owner/name) and a readable token_file'); return out; }
  const tok = readToken(cfg);
  let top = null;
  for (const pr of prs) {
    if (!/^\d{1,9}$/.test(String(pr))) { skip(pr, 'not a PR number'); continue; }
    let p; const files = [];
    try {
      p = await api(tok, `/repos/${repo}/pulls/${pr}`, { fetch });
      if (p) for (let page = 1; page <= 30; page++) {
        const got = await api(tok, `/repos/${repo}/pulls/${pr}/files?per_page=100&page=${page}`, { fetch });
        if (!Array.isArray(got)) break;
        files.push(...got);
        if (got.length < 100) break;
      }
    } catch (e) { skip(pr, e.message); continue; }
    if (!p) { skip(pr, `no PR ${pr} in ${repo}`); continue; }
    const oid = p.merge_commit_sha; const login = p.merged_by?.login;
    if (p.merged !== true || !oid || !login) { skip(pr, 'not merged'); continue; }
    const at = new Date().toISOString();
    if (top === null) {
      const t = runner('git', ['rev-parse', '--show-toplevel'], { cwd: cfg.vault, timeout: 30000 });
      top = t.code === 0 ? t.stdout.trim() : '';
    }
    if (!top) { skip(pr, 'the vault is not inside a git repository'); continue; }
    for (const f of files) {
      const repoRel = String(f?.filename ?? '');
      if (!/\.md$/i.test(repoRel) || f.status === 'removed') continue;
      const rel = path.relative(cfg.vault, path.resolve(top, repoRel)).split(path.sep).join('/');
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) continue;
      const spoke = Object.keys(cfg.spokes || {}).find((s) => inFolders(rel, cfg.spokes[s].folders));
      if (!spoke) continue;
      let text;
      try { text = await api(tok, `/repos/${repo}/contents/${repoRel.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(oid)}`, { fetch, raw: true }); } catch (e) { skip(pr, `${repoRel}: ${e.message}`); continue; }
      if (text === null) { skip(pr, `${repoRel}: not at the merge commit`); continue; }
      const id = String(parseNote(text).fm.id ?? '').trim();
      if (!isValidId(id)) { skip(pr, `${repoRel}: the note has no valid id`); continue; }
      out.push({ id, sha: noteSha(text), spoke, decision: 'approve', channel: 'github', approver_id: login,
        approver_name: login, receipt: { repo, pr: Number(pr), merge_commit: oid }, verified_at: at });
    }
  }
  return out;
}

// A recorded GitHub decision -> { ok } re-read from GitHub now: the PR is still merged by that login at
// that commit, the note at the merge commit is that exact version, and the login is a listed approver.
export async function verify(cfg, row, opts = {}) {
  const pr = row.receipt?.pr;
  if (!Number.isInteger(pr)) return { ok: false, reason: 'the receipt has no PR number' };
  if (row.receipt?.repo && row.receipt.repo !== gh(cfg).repo) return { ok: false, reason: `recorded for ${row.receipt.repo}, not ${gh(cfg).repo}` };
  const got = await collect(cfg, { ...opts, prs: [pr] });
  if (!got.length && got.problems.length) return { ok: null, reason: got.problems.map((p) => p.reason).join('; ') };
  const hit = got.find((d) => d.id === row.id && d.sha === row.sha);
  if (!hit) return { ok: false, reason: `PR ${pr} does not hold this version of ${row.id}` };
  if (hit.approver_id.toLowerCase() !== String(row.approver_id).toLowerCase()) return { ok: false, reason: `PR ${pr} was merged by ${hit.approver_id}, not ${row.approver_id}` };
  if (hit.receipt.merge_commit !== row.receipt.merge_commit) return { ok: false, reason: `PR ${pr} was merged as ${hit.receipt.merge_commit}, not ${row.receipt.merge_commit}` };
  const who = checkApprover({ ...cfg, approvals: { ...cfg.approvals, allow_any: false } }, 'github', hit.approver_id);
  if (!who.ok) return { ok: false, reason: who.reason };
  return { ok: true };
}

export const identify = (d) => ({ channel: 'github', id: d.approver_id ?? null, name: d.approver_name ?? null });
