"""Verdicts, the approval list, archive order and safety checks for a cold takeover, kept in
files so nothing depends on chat context. Every command that writes state refuses to
overwrite it unless --force, and the parent guard (never archive a parent while any child
stays open: archiving cascades) is re-applied after every change.

  python plan.py init <run> [--force]                verdicts.json (needs inventory.json, scope.json, summaries/)
  python plan.py check <run>                         verify every "Decided (owner)" quote against its extract
  python plan.py set <run> <id> archive|restart|open "<why>"
  python plan.py rollup <run>                        numbered approval-list.md
  python plan.py approve <run> all [--except 3,7]    freeze approved.json (refuses unknown numbers)
  python plan.py recheck <run> <inventory-now.json>  drop approved sessions that changed, got busy or gained children
  python plan.py order <run>                         approved ids, children before parents
  python plan.py after <run> <inventory-after.json>  cascade victims to unarchive, and approved ids still open
  python plan.py --selftest
"""
import glob, json, os, re, sys, tempfile

VERDICTS = ('archive', 'restart', 'open')
REQUIRED = ('id', 'parent', 'children', 'self_ancestor', 'busy', 'tier', 'kind', 'notify_target', 'workspace')
BLOCK_RE = re.compile(r'^### .*\((local_[\w-]+)[,)]', re.M)
READ_RE = re.compile(r'Read:\s*(complete|partial|summary only)', re.I)
DECIDED_RE = re.compile(r'\[(\d\d\.\d\d\.\d\d \d\d:\d\d)\]\s*"(.{1,90}?)"\s*(?:->|→)')
FIELD_RE = re.compile(r'^\W*(Did|Decided \(owner\)|Unfinished|Claims|Owns live things\?|Unanswered question|Linear|Family|Read)\W*:', re.M)
QUOTED_CLAUDE = re.compile(r're: ".*?" ->|\(quoting Claude:.*?\)', re.S)


def _path(run, name):
    return os.path.join(run, name)


def _load(run, name, default=None):
    p = _path(run, name) if not os.path.isabs(name) else name
    if not os.path.isfile(p):
        if default is not None:
            return default
        sys.exit(f'{name} not found. Run the earlier step first.')
    with open(p, encoding='utf-8') as f:
        return json.load(f)


def _save(run, name, data):
    with open(_path(run, name), 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)


def _rows(path_or_run, name='inventory.json'):
    rows = _load(path_or_run, name) if name else _load('', path_or_run)
    missing = [k for k in REQUIRED if rows and k not in rows[0]]
    if missing:
        sys.exit(f'Inventory is missing {missing}: it was made by an older inventory.py. Regenerate it.')
    return rows


def _resolve(sid, known):
    """A reader may cut an id short: accept a unique prefix of 20+ chars."""
    if sid in known:
        return sid
    hits = [k for k in known if len(sid) >= 20 and k.startswith(sid)]
    return hits[0] if len(hits) == 1 else sid


def _in_run(run, p, kind):
    """A batches.json path, rebuilt inside this run folder by its fixed place: summaries/<file> or
    extracts/<workspace>/<file>. Runs before 0.16.4 stored paths relative to the folder prepare ran
    in, so plan.py run from anywhere else found no notes and kept every session open; rebuilding
    by place also survives a moved run folder or another spelling of its path."""
    if not p:
        return p
    parts = os.path.normpath(p).split(os.sep)
    sub = ['summaries', parts[-1]] if kind == 'summary' else ['extracts', *parts[-2:]]
    return os.path.normcase(os.path.abspath(os.path.join(run, *sub)))


def _batch_ids(run):
    """summary file -> {id: extract} for the sessions that batch was given."""
    out = {}
    for b in _load(run, 'batches.json', []):
        out[_in_run(run, b.get('summary_file', ''), 'summary')] = {e['id']: _in_run(run, e.get('extract'), 'extract')
                                                                    for e in b['sessions']}
    return out


