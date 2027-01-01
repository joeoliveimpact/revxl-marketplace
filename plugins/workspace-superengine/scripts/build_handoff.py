#!/usr/bin/env python3
"""build_handoff.py - build handoff.md and sessions/lasting.md from the session summaries.

Usage:
    python build_handoff.py <workspace> [--require-layout [--asked]]
    python build_handoff.py --selftest

The contract (file names, sections, open-item ids, the marker rule) is
docs/session-summary-format.md. In short: every `<YYYY-MM-DD>-<id8>.md` in sessions/ and
sessions/archive/ is read,
open items are all items minus any id named by a `- closes:` line, and the result is
written between the handoff markers. Text outside the markers is kept byte-for-byte. A
handoff.md with neither marker is imported first, never overwritten.

The skills' headers let `... --require-layout` run without a question. So without --asked it only
touches what this plugin made, at layout 2: the folder this session is in, no other plugin's workspace, and a handoff.md and lasting.md
it wrote itself; anything else is refused (3). --asked, only as the last word, means the person was asked: all of that is
then allowed.

Exit 0 ok; 2 bad input (missing workspace, or layout below 2 with --require-layout);
3 refused by the marker rule; 4 could not write (handoff.md, lasting.md or the import
unwritable, or the lock not taken within 60 s). Non-zero exits print one plain-English
line on stderr.
Stdlib only, Python 3.9+.
"""

import argparse
import contextlib
import datetime
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path

START = "<!-- wsse:handoff:start -->"
END = "<!-- wsse:handoff:end -->"
LOCK_STALE = 30  # seconds; a lock older than this is a crashed run and is removed
LOCK_WAIT = 60  # seconds; give up (exit 4) rather than wait forever on an unwritable folder
LASTING_MARK = "<!-- wsse:lasting:generated -->"
RX_FILE = re.compile(r"^(\d{4}-\d{2}-\d{2})-([A-Za-z0-9]{8})\.md$")
# A top-level list line (`-`, `*`, `+` or numbered), any checkbox; group 1 = the rest.
RX_LIST = re.compile(r"^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$")
RX_ANY_LIST = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+")
RX_PRI = re.compile(r"^[\[(]\s*(p[0-2])\s*[\])]\s*:?\s*", re.I)  # (P0) or [p0], any case
RX_ID = re.compile(r"^[*_`]*(OI-[A-Za-z0-9]{8}-(\d+))\b[*_`]*\s*:?\s*")  # bold or backticked too
RX_ANY_ID = re.compile(r"OI-[A-Za-z0-9]{8}-\d+")
RX_CLOSES = re.compile(r"^closes:\s*((?:[*_`]*OI-[A-Za-z0-9]{8}-\d+\b[*_`]*[\s,;]*(?:and\s+)?)+)", re.I)
RX_KEEPS = re.compile(RX_CLOSES.pattern.replace("closes", "keeps"), re.I)  # offered to the task app, and staying here
RX_LASTING = re.compile(r"\[lasting\]", re.I)
RX_SUGGESTED = re.compile(r"\s*\(suggested\)[\s.!]*$", re.I)  # offered as a suggestion (docs, "Suggestions"); never shown
RX_TAGS = re.compile(r"\s*\[(?:lasting|rule)\]\s*", re.I)
SECTIONS = ("Decisions", "Findings", "Fixes", "Troubleshooting", "Changes", "Tools used", "Open items")
KNOWN = {s.lower() for s in SECTIONS}


def parse_item(line):
    """An open-item line -> (id, n, priority, text), else None. Accepts the priority before or
    after the id, `(P0)` or `[p0]`, and a bold or backticked id."""
    m = RX_LIST.match(line)
    if not m:
        return None
    rest, pri = m.group(1), None
    p = RX_PRI.match(rest)
    if p:
        pri, rest = p.group(1).upper(), rest[p.end():]
    i = RX_ID.match(rest)
    if not i:
        return None
    rest = rest[i.end():]
    if pri is None:
        p = RX_PRI.match(rest)
        if p:
            pri, rest = p.group(1).upper(), rest[p.end():]
    return i.group(1), int(i.group(2)), pri or "P2", rest.strip()


def parse_closes(line, rx=RX_CLOSES):
    """Ids closed by a `closes:` list line (any checkbox, one or several ids), else []. With RX_KEEPS, the ids a
    `keeps:` line names."""
    m = RX_LIST.match(line)
    c = rx.match(m.group(1)) if m else None
    return RX_ANY_ID.findall(c.group(1)) if c else []


# Tracker blocks in workspace.yml. `tracker:` (with `name:`) is the generic one; the rest are
# names a workspace may already use.
TRACKERS = {"tracker": "Tracker", "linear": "Linear", "jira": "Jira", "asana": "Asana",
            "trello": "Trello", "clickup": "ClickUp", "github_issues": "GitHub Issues",
            "todoist": "Todoist"}
ON = {"on", "true", "yes"}  # YAML spellings of `tracking: on`
STALE_DAYS = 30  # open longer than this: listed once in the Stale group at the bottom


class Refused(Exception):  # exit 3
    pass


class BadInput(Exception):  # exit 2
    pass


class WriteFailed(Exception):  # exit 4
    pass


def norm_fact(t):
    """One spelling for a lasting fact, so a retract matches however it was copied: drops a
    leading bullet, a 'Decision:'/'Finding:' label, a trailing '([name](path))' link, the
    [lasting]/[rule] tags, case and extra spacing."""
    t = re.sub(r"^\s*[-*]\s+", "", t)
    t = re.sub(r"\s*\(\[[^\]]*\]\([^)]*\)\)\s*$", "", t)
    t = RX_TAGS.sub(" ", RX_SUGGESTED.sub("", t))
    t = re.sub(r"^\s*(?:decision|finding):\s*", "", t, flags=re.I)
    return " ".join(t.split()).casefold()


def today():
    return datetime.datetime.now(datetime.timezone.utc).date()


def scalar(v):
    """One YAML scalar: quoted text, or bare text up to a ' #' comment."""
    v = v.strip()
    m = re.match(r"'((?:[^']|'')*)'", v)
    if m:
        return m.group(1).replace("''", "'")
    m = re.match(r'"((?:[^"\\]|\\.)*)"', v)
    if m:
        return re.sub(r'\\(["\\])', r"\1", m.group(1))
    if v[:1] in ("'", '"'):
        end = v.find(v[0], 1)
        return v[1:end] if end > 0 else v[1:]
    i = v.find(" #")
    return (v[:i] if i >= 0 else ("" if v.startswith("#") else v)).strip()


def read_text(path):
    # utf-8-sig: a leading BOM (Notepad, PowerShell 5.1) would otherwise hide the first key or the frontmatter.
    return path.read_bytes().decode("utf-8-sig", "replace").replace("\r\n", "\n").replace("\r", "\n")


def read_yml(ws):
    """Top-level keys and their direct children. Enough for layout and tracker; not a YAML parser."""
    top, kids, cur = {}, {}, None
    p = ws / ".claude" / "workspace.yml"
    if not p.is_file():
        return top, kids
    for line in read_text(p).split("\n"):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        m = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", line)
        if m:
            cur = m.group(1)
            top[cur], kids[cur] = scalar(m.group(2)), {}
            continue
        m = re.match(r"^\s{1,4}([A-Za-z_][\w-]*):\s*(.*)$", line)
        if m and cur:
            kids[cur].setdefault(m.group(1), scalar(m.group(2)))
    return top, kids


def layout_of(top):
    try:
        return int(top.get("layout") or 0)
    except ValueError:
        return 0


def app_in_use(kids):
    """The one task app this workspace picked: (name, its block), the first that is on; None when the session notes hold
    the tasks. hooks/mod/logic.ts trackerOf is the same."""
    for key, label in TRACKERS.items():
        k = kids.get(key, {})
        if k.get("status", "").lower() == "configured" or k.get("tracking", "").lower() in ON:
            return (key == "tracker" and k.get("name")) or label, k
    return None


def tracker_line(top, kids):
    """One definition of "tracker on", shared with closeout and start: the block has
    `status: configured` or `tracking: on`."""
    out = []
    for key, label in TRACKERS.items():
        sub = kids.get(key, {})
        if not (sub.get("status", "").lower() == "configured" or sub.get("tracking", "").lower() in ON):
            continue
        name = sub.get("name") if key == "tracker" and sub.get("name") else label
        bits = ["%s %s" % (k, sub[k]) for k in ("team", "project") if sub.get(k)]
        out.append(name + (" (%s)" % ", ".join(bits) if bits else ""))
    if not out:
        return None
    return "Tracker: %s. This workspace's tasks are kept there; the items above are only in the session notes." % "; ".join(out)


