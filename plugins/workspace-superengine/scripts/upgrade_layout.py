#!/usr/bin/env python3
"""upgrade_layout.py - move an old workspace-superengine workspace to layout 2, and back.

Usage:
    python upgrade_layout.py detect <workspace>
    python upgrade_layout.py plan <workspace> [--out <file>]
    python upgrade_layout.py backup <workspace> <file> [<file> ...]
    python upgrade_layout.py apply <workspace> --plan <file>
    python upgrade_layout.py undo <workspace>
    python upgrade_layout.py --selftest

The layout-2 rules are docs/session-summary-format.md. This script does the file part of
/workspace-super-setup's upgrade; the skill does the rest (folding GOALS.md and
ARCHITECTURE.md into CLAUDE.md, the import summary, editing instructions).

- detect: never-set-up, old-layout, foreign (a Clawyer or GoHighLevel coach workspace:
  off-limits) or layout-2. Old-layout needs a workspace-superengine marker (workspace.yml
  settings or `scaffolded_by`/`set_up_by`, or MEMORY.md's bucket headings), or 2+ retired
  files including Checkpoint.md or a handoff.md without markers. At layout 2 it lists any
  retired file that is back at the root (`retired:` lines). Read-only.
- plan: picks the upgrade folder (`sessions/archive/upgrade-<local date>[-N]`, a new N once
  a folder holds an applied or undone upgrade) and the import summary id (`up<YYMMDD>`),
  and writes the plan (moves with bytes, entry counts and sha256) to that folder's
  plan.json, or to --out (then nothing in the workspace is written). It prints both paths.
- backup: copies files the skill is about to edit into `<upgrade folder>/before/<path>`
  and records their sha256 in manifest.json. An earlier backup of a file is never
  overwritten. A file that does not exist yet is recorded as new.
- apply: moves the retired files (Checkpoint.md, MEMORY.md, GOALS.md, ARCHITECTURE.md,
  PLANNING.md, tasks/STATUS.md, tasks/findings.md) to sessions/archive/, checks counts,
  bytes and hashes before = after, sets `layout: 2`, and records each move once in
  manifest.json before moving anything. A second apply, or one resumed after a stop,
  finishes the rest and changes nothing already done.
- undo: newest upgrade first: moves the files back, restores workspace.yml, then puts each
  backup back (the current copy goes to `<upgrade folder>/after-undo/<path>`). Refuses,
  listing every file, when a retired file was created again after the upgrade.

Never deletes anything: moves and copies only. A foreign workspace is always refused.

Exit 0 ok (including "nothing to do"); 2 bad input (no workspace folder, unreadable or
mismatched plan, a workspace that was never set up, a bad backup path); 3 refused, nothing
changed (foreign workspace, a file changed since the plan, today's import id taken, a
conflict on undo); 4 could not write (including the lock not taken within 60 s); 5 a
planned GOALS.md or ARCHITECTURE.md has no `## Goals` / `## Workspace` heading in
CLAUDE.md yet, nothing changed; 1 unexpected. Errors print one line on stderr.
Stdlib only, Python 3.9+.
"""

import argparse
import base64
import codecs
import contextlib
import datetime
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_handoff as bh  # noqa: E402  (shared helpers: read_text, read_yml, write_atomic, locked)

Refused, BadInput, WriteFailed = bh.Refused, bh.BadInput, bh.WriteFailed


class SectionMissing(Exception):  # exit 5
    pass


# Files each foreign plugin writes (read from their setup code), named by detect.
CLAWYER_FILES = ("firm.config.json", "case-profile.md", "matters", "legal-sources", "output", ".clawyer",
                 "handoff.md", "CASE-CHECKLIST.md", "MASTER-INDEX.md", "CASE-FILE-INDEX.md")
# ghl-workspace-setup's 13 files. GHL_MARKS are the ones no other workspace is likely to have;
# two of them make it a GHL coach workspace (unless workspace.yml says workspace-superengine).
GHL_MARKS = ("coach-profile.md", "pipelines.md", "follow-up.md", "client-roster.md",
             "attention-needed.md", "automation-inventory.md")
GHL_FILES = GHL_MARKS + ("RULES.md", "CLAUDE.md", "offers.md", "wins.md", "kpis.md", "Checkpoint.md", "handoff.md")
MOVES = ("Checkpoint.md", "MEMORY.md", "GOALS.md", "ARCHITECTURE.md", "PLANNING.md", "tasks/STATUS.md",
         "tasks/findings.md")  # each to sessions/archive/<same relative path>
NEEDS_SECTION = {"GOALS.MD": "Goals", "ARCHITECTURE.MD": "Workspace"}  # apply exits 5 until CLAUDE.md has it
YML_KEYS = {"verbosity", "environment", "goals", "layout", "scaffolded_on", "scaffolded_by", "set_up_by",
            "workspace_name"}  # top-level keys only workspace-superengine writes
MEMORY_HEADS = {"the 6 buckets", "user-identity", "clients", "decisions", "preferences", "feedback",
                "tools-and-access"}  # the 0.15 MEMORY.md template's headings
RX_ENTRY = re.compile(r"^(?:#{1,6}\s|[-*+]\s|\d+[.)]\s)")  # a heading or a top-level list line
RX_UPDIR = re.compile(r"^upgrade-(\d{4}-\d{2}-\d{2})(?:-(\d+))?$")
STATES = {"never-set-up": "no workspace-superengine files here; offer setup",
          "old-layout": "an older workspace-superengine layout; offer the upgrade",
          "foreign": "another plugin's workspace; off-limits",
          "layout-2": "already on layout 2"}


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def today():
    return datetime.date.today()  # local date: the upgrade folder and import id follow the skill's date


def find(ws, rel):
    """The real relative path of `rel` (name case as on disk), or None."""
    parent = ws.joinpath(*rel.split("/")[:-1])
    name = rel.split("/")[-1].lower()
    if not parent.is_dir():
        return None
    hit = next((p for p in parent.iterdir() if p.name.lower() == name), None)
    return hit.relative_to(ws).as_posix() if hit is not None else None


def info(ws, rel):
    p = ws / rel
    return {"src": rel, "bytes": p.stat().st_size, "sha256": sha(p),
            "entries": sum(1 for l in bh.read_text(p).split("\n") if RX_ENTRY.match(l))}


