#!/usr/bin/env python3
"""upgrade_layout.py - move an old workspace-superengine workspace to layout 2, and back.

Usage:
    python upgrade_layout.py detect <workspace>
    python upgrade_layout.py check <workspace> [--from <folder>]
    python upgrade_layout.py plan <workspace> [--out <file>]
    python upgrade_layout.py run <workspace> --from <folder> [--keep-names] [--dropped-shown]
    python upgrade_layout.py backup <workspace> <file> [<file> ...]
    python upgrade_layout.py apply <workspace> --plan <file>
    python upgrade_layout.py undo <workspace> [--only <upgrade folder>]
    python upgrade_layout.py --selftest

The layout-2 rules are docs/session-summary-format.md. This script does the file part of
/super-setup's upgrade; the skill does the rest (folding GOALS.md and
ARCHITECTURE.md into CLAUDE.md, the import summary, editing instructions).

- detect: never-set-up, old-layout, foreign (a Clawyer or GoHighLevel coach workspace:
  off-limits) or layout-2. Old-layout needs a workspace-superengine marker (workspace.yml
  settings or `scaffolded_by`/`set_up_by`, or MEMORY.md's bucket headings), or 2+ retired
  files including Checkpoint.md or a handoff.md without markers. At layout 2 it lists any
  retired file that is back at the root (`retired:` lines). Read-only.
- check: what else could write the old files again: other sessions open in this folder, older
  installed versions, copies of skills and rules that name the old files; and this workspace's own
  instruction lines that name them. Read-only; the plugin folders get CHECK_SECONDS at most.
  With --from: whether the drafts in that folder are ready for run, and every line they leave out
  of the files they replace. Read-only too. It answers only for the folder this session is in.
- plan: picks the upgrade folder (`sessions/archive/upgrade-<local date>[-N]`, a new N once
  a folder holds an applied or undone upgrade) and the import summary id (`up<YYMMDD>`),
  and writes the plan (moves with bytes, entry counts and sha256) to that folder's
  plan.json, or to --out: a file called plan.json outside the workspace, which may replace an
  earlier plan and nothing else (super-setup's header allows this form without a question). It
  prints both paths.
- run: the whole upgrade after the owner's one yes, in one command, so Claude Code asks them once
  and not fifteen times (counted 12.31.26). <folder> holds plan.json (from plan --out), files/ (each
  drafted file whole, at its workspace path, the import summary included; `dot-claude` stands for
  `.claude`, because Claude Code asks about every file under a folder of that name, in a temp folder
  too), import-drafts/ and, when old to-dos go, close.txt (one old to-do per line, its words as in the
  old handoff.md). It plans again and compares, and checks the workspace as it will be: a missing
  section, a goals setting that doesn't match or an old file name left in an instruction file refuses
  (2) with the list, before anything is changed (--keep-names: the owner keeps those names). A line that a draft leaves out refuses as well, unless
  --dropped-shown says the owner saw it. Files are compared by content with what the plan saw. Then it
  backs up, writes, applies and builds the handoff, with a line in progress.md after each. Anything that fails before the handoff: it undoes this upgrade, no earlier one, and says so.
  Last it checks the result: all clean is `checks: passed` and `verified` in progress.md.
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
  listing every file, when a retired file was created again after the upgrade. --only: just that
  upgrade (one that stopped part way), not a finished one before it. Adds `undone` to progress.md.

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


def has_section(ws, name, drafts=None):
    """CLAUDE.md has the heading; a drafted CLAUDE.md counts in place of the one on disk."""
    rx = re.compile(r"^##[ \t]+%s[ \t]*$" % name, re.I | re.M)  # exact: "## Workspace State Files" is not it
    for rel in ("CLAUDE.md", ".claude/CLAUDE.md"):
        draft = (drafts or {}).get(rel)
        text = plain(draft) if draft is not None else bh.read_text(ws / rel) if (ws / rel).is_file() else ""
        if rx.search(text):
            return True
    return False


def plain(data):
    return data.decode("utf-8-sig", "replace").replace("\r\n", "\n").replace("\r", "\n")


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


def upgrade_dir(ws, fresh=False):
    """Today's upgrade folder: the first `upgrade-<date>[-N]` not yet used by an applied or
    undone upgrade (a folder holding only a plan or backups is reused). `fresh`, for a new plan: also not
    one where an earlier attempt left anything, so a copy it half made is never taken for an original."""
    arch, base, n = ws / "sessions" / "archive", "upgrade-" + today().isoformat(), 1
    while True:
        d = arch / (base if n == 1 else "%s-%d" % (base, n))
        mp = d / "manifest.json"
        if fresh and any((d / x).exists() for x in ("manifest.json", "before", "progress.md")):
            n += 1
            continue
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
    updir = upgrade_dir(ws, fresh=True)
    iid = "up" + today().strftime("%y%m%d")
    taken = [q.relative_to(ws).as_posix() for p in (ws / "sessions", ws / "sessions" / "archive") if p.is_dir()
             for q in p.iterdir() if q.is_file() and re.match(r"^\d{4}-\d{2}-\d{2}-%s\.md$" % iid, q.name)]
    if taken:
        raise Refused("An upgrade import summary with today's id %s already exists (%s); a second one would hide "
                      "its open items. Undo the earlier upgrade first. Nothing was changed." % (iid, taken[0]))
    plan = {"format": 1, "workspace": str(ws), "made": datetime.datetime.now(datetime.timezone.utc)
            .strftime("%Y-%m-%dT%H:%M:%SZ"), "state": d["state"], "layout": {"from": d["layout"], "to": 2},
            "upgrade_dir": updir.relative_to(ws).as_posix(), "import_id": iid,
            "files": {p.relative_to(ws).as_posix(): sha(p) for p in instruction_files(ws)[0] + [ws / ".claude" / "workspace.yml"] if p.is_file()},
            "import_file": "sessions/%s-%s.md" % (today().isoformat(), iid), "moves": moves,
            "totals": {"files": len(moves), "bytes": sum(m["bytes"] for m in moves),
                       "entries": sum(m["entries"] for m in moves)}}
    pf = Path(os.path.abspath(out)) if out is not None else updir / "plan.json"
    if out is not None:
        far = Path(os.path.realpath(pf))
        if not out or pf.name != "plan.json" or far.is_relative_to(os.path.realpath(ws)) or "sessions/archive" in far.as_posix().lower():
            raise BadInput("--out must be a file called plan.json outside the workspace. Nothing was changed.")
        if not pf.parent.parent.is_dir():
            raise BadInput("The folder %s doesn't exist. Nothing was changed." % pf.parent.parent)
        if pf.exists() and not is_plan(pf, ws):
            raise BadInput("%s is there already and is not a plan for this workspace, so it was left alone. Give another --out." % pf)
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


def is_plan(p, ws):
    try:
        d = json.loads(bh.read_text(p))
        return p.is_file() and d.get("format") == 1 and os.path.realpath(d.get("workspace")) == os.path.realpath(ws) and {"made", "upgrade_dir", "import_id", "moves"} <= set(d)
    except (OSError, ValueError, AttributeError, TypeError):
        return False


RX_OLD = re.compile(r"(?<![\w-])(?:Checkpoint|MEMORY|GOALS|ARCHITECTURE|PLANNING|STATUS|findings)\.md(?!\w)", re.I)
RX_FINE = re.compile(r"(?:sessions/archive|references)/[^\s`)\"']*")  # the archived copy, or a skill's own page of that name
OWN_RULE = ".claude/rules/workspace-superengine.md"  # the plugin's own file; the start hook keeps it current
SKIP_DIRS = {"node_modules", ".git", ".trash", "__pycache__"}
MOST_HITS = 40
CHECK_SECONDS = 10


def walk(root, until):
    """os.walk without links or SKIP_DIRS. After `until` it yields None and stops: the search was cut short."""
    for dp, dirs, files in os.walk(str(root)):
        if time.time() > until:
            yield None
            return
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS and not is_link(os.path.join(dp, d)))
        yield Path(dp), dirs, files


def is_link(p):
    """A symlink or a Windows junction. OneDrive's own folder marks are neither."""
    try:
        return os.path.islink(p) or getattr(os.lstat(p), "st_reparse_tag", 0) == 0xA0000003
    except OSError:
        return True