def parse_summary(path, rel):
    m = RX_FILE.match(path.name)
    text = read_text(path)
    fm, body = {}, text
    if text.startswith("---\n"):
        end = text.find("\n---", 3)
        if end != -1:
            for line in text[4:end].split("\n"):
                kv = re.match(r"^([A-Za-z_]+):\s*(.*)$", line)
                if kv:
                    fm[kv.group(1)] = scalar(kv.group(2))
            body = text[end + 4:]
    # Sections keep their raw lines (indented ones too, so an unreadable OI- line can be named).
    # Any heading level and a suffix are tolerated: `### Open items`, `## Open items (2)`. A
    # deeper heading that is not a section name stays inside the current section.
    sections, cur = {}, None
    for line in body.split("\n"):
        h = re.match(r"^(#{1,6})\s+(.+?)\s*#*\s*$", line)
        if h:
            name = re.sub(r"\s*\(.*?\)\s*$", "", h.group(2)).strip(" :*_`").lower()
            if name in KNOWN or len(h.group(1)) <= 2:
                cur = name
                sections.setdefault(cur, [])
        elif cur is not None and line.strip():
            sections[cur].append(line.rstrip())
    sid = fm.get("session_id", "")
    return {"name": path.name, "rel": rel, "date": m.group(1), "id8": m.group(2), "fm": fm,
            "sections": sections, "top": bool(sid) and sid == fm.get("top_session_id"),
            "sort": (fm.get("updated") or m.group(1), m.group(1), path.name)}


def collect(sess):
    """Every <date>-<id8>.md in sessions/ and sessions/archive/ (summaries read, never
    written there), newest `updated` first. A name in both folders counts once, from
    sessions/. The name pattern skips kickoff-*, legacy session-summary-*, *-imported-*
    copies and lasting.md on its own. Every summary is read whatever its `format:` (that field
    is for Fewzhun's harvest)."""
    out = {}
    for d, prefix in ((sess / "archive", "archive/"), (sess, "")):
        if d.is_dir():
            for p in d.iterdir():
                if p.is_file() and RX_FILE.match(p.name):
                    out[p.name] = parse_summary(p, prefix + p.name)
    return sorted(out.values(), key=lambda s: s["sort"], reverse=True)


def ws_key(ws):
    """Same key scheme as hooks/process-ledger.pl workspace_slug(): basename (sanitised,
    40 chars) + first 8 hex of md5 over the slash path, lowercased on Windows."""
    w = str(ws).replace("\\", "/").rstrip("/")
    key = w.lower() if os.name == "nt" else w
    name = re.sub(r"[^A-Za-z0-9._-]", "_", w.rsplit("/", 1)[-1])[:40] or "workspace"
    return name + "-" + hashlib.md5(key.encode("utf-8")).hexdigest()[:8]


def ledger_path(ws):
    home = os.path.expanduser("~")
    if home == "~":
        return None
    return Path(home) / ".claude" / "workspace-superengine" / "handoff-ledger" / ws_key(ws) / "ledger.json"


def write_atomic(path, data):
    """Write temp then os.replace. Returns False when the bytes are already there."""
    if path.is_file() and path.read_bytes() == data:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix="." + path.name + ".", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        for _ in range(50):  # Windows refuses a replace while another process has the file open
            try:
                os.replace(tmp, str(path))
                return True
            except PermissionError:
                time.sleep(0.1)
        os.replace(tmp, str(path))
        return True
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


@contextlib.contextmanager
def locked(path):
    """Exclusive lock file holding '<pid> <nonce>'. Only the owner deletes it.

    build() holds it for the whole read-and-write (summaries read inside it, every file
    written temp-then-replace), so a second closeout waits, rereads every summary, and both
    sessions' items land. Older than LOCK_STALE = a crashed run, removed. Waiting longer
    than LOCK_WAIT exits 4."""
    me = ("%d %s" % (os.getpid(), os.urandom(8).hex())).encode()
    deadline = time.time() + LOCK_WAIT
    while True:
        try:
            fd = os.open(str(path), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, me)
            os.close(fd)
            break
        except (FileExistsError, PermissionError) as e:
            err = e
        # ponytail: the stale check re-reads the owner just before deleting, but a tiny window
        # remains between that read and the delete; reachable only after a crashed run.
        try:
            seen = path.read_bytes()
            if time.time() - path.stat().st_mtime > LOCK_STALE and path.read_bytes() == seen:
                path.unlink()
                continue
        except OSError:
            pass
        if time.time() > deadline:
            raise WriteFailed("Could not take sessions/.build_handoff.lock within %d seconds (%s): another run "
                           "holds it or the sessions folder cannot be written; nothing was changed."
                           % (LOCK_WAIT, getattr(err, "strerror", None) or err))
        time.sleep(0.05)
    try:
        yield
    finally:
        with contextlib.suppress(OSError):
            if path.read_bytes() == me:
                path.unlink()


def own_folder(ws):
    """Is `ws` the folder this session works in (or one above it)? Look-ups that need no permission answer only for that one."""
    real = lambda p: os.path.normcase(os.path.realpath(p))  # noqa: E731
    w = real(ws)
    return any(real(b) == w or real(b).startswith(w.rstrip("\\/") + os.sep) for b in (os.getcwd(), os.environ.get("CLAUDE_PROJECT_DIR")) if b)


def only_ours(ws):
    """Refuse what may not happen without a question (see the top of this file)."""
    import upgrade_layout as up                    # it imports this file; here, both are loaded
    ws, why = Path(os.path.abspath(ws)), None
    if not ws.is_dir() or layout_of(read_yml(ws)[0]) < 2:
        return                                     # build() says it
    old, text, foreign_text = check_handoff(ws)
    lasting = ws / "sessions" / "lasting.md"
    if up.detect(ws)["state"] == "foreign":
        raise Refused("This folder belongs to another plugin, so nothing was changed.")
    if not own_folder(ws):
        why = "This session's shell is in another folder; go to the workspace with cd first"
    elif foreign_text:
        why = "handoff.md was not written by this plugin; it would be copied to sessions/archive/ and its tasks taken over"
    elif lasting.is_file() and not read_text(lasting).startswith(LASTING_MARK):
        why = "sessions/lasting.md was not written by this plugin; it would be copied to sessions/archive/ and replaced"
    if why:
        raise Refused("%s. Nothing was changed. Ask the person, then run this again with --asked at the end." % why)


def plugin_version():
    try:
        pj = Path(__file__).resolve().parent.parent / ".claude-plugin" / "plugin.json"
        return json.loads(read_text(pj))["version"]
    except (OSError, ValueError, KeyError):
        return "unknown"


def is_placeholder(text):
    return text.strip("_*() .").lower() in ("", "none", "none yet", "n/a")


def extract_items(text, take_all=False):
    """Open items in handoff text -> ([(priority or None, text)], the other lines as prose).

    An item is an unchecked `- [ ]` line, a list line under a heading naming P0 or P1 (that
    priority) or `Blockers` (P0), or, with take_all, any unchecked list line. An indented line
    right under an item is appended to it. Checked lines, placeholders such as `(none)`, and
    lines that are already OI- items or `closes:` lines are never items."""
    items, prose, pri, last = [], [], None, None
    for line in text.splitlines(keepends=True):
        s = line.rstrip("\r\n").lstrip("\ufeff")
        h = re.match(r"^#{1,6}\s+(.*)$", s)
        if h:
            p = re.search(r"\bP([0-2])\b", h.group(1))
            pri = "P" + p.group(1) if p else "P0" if re.search(r"\bblockers?\b", h.group(1), re.I) else None
            last = None
            prose.append(line)
            continue
        if last is not None and s[:1] in (" ", "\t") and s.strip():
            sub = re.sub(r"^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?", "", s).strip()
            items[last] = (items[last][0], items[last][1] + "; " + sub)
            continue
        li = re.match(r"^\s*(?:[-*+]|\d+[.)])\s+(.*)$", s)
        if li and not parse_item(s.strip()) and not parse_closes(s.strip()):
            cb = re.match(r"^\[([ xX])\]\s*(.*)$", li.group(1))
            if not (cb and cb.group(1) != " ") and (cb or take_all or pri in ("P0", "P1")):
                body = (cb.group(2) if cb else li.group(1)).strip()
                if not is_placeholder(body):
                    items.append((pri, body))
                    last = len(items) - 1
                    continue
        if s.strip():
            last = None
        prose.append(line)
    return items, "".join(prose)


