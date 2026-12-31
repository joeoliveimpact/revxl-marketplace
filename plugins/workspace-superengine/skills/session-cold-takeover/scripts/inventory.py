"""Inventory open Claude Code Desktop sessions from the app's own session files. Reads nothing
from any session's context and wakes nothing.

Each session has a small file, <app data>/claude-code-sessions/<acct>/<org>/local_<id>.json,
holding the exact transcript id (cliSessionId, plus priorCliSessionIds after a resume), the
parent (spawnedFrom), scheduledTaskId, error, and the app's own one-line summary of the last
turn (postTurnSummary). This script turns those into one row per session with its workspace,
family, kind, age tier and transcript paths, so no title guessing is needed.

<app data> is usually %APPDATA%/Claude, but some installs keep it in
%LOCALAPPDATA%/Claude-Data/claude_<profile>/ (see find_data_dir).

Usage:
  python inventory.py --self <this session's local_ id> -o inventory.json   # every workspace
  python inventory.py --self <id> --under "C:/Workspaces/Content Studio"     # one folder tree
  python inventory.py --selftest
Other accounts' recently used session stores on this PC are read too (rows marked
other_account); --this-account-only skips them.
Prints a count table; -o writes the full rows as JSON.
"""
import argparse, collections, glob, json, os, sys, tempfile, time
from datetime import datetime, timezone

APPDATA = os.environ.get('APPDATA') or (os.path.expanduser('~/Library/Application Support') if sys.platform == 'darwin'
                                        else os.path.expanduser('~/AppData/Roaming'))


def _store_age(data_dir):
    """Newest session file in a data folder's store, -1 if none. A folder's own mtime moves only when
    its direct children change, not when session files two levels down are written."""
    root = glob.escape(os.path.join(data_dir, 'claude-code-sessions'))
    best = -1
    for f in glob.glob(os.path.join(root, '*', '*', 'local_*.json')):
        try:
            best = max(best, os.path.getmtime(f))
        except OSError:
            continue  # deleted mid-scan
    return best


def find_data_dir(env=None, here=__file__):
    """The Desktop app's data folder: the first that holds claude-code-sessions, in this order:
    CLAUDE_DESKTOP_DATA, the folder above this plugin's own rpm folder (the app installs plugins
    there, so this follows any layout), %LOCALAPPDATA%/Claude-Data/claude_*/ (newest store first),
    then %APPDATA%/Claude. Only the default location was checked before 0.16.3, so installs using
    the Claude-Data layout failed with 'No session store'. Falls back to %APPDATA%/Claude."""
    env = os.environ if env is None else env
    appdata = env.get('APPDATA') or APPDATA
    cands = [env.get('CLAUDE_DESKTOP_DATA') or '']
    parts = os.path.normpath(os.path.abspath(here)).split(os.sep)
    if 'rpm' in parts:
        cands.append(os.sep.join(parts[:len(parts) - 1 - parts[::-1].index('rpm')]))
    local = env.get('LOCALAPPDATA') or ''
    if local:
        cands += sorted(glob.glob(os.path.join(glob.escape(os.path.join(local, 'Claude-Data')), 'claude_*')),
                        key=_store_age, reverse=True)
    cands.append(os.path.join(appdata, 'Claude'))
    for c in cands:
        if c and os.path.isdir(os.path.join(c, 'claude-code-sessions')):
            return c
    return os.path.join(appdata, 'Claude')


SESSIONS = os.path.join(find_data_dir(), 'claude-code-sessions')
PROJECTS = os.path.normpath(os.path.expanduser('~/.claude/projects'))
RECENT_DAYS = 30   # older than this gets a brief read: its work is usually superseded by newer sessions


def _iso(ms):
    return datetime.fromtimestamp(ms / 1000).strftime('%m.%d.%y %H:%M') if ms else ''  # local time, Joe's date format


def transcript_index(root):
    """transcript id -> path, for every .jsonl one folder below root (one pass, no file reads)."""
    idx = {}
    if not os.path.isdir(root):
        return idx
    for d in os.scandir(root):
        if d.is_dir():
            try:
                for f in os.scandir(d.path):
                    if f.name.endswith('.jsonl'):
                        idx[f.name[:-6]] = f.path
            except OSError:
                continue  # over Windows' path-length limit (old temp test folders)
    return idx


