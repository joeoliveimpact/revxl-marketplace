#!/usr/bin/env python3
"""skill_inspector.py ... notice when a skill was built or changed, and have it inspected once.

Called through hooks/skill-inspector (the bash launcher), never directly by a hook:
  post   PostToolUse on Write, Edit and Bash. Notes the skill folder a file belongs to.
  stop   Stop. For each noted skill whose files changed since the last look:
           a new skill      asks Claude (Stop additionalContext) to run skill-inspector on it, and gives it the
                            quick check's result and the checklist: a command, or a file outside the workspace (the
                            plugin's own too), would each ask the person for something they never asked for
           an edited skill  runs scripts/skill_check.py; speaks up only for a BLOCKS finding
         An unchanged skill is never looked at twice, so a fix after the punch list does not
         start another inspection.
  --selftest

Claude Code has no "skill finished" event; the end of a turn stands in for it. While a
subagent or workflow is still running, or another Stop hook is already continuing the turn,
nothing is asked and the note is kept for the next stop.

Off switch: the file ~/.claude/workspace-superengine/skill-inspector/off.
Fails silent: any error prints nothing and exits 0. Python 3.9+, standard library only.
"""

import contextlib
import hashlib
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "scripts"))

RX_SID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{7,}$")
RX_MD = re.compile(r"[^\s\"'<>|;&()=]*SKILL\.md")
# Installed copies, downloads and the trash are not skills being built.
RX_SKIP = re.compile(r"/plugins/(?:cache|marketplaces)/|/skills/(?:synced|\.trash)/|/node_modules/|/bundled-skills/", re.I)
RUNNING = ("subagent", "workflow", "teammate")
FRESH_S = 15 * 60       # a SKILL.md named in a Bash call counts only if it was just written
MAX_UP = 5              # folders to climb from a written file to its SKILL.md
MAX_NEW = 3             # new skills to inspect in full at one stop; the rest get the quick check
KEEP_DAYS = 30
MOST_CHECK = 1200       # characters of each quick check in the message; all of it has to stay under 10,000
CHECKLIST = os.path.join(os.path.dirname(HERE), "skills", "skill-inspector", "references", "checklist.md")


def base():
    return os.path.join(os.path.expanduser("~"), ".claude", "workspace-superengine", "skill-inspector")


def fwd(p):
    return os.path.abspath(p).replace("\\", "/")


def skill_root(path):
    d = os.path.dirname(path)
    for _ in range(MAX_UP):
        if os.path.isfile(os.path.join(d, "SKILL.md")):
            return d
        up = os.path.dirname(d)
        if up == d:
            break
        d = up
    return None


def digest(root):
    h = hashlib.sha256()
    for d, dirs, names in os.walk(root):
        dirs[:] = sorted(x for x in dirs if x not in ("__pycache__", "node_modules", ".git"))
        for n in sorted(names):
            p = os.path.join(d, n)
            with contextlib.suppress(OSError):
                with open(p, "rb") as fh:
                    h.update(os.path.relpath(p, root).encode("utf-8", "replace") + b"\0" + fh.read(2_000_000).replace(b"\r\n", b"\n"))
    return h.hexdigest()


def born(path):
    """When the file was created, or None where the system does not say."""
    st = os.stat(path)
    return getattr(st, "st_birthtime", st.st_ctime if os.name == "nt" else None)


def on_post(inp):
    cwd, ti, tool = inp.get("cwd") or os.getcwd(), inp.get("tool_input") or {}, inp.get("tool_name")
    hits = []
    if tool == "Bash":
        cmd = ti.get("command") or ""
        for m in set(RX_MD.findall(cmd)):
            m = re.sub(r"^/([a-zA-Z])/", r"\1:/", m) if os.name == "nt" else m
            p = os.path.join(cwd, os.path.expanduser(m))
            if os.path.isfile(p) and time.time() - os.path.getmtime(p) < FRESH_S:
                b = born(p)
                hits.append((os.path.dirname(p), b is None or time.time() - b < FRESH_S))
    elif ti.get("file_path"):
        p = os.path.join(cwd, ti["file_path"])
        root = skill_root(p)
        resp = inp.get("tool_response")
        made = isinstance(resp, dict) and resp.get("type") == "create" and os.path.basename(p) == "SKILL.md"
        if root:
            hits.append((root, made))
    hits = [(fwd(r), new) for r, new in hits if not RX_SKIP.search(fwd(r) + "/")]
    if hits:
        os.makedirs(base(), exist_ok=True)
        with open(os.path.join(base(), inp["session_id"] + ".log"), "a", encoding="utf-8") as fh:
            fh.writelines(json.dumps({"root": r, "new": new}) + "\n" for r, new in hits)