def old_lines(text, rel=""):
    """(number, line) for each line that sends Claude to an old file. RX_FINE paths are right, and a line about
    ~/.claude/projects/ is Claude Code's own memory. In a settings file only the hooks count: a saved permission such as
    `Bash(wc -c Checkpoint.md)` does nothing by itself, and it is the person's."""
    if re.search(r"(?:^|/)settings[^/]*\.json$", rel):
        try:
            hooks = json.dumps(json.loads(text).get("hooks") or {}, indent=1, ensure_ascii=False)
        except (ValueError, AttributeError):
            return []
        return [("hooks", line) for _, line in old_lines(hooks)]
    return [(n, " ".join(line.split())[:120]) for n, line in enumerate(text.split("\n"), 1)
            if RX_OLD.search(RX_FINE.sub("", line)) and "projects/" not in line]


def old_names(files):
    out = []
    for f in files:
        with contextlib.suppress(OSError):
            out += ["%s:%s: %s" % (f.as_posix(), n, line) for n, line in old_lines(bh.read_text(f), f.as_posix())]
    return out


def old_names_in(f):
    """One line for a file outside the workspace, or None: its path, how many lines name an old file, and the first."""
    got = old_names([f])
    return "%s (%d line%s; %s)" % (f.as_posix(), len(got), "" if len(got) == 1 else "s", got[0][len(f.as_posix()) + 1:]) if got else None


def instruction_files(ws):
    """The workspace's files that tell Claude what to do (upgrade.md, "Instruction files"), and whether the search was cut short."""
    own, out, got = ws / ".claude", [], ()
    for got in walk(ws, time.time() + CHECK_SECONDS):
        if got is None:
            break
        dp, dirs, files = got
        if dp != ws and ((dp / ".claude" / "workspace.yml").is_file() or {"checkpoint.md", "handoff.md"} & {f.lower() for f in files}):
            dirs[:] = []                           # a workspace of its own inside this one
            continue
        out += [dp / f for f in files if f.lower() in ("claude.md", "claude.local.md")]
        dirs[:] = [d for d in dirs if dp / d != own and not (d == "archive" and dp.name == "sessions")]
    out += [p for p in (ws / "RULES.md", own / "CLAUDE.md") if p.is_file()]
    out += [p for pat in ("rules/*.md", "commands/**/*.md", "agents/**/*.md", "skills/**/SKILL.md", "settings*.json") for p in sorted(own.glob(pat))]
    return [p for p in out if p.is_file() and p != ws / OWN_RULE], got is None


def cmd_ready(path, src):
    """check --from: would run take these drafts? Every reason it would not, and every line they leave out."""
    ws = workspace(path)
    check_foreign(detect(ws))
    _, _, bad, dropped = ready(ws, Path(os.path.abspath(src)))
    for x in bad:
        print("not ready: " + x)
    for x in dropped:
        print("left out: " + x)
    print("drafts: %s; %d lines left out" % ("not ready" if bad else "ready", len(dropped)))
    return 0


def cmd_check(path):
    ws, home = workspace(path), Path(os.path.expanduser("~")) / ".claude"
    inv = Path(__file__).resolve().parent.parent / "skills" / "session-cold-takeover" / "scripts" / "inventory.py"
    ask = subprocess.Popen([sys.executable, str(inv), "--self", os.environ.get("CLAUDE_CODE_SESSION_ID") or "", "--under", str(ws)],
                           stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL)  # it runs while the files are read
    until = time.time() + CHECK_SECONDS
    roots = [home / "plugins" / d for d in ("cache", "synced", "marketplaces")]
    ours = {pj for root in roots for pat in ("*/", "*/*/") for pj in root.glob(pat + "workspace-superengine*/.claude-plugin/plugin.json")}
    ours |= {pj for root in roots for pj in root.glob("*/workspace-superengine*/*/.claude-plugin/plugin.json")}
    older = []
    for pj in sorted(ours):
        try:
            if (pj.parent.parent / ".orphaned_at").exists():  # Claude Code keeps a replaced version for a while; nothing uses it
                continue
            v = str(json.loads(bh.read_text(pj)).get("version"))
            if ".trash" not in pj.parts and tuple(int(x) for x in v.split(".")[:2]) < (0, 17):
                older.append(v)
                print("older version: %s (%s)" % (pj.parent.parent.as_posix(), v))
        except (OSError, ValueError, AttributeError):
            continue
    found, short = instruction_files(ws)
    mine = old_names(found)
    for h in mine[:MOST_HITS]:
        print("this workspace names an old file: " + (h[len(ws.as_posix()) + 1:] if h.startswith(ws.as_posix() + "/") else h))
    files = [home / "CLAUDE.md"] + sorted((home / "rules").glob("*.md")) + sorted((home / "skills").glob("*/SKILL.md"))
    hits, cut = [], False
    for f in files:
        cut = cut or time.time() > until
        hits += filter(None, [None if cut else old_names_in(f)])
    for root in roots[:2]:                         # a marketplace clone is only a catalog: what is installed is in the other two
        for got in walk(root, until):
            if got is None:
                cut = True
                break
            dp, dirs, names = got
            if ".orphaned_at" in names:
                dirs[:] = []
            elif "SKILL.md" in names:
                hits += filter(None, [old_names_in(dp / "SKILL.md")])
                dirs[:] = []
            elif ".claude-plugin" in dirs and dp / ".claude-plugin" / "plugin.json" in ours:
                dirs[:] = []                       # another copy of this plugin: its version is what counts
    for h in hits[:MOST_HITS]:
        print("names an old file: " + h)
    print("%d lines in this workspace and %d files outside it name an old file%s; %d older versions"
          % (len(mine), len(hits), " (the first %d of each are shown)" % MOST_HITS if max(len(mine), len(hits)) > MOST_HITS else "", len(older)))
    try:
        said = [x for x in ask.communicate(timeout=max(1, until + 15 - time.time()))[0].decode("utf-8", "replace").splitlines() if x.strip()]
        said = said if ask.returncode == 0 else []
    except subprocess.TimeoutExpired:
        ask.kill()
        said = []
    print("open sessions: " + (said[0] if said else "can't tell; ask the owner to close any other session open in this folder"))
    for x in said[1:12]:
        print("  " + x)
    for on, what in ((short, "this workspace is"), (cut, "the plugin folders are")):
        if on:
            print("note: %s large, so that search was cut short after %d seconds" % (what, CHECK_SECONDS))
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