def has_section(ws, name):
    rx = re.compile(r"^##[ \t]+%s[ \t]*$" % name, re.I | re.M)  # exact: "## Workspace State Files" is not it
    return any(f.is_file() and rx.search(bh.read_text(f)) for f in (ws / "CLAUDE.md", ws / ".claude" / "CLAUDE.md"))


def detect(ws):
    top, _ = bh.read_yml(ws)
    layout = bh.layout_of(top)
    ours = any(top.get(k, "").startswith("workspace-superengine") for k in ("scaffolded_by", "set_up_by"))
    markers = []
    if ours:
        markers.append(".claude/workspace.yml (set up by workspace-superengine)")
    elif (ws / ".claude" / "workspace.yml").is_file() and set(top) & YML_KEYS:
        markers.append(".claude/workspace.yml (workspace-superengine settings)")
    mem = find(ws, "MEMORY.md")
    if mem and (ws / mem).is_file():
        heads = {h.strip().lower() for h in re.findall(r"^##[ \t]+(.+)$", bh.read_text(ws / mem), re.M)}
        if len(heads & MEMORY_HEADS) >= 2:
            markers.append(mem + " (workspace-superengine headings)")
    retired = [r for r in map(lambda n: find(ws, n), MOVES) if r and (ws / r).is_file()]
    fps = list(retired)
    h = find(ws, "handoff.md")
    if h and (ws / h).is_file() and bh.START not in bh.read_text(ws / h):
        fps.append(h)
    foreign = {}
    if (ws / "firm.config.json").is_file():
        foreign["Clawyer"] = [r for r in map(lambda n: find(ws, n), CLAWYER_FILES) if r]
    if not ours and sum(1 for n in GHL_MARKS if find(ws, n)) >= 2:
        foreign["GoHighLevel coach"] = [r for r in map(lambda n: find(ws, n), GHL_FILES) if r]
    strong = any(f.lower() in ("checkpoint.md", "handoff.md") for f in fps)
    state = ("foreign" if foreign else "layout-2" if layout >= 2
             else "old-layout" if markers or (len(fps) >= 2 and strong) else "never-set-up")
    return {"state": state, "layout": layout, "markers": markers, "fingerprints": fps, "retired": retired,
            "foreign": foreign}


def workspace(path):
    ws = Path(os.path.abspath(path))
    if not ws.is_dir():
        raise BadInput("No workspace folder at %s." % ws)
    return ws


def check_foreign(d):
    if d["state"] == "foreign":
        raise Refused("This is a %s workspace (off-limits): no upgrade. Nothing was changed."
                      % ", ".join(d["foreign"]))


def read_manifest(mp, ws):
    if not mp.is_file():
        return {"format": 1, "workspace": str(ws), "runs": [], "backups": [], "undone": False}
    try:
        man = json.loads(bh.read_text(mp))
        if not isinstance(man, dict) or not isinstance(man.get("runs", []), list):
            raise ValueError("not a manifest")
    except (OSError, ValueError):
        raise BadInput("The upgrade record %s is unreadable; nothing was changed." % mp)
    man.setdefault("runs", [])
    man.setdefault("backups", [])
    man.setdefault("undone", False)
    return man


def write_manifest(mp, man):
    bh.write_atomic(mp, (json.dumps(man, indent=1) + "\n").encode("utf-8"))


def upgrade_dir(ws):
    """Today's upgrade folder: the first `upgrade-<date>[-N]` not yet used by an applied or
    undone upgrade (a folder holding only a plan or backups is reused)."""
    arch, base, n = ws / "sessions" / "archive", "upgrade-" + today().isoformat(), 1
    while True:
        d = arch / (base if n == 1 else "%s-%d" % (base, n))
        mp = d / "manifest.json"
        if not mp.is_file():
            return d
        try:
            man = read_manifest(mp, ws)
            if not man["runs"] and not man["undone"]:
                return d
        except BadInput:
            pass
        n += 1


def updir_key(p):
    m = RX_UPDIR.match(p.name)
    return (m.group(1), int(m.group(2) or 1)) if m else ("", 0)


def cmd_detect(path):
    ws = workspace(path)
    d = detect(ws)
    print("state: %s (%s)" % (d["state"], STATES[d["state"]]))
    print("layout: %d" % d["layout"])
    for f in d["markers"]:
        print("marker: " + f)
    for f in d["fingerprints"]:
        print("fingerprint: " + f)
    for k, v in d["foreign"].items():
        print("foreign: %s: %s" % (k, ", ".join(v)))
    if d["state"] == "layout-2":
        for f in d["retired"]:
            print("retired: %s is back at the root after the upgrade" % f)
    return 0