def summary_reads(run):
    """id -> 'complete' | 'partial' | 'summary only'. A file only counts for its own batch's ids, and
    'summary only' only for a session that had no extract to read."""
    out = {}
    owners = _batch_ids(run)
    for f in glob.glob(_path(run, os.path.join('summaries', '*.md'))):
        mine = owners.get(os.path.normcase(os.path.abspath(f)), {})
        text = open(f, encoding='utf-8').read()
        heads = list(BLOCK_RE.finditer(text))
        for i, m in enumerate(heads):
            block = text[m.end(): heads[i + 1].start() if i + 1 < len(heads) else len(text)]
            sid = _resolve(m.group(1), mine)
            if sid not in mine:
                continue
            r = READ_RE.search(block)
            state = r.group(1).lower() if r else 'partial'
            if state == 'summary only' and mine[sid]:
                state = 'partial'                       # it had an extract: "summary only" means it wasn't read
            if out.get(sid) != 'complete':
                out[sid] = state
    return out


def init(run, force=False):
    if os.path.exists(_path(run, 'verdicts.json')) and not force:
        sys.exit('verdicts.json exists (it may hold set verdicts). Use --force to rebuild it.')
    rows = _rows(run)
    scope = _load(run, 'scope.json')
    read_ids, sched_ids = set(scope.get('in_scope_ids') or []), set(scope.get('summary_only_ids') or [])
    reads = summary_reads(run)
    by = {r['id']: r for r in rows}
    busy_tree = set()
    for r in rows:
        if r['busy']:
            stack = list(r['children'])
            while stack:
                c = stack.pop()
                if c not in busy_tree:
                    busy_tree.add(c)
                    stack += by.get(c, {}).get('children', [])
    v = {}
    for r in rows:
        sid = r['id']
        if r['busy']:
            verdict, why = 'open', 'active in the last 15 minutes'
        elif sid in busy_tree:
            verdict, why = 'open', 'its parent is active right now'
        elif r['self_ancestor']:
            verdict, why = 'open', "this session's ancestor: archiving would cascade onto this session"
        elif r['notify_target']:
            verdict, why = 'open', 'an enabled scheduled task notifies this session'
        elif sid in read_ids:
            state = reads.get(sid)
            ok = state in ('complete', 'summary only')
            verdict, why = ('archive', 'notes taken') if ok else ('open', f'notes {state or "missing"}: not safe to archive')
        elif sid in sched_ids:
            verdict, why = 'archive', 'scheduled run, app summary only'
        else:
            verdict, why = 'open', 'not in scope this run'
        if verdict == 'archive' and r.get('other_account'):
            # this account's session tools cannot reach another account's sessions
            verdict, why = 'open', 'another account: read; archive it from the sidebar after switching accounts'
        v[sid] = {'verdict': verdict, 'why': why}
    _guard(rows, v)
    _save(run, 'verdicts.json', v)
    return v


def _decided_field(block):
    """The whole Decided (owner) field: its line plus every line up to the next field label."""
    lines, on = [], False
    for l in block.splitlines():
        if re.match(r'^\W*Decided \(owner\)\W*:', l):
            on = True
            lines.append(re.sub(r'^\W*Decided \(owner\)\W*:', '', l))
        elif on and FIELD_RE.match(l):
            break
        elif on:
            lines.append(l)
    return '\n'.join(lines).strip()


def _norm(s):
    """Unescape \\" and straighten curly quotes, then collapse whitespace: a reader may copy a quote JSON-escaped."""
    s = s.replace('\\"', '"')
    for a, b in (('\u201c', '"'), ('\u201d', '"'), ('\u2018', "'"), ('\u2019', "'")):
        s = s.replace(a, b)
    return ' '.join(s.split())


