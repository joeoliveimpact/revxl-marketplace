"""PreToolUse hook for the takeover-reader agent: allow writes only to a new summary file at
<folder>/output/reports/cold-takeover-<date>/summaries/batch-<n>.md. Anything else, an existing
file, a path with a .claude part, unreadable input, or any crash is blocked (exit 2), so text
inside a transcript can never steer a reader into editing a real file.

Plugin agents ignore a `hooks` frontmatter field, so this runs from the plugin's hooks.json (via
hooks/takeover-guard) on every Write/Edit and acts only when the input's agent_type names
takeover-reader. The main session and every other agent are allowed untouched.

  python guard_summary_write.py --selftest
"""
import json, os, re, sys

ALLOWED = re.compile(r'[\\/]output[\\/]reports[\\/]cold-takeover-[\w.-]+[\\/]summaries[\\/]batch-[\w-]+\.md$', re.I)


def allowed(tool, path):
    if tool not in ('Write', 'Edit', 'MultiEdit', 'NotebookEdit'):
        return True
    if not path or '..' in path or not os.path.isabs(path):
        return False
    norm = os.path.normpath(path)
    if '.claude' in [p.lower() for p in norm.split(os.sep)]:
        return False
    return bool(ALLOWED.search(norm)) and not os.path.exists(norm)


def decide(data):
    """0 = allow, 2 = block (reason on stderr)."""
    if 'takeover-reader' not in str(data.get('agent_type') or ''):
        return 0
    try:
        tool = data.get('tool_name', '')
        ti = data.get('tool_input') or {}
        path = ti.get('file_path') or ti.get('notebook_path', '')
        if allowed(tool, path):
            return 0
        inside = bool(path) and bool(ALLOWED.search(os.path.normpath(path)))
        why = 'it already exists (write your summary once, in one Write call)' if inside and os.path.exists(path) else 'it is outside summaries/'
        print(f'takeover-reader may only create a new <folder>/output/reports/cold-takeover-*/summaries/batch-*.md; blocked {path!r}: {why}.',
              file=sys.stderr)
    except Exception as e:  # noqa: BLE001 - any failure must block, never allow
        print(f'takeover-reader guard failed ({e}); blocking.', file=sys.stderr)
    return 2


def selftest():
    import contextlib, io, tempfile
    with tempfile.TemporaryDirectory() as d:
        ok = os.path.join(d, 'output', 'reports', 'cold-takeover-11.30.26', 'summaries', 'batch-3.md')
        assert allowed('Write', ok)
        os.makedirs(os.path.dirname(ok))
        open(ok, 'w').close()
        assert not allowed('Write', ok)                                       # existing summary: never overwritten
        out = os.path.join(d, 'handoff.md')
        open(out, 'w').close()
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            assert decide({'agent_type': 'takeover-reader', 'tool_name': 'Write', 'tool_input': {'file_path': out}}) == 2
        assert 'outside summaries/' in err.getvalue(), err.getvalue()     # folder rule, not 'already exists'
    assert not allowed('Write', 'C:/Workspaces/Some Workspace/handoff.md')
    assert not allowed('Edit', 'C:/x/output/reports/cold-takeover-1/summaries/../../handoff.md')
    assert not allowed('Write', 'C:/Users/j/.claude/rules/output/reports/cold-takeover-x/summaries/batch-1.md')
    assert not allowed('Write', 'C:/x/cold-takeover-11.30.26/summaries/batch-1.md')  # not under output/reports
    assert not allowed('Write', 'output/reports/cold-takeover-1/summaries/batch-1.md')  # relative
    assert allowed('Read', 'C:/anything')
    bad = {'tool_name': 'Write', 'tool_input': {'file_path': 'C:/x/handoff.md'}}
    assert decide(bad) == 0                                                    # main session: untouched
    assert decide(dict(bad, agent_type='Explore')) == 0                        # other agents: untouched
    assert decide(dict(bad, agent_type='workspace-superengine:takeover-reader')) == 2  # the reader: blocked
    assert decide({'agent_type': 'takeover-reader', 'tool_input': None, 'tool_name': 'Write'}) == 2
    print('selftest passed')


def main():
    if '--selftest' in sys.argv:
        return selftest()
    try:
        data = json.loads(sys.stdin.buffer.read().decode('utf-8-sig', errors='replace'))
    except Exception as e:  # noqa: BLE001 - the launcher calls this only for the reader, so block
        print(f'takeover-reader guard could not read its input ({e}); blocking.', file=sys.stderr)
        sys.exit(2)
    sys.exit(decide(data))


if __name__ == '__main__':
    main()
