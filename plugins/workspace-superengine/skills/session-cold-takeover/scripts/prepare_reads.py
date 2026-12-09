"""Turn an inventory into scoped extracts, reader batch files and a scheduled-run digest.

Scope is set by flags, never by hand-editing JSON: --workspace (repeatable; folder name or
path) and --old / --triage = read | summary. Out-of-scope rows stay in the inventory (they
still matter for parents and cascades); scope.json records what was chosen.
Extracts are named <session id>.txt (titles hold ':' which Windows turns into a hidden
stream) and capped at --max-kb by dropping the oldest Claude replies. Batches keep each
family together and pack small families across workspaces up to --batch-kb. Each batch gets
batches/batch-<n>.md, which the takeover-reader agent opens itself.

Usage:
  python prepare_reads.py <run folder> [--workspace NAME ...] [--old read|summary] [--triage read|summary]
  python prepare_reads.py --selftest
Reads <run folder>/inventory.json; writes extracts/, batches/, batches.json, scope.json,
scheduled-digest.md. Refuses to overwrite an earlier prepare unless --force.
"""
import argparse, collections, json, os, re, shutil, sys, tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from extract_transcript import extract  # noqa: E402

BATCH_KB = 150   # a Sonnet reader finishes ~150 KB of extracts with room to write its summary
MAX_SESSIONS = 20  # a reader writes one block per session in a single Write; keep that manageable
MAX_KB = 140     # one extract never exceeds a batch, so no reader is handed more than it can finish
NOTES = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'references', 'notes-format.md'))
REQUIRED = ('children', 'self_ancestor', 'notify_target', 'real_workspace', 'busy')
ENTRY_KEYS = ('id', 'title', 'kind', 'family', 'family_title', 'parent', 'children', 'tier', 'lastActivityAt',
              'workspace', 'cwd', 'summary', 'needs_action', 'error', 'queued_notes', 'self_ancestor')


def slug(path):
    return re.sub(r'[^\w.-]+', '-', os.path.basename(os.path.normpath(path)) or 'root').strip('-')[:60]


def _norm(p):
    return os.path.normcase(os.path.normpath(p))


def ws_match(r, names):
    return any(_norm(w) == _norm(r['workspace']) or w.lower() == os.path.basename(_norm(r['workspace'])).lower()
               for w in names)


def in_workspaces(r, workspaces, skip):
    return (not workspaces or ws_match(r, workspaces)) and not (skip and ws_match(r, skip))


def in_scope(r, workspaces, old, triage, skip=()):
    if not in_workspaces(r, workspaces, skip):
        return False
    if r['tier'] == 'summary-only' or (r['tier'] == 'brief' and old == 'summary') or (r['tier'] == 'triage' and triage == 'summary'):
        return False
    return True


def prepare(rows, run_dir, workspaces=(), old='read', triage='read', batch_kb=BATCH_KB, max_kb=MAX_KB, skip=()):
    run_dir = os.path.abspath(run_dir)  # batches.json paths must work from any folder (readers, plan.py)
    families = collections.OrderedDict()
    problems = []
    for r in rows:
        if not in_scope(r, workspaces, old, triage, skip):
            continue
        e = {k: r.get(k) for k in ENTRY_KEYS}
        try:
            if not r['transcripts']:
                e.update(extract=None, kb=0, note='no transcript on disk: use the app summary')
            else:
                out = os.path.join(run_dir, 'extracts', slug(r['workspace']), f"{r['id']}.txt")
                os.makedirs(os.path.dirname(out), exist_ok=True)
                text = extract(r['transcripts'], brief=r['tier'] != 'full', max_kb=max_kb, side=r['kind'] == 'side' and not r.get('btw'))
                with open(out, 'w', encoding='utf-8') as f:
                    f.write(text)
                e.update(extract=out, kb=round(len(text.encode('utf-8')) / 1024, 1))
        except (OSError, ValueError) as ex:  # one vanished or unreadable transcript never stops the run
            e.update(extract=None, kb=0, note=f'extract failed: {ex}')
            problems.append(r['id'])
        families.setdefault(r['family'], []).append(e)
    # pack families, biggest first; a family bigger than batch_kb is split into chunks of whole sessions
    chunks = []
    for fam in families.values():
        cur = []
        for e in fam:
            if cur and (sum(x['kb'] for x in cur) + e['kb'] > batch_kb or len(cur) >= MAX_SESSIONS):
                chunks.append(cur)
                cur = []
            cur.append(e)
        chunks.append(cur)
    batches = []
    for fam in sorted(chunks, key=lambda f: -sum(e['kb'] for e in f)):
        kb = sum(e['kb'] for e in fam)
        target = next((b for b in batches if b['kb'] + kb <= batch_kb and len(b['sessions']) + len(fam) <= MAX_SESSIONS), None)
        if target is None or kb > batch_kb:
            target = {'kb': 0, 'sessions': []}
            batches.append(target)
        target['sessions'] += fam
        target['kb'] = round(target['kb'] + kb, 1)
    os.makedirs(os.path.join(run_dir, 'batches'), exist_ok=True)
    os.makedirs(os.path.join(run_dir, 'summaries'), exist_ok=True)
    for i, b in enumerate(batches, 1):
        b['batch'] = i
        summary = os.path.join(run_dir, 'summaries', f'batch-{i}.md')
        b['summary_file'] = summary
        lines = [f'# Reader batch {i} ({b["kb"]} KB, {len(b["sessions"])} sessions)', '',
                 f'Summary format: read §1 of {NOTES}.',
                 f'Write your summary blocks to: {summary}', '', '## Sessions']
        for e in b['sessions']:
            lines.append('- ' + json.dumps(e, ensure_ascii=False))
        with open(os.path.join(run_dir, 'batches', f'batch-{i}.md'), 'w', encoding='utf-8') as f:
            f.write('\n'.join(lines) + '\n')
    with open(os.path.join(run_dir, 'batches.json'), 'w', encoding='utf-8') as f:
        json.dump(batches, f, ensure_ascii=False, indent=1)
    with open(os.path.join(run_dir, 'scope.json'), 'w', encoding='utf-8') as f:
        json.dump({'workspaces': list(workspaces) or 'all', 'skip': list(skip), 'old': old, 'triage': triage,
                   'summary_only_ids': [r['id'] for r in rows if r['tier'] == 'summary-only' and in_workspaces(r, workspaces, skip)],
                   'in_scope_ids': [e['id'] for b in batches for e in b['sessions']], 'problems': problems}, f, indent=1)
    write_digest(rows, run_dir)
    return batches