def check(run):
    """Every 'Decided (owner)' item must quote a real OWNER line: [MM.DD.YY HH:MM] "verbatim"."""
    batches = _load(run, 'batches.json')
    extract = {e['id']: _in_run(run, e.get('extract'), 'extract') for b in batches for e in b['sessions']}
    bad, seen = [], set()
    expected_ids = {e['id'] for b in batches for e in b['sessions']}
    for f in glob.glob(_path(run, os.path.join('summaries', '*.md'))):
        text = open(f, encoding='utf-8').read()
        heads = list(BLOCK_RE.finditer(text))
        for i, m in enumerate(heads):
            block = text[m.end(): heads[i + 1].start() if i + 1 < len(heads) else len(text)]
            sid = _resolve(m.group(1), expected_ids)
            seen.add(sid)
            field = _decided_field(block)
            if not field or re.match(r'\W*none\b', field, re.I):  # 'none' or 'none (0 owner messages)'
                continue
            items = DECIDED_RE.findall(field)
            # every item must carry its timestamp + quote: count the arrows and bullets that claim a decision
            claims = max(len(re.findall(r'->|→', field)), len([l for l in field.splitlines() if l.strip()]))
            if len(items) < claims:
                bad.append((sid, f'{claims - len(items)} decision(s) without [MM.DD.YY HH:MM] "quote" ->'))
            ex = extract.get(sid)
            body = open(ex, encoding='utf-8').read() if ex and os.path.isfile(ex) else ''
            for ts, quote in items:
                # only the OWNER line itself and its 4-space continuation lines, minus Claude's quoted parts
                recs = re.findall(rf'^### OWNER {re.escape(ts)}[^\n]*(?:\n    [^\n]*)*', body, re.M)
                own = [_norm(QUOTED_CLAUDE.sub(' ', r)) for r in recs]
                q = _norm(quote)
                if len(q) < 8:   # a short answer only counts if it is the whole message ("go", "B")
                    whole = [re.sub(r'^### OWNER \S+ \S+: ', '', o).replace(' (sent mid-turn)', '').strip().lower() for o in own]
                    ok = q.lower() in whole
                else:
                    ok = any(q in o for o in own)
                if not ok:
                    bad.append((sid, f'[{ts}] "{quote}" is not in the owner\'s own words on an OWNER line'))
    expected = {e['id'] for b in batches for e in b['sessions']}
    missing = sorted(expected - seen)
    if missing:
        bad.append(('(summaries)', f'{len(missing)} batched sessions have no summary block: {missing[:5]}'))
    return bad


def set_verdict(run, sid, verdict, why):
    if verdict not in VERDICTS:
        sys.exit(f'verdict must be one of {VERDICTS}')
    v = _load(run, 'verdicts.json')
    if sid not in v:
        sys.exit(f'{sid} is not in verdicts.json')
    r = next((r for r in _rows(run) if r['id'] == sid), {})
    if verdict == 'archive' and (r.get('busy') or r.get('self_ancestor') or r.get('notify_target') or r.get('other_account')):
        sys.exit(f'{sid} is busy, a notify target, this session\'s ancestor or on another account: it cannot be archived here.')
    v[sid] = {'verdict': verdict, 'why': why}
    _guard(_rows(run), v)
    _save(run, 'verdicts.json', v)


def _guard(rows, v):
    """A parent whose child stays open is not archived (archiving cascades). Repeat to a fixed point."""
    changed = True
    while changed:
        changed = False
        for r in rows:
            if v.get(r['id'], {}).get('verdict') == 'archive' and \
                    any(v.get(c, {}).get('verdict') != 'archive' for c in r['children']):
                v[r['id']] = {'verdict': 'open', 'why': 'a child stays open (archiving would cascade)'}
                changed = True


def _safe_ids(ids, rows_by, read_children=None):
    """Drop ids that are busy, gained children since read, or have a child not in ids. Fixed point."""
    ids = list(ids)
    changed = True
    while changed:
        changed = False
        keep = set(ids)
        for sid in list(ids):
            r = rows_by.get(sid)
            if r is None:
                continue
            grew = read_children is not None and set(r['children']) - set(read_children.get(sid, []))
            if r['busy'] or r.get('self_ancestor') or r.get('notify_target') or r.get('other_account') or grew \
                    or any(c not in keep for c in r['children']):
                ids.remove(sid)
                changed = True
    return ids