def with_checks(roots, check, text):
    """The quick check of each new skill and the inspector's checklist, for the message. What can't be read is left out."""
    out = []
    for r in roots:
        with contextlib.suppress(Exception):
            t = text(r, check(r))
            out.append(t if len(t) <= MOST_CHECK else t[:MOST_CHECK].rsplit("\n", 1)[0] + "\n(more; not shown)")
    with contextlib.suppress(OSError):
        with open(CHECKLIST, encoding="utf-8") as fh:
            out.append("The checklist (references/checklist.md):\n" + fh.read().replace("\r\n", "\n").strip())
    return out


def on_stop(inp):
    if inp.get("stop_hook_active") or any(t.get("type") in RUNNING for t in inp.get("background_tasks") or []):
        return None
    log, seen_p = (os.path.join(base(), inp["session_id"] + x) for x in (".log", ".seen"))
    if not os.path.isfile(log):
        return None
    with open(log, encoding="utf-8") as fh:
        noted = [json.loads(l) for l in fh if l.strip()]
    os.remove(log)
    seen = {}
    if os.path.isfile(seen_p):
        with open(seen_p, encoding="utf-8") as fh:
            seen = json.load(fh)
    dirty = {}
    for n in noted:
        dirty[n["root"]] = dirty.get(n["root"], False) or n["new"]
    import skill_check
    full, blocked = [], []
    for root, new in dirty.items():
        if not os.path.isfile(os.path.join(root, "SKILL.md")):
            continue
        now = digest(root)
        if seen.get(root) == now:
            continue
        if new and root not in seen and len(full) < MAX_NEW:
            full.append(root)
        else:
            bad = ["%s %s" % x[1:] for x in skill_check.check(root) if x[0] == "BLOCKS"]
            if bad:
                blocked.append((root, bad))
        seen[root] = now
    with open(seen_p, "w", encoding="utf-8") as fh:
        json.dump(seen, fh)
    for f in os.listdir(base()):
        p = os.path.join(base(), f)
        if f.endswith((".log", ".seen")) and time.time() - os.path.getmtime(p) > KEEP_DAYS * 86400:
            os.remove(p)
    say = []
    if full:
        say.append("A new skill was just built. Use the workspace-superengine:skill-inspector skill on: %s. "
                   "Report only: change none of its files, and end with the punch list. If the skill is plainly "
                   "unfinished and more work on it is coming, say so in one line instead of inspecting it.\n"
                   "Nobody asked for this, so cause no permission question: run no command, and open no file outside this "
                   "workspace, the plugin's own included. The quick check is done and its result is below, with the "
                   "checklist. A skill saved outside this workspace: go by what was written in this chat." % ", ".join(full))
        say += with_checks(full, skill_check.check, skill_check.text)
    for root, bad in blocked:
        say.append("The skill in %s has a problem that can stop it from working: %s Tell the user in a sentence or "
                   "two and offer a full inspection. Do not fix it unasked." % (root, " ".join(bad)))
    if say:
        return {"hookSpecificOutput": {"hookEventName": "Stop", "additionalContext": "\n\n".join(say)}}
    return None


def handle(mode, raw):
    """The hook's whole stdout for one call: '' or one JSON object. Never raises."""
    try:
        inp = json.loads(raw)
        if not RX_SID.match(str(inp.get("session_id") or "")) or os.path.exists(os.path.join(base(), "off")):
            return ""
        out = on_post(inp) if mode == "post" else on_stop(inp) if mode == "stop" else None
        return json.dumps(out) if out else ""
    except Exception:
        return ""