def import_items(ws, sess, items, now, title):
    """Archive the current handoff.md and write `items` as an import summary. Returns its name.

    Idempotent: if an earlier run already archived these exact bytes and wrote the import
    summary naming that copy (it then failed before handoff.md was replaced), both are
    reused, so a retry never imports the same items twice."""
    day = now.strftime("%Y-%m-%d")
    arch = sess / "archive"
    arch.mkdir(parents=True, exist_ok=True)
    raw = (ws / "handoff.md").read_bytes()
    prev = next((p for p in sorted(arch.glob("handoff-imported-*.md")) if p.read_bytes() == raw), None)
    summaries = [p for d in (sess, arch) for p in d.iterdir() if RX_FILE.match(p.name)]
    if prev is not None:
        done = next((p for p in summaries if p.name[11:17] == "import"
                     and "sessions/archive/%s" % prev.name in read_text(p)), None)
        if done is not None:
            return done.name
        dest = prev
    else:
        dest, n = arch / ("handoff-imported-%s.md" % day), 1
        while dest.exists():
            n += 1
            dest = arch / ("handoff-imported-%s-%d.md" % (day, n))
        shutil.copy2(str(ws / "handoff.md"), str(dest))

    # A second import (only after someone deleted the markers) gets a fresh id8.
    used = {p.name[11:19] for p in summaries}
    k = 0
    while "import%02d" % k in used:
        k += 1
    id8 = "import%02d" % k
    lines = ["---", "format: 1", "session_id: " + id8, "top_session_id: " + id8,
             'title: "%s"' % title, "status: closed",
             "updated: " + now.strftime("%Y-%m-%dT%H:%M:%SZ"), "transcript: none",
             "plugin_version: " + plugin_version(), "written_by: import", "---"]
    for sec in SECTIONS[:-1]:
        lines += ["## " + sec, "- handoff.md: imported; original kept at sessions/archive/%s" % dest.name
                  if sec == "Changes" else "- none"]
    lines.append("## Open items")
    for i, (p, body) in enumerate(items, 1):
        lines.append("- [ ] OI-%s-%d%s %s" % (id8, i, " (%s)" % p if p else "", body))
    if not items:
        lines.append("- none")
    name = "%s-%s.md" % (day, id8)
    write_atomic(sess / name, ("\n".join(lines) + "\n").encode("utf-8"))
    return name


def age_text(days):
    return "new today" if days <= 0 else "open 1 day" if days == 1 else "open %d days" % days


def check_handoff(ws):
    """Marker rule and writability, checked before anything is created or changed.
    Returns (bytes or None, text, needs_import)."""
    handoff = ws / "handoff.md"
    old = handoff.read_bytes() if handoff.is_file() else None
    text = old.decode("utf-8", "surrogateescape") if old is not None else ""
    if old is not None and START not in text and END in text:
        raise Refused("handoff.md has the end marker but no start marker, so it is unclear "
                      "which part is generated; fix the markers by hand, nothing was changed.")
    if START in text and (text.count(START) != 1 or text.count(END) != 1 or text.find(END) < text.find(START)):
        raise Refused("handoff.md has missing, repeated or out-of-order wsse:handoff markers, so it "
                      "is unclear which part is generated; fix them by hand, nothing was changed.")
    for f in (handoff, ws / "sessions" / "lasting.md"):
        try:
            if f.is_file():
                with open(str(f), "ab"):  # opening without writing changes nothing
                    pass
            if f is handoff:
                fd, probe = tempfile.mkstemp(dir=str(ws), prefix=".handoff-probe.")
                os.close(fd)
                os.remove(probe)
        except OSError as e:
            raise WriteFailed("%s in %s cannot be written (%s), so nothing was changed."
                              % ("handoff.md" if f is handoff else "sessions/lasting.md", ws, e.strerror or e))
    return old, text, old is not None and START not in text