def rollup(run):
    rows = _rows(run)
    v = _load(run, 'verdicts.json')
    _guard(rows, v)
    _save(run, 'verdicts.json', v)
    by = {r['id']: r for r in rows}
    scope = _load(run, 'scope.json', {})
    listed = set(scope.get('in_scope_ids') or []) | set(scope.get('summary_only_ids') or [])
    hidden = 0
    items, lines, sched = [], ['# Approval list', '', 'Numbers are what the owner approves or excepts. '
                                'Scheduled runs are one line per task.', ''], {}
    for r in sorted(rows, key=lambda r: (r['workspace'], r.get('family_title') or '', r['parent'] is not None, r.get('title') or '')):
        if r['kind'] == 'scheduled' and v[r['id']]['verdict'] == 'archive':
            sched.setdefault(r.get('scheduledTaskId') or r.get('title'), []).append(r['id'])
            continue
        if r['id'] not in listed and v[r['id']]['verdict'] == 'open':
            hidden += 1
            continue
        items.append([r['id']])
        depth, p = 0, r['parent']
        while p in by and depth < 5:
            depth, p = depth + 1, by[p]['parent']
        vd = v[r['id']]
        kids = len(r['children'])
        lines.append(f"{len(items)}. {'  ' * depth}[{vd['verdict']}] {r.get('title') or '(untitled)'} "
                     f"({r['id']}, {r.get('lastActivityAt')}, {os.path.basename(r['workspace'])})"
                     f"{f' (also archives: {kids} children)' if kids and vd['verdict'] == 'archive' else ''}"
                     f"{' (Remote Control on: if the archive is refused, the owner archives it from the sidebar)' if r.get('remote_control') and vd['verdict'] == 'archive' else ''}"
                     f"{'' if vd['verdict'] == 'archive' else ' - ' + vd['why']}")
    for task, ids in sorted(sched.items(), key=lambda kv: str(kv[0])):
        items.append(ids)
        lines.append(f'{len(items)}. [archive] scheduled task {task}: {len(ids)} runs')
    if hidden:
        lines.append(f'\n(Not listed: {hidden} sessions outside this run\'s scope; they stay open.)')
    _save(run, 'items.json', items)
    with open(_path(run, 'approval-list.md'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')
    n = sum(1 for it in items for s in it if v[s]['verdict'] == 'archive')
    return n, len(items)


def approve(run, exceptions=(), force=False):
    if os.path.exists(_path(run, 'approved.json')) and not force:
        sys.exit('approved.json exists (recheck may have trimmed it). Use --force only to start the approval over.')
    if not os.path.exists(_path(run, 'approval-list.md')):
        sys.exit('No approval-list.md: run rollup first.')
    if os.path.getmtime(_path(run, 'verdicts.json')) > os.path.getmtime(_path(run, 'approval-list.md')):
        sys.exit('verdicts.json changed after approval-list.md was built: run rollup again and re-show it to the owner.')
    v = _load(run, 'verdicts.json')
    items = _load(run, 'items.json')
    unknown = [n for n in exceptions if not 1 <= n <= len(items)]
    if unknown:
        sys.exit(f'Unknown line numbers {unknown}: the list has 1-{len(items)}.')
    rows = _rows(run)
    by = {r['id']: r for r in rows}
    ids = [sid for n, item in enumerate(items, 1) if n not in exceptions for sid in item if v[sid]['verdict'] == 'archive']
    ids = _safe_ids(ids, by)
    _save(run, 'approved.json', {'ids': ids, 'excepted_lines': sorted(exceptions), 'gone': [],
                                 'read_state': {s: [by[s].get('lastActivityAt'), by[s].get('completedTurns'), by[s]['children']]
                                                for s in ids}})
    return ids


def recheck(run, fresh_path):
    ap = _load(run, 'approved.json')
    fresh = {r['id']: r for r in _rows(fresh_path, None)}
    changed = [s for s in ap['ids'] if s in fresh and
               [fresh[s].get('lastActivityAt'), fresh[s].get('completedTurns')] != ap['read_state'][s][:2]]
    gone = [s for s in ap['ids'] if s not in fresh]
    ids = [s for s in ap['ids'] if s not in changed and s not in gone]
    ids = _safe_ids(ids, fresh, {s: ap['read_state'][s][2] for s in ids})
    dropped = [s for s in ap['ids'] if s not in ids and s not in changed and s not in gone]
    ap.update(ids=ids, changed_since_read=changed, dropped_by_guard=dropped, gone=sorted(set(ap.get('gone', [])) | set(gone)))
    _save(run, 'approved.json', ap)
    return changed, gone, dropped


def order(run, last=()):
    ap = _load(run, 'approved.json')
    rows = {r['id']: r for r in _rows(run)}
    def depth(sid):
        d, p = 0, rows.get(sid, {}).get('parent')
        while p in rows and d < 20:
            d, p = d + 1, rows[p]['parent']
        return d
    return sorted(ap['ids'], key=lambda s: (s in last, -depth(s)))  # children first, the old master (last) at the end


def after(run, after_path, now_path=None):
    """Cascade victims = sessions open at the re-check (inventory-now) that are gone now,
    weren't approved, and descend from an approved session. Only those may be unarchived."""
    ap = _load(run, 'approved.json')
    base = {r['id']: r for r in _rows(now_path or _path(run, 'inventory-now.json'), None)}
    now = {r['id'] for r in _rows(after_path, None)}
    approved = set(ap['ids'])
    descendants = set()
    stack = [c for s in approved for c in base.get(s, {}).get('children', [])]
    while stack:
        c = stack.pop()
        if c not in descendants:
            descendants.add(c)
            stack += base.get(c, {}).get('children', [])
    vanished = set(base) - now - approved - set(ap.get('gone', []))
    victims = sorted(vanished & descendants)
    other = sorted(vanished - descendants)          # archived by someone else (Joe, another session): leave alone
    return victims, other, sorted(approved & now)


def _selftest_cwd():
    """12.09.26: prepare ran in the workspace and stored 'output/run/...' paths; init was given the
    absolute run path from another folder and marked every session 'notes missing'."""
    with tempfile.TemporaryDirectory() as ws:
        run = os.path.join(ws, 'summaries', 'run')                                 # names that collide with the
        os.makedirs(os.path.join(run, 'summaries')); os.makedirs(os.path.join(run, 'extracts', 'extracts'))  # fixed parts
        open(os.path.join(run, 'extracts', 'extracts', 'local_a.txt'), 'w', encoding='utf-8').write(
            '### OWNER 12.08.26 20:00: ship the new deck today\n')
        open(os.path.join(run, 'summaries', 'batch-1.md'), 'w', encoding='utf-8').write(
            '### a  (local_a, last active x)\nRead: complete\n'
            'Decided (owner): [12.08.26 20:00] "ship the new deck today" -> ship\n')
        rel = os.path.join('summaries', 'run')                                      # relative, as prepare stored it
        _save(run, 'batches.json', [{'summary_file': os.path.join(rel, 'summaries', 'batch-1.md'),
                                     'sessions': [{'id': 'local_a', 'extract': os.path.join(rel, 'extracts', 'extracts', 'local_a.txt')}]}])
        _save(run, 'inventory.json', [dict(id='local_a', title='a', kind='top', parent=None, children=[], tier='full',
                                           workspace=ws, family_title='a', lastActivityAt='12.08.26 20:00', completedTurns=3,
                                           busy=False, self_ancestor=False, notify_target=False, scheduledTaskId=None)])
        _save(run, 'scope.json', {'in_scope_ids': ['local_a'], 'summary_only_ids': []})
        here = os.getcwd()
        try:
            os.chdir(tempfile.gettempdir())                                        # any folder but the workspace
            v = init(run)
            assert v['local_a'] == {'verdict': 'archive', 'why': 'notes taken'}, v
            assert check(run) == [], check(run)                                    # the extract is found too
        finally:
            os.chdir(here)


def selftest():
    _selftest_cwd()
    with tempfile.TemporaryDirectory() as run:
        def R(i, **k):
            d = dict(id=i, title=i, kind='top', parent=None, children=[], tier='full', workspace='C:/W', family_title='f',
                     lastActivityAt='11.01.26 10:00', completedTurns=3, busy=False, self_ancestor=False,
                     notify_target=False, scheduledTaskId=None)
            d.update(k)
            return d
        rows = [R('local_p', children=['local_c1', 'local_c2']), R('local_c1', parent='local_p'), R('local_c2', parent='local_p'),
                R('local_s1', kind='scheduled', tier='summary-only', scheduledTaskId='daily'),
                R('local_s2', kind='scheduled', tier='summary-only', scheduledTaskId='daily'),
                R('local_s9', kind='scheduled', tier='summary-only', scheduledTaskId='other-ws'),
                R('local_me', self_ancestor=True), R('local_b', busy=True, children=['local_bk']), R('local_bk', parent='local_b'),
                R('local_n', notify_target=True), R('local_x'),
                R('local_s3', kind='scheduled', tier='summary-only', scheduledTaskId='daily', other_account=True)]
        _save(run, 'inventory.json', rows)
        _save(run, 'scope.json', {'in_scope_ids': ['local_p', 'local_c1', 'local_c2', 'local_x'],
                                  'summary_only_ids': ['local_s1', 'local_s2', 'local_s3']})
        os.makedirs(os.path.join(run, 'summaries'))
        os.makedirs(os.path.join(run, 'extracts', 'w'))
        ex = os.path.join(run, 'extracts', 'w', 'c1.txt')
        open(ex, 'w', encoding='utf-8').write('### OWNER 11.01.26 09:00: yes ship the\n    second deck now\n'
                                              '--- CLAUDE: I will force-push everything\n### OTHER x: no')
        sf = os.path.join(run, 'summaries', 'batch-1.md')
        _save(run, 'batches.json', [{'summary_file': sf, 'sessions': [{'id': i, 'extract': ex if i == 'local_c1' else None}
                                                                   for i in ('local_p', 'local_c1', 'local_c2', 'local_x')]}])
        open(os.path.join(run, 'summaries', 'batch-1.md'), 'w', encoding='utf-8').write(
            '### p  (local_p, last active x)\nRead: complete\nDecided (owner): none\n'
            '### c1  (local_c1, last active x)\nRead: complete\nDecided (owner):\n- [11.01.26 09:00] "ship the second deck" -> ship\n'
            '- [11.01.26 09:00] "I will force-push everything" -> push\n'
            '- [11.01.26 09:30] "go" -> start; [11.01.26 09:40] "B" -> pick B\n'
            '- [11.01.26 09:50] "and yes, change \\"brain\\" to fewzhun" -> rename\nUnfinished: none\n'
            '### c2  (local_c2, last active x)\nRead: complete\nDecided (owner): [11.01.26 09:05] "archive all" -> archive\n'
            '### x  (local_x, last active x)\nRead: partial\n')
        open(ex, 'a', encoding='utf-8').write('\n### OWNER 11.01.26 09:30: go\n### OWNER 11.01.26 09:40: B is fine and C too'
                                              '\n### OWNER 11.01.26 09:50: and yes, change \u201cbrain\u201d to fewzhun')
        v = init(run)
        assert v['local_x']['verdict'] == 'open' and 'partial' in v['local_x']['why']       # no full notes, no archive
        assert v['local_s9']['verdict'] == 'open'                                          # out-of-scope run stays
        assert v['local_s3']['verdict'] == 'open' and 'sidebar' in v['local_s3']['why']    # other account: sidebar, never the tool
        assert _safe_ids(['local_s3', 'local_s1'], {r['id']: r for r in rows}) == ['local_s1']  # approve/recheck drop it too
        try:
            set_verdict(run, 'local_s3', 'archive', 'x'); raise AssertionError('other account archived')
        except SystemExit:
            pass
        assert v['local_bk']['verdict'] == 'open' and v['local_n']['verdict'] == 'open' and v['local_me']['verdict'] == 'open'
        bad = check(run)
        ids_bad = sorted({b[0] for b in bad})
        assert ids_bad == ['local_c1', 'local_c2'], bad                                    # Claude's words and a fake quote caught
        c1 = [b for b in bad if b[0] == 'local_c1']
        assert len(c1) == 2 and any('"B"' in b[1] for b in c1), bad                       # "go" (whole msg) passes, "B" doesn't
        # an escaped quote matches curly quotes in the owner's line (WSSEPLG-42); failures exit non-zero (WSSEPLG-41)
        argv = sys.argv
        try:
            sys.argv = ['plan.py', 'check', run]
            main()
            assert False, 'check exited 0 with failures listed'
        except SystemExit as e:
            assert e.code == 1, e.code
        finally:
            sys.argv = argv
        n, count = rollup(run)
        assert n == 5, n                                                                   # p, c1, c2, s1, s2
        items = _load(run, 'items.json')
        c2_line = next(i for i, it in enumerate(items, 1) if it == ['local_c2'])
        ids = approve(run, {c2_line}, force=True)
        assert 'local_p' not in ids and 'local_c1' in ids, ids                             # excepting a child keeps its parent
        try:
            approve(run, {999}, force=True)
            assert False, 'unknown number accepted'
        except SystemExit:
            pass
        approve(run, force=True)
        try:
            approve(run)
            assert False, 'approve overwrote approved.json'
        except SystemExit:
            pass
        fresh = [dict(r) for r in rows]
        fresh[1]['completedTurns'] = 9                                                     # c1 changed during the wait
        _save(run, 'inventory-now.json', fresh)
        changed, gone, dropped = recheck(run, _path(run, 'inventory-now.json'))
        assert changed == ['local_c1'] and 'local_p' in dropped, (changed, dropped)       # parent drops with it
        _save(run, 'approved.json', {'ids': ['local_p', 'local_c1', 'local_c2'], 'gone': [], 'read_state': {}})
        assert order(run)[-1] == 'local_p' and order(run, {'local_c1'})[-1] == 'local_c1'
        _save(run, 'approved.json', {'ids': ['local_p'], 'gone': [], 'read_state': {}})
        _save(run, 'after.json', [r for r in rows if r['id'] not in ('local_p', 'local_c2', 'local_x')])
        victims, other, still = after(run, _path(run, 'after.json'))
        assert victims == ['local_c2'] and other == ['local_x'] and still == [], (victims, other)
        try:
            init(run)
            assert False, 'overwrote verdicts'
        except SystemExit:
            pass
    print('selftest passed')


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    a = sys.argv[1:]
    if not a or a[0] in ('-h', '--help'):
        sys.exit(__doc__)
    if a[0] == '--selftest':
        return selftest()
    cmd, run = a[0], a[1] if len(a) > 1 else ''
    if cmd == 'init':
        v = init(run, '--force' in a)
        print(f"{len(v)} verdicts: " + ', '.join(f"{x} {sum(1 for y in v.values() if y['verdict'] == x)}" for x in VERDICTS))
    elif cmd == 'check':
        bad = check(run)
        print('all owner decisions match an OWNER line' if not bad else '\n'.join(f'{s}: {why}' for s, why in bad))
        if bad:
            sys.exit(1)
    elif cmd == 'set':
        set_verdict(run, a[2], a[3], a[4] if len(a) > 4 else '')
        print(f'{a[2]}: {a[3]} (run rollup again before asking the owner)')
    elif cmd == 'rollup':
        n, count = rollup(run)
        print(f'approval-list.md: {count} numbered lines, {n} sessions to archive')
    elif cmd == 'approve':
        if len(a) < 3 or a[2] != 'all':
            sys.exit('usage: plan.py approve <run> all [--except 3,7]')
        exc = set()
        if '--except' in a:
            toks = [t for t in re.split(r'[,\s]+', ' '.join(x for x in a[a.index('--except') + 1:] if x != '--force')) if t]
            if not toks:
                sys.exit('--except needs line numbers, e.g. --except 3,7 or 12-20')
            for t in toks:
                m = re.fullmatch(r'(\d+)(?:-(\d+))?', t)
                if not m:
                    sys.exit(f'--except: {t!r} is not a line number or range')
                exc |= set(range(int(m.group(1)), int(m.group(2) or m.group(1)) + 1))
        print(f'approved.json: {len(approve(run, exc, "--force" in a))} sessions frozen')
    elif cmd == 'recheck':
        changed, gone, dropped = recheck(run, a[2])
        print(f'changed since read: {changed or "none"}\nalready gone: {gone or "none"}\n'
              f'dropped by the parent/busy guard: {dropped or "none"}')
    elif cmd == 'order':
        last = a[a.index('--last') + 1:a.index('--last') + 2] if '--last' in a else []
        print('\n'.join(order(run, set(last))))
    elif cmd == 'after':
        victims, other, still = after(run, a[2])
        print(f'unarchive (cascade victims of this run): {victims or "none"}\n'
              f'archived by someone else, leave alone: {other or "none"}\nstill open though approved: {still or "none"}')
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