def cmd_backup(path, files, updir=None):
    ws = workspace(path)
    check_foreign(detect(ws))
    rels = []
    for f in files:
        r = inside(ws, f)
        if r is None or (ws / r).is_dir():
            raise BadInput("Cannot back up %s: give files inside the workspace, outside sessions/archive/. "
                           "Nothing was changed." % f)
        rels.append(r)
    updir = updir or upgrade_dir(ws)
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
                if dst.exists():  # not in the record: a stopped run left it, maybe half written. Never trust it, never delete it
                    move(dst, aside(dst.with_name(dst.name + ".unfinished")))
                if src.is_file():
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    part = aside(dst.with_name(dst.name + ".part"))
                    shutil.copy2(str(src), str(part))
                    if sha(part) != sha(src):
                        raise OSError("the copy of %s differs from the original" % r)
                    move(part, dst)
                    man["backups"].append({"path": r, "existed": True, "sha256": sha(dst)})
                    made += 1
                else:
                    man["backups"].append({"path": r, "existed": False})
                    made += 1
                have.add(r.lower())
                write_manifest(mp, man)  # after each file: a stop leaves a true record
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


RX_DRAFT = re.compile(r"(?:.+/)?CLAUDE(?:\.local)?\.md|RULES\.md|\.claude/(?:rules|commands|agents|skills)/.+\.md|\.claude/settings[^/]*\.json|\.claude/workspace\.yml")


def drafts_in(ws, src, plan):
    """files/ as {workspace path: bytes}: the import summary and instruction files, nothing else, each a whole text file."""
    root, out = src / "files", {}
    for p in sorted(root.rglob("*")) if root.is_dir() else []:
        if not p.is_file():
            continue
        rel = re.sub(r"^dot-claude/", ".claude/", p.relative_to(root).as_posix())
        if rel in out:
            raise BadInput("files/ holds %s twice. Nothing was changed." % rel)
        real = inside(ws, rel)
        if RX_DRAFT.fullmatch(rel) and (real or "").lower() != rel.lower():
            raise BadInput("%s in the workspace is a link to another file or folder, so the upgrade can't replace it: leave it out of files/ and "
                           "tell the owner what to change there. Nothing was changed." % rel)
        if rel != plan["import_file"] and not (RX_DRAFT.fullmatch(rel) and rel != OWN_RULE) or p.is_symlink() or not real:
            raise BadInput("files/%s can't be part of an upgrade. Nothing was changed." % rel)
        data = p.read_bytes()
        try:
            text = data.decode("utf-8-sig")
            if rel.endswith(".json"):
                json.loads(text)
        except ValueError:
            raise BadInput("files/%s is not %s. Nothing was changed." % (rel, "valid JSON" if rel.endswith(".json") else "plain text"))
        now = bh.read_text(ws / rel) if (ws / rel).is_file() else ""      # a {{NAME}} of the person's own may stay
        if not text.strip() or set(RX_HOLE.findall(text)) - set(RX_HOLE.findall(now)):
            raise BadInput("files/%s is empty or still has a {{...}} to fill in. Nothing was changed." % rel)
        out[rel] = data
    if plan["import_file"] not in out:
        raise BadInput("files/%s, the import summary, is missing. Nothing was changed." % plan["import_file"])
    return out


RX_HOLE = re.compile(r"\{\{[A-Z0-9_]+\}\}")


def close_old(ws, plan, texts):
    """One `closes:` line in the import summary for each old to-do that only pointed at an old file; how many were found."""
    want, ids = {" ".join(t.split()).casefold() for t in texts if t.strip()}, []

    def wanted(text):
        t = " ".join(text.split()).casefold()
        return t in want or any(t.startswith(w + "; ") for w in want)     # the import joins indented lines on with "; "
    for s in bh.collect(ws / "sessions"):
        for ln in s["sections"].get("open items", []):
            it = bh.parse_item(ln)
            if it and s["fm"].get("written_by") == "import" and wanted(it[3]) and it[0] not in ids:
                ids.append(it[0])
    if ids:
        p = ws / plan["import_file"]
        t = p.read_text(encoding="utf-8").replace("\r\n", "\n")
        add = "".join("- closes: %s: the old file is archived; its content now lives in CLAUDE.md or the session records\n" % i for i in ids)
        head, sep, rest = t.partition("## Open items\n")
        rest = re.sub(r"\A\s*- none[ \t]*(?:\n|\Z)", "", rest)
        bh.write_atomic(p, (head + (sep or "\n## Open items\n") + add + rest).encode("utf-8"))
        closed = {i for s in bh.collect(ws / "sessions") for ln in s["sections"].get("open items", []) for i in bh.parse_closes(ln)}
        ids = [i for i in ids if i in closed]
    return len(ids)


def left_out(ws, files):
    """Each line of a file in the workspace that its draft doesn't have, so nothing of the person's goes unseen. A line that
    names an old file is meant to change, and is listed only when nothing like it is left. workspace.yml by its settings
    (`goals:` and `layout:` are the upgrade's own), a settings file by its settings and hook commands."""
    def keys(text):
        """{`top.key: value`}, whether it stands in a block or in `{...}`; a list item is `top.key - item`."""
        out, top, sub = set(), "", ""
        for line in text.split("\n"):
            line = re.sub(r"(?:^|\s)#.*$", "", line).rstrip()
            m = re.match(r"([A-Za-z_][\w-]*):(.*)$", line)
            n = re.match(r"\s+([A-Za-z_][\w-]*):(.*)$", line)
            if m:
                top, sub, rest = m.group(1), "", m.group(2).strip()
                if rest.startswith("{"):
                    out |= {"%s.%s: %s" % (top, k, v.strip(" '\"")) for k, v in re.findall(r"([A-Za-z_][\w-]*):([^,}]*)", rest)}
                else:
                    out.add("%s: %s" % (top, rest.strip("'\"")))
            elif n and top:
                sub = "." + n.group(1)
                out.add("%s%s: %s" % (top, sub, n.group(2).strip(" '\"")))
            elif line.strip():
                out.add("%s%s %s" % (top, sub, line.strip()))
        return {x for x in out if not re.match(r"(?:goals|layout)\b", x)}

    def commands(x):
        """Every hook command in a settings file."""
        if isinstance(x, dict):
            return [v for k, v in x.items() if k in ("command", "prompt", "url") and isinstance(v, str)] + [c for v in x.values() for c in commands(v)]
        return [c for v in x for c in commands(v)] if isinstance(x, list) else []

    def gone(line, new):
        """A line with an old file name that was dropped whole: hardly any of its other words are left together."""
        words = lambda t: set(re.findall(r"\w{3,}", RX_OLD.sub("", t).lower()))  # noqa: E731
        w = words(line)
        return len(w) > 2 and not any(len(w & words(x)) >= 0.6 * len(w) for x in new)
    out = []
    for rel, data in files.items():
        if not (ws / rel).is_file():
            continue
        now, new = bh.read_text(ws / rel), plain(data)
        if rel.endswith("workspace.yml"):
            out += ["%s: the setting %s" % (rel, k) for k in sorted(keys(now) - keys(new))]
        elif rel.endswith(".json"):
            try:
                a, b = json.loads(now), json.loads(new)
                out += ["%s: the setting %s" % (rel, k) for k in a if k != "hooks" and a[k] != b.get(k)]
                left = commands(b.get("hooks"))
                out += ["%s: the hook %s" % (rel, c[:120]) for c in commands(a.get("hooks"))
                        if c not in left and (not RX_OLD.search(c) or gone(c, left))]
            except (ValueError, AttributeError, TypeError):
                out.append("%s: it can't be read as settings now" % rel)
        else:
            have, old = {" ".join(x.split()) for x in new.split("\n")}, {n for n, _ in old_lines(now)}
            out += ["%s:%d: %s" % (rel, n, " ".join(x.split())[:120]) for n, x in enumerate(now.split("\n"), 1)
                    if x.strip() and " ".join(x.split()) not in have and (n not in old or gone(x, have))]
    return out