def build(ws, require_layout=False):
    ws = Path(os.path.abspath(ws))
    if not ws.is_dir():
        raise BadInput("No workspace folder at %s, so there is nothing to build a handoff from." % ws)
    top, kids = read_yml(ws)
    if require_layout and layout_of(top) < 2:
        raise BadInput("This workspace is not on layout 2 yet (.claude/workspace.yml has no "
                       "`layout: 2`); run /super-setup first.")
    check_handoff(ws)  # refuse before sessions/ is created
    sess = ws / "sessions"
    sess.mkdir(exist_ok=True)
    now = datetime.datetime.now(datetime.timezone.utc)
    notes = []
    with locked(sess / ".build_handoff.lock"):
        handoff = ws / "handoff.md"
        old, text, needs_import = check_handoff(ws)  # again under the lock: another run may have written it
        tail = None
        try:
            if needs_import:
                found, tail = extract_items(text)
                name = import_items(ws, sess, found, now, "Open items imported from the old handoff.md")
                notes.append("imported the old handoff.md: %d open items into sessions/%s" % (len(found), name))
            elif old is not None:
                # List lines someone typed INSIDE the generated part would be lost on replace:
                # keep a copy of the file and carry them over as open items.
                found, _ = extract_items(text[text.find(START) + len(START):text.find(END)], take_all=True)
                if found:
                    name = import_items(ws, sess, found, now, "Lines added by hand inside handoff.md's generated part")
                    notes.append("handoff.md had %d lines added by hand between its markers; they are open items "
                                 "now (sessions/%s), and the old file is in sessions/archive/" % (len(found), name))
        except OSError as e:
            raise WriteFailed("handoff.md's open items could not be imported into sessions/ (%s); handoff.md "
                              "was left as it was." % (e.strerror or e))

        summaries = collect(sess)
        delay = os.environ.get("WSSE_HANDOFF_TEST_DELAY")  # selftest seam: widens the race window
        if delay:
            time.sleep(float(delay))

        closed, items, wrote_on, unread = set(), {}, {}, []
        for s in summaries:
            upd = s["fm"].get("updated", "")[:10]
            upd = upd if re.match(r"^\d{4}-\d{2}-\d{2}$", upd) else s["date"]
            for line in s["sections"].get("open items", []):
                ids = parse_closes(line)
                if ids:
                    closed.update(ids)
                    continue
                if parse_closes(line, RX_KEEPS):
                    continue
                it = parse_item(line)
                if not it:
                    if RX_ANY_ID.search(line):
                        unread.append("%s: %s" % (s["rel"], line.strip()[:70]))
                    continue
                if it[0] not in wrote_on:  # newest `updated` summary's line wins if an id repeats
                    items.setdefault(s["name"], []).append({"id": it[0], "n": it[1], "pri": it[2], "text": it[3]})
                wrote_on.setdefault(it[0], []).append(upd)
        if unread:
            notes.append("%d lines under Open items name an OI- id but could not be read, so they do not count "
                         "(fix them): %s" % (len(unread), "; ".join(unread[:5])))

        # Ledger (per machine, outside the workspace): first_seen per id, stored on first sight
        # and never moved. With no entry yet it starts from the oldest `updated` of any summary
        # naming the item, so an item added late in a long session starts near age 0 and a new
        # machine gets roughly the same ages. Ages only; never open/closed.
        lp, known = ledger_path(ws), {}
        if lp is not None and lp.is_file():
            try:
                known = json.loads(read_text(lp))
                known = known.get("items") if isinstance(known, dict) else None
                if not isinstance(known, dict):
                    raise ValueError("not a ledger")
            except (OSError, ValueError):
                known = {}
                notes.append("ledger at %s was unreadable; item ages restart from the summaries' dates" % lp)
        first = {k: v["first_seen"] for k, v in known.items()
                 if isinstance(v, dict) and re.match(r"^\d{4}-\d{2}-\d{2}", str(v.get("first_seen", "")))}
        gone = sorted(i for i in first if i not in wrote_on and i not in closed)
        if gone:
            # Seen before, now in no summary and never closed: a summary lost lines or was deleted.
            # Said once: the ids leave the ledger.
            notes.append("%d item ids from earlier runs are in no summary now and were never closed: %s"
                         % (len(gone), ", ".join(gone[:10])))
            for i in gone:
                del first[i]
        for i, ds in wrote_on.items():
            first.setdefault(i, min(ds))
        day = today()
        rows = []  # (summary, item) for every open item, in handoff order
        for group in (True, False):
            for s in summaries:
                if s["top"] == group:
                    for it in sorted(items.get(s["name"], []), key=lambda i: (i["pri"], i["n"])):
                        if it["id"] not in closed:
                            it["age"] = (day - datetime.date.fromisoformat(first[it["id"]][:10])).days
                            rows.append((s, it))

        def line(s, it, tag=False):
            where = "; %s, %s" % (s["fm"].get("title") or "untitled", s["id8"]) if tag else ""
            return "- [ ] %s (%s) %s (%s%s)" % (it["id"], it["pri"], it["text"], age_text(it["age"]), where)

        nl = "\r\n" if b"\r\n" in (old or b"") else "\n"
        body = ["# Handoff", "",
                "Built by build_handoff.py on %s from %d summaries (sessions/ and sessions/archive/). Edit "
                "the summaries, not this part; text outside the two markers is kept."
                % (day.isoformat(), len(summaries)), ""]
        # Each item appears exactly once: Do first (every P0), else Stale, else its session.
        p0 = [line(s, it, True) for s, it in rows if it["pri"] == "P0"]
        if p0:
            body += ["## Do first (every open P0)", ""] + p0 + [""]
        rows_rest = [(s, it) for s, it in rows if it["pri"] != "P0"]
        fresh = [(s, it) for s, it in rows_rest if it["age"] <= STALE_DAYS]
        for s in [s for s in summaries if s["top"]] + [s for s in summaries if not s["top"]]:
            mine = [line(s2, it) for s2, it in fresh if s2 is s]
            if mine:
                label = "Top session" if s["top"] else "Side session"
                body += ["## %s: %s (%s, %s)" % (label, s["fm"].get("title") or "untitled", s["id8"], s["date"]), ""]
                body += mine + [""]
        stale = [(s, it) for s, it in rows_rest if it["age"] > STALE_DAYS]
        if stale:
            body += ["## Stale (open more than %d days)" % STALE_DAYS, ""]
            body += [line(s, it, True) for s, it in sorted(stale, key=lambda r: (r[1]["pri"], -r[1]["age"]))] + [""]
        total = len(rows)
        if not total:
            body += ["No open items.", ""]
        tl = tracker_line(top, kids)
        if tl:
            body += [tl, ""]
        block = START + nl + nl.join(body) + END
        if old is None:
            new = block + nl
        elif tail is not None:
            kept = ("## Kept from the old handoff.md (imported %s)" % day.isoformat() + nl + nl + tail
                    if tail.strip() else "")
            new = block + nl + (nl + kept if kept else "")
        else:
            new = text[:text.find(START)] + block + text[text.find(END) + len(END):]
        try:
            wrote = write_atomic(handoff, new.encode("utf-8", "surrogateescape"))
        except OSError as e:
            raise WriteFailed("handoff.md in %s could not be written (%s); it was left as it was."
                           % (ws, e.strerror or e))

        # By session START (file-name date), never by `updated`, so an older session saving
        # again cannot undo a retraction. `- retracts: <text>` drops that lasting text from every
        # OTHER session that started on or before the retracting session's date; a session that
        # started later can mark it [lasting] again.
        def listed(s, sec):  # the text of each top-level list line in a section
            return [m.group(1) for m in map(RX_LIST.match, s["sections"].get(sec, [])) if m]

        retracts = [(s["date"], s["name"], norm_fact(r.group(1))) for s in summaries
                    for r in (re.match(r"retracts:\s*(.+)$", t, re.I) for t in listed(s, "decisions")) if r]
        lasting, keys = [], set()
        for s in sorted(summaries, key=lambda s: s["date"], reverse=True):
            for sec, label in (("decisions", "Decision"), ("findings", "Finding")):
                for ln in listed(s, sec):
                    if not RX_LASTING.search(ln):
                        continue
                    t = " ".join(RX_TAGS.sub(" ", RX_SUGGESTED.sub("", ln)).split())
                    k = norm_fact(t)
                    if k in keys or any(rk == k and rd >= s["date"] and rn != s["name"] for rd, rn, rk in retracts):
                        continue
                    keys.add(k)
                    lasting.append("- %s: %s ([%s](%s))" % (label, t, s["name"][:-3], s["rel"]))
        lt = [LASTING_MARK, "# Lasting decisions and findings", "",
              "Generated by build_handoff.py from the [lasting] items in the session summaries, newest "
              "first. Do not edit; change the summary and rerun.", ""] + (lasting or ["- none"])
        lpath = sess / "lasting.md"
        try:
            if lpath.is_file() and not read_text(lpath).startswith(LASTING_MARK):
                # Not ours (hand-written, or from another tool): keep a copy before replacing it.
                arch = sess / "archive"
                arch.mkdir(exist_ok=True)
                dest, n = arch / ("lasting-imported-%s.md" % now.strftime("%Y-%m-%d")), 1
                while dest.exists():
                    n += 1
                    dest = arch / ("lasting-imported-%s-%d.md" % (now.strftime("%Y-%m-%d"), n))
                shutil.copy2(str(lpath), str(dest))
                notes.append("sessions/lasting.md was not generated by this script; kept a copy at "
                             "sessions/archive/%s" % dest.name)
            write_atomic(lpath, ("\n".join(lt) + "\n").encode("utf-8"))
        except OSError as e:
            raise WriteFailed("sessions/lasting.md in %s could not be written (%s); handoff.md was updated, "
                              "lasting.md was left as it was." % (ws, e.strerror or e))

        if lp is not None:
            try:
                ledger = {"workspace": str(ws), "items": {k: {"first_seen": v} for k, v in first.items()}}
                write_atomic(lp, json.dumps(ledger, indent=1, sort_keys=True).encode("utf-8"))
            except OSError as e:
                notes.append("ledger not saved (%s); new items' ages will count from the summaries' dates" % e)

    print("handoff.md %s: %d open items from %d summaries (sessions/ and sessions/archive/); lasting.md: %d items."
          % ("written" if wrote else "unchanged", total, len(summaries), len(lasting)))
    for n in notes:
        print("note: " + n)
    return 0


def fail(code, msg):
    print(msg, file=sys.stderr)
    return code


# --------------------------------------------------------------------------- selftest

