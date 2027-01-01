#!/usr/bin/env python3
"""setup_files.py - write a new workspace's files from super-setup's templates, and check them.

super-setup runs it once, after the person gave their answers. One short command in place of a page of shell code, so the
question Claude Code asks shows the person their own words (counted 12.31.26). It never overwrites a file.

  setup_files.py <workspace> --name N --purpose P [--goal G]... [--mode beginner|standard]
  setup_files.py --selftest

No --goal: the goals are parked, as super-setup says. Prints one line per file (`made:` or `kept:`), what a kept
CLAUDE.md lacks, then `checks: passed` or what failed. Exit 0 done; 1 a check failed; 2 bad input, nothing written.
"""
import argparse
import datetime
import json
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
TPL = HERE.parent / "skills" / "super-setup" / "templates"
FILES = (("rules/overrides.md", ".claude/rules/overrides.md"), ("rules/workspace-superengine.md", ".claude/rules/workspace-superengine.md"),
         ("CLAUDE.md", "CLAUDE.md"), ("handoff.md", "handoff.md"), ("workspace.yml", ".claude/workspace.yml"))
EMPTY = ("output/drafts/.gitkeep", "output/final/.gitkeep", ".claude/rules/.gitkeep", "sessions/.gitkeep")
MOST_GOALS = 3
RX_HOLE = re.compile(r"\{\{[A-Z0-9_]+\}\}")


class BadInput(Exception):
    pass


def line(s):
    """One plain line. A placeholder of ours in the person's own words would read as an unfilled one."""
    return RX_HOLE.sub("", " ".join(str(s or "").split())).strip()


def fill(src, v):
    t = (TPL / src).read_text(encoding="utf-8-sig").replace("\r\n", "\n")
    if src == "CLAUDE.md":
        goals = v["goals"] or ["_Goals parked at setup on %s; the first session's closeout proposes them from real work._" % v["day"]]
        t, n = re.subn(r"(?m)(?:^- \{\{GOAL_\d\}\}\n)+", lambda m: "".join("- %s\n" % g for g in goals), t)
        if n != 1:
            raise BadInput("The CLAUDE.md template has no goal lines; nothing was written.")
    if src == "workspace.yml":
        y = v["name"].replace("\\", "\\\\").replace('"', '\\"')
        t = t.replace('workspace_name: "{{WORKSPACE_NAME}}"', 'workspace_name: "%s"' % y)
        for key, new in (("verbosity", v["mode"]), ("  status", "set" if v["goals"] else "deferred"), ("  deferred_on", '"%s"' % ("" if v["goals"] else v["day"]))):
            t = re.sub(r"(?m)^(%s:[ \t]*)(\"[^\"]*\"|\S+)" % key, lambda m: m.group(1) + new, t, count=1)      # goals: is the first block
    for k, x in (("WORKSPACE_NAME", v["name"]), ("PURPOSE", v["purpose"]), ("DATE", v["day"]), ("PLUGIN_VERSION", v["version"])):
        t = t.replace("{{%s}}" % k, x)
    return t


def lacks(text):
    return [h for h in ("## Goals", "## Workspace") if not re.search(r"(?im)^%s[ \t]*\r?$" % h, text)]


def setup(ws, name, purpose, goals, mode):
    """The lines to print, and whether every check passed. Everything is filled in before the first file is written."""
    v = {"name": line(name), "purpose": line(purpose), "goals": [g for g in map(line, goals) if g], "mode": mode, "day": datetime.date.today().isoformat(),
         "version": json.loads((HERE.parent / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))["version"]}
    if not v["name"] or not v["purpose"]:
        raise BadInput("A name and a purpose are needed; nothing was written.")
    sys.path.insert(0, str(HERE))
    import upgrade_layout as up
    if up.detect(Path(ws))["state"] == "foreign":
        raise BadInput("This folder belongs to another plugin; nothing was written.")
    if len(v["goals"]) > MOST_GOALS:
        raise BadInput("At most %d goals; nothing was written." % MOST_GOALS)
    ready = [(dst, fill(src, v)) for src, dst in FILES] + [(dst, "") for dst in EMPTY]
    out, made, bad = [], [], []
    for dst, text in ready:
        p = Path(ws) / dst
        p.parent.mkdir(parents=True, exist_ok=True)
        try:
            with open(p, "x", encoding="utf-8", newline="\n") as fh:
                fh.write(text)
            made.append(dst)
            out.append("made: " + dst)
        except FileExistsError:
            out.append("kept: %s (it was already here)" % dst)
    for dst, _ in ready:
        p = Path(ws) / dst
        if not p.is_file():
            bad.append("%s is missing" % dst)
        elif dst in made and RX_HOLE.search(p.read_text(encoding="utf-8")):
            bad.append("%s has an unfilled {{...}}" % dst)
    if "CLAUDE.md" not in made:
        miss = lacks((Path(ws) / "CLAUDE.md").read_text(encoding="utf-8-sig", errors="replace"))
        out.append("your CLAUDE.md lacks: %s" % ", ".join(miss) if miss else "your CLAUDE.md has both sections")
    if ".claude/workspace.yml" not in made:
        out.append("workspace.yml was not changed: check its layout, goals and verbosity yourself")
    kept = [f for f in ("CLAUDE.md", ".claude/workspace.yml") if f not in made]
    return out + ["goals: %s" % ("not settled, because %s was already here" % " and ".join(kept) if kept else "set" if v["goals"] else "parked")] + (["checks failed: " + "; ".join(bad)] if bad else ["checks: passed"]), not bad