def workspace_of(cwd, cache={}):
    """Nearest folder at or above cwd with a CLAUDE.md, so worktrees and subfolders roll up."""
    if cwd in cache:
        return cache[cwd]
    p = os.path.normpath(cwd) if cwd else ''
    ws = p
    while p and os.path.dirname(p) != p:
        if os.path.isfile(os.path.join(p, 'CLAUDE.md')) and '.claude' not in p.split(os.sep):
            ws = p
            break
        p = os.path.dirname(p)
    cache[cwd] = ws
    return ws


def notify_targets(org_dir):
    """Session ids that an enabled scheduled task notifies (org scheduled-tasks.json)."""
    try:
        with open(os.path.join(org_dir, 'scheduled-tasks.json'), encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, ValueError, TypeError):
        return set()
    tasks = (data.get('scheduledTasks') or data.get('tasks') or []) if isinstance(data, dict) else data
    tasks = tasks.values() if isinstance(tasks, dict) else tasks
    return {t.get('notifySessionId') for t in tasks if isinstance(t, dict) and t.get('notifySessionId')
            and t.get('enabled', True) is not False}


def current_org_dir(sessions_root=SESSIONS):
    """The account/org folder the app uses now. Old accounts and orgs keep stale session files
    the app no longer shows, so the current account is config.json lastKnownAccountUuid, and
    within it the org folder with the newest session file. Other accounts: other_org_dirs."""
    acct = ''
    try:
        with open(os.path.join(os.path.dirname(sessions_root), 'config.json'), encoding='utf-8') as f:
            acct = json.load(f).get('lastKnownAccountUuid') or ''
    except (OSError, ValueError):
        pass
    accts = [os.path.join(sessions_root, acct)] if acct and os.path.isdir(os.path.join(sessions_root, acct)) \
        else glob.glob(os.path.join(sessions_root, '*'))
    best, best_t = None, -1
    for a in accts:
        for org in glob.glob(os.path.join(a, '*')):
            t = max((os.path.getmtime(f) for f in glob.glob(os.path.join(org, 'local_*.json'))), default=-1)
            if t > best_t:
                best, best_t = org, t
    return best


OTHER_DAYS = 30  # another account's org counts only if a session file in it changed this recently


def other_org_dirs(sessions_root=SESSIONS, current=None, now=None):
    """Org folders of the OTHER accounts (and orgs) on this PC that were used in the last OTHER_DAYS.
    The owner may switch between two accounts on one PC; each keeps its own open sessions, and a
    takeover that reads only the current one misses live work (12.14.26: 83 open sessions skipped).
    Old orgs the app no longer shows have only old files, so the age cut leaves them out."""
    now = now or time.time()
    out = []
    for org in glob.glob(os.path.join(sessions_root, '*', '*')):
        if not os.path.isdir(org) or (current and os.path.normcase(org) == os.path.normcase(current)):
            continue
        t = max((os.path.getmtime(f) for f in glob.glob(os.path.join(org, 'local_*.json'))), default=-1)
        if t > 0 and (now - t) / 86_400 <= OTHER_DAYS:
            out.append(org)
    return out


def load(sessions_root=SESSIONS, projects_root=PROJECTS, include_archived=False, org_dir=None, all_accounts=False):
    """Rows for the current org; with all_accounts, also every recently used org of another account,
    marked other_account (this account's session tools cannot archive those: the owner archives
    them from the sidebar after switching accounts)."""
    idx = transcript_index(projects_root)
    rows = {}
    org_dir = org_dir or current_org_dir(sessions_root)
    orgs = [(org_dir, False)] if org_dir else []
    if all_accounts:
        orgs += [(o, True) for o in other_org_dirs(sessions_root, org_dir)]
    for org_dir, other in orgs:
        _load_org(org_dir, other, idx, include_archived, rows)
    return _families(rows)


