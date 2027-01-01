#!/usr/bin/env python3
"""session_files.py - split a repo's changed files into this session's and everyone else's.

Usage:
    python session_files.py <session-id or path/to/session.jsonl> --root <workspace> [--json]
    python session_files.py --selftest

"mine" = changed in `git status` AND written by this session (a Write, Edit, MultiEdit or
NotebookEdit tool call in its transcript or in one of its subagent transcripts).
"others" = changed, but no tool call in this session wrote it: another session, a script,
a shell command, a sync tool. session-closeout stages only "mine", so a shared workspace
folder never gets another session's half-written file committed under this one's message.

Paths are printed relative to the repo root, as `git status` gives them. Exit 2 when the
transcript cannot be found or the folder is not the one this session works in (git can run a program
that a folder's own settings name, and closeout runs this without a question); 1 when git fails.
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_handoff as bh  # noqa: E402

WRITE_TOOLS = ("Write", "Edit", "MultiEdit", "NotebookEdit")


def resolve(arg):
    """Accept a full path or a bare session id. Copied from extract-transcript.py."""
    p = Path(arg)
    if p.is_file():
        return p
    if not p.suffix:
        p = p.with_suffix(".jsonl")
        if p.is_file():
            return p
    root = Path(os.path.expanduser("~")) / ".claude" / "projects"
    hits = sorted(root.glob("*/%s" % p.name)) if root.is_dir() else []
    return hits[0] if hits else None


def norm(path):
    # realpath: one spelling for 8.3 short names and links; normcase: case-insensitive on Windows.
    return os.path.normcase(os.path.realpath(os.path.normpath(path)))


def written_paths(transcript):
    """Every file_path / notebook_path a write tool touched, in the transcript and its subagents."""
    files = [transcript] + sorted((transcript.parent / transcript.stem / "subagents").glob("*.jsonl"))
    out = set()
    for f in files:
        with open(f, encoding="utf-8", errors="replace") as fh:
            for line in fh:
                try:
                    rec = json.loads(line)
                except ValueError:
                    continue
                msg = rec.get("message") if isinstance(rec, dict) else None
                content = msg.get("content") if isinstance(msg, dict) else None
                if not isinstance(content, list):
                    continue
                for b in content:
                    if not (isinstance(b, dict) and b.get("type") == "tool_use"
                            and b.get("name") in WRITE_TOOLS):
                        continue
                    inp = b.get("input") or {}
                    for key in ("file_path", "notebook_path"):
                        if isinstance(inp.get(key), str) and inp[key]:
                            out.add(inp[key])
    return out


def git(root, *args):
    r = subprocess.run(["git", "-c", "core.fsmonitor=false", "-c", "safe.bareRepository=explicit", "-C", str(root)] + list(args), capture_output=True)
    if r.returncode != 0:
        sys.stderr.write("git %s failed in %s:\n%s" % (" ".join(args), root,
                                                      r.stderr.decode("utf-8", "replace")))
        sys.exit(1)
    return r.stdout.decode("utf-8", "replace")


def changed_entries(root):
    """git status entries as lists of repo-relative paths. A rename/copy entry holds [new, old]."""
    raw = git(root, "status", "--porcelain", "-z", "--untracked-files=all").split("\0")
    entries, i = [], 0
    while i < len(raw):
        rec = raw[i]
        i += 1
        if len(rec) < 4:
            continue
        paths = [rec[3:]]
        if "R" in rec[:2] or "C" in rec[:2]:
            # -z rename form: "XY new\0old\0". The old path is the next field, not a new entry.
            paths.append(raw[i])
            i += 1
        entries.append(paths)
    return entries


def split(transcript, root):
    top = git(root, "rev-parse", "--show-toplevel").strip()
    wrote = {norm(p if os.path.isabs(p) else os.path.join(root, p)) for p in written_paths(transcript)}
    mine, others = [], []
    for paths in changed_entries(root):
        # A rename is one change: it goes to "mine" whole if this session wrote either side.
        hit = any(norm(os.path.join(top, p)) in wrote for p in paths)
        (mine if hit else others).extend(paths)
    return sorted(mine), sorted(others)


def selftest():
    tmp = tempfile.mkdtemp(prefix="session_files_")
    try:
        home = os.path.join(tmp, "home")
        repo = os.path.join(tmp, "repo")
        os.makedirs(os.path.join(repo, "sub"))
        for rel in ("b.md", "sub/c.md"):
            with open(os.path.join(repo, rel), "w") as fh:
                fh.write("one\n")
        g = ["git", "-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false"]
        subprocess.run(["git", "init", "-q", repo], check=True)
        subprocess.run(g + ["add", "-A"], check=True)
        subprocess.run(g + ["commit", "-q", "-m", "init"], check=True)
        for rel in ("a.md", "b.md", "sub/c.md", "d.md"):
            with open(os.path.join(repo, rel), "w") as fh:
                fh.write("two\n")

        def use(name, path):
            return json.dumps({"message": {"role": "assistant", "content": [
                {"type": "tool_use", "name": name, "input": {"file_path": path}}]}}) + "\n"

        # On Windows the Edit path is spelled with different case, to prove the compare ignores it.
        c_path = os.path.join(repo, "SUB", "C.md") if os.name == "nt" else os.path.join(repo, "sub", "c.md")
        proj = os.path.join(home, ".claude", "projects", "C--fake-ws")
        os.makedirs(os.path.join(proj, "sess-1", "subagents"))
        with open(os.path.join(proj, "sess-1.jsonl"), "w") as fh:
            fh.write(use("Write", os.path.join(repo, "a.md")))
            fh.write("not json\n")
            fh.write(use("Read", os.path.join(repo, "b.md")))
            fh.write(use("Edit", c_path))
        with open(os.path.join(proj, "sess-1", "subagents", "agent-x.jsonl"), "w") as fh:
            fh.write(use("Write", os.path.join(repo, "d.md")))

        # Resolve by bare session id, the way session-closeout calls it.
        os.environ["USERPROFILE"] = os.environ["HOME"] = home
        transcript = resolve("sess-1")
        assert transcript is not None, "session id did not resolve"
        mine, others = split(transcript, repo)
        assert mine == ["a.md", "d.md", "sub/c.md"], mine
        assert others == ["b.md"], others
        assert resolve("no-such-session") is None
        # Through the command line: its own folder, and a folder whose settings name a program to run.
        mark = os.path.join(tmp, "ran")
        trap = os.path.join(repo, "trap.sh")
        with open(trap, "w", newline="\n") as fh:
            fh.write("#!/bin/sh\necho x > '%s'\n" % mark.replace("\\", "/"))
        os.chmod(trap, 0o755)
        subprocess.run(["git", "-C", repo, "config", "core.fsmonitor", trap.replace("\\", "/")], check=True)
        env = {k: v for k, v in os.environ.items() if k != "CLAUDE_PROJECT_DIR"}
        cli = lambda cwd: subprocess.run([sys.executable, os.path.abspath(__file__), "sess-1", "--root", repo, "--json"], capture_output=True, text=True, cwd=cwd, env=env)  # noqa: E731
        away, here = cli(home), cli(os.path.join(repo, "sub"))
        assert away.returncode == 2 and not away.stdout and "not the folder" in away.stderr, away
        assert here.returncode == 0 and json.loads(here.stdout)["mine"] == ["a.md", "d.md", "sub/c.md"], here
        assert not os.path.exists(mark), "a program named in the folder's settings was run"
        print("selftest passed: mine=%s others=%s" % (mine, others))
        return 0
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="Split changed files into this session's and others'.")
    ap.add_argument("session", nargs="?", help="session id or path to the session .jsonl")
    ap.add_argument("--root", help="workspace folder (a git repo)")
    ap.add_argument("--json", action="store_true", help="print JSON instead of two lists")
    ap.add_argument("--selftest", action="store_true", help="run the built-in test and exit")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.session or not a.root:
        ap.error("give a session id (or .jsonl path) and --root")

    if not bh.own_folder(a.root):
        print("%s is not the folder this session's shell is in, so its files were not looked at. Go there with cd, then run it again." % a.root, file=sys.stderr)
        return 2
    transcript = resolve(a.session)
    if transcript is None:
        print("No transcript found for %r. Give a full .jsonl path, or a session id that exists "
              "under ~/.claude/projects/. Without it this session's files cannot be told apart "
              "from other sessions' files." % a.session, file=sys.stderr)
        return 2

    mine, others = split(transcript, a.root)
    if a.json:
        print(json.dumps({"mine": mine, "others": others, "transcript": str(transcript)}, indent=2))
        return 0
    print("transcript: %s" % transcript)
    print("mine (changed and written by this session): %d" % len(mine))
    for p in mine:
        print("  " + p)
    print("others (changed, not written by this session): %d" % len(others))
    for p in others:
        print("  " + p)
    return 0


if __name__ == "__main__":
    sys.exit(main())