def write_digest(rows, run_dir):
    """One line per scheduled task: how many open runs, date range, and anything that needs a look."""
    tasks = collections.defaultdict(list)
    for r in rows:
        if r['kind'] == 'scheduled':
            tasks[r.get('scheduledTaskId') or r['title']].append(r)
    out = ['# Scheduled runs digest', '', '| Task | Open runs | Oldest | Newest | Flagged runs |', '|---|---|---|---|---|']
    for t, rs in sorted(tasks.items(), key=lambda kv: -len(kv[1])):
        rs.sort(key=lambda r: r['_ms'] if '_ms' in r else r['lastActivityAt'])
        flagged = [f"{r['lastActivityAt']}: {r['error'] or r['needs_action'] or ('no summary' if not r['summary'] else 'owner continued')}"
                   for r in rs if r['tier'] == 'triage']
        out.append(f"| {t} | {len(rs)} | {rs[0]['lastActivityAt']} | {rs[-1]['lastActivityAt']} | "
                   f"{'; '.join(flagged[:5]) + (f' (+{len(flagged) - 5} more)' if len(flagged) > 5 else '') or 'none'} |")
    with open(os.path.join(run_dir, 'scheduled-digest.md'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(out) + '\n')


def selftest():
    with tempfile.TemporaryDirectory() as d:
        t = os.path.join(d, 't.jsonl')
        open(t, 'w', encoding='utf-8').write('\n'.join(json.dumps({'type': 'assistant', 'uuid': f'u{i}', 'message': {'content': [
            {'type': 'text', 'text': f'reply {i} ' + 'y' * 1100}]}}) for i in range(40)))
        def row(i, tier, ws='C:/W', fam=None, kind='top', task=None):
            return dict(id=f'local_{i}', title='T: a:b', kind=kind, family=fam or f'local_{i}', family_title='x',
                        parent=None, children=[], tier=tier, lastActivityAt=f'11.0{i % 9}.26', workspace=ws, cwd=ws,
                        summary='' if tier == 'triage' else 'ok', needs_action='', error=None, queued_notes='',
                        self_ancestor=False, scheduledTaskId=task, transcripts=[t], notify_target=False,
                        real_workspace=True, busy=False)
        rows = [row(1, 'full'), row(2, 'full', fam='local_1'), row(3, 'summary-only', kind='scheduled', task='daily'),
                row(4, 'brief', 'C:/Other'), row(5, 'triage', kind='scheduled', task='daily'),
                dict(row(6, 'full'), transcripts=[os.path.join(d, 'gone.jsonl')])]
        run = os.path.join(d, 'run')
        bs = prepare(rows, run, batch_kb=60, max_kb=20)
        ids = [s['id'] for b in bs for s in b['sessions']]
        assert 'local_3' not in ids and len(ids) == 5, ids                     # summary-only not read
        assert sum(1 for b in bs for s in b['sessions'] if s['id'] in ('local_1', 'local_2')) == 2
        assert all(s['kb'] <= 21 for b in bs for s in b['sessions'])            # max_kb cap holds
        assert all(s['extract'] is None or os.path.basename(s['extract']) == s['id'] + '.txt' for b in bs for s in b['sessions'])
        assert json.load(open(os.path.join(run, 'scope.json')))['problems'] == ['local_6']  # vanished file noted, run continues
        assert os.path.isfile(os.path.join(run, 'batches', 'batch-1.md'))
        dig = open(os.path.join(run, 'scheduled-digest.md'), encoding='utf-8').read()
        assert '| daily | 2 |' in dig and 'no summary' in dig
        assert json.load(open(os.path.join(run, 'scope.json')))['summary_only_ids'] == ['local_3']
        big = prepare([row(7, 'full', fam='F'), row(8, 'full', fam='F'), row(9, 'full', fam='F')], os.path.join(d, 'run4'),
                      batch_kb=25, max_kb=20)
        assert len(big) >= 2 and all(b['kb'] <= 25 for b in big), [b['kb'] for b in big]   # oversized family split
        skipped = prepare(rows, os.path.join(d, 'run5'), skip=['C:\\W'])
        assert [s['id'] for b in skipped for s in b['sessions']] == ['local_4']
        only = prepare(rows, os.path.join(d, 'run2'), workspaces=['Other'], old='read')
        assert [s['id'] for b in only for s in b['sessions']] == ['local_4']
        none = prepare(rows, os.path.join(d, 'run3'), old='summary', triage='summary')
        assert 'local_4' not in [s['id'] for b in none for s in b['sessions']]
        here = os.getcwd()
        try:
            os.chdir(d)                                                          # a run folder typed relative
            rel = prepare(rows, 'run6')
        finally:
            os.chdir(here)
        paths = [b['summary_file'] for b in rel] + [s['extract'] for b in rel for s in b['sessions'] if s['extract']]
        assert paths and all(os.path.isabs(p) for p in paths), paths            # batches.json works from any folder
    print('selftest passed')


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('run_dir', nargs='?')
    ap.add_argument('--workspace', action='append', default=[], help='folder name or path; repeat for more; default all')
    ap.add_argument('--skip-workspace', action='append', default=[], help='folder name or path to leave out')
    ap.add_argument('--old', choices=['read', 'summary'], default='read', help='sessions idle 30+ days')
    ap.add_argument('--triage', choices=['read', 'summary'], default='read', help='flagged scheduled runs')
    ap.add_argument('--batch-kb', type=float, default=BATCH_KB)
    ap.add_argument('--max-kb', type=float, default=MAX_KB)
    ap.add_argument('--force', action='store_true', help='replace an earlier prepare in this run folder')
    ap.add_argument('--selftest', action='store_true')
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    inv = os.path.join(a.run_dir or '', 'inventory.json')
    if not (a.run_dir and os.path.isfile(inv)):
        sys.exit('Usage: prepare_reads.py <run folder holding inventory.json> [flags]')
    if os.path.exists(os.path.join(a.run_dir, 'batches.json')):
        if not a.force:
            sys.exit('This run folder was already prepared. Re-run with --force to replace it '
                     '(summaries already written by readers would no longer match the batch numbers).')
        for sub in ('extracts', 'batches', 'summaries'):  # old summaries would not match the new batch numbers
            shutil.rmtree(os.path.join(a.run_dir, sub), ignore_errors=True)
    with open(inv, encoding='utf-8') as f:
        rows = json.load(f)
    missing = [k for k in REQUIRED if rows and k not in rows[0]]
    if missing:
        sys.exit(f'inventory.json lacks {missing}: it was made by an older inventory.py. Regenerate it.')
    bs = prepare(rows, a.run_dir, a.workspace, a.old, a.triage, a.batch_kb, a.max_kb, a.skip_workspace)
    if not bs:
        sys.exit('No session matched the scope (check the --workspace spelling). Nothing prepared.')
    n = sum(len(b['sessions']) for b in bs)
    print(f'{n} sessions in {len(bs)} reader batches, {sum(b["kb"] for b in bs):.0f} KB of extracts '
          f'(largest batch {max(b["kb"] for b in bs):.0f} KB). Rough reader cost: about '
          f'{sum(b["kb"] for b in bs) / 4 + 25 * len(bs):.0f}k Sonnet tokens.')
    print(f'Scheduled-run digest: {os.path.join(a.run_dir, "scheduled-digest.md")}')


if __name__ == '__main__':
    main()