def cmd_plan(path, out=None):
    ws = workspace(path)
    d = detect(ws)
    check_foreign(d)
    if d["state"] == "never-set-up":
        raise BadInput("This workspace was never set up by workspace-superengine, so there is nothing to "
                       "upgrade. Nothing was changed.")
    moves, used = [], set()
    for rel in d["retired"]:
        dst, n = "sessions/archive/" + rel, 1
        stem, ext = os.path.splitext(rel)
        while (ws / dst).exists() or dst.lower() in used:
            n += 1
            dst = "sessions/archive/%s-%s%s%s" % (stem, today().isoformat(), "" if n == 2 else "-%d" % (n - 1), ext)
        used.add(dst.lower())
        moves.append(dict(info(ws, rel), dst=dst))
    if not moves and d["layout"] >= 2:
        print("Already on layout 2 with nothing left to move; no plan written.")
        return 0
    updir = upgrade_dir(ws)
    iid = "up" + today().strftime("%y%m%d")
    taken = [q.relative_to(ws).as_posix() for p in (ws / "sessions", ws / "sessions" / "archive") if p.is_dir()
             for q in p.iterdir() if q.is_file() and re.match(r"^\d{4}-\d{2}-\d{2}-%s\.md$" % iid, q.name)]
    if taken:
        raise Refused("An upgrade import summary with today's id %s already exists (%s); a second one would hide "
                      "its open items. Undo the earlier upgrade first. Nothing was changed." % (iid, taken[0]))
    plan = {"format": 1, "workspace": str(ws), "made": datetime.datetime.now(datetime.timezone.utc)
            .strftime("%Y-%m-%dT%H:%M:%SZ"), "state": d["state"], "layout": {"from": d["layout"], "to": 2},
            "upgrade_dir": updir.relative_to(ws).as_posix(), "import_id": iid,
            "import_file": "sessions/%s-%s.md" % (today().isoformat(), iid), "moves": moves,
            "totals": {"files": len(moves), "bytes": sum(m["bytes"] for m in moves),
                       "entries": sum(m["entries"] for m in moves)}}
    pf = Path(os.path.abspath(out)) if out else updir / "plan.json"
    try:
        bh.write_atomic(pf, (json.dumps(plan, indent=1) + "\n").encode("utf-8"))
    except OSError as e:
        raise WriteFailed("The plan could not be written to %s (%s)." % (pf, e.strerror or e))
    t = plan["totals"]
    print("plan: move %d files (%d bytes, %d entries) to sessions/archive/; set layout: 2 (now %d)."
          % (t["files"], t["bytes"], t["entries"], d["layout"]))
    print("Plan file: %s" % pf)
    print("Upgrade folder: %s" % updir)
    print("Import summary: %s (id %s)" % (ws / plan["import_file"], iid))
    for m in moves:
        print("move: %s -> %s (%d bytes, %d entries)" % (m["src"], m["dst"], m["bytes"], m["entries"]))
    for m in moves:
        sec = NEEDS_SECTION.get(m["src"].upper())
        if sec and not has_section(ws, sec):
            print("note: CLAUDE.md has no ## %s heading yet: fold %s into it before apply" % (sec, m["src"]))
    return 0


def inside(ws, rel):
    """`rel` as a relative posix path inside the workspace (not in sessions/archive/), or None."""
    p = Path(os.path.realpath(os.path.join(str(ws), rel)))
    root = Path(os.path.realpath(str(ws)))
    try:
        r = p.relative_to(root).as_posix()
    except ValueError:
        return None
    return None if r in ("", ".") or r.lower().startswith("sessions/archive") else r


def cmd_backup(path, files):
    ws = workspace(path)
    check_foreign(detect(ws))
    rels = []
    for f in files:
        r = inside(ws, f)
        if r is None or (ws / r).is_dir():
            raise BadInput("Cannot back up %s: give files inside the workspace, outside sessions/archive/. "
                           "Nothing was changed." % f)
        rels.append(r)
    updir = upgrade_dir(ws)
    mp = updir / "manifest.json"
    try:
        updir.mkdir(parents=True, exist_ok=True)
    except OSError as e:
        raise WriteFailed("The upgrade folder %s could not be created (%s); nothing was changed." % (updir, e.strerror or e))
    made, kept = 0, 0
    with bh.locked(ws / "sessions" / ".build_handoff.lock"):
        man = read_manifest(mp, ws)
        have = {b["path"].lower() for b in man["backups"]}
        try:
            for r in rels:
                if r.lower() in have:
                    kept += 1  # never overwrite a backup: the first one is the original
                    continue
                src, dst = ws / r, updir / "before" / r
                if dst.is_file():
                    man["backups"].append({"path": r, "existed": True, "sha256": sha(dst)})
                    kept += 1
                elif src.is_file():
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(str(src), str(dst))
                    if sha(dst) != sha(src):
                        raise OSError("the copy of %s differs from the original" % r)
                    man["backups"].append({"path": r, "existed": True, "sha256": sha(dst)})
                    made += 1
                else:
                    man["backups"].append({"path": r, "existed": False})
                    made += 1
                have.add(r.lower())
            write_manifest(mp, man)
        except OSError as e:
            raise WriteFailed("The backup into %s failed (%s); run backup again." % (updir, getattr(e, "strerror", None) or e))
    print("Backed up %d files into %s (%d kept from an earlier backup, never overwritten)."
          % (made, updir / "before", kept))
    return 0


def check_moves(ws, plan):
    """Each planned move -> todo (file where the plan saw it, same hash) or done (already at
    its destination, same hash). Anything else refuses before a single file moves."""
    todo, done = [], []
    for m in plan["moves"]:
        src, dst = ws / m["src"], ws / m["dst"]
        if src.exists():
            if dst.exists():
                raise Refused("%s and %s both exist now; make a new plan. Nothing was changed." % (m["src"], m["dst"]))
            if sha(src) != m["sha256"]:
                raise Refused("%s changed since the plan was made; make a new plan. Nothing was changed." % m["src"])
            sec = NEEDS_SECTION.get(m["src"].split("/")[-1].upper())
            if sec and not has_section(ws, sec):
                raise SectionMissing("CLAUDE.md has no ## %s heading yet, so %s cannot be archived; add it to "
                                     "CLAUDE.md, then run the same apply again. Nothing was changed." % (sec, m["src"]))
            todo.append(m)
        elif dst.is_file() and sha(dst) == m["sha256"]:
            done.append(m)
        else:
            raise Refused("%s is gone or changed since the plan was made; make a new plan. Nothing was changed."
                          % m["src"])
    return todo, done


def layout_line(raw):
    text = (raw or b"").decode("utf-8-sig", "surrogateescape")
    m = re.search(r"^layout:[^\r\n]*", text, re.M)
    return m.group(0) if m else None


def set_layout(raw, line):
    """workspace.yml bytes with every top-level `layout:` line replaced by `line`, removed
    (line None), or `line` appended when there is none. BOM and line endings kept."""
    raw = raw or b""
    bom = raw.startswith(codecs.BOM_UTF8)
    text = raw[3 if bom else 0:].decode("utf-8", "surrogateescape")
    nl = "\r\n" if "\r\n" in text else "\n"
    out, hit = [], False
    for l in text.splitlines(keepends=True):
        if l.startswith("layout:"):
            hit = True
            if line is not None:
                out.append(line + l[len(l.rstrip("\r\n")):])
        else:
            out.append(l)
    if not hit and line is not None:
        if out and not out[-1].endswith(("\n", "\r")):
            out[-1] += nl
        out.append(line + nl)
    return (codecs.BOM_UTF8 if bom else b"") + "".join(out).encode("utf-8", "surrogateescape")