def problems(ws, drafts=None, keep_names=False):
    """What an upgraded workspace lacks, in words; empty when all is well. With `drafts`: as it will be once they are written."""
    def text_of(rel):
        return plain(drafts[rel]) if rel in (drafts or {}) else bh.read_text(ws / rel) if (ws / rel).is_file() else ""
    out = ["%s is missing" % r for r in ("CLAUDE.md", ".claude/rules/overrides.md") if not text_of(r)]
    out += ["CLAUDE.md has no ## %s heading" % s for s in ("Goals", "Workspace") if not has_section(ws, s, drafts)]
    with tempfile.TemporaryDirectory(prefix="wsse-yml-") as t:
        (Path(t) / ".claude").mkdir()
        (Path(t) / ".claude" / "workspace.yml").write_text(text_of(".claude/workspace.yml"), encoding="utf-8")
        goals = bh.read_yml(Path(t))[1].get("goals", {})
    state, text = goals.get("status", ""), "\n".join(map(text_of, ("CLAUDE.md", ".claude/CLAUDE.md")))
    m = re.search(r"(?ims)^##[ \t]+Goals[ \t]*$(.*?)(?=^#{1,2}[ \t]|\Z)", text)
    lines = [x for x in (m.group(1) if m else "").split("\n") if x.strip()]
    parked = any("Goals parked" in x for x in lines)
    if not (state == "declined" or (state == "set" and lines and not parked)
            or (state == "deferred" and parked and re.match(r"\d{4}-\d{2}-\d{2}$", goals.get("deferred_on", "")))):
        out.append("the goals setting in workspace.yml (%s) and the ## Goals section don't match; under `goals:`, `status:` and "
                   "`deferred_on:` each need a line of their own" % (state or "none found"))
    if drafts is None and bh.START not in text_of("handoff.md"):
        out.append("handoff.md was not built")
    if keep_names:
        return out
    files, cut = instruction_files(ws)
    if cut and drafts is None:
        out.append("this workspace is large: not every instruction file was searched for old file names")
    rels = {f.relative_to(ws).as_posix() for f in files} | {r for r in drafts or {} if not r.startswith("sessions/")}
    return out + ["an old file name is left in %s:%s: %s" % (r, n, x) for r in sorted(rels) for n, x in old_lines(text_of(r), r)]


def last_line(d):
    """Where an attempt got to: the last line of its progress.md, or ''."""
    try:
        return (bh.read_text(d / "progress.md").split("\n")[:-1] or [""])[-1].strip()
    except OSError:
        return ""


def ready(ws, src, keep_names=False):
    """(plan, drafts, what is still wrong, lines left out). Refuses when the workspace is not as the plan saw it. Writes nothing in it."""
    plan = load_plan(src / "plan.json", ws)
    if not isinstance(plan.get("files"), dict):
        raise BadInput("The plan file %s is from an older version; run plan again. Nothing was changed." % (src / "plan.json"))
    arch = Path(os.path.realpath(ws / "sessions" / "archive"))
    if not arch.is_relative_to(os.path.realpath(ws)):
        raise BadInput("sessions/archive/ is a link to a folder outside the workspace, so nothing can be saved there safely. Nothing was changed.")
    for d in (ws / "sessions" / "archive").glob("upgrade-*"):
        if re.match(r"backed up|import written|edits made|applied", last_line(d)) and not read_manifest(d / "manifest.json", ws)["undone"]:
            raise Refused("An earlier update stopped part way (%s). Finish it or undo it first. Nothing was changed." % d.name)
    with tempfile.TemporaryDirectory(prefix="wsse-replan-") as t:       # nothing in the workspace is written by this
        with contextlib.redirect_stdout(io.StringIO()):
            cmd_plan(ws, os.path.join(t, "plan.json"))
        again = Path(t) / "plan.json"
        new = json.loads(bh.read_text(again)) if again.is_file() else {}
    if all(new.get(k) == plan.get(k) for k in ("moves", "import_file")) and new.get("upgrade_dir") != plan["upgrade_dir"]:
        raise Refused("This plan was used already by a try that was put back. Run plan again; the drafts can stay. Nothing was changed.")
    if any(new.get(k) != plan.get(k) for k in ("moves", "import_file")):
        raise Refused("The workspace changed since the plan was made; make a new plan and show it again. Nothing was changed.")
    files = drafts_in(ws, src, plan)
    seen = {k.lower(): v for k, v in plan["files"].items()}
    late = [r for r in files if (ws / r).is_file() and seen.get(r.lower()) != sha(ws / r)]
    if late:
        raise Refused("%s changed since the plan was made, so the draft may be out of date. Nothing was changed." % ", ".join(late))
    return plan, files, problems(ws, files, keep_names), left_out(ws, files)


def cmd_run(path, src, keep_names=False, dropped_shown=False):
    ws, src = workspace(path), Path(os.path.abspath(src))
    check_foreign(detect(ws))
    plan, files, bad, dropped = ready(ws, src, keep_names)
    if bad:
        raise BadInput("The drafts aren't ready, so nothing was changed: %s." % "; ".join(bad))
    if dropped and not dropped_shown:
        raise BadInput("The drafts leave out %d lines the owner may not have seen, so nothing was changed. Put them back, or show them and add "
                       "--dropped-shown: %s." % (len(dropped), "; ".join(dropped[:20])))
    updir = ws / plan["upgrade_dir"]

    def progress(line):
        with open(updir / "progress.md", "a", encoding="utf-8", newline="\n") as fh:
            fh.write(line + "\n")
    order = [plan["import_file"]] + [r for r in files if r != plan["import_file"]]
    try:
        updir.mkdir(parents=True, exist_ok=True)
        write_manifest(updir / "manifest.json", read_manifest(updir / "manifest.json", ws))  # first: undo finds an attempt by it
        progress("started")
        cmd_backup(ws, order + [r for r in ("handoff.md", ".claude/workspace.yml", "sessions/lasting.md") if r not in files], updir)
        shutil.copy2(str(src / "plan.json"), str(updir / "plan.json"))
        if (src / "close.txt").is_file():  # kept for upgrade-undo.md "Finish"
            shutil.copy2(str(src / "close.txt"), str(updir / "close.txt"))
        if (src / "import-drafts").is_dir():
            shutil.copytree(str(src / "import-drafts"), str(updir / "import-drafts"), dirs_exist_ok=True)
        progress("backed up")
        for r in order:
            (ws / r).parent.mkdir(parents=True, exist_ok=True)
            bh.write_atomic(ws / r, files[r])
            if r == plan["import_file"]:
                progress("import written: " + r)
        progress("edits made")
        cmd_apply(ws, updir / "plan.json")
        progress("applied")
    except Exception as e:  # whatever it was, nothing may stay half done
        with contextlib.redirect_stdout(io.StringIO()):
            try:
                cmd_undo(ws, updir)
                note_undone(updir)
            except Exception as u:
                raise WriteFailed("The upgrade stopped (%s) and couldn't be put back by itself (%s). Run undo." % (e, u))
        raise WriteFailed("The upgrade couldn't finish (%s), so everything was put back." % e)
    print("Files written: %s" % ", ".join(order))
    try:
        bh.build(ws, True)
        texts = bh.read_text(src / "close.txt").split("\n") if (src / "close.txt").is_file() else []
        if any(t.strip() for t in texts):
            n = close_old(ws, plan, texts)
            print("old to-dos closed: %d of %d" % (n, sum(1 for t in texts if t.strip())))
            if n:
                with contextlib.redirect_stdout(io.StringIO()):
                    bh.build(ws, True)
        progress("handoff built")
    except Exception as e:
        print("note: everything is upgraded, but handoff.md could not be built: %s" % e)
        return 0
    try:
        bad = problems(ws, keep_names=keep_names)
    except OSError as e:
        bad = ["not everything could be checked (%s)" % e]
    if not bad:
        progress("verified")
    print("checks: passed" if not bad else "checks failed:\n" + "\n".join("- " + x for x in bad))
    return 0