def _load_org(org_dir, other, idx, include_archived, rows):
    notify = notify_targets(org_dir)
    for f in glob.glob(os.path.join(org_dir, 'local_*.json')):
        try:
            with open(f, encoding='utf-8') as fh:
                d = json.load(fh)
        except (OSError, ValueError):
            continue
        if not isinstance(d, dict) or (d.get('isArchived') and not include_archived):
            continue
        sf = d.get('spawnedFrom') if isinstance(d.get('spawnedFrom'), dict) else {}
        # side only when the app marks it (sideSession) or names a display or dispatch parent: a session started
        # from a continue chip also carries spawnedFrom, but it is a top session
        spawned_by = ((sf.get('sessionId') if sf.get('sideSession') else None)
                      or d.get('displayParentSessionId') or d.get('dispatchParentId'))
        # A detached side session keeps its spawnedFrom link, but archiving its old parent no longer
        # cascades onto it: treat it as a top session so it never holds its old parent open.
        detached = bool(d.get('lineageDetached'))
        parent = None if detached else spawned_by
        cli = [c for c in (d.get('priorCliSessionIds') or []) if isinstance(c, str)]
        if d.get('cliSessionId'):
            cli.append(d['cliSessionId'])
        cli = list(dict.fromkeys(cli))                      # oldest first, no repeats
        paths = [idx[c] for c in cli if c in idx]
        pts = d.get('postTurnSummary') if isinstance(d.get('postTurnSummary'), dict) else {}
        rows[d.get('sessionId')] = {
            'id': d.get('sessionId'), 'title': d.get('title') or '', 'cwd': d.get('cwd') or '',
            'workspace': workspace_of(d.get('cwd') or ''),
            'notify_target': d.get('sessionId') in notify,
            'btw': bool(sf.get('btw')),  # a side chat Joe opened himself: no parent brief
            'parent': parent, 'detached_from': spawned_by if detached else None,
            'remote_control': bool(d.get('remoteControlUserEnabled')),  # archive may be refused while a client is live
            'other_account': other,  # another account's session: read it, archive it from the sidebar there
            'scheduledTaskId': d.get('scheduledTaskId'),
            'lastActivityAt': _iso(d.get('lastActivityAt')), '_ms': d.get('lastActivityAt') or 0,
            'continued': bool(d.get('scheduledRunContinued')),
            'originCwd': d.get('originCwd') or '',
            'queued_notes': json.dumps(d.get('queuedSideSessionNotes'), ensure_ascii=False)[:3000]
                            if d.get('queuedSideSessionNotes') else '',
            'completedTurns': d.get('completedTurns') or 0,
            'error': d.get('error') or d.get('errorCategory'),
            'summary': pts.get('status_detail') or '', 'status': pts.get('status_category') or '',
            'needs_action': pts.get('needs_action') or '',
            'cli_ids': cli,  # transcript ids, oldest first; the last is the session id its summary is named by
            'transcripts': paths, 'missing_transcripts': [c for c in cli if c not in idx],
            'mb': round(sum(os.path.getsize(p) for p in paths) / 1_048_576, 2),
        }


def _families(rows):
    # families: walk parents to the top; a parent that is archived or gone ends the walk
    for r in rows.values():
        seen, top = set(), r
        while top['parent'] in rows and top['parent'] not in seen:
            seen.add(top['id'])
            top = rows[top['parent']]
        r['family'] = top['id']
        r['family_title'] = top['title']
        r['kind'] = 'scheduled' if r['scheduledTaskId'] else ('side' if r['parent'] else 'top')
        # reports go into the workspace only if it is one (CLAUDE.md) and not a git repo, where a commit could publish them
        r['real_workspace'] = (os.path.isfile(os.path.join(r['workspace'], 'CLAUDE.md'))
                               and not os.path.exists(os.path.join(r['workspace'], '.git')))
    return rows


BUSY_MIN = 15