def selftest():
    tmp = tempfile.mkdtemp(prefix="build_handoff_")
    os.environ["USERPROFILE"] = os.environ["HOME"] = os.path.join(tmp, "home")  # keep the real ledger untouched
    me = os.path.abspath(__file__)
    day = today()
    results = []

    def ws(name, layout=2, yml=""):
        d = Path(tmp) / name
        (d / ".claude").mkdir(parents=True)
        (d / "sessions").mkdir()
        (d / ".claude" / "workspace.yml").write_text("layout: %d\n%s" % (layout, yml), encoding="utf-8")
        return d

    def summary(d, id8, ago, title, top=True, opens=(), closes=(), decisions=(), findings=(), fixes=(), nl="\n",
                sub="", fmt="1", updated=None):
        date = (day - datetime.timedelta(days=ago)).isoformat()
        sid = id8 + "-0000-4000-8000-000000000000"
        sec = {"Decisions": list(decisions), "Findings": list(findings), "Fixes": list(fixes),
               "Open items": list(opens) + ["closes: %s: done" % c for c in closes]}
        lines = ["---"] + (["format: " + fmt] if fmt else []) + ["session_id: " + sid,
                 "top_session_id: %s   # comment" % (sid if top else "ffffffff-0000-4000-8000-000000000000"),
                 'title: "%s"' % title, "status: closed", "updated: " + (updated or "%sT10:00:00Z" % date),
                 "transcript: none", "plugin_version: 0.17.0", "---"]
        for name in SECTIONS:
            lines.append("## " + name)
            lines += ["- " + x for x in sec.get(name, [])] or ["- none"]
        (d / "sessions" / sub).mkdir(exist_ok=True)
        (d / "sessions" / sub / ("%s-%s.md" % (date, id8))).write_bytes((nl.join(lines) + nl).encode("utf-8"))

    def seed(d, ages):
        """Pre-write the ledger: {item id: days since a run first saw it}."""
        lp = ledger_path(d)
        lp.parent.mkdir(parents=True, exist_ok=True)
        lp.write_text(json.dumps({"items": {i: {"first_seen": (day - datetime.timedelta(days=a)).isoformat()
                                                + "T09:00:00Z"} for i, a in ages.items()}}), encoding="utf-8")

    def run(d, *extra):
        extra = extra or ("--asked",)
        r = subprocess.run([sys.executable, me, str(d)] + list(extra), capture_output=True, text=True, cwd=str(d) if os.path.isdir(str(d)) else None)
        return r.returncode, r.stdout, r.stderr

    def hand(d):
        return (d / "handoff.md").read_text(encoding="utf-8")

    def case(n, title, fn):
        try:
            fn()
            results.append(True)
            print("PASS %d %s" % (n, title))
        except AssertionError as e:
            results.append(False)
            print("FAIL %d %s: %s" % (n, title, e))

    def c1():
        d = ws("old", layout=1)
        old = ("# Handoff \u2014 Next-Session Priorities\n\n## Last session\n2026-11-30 \u2014 Built things\n\n"
               "## Blockers\n1. Waiting on API key\n- [ ] Ask Joe for the API key\n- (none)\n\n"
               "## P0 \u2014 Next Actions\n1. Run the probe script\n   - with the --dry flag\n"
               "   - on the fixture copy\n2. Fix the guard false block\n"
               "- [x] Already done thing\n3. Ship 0.17.0\n\n## P1 \u2014 Deferred\n- Trim closeout\n"
               "- Write the README row\n\n## P2 (when time)\n- [ ] Tidy the fixtures\n- Nice idea, unchecked prose\n\n"
               "## Key files from last session\n- scripts/x.py \u2014 note\n")
        (d / "handoff.md").write_text(old, encoding="utf-8", newline="\n")
        expected = ["Waiting on API key", "Ask Joe for the API key", "Run the probe script",
                    "Fix the guard false block", "Ship 0.17.0", "Trim closeout", "Write the README row",
                    "Tidy the fixtures"]
        code, out, err = run(d)
        assert code == 0, (code, err)
        imp = list((d / "sessions").glob("*-import00.md"))
        assert len(imp) == 1, imp
        got = [l for l in imp[0].read_text(encoding="utf-8").splitlines() if l.startswith("- [ ] OI-import00-")]
        assert len(got) == len(expected), "imported %d items, expected %d" % (len(got), len(expected))
        assert any(l.endswith("Run the probe script; with the --dry flag; on the fixture copy") for l in got), \
            "nested sub-bullets were not appended to their item: %s" % got
        h = hand(d)
        for t in expected:
            assert t in h, "lost item: " + t
        p0 = [l for l in got if "(P0)" in l]
        assert len(p0) == 5, "P0 count %d (Blockers and P0 lines)" % len(p0)
        blk = [l for l in got if "Waiting on API key" in l or "Ask Joe" in l]
        assert all("(P0)" in l for l in blk), "Blockers not imported as P0: %s" % blk
        arch = list((d / "sessions" / "archive").glob("handoff-imported-*.md"))
        assert len(arch) == 1 and arch[0].read_text(encoding="utf-8") == old, "archive copy differs"
        below = h.split(END, 1)[1]
        assert below.startswith("\n\n## Kept from the old handoff.md (imported %s)\n" % day.isoformat()), below[:80]
        assert "## Key files from last session" in below and "Already done thing" in below, "prose not kept"
        before = sorted(p.name for p in (d / "sessions").rglob("*"))
        hb = (d / "handoff.md").read_bytes()
        code, out, err = run(d)
        assert code == 0 and "unchanged" in out, (code, out, err)
        assert sorted(p.name for p in (d / "sessions").rglob("*")) == before, "second run created files"
        assert (d / "handoff.md").read_bytes() == hb, "second run changed handoff.md"

    def c2():
        d = ws("race")
        summary(d, "aaaaaaaa", 0, "Session A", opens=["[ ] OI-aaaaaaaa-1 (P1) Item from A"])
        # Run 1 reads the summaries, then sleeps 3 s before writing. The second summary lands
        # and run 2 starts inside that window, so without the lock run 1 writes last and drops B.
        env = dict(os.environ, WSSE_HANDOFF_TEST_DELAY="3")
        p1 = subprocess.Popen([sys.executable, me, str(d), "--asked"], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        lock = d / "sessions" / ".build_handoff.lock"
        time.sleep(1.0)
        summary(d, "bbbbbbbb", 0, "Session B", top=False, opens=["[ ] OI-bbbbbbbb-1 (P0) Item from B"])
        p2 = subprocess.Popen([sys.executable, me, str(d), "--asked"], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        assert p1.wait() == 0 and p2.wait() == 0, "a concurrent run failed"
        h = hand(d)
        assert "OI-aaaaaaaa-1" in h and "OI-bbbbbbbb-1" in h, "a session's items were lost:\n" + h
        led = json.loads(ledger_path(d).read_text(encoding="utf-8"))["items"]
        assert {"OI-aaaaaaaa-1", "OI-bbbbbbbb-1"} <= set(led), led
        assert not lock.exists(), "lock left behind"

    def c3():
        d = ws("closes")
        summary(d, "cccccccc", 2, "First", opens=["[ ] OI-cccccccc-1 (P0) Fix it", "[ ] OI-cccccccc-2 Keep me",
                                                  "[x] OI-cccccccc-3 Ticked but never closed"])
        assert run(d)[0] == 0 and "OI-cccccccc-1" in hand(d)
        summary(d, "dddddddd", 0, "Later", closes=["OI-cccccccc-1"])
        assert run(d)[0] == 0
        h = hand(d)
        assert "OI-cccccccc-1" not in h, "closed item still listed"
        assert "OI-cccccccc-2 (P2) Keep me" in h, "unclosed item missing or no P2 default"
        assert "OI-cccccccc-3" in h, "a ticked [x] item with no closes: line dropped out"

    def c4():
        d = ws("keep")
        summary(d, "eeeeeeee", 1, "One", opens=["[ ] OI-eeeeeeee-1 Thing"])
        head = "Added above by another tool\r\n\r\n"
        foot = "\r\n\r\n## Added below by another tool\r\nkeep me é exactly\r\n"
        (d / "handoff.md").write_bytes((head + START + "\r\nold\r\n" + END + foot).encode("utf-8"))
        assert run(d)[0] == 0
        b = (d / "handoff.md").read_bytes()
        assert b.startswith(head.encode()) and b.endswith(foot.encode("utf-8")), "outside text changed"
        assert b"OI-eeeeeeee-1" in b and b"old\r\n" not in b, "generated part not replaced"
        d2 = ws("nomarker")
        (d2 / "handoff.md").write_text("Notes another tool wrote.\nNo checkbox here.\n", encoding="utf-8")
        assert run(d2)[0] == 0
        h = hand(d2)
        assert h.split(END, 1)[1].strip().endswith("\n\nNotes another tool wrote.\nNo checkbox here."), "unmarked text lost"
        with open(d2 / "handoff.md", "a", encoding="utf-8") as fh:
            fh.write("A later tool line.\n")
        assert run(d2)[0] == 0 and hand(d2).endswith("A later tool line.\n"), "later tool text lost"

    def c5():
        d = ws("sides", yml="linear:\n  status: configured\n  team: Skills\n")
        summary(d, "00000000", 1, "Main work", opens=["[ ] OI-00000000-1 (P2) Main low",
                                                      "[ ] OI-00000000-2 (P0) Main urgent"])
        ages = [0, 2, 5, 9, 14, 30]
        for i, ago in enumerate(ages, 1):
            summary(d, "%08d" % i, ago, "Side %d" % i, top=False, opens=["[ ] OI-%08d-1 Side item %d" % (i, i)])
        seed(d, {"OI-%08d-1" % i: ago for i, ago in enumerate(ages, 1)})
        assert run(d)[0] == 0
        h = hand(d)
        heads = [l for l in h.splitlines() if l.startswith("## ")]
        want = ["## Do first", "## Top session: Main work"] + ["## Side session: Side %d" % i for i in range(1, 7)]
        assert len(heads) == len(want) and all(a.startswith(b) for a, b in zip(heads, want)), heads
        assert h.count("Main urgent") == 1 and h.index("Main urgent") < h.index("## Top session"), \
            "a P0 must appear once, in Do first"
        for i, ago in enumerate(ages, 1):
            line = [l for l in h.splitlines() if "OI-%08d-1" % i in l][0]
            assert line.endswith("(%s)" % age_text(ago)), line
        assert "Tracker: Linear (team Skills)." in h, "tracker line missing"
        kids = {"linear": {"tracking": "read"}, "jira": {"tracking": "on"}, "trello": {"status": "configured"}}
        assert app_in_use(kids)[0] == "Jira" and app_in_use({"tracker": {"status": "configured", "name": "Sheet"}})[0] == "Sheet", "app in use"
        assert app_in_use({"tracker": {"status": "declined"}, "linear": {"status": "unset"}}) is None, "no app read as one"
        d2 = ws("notracker", yml="linear:\n  status: unset\n")
        summary(d2, "99999999", 0, "x")
        assert run(d2)[0] == 0 and "Tracker:" not in hand(d2), "unset tracker named"
        assert "No open items." in hand(d2), "empty handoff does not say so"

    def c6():
        d = ws("lasting")
        summary(d, "11111111", 3, "Old", decisions=["Use one file per session [lasting] (suggested)", "Short-lived call"],
                findings=["[lasting] The guard blocks revxl paths"], fixes=["Patched x [lasting]"])
        summary(d, "22222222", 0, "New", decisions=["use  one file per SESSION [lasting]"],
                findings=["Newest finding [lasting] [rule]", "Rule only [rule]"])
        assert run(d)[0] == 0
        got = [l for l in (d / "sessions" / "lasting.md").read_text(encoding="utf-8").splitlines() if l.startswith("- ")]
        new, old = (day.isoformat() + "-22222222", (day - datetime.timedelta(days=3)).isoformat() + "-11111111")
        want = ["- Decision: use one file per SESSION ([%s](%s.md))" % (new, new),
                "- Finding: Newest finding ([%s](%s.md))" % (new, new),
                "- Finding: The guard blocks revxl paths ([%s](%s.md))" % (old, old)]
        assert got == want, got

    def c7():
        d = ws("crlf")
        summary(d, "33333333", 1, "Windows file", opens=["[ ] OI-33333333-1 (P1) CRLF item"],
                decisions=["CRLF lasting [lasting]"], nl="\r\n")
        assert b"\r\n" in next((d / "sessions").glob("*.md")).read_bytes()
        seed(d, {"OI-33333333-1": 1})
        assert run(d)[0] == 0
        h = hand(d)
        assert "## Top session: Windows file (33333333" in h, "CRLF frontmatter not parsed"
        assert "OI-33333333-1 (P1) CRLF item (open 1 day)" in h, "CRLF item not parsed"
        assert "CRLF lasting (" in (d / "sessions" / "lasting.md").read_text(encoding="utf-8")

    def c8():
        assert run(Path(tmp) / "missing")[0] == 2
        d = ws("layout1", layout=1)
        code, _, err = run(d, "--require-layout")
        assert code == 2 and err.strip().count("\n") == 0, (code, err)
        d2 = ws("badmarker")
        (d2 / "handoff.md").write_text(START + "\nno end\n", encoding="utf-8")
        code, _, err = run(d2)
        assert code == 3 and (d2 / "handoff.md").read_text(encoding="utf-8") == START + "\nno end\n", (code, err)
        d3 = Path(tmp) / "badmarker-nosessions"
        d3.mkdir()
        (d3 / "handoff.md").write_text("x\n" + END + "\n", encoding="utf-8")
        assert run(d3)[0] == 3 and not (d3 / "sessions").exists(), "refused run created sessions/"
        # An unexpected error exits 1 with one plain line, not a traceback.
        g, real, saved = globals(), build, sys.argv
        g["build"] = lambda *a: 1 / 0
        sys.argv, err = ["build_handoff.py", str(d3)], __import__("io").StringIO()
        try:
            with contextlib.redirect_stderr(err):
                code = main()
        finally:
            g["build"], sys.argv = real, saved
        assert code == 1 and err.getvalue().count("\n") == 1 and "ZeroDivisionError" in err.getvalue(), err.getvalue()

    def c9():
        bom = b"\xef\xbb\xbf"
        d = ws("bom")
        (d / ".claude" / "workspace.yml").write_bytes(bom + b"layout: 2\r\n")
        summary(d, "44444444", 0, "BOM file", opens=["[ ] OI-44444444-1 (P0) BOM item"])
        f = next((d / "sessions").glob("*-44444444.md"))
        f.write_bytes(bom + f.read_bytes())
        code, _, err = run(d, "--require-layout")
        assert code == 0, "BOM workspace.yml failed the layout gate: %s" % err
        assert "BOM item (new today; BOM file, 44444444)" in hand(d), "BOM summary frontmatter dropped"

    def c10():
        d = ws("lastingown")
        summary(d, "55555555", 0, "L", decisions=["Kept fact [lasting]"])
        mine = b"# My own lasting notes\r\n- hand-written\r\n"
        (d / "sessions" / "lasting.md").write_bytes(mine)
        assert run(d)[0] == 0
        arch = list((d / "sessions" / "archive").glob("lasting-imported-*.md"))
        assert len(arch) == 1 and arch[0].read_bytes() == mine, "hand-written lasting.md not archived intact"
        lt = (d / "sessions" / "lasting.md").read_text(encoding="utf-8")
        assert lt.startswith(LASTING_MARK) and "Kept fact" in lt, "lasting.md not regenerated"
        assert run(d)[0] == 0 and len(list((d / "sessions" / "archive").iterdir())) == 1, "archived twice"

    def readonly(name, rel):
        """Make one file read-only; the run must exit 4 and change nothing at all."""
        d = ws(name)
        summary(d, "66666666", 0, "RO", opens=["[ ] OI-66666666-1 Item"], decisions=["Fact [lasting]"])
        (d / "handoff.md").write_text("Old notes, no marker.\n", encoding="utf-8")
        (d / "sessions" / "lasting.md").write_text(LASTING_MARK + "\nold\n", encoding="utf-8")
        f = d / rel
        before = sorted((str(p), p.read_bytes() if p.is_file() else b"") for p in d.rglob("*"))
        os.chmod(str(f), stat.S_IREAD)
        try:
            try:
                open(str(f), "ab").close()
                print("     (skipped: this account can write read-only files, e.g. root)")
                return
            except OSError:
                pass
            code, out, err = run(d)
            assert code == 4 and err.strip() and "Traceback" not in err, (code, err)
            after = sorted((str(p), p.read_bytes() if p.is_file() else b"") for p in d.rglob("*"))
            assert after == before, "files were created or changed"
        finally:
            os.chmod(str(f), stat.S_IREAD | stat.S_IWRITE)

    def c11():
        readonly("readonly", "handoff.md")

    def c19():
        readonly("readonly-lasting", "sessions/lasting.md")

    def c20():
        d = ws("retract-norm")
        old = (day - datetime.timedelta(days=4)).isoformat() + "-a0a0a0a0"
        summary(d, "a0a0a0a0", 4, "Old", decisions=["Use port 8080 [lasting] [rule]", "Keep B [lasting]"])
        # Copied straight from lasting.md: bullet, label, odd spacing and case, and the link.
        summary(d, "b0b0b0b0", 0, "New",
                decisions=["retracts: - Decision:  use PORT 8080 ([%s](%s.md))" % (old, old)])
        assert run(d)[0] == 0
        lt = (d / "sessions" / "lasting.md").read_text(encoding="utf-8")
        assert "port 8080" not in lt and "Keep B" in lt, lt

    def c12():
        g, saved = globals(), LOCK_WAIT
        d = Path(tmp) / "lock"
        d.mkdir()
        lock = d / ".lock"
        lock.write_bytes(b"999999 someoneelse")  # a live lock held by another run
        g["LOCK_WAIT"] = 1
        try:
            t0 = time.time()
            try:
                with locked(lock):
                    raise AssertionError("took a live lock")
            except WriteFailed:
                pass
            assert time.time() - t0 < 10, "wait was not capped"
            assert lock.read_bytes() == b"999999 someoneelse", "waiter touched a live lock"
            lock.unlink()
            with locked(lock):
                lock.write_bytes(b"123 another-owner")  # a waiter broke ours and took the lock
            assert lock.read_bytes() == b"123 another-owner", "holder deleted a lock it no longer owned"
        finally:
            g["LOCK_WAIT"] = saved

    def c13():
        d = ws("dofirst", yml="jira:\n  tracking: on\n")
        summary(d, "a1a1a1a1", 0, "Main", opens=["[ ] OI-a1a1a1a1-1 (P1) Main task"])
        summary(d, "b2b2b2b2", 1, "Side job", top=False, opens=["[ ] OI-b2b2b2b2-1 (P0) Side urgent"])
        seed(d, {"OI-b2b2b2b2-1": 1})
        assert run(d)[0] == 0
        h = hand(d)
        assert h.index("## Do first") < h.index("## Top session"), "Do first block missing or not on top"
        assert "- [ ] OI-b2b2b2b2-1 (P0) Side urgent (open 1 day; Side job, b2b2b2b2)" in h, "P0 not tagged"
        assert h.count("OI-a1a1a1a1-1") == 1, "a P1 item landed in Do first"
        assert "Tracker: Jira." in h, "`tracking: on` not read as tracker on"

    def c14():
        d = ws("stale")
        summary(d, "c3c3c3c3", 45, "Old work", opens=["[ ] OI-c3c3c3c3-1 (P1) Old thing",
                                                      "[ ] OI-c3c3c3c3-2 (P0) Old urgent"])
        summary(d, "d4d4d4d4", 0, "New work", opens=["[ ] OI-d4d4d4d4-1 New thing"])
        seed(d, {"OI-c3c3c3c3-1": 45, "OI-c3c3c3c3-2": 45})
        assert run(d)[0] == 0
        h = hand(d)
        assert "## Top session: Old work" not in h, "stale-only session still has a heading"
        assert h.index("## Top session: New work") < h.index("## Stale (open more than 30 days)"), "Stale not at bottom"
        assert h.count("Old thing") == 1 and "Old thing (open 45 days; Old work, c3c3c3c3)" in h, h
        assert h.count("Old urgent") == 1 and h.index("Old urgent") < h.index("## Top session"), \
            "a stale P0 must stay in Do first"

    def c15():
        d = ws("archive")
        summary(d, "e5e5e5e5", 100, "Archived", sub="archive", decisions=["Archived fact [lasting]"],
                opens=["[ ] OI-e5e5e5e5-1 (P1) Still open", "[ ] OI-e5e5e5e5-2 (P1) Closed later"])
        summary(d, "f6f6f6f6", 50, "Archived closer", sub="archive", closes=["OI-e5e5e5e5-2"])
        summary(d, "f7f7f7f7", 0, "Live")
        before = sorted((p.name, p.read_bytes()) for p in (d / "sessions" / "archive").iterdir())
        assert run(d)[0] == 0
        h = hand(d)
        assert "OI-e5e5e5e5-1" in h and "OI-e5e5e5e5-2" not in h, "archive/ items or closes not read"
        assert "from 3 summaries (sessions/ and sessions/archive/)" in h, "header count wrong"
        name = (day - datetime.timedelta(days=100)).isoformat() + "-e5e5e5e5"
        assert "([%s](archive/%s.md))" % (name, name) in (d / "sessions" / "lasting.md").read_text(encoding="utf-8")
        after = sorted((p.name, p.read_bytes()) for p in (d / "sessions" / "archive").iterdir())
        assert after == before, "the script wrote into sessions/archive/"

    def c16():
        d = ws("retract")
        summary(d, "a7a7a7a7", 5, "Old", decisions=["Use port 8080 [lasting]", "Keep A [lasting]"])
        summary(d, "b8b8b8b8", 1, "New", decisions=["retracts: Use  port 8080", "Use port 8888 [lasting]"])
        assert run(d)[0] == 0
        lt = (d / "sessions" / "lasting.md").read_text(encoding="utf-8")
        assert "port 8080" not in lt and "Use port 8888" in lt and "Keep A" in lt, lt
        summary(d, "c9c9c9c9", 0, "Newest", decisions=["Use port 8080 [lasting]"])
        assert run(d)[0] == 0 and "Use port 8080" in (d / "sessions" / "lasting.md").read_text(encoding="utf-8"), \
            "a newer [lasting] after a retraction was dropped"

    def c17():
        d = ws("firstseen")
        summary(d, "d0d0d0d0", 10, "First", opens=["[ ] OI-d0d0d0d0-1 (P1) first wording"])
        summary(d, "e1e1e1e1", 2, "Second", opens=["[ ] OI-d0d0d0d0-1 (P1) second wording"])
        # A long session started 40 days ago; its item is new, so it must not land in Stale.
        summary(d, "f2f2f2f2", 40, "Long session", opens=["[ ] OI-f2f2f2f2-1 (P1) added today"],
                updated=day.isoformat() + "T08:00:00Z")
        lp = ledger_path(d)
        lp.parent.mkdir(parents=True)
        five = (day - datetime.timedelta(days=5)).isoformat() + "T08:00:00Z"
        lp.write_text(json.dumps({"items": {"OI-d0d0d0d0-1": {"first_seen": five, "last_seen": "x"}}}),
                      encoding="utf-8")
        assert run(d)[0] == 0
        h = hand(d)
        assert "OI-d0d0d0d0-1 (P1) second wording (open 5 days)" in h, "first_seen moved or not the newest text"
        assert "OI-f2f2f2f2-1 (P1) added today (new today)" in h and "## Stale" not in h, "new item aged by file date"
        led = json.loads(lp.read_text(encoding="utf-8"))["items"]
        assert led["OI-d0d0d0d0-1"] == {"first_seen": five}, led["OI-d0d0d0d0-1"]
        assert led["OI-f2f2f2f2-1"]["first_seen"][:10] == day.isoformat(), led["OI-f2f2f2f2-1"]
        seen = dict(led)
        assert run(d)[0] == 0 and json.loads(lp.read_text(encoding="utf-8"))["items"] == seen, "first_seen moved"

    def c21():
        d = ws("retract-order")
        # A started Monday and says X; B started later and retracts X; A then saves again (newer
        # `updated`). Order is by start date, so the retraction must hold.
        summary(d, "a3a3a3a3", 3, "A", decisions=["Fact X [lasting]"], updated=day.isoformat() + "T23:00:00Z")
        summary(d, "b3b3b3b3", 1, "B", decisions=["retracts: Fact X"])
        assert run(d)[0] == 0
        assert "Fact X" not in (d / "sessions" / "lasting.md").read_text(encoding="utf-8"), "retraction undone"
        # Same start date: the retraction applies whichever id8 sorts first.
        summary(d, "ffffff01", 0, "Same day, says Y", decisions=["Fact Y [lasting]"])
        summary(d, "00000001", 0, "Same day, retracts Y", decisions=["retracts: Fact Y"])
        assert run(d)[0] == 0
        assert "Fact Y" not in (d / "sessions" / "lasting.md").read_text(encoding="utf-8"), "same-day retract missed"

    def c22():
        d = ws("import-retry")
        old = "## P0 Next\n- Ship it\n- Test it\n"
        (d / "handoff.md").write_text(old, encoding="utf-8")
        g, real = globals(), write_atomic

        def failing(path, data):
            if path.name == "handoff.md":
                raise PermissionError(13, "Permission denied (simulated: file held by another program)")
            return real(path, data)

        g["write_atomic"] = failing
        try:
            try:
                build(str(d))
                raise AssertionError("the forced handoff.md failure did not raise")
            except WriteFailed:
                pass
        finally:
            g["write_atomic"] = real
        assert (d / "handoff.md").read_text(encoding="utf-8") == old, "handoff.md changed after a failed write"
        code, out, err = run(d)
        assert code == 0, (code, err)
        imports = [p.name for p in (d / "sessions").glob("*-import*.md")]
        copies = list((d / "sessions" / "archive").glob("handoff-imported-*.md"))
        assert len(imports) == 1 and len(copies) == 1, "imported twice: %s %s" % (imports, copies)
        assert "OI-import00-1" in hand(d) and "import01" not in hand(d), "duplicate items"

    def c23():
        d = ws("formats")
        summary(d, "c4c4c4c4", 0, "No format line", fmt=None, opens=["[ ] OI-c4c4c4c4-1 Old file item"])
        summary(d, "d5d5d5d5", 0, "Future", fmt="2", opens=["[ ] OI-d5d5d5d5-1 Future item"])
        code, out, err = run(d)
        assert code == 0, (code, err)
        h = hand(d)
        assert "Old file item" in h and "Future item" in h, "a summary was skipped for its format"
        assert "from 2 summaries" in h, "the header does not count every summary"

    def c18():
        d = ws("byhand")
        summary(d, "f8f8f8f8", 0, "After", opens=["[ ] OI-f8f8f8f8-1 (P1) Real item"])
        hand_part = ("Generated by hand by Claude: Python could not run. The next closeout with Python "
                     "rebuilds it.\n- [ ] OI-f8f8f8f8-1 (P1) Real item\n")
        (d / "handoff.md").write_text("Owner note\n" + START + "\n" + hand_part + END + "\nBelow\n", encoding="utf-8")
        assert run(d)[0] == 0
        h = hand(d)
        assert "Generated by hand" not in h and h.count(START) == 1 and h.count(END) == 1, h
        assert h.startswith("Owner note\n" + START) and h.endswith(END + "\nBelow\n"), "outside text changed"
        assert "OI-f8f8f8f8-1 (P1) Real item (new today)" in h and not list((d / "sessions").glob("*-import*")), h

    def c24():
        d = ws("hand-added")
        summary(d, "a4a4a4a4", 0, "Main", opens=["[ ] OI-a4a4a4a4-1 (P0) Real P0", "[ ] OI-a4a4a4a4-2 Real P2"])
        assert run(d)[0] == 0
        h = hand(d)
        # The person types two lines inside the generated part: one under Do first, one under the session.
        h = h.replace("Real P0 (new today; Main, a4a4a4a4)\n", "Real P0 (new today; Main, a4a4a4a4)\n- Call Sarah back\n")
        h = h.replace("Real P2 (new today)\n", "Real P2 (new today)\n- [ ] Send the invoice\n")
        (d / "handoff.md").write_text(h, encoding="utf-8")
        code, out, err = run(d)
        assert code == 0 and "added by hand" in out, (code, out, err)
        h2 = hand(d)
        assert "Call Sarah back" in h2 and "Send the invoice" in h2, "hand-added lines were lost"
        assert "(P0) Call Sarah back" in h2, "a line typed under Do first did not keep P0"
        assert h2.count("OI-a4a4a4a4-1") == 1, "generated item lines were imported again"
        assert len(list((d / "sessions" / "archive").glob("handoff-imported-*.md"))) == 1, "old file not archived"
        before = sorted(p.name for p in (d / "sessions").rglob("*"))
        assert run(d)[0] == 0 and sorted(p.name for p in (d / "sessions").rglob("*")) == before, "imported twice"

    def c25():
        d = ws("shapes")
        summary(d, "b5b5b5b5", 1, "Other", opens=["[ ] OI-b5b5b5b5-1 Closed by a list", "[ ] OI-b5b5b5b5-2 Also closed",
                                                 "[ ] OI-b5b5b5b5-3 Still open"])
        raw = ("---\nformat: 1\nsession_id: c5c5c5c5-0000-4000-8000-000000000000\ntitle: \"No top id\"\n"
               "status: closed\nupdated: %sT09:00:00Z\n---\n## Decisions\n- none\n### Open items (6)\n"
               "1. [ ] OI-c5c5c5c5-1 (P1) Numbered\n- [ ] (P0) OI-c5c5c5c5-2 Priority first\n"
               "- [ ] **OI-c5c5c5c5-3** [p1] Bold id\n* [ ] `OI-c5c5c5c5-4` Backticked id\n"
               "- [x] closes: OI-b5b5b5b5-1, OI-b5b5b5b5-2: both done\n"
               "  - [ ] OI-c5c5c5c5-5 Indented, so not read\n- see OI-c5c5c5c5-6 for context\n"
               % day.isoformat())
        (d / "sessions" / ("%s-c5c5c5c5.md" % day.isoformat())).write_text(raw, encoding="utf-8")
        seed(d, {"OI-ffffffff-1": 3})  # seen by an earlier run, now in no summary
        code, out, err = run(d)
        assert code == 0, (code, err)
        h = hand(d)
        assert "OI-c5c5c5c5-1 (P1) Numbered" in h and "OI-c5c5c5c5-3 (P1) Bold id" in h, h
        assert "OI-c5c5c5c5-2 (P0) Priority first" in h and "OI-c5c5c5c5-4 (P2) Backticked id" in h, h
        assert "OI-b5b5b5b5-1" not in h and "OI-b5b5b5b5-2" not in h and "OI-b5b5b5b5-3" in h, "closes: A, B"
        assert "## Side session: No top id" in h, "a missing top_session_id is not a side session"
        assert "could not be read" in out and "OI-c5c5c5c5-5" in out and "OI-c5c5c5c5-6" in out, out
        assert "in no summary now" in out and "OI-ffffffff-1" in out, "vanished id not reported"
        assert "in no summary now" not in run(d)[1], "the vanished note repeats"

    def c26():
        env = {k: v for k, v in os.environ.items() if k != "CLAUDE_PROJECT_DIR"}

        def call(d, *words, cwd=None):
            r = subprocess.run([sys.executable, me] + list(words), capture_output=True, text=True, cwd=str(cwd or d), env=env)
            return r.returncode, r.stderr
        every = lambda d: {str(p): p.read_bytes() for p in d.rglob("*") if p.is_file()}  # noqa: E731
        a, b, c, e = ws("own-hand"), ws("own-lasting"), ws("own-law"), ws("own-far")
        (a / "handoff.md").write_text("# Mine\n- [ ] call Ann\n", encoding="utf-8")
        (b / "sessions" / "lasting.md").write_text("# My own list\n", encoding="utf-8")
        (c / "firm.config.json").write_text("{}", encoding="utf-8")
        for d, cwd, say in ((a, a, "handoff.md was not written"), (b, b, "lasting.md was not written"), (c, c, "another plugin"), (e, a, "shell is in another folder")):
            was = every(d)
            for words in ((str(d), "--require-layout"), (str(d),)):
                code, err = call(d, *words, cwd=cwd)
                assert code == 3 and say in err and every(d) == was, (say, words, code, err)
            for words in ((str(d), "--asked", "--require-layout"), ("--asked", str(d), "--require-layout"), (str(d), "--ask", "--require-layout")):
                code, err = call(d, *words, cwd=cwd)
                assert code == 2 and every(d) == was, ("--asked before the last word got through", words, code, err)
        for d in (a, b, e):
            assert call(d, str(d), "--require-layout", "--asked", cwd=a)[0] == 0, d
        assert "call Ann" in hand(a) and list((a / "sessions" / "archive").glob("handoff-imported-*")), hand(a)
        assert call(a, str(a), "--require-layout")[0] == 0 and call(b, str(b), "--require-layout")[0] == 0, "its own files are refused now"

    try:
        case(1, "old handoff imported (Blockers as P0), nothing lost, second run does nothing", c1)
        case(2, "two concurrent runs keep both sessions' items", c2)
        case(3, "an item named by a later closes: line disappears", c3)
        case(4, "text other tools added survives, with and without the marker", c4)
        case(5, "6 side sessions render under their own headings, in order, with ages", c5)
        case(6, "lasting.md collects only [lasting] items, deduped, newest first", c6)
        case(7, "CRLF summaries parse", c7)
        case(8, "exit codes 2 and 3; a refused run creates nothing", c8)
        case(9, "a UTF-8 BOM on workspace.yml and on a summary is ignored", c9)
        case(10, "a lasting.md this script did not write is archived, then replaced", c10)
        case(11, "an unwritable handoff.md exits 4 and changes nothing", c11)
        case(12, "the lock wait is capped (exit 4) and only the owner deletes the lock", c12)
        case(13, "a Do first block holds every open P0 (once), tagged with its session", c13)
        case(14, "items open more than 30 days go to one Stale group at the bottom", c14)
        case(15, "archive/ summaries count for items, closes: and the 'from N summaries' header", c15)
        case(16, "retracts: drops a lasting line; a newer [lasting] brings it back", c16)
        case(17, "first_seen is set once (oldest `updated`) and never moves; a new item in a long session is new", c17)
        case(18, "a hand-written part between valid markers is replaced cleanly", c18)
        case(19, "an unwritable lasting.md exits 4 and changes nothing", c19)
        case(20, "retracts: matches a line copied from lasting.md (label, link, tags, case)", c20)
        case(21, "a retraction holds against an older session saving again, and on the same day", c21)
        case(22, "a retry after a failed handoff write does not import twice", c22)
        case(23, "a summary with an unknown format is still read and counted", c23)
        case(24, "list lines typed inside the generated part become open items, once", c24)
        case(25, "item and closes: shapes are tolerated; unreadable and vanished ids get a note", c25)
        case(26, "--require-layout alone touches only what the plugin made, here; --asked counts as the last word only", c26)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print("%d/%d passed" % (sum(results), len(results)))
    return 0 if all(results) else 1


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="Build handoff.md and sessions/lasting.md from session summaries.", allow_abbrev=False)
    ap.add_argument("--asked", action="store_true", help="the person was asked; only as the last word")
    ap.add_argument("workspace", nargs="?", help="the workspace folder")
    ap.add_argument("--require-layout", action="store_true", help="exit 2 unless workspace.yml has layout: 2")
    ap.add_argument("--selftest", action="store_true", help="run the built-in tests and exit")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.workspace:
        return fail(2, "Give the workspace folder, for example: python build_handoff.py .")
    try:
        if a.asked and sys.argv[-1] != "--asked":
            raise BadInput("--asked must be the last word; nothing was changed.")
        if not a.asked:                            # with or without --require-layout: a shell comment can hide that word
            only_ours(a.workspace)
        return build(a.workspace, a.require_layout or not a.asked)
    except Refused as e:
        return fail(3, str(e))
    except BadInput as e:
        return fail(2, str(e))
    except WriteFailed as e:
        return fail(4, str(e))
    except Exception as e:  # one plain line, never a traceback (the contract's "other" exit)
        return fail(1, "build_handoff.py stopped on an unexpected error: %s: %s" % (type(e).__name__, e))


if __name__ == "__main__":
    sys.exit(main())