def move(src, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    for _ in range(50):  # Windows refuses a move while another process has the file open
        try:
            os.replace(str(src), str(dst))
            return
        except PermissionError:
            time.sleep(0.1)
    os.replace(str(src), str(dst))


def load_plan(pp, ws):
    bad = BadInput("The plan file %s is missing, unreadable or not one this script wrote; run plan again." % pp)
    try:
        plan = json.loads(bh.read_text(pp))
    except (OSError, ValueError):
        raise bad
    names = {n.lower() for n in MOVES}
    if not (isinstance(plan, dict) and plan.get("format") == 1 and isinstance(plan.get("moves"), list)
            and isinstance(plan.get("workspace"), str) and isinstance(plan.get("upgrade_dir"), str)
            and re.match(r"^sessions/archive/upgrade-\d{4}-\d{2}-\d{2}(?:-\d+)?$", plan["upgrade_dir"])):
        raise bad
    for m in plan["moves"]:  # only the retired files, only into sessions/archive/
        if not (isinstance(m, dict) and str(m.get("src", "")).lower() in names
                and re.match(r"^sessions/archive/(?:tasks/)?[^/\\]+$", str(m.get("dst", "")))
                and ".." not in m["dst"] and isinstance(m.get("sha256"), str)
                and isinstance(m.get("bytes"), int) and isinstance(m.get("entries"), int)):
            raise bad
    real = lambda p: os.path.normcase(os.path.realpath(p))  # noqa: E731
    if real(plan["workspace"]) != real(str(ws)):
        raise BadInput("The plan was made for %s, not %s; run plan here first." % (plan["workspace"], ws))
    return plan


def cmd_apply(path, plan_path):
    ws = workspace(path)
    pp = Path(os.path.abspath(plan_path))
    plan = load_plan(pp, ws)
    check_foreign(detect(ws))
    updir = ws / plan["upgrade_dir"]
    mp = updir / "manifest.json"
    if read_manifest(mp, ws)["undone"]:
        raise Refused("The upgrade in %s was undone; make a new plan. Nothing was changed." % plan["upgrade_dir"])
    todo, done = check_moves(ws, plan)  # refuse before anything is created
    if not todo and bh.layout_of(bh.read_yml(ws)[0]) >= 2:
        print("Already applied: nothing changed (%d files already in sessions/archive/, layout 2)." % len(done))
        return 0
    sess = ws / "sessions"
    try:
        updir.mkdir(parents=True, exist_ok=True)
    except OSError as e:
        raise WriteFailed("sessions/archive/ could not be created in %s (%s); nothing was changed." % (ws, e.strerror or e))
    with bh.locked(sess / ".build_handoff.lock"):
        check_foreign(detect(ws))
        todo, done = check_moves(ws, plan)  # again under the lock
        need_layout = bh.layout_of(bh.read_yml(ws)[0]) < 2
        yml = ws / ".claude" / "workspace.yml"
        before = yml.read_bytes() if yml.is_file() else None
        after = set_layout(before, "layout: 2")
        man = read_manifest(mp, ws)
        recorded = {m["dst"].lower() for r in man["runs"] for m in r["moves"]}
        run = {"at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "plan": str(pp),
               "moves": [{k: m[k] for k in ("src", "dst", "bytes", "sha256", "entries")} for m in todo
                         if m["dst"].lower() not in recorded],  # each move recorded once, even after a resume
               "yml": None if not need_layout else {
                   "before_b64": None if before is None else base64.b64encode(before).decode("ascii"),
                   "before_line": layout_line(before), "after_sha": hashlib.sha256(after).hexdigest()}}
        man["runs"].append(run)
        try:
            write_manifest(mp, man)  # before any move
        except OSError as e:
            raise WriteFailed("The upgrade record %s could not be written (%s); nothing was changed." % (mp, e))
        b_before, e_before = sum(m["bytes"] for m in todo), sum(m["entries"] for m in todo)
        moved = 0
        try:
            for m in todo:
                move(ws / m["src"], ws / m["dst"])
                moved += 1
        except OSError as e:
            raise WriteFailed("Moved %d of %d files, then %s could not be moved (%s). Run apply again to finish, "
                              "or undo to put them back." % (moved, len(todo), m["src"], e.strerror or e))
        got = [info(ws, m["dst"]) for m in todo]
        if (len(got) != len(todo) or sum(g["bytes"] for g in got) != b_before
                or sum(g["entries"] for g in got) != e_before
                or any(g["sha256"] != m["sha256"] for g, m in zip(got, todo))):
            raise WriteFailed("The moved files do not add up (count, bytes, entries or hash). They are in "
                              "sessions/archive/; run undo to put them back.")
        if need_layout:
            try:
                bh.write_atomic(yml, after)
            except OSError as e:
                raise WriteFailed("The files moved, but .claude/workspace.yml could not be written (%s). Run apply "
                                  "again, or undo." % (e.strerror or e))
    print("Upgraded: moved %d files to sessions/archive/ (%d bytes and %d entries before = after; hashes equal)%s."
          % (len(todo), b_before, e_before, "; set layout: 2" if need_layout else ""))
    print("Upgrade folder: %s" % updir)
    return 0


def aside(base):
    p, n = base, 1
    while p.exists():
        n += 1
        p = base.with_name("%s-%d" % (base.name, n))
    return p


def cmd_undo(path):
    ws = workspace(path)
    sess = ws / "sessions"
    dirs = sorted((p for p in (sess / "archive").glob("upgrade-*") if (p / "manifest.json").is_file()),
                  key=updir_key, reverse=True)
    mans = [(d, read_manifest(d / "manifest.json", ws)) for d in dirs]
    mans = [(d, m) for d, m in mans if not m["undone"]]
    if not mans:
        print("Nothing to undo: no upgrade recorded in sessions/archive/upgrade-*/.")
        return 0

    def check():
        back, seen, again, changed, missing = [], set(), [], [], []
        for d, man in mans:
            for r in reversed(man["runs"]):
                for m in r["moves"]:
                    if m["dst"].lower() in seen:  # recorded twice by an older build: undo it once
                        continue
                    seen.add(m["dst"].lower())
                    src, dst = ws / m["src"], ws / m["dst"]
                    if src.exists() and dst.exists():
                        again.append(m["src"])
                    elif dst.exists():
                        (back.append(m) if sha(dst) == m["sha256"] else changed.append(m["dst"]))
                    elif not src.exists():
                        missing.append(m["dst"])
            for b in man["backups"]:
                bp = d / "before" / b["path"]
                if b["existed"] and not (bp.is_file() and sha(bp) == b["sha256"]):
                    missing.append(bp.relative_to(ws).as_posix())
        if again or changed or missing:
            raise Refused("Undo stopped, nothing was changed. %s" % " ".join(t for t in (
                again and "Created again after the upgrade (move them aside, then undo): %s." % ", ".join(again),
                changed and "Changed in the archive since the upgrade: %s." % ", ".join(changed),
                missing and "Missing from the archive: %s." % ", ".join(missing)) if t))
        return back

    check()  # refuse before taking the lock
    notes, restored, kept, unset = [], 0, 0, False
    with bh.locked(sess / ".build_handoff.lock"):
        back = check()
        yml = ws / ".claude" / "workspace.yml"
        try:
            for m in back:
                move(ws / m["dst"], ws / m["src"])
            for d, man in mans:
                for r in reversed(man["runs"]):
                    y = r.get("yml")
                    if not y:
                        continue
                    unset = True
                    cur = yml.read_bytes() if yml.is_file() else None
                    orig = None if y["before_b64"] is None else base64.b64decode(y["before_b64"])
                    if cur is None or cur == orig:
                        continue  # nothing to put back (a resumed run, or the yml write never happened)
                    if hashlib.sha256(cur).hexdigest() == y["after_sha"]:
                        if orig is None:  # the upgrade created it: move it aside, never delete
                            move(yml, aside(d / "workspace.yml.created-by-upgrade"))
                        else:
                            bh.write_atomic(yml, orig)
                    else:
                        bh.write_atomic(yml, set_layout(cur, y["before_line"]))
                        notes.append(".claude/workspace.yml changed after the upgrade; only its layout line was put back")
                for b in man["backups"]:
                    cur, bp = ws / b["path"], d / "before" / b["path"]
                    if b["existed"] and cur.is_file() and sha(cur) == b["sha256"]:
                        continue
                    if cur.exists():
                        move(cur, aside(d / "after-undo" / b["path"]))
                        kept += 1
                    if b["existed"]:
                        cur.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(str(bp), str(cur))
                        restored += 1
            for d, man in mans:
                man["undone"] = True
                for r in man["runs"]:
                    r["undone"] = True
                write_manifest(d / "manifest.json", man)
        except OSError as e:
            raise WriteFailed("Undo stopped part way (%s); run undo again to finish." % (e.strerror or e))
    print("Undone: moved %d files back (hashes equal); restored %d backed-up files (%d current copies kept in "
          "after-undo/)%s." % (len(back), restored, kept, "; layout marker unset" if unset else ""))
    for d, _ in mans:
        print("Reversed: %s" % d)
    for n in notes:
        print("note: " + n)
    return 0


def fail(code, msg):
    print(msg, file=sys.stderr)
    return code


# --------------------------------------------------------------------------- selftest

def selftest():
    tmp = tempfile.mkdtemp(prefix="upgrade_layout_")
    os.environ["USERPROFILE"] = os.environ["HOME"] = os.path.join(tmp, "home")
    me = os.path.abspath(__file__)
    g = globals()
    results = []

    def run(*args):
        r = subprocess.run([sys.executable, me] + [str(a) for a in args], capture_output=True,
                           encoding="utf-8", errors="replace", timeout=120)
        return r.returncode, r.stdout, r.stderr

    def quiet(fn, *args):
        """Run a command in this process (so a test can swap a function); returns the exception or None."""
        with contextlib.redirect_stdout(io.StringIO()):
            try:
                fn(*args)
            except Exception as e:  # the test inspects it
                return e
        return None

    def snap(d):
        return {p.relative_to(d).as_posix(): p.read_bytes() for p in d.rglob("*") if p.is_file()}

    def same_files(before, after):
        """Every original file byte-identical; anything new only under an upgrade folder."""
        assert all(after.get(k) == v for k, v in before.items()), \
            "not byte-identical: %s" % [k for k, v in before.items() if after.get(k) != v]
        extra = set(after) - set(before)
        assert all(k.startswith("sessions/archive/upgrade-") for k in extra), extra

    def make(name, files):
        d = Path(tmp) / name
        d.mkdir()
        for rel, data in files.items():
            (d / rel).parent.mkdir(parents=True, exist_ok=True)
            (d / rel).write_bytes(data if isinstance(data, bytes) else data.encode("utf-8"))
        return d

    def old(name, **extra):
        files = {"Checkpoint.md": "# Checkpoint\n\n## 2026-11-01\n- did a\n\n## 2026-11-02\n- did b\n",
                 "MEMORY.md": "# Memory\n- [one](one.md) - a fact\n- [two](two.md) - another\n",
                 "GOALS.md": "# Goals\n- ship it\n", "ARCHITECTURE.md": "# Architecture\n- a VPS\n",
                 "PLANNING.md": "# Planning\n", "tasks/STATUS.md": "# Status\n",
                 "tasks/findings.md": "# Findings\n- one\n",
                 "handoff.md": "# Handoff\n## P0\n- [ ] do it\n",
                 "CLAUDE.md": "# Project\n\n## Goals\n- ship it\n\n## Workspace\n- a VPS\n",
                 ".claude/workspace.yml": "verbosity: standard\nscaffolded_by: workspace-superengine@0.2.0\n"}
        files.update(extra)
        return make(name, files)

    def plan_of(d):
        return sorted((d / "sessions" / "archive").glob("upgrade-*/plan.json"), key=lambda p: updir_key(p.parent))[-1]

    def layout(d):
        return bh.layout_of(bh.read_yml(d)[0])

    def case(n, title, fn):
        try:
            fn()
            results.append(True)
            print("PASS %d %s" % (n, title))
        except Exception as e:  # an unexpected error fails this case, not the whole run
            results.append(False)
            print("FAIL %d %s: %s%s" % (n, title, "" if isinstance(e, AssertionError) else type(e).__name__ + ": ", e))

    def c1():
        for name, files in (("fresh", {"notes.txt": "hello\n"}),
                            ("plain-handoff", {"handoff.md": "# Notes\n- [ ] call the bank\n"}),
                            ("code-repo", {"ARCHITECTURE.md": "# Arch\n", "PLANNING.md": "# Plan\n", "README.md": "x\n"})):
            d = make(name, files)
            code, out, _ = run("detect", d)
            assert code == 0 and out.startswith("state: never-set-up"), (name, out)
            s = snap(d)
            code, _, err = run("plan", d)
            assert code == 2 and err.count("\n") == 1 and snap(d) == s and not (d / "sessions").exists(), (code, err)
        d = make("two-fps", {"Checkpoint.md": "## a\n", "handoff.md": "# Handoff\n"})
        assert run("detect", d)[1].startswith("state: old-layout"), "Checkpoint.md + bare handoff.md not old-layout"
        assert run("detect", Path(tmp) / "missing")[0] == 2 and run("apply", d, "--plan", d / "nope.json")[0] == 2

    def c2():
        d = old("old", **{"CLAUDE.md": "# Project\n\n## Goals\n- ship it\n\n## Workspace State Files\n- x\n"})
        s0 = snap(d)
        code, out, _ = run("detect", d)
        assert code == 0 and out.startswith("state: old-layout") and "fingerprint: Checkpoint.md" in out, out
        code, out, err = run("plan", d)
        assert code == 0 and "Upgrade folder: " in out and "note: CLAUDE.md has no ## Workspace" in out, (code, out, err)
        plan = json.loads(plan_of(d).read_text(encoding="utf-8"))
        assert [m["src"] for m in plan["moves"]] == list(MOVES), plan["moves"]
        assert "sessions/archive/tasks/STATUS.md" in [m["dst"] for m in plan["moves"]], plan["moves"]
        assert plan["totals"] == {"files": 7, "bytes": sum(len(s0[m["src"]]) for m in plan["moves"]),
                                  "entries": 5 + 3 + 2 + 2 + 1 + 1 + 2}, plan["totals"]
        assert plan["upgrade_dir"] == "sessions/archive/upgrade-" + today().isoformat(), plan["upgrade_dir"]
        s = snap(d)  # "## Workspace State Files" is not "## Workspace": exit 5, nothing changed
        code, out, err = run("apply", d, "--plan", plan_of(d))
        assert code == 5 and "## Workspace" in err and snap(d) == s, (code, out, err)
        with open(d / "CLAUDE.md", "ab") as fh:  # the skill's fold; CLAUDE.md is not a planned file
            fh.write(b"\n## Workspace\n- a VPS\n")
        s0 = snap(d)
        code, out, err = run("apply", d, "--plan", plan_of(d))
        assert code == 0 and "Upgrade folder: " in out, (code, out, err)
        for m in plan["moves"]:
            assert not (d / m["src"]).exists() and (d / m["dst"]).read_bytes() == s0[m["src"]], m
        assert layout(d) == 2 and run("detect", d)[1].startswith("state: layout-2")
        s1 = snap(d)
        code, out, _ = run("apply", d, "--plan", plan_of(d))
        assert code == 0 and "nothing changed" in out and snap(d) == s1, (code, out)
        code, out, err = run("undo", d)
        assert code == 0 and "layout marker unset" in out, (code, out, err)
        same_files(s0, snap(d))
        assert layout(d) == 0, "layout still set after undo"
        s2 = snap(d)
        code, out, _ = run("undo", d)
        assert code == 0 and "Nothing to undo" in out and snap(d) == s2, out

    def c3():
        d = old("clawyer", **{"firm.config.json": '{"jurisdiction": {}}\n', "case-profile.md": "# Case\n"})
        s = snap(d)
        code, out, _ = run("detect", d)
        assert out.startswith("state: foreign") and "Clawyer" in out, out
        code, _, err = run("plan", d)
        assert code == 3 and err.count("\n") == 1, (code, err)
        forged = Path(tmp) / "forged.json"
        forged.write_text(json.dumps({"format": 1, "workspace": str(d), "upgrade_dir": "sessions/archive/upgrade-"
                                      + today().isoformat(), "moves": [
            dict(info(d, "Checkpoint.md"), dst="sessions/archive/Checkpoint.md")]}), encoding="utf-8")
        assert run("apply", d, "--plan", forged)[0] == 3, "apply ran on a Clawyer workspace"
        assert run("backup", d, "CLAUDE.md")[0] == 3, "backup ran on a Clawyer workspace"
        assert snap(d) == s and not (d / "sessions").exists(), "Clawyer workspace changed"

    def c4():
        ghl = {"coach-profile.md": "# Coach\n", "pipelines.md": "# P\n", "follow-up.md": "# F\n",
               "CLAUDE.md": "# Coach\n## Goals\n", "RULES.md": "# Rules\n",
               "Checkpoint.md": "## 2026-11-01\n- call\n", "handoff.md": "# Handoff\n- [ ] call Ann\n"}
        d = make("ghl", ghl)
        s = snap(d)
        assert run("detect", d)[1].startswith("state: foreign")
        assert run("plan", d)[0] == 3, "GHL workspace planned"
        assert snap(d) == s and not (d / "sessions").exists(), "GHL workspace changed"
        d2 = make("ghl-wsse", dict(ghl, **{"MEMORY.md": "# Memory\n- a\n"}))
        s = snap(d2)
        assert run("plan", d2)[0] == 3 and snap(d2) == s and not (d2 / "sessions").exists(), "GHL+WSSE changed"
        d3 = make("wsse-ghl-like", dict(ghl, **{".claude/workspace.yml": "scaffolded_by: workspace-superengine@0.2.0\n"}))
        assert run("detect", d3)[1].startswith("state: old-layout"), "scaffolded_by did not beat the GHL marks"

    def c5():
        d = old("changed")
        assert run("plan", d)[0] == 0
        with open(d / "Checkpoint.md", "ab") as fh:
            fh.write(b"## 2026-11-03\n- late entry\n")
        s = snap(d)
        code, _, err = run("apply", d, "--plan", plan_of(d))
        assert code == 3 and "changed since the plan" in err and snap(d) == s, (code, err)

    def c6():
        bom = codecs.BOM_UTF8
        d = old("bomcrlf", **{
            "Checkpoint.md": bom + b"## 2026-11-01\r\n- a\r\n## 2026-11-02\r\n- b\r\n",
            "CLAUDE.md": bom + b"# P\r\n## Goals\r\n- x\r\n## Workspace\r\n- y\r\n",
            ".claude/workspace.yml": bom + b"layout: 1\r\nverbosity: standard\r\n"})
        y0 = (d / ".claude" / "workspace.yml").read_bytes()
        assert run("plan", d)[0] == 0
        plan = json.loads(plan_of(d).read_text(encoding="utf-8"))
        assert plan["moves"][0]["entries"] == 4, plan["moves"][0]
        assert run("apply", d, "--plan", plan_of(d))[0] == 0, "CLAUDE.md headings behind a BOM/CRLF not seen"
        y1 = (d / ".claude" / "workspace.yml").read_bytes()
        assert y1 == bom + b"layout: 2\r\nverbosity: standard\r\n", y1
        assert run("undo", d)[0] == 0 and (d / ".claude" / "workspace.yml").read_bytes() == y0, "yml not restored"
        d2 = make("noeol", {"Checkpoint.md": "## a\n", ".claude/workspace.yml": "verbosity: standard"})
        assert run("plan", d2)[0] == 0 and run("apply", d2, "--plan", plan_of(d2))[0] == 0
        assert (d2 / ".claude" / "workspace.yml").read_bytes() == b"verbosity: standard\nlayout: 2\n"
        assert run("undo", d2)[0] == 0
        assert (d2 / ".claude" / "workspace.yml").read_bytes() == b"verbosity: standard", "no-EOL yml not restored"

    def c7():
        d = old("resume")
        s0 = snap(d)
        assert run("plan", d)[0] == 0
        real, calls = g["move"], [0]

        def flaky(src, dst):
            calls[0] += 1
            if calls[0] == 2:
                raise PermissionError(13, "locked by another program")
            real(src, dst)
        g["move"] = flaky
        try:
            e = quiet(cmd_apply, str(d), str(plan_of(d)))
        finally:
            g["move"] = real
        assert isinstance(e, WriteFailed), e
        assert not (d / "Checkpoint.md").exists() and (d / "MEMORY.md").exists() and layout(d) == 0, "not a partial apply"
        code, out, err = run("apply", d, "--plan", plan_of(d))
        assert code == 0 and layout(d) == 2, (code, out, err)
        man = json.loads((plan_of(d).parent / "manifest.json").read_text(encoding="utf-8"))
        dsts = [m["dst"] for r in man["runs"] for m in r["moves"]]
        assert len(dsts) == 7 == len(set(dsts)), "a move was recorded twice: %s" % dsts
        code, out, err = run("undo", d)
        assert code == 0, (code, err)
        same_files(s0, snap(d))

    def c8():
        d = old("redo")
        s0 = snap(d)
        for n in (1, 2):
            code, out, err = run("plan", d)
            assert code == 0, (code, err)
            want = "upgrade-" + today().isoformat() + ("" if n == 1 else "-2")
            assert plan_of(d).parent.name == want, (plan_of(d), want)
            assert run("apply", d, "--plan", plan_of(d))[0] == 0 and layout(d) == 2
            assert run("apply", d, "--plan", plan_of(d))[0] == 0, "re-applied apply failed"
            code, out, err = run("undo", d)
            assert code == 0 and out.count("Reversed: ") == 1, (code, out, err)
            same_files(s0, snap(d))
            assert layout(d) == 0

    def c9():
        d = old("importid")
        iid = "up" + today().strftime("%y%m%d")
        code, out, _ = run("plan", d)
        assert code == 0 and "(id %s)" % iid in out, out
        (d / "sessions" / ("%s-%s.md" % (today().isoformat(), iid))).write_text("---\n---\n", encoding="utf-8")
        s = snap(d)
        code, _, err = run("plan", d)
        assert code == 3 and iid in err and snap(d) == s, (code, err)

    def c10():
        d = old("outside")
        out = Path(tmp) / "plans" / "shown.json"
        code, o, err = run("plan", d, "--out", out)
        assert code == 0 and out.is_file() and not (d / "sessions").exists(), (code, err)
        folder = [l.split(": ", 1)[1] for l in o.splitlines() if l.startswith("Upgrade folder: ")][0]
        code, o, err = run("apply", d, "--plan", out)
        assert code == 0 and (Path(folder) / "manifest.json").is_file(), (code, o, err)
        assert run("undo", d)[0] == 0

    def c11():
        d = old("backup", **{"CLAUDE.md": "# P\n## Goals\n- g\n\n## Notes\n- @GOALS.md\n"})
        s0 = snap(d)
        assert run("plan", d)[0] == 0
        assert run("backup", d, "../escape.md")[0] == 2 and run("backup", d, "sessions/archive/x.md")[0] == 2
        code, out, err = run("backup", d, "CLAUDE.md", ".claude/workspace.yml", ".claude/rules/overrides.md")
        assert code == 0, (code, err)
        # The skill's edits before apply: fold ARCHITECTURE.md in, add overrides.md, set goals in workspace.yml.
        (d / "CLAUDE.md").write_bytes(b"# P\n## Goals\n- g\n\n## Workspace\n- vps\n")
        (d / ".claude" / "rules").mkdir(parents=True)
        (d / ".claude" / "rules" / "overrides.md").write_bytes(b"# Rules\n")
        with open(d / ".claude" / "workspace.yml", "ab") as fh:
            fh.write(b"goals:\n  status: set\n")
        assert run("backup", d, "CLAUDE.md")[0] == 0
        bp = plan_of(d).parent / "before" / "CLAUDE.md"
        assert bp.read_bytes() == s0["CLAUDE.md"], "a second backup overwrote the first"
        assert run("apply", d, "--plan", plan_of(d))[0] == 0
        (d / "Checkpoint.md").write_bytes(b"## recreated by an old closeout\n")
        (d / "MEMORY.md").write_bytes(b"# recreated\n")
        code, out, _ = run("detect", d)
        assert "retired: Checkpoint.md is back" in out and "retired: MEMORY.md is back" in out, out
        s = snap(d)
        code, _, err = run("undo", d)
        assert code == 3 and "Checkpoint.md" in err and "MEMORY.md" in err and snap(d) == s, (code, err)
        side = Path(tmp) / "recreated"
        side.mkdir()
        for n in ("Checkpoint.md", "MEMORY.md"):
            os.replace(str(d / n), str(side / n))
        code, out, err = run("undo", d)
        assert code == 0 and "restored 2 backed-up files" in out, (code, out, err)
        same_files(s0, snap(d))
        assert not (d / ".claude" / "rules" / "overrides.md").exists(), "a file the skill created stayed"
        au = plan_of(d).parent / "after-undo"
        assert (au / "CLAUDE.md").read_bytes().endswith(b"## Workspace\n- vps\n"), "edited copy not kept"
        assert (au / ".claude" / "rules" / "overrides.md").is_file(), "created file not kept in after-undo/"

    def c12():
        d = old("mismatch")
        s0 = snap(d)
        assert run("plan", d)[0] == 0
        real = g["info"]
        g["info"] = lambda ws, rel: dict(real(ws, rel), bytes=-1)
        try:
            e = quiet(cmd_apply, str(d), str(plan_of(d)))
        finally:
            g["info"] = real
        assert isinstance(e, WriteFailed) and "do not add up" in str(e), e
        code, out, err = run("undo", d)
        assert code == 0, (code, err)
        same_files(s0, snap(d))

    def c13():
        d = old("dated", **{"sessions/archive/Checkpoint.md": "# an older archived copy\n"})
        assert run("plan", d)[0] == 0
        dsts = [m["dst"] for m in json.loads(plan_of(d).read_text(encoding="utf-8"))["moves"]]
        assert "sessions/archive/Checkpoint-%s.md" % today().isoformat() in dsts, dsts
        y0 = (d / ".claude" / "workspace.yml").read_bytes()
        assert run("apply", d, "--plan", plan_of(d))[0] == 0
        with open(d / ".claude" / "workspace.yml", "ab") as fh:
            fh.write(b"linear:\n  status: configured\n")
        code, out, _ = run("undo", d)
        assert code == 0 and "only its layout line" in out, out
        assert (d / ".claude" / "workspace.yml").read_bytes() == y0 + b"linear:\n  status: configured\n"

    def c14():
        d = make("noyml", {"Checkpoint.md": "## a\n", "handoff.md": "# Handoff\n- [ ] x\n"})
        assert run("plan", d)[0] == 0 and run("apply", d, "--plan", plan_of(d))[0] == 0 and layout(d) == 2
        assert run("undo", d)[0] == 0
        assert not (d / ".claude" / "workspace.yml").exists(), "created workspace.yml left in place"
        assert (plan_of(d).parent / "workspace.yml.created-by-upgrade").is_file(), "created yml not kept"
        tpl = Path(me).parent.parent / "skills" / "workspace-super-setup" / "templates" / "workspace.yml"
        d2 = make("template", {".claude/workspace.yml": tpl.read_bytes()})
        code, out, _ = run("detect", d2)
        assert out.startswith("state: layout-2") and "retired:" not in out, out

    try:
        case(1, "detect: empty folder, a plain handoff.md alone, a code repo = never set up; plan exits 2", c1)
        case(2, "old WSSE: plan; '## Workspace State Files' is not the heading (exit 5); apply (counts, hashes), "
                "layout 2, second apply no change, undo byte-identical", c2)
        case(3, "Clawyer workspace refused (plan, a forged apply, backup) and untouched", c3)
        case(4, "GHL workspace refused and untouched, also with WSSE files; scaffolded_by beats the GHL marks", c4)
        case(5, "a file changed after the plan: apply refuses (3) and changes nothing", c5)
        case(6, "BOM and CRLF inputs: headings, entry counts, workspace.yml edit and undo", c6)
        case(7, "an interrupted apply resumes, records each move once, and undo restores everything", c7)
        case(8, "undo after a re-applied apply, twice in one day (a new -2 folder)", c8)
        case(9, "today's import id taken: plan refuses (3) and changes nothing", c9)
        case(10, "plan --out writes nothing in the workspace; apply accepts it and uses the printed folder", c10)
        case(11, "backup never overwrites; a retired file recreated after apply makes undo refuse with the list; "
                 "undo restores backups and keeps current copies in after-undo/", c11)
        case(12, "moved files that do not add up: apply exits 4 and undo restores", c12)
        case(13, "a taken destination gets the dated name; undo after workspace.yml was edited", c13)
        case(14, "undo when the upgrade created workspace.yml; the real template detects as layout-2", c14)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("%d/%d passed" % (sum(results), len(results)))
    return 0 if all(results) else 1


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="Move an old workspace-superengine workspace to layout 2, and back.")
    ap.add_argument("--selftest", action="store_true", help="run the built-in tests and exit")
    sub = ap.add_subparsers(dest="cmd")
    for name in ("detect", "plan", "backup", "apply", "undo"):
        p = sub.add_parser(name)
        p.add_argument("workspace")
        if name == "plan":
            p.add_argument("--out", help="write the plan here instead of the upgrade folder")
        if name == "backup":
            p.add_argument("files", nargs="+", help="files (relative to the workspace) the skill is about to edit")
        if name == "apply":
            p.add_argument("--plan", required=True, help="the plan file written by plan")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.cmd:
        return fail(2, "Give a command: detect, plan, backup, apply or undo, and the workspace folder.")
    try:
        if a.cmd == "detect":
            return cmd_detect(a.workspace)
        if a.cmd == "plan":
            return cmd_plan(a.workspace, a.out)
        if a.cmd == "backup":
            return cmd_backup(a.workspace, a.files)
        if a.cmd == "apply":
            return cmd_apply(a.workspace, a.plan)
        return cmd_undo(a.workspace)
    except Refused as e:
        return fail(3, str(e))
    except BadInput as e:
        return fail(2, str(e))
    except WriteFailed as e:
        return fail(4, str(e))
    except SectionMissing as e:
        return fail(5, str(e))
    except Exception as e:  # one line, never a traceback
        return fail(1, "upgrade_layout.py stopped on an unexpected error: %s: %s" % (type(e).__name__, e))


if __name__ == "__main__":
    sys.exit(main())