def _transcript_active_ms(path, now_ms, tail=262_144):
    """When the transcript last had real activity: the timestamp of the newest user, assistant or
    system record. The app appends untimestamped bookkeeping (cost-state, mode, api-request-route,
    data-flow-records, tools-used) to idle transcripts, which moves the file's mtime, so mtime
    alone flagged idle sessions busy. Whenever the tail is unclear, mtime decides (busy is the
    safe side): an unreadable or half-written newest line, an odd timestamp, no deciding record in
    the tail, or a turn still running (newest record is a user message or tool result the model
    owes an answer to, or a tool call still out, e.g. a long Bash run or a subagent)."""
    try:
        mtime = os.path.getmtime(path) * 1000
    except OSError:
        return 0  # transcript gone: the session file alone decides
    if (now_ms - mtime) / 60_000 >= BUSY_MIN:
        return mtime  # mtime is an upper bound: an old file needs no read
    try:
        with open(path, 'rb') as f:
            start = max(0, os.path.getsize(path) - tail)
            f.seek(start)
            lines = f.read().splitlines()[1 if start else 0:]  # the first line of a mid-file tail is cut
    except OSError:
        return mtime
    for line in reversed(lines):
        if not line.strip():
            continue
        try:
            d = json.loads(line)
        except ValueError:
            return mtime  # a record still being written
        if not isinstance(d, dict) or d.get('type') not in ('user', 'assistant', 'system'):
            continue  # bookkeeping and side records do not decide
        content = (d.get('message') or {}).get('content') if isinstance(d.get('message'), dict) else None
        if d['type'] == 'user' or (d['type'] == 'assistant' and isinstance(content, list)
                                   and any(isinstance(c, dict) and c.get('type') == 'tool_use' for c in content)):
            return mtime  # mid-turn: the model or a tool is still working
        try:
            return datetime.fromisoformat(d['timestamp'].replace('Z', '+00:00')).timestamp() * 1000
        except (KeyError, ValueError, AttributeError, TypeError):
            return mtime
    return mtime


def classify(rows, self_id='', now_ms=None, recent_days=RECENT_DAYS):
    now_ms = now_ms or time.time() * 1000
    out = []
    me = next((r for r in rows.values() if self_id and (self_id == r['id'] or
               any(os.path.basename(p)[:-6] == self_id for p in r['transcripts']))), None)
    ancestors, x = set(), me
    while x and x['parent'] in rows and x['parent'] not in ancestors:
        ancestors.add(x['parent'])
        x = rows[x['parent']]
    for r in rows.values():
        r['children'] = [c['id'] for c in rows.values() if c['parent'] == r['id'] and c is not me]
    for r in rows.values():
        if r is me:
            continue  # this session is the one taking over: never inventory, read or archive it
        r['self_ancestor'] = r['id'] in ancestors  # archiving it would cascade onto this session
        age = (now_ms - r['_ms']) / 86_400_000
        r['age_days'] = round(age, 1)
        if r['kind'] == 'scheduled':
            # read the run when anything suggests it matters: an error, an ask, no summary, or Joe kept talking in it
            r['tier'] = 'triage' if (r['error'] or r['needs_action'] or not r['summary'] or r['continued']) else 'summary-only'
        elif age <= recent_days:
            r['tier'] = 'full'
        else:
            r['tier'] = 'brief'
        newest = max((_transcript_active_ms(p, now_ms) for p in r['transcripts']), default=0)
        r['busy'] = (now_ms - max(r['_ms'], newest)) / 60_000 < BUSY_MIN  # active <15 min (session file or transcript)
        out.append(r)
    out.sort(key=lambda r: (r['workspace'], r['family_title'], -r['_ms']))
    return out


def table(rows):
    c = collections.Counter((os.path.basename(r['workspace']) or '?', r['tier']) for r in rows)
    wss = sorted({k[0] for k in c})
    tiers = ['full', 'brief', 'triage', 'summary-only']
    lines = [f"{'workspace':34} " + ' '.join(f'{t:>12}' for t in tiers)]
    for w in wss:
        lines.append(f'{w[:34]:34} ' + ' '.join(f'{c[(w, t)]:>12}' for t in tiers))
    lines.append(f"{'TOTAL':34} " + ' '.join(f"{sum(c[(w, t)] for w in wss):>12}" for t in tiers))
    mb = collections.Counter()
    for r in rows:
        mb[r['tier']] += r['mb']
    lines.append('transcript MB by tier: ' + ', '.join(f'{t} {mb[t]:.0f}' for t in tiers))
    return '\n'.join(lines)


def _selftest_notify():
    with tempfile.TemporaryDirectory() as d:
        json.dump({'scheduledTasks': [{'id': 'a', 'notifySessionId': 'local_n', 'enabled': True},
                                      {'id': 'b', 'notifySessionId': 'local_off', 'enabled': False}]},
                  open(os.path.join(d, 'scheduled-tasks.json'), 'w'))
        assert notify_targets(d) == {'local_n'}, notify_targets(d)   # real file shape