def selftest():
    import shutil
    import tempfile
    ok, tmp, env = [], tempfile.mkdtemp(prefix="wsse-inspector-"), dict(os.environ)

    def case(name, cond):
        ok.append(bool(cond))
        print("%s %d %s" % ("PASS" if cond else "FAIL", len(ok), name))

    def put(rel, t):
        p = os.path.join(tmp, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as fh:
            fh.write(t)
        return p

    def post(sid, tool, ti, resp=None):
        return handle("post", json.dumps({"session_id": sid, "cwd": tmp, "tool_name": tool, "tool_input": ti, "tool_response": resp or {}}))

    def stop(sid, **more):
        out = handle("stop", json.dumps({"session_id": sid, "cwd": tmp, **more}))
        return json.loads(out)["hookSpecificOutput"]["additionalContext"] if out else ""

    good = "---\nname: a\ndescription: Does it. Use when asked.\n---\nDo it.\n"
    try:
        os.environ["HOME"] = os.environ["USERPROFILE"] = os.path.join(tmp, "home")
        a = put("skills/a/SKILL.md", good)
        case("post prints nothing", post("sess-0001", "Write", {"file_path": a}, {"type": "create"}) == "")
        case("another Stop hook at work: wait", stop("sess-0001", stop_hook_active=True) == "")
        case("a subagent still running: wait", stop("sess-0001", background_tasks=[{"type": "subagent"}]) == "")
        got = stop("sess-0001")
        case("a new skill is inspected at the next stop", "skill-inspector" in got and "skills/a" in got)
        case("the message holds the quick check and the checklist, so nothing has to be run or opened",
             "run no command" in got and "Quick check: " in got and "0 blocks" in got and open(CHECKLIST, encoding="utf-8").read().replace("\r\n", "\n").strip()[-80:] in got)
        case("once", stop("sess-0001") == "")
        post("sess-0001", "Edit", {"file_path": a})
        case("touched but unchanged: silent", stop("sess-0001") == "")
        put("skills/a/SKILL.md", good + "Do it well.\n")
        post("sess-0001", "Edit", {"file_path": a})
        case("a clean edit after the inspection: silent", stop("sess-0001") == "")
        put("skills/a/SKILL.md", good + "Keep a running log of your reasoning.\n")
        post("sess-0001", "Edit", {"file_path": a})
        got = stop("sess-0001")
        case("an edit that can stop Claude: told, not inspected", "SKILL.md:6" in got and "offer a full inspection" in got)
        b = put("skills/b/SKILL.md", good)
        r = put("skills/b/references/x.md", "x\n")
        post("sess-0002", "Edit", {"file_path": r})
        case("a reference edit in an old clean skill: silent", stop("sess-0002") == "")
        post("sess-0003", "Bash", {"command": "cat > skills/b/SKILL.md <<'EOF'\nx\nEOF"})
        case("a skill written through Bash is noticed", "skills/b" in stop("sess-0003"))
        os.utime(b, (time.time() - 7200,) * 2)
        post("sess-0004", "Bash", {"command": "cat skills/b/SKILL.md"})
        case("only reading a skill through Bash: silent", stop("sess-0004") == "")
        n = put("notes/plan.md", "x\n")
        post("sess-0005", "Write", {"file_path": n}, {"type": "create"})
        case("other files: silent, nothing stored", stop("sess-0005") == "" and not os.path.exists(os.path.join(base(), "sess-0005.log")))
        c = put("home/.claude/plugins/cache/m/p/skills/c/SKILL.md", good)
        post("sess-0006", "Write", {"file_path": c}, {"type": "create"})
        case("an installed plugin's copy: silent", stop("sess-0006") == "")
        for i in range(5):
            post("sess-0007", "Write", {"file_path": put("skills/n%d/SKILL.md" % i, good)}, {"type": "create"})
        got = stop("sess-0007")
        case("many new skills: at most %d in full" % MAX_NEW, got.split("\n")[0].count("/skills/n") == MAX_NEW and got.count("Quick check: ") == MAX_NEW)
        long = with_checks(["r"] * MAX_NEW, lambda r: None, lambda r, f: "LOOK      line\n" * 900)
        case("long results are cut, and the whole message stays under 10,000 characters", "not shown" in long[0] and len("\n\n".join(long)) < 9000)
        open(os.path.join(base(), "off"), "w").close()
        post("sess-0008", "Write", {"file_path": put("skills/z/SKILL.md", good)}, {"type": "create"})
        case("off switch", stop("sess-0008") == "")
        case("bad input: silent", handle("stop", "{") == "" and handle("post", "") == "" and handle("stop", '{"session_id": "../../x"}') == "")
    finally:
        os.environ.clear()
        os.environ.update(env)
        shutil.rmtree(tmp, ignore_errors=True)
    print("%d of %d passed" % (sum(ok), len(ok)))
    return 0 if all(ok) else 1


if __name__ == "__main__":
    if sys.argv[1:] == ["--selftest"]:
        sys.exit(selftest())
    with contextlib.suppress(Exception):
        sys.stdout.write(handle(sys.argv[1], sys.stdin.buffer.read().decode("utf-8", "replace")))
    sys.exit(0)