def selftest():
    import shutil
    import tempfile
    sys.path.insert(0, str(HERE))
    sys.dont_write_bytecode = True
    import build_handoff as bh
    ok, tmp = [], Path(tempfile.mkdtemp(prefix="wsse-setup-"))

    def case(name, cond):
        ok.append(bool(cond))
        print("%s %d %s" % ("PASS" if cond else "FAIL", len(ok), name))

    def read(ws, f):
        return (ws / f).read_text(encoding="utf-8")
    try:
        a = tmp / "a"
        a.mkdir()
        out, good = setup(a, 'Rosa\'s "Best" Bakery', "Plan the\nbread orders {{PURPOSE}}", ["Waste under 5%", " ", "Orders out by Thursday"], "standard")
        top, kids = bh.read_yml(a)
        case("nine files, every check passed", good and sum(x.startswith("made: ") for x in out) == 9 and out[-1] == "checks: passed" and out[-2] == "goals: set")
        case("the settings read back: name with quotes, mode, layout, goals", (top["workspace_name"], top["verbosity"], top["layout"], kids["goals"]["status"], kids["goals"]["deferred_on"], kids["linear"]["status"])
             == ('Rosa\'s "Best" Bakery', "standard", "2", "set", "", "unset"))
        md = read(a, "CLAUDE.md")
        case("CLAUDE.md: the goals given, no more, in one line each", "- Waste under 5%\n- Orders out by Thursday\n\n" in md and "Plan the bread orders\n" in md and "{{" not in md and not lacks(md) and md.count("\n") <= 150)
        case("the plugin's own rules are word for word", read(a, ".claude/rules/workspace-superengine.md") == (TPL / "rules/workspace-superengine.md").read_text(encoding="utf-8").replace("\r\n", "\n"))
        was = {f: (a / f).read_bytes() for _, f in FILES}
        out, good = setup(a, "Other", "Other", [], "beginner")
        case("a second run changes nothing", good and not any(x.startswith("made: ") for x in out) and was == {f: (a / f).read_bytes() for _, f in FILES})
        b = tmp / "b"
        b.mkdir()
        (b / "CLAUDE.md").write_text("# Mine\n\n## Goals\n- x\n\n## Workspace State Files\n- y\n", encoding="utf-8")
        out, good = setup(b, "B", "p", [], "beginner")
        top, kids = bh.read_yml(b)
        case("a CLAUDE.md that is there stays, and what it lacks is said", good and read(b, "CLAUDE.md").startswith("# Mine") and "your CLAUDE.md lacks: ## Workspace" in out)
        day = datetime.date.today().isoformat()
        case("no goals: parked, with today's date", (kids["goals"]["status"], kids["goals"]["deferred_on"], top["verbosity"]) == ("deferred", day, "beginner"))
        case("beside a CLAUDE.md of their own the goals are not called settled", "goals: not settled, because CLAUDE.md was already here" in out)
        c = tmp / "c"
        c.mkdir()
        out, _ = setup(c, "C", "p", ["{{GOAL_1}}"], "beginner")
        case("the parked line is in CLAUDE.md", out[-2] == "goals: parked" and "- _Goals parked at setup on %s;" % day in read(c, "CLAUDE.md"))
        law = tmp / "law"
        law.mkdir()
        (law / "firm.config.json").write_text("{}", encoding="utf-8")
        try:
            setup(law, "L", "p", [], "beginner")
            case("another plugin's folder is refused", False)
        except BadInput:
            case("another plugin's folder: refused, nothing written", os.listdir(law) == ["firm.config.json"])
        for args in (("", "p", []), ("n", " ", []), ("n", "p", list("abcd"))):
            d = tmp / "d"
            d.mkdir(exist_ok=True)
            try:
                setup(d, *args, "beginner")
                case("bad input is refused", False)
            except BadInput:
                case("bad input: refused, nothing written", os.listdir(d) == [])
    finally:
        shutil.rmtree(str(tmp), ignore_errors=True)
    print("%d/%d passed" % (sum(ok), len(ok)))
    return 0 if all(ok) else 1


def main(argv):
    if argv[1:] == ["--selftest"]:
        return selftest()
    p = argparse.ArgumentParser(prog="setup_files.py")
    p.add_argument("workspace")
    p.add_argument("--name", required=True)
    p.add_argument("--purpose", required=True)
    p.add_argument("--goal", action="append", default=[])
    p.add_argument("--mode", choices=("beginner", "standard"), default="beginner")
    a = p.parse_args(argv[1:])
    ws = os.path.abspath(a.workspace)
    try:
        if not os.path.isdir(ws):
            raise BadInput("No folder at %s; nothing was written." % ws)
        out, good = setup(ws, a.name, a.purpose, a.goal, a.mode)
    except BadInput as e:
        print(e, file=sys.stderr)
        return 2
    except OSError as e:
        print("A file couldn't be written (%s). Files already made were left; run it again." % (e.strerror or e), file=sys.stderr)
        return 1
    sys.stdout.buffer.write(("\n".join(out) + "\n").encode("utf-8", "replace"))
    return 0 if good else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