def _selftest_data_dir():
    with tempfile.TemporaryDirectory() as t:
        roam = os.path.join(t, 'Roaming'); os.makedirs(os.path.join(roam, 'Claude'))  # exists, no store (seen on a client's PC)
        local = os.path.join(t, 'Local')
        prof = os.path.join(local, 'Claude-Data', 'claude_p1')
        os.makedirs(os.path.join(prof, 'claude-code-sessions'))
        here = os.path.join(prof, 'rpm', 'a', 'b', 'skills', 'x', 'scripts', 'inventory.py')
        env = {'APPDATA': roam, 'LOCALAPPDATA': local}
        assert find_data_dir(env, here) == prof                                   # rpm parent
        assert find_data_dir({'APPDATA': roam}, here) == prof                     # rpm parent alone decides
        old = os.path.join(local, 'Claude-Data', 'claude_p0', 'claude-code-sessions', 'a', 'o')
        os.makedirs(old); open(os.path.join(old, 'local_x.json'), 'w').close()
        os.utime(os.path.join(old, 'local_x.json'), (1, 1))
        new = os.path.join(prof, 'claude-code-sessions', 'a', 'o'); os.makedirs(new)
        open(os.path.join(new, 'local_y.json'), 'w').close()
        assert find_data_dir(env, os.path.join(t, 'e2.py')) == prof               # newest session file wins
        assert find_data_dir(env, os.path.join(t, 'elsewhere.py')) == prof        # Claude-Data glob
        assert find_data_dir({'APPDATA': roam}, os.path.join(t, 'e.py')) == os.path.join(roam, 'Claude')  # fallback
        other = os.path.join(t, 'O'); os.makedirs(os.path.join(other, 'claude-code-sessions'))
        assert find_data_dir(dict(env, CLAUDE_DESKTOP_DATA=other), here) == other  # override wins
        os.makedirs(os.path.join(roam, 'Claude', 'claude-code-sessions'))
        rh = os.path.join(roam, 'Claude', 'rpm', 'a', 'scripts', 'inventory.py')
        assert find_data_dir({'APPDATA': roam}, rh) == os.path.join(roam, 'Claude')  # default layout (Joe's PC)