def note_undone(d):
    """`undone` as the last line of the attempt's progress.md, when it has one."""
    p = d / "progress.md"
    with contextlib.suppress(OSError):
        if p.is_file() and not bh.read_text(p).endswith("undone\n"):
            with open(p, "a", encoding="utf-8", newline="\n") as fh:
                fh.write("undone\n")


def aside(base):
    p, n = base, 1
    while p.exists():
        n += 1
        p = base.with_name("%s-%d" % (base.name, n))
    return p


def cmd_undo(path, only=None):
    """`only`: just this upgrade folder (run puts back its own failed attempt, never an earlier, finished upgrade)."""
    ws = workspace(path)
    sess = ws / "sessions"
    if only is not None:
        only = sess / "archive" / Path(only).name
        if not (RX_UPDIR.match(only.name) and only.is_dir()):
            raise BadInput("No upgrade folder %s in sessions/archive/. Nothing was changed." % only.name)
    dirs = sorted((p for p in (sess / "archive").glob("upgrade-*") if (p / "manifest.json").is_file() and only in (None, p)),
                  key=updir_key, reverse=True)
    mans = [(d, read_manifest(d / "manifest.json", ws)) for d in dirs]
    for d, m in mans:
        if m["undone"]:
            note_undone(d)                         # it was stopped between the two records
    mans = [(d, m) for d, m in mans if not m["undone"]]
    if not mans:
        print("Nothing to undo: no upgrade recorded in sessions/archive/upgrade-*/.")
        return 0
    idle = {d for d, _ in mans if last_line(d) == "started"}  # stopped while backing up: no file was changed, so none is put back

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
            for b in man["backups"] if d not in idle else ():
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
                for b in man["backups"] if d not in idle else ():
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
        note_undone(d)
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
    os.environ["APPDATA"] = os.environ["LOCALAPPDATA"] = os.path.join(tmp, "none")
    os.environ.pop("CLAUDE_DESKTOP_DATA", None)
    me = os.path.abspath(__file__)
    g = globals()
    results = []

    def run(*args):
        r = subprocess.run([sys.executable, me] + [str(a) for a in args], capture_output=True,
                           encoding="utf-8", errors="replace", timeout=120, cwd=str(args[1]) if args[0] == "check" else None)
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
        out = Path(tmp) / "plans" / "plan.json"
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
        tpl = Path(me).parent.parent / "skills" / "super-setup" / "templates" / "workspace.yml"
        d2 = make("template", {".claude/workspace.yml": tpl.read_bytes()})
        code, out, _ = run("detect", d2)
        assert out.startswith("state: layout-2") and "retired:" not in out, out

    def c15():
        h = "home/.claude/"
        for rel, text in ((h + "plugins/cache/m/workspace-superengine/0.16.4/.claude-plugin/plugin.json", '{"version": "0.16.4"}'),
                          (h + "plugins/cache/m/workspace-superengine/0.16.4/skills/old/SKILL.md", "write Checkpoint.md\n"),
                          (h + "plugins/cache/m/workspace-superengine/0.16.1/.claude-plugin/plugin.json", '{"version": "0.16.1"}'),
                          (h + "plugins/cache/m/workspace-superengine/0.16.1/.orphaned_at", "1"), (h + "plugins/cache/m/other/0.9.0/.orphaned_at", "1"),
                          (h + "plugins/cache/m/other/0.9.0/skills/a/SKILL.md", "Checkpoint.md\n"),
                          (h + "plugins/cache/m/workspace-superengine/0.17.0/.claude-plugin/plugin.json", '{"version": "0.17.0"}'),
                          (h + "plugins/marketplaces/m/plugins/workspace-superengine/.claude-plugin/plugin.json", '{"version": "0.15.0"}'),
                          (h + "plugins/cache/m/other/1.0.0/skills/a/SKILL.md", "read it\nappend to Checkpoint.md\nand GOALS.md\n"),
                          (h + "plugins/cache/m/other/1.0.0/node_modules/x/SKILL.md", "Checkpoint.md\n"),
                          (h + "skills/mine/SKILL.md", "update tasks/STATUS.md\n"), (h + "skills/fine/SKILL.md", "see references/planning.md\n"),
                          (h + "CLAUDE.md", "~/.claude/projects/x/memory/MEMORY.md is fine\n"), (h + "rules/r.md", "read ARCHITECTURE.md\n")):
            (Path(tmp) / rel).parent.mkdir(parents=True, exist_ok=True)
            (Path(tmp) / rel).write_text(text, encoding="utf-8")
        d = old("check", **{"CLAUDE.md": "# P\n- log in Checkpoint.md\n- old map: sessions/archive/ARCHITECTURE.md\n", "app/CLAUDE.md": "- see GOALS.md\n",
                            "sessions/archive/app/CLAUDE.md": "- GOALS.md\n", OWN_RULE: "has `Checkpoint.md`\n", ".claude/skills/s/SKILL.md": "PLANNING.md\n"})
        for rel, text in (("clients/pat/.claude/workspace.yml", "layout: 1\n"), ("clients/pat/CLAUDE.md", "- Checkpoint.md\n"),
                          ("clients/kim/CLAUDE.md", "- Checkpoint.md\n"), ("clients/kim/Checkpoint.md", "# x\n")):     # other workspaces inside
            (d / rel).parent.mkdir(parents=True, exist_ok=True)
            (d / rel).write_text(text, encoding="utf-8")
        s, hs, t0 = snap(d), snap(Path(tmp) / "home"), time.time()
        r = subprocess.run([sys.executable, me, "check", str(d)], capture_output=True, cwd=tmp + "/home")
        assert r.returncode == 3 and not r.stdout, "check answered for a folder this session is not in"
        code, out, err = run("check", d)
        assert code == 0 and time.time() - t0 < 20, (code, err, time.time() - t0)
        assert snap(d) == s and snap(Path(tmp) / "home") == hs, "check changed something"
        got = [l.split(": ", 1)[1] for l in out.splitlines() if l.startswith("this workspace names")]
        assert got == ["CLAUDE.md:2: - log in Checkpoint.md", "app/CLAUDE.md:1: - see GOALS.md", ".claude/skills/s/SKILL.md:1: PLANNING.md"], got
        away = [l for l in out.splitlines() if l.startswith("names an old file: ")]
        assert len(away) == 3 and "rules/r.md (1 line; 1: read ARCHITECTURE.md)" in out and "mine/SKILL.md (1 line" in out, away
        assert "a/SKILL.md (2 lines; 2: append to Checkpoint.md)" in out, away
        assert sorted(l[-7:] for l in out.splitlines() if l.startswith("older version: ")) == ["0.15.0)", "0.16.4)"], out
        assert "3 lines in this workspace and 3 files outside it name an old file; 2 older versions" in out, out
        assert "open sessions: can't tell" in out, "no session store, yet it claimed to know: " + out
        g["CHECK_SECONDS"], was = -1, CHECK_SECONDS
        buf = io.StringIO()
        try:
            with contextlib.redirect_stdout(buf):
                cmd_check(d)
        finally:
            g["CHECK_SECONDS"] = was
        assert buf.getvalue().count("was cut short") == 2, buf.getvalue()

    def c16():
        d = old("out")
        away = Path(tmp) / "out-plans"
        away.mkdir()
        mine = away / "plan.json"
        for text in ("my own notes\n", '{"format": 1, "runs": []}\n', "[1]\n"):
            mine.write_text(text, encoding="utf-8")
            code, _, err = run("plan", d, "--out", mine)
            assert code == 2 and "left alone" in err and mine.read_text(encoding="utf-8") == text, (text, code, err)
        os.replace(str(mine), str(away / "kept.json"))
        s = snap(d)
        other = json.dumps({"format": 1, "workspace": str(away), "made": "", "upgrade_dir": "", "import_id": "", "moves": []})
        mine.write_text(other, encoding="utf-8")
        assert run("plan", d, "--out", mine)[0] == 2 and mine.read_text(encoding="utf-8") == other, "another workspace's plan was replaced"
        os.replace(str(mine), str(away / "other.json"))
        assert run("plan", d, "--out", mine, "--out", "")[0] == 2 and snap(d) == s, "an empty --out wrote in the workspace"
        assert run("plan", d, "--out", away / "a" / "b" / "plan.json")[0] == 2 and not (away / "a").exists(), "made folders"
        for bad in (away / "sessions" / "archive" / "upgrade-2026-01-01" / "plan.json", away / "settings.json", d / "plan.json", d / "sessions" / "plan.json", away / ".." / "out" / "plan.json"):
            code, _, err = run("plan", d, "--out", bad)
            assert code == 2 and "outside the workspace" in err and not bad.exists() and snap(d) == s, (bad, code, err)
        assert run("plan", d, "--out", mine)[0] == 0 and run("plan", d, "--out", mine)[0] == 0 and snap(d) == s, "its own plan was not refreshed"

    def drafted(name, **files):
        """An old workspace with a plan and drafts beside it, as upgrade.md makes them: (workspace, the drafts' folder, plan)."""
        d = old(name, **{"CLAUDE.md": "# Bakery\n\nSee GOALS.md.\n", "RULES.md": "# Rules\n- grams, see PLANNING.md\n",
                         "handoff.md": "# Handoff\n\n## P0\n- [ ] Order the flour\n\n## P1\n- [ ] edit GOALS.md\n- [ ] Add a row to PLANNING.md\n  for each project\n\nKeep this line.\n"})
        src = Path(tmp) / (name + "-drafts")
        assert run("plan", d, "--out", src / "plan.json")[0] == 0
        plan = json.loads((src / "plan.json").read_text(encoding="utf-8"))
        want = {plan["import_file"]: "---\nformat: 1\nsession_id: %s\ntop_session_id: %s\ntitle: \"Upgrade import\"\nstatus: closed\nupdated: 2026-12-31T00:00:00Z\n"
                "transcript: none\nwritten_by: import\n---\n## Decisions\n- Rye is 2.10 [lasting]\n## Findings\n- none\n## Open items\n- none\n" % ((plan["import_id"],) * 2),
                "CLAUDE.md": "# Bakery\n\n## Goals\n- Bake good bread\n\n## Workspace\n- a VPS\n", ".claude/rules/overrides.md": "# Rules\n- a\n",
                "RULES.md": "# Rules\n- grams\n", ".claude/workspace.yml": "verbosity: standard\nscaffolded_by: workspace-superengine@0.2.0\ngoals:\n  status: set\n  deferred_on: \"\"\n"}
        want.update(files)
        for rel, text in want.items():
            if text is not None:
                p = src / "files" / rel.replace(".claude/", "dot-claude/")
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(text.encode("utf-8"))
        (src / "import-drafts").mkdir()
        (src / "import-drafts" / "MEMORY.md").write_text("kept: Rye is 2.10\n", encoding="utf-8")
        return d, src, plan

    def c17():
        d, src, plan = drafted("run")
        (src / "close.txt").write_text("edit goals.md\nAdd a  row to PLANNING.md\nnever there\n", encoding="utf-8")
        (d / ".claude" / "commands").mkdir()
        (d / ".claude" / "commands" / "letter.md").write_text("Dear {{CLIENT_NAME}}\n", encoding="utf-8")       # the person's own blank stays
        (src / "files" / "dot-claude" / "commands").mkdir()
        (src / "files" / "dot-claude" / "commands" / "letter.md").write_text("Dear {{CLIENT_NAME}}\nBest\n", encoding="utf-8")
        (d / ".claude" / "settings.local.json").write_text('{"permissions": {"allow": ["Bash(wc -c Checkpoint.md)"]}}\n', encoding="utf-8")
        assert run("plan", d, "--out", src / "plan.json")[0] == 0
        s0 = snap(d)
        code, out, err = run("check", d, "--from", src)
        assert code == 0 and "drafts: ready; 0 lines left out" in out and snap(d) == s0, (code, out, err)
        code, out, err = run("run", d, "--from", src)
        assert code == 0 and "old to-dos closed: 2 of 3" in out and out.rstrip().endswith("checks: passed"), (code, out, err)
        for m in plan["moves"]:
            assert not (d / m["src"]).exists() and (d / m["dst"]).read_bytes() == s0[m["src"]], m
        assert layout(d) == 2 and (d / "CLAUDE.md").read_bytes() == (src / "files" / "CLAUDE.md").read_bytes()
        hand = (d / "handoff.md").read_text(encoding="utf-8")
        assert "Order the flour" in hand and "edit GOALS.md" not in hand and "Add a row" not in hand and "Keep this line." in hand, hand
        assert "Rye is 2.10" in (d / "sessions" / "lasting.md").read_text(encoding="utf-8")
        up = d / plan["upgrade_dir"]
        assert (up / "progress.md").read_text(encoding="utf-8").split("\n") == [
            "started", "backed up", "import written: " + plan["import_file"], "edits made", "applied", "handoff built", "verified", ""], "progress lines"
        assert (up / "import-drafts" / "MEMORY.md").is_file() and (up / "before" / "handoff.md").read_bytes() == s0["handoff.md"]
        s = snap(d)
        code, _, err = run("run", d, "--from", src)
        assert code in (2, 3) and snap(d) == s, "a second run changed something: %s" % err
        code, out, err = run("undo", d)
        assert code == 0, err
        assert (up / "progress.md").read_text(encoding="utf-8").endswith("verified\nundone\n"), "undo did not say so"
        after = snap(d)
        assert all(after.get(k) == v for k, v in s0.items()), [k for k, v in s0.items() if after.get(k) != v]
        extra = {k for k in after if k not in s0 and not k.startswith("sessions/archive/")}
        assert all(re.match(r"sessions/\d{4}-\d{2}-\d{2}-import00\.md$", k) for k in extra), extra  # upgrade-undo.md step 2 moves it

    def c18():
        def refused(name, change, code, say, **files):
            d, src, plan = drafted("no-" + name, **files)
            change(d, src, plan)
            s = snap(d)
            c, out, err = run("run", d, "--from", src)
            assert c == code and say in err and err.count("\n") == 1 and snap(d) == s, (name, c, out, err)
        nothing = lambda d, src, plan: None  # noqa: E731
        refused("moved", lambda d, src, plan: (d / "Checkpoint.md").write_text("new\n", encoding="utf-8"), 3, "changed since the plan")

        def later(d, src, plan):
            (d / "CLAUDE.md").write_text("# Bakery\nedited meanwhile\n", encoding="utf-8")
            os.utime(str(d / "CLAUDE.md"), (1, 1))      # a synced copy can carry an older time
        refused("edited", later, 3, "CLAUDE.md changed since the plan")
        refused("noimport", nothing, 2, "the import summary, is missing", **{"sessions/%s-up%s.md" % (today().isoformat(), today().strftime("%y%m%d")): None})
        for n, rel in enumerate(("notes.txt", "handoff.md", "Checkpoint.md", "sessions/2026-01-01-aaaaaaaa.md", ".git/hooks/pre-commit.md", OWN_RULE, ".claude/rules/run.sh")):
            refused("path%d" % n, nothing, 2, "can't be part of an upgrade", **{rel: "x\n"})
        refused("hole", nothing, 2, "to fill in", **{".claude/rules/overrides.md": "# {{WORKSPACE_NAME}}\n"})
        refused("json", nothing, 2, "not valid JSON", **{".claude/settings.json": "{oops\n"})
        refused("heading", nothing, 2, "no ## Workspace heading", **{"CLAUDE.md": "# Bakery\n\n## Goals\n- x\n"})
        refused("rules", nothing, 2, "overrides.md is missing", **{".claude/rules/overrides.md": None})
        refused("goals", nothing, 2, "goals setting", **{".claude/workspace.yml": "verbosity: standard\ngoals: {status: set, deferred_on: \"\"}\n"})
        refused("parked", nothing, 2, "goals setting", **{"CLAUDE.md": "# B\n## Goals\n- _Goals parked at setup_\n## Workspace\n- x\n"})
        refused("oldname", nothing, 2, "old file name is left in RULES.md:2: - see PLANNING.md", **{"RULES.md": "# Rules\n- see PLANNING.md\n"})
        def extra(d, src, plan):
            (d / "RULES.md").write_text("# Rules\n- grams, see PLANNING.md\n- never on Mondays\n", encoding="utf-8")
            (d / ".claude" / "workspace.yml").write_text("verbosity: standard\nscaffolded_by: workspace-superengine@0.2.0\nprivacy: {feed_fewzhun: false}\nlinear:\n  team: X  # y\n", encoding="utf-8")
            (d / "CLAUDE.md").write_text("# Bakery\n\nSee GOALS.md.\n- Never email a client before nine, and log it in Checkpoint.md\n", encoding="utf-8")
            (d / ".claude" / "settings.json").write_text(json.dumps({"model": "x", "hooks": {"Stop": [{"hooks": [{"command": "beep"}, {"command": "tail Checkpoint.md"}]}]}}), encoding="utf-8")
            (src / "files" / "dot-claude" / "settings.json").write_text('{"model": "x"}\n', encoding="utf-8")
            (src / "files" / "dot-claude" / "workspace.yml").write_text("verbosity: beginner\nscaffolded_by: workspace-superengine@0.2.0\ngoals:\n  status: set\nprivacy:\n  feed_fewzhun: true\n", encoding="utf-8")
            assert run("plan", d, "--out", src / "plan.json")[0] == 0
            code, out, err = run("check", d, "--from", src)
            assert code == 0 and "drafts: ready; 7 lines left out" in out and "left out: RULES.md:3: - never on Mondays" in out, (code, out, err)
            assert all("the setting " + k in out for k in ("privacy.feed_fewzhun: false", "linear.team: X", "verbosity: standard")), out
            assert "CLAUDE.md:4: - Never email" in out and "the hook beep" in out and "tail Checkpoint" not in out, out
        refused("dropped", extra, 2, "- never on Mondays")

        def stopped(d, src, plan):
            (d / "sessions" / "archive" / "upgrade-2026-01-01").mkdir(parents=True)
            (d / "sessions" / "archive" / "upgrade-2026-01-01" / "progress.md").write_text("started\nbacked up\n", encoding="utf-8")
        refused("stopped", stopped, 3, "stopped part way (upgrade-2026-01-01)")
        refused("hook", nothing, 2, "settings.json:hooks:", **{".claude/settings.json": '{"hooks": {"Stop": [{"command": "tail Checkpoint.md"}]}}\n'})
        refused("undrafted", nothing, 2, "old file name is left in RULES.md:2", **{"RULES.md": None})

        def twice(d, src, plan):
            (src / "files" / ".claude" / "rules").mkdir(parents=True)
            (src / "files" / ".claude" / "rules" / "overrides.md").write_text("# other\n", encoding="utf-8")
        refused("twice", twice, 2, "twice")
        refused("noplan", lambda d, src, plan: os.replace(str(src / "plan.json"), str(src / "x.json")), 2, "run plan again")
        d, src, plan = drafted("no-outside")
        try:  # a link that leads out of the workspace; Windows may not allow making one
            (d / ".claude" / "rules").symlink_to(src / "import-drafts", target_is_directory=True)
        except OSError:
            return
        code, _, err = run("run", d, "--from", src)
        assert code == 2 and "is a link" in err and sorted(p.name for p in (src / "import-drafts").iterdir()) == ["MEMORY.md"], (code, err)

    def c19():
        d, src, plan = drafted("half")
        early = d / "sessions" / "archive" / "upgrade-2026-01-01"     # an earlier, finished upgrade
        (early / "before").mkdir(parents=True)
        (early / "before" / "notes.md").write_text("long ago\n", encoding="utf-8")
        (d / "notes.md").write_text("now\n", encoding="utf-8")
        write_manifest(early / "manifest.json", dict(read_manifest(early / "none", d), backups=[
            {"path": "notes.md", "existed": True, "sha256": sha(early / "before" / "notes.md")}]))
        s0 = snap(d)

        class Broken:  # the plan's own copy into the upgrade folder fails
            copytree = staticmethod(shutil.copytree)

            @staticmethod
            def copy2(a, b, real=shutil.copy2):
                if a.endswith("plan.json"):
                    raise PermissionError(13, "locked by another program")
                return real(a, b)

        def failing(real, nth, calls):
            def flaky(*a, **k):
                calls.append(1)
                if len(calls) == nth:
                    raise PermissionError(13, "locked by another program")
                return real(*a, **k)
            return flaky
        class Full:  # the disk fills up half way through the first real backup copy
            copytree, n = staticmethod(shutil.copytree), []

            @staticmethod
            def copy2(a, b, real=shutil.copy2):
                if a.endswith("CLAUDE.md"):
                    Path(b).write_bytes(Path(a).read_bytes()[:5])
                    raise OSError(28, "no space left")
                return real(a, b)
        for name, stand_in in (("shutil", Full), ("move", failing(move, 8, [])), ("cmd_apply", failing(cmd_apply, 1, [])), ("shutil", Broken)):
            real, g[name] = g[name], stand_in
            try:
                e = quiet(cmd_run, str(d), str(src))
            finally:
                g[name] = real
            assert isinstance(e, WriteFailed) and "everything was put back" in str(e), (name, e)
            now = snap(d)
            assert all(now.get(k) == v for k, v in s0.items()), (name, [k for k, v in s0.items() if now.get(k) != v])
            extra = {k for k in now if k not in s0}
            assert all(k.startswith("sessions/archive/upgrade-" + today().isoformat()) for k in extra), (name, extra)
            last = max((d / "sessions" / "archive").glob("upgrade-*/progress.md"), key=lambda p: updir_key(p.parent))
            assert last.read_text(encoding="utf-8").endswith("undone\n"), name
            assert run("plan", d, "--out", src / "plan.json")[0] == 0, "no new plan after a stop"
        code, out, err = run("run", d, "--from", src)
        assert code == 0 and "checks: passed" in out, (code, out, err)
        assert b"# Bakery\n\nSee GOALS.md.\n" == (d / json.loads((src / "plan.json").read_text(encoding="utf-8"))["upgrade_dir"] / "before" / "CLAUDE.md").read_bytes(), "a half copy was kept as the original"
        assert run("undo", d, "--only", "sessions/archive/nothing")[0] == 2 and run("undo", d, "--only", d)[0] == 2
        code, out, err = run("undo", d, "--only", json.loads((src / "plan.json").read_text(encoding="utf-8"))["upgrade_dir"])
        now = snap(d)
        assert code == 0 and out.count("Reversed: ") == 1 and all(now.get(k) == v for k, v in s0.items()), (code, out, err)

    def c21():
        """Stopped dead at every point: undo gives back what was there, also what the person wrote since a stop during the backup."""
        seen = set()
        for nth in range(1, 60):
            d, src, plan = drafted("dead%d" % nth)
            s0, calls = snap(d), []

            class Dead(BaseException):
                pass

            def die(real):
                def f(*a, **k):
                    calls.append(1)
                    if len(calls) == nth:
                        raise Dead()
                    return real(*a, **k)
                return f
            was = (g["move"], bh.write_atomic)
            g["move"], bh.write_atomic = die(move), die(bh.write_atomic)
            stopped = False
            try:
                with contextlib.redirect_stdout(io.StringIO()):
                    cmd_run(d, src)
            except Dead:
                stopped = True
            finally:
                g["move"], bh.write_atomic = was
            if not stopped:
                assert nth > 15, nth
                break
            at = last_line(d / plan["upgrade_dir"])
            seen.add(at.split(":")[0])
            if at == "started":
                (d / "CLAUDE.md").write_text("written since\n", encoding="utf-8")
                s0["CLAUDE.md"] = b"written since\n" if os.linesep == "\n" else (d / "CLAUDE.md").read_bytes()
            for lock in (d / "sessions").glob(".build_handoff.lock"):
                os.replace(str(lock), str(Path(tmp) / ("lock%d" % nth)))
            assert quiet(cmd_undo, str(d)) is None, (nth, at)
            assert last_line(d / plan["upgrade_dir"]) in ("undone", ""), (nth, at, "undo did not close the attempt")
            now = snap(d)
            assert all(now.get(k) == v for k, v in s0.items()), (nth, at, [k for k, v in s0.items() if now.get(k) != v])
        assert {"started", "backed up", "import written", "edits made", "applied"} <= seen, seen

    def c20():
        d, src, plan = drafted("keepnames", **{"RULES.md": "# Rules\n- see PLANNING.md\n"})
        code, out, err = run("run", d, "--from", src, "--keep-names")
        assert code == 0 and "checks: passed" in out and "PLANNING.md" in (d / "RULES.md").read_text(encoding="utf-8"), (code, out, err)
        d, src, plan = drafted("leftover")
        real, buf = g["problems"], io.StringIO()
        g["problems"] = lambda ws, drafts=None, keep_names=False: [] if drafts else ["something is off"]
        try:
            with contextlib.redirect_stdout(buf):
                assert cmd_run(d, src) == 0
        finally:
            g["problems"] = real
        assert "checks failed:\n- something is off" in buf.getvalue(), buf.getvalue()
        assert (d / plan["upgrade_dir"] / "progress.md").read_text(encoding="utf-8").endswith("handoff built\n"), "called verified"
        assert problems(d) == [] and problems(d, {"CLAUDE.md": b"# x\n"}), problems(d)
        d, src, plan = drafted("badmarks")
        (d / "handoff.md").write_text("%s\nhalf\n" % bh.END, encoding="utf-8")
        code, out, err = run("run", d, "--from", src)
        assert code == 0 and "note: everything is upgraded, but handoff.md could not be built" in out, (code, out, err)
        assert (d / plan["upgrade_dir"] / "progress.md").read_text(encoding="utf-8").endswith("applied\n") and layout(d) == 2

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
        case(15, "check: versions, old names here and outside, nothing written, cut short in time", c15)
        case(16, "plan --out: only a plan.json outside the workspace, never over a file that is not a plan", c16)
        case(17, "run: the whole upgrade, old to-dos closed, progress lines, checks; then undo", c17)
        case(18, "run refuses, and nothing changed: changed files, paths that don't belong, holes, drafts that aren't ready", c18)
        case(19, "run stopped half way: back byte for byte, an earlier upgrade untouched, and it can run again", c19)
        case(20, "run says what is still wrong, and does not call it verified", c20)
        case(21, "run stopped dead at every write and move: undo gives everything back", c21)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("%d/%d passed" % (sum(results), len(results)))
    return 0 if all(results) else 1


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="Move an old workspace-superengine workspace to layout 2, and back.")
    ap.add_argument("--selftest", action="store_true", help="run the built-in tests and exit")
    sub = ap.add_subparsers(dest="cmd")
    for name in ("detect", "check", "plan", "backup", "apply", "run", "undo"):
        p = sub.add_parser(name)
        p.add_argument("workspace")
        if name == "plan":
            p.add_argument("--out", help="write the plan here instead of the upgrade folder")
        if name == "backup":
            p.add_argument("files", nargs="+", help="files (relative to the workspace) the skill is about to edit")
        if name == "undo":
            p.add_argument("--only", help="undo just this upgrade folder")
        if name == "apply":
            p.add_argument("--plan", required=True, help="the plan file written by plan")
        if name == "check":
            p.add_argument("--from", dest="src", help="check the drafts in this folder instead")
        if name == "run":
            p.add_argument("--dropped-shown", action="store_true", help="the owner saw the lines the drafts leave out")
            p.add_argument("--from", dest="src", required=True, help="the folder with plan.json, files/ and import-drafts/")
            p.add_argument("--keep-names", action="store_true", help="the owner keeps old file names that are left in instruction files")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.cmd:
        return fail(2, "Give a command: detect, check, plan, run, backup, apply or undo, and the workspace folder.")
    try:
        if a.cmd == "detect":
            return cmd_detect(a.workspace)
        if a.cmd == "check":
            if not bh.own_folder(a.workspace):
                raise Refused("check only answers for the folder this session is open in.")
            return cmd_ready(a.workspace, a.src) if a.src is not None else cmd_check(a.workspace)
        if a.cmd == "plan":
            return cmd_plan(a.workspace, a.out)
        if a.cmd == "run":
            return cmd_run(a.workspace, a.src, a.keep_names, a.dropped_shown)
        if a.cmd == "backup":
            return cmd_backup(a.workspace, a.files)
        if a.cmd == "apply":
            return cmd_apply(a.workspace, a.plan)
        return cmd_undo(a.workspace, a.only)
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