def selftest():
    _selftest_notify()
    _selftest_data_dir()
    with tempfile.TemporaryDirectory() as t:
        s = os.path.join(t, 's', 'acct', 'org'); p = os.path.join(t, 'p', 'C--W'); w = os.path.join(t, 'W')
        for d in (s, p, os.path.join(w, '.claude', 'worktrees', 'x')):
            os.makedirs(d)
        open(os.path.join(w, 'CLAUDE.md'), 'w').close()
        for n in ('a1', 'a0', 'b1', 'c1'):
            open(os.path.join(p, n + '.jsonl'), 'w').write('{}')
        now = 1_800_000_000_000
        recs = [
            dict(sessionId='local_top', cliSessionId='a1', priorCliSessionIds=['a0'], cwd=w, title='T: Top',
                 lastActivityAt=now - 40 * 86_400_000),
            dict(sessionId='local_side', cliSessionId='b1', cwd=os.path.join(w, '.claude', 'worktrees', 'x'),
                 spawnedFrom={'sessionId': 'local_top', 'sideSession': True}, lastActivityAt=now - 2 * 86_400_000),
            dict(sessionId='local_chip', cliSessionId='e1', cwd=w, spawnedFrom={'sessionId': 'local_top'},
                 title='START LOCALLY -> next', lastActivityAt=now - 86_400_000),   # started from a continue chip
            dict(sessionId='local_run', cliSessionId='c1', cwd=w, scheduledTaskId='t1',
                 postTurnSummary={'needs_action': 'reconnect Gmail'}, lastActivityAt=now - 3 * 86_400_000),
            dict(sessionId='local_run2', cliSessionId='c1', cwd=w, scheduledTaskId='t1',
                 postTurnSummary={'status_detail': 'synced 3 calls'}, lastActivityAt=now - 3 * 86_400_000),
            dict(sessionId='local_me', cliSessionId='zz', cwd=w, lastActivityAt=now),
            dict(sessionId='local_det', cliSessionId='d1', cwd=w, spawnedFrom={'sessionId': 'local_top', 'sideSession': True},
                 lineageDetached=True, remoteControlUserEnabled=True, lastActivityAt=now - 86_400_000),
            dict(sessionId='local_old', cliSessionId='nope', cwd=w, isArchived=True),
        ]
        for r in recs:
            json.dump(r, open(os.path.join(s, r['sessionId'] + '.json'), 'w'))
        open(os.path.join(s, 'local_bad.json'), 'w').write('{not json')
        stale = os.path.join(t, 's', 'acct', 'oldorg'); os.makedirs(stale)
        json.dump(dict(sessionId='local_stale', cliSessionId='a1', cwd=w), open(os.path.join(stale, 'local_stale.json'), 'w'))
        os.utime(os.path.join(stale, 'local_stale.json'), (1, 1))  # older org: must be ignored
        stamp = lambda ms: datetime.fromtimestamp(ms / 1000, timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.123Z')
        # busy comes from the newest timestamped record, not mtime: b1 idle 2 days then app bookkeeping
        # written just now (12.09.26 false busy); c1 a real turn 5 min ago. Both files touched "now".
        open(os.path.join(p, 'b1.jsonl'), 'w').write(json.dumps({'type': 'assistant', 'timestamp': stamp(now - 2 * 86_400_000)})
                                                    + '\n{"type":"cost-state"}\n{"type":"mode"}\n')
        open(os.path.join(p, 'c1.jsonl'), 'w').write(json.dumps({'type': 'user', 'timestamp': stamp(now - 5 * 60_000)})
                                                    + '\n{"type":"api-request-route"}\n')
        for n in ('b1', 'c1'):
            os.utime(os.path.join(p, n + '.jsonl'), (now / 1000, now / 1000))
        old = json.dumps({'type': 'assistant', 'timestamp': stamp(now - 86_400_000)}) + '\n'
        tool = json.dumps({'type': 'assistant', 'timestamp': stamp(now - 20 * 60_000),
                           'message': {'content': [{'type': 'tool_use', 'id': 't'}]}}) + '\n'
        for name, body, busy in (('half', old + '{"type":"assistant","timestam', True),     # newest line mid-write
                                 ('tool', old + tool + '{"type":"cost-state"}\n', True),     # 20-min Bash still running
                                 ('asked', old + json.dumps({'type': 'user', 'timestamp': stamp(now - 20 * 60_000)}), True),
                                 ('odd', old + json.dumps({'type': 'system', 'timestamp': 'yesterday'}), True),
                                 ('idle', old + '{"type":"mode"}\n', False)):
            f = os.path.join(t, name + '.jsonl'); open(f, 'w').write(body); os.utime(f, (now / 1000, now / 1000))
            assert ((now - _transcript_active_ms(f, now)) / 60_000 < BUSY_MIN) is busy, name
        assert _transcript_active_ms(os.path.join(t, 'gone.jsonl'), now) == 0
        rows = classify(load(os.path.join(t, 's'), os.path.join(t, 'p')), self_id='local_me', now_ms=now)
        by = {r['id']: r for r in rows}
        assert set(by) == {'local_top', 'local_side', 'local_run', 'local_run2', 'local_det', 'local_chip'}, by.keys()  # self, archived, bad, stale org dropped
        other = os.path.join(t, 's', 'acct2', 'org2'); os.makedirs(other)  # a second account, used recently
        json.dump({'lastKnownAccountUuid': 'acct'}, open(os.path.join(t, 'config.json'), 'w'))  # acct stays current
        json.dump(dict(sessionId='local_o', cliSessionId='b1', cwd=w, spawnedFrom={'sessionId': 'local_top', 'sideSession': True}),
                  open(os.path.join(other, 'local_o.json'), 'w'))
        both = {r['id']: r for r in classify(load(os.path.join(t, 's'), os.path.join(t, 'p'), all_accounts=True),
                                             self_id='local_me', now_ms=now)}
        assert set(both) == set(by) | {'local_o'}, both.keys()          # other account read, stale org still left out
        assert both['local_o']['other_account'] and not both['local_top']['other_account']
        assert both['local_o']['family'] == 'local_top'                 # families span accounts
        assert other_org_dirs(os.path.join(t, 's'), s) == [other]
        assert by['local_det']['kind'] == 'top' and by['local_det']['family'] == 'local_det'   # detached: its own top
        assert by['local_chip']['kind'] == 'top' and by['local_chip']['family'] == 'local_chip'  # chip: a top session
        assert by['local_det']['detached_from'] == 'local_top' and by['local_det']['remote_control']
        assert by['local_run2']['tier'] == 'summary-only'
        assert [os.path.basename(x) for x in by['local_top']['transcripts']] == ['a0.jsonl', 'a1.jsonl']
        assert by['local_top']['cli_ids'] == ['a0', 'a1']
        assert by['local_side']['family'] == 'local_top' and by['local_side']['kind'] == 'side'
        assert by['local_side']['workspace'] == os.path.normpath(w)                # worktree rolls up
        assert by['local_top']['tier'] == 'brief' and by['local_side']['tier'] == 'full'
        assert by['local_run']['tier'] == 'triage'
        assert by['local_top']['children'] == ['local_side'] and not by['local_top']['self_ancestor']
        assert by['local_top']['real_workspace'] and by['local_top']['notify_target'] is False
        assert by['local_side']['busy'] is False, 'idle session flagged busy by bookkeeping mtime'
        assert by['local_run']['busy'] is True and by['local_top']['busy'] is False
        assert 'TOTAL' in table(rows)
    print('selftest passed')


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')  # Windows consoles default to cp1252 and crash on arrows/emoji
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--self', default='', help="this session's local_ id (or transcript id), always left out")
    ap.add_argument('--under', default='', help='only sessions whose folder is this folder or inside it')
    ap.add_argument('--recent-days', type=float, default=RECENT_DAYS)
    ap.add_argument('--this-account-only', action='store_true',
                    help="skip other accounts' sessions (read by default when used in the last %d days)" % OTHER_DAYS)
    ap.add_argument('-o', '--out', help='write all rows as JSON here')
    ap.add_argument('--selftest', action='store_true')
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.self:
        sys.exit('--self <this session\'s local_ id> is required: it keeps this session and its ancestors off every list.')
    if not os.path.isdir(SESSIONS):
        sys.exit(f'No session store at {SESSIONS}. This script needs Claude Code Desktop on Windows.')
    allrows = load(all_accounts=not a.this_account_only)
    if not any(a.self in (r['id'], *[os.path.basename(p)[:-6] for p in r['transcripts']]) for r in allrows.values()):
        sys.exit(f'--self {a.self} matches no open session (current store: {current_org_dir()}). Use get_session "self".')
    rows = classify(allrows, a.self, recent_days=a.recent_days)
    recent = [r for r in rows if r['age_days'] <= 14]
    lost = [r for r in recent if not r['transcripts']]
    if recent and len(lost) / len(recent) > 0.2:
        sys.exit(f'{len(lost)} of {len(recent)} sessions from the last 14 days have no transcript on disk. '
                 'The app may have changed its session file format; stop and check before trusting this inventory.')
    if a.under:
        u = os.path.normcase(os.path.normpath(a.under))
        rows = [r for r in rows if os.path.normcase(os.path.normpath(r['cwd'])) == u
                or os.path.normcase(os.path.normpath(r['cwd'])).startswith(u + os.sep)]
    if a.out:
        os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
        with open(a.out, 'w', encoding='utf-8') as f:
            json.dump([{k: v for k, v in r.items() if not k.startswith('_')} for r in rows], f, ensure_ascii=False, indent=1)
    print(f'{len(rows)} open sessions' + (f' under {a.under}' if a.under else '') + f' (session store: {current_org_dir()})')
    others = [r for r in rows if r.get('other_account')]
    if others:
        print(f'{len(others)} of them are on another account on this PC (read them; archive them from the sidebar '
              f'after switching accounts): ' + ', '.join(sorted(other_org_dirs(SESSIONS, current_org_dir()))))
    print(table(rows))
    print('busy (active <15 min, leave alone):', ', '.join(r['title'] or r['id'] for r in rows if r['busy']) or 'none')
    if a.out:
        print(f'rows written to {a.out}')


if __name__ == '__main__':
    main()
