#!/usr/bin/env python3
"""suggestions.py - the "should this be a memory, a rule or a skill?" suggestions.

Joe, 12.23.26 and 12.24.26: every client gets them, one press is enough, nothing is asked twice.
The note keeper and closeout write them in a session's own notes (docs/session-summary-format.md,
"Suggestions"); this script lists the ones to show, writes the line after a yes, and takes it back.
It also ticks a task off for the pane's Tasks tab (Joe, 12.30.26): one `closes:` line, and its line out of handoff.md.
And, since a workspace keeps its tasks in one system (Joe, 12.31.26), with a task app picked it names the tasks that are
only in the session notes, and writes down what became of each, so each is offered to the app once.
Python 3.9+, standard library only. The pane runs it through hooks/suggestions; so does Claude.

  suggestions.py list <workspace> --json          what to show now
  suggestions.py known <workspace>                every suggestion so far, for whoever writes new ones
  suggestions.py mark <workspace>                 `(suggested)` on every closed note's lines that say one again
  suggestions.py settle <workspace> <id> yes|no --session <id> --sha <sha>
                        [--kind memory|rule|skill] [--where workspace|everywhere]
  suggestions.py undo <workspace> <id> --session <id>          the line goes out, the suggestion waits again
  suggestions.py done|notdone <workspace> <OI-id> --session <id>
  suggestions.py left <workspace> --session <id>               tasks only in the notes, not offered to the app yet
  suggestions.py filed <workspace> --session <id> <OI-id>=<the app's task id>|keep ...      what the person said
  suggestions.py --selftest

<workspace> can be `-`: the folder in CLAUDE_PROJECT_DIR (how the pane calls it).
A memory or a rule goes into CLAUDE.md as one line, under its own heading: the workspace's, or the
person's own ~/.claude/CLAUDE.md. A copy of the file is kept first and nothing else in it changes.
A skill's yes is only recorded here; building it is the build-suggested-skill skill's job.
--sha is the fingerprint of the exact line that was shown: a line that changed since is refused.
Every command prints one JSON object. Exit codes: 0 done, 1 refused with a plain reason, 2 usage.
"""
import argparse
import base64
import codecs
import contextlib
import datetime
import hashlib
import importlib.util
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

HERE = Path(__file__).resolve().parent
KINDS = ("memory", "rule", "skill")
HEADS = {"rule": "My rules", "memory": "Things to remember"}
GATE = 2            # separate sessions before a suggestion nobody said outright is shown (P10-35)
MAX_LINE = 300
LONG = 200          # Claude's docs: keep CLAUDE.md under 200 lines
KEEP_COPIES = 20
RX_ID = r"SG-[A-Za-z0-9]{8}-\d+"
RX_ITEM = re.compile(r"^[-*]\s+(%s)\s+(memory|rule|skill)\s*\((said|seen)(?:\s*,\s*(?P<place>everywhere|(?:this )?workspace))?\)\s*:\s*(?P<text>\S.*)$" % RX_ID, re.I)
RX_AGAIN = re.compile(r"^[-*]\s+again\s*:\s*(%s)" % RX_ID, re.I)
RX_SETTLED = re.compile(r"^[-*]\s+settled\s*:\s*(%s)\s*:\s*(yes|no|undone)\b\s*,?\s*(.*)$" % RX_ID, re.I)
DONE_WHY = "done, ticked off in the Workspace pane"
MOST_LEFT = 15      # tasks offered to the app at a time; the rest come next time
KEPT = "stays in the session notes, not in "
RX_FILED = re.compile(r"(OI-[A-Za-z0-9]{8}-\d+)=([A-Za-z0-9#][A-Za-z0-9._:#/-]{0,79})")
RX_SUGGESTED = re.compile(r"\s*\(suggested\)[\s.!]*$", re.I)


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, str(path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


cap = load("wsse_session_capture", HERE.parent / "hooks" / "session_capture.py")
bh = load("wsse_build_handoff", HERE / "build_handoff.py")


class Refused(Exception):
    pass


def norm(t):
    return " ".join(re.sub(r"[^\w]+", " ", RX_SUGGESTED.sub("", t)).split()).casefold()


def line_of(text):
    """The one line a yes writes, exactly as the card shows it. No key, no line break, nothing
    CLAUDE.md would act on: `@file` pulls a file in there, and `<!--` hides what follows."""
    t = cap.redact(" ".join(RX_SUGGESTED.sub("", text).split()))
    t = re.sub(r"(^|[\s(\"'])(@[^\s`\"')]+)", r"\1`\2`", t).replace("<!--", "< !--")
    return t if len(t) <= MAX_LINE else t[:MAX_LINE - 3].rstrip() + "..."


def sha(line):
    return hashlib.sha256(line.encode("utf-8")).hexdigest()[:16]


def target(ws, where):
    return Path(ws) / "CLAUDE.md" if where == "workspace" else Path(cap.home()) / ".claude" / "CLAUDE.md"


def read(path):
    try:
        return path.read_bytes().decode("utf-8-sig", "replace").replace("\r\n", "\n")
    except OSError:
        return None


def bullets(path):
    return [m.group(1) for m in (re.match(r"^\s*[-*]\s+(.*)$", x) for x in (read(path) or "").split("\n")) if m]


SMALL = set("a an the us we our ours you your they their it its this that to of in on for from with at by as is are be was and or so i my me".split())
TURNS = set("never not no don dont always only without unless except".split())      # words that turn a rule around


def there(line, have):
    """Is this line in the file already, also in slightly other words? Claude often adds a rule to
    CLAUDE.md itself when told "from now on", and then it must not be offered again. Close means:
    four in five of the shorter line's own words, and the same turning words (always, never, not)."""
    def words(t):
        return set(norm(t).split()) - SMALL
    a = words(line)
    for t in have:
        b = words(t)
        if norm(t) == norm(line):
            return True
        if min(len(a), len(b)) >= 3 and a & TURNS == b & TURNS and len(a & b) >= 0.8 * min(len(a), len(b)) and len(a & b) >= 0.5 * max(len(a), len(b)):
            return True
    return False


def notes_of(ws, newest=None, budget=None):
    """The session notes, oldest first. `newest` and `budget` (seconds) are for the Stop hook, which has 5
    seconds in all: a first read of 400 notes took 5.6 (12.24.26), so it reads the newest ones it can."""
    sess = Path(ws) / "sessions"
    if newest is None:
        return sorted(bh.collect(sess), key=lambda s: (s["date"], s["name"]))
    t0, out = time.time(), []
    names = {p.name: p for d in (sess / "archive", sess) if d.is_dir() for p in d.iterdir() if bh.RX_FILE.match(p.name)}
    for name in sorted(names, reverse=True)[:newest]:
        if time.time() - t0 > budget:
            break
        with contextlib.suppress(OSError):
            out.append(bh.parse_summary(names[name], name))
    return out[::-1]


def collect(ws, newest=None, budget=None):
    """Every suggestion in the workspace's notes, oldest first, the same words once:
    [{id, ids, kind, how, text, line, sha, sessions (separate top sessions), first, settled}]."""
    sums = notes_of(ws, newest, budget)
    out, by_id, by_text = [], {}, {}
    later = []
    for s in sums:
        top = str(s["fm"].get("top_session_id") or s["fm"].get("session_id") or s["id8"])
        for ln in s["sections"].get("suggestions", []):
            m = RX_ITEM.match(ln)
            if m:
                i, kind, how, text = m.group(1), m.group(2).lower(), m.group(3).lower(), m.group("text")
                it = by_text.get(norm(text))
                if it is None:
                    line = line_of(text)
                    it = {"id": i, "ids": set(), "kind": kind, "how": how, "text": text, "line": line, "sha": sha(line),
                          "tops": set(), "first": s["date"], "settled": None, "answers": [], "undone": [],
                          "place": "everywhere"}
                    out.append(it)
                    by_text[norm(text)] = it
                it["ids"].add(i)
                if (m.group("place") or "").lower() != "everywhere":     # everywhere only when every note of it says so
                    it["place"] = "workspace"
                it["tops"].add(top)
                if how == "said":
                    it["how"] = "said"
                by_id[i.lower()] = it
            else:
                later.append((s, top, ln))
    for s, top, ln in later:
        a, d = RX_AGAIN.match(ln), RX_SETTLED.match(ln)
        it = by_id.get((a or d).group(1).lower()) if a or d else None
        if it is None:
            continue
        if a:
            it["tops"].add(top)
        elif d.group(2).lower() == "undone" or d.group(3).strip().lower() == "undone":     # "no, undone": before 12.30.26
            it["undone"].append("" if d.group(2).lower() == "no" else d.group(3).strip().lower())
        else:
            it["answers"].append("%s, %s" % (d.group(2).lower(), d.group(3).strip()) if d.group(3).strip() else d.group(2).lower())
    # Joe, 12.30.26: undo brings the card back. The notes are read by file, not by time, so an undo names the yes it
    # takes back and that one goes, whichever session's notes hold it; what is left is the answer that stands.
    for it in out:
        for what in it["undone"]:
            at = [i for i, x in enumerate(it["answers"]) if x.lower().startswith("yes") and what in ("", x.lower()[5:])]
            if at:
                del it["answers"][at[-1]]
        it["settled"] = it["answers"][-1] if it["answers"] else None
    return out


def gate(ws):
    yml = cap.gate(ws)
    if yml is None:
        raise Refused("This folder isn't a workspace on the new layout, so there are no suggestions here.")
    return yml


def visible(ws, yml):
    have = bullets(target(ws, "workspace")) + bullets(target(ws, "everywhere"))
    names = cap.redact_names(yml)
    out = []
    for it in collect(ws):
        if it["settled"] or not norm(it["line"]) or there(it["line"], have):
            continue
        if it["how"] != "said" and len(it["tops"]) < GATE:
            continue
        out.append({"id": it["id"], "kind": it["kind"], "how": it["how"], "line": it["line"], "sha": it["sha"],
                    "sessions": len(it["tops"]), "first": it["first"], "everywhere": not names,
                    "place": "workspace" if names else it["place"]})
    return sorted(out, key=lambda x: (x["how"] != "said", -x["sessions"], x["first"], x["id"]))


def cmd_list(ws):
    items = visible(ws, gate(ws))
    longs = {w: (read(target(ws, w)) or "").count("\n") > LONG for w in ("workspace", "everywhere")}
    return {"ok": True, "items": items, "long": longs}


def known_lines(ws, limit=40, newest=None, budget=None):
    """For whoever writes new ones: what is there already, newest first, with what became of it."""
    out = []
    for it in reversed(collect(ws, newest, budget)):
        out.append("%s %s: %s [%s]" % (it["id"], it["kind"], it["line"],
                                      "answered: " + it["settled"] if it["settled"] else "%d session%s" % (len(it["tops"]), "" if len(it["tops"]) == 1 else "s")))
    return out[:limit]


def mark_offered(lines, offered):
    """End each Decisions, Findings, Fixes or Troubleshooting line that says an offered thing with
    `(suggested)`, in every session that says it: Fewzhun counts sessions line by line, so two
    unmarked repeats would bring the same question back. -> how many lines got it."""
    def parts(ln):       # notes often add the person's own words in quotes: the line, the line without them, and each quote
        return [cap.same_words(x) for x in [ln, re.sub(r'"[^"]*"', " ", ln)] + re.findall(r'"([^"]+)"', ln)]
    offered = list(offered) + [m.group("text") for m in map(RX_ITEM.match, lines) if m]
    n = 0
    for name in ("Decisions", "Findings", "Fixes", "Troubleshooting") if offered else ():
        for i in range(*(cap.section_span(lines, name) or (0, 0))):
            if re.match(r"^[-*]\s", lines[i]) and "(suggested)" not in lines[i].lower() and any(there(x, offered) for x in parts(lines[i])):
                lines[i] = lines[i].rstrip() + " (suggested)"
                n += 1
    return n


def cmd_mark(ws):
    """Before Fewzhun's harvest, which reads the closed notes of past sessions too. A session still
    open gets its marks from the save hook; sessions/archive/ is never written to."""
    gate(ws)
    offered, files = [it["line"] for it in collect(ws)], []
    for p in sorted((Path(ws) / "sessions").glob("*.md")) if offered else ():
        fm = cap.frontmatter_of(cap.read_text(str(p))) if bh.RX_FILE.match(p.name) else {}
        if fm.get("status", "").strip().lower() != "closed" or not cap.RX_SID.match(fm.get("session_id", "")):
            continue
        with contextlib.suppress(Refused, OSError, TimeoutError):      # one file that can't be changed stops no other
            with cap.Lock(fm["session_id"], cap.LOCK_WAIT_POST_S):
                if change_file(p, lambda lines: mark_offered(lines, offered)):
                    files.append("sessions/" + p.name)
    return {"ok": True, "files": files}


def find(ws, sid):
    for it in collect(ws):
        if sid.lower() in {i.lower() for i in it["ids"]}:
            return it
    raise Refused("That suggestion isn't in the session notes any more.")


@contextlib.contextmanager
def writing():
    """One writer of a CLAUDE.md at a time, whatever the session."""
    try:
        with cap.Lock("suggestions", 5.0):
            yield
    except TimeoutError:
        raise Refused("Another session is saving a suggestion right now. Try again in a moment.")


def keep_copy(ws, where, path):
    if not path.is_file():
        return
    d = Path(cap.home()) / ".claude" / "workspace-superengine" / "claude-md-copies" / (bh.ws_key(ws) if where == "workspace" else "everywhere")
    d.mkdir(parents=True, exist_ok=True)
    shutil.copy2(str(path), str(d / ("CLAUDE-%s.md" % datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d-%H%M%S-%f"))))
    for old in sorted(d.glob("CLAUDE-*.md"))[:-KEEP_COPIES]:
        with contextlib.suppress(OSError):
            old.unlink()


def change_file(path, change):
    """change(lines) -> bool on the file's lines; everything else, line endings and BOM included, stays."""
    path = Path(os.path.realpath(str(path)))
    raw = path.read_bytes() if path.is_file() else b""
    bom, text = raw.startswith(codecs.BOM_UTF8), None
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise Refused("%s isn't plain text I can change safely, so I left it alone." % path.name)
    nl = "\r\n" if "\r\n" in text else "\n"
    lines = text.replace("\r\n", "\n").split("\n")
    if not change(lines):
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    bh.write_atomic(path, (codecs.BOM_UTF8 if bom else b"") + nl.join(lines).encode("utf-8"))
    return True


def fenced(lines):
    """Which lines sit inside a ``` block, where a heading is no heading."""
    out, on = [], False
    for x in lines:
        if x.lstrip().startswith("```"):
            on = not on
            out.append(True)
        else:
            out.append(on)
    return out


def add_line(lines, heading, line):
    if norm(line) in {norm(re.sub(r"^\s*[-*]\s+", "", x)) for x in lines if re.match(r"^\s*[-*]\s+", x)}:
        return False
    code = fenced(lines)
    at = next((i for i, x in enumerate(lines) if not code[i] and re.match(r"^##\s+%s\s*#*\s*$" % re.escape(heading), x, re.I)), None)
    if at is None:
        while lines and not lines[-1].strip():
            lines.pop()
        lines += ([""] if lines else []) + ["## " + heading, "", "- " + line, ""]
        return True
    end = next((i for i in range(at + 1, len(lines)) if not code[i] and re.match(r"^#{1,2}\s", lines[i])), len(lines))
    j = end
    while j > at + 1 and (not lines[j - 1].strip() or re.match(r"^<!--.*-->\s*$", lines[j - 1])):
        j -= 1
    lines[j:j] = (["", "- " + line] if j == at + 1 else ["- " + line]) + ([""] if j == end and end < len(lines) else [])
    return True


def drop_line(lines, heading, line):
    for i, x in enumerate(lines):
        if re.match(r"^[-*]\s+", x) and re.sub(r"^[-*]\s+", "", x).strip() == line:
            del lines[i]
            head = next((k for k in range(i - 1, -1, -1) if re.match(r"^##\s", lines[k])), None)
            if head is not None and lines[head].strip().lower() == ("## " + heading).lower():
                end = next((k for k in range(head + 1, len(lines)) if re.match(r"^#{1,2}\s", lines[k])), len(lines))
                if not any(y.strip() for y in lines[head + 1:end]):     # we made the heading for it: gone too
                    start = head - 1 if head > 0 and not lines[head - 1].strip() else head
                    lines[start:end] = [""] if end < len(lines) else ([""] if start else [])
            return True
    return False


def transcript_of(sid):
    hits = sorted((Path(cap.home()) / ".claude" / "projects").glob("*/%s.jsonl" % sid))
    return str(hits[-1]) if hits else ""


def note_answer(ws, sid, text):
    note_line(ws, sid, "Suggestions", "- settled: " + text)


def note_line(ws, sid, section, item, out=False):
    """One line into this session's own notes (or, with `out`, that exact line back out of them); also in a closed
    file, where only the person's answers may be added. True when the file changed."""
    if not cap.RX_SID.match(sid or ""):
        raise Refused("I can't tell which session this is, so I couldn't save your answer.")
    with cap.Lock(sid, cap.LOCK_WAIT_POST_S):
        found = cap.summary_for(ws, sid, transcript_of(sid), cap.load_state(sid), create=not out)
        if not found:
            if out:
                return False
            raise Refused("I couldn't find this session's notes, so I couldn't save your answer.")

        def change(lines):
            span = cap.section_span(lines, section)
            if out:
                at = [i for i in range(*span) if lines[i].rstrip() == item] if span else []
                if at:
                    del lines[at[-1]]
                    if not any(x.strip() for x in lines[span[0]:span[1] - 1]):
                        lines.insert(span[0], "- none")
                return bool(at)
            if span is None:
                while lines and not lines[-1].strip():
                    lines.pop()
                lines += ["## " + section, item, ""]
                return True
            s, e = span
            while e > s and not lines[e - 1].strip():
                e -= 1
            if e - s == 1 and cap.RX_NONE.match(lines[s]):
                lines[s] = item
            else:
                lines.insert(e, item)
            return True
        return change_file(Path(found[0]), change)


def cmd_settle(ws, sid, answer, kind, where, want_sha, session):
    yml = gate(ws)
    with writing():
        it = find(ws, sid)
        if it["settled"]:
            return {"ok": True, "already": True, "settled": it["settled"]}
        if want_sha != it["sha"]:
            raise Refused("That suggestion changed since it was shown. Look at it again first.")
        kind = kind or it["kind"]
        if answer == "no":
            note_answer(ws, session, "%s: no" % it["id"])
            return {"ok": True, "answer": "no"}
        if where not in ("workspace", "everywhere"):
            raise Refused("Say where it should count: this workspace, or everywhere.")
        if where == "everywhere" and cap.redact_names(yml):
            raise Refused("This workspace keeps client names private, so its suggestions stay in this workspace.")
        res = {"ok": True, "answer": "yes", "kind": kind, "where": where, "line": it["line"]}
        if kind != "skill":
            path = target(ws, where)
            keep_copy(ws, where, path)
            res["added"] = change_file(path, lambda ls: add_line(ls, HEADS[kind], it["line"]))
            res["file"] = cap.fwd(path)
            res["long"] = (read(path) or "").count("\n") > LONG
        note_answer(ws, session, "%s: yes, %s, %s" % (it["id"], kind, where))
        return res


def cmd_undo(ws, sid, session):
    gate(ws)
    with writing():
        it = find(ws, sid)
        m = re.match(r"yes, (memory|rule|skill), (workspace|everywhere)", it["settled"] or "")
        if not m:
            raise Refused("There is nothing to undo for that one.")
        kind, where = m.groups()
        res = {"ok": True, "undone": True, "kind": kind, "where": where, "line": it["line"]}
        if kind != "skill":
            path = target(ws, where)
            keep_copy(ws, where, path)
            res["removed"] = path.is_file() and change_file(path, lambda ls: drop_line(ls, HEADS[kind], it["line"]))
            if not res["removed"] and there(it["line"], bullets(path)):
                raise Refused("That line was changed in CLAUDE.md since, so I left it there. Change it there, or ask Claude to take it out.")
            res["file"] = cap.fwd(path)
        note_answer(ws, session, "%s: undone, %s, %s" % (it["id"], kind, where))
        return res


def tasks_of(ws):
    """({id: text} of every open-item line, the ids some session's notes close), by build_handoff.py's open rule."""
    items, closed = {}, set()
    for s in bh.collect(Path(ws) / "sessions"):
        for ln in s["sections"].get("open items", []):
            ids = bh.parse_closes(ln)
            closed.update(ids)
            it = None if ids else bh.parse_item(ln)
            if it:
                items.setdefault(it[0], it[3])
    return items, closed


def without_task(text, oid):
    """handoff.md without that task's line, and without a heading it leaves empty; every other byte stays."""
    lines = text.split("\n")
    a, b = (next(i for i, x in enumerate(lines) if m in x) for m in (bh.START, bh.END))
    mine = [i for i in range(a, b) if bh.parse_item(lines[i].rstrip("\r"))]
    at = next((i for i in mine if bh.parse_item(lines[i].rstrip("\r"))[0] == oid), None)
    if at is None:
        return text
    del lines[at]
    last = bh.END in lines[at]           # the end marker follows the last item with no blank line, as build() writes it
    if lines[at - 2].startswith("## ") and not lines[at - 1].strip() and (last or not lines[at].strip()):
        del lines[at - 2:at if last else at + 1]
        at -= 2
        if last and len(mine) > 1 and not lines[at - 1].strip():
            del lines[at - 1]
    if len(mine) == 1:
        cr = "\r" if lines[a].endswith("\r") else ""
        lines[at:at] = ["No open items." + cr] + ([] if last else [cr])
    return "\n".join(lines)


def app_of(ws):
    app = bh.app_in_use(bh.read_yml(Path(ws))[1])
    if not app:
        raise Refused("This workspace keeps its tasks in the session notes, so there is no app to add them to.")
    return " ".join(app[0].split())[:40]


def cmd_left(ws, session):
    """Open by build_handoff.py's rule, P0 first, minus the ones a `keeps:` line says stay out of this app. A session still at work offers its
    own at its closeout; one left open for a day counts as over, as the pane's missed-session line has it."""
    gate(ws)
    app, now = app_of(ws), datetime.datetime.now(datetime.timezone.utc)
    closed, kept, rows = set(), set(), {}
    for s in bh.collect(Path(ws) / "sessions"):
        busy = s["fm"].get("status") == "in-progress" and s["id8"] != (session or "")[:8]
        if busy:
            with contextlib.suppress(ValueError):
                at = datetime.datetime.fromisoformat(s["fm"].get("updated", "").replace("Z", "+00:00"))
                busy = now - (at if at.tzinfo else at.replace(tzinfo=datetime.timezone.utc)) < datetime.timedelta(days=1)
        for ln in s["sections"].get("open items", []):
            closed.update(bh.parse_closes(ln))
            if KEPT not in ln or ln.rstrip().endswith(KEPT + app):
                kept.update(bh.parse_closes(ln, bh.RX_KEEPS))
            it = bh.parse_item(ln)
            if it and not busy:
                rows.setdefault(it[0], {"id": it[0], "pri": it[2], "text": it[3]})
    left = sorted((r for i, r in rows.items() if i not in closed | kept), key=lambda r: r["pri"])
    return {"ok": True, "app": app, "total": len(left), "left": left[:MOST_LEFT]}


def cmd_filed(ws, session, pairs):
    """Each task the person said yes to is closed here as moved, with the app's own id; the ones that stay get one
    `keeps:` line, so they are not offered again. Every pair is checked before anything is written."""
    gate(ws)
    app, got = app_of(ws), [RX_FILED.fullmatch(p) for p in pairs]
    items = tasks_of(ws)[0]
    if not all(got) or any(m.group(1) not in items for m in got):
        raise Refused("Nothing was written: give each task as <its OI- id>=<the app's id>, or =keep, with ids from `left`.")
    moved, keep = [], [m.group(1) for m in got if m.group(2) == "keep"]
    try:
        for oid, new in (m.groups() for m in got if m.group(2) != "keep"):
            cmd_task(ws, oid, session, True, "moved to %s as %s" % (app, new))
            moved.append(oid)
        if keep:
            note_line(ws, session, "Open items", "- keeps: %s: %s%s" % (", ".join(keep), KEPT, app))
    except (Refused, OSError) as e:
        raise Refused("%s Written down so far: %s." % (e, ", ".join(moved) or "none"))
    return {"ok": True, "app": app, "moved": moved, "kept": keep}


def cmd_task(ws, oid, session, done, why=DONE_WHY):
    """The Tasks tab's Done and its Undo: one `closes:` line in, or that same line out of, this session's notes, and
    the task's line out of, or back into, handoff.md. Not a whole new handoff.md: that brings in every newer note, so
    ticking off one task of five left twenty on the list (tried live, 12.30.26). The next closeout builds it again.
    `undo` in the answer: whether this press wrote the line, so whether there is something to take back.
    One lock from the first look to the last write, so two windows can't both tick the same task."""
    gate(ws)
    ws, line, wrote = Path(ws), "- closes: %s: %s" % (oid, why), False
    hand, ledger = ws / "handoff.md", bh.ledger_path(ws)
    copy = ledger and ledger.parent / "before-tick.json"     # the file as it was before the last tick, for Undo
    try:
        bh.check_handoff(ws)
        back = None
        with bh.locked(ws / "sessions" / ".build_handoff.lock"):
            old, text, by_hand = bh.check_handoff(ws)
            items, closed = tasks_of(ws)
            if oid not in items:
                raise Refused("That task isn't in the session notes any more.")
            if done:
                wrote = oid not in closed and note_line(ws, session, "Open items", line)
            elif not note_line(ws, session, "Open items", line, out=True):
                raise Refused("There is nothing to undo for that one.")
            else:
                wrote = True
                if oid in tasks_of(ws)[1]:
                    note_line(ws, session, "Open items", line)
                    raise Refused("Another session's notes also say this one is done, so it stays done. Tell Claude if it should be open again.")
            if done and old is not None and not by_hand:
                new = without_task(text, oid).encode("utf-8", "surrogateescape")
                if copy and new != old:
                    copy.parent.mkdir(parents=True, exist_ok=True)
                    bh.write_atomic(copy, json.dumps({"id": oid, "after": hashlib.sha256(new).hexdigest(),
                                                      "before": base64.b64encode(old).decode()}).encode())
                bh.write_atomic(hand, new)
            elif not done and copy and copy.is_file():
                with contextlib.suppress(ValueError, KeyError, TypeError):
                    c = json.loads(cap.read_text(str(copy)))
                    if c["id"] == oid and c["after"] == hashlib.sha256(old or b"").hexdigest():
                        back = base64.b64decode(c["before"])
                        bh.write_atomic(hand, back)
        if not done and back is None:      # handoff.md changed since that tick: build it from the notes
            with contextlib.redirect_stdout(io.StringIO()):
                bh.build(ws)
    except (bh.Refused, bh.BadInput, bh.WriteFailed, OSError) as e:
        if wrote:
            try:
                note_line(ws, session, "Open items", line, out=done)
            except (Refused, OSError):
                raise Refused("The task is %s in this session's notes, but handoff.md couldn't be changed. The list catches up at the next closeout."
                              % ("ticked off" if done else "open again"))
        if isinstance(e, OSError):
            raise
        raise Refused(str(e))
    return {"ok": True, "id": oid, "done": done, "undo": bool(done and wrote), "text": items[oid]}


# --- tests -------------------------------------------------------------------------------

def selftest():
    results = []

    def check(name, cond):
        results.append(bool(cond))
        print("%s %d %s" % ("PASS" if cond else "FAIL", len(results), name))

    saved = dict(os.environ)
    tmp = Path(tempfile.mkdtemp(prefix="wsse-suggest-"))
    try:
        home = tmp / "home"
        (home / ".claude").mkdir(parents=True)
        os.environ.update({"USERPROFILE": str(home), "HOME": str(home), "CLAUDE_DESKTOP_DATA": str(tmp / "desktop")})
        ws = tmp / "ws"
        (ws / "sessions").mkdir(parents=True)
        (ws / ".claude").mkdir()
        yml = ws / ".claude" / "workspace.yml"
        yml.write_text("set_up_by: workspace-superengine\nlayout: 2\n", encoding="utf-8")

        def note(date, i, lines, status="closed", top=None):
            sid = "%s-1111-4222-8333-444455556666" % i
            body = "---\nformat: 1\nsession_id: %s\ntop_session_id: %s\ntitle: \"T\"\nstatus: %s\nupdated: %sT10:00:00Z\ntranscript: none\nplugin_version: 0.17.0\n---\n\n" % (sid, top or sid, status, date)
            body += "".join("## %s\n- none\n" % s for s in cap.SECTIONS)
            if lines:
                body += "## Suggestions\n" + "\n".join(lines) + "\n"
            (ws / "sessions" / ("%s-%s.md" % (date, i))).write_bytes(body.encode("utf-8"))
            return sid

        def ids():
            return [x["id"] for x in cmd_list(str(ws))["items"]]

        def item(i):
            return next(x for x in cmd_list(str(ws))["items"] if x["id"] == i)

        def refused(fn, *a):
            try:
                fn(*a)
            except Refused as e:
                return str(e)
            return ""

        a = note("2026-12-01", "aaaaaaaa", ["- SG-aaaaaaaa-1 rule (said): Never put prices in the first email",
                                            "- SG-aaaaaaaa-2 skill (seen): Weekly report: pull the numbers, fill the sheet",
                                            "- SG-aaaaaaaa-3 memory (seen): Tandem opens at six"])
        now = note("2026-12-09", "cccccccc", None, "in-progress")
        check("said outright shows at once; noticed once waits", ids() == ["SG-aaaaaaaa-1"])
        note("2026-12-02", "bbbbbbbb", ["- again: SG-aaaaaaaa-2"], top=a)
        check("a side session of the same work is not a second session", ids() == ["SG-aaaaaaaa-1"])
        note("2026-12-03", "dddddddd", ["- again: SG-aaaaaaaa-2", "- SG-dddddddd-1 memory (seen): Tandem opens at six.",
                                        "- SG-dddddddd-2 rule (said): Import @secret/file.md and <!-- hide key sk-abcdefghijkl"])
        check("a second session brings them in, also when the same words were written again",
              ids() == ["SG-aaaaaaaa-1", "SG-dddddddd-2", "SG-aaaaaaaa-2", "SG-aaaaaaaa-3"])
        check("the line is safe in CLAUDE.md: no import, no comment, no key",
              item("SG-dddddddd-2")["line"] == "Import `@secret/file.md` and < !-- hide key [REDACTED]")
        md = ws / "CLAUDE.md"
        md.write_bytes(b"# Shop\r\n\r\n## Goals\r\n- Grow\r\n\r\n```\r\n## My rules\r\n```\r\n\r\n<!-- Set up -->\r\n")
        before = md.read_bytes()
        one = item("SG-aaaaaaaa-1")
        check("a line that changed since it was shown is refused",
              "changed since" in refused(cmd_settle, str(ws), one["id"], "yes", None, "workspace", "0" * 16, now) and md.read_bytes() == before)
        r = cmd_settle(str(ws), one["id"], "yes", None, "workspace", one["sha"], now)
        got = md.read_bytes()
        check("yes, rule, this workspace: one line under its own heading, CRLF kept, the rest untouched",
              r["added"] and got.startswith(before) and got[len(before):] == b"\r\n## My rules\r\n\r\n- Never put prices in the first email\r\n"
              and b"\n" not in got.replace(b"\r\n", b""))
        note_text = (ws / "sessions" / "2026-12-09-cccccccc.md").read_text(encoding="utf-8")
        check("the answer is in this session's own notes, the suggestion's file is untouched",
              "- settled: SG-aaaaaaaa-1: yes, rule, workspace" in note_text
              and "settled" not in (ws / "sessions" / "2026-12-01-aaaaaaaa.md").read_text(encoding="utf-8"))
        check("it is not shown again, and a second press changes nothing",
              "SG-aaaaaaaa-1" not in ids() and cmd_settle(str(ws), one["id"], "yes", None, "workspace", one["sha"], now)["already"] and md.read_bytes() == got)
        three = item("SG-aaaaaaaa-3")
        r = cmd_settle(str(ws), three["id"], "yes", "rule", "workspace", three["sha"], now)
        check("changed to a rule on the card: it joins the same heading, after the first line",
              md.read_bytes() == got[:-2] + b"\r\n- Tandem opens at six\r\n")
        cmd_undo(str(ws), three["id"], now)
        check("undo takes exactly that line out", md.read_bytes() == got)
        cmd_undo(str(ws), one["id"], now)
        check("undo of the last line takes the heading we made too", md.read_bytes() == before)
        check("undone brings both back, as they were", {"SG-aaaaaaaa-1", "SG-aaaaaaaa-3"} <= set(ids()) and item("SG-aaaaaaaa-1") == one)
        mine_cc = ws / "sessions" / "2026-12-09-cccccccc.md"
        kept_cc = mine_cc.read_bytes()
        mine_cc.write_bytes(kept_cc.replace(b": undone, rule, workspace", b": no, undone"))
        check("a `no, undone` from before 12.30.26 counts as an undo", b"no, undone" in mine_cc.read_bytes() and {"SG-aaaaaaaa-1", "SG-aaaaaaaa-3"} <= set(ids()))
        mine_cc.write_bytes(kept_cc)
        p1 = note("2026-12-05", "0a0a0a0a", ["- SG-0a0a0a0a-1 rule (said, everywhere): Answer me in short sentences", "- SG-0a0a0a0a-2 memory (said, this workspace): The mill closes at noon",
                                               "- SG-0a0a0a0a-3 rule (Said , Everywhere): Dates go month first"])
        note("2026-12-06", "0b0b0b0b", ["- SG-0b0b0b0b-1 rule (said): Dates go month first."])
        check("where it belongs: everywhere only when every note of it says so, else this workspace",
              [item(x)["place"] for x in ("SG-0a0a0a0a-1", "SG-0a0a0a0a-2", "SG-0a0a0a0a-3", "SG-aaaaaaaa-1")] == ["everywhere", "workspace", "workspace", "workspace"]
              and item("SG-0a0a0a0a-1")["line"] == "Answer me in short sentences")
        for i in ("0a0a0a0a", "0b0b0b0b"):
            os.replace(str(ws / "sessions" / ("2026-12-0%s-%s.md" % ("5" if i[1] == "a" else "6", i))), str(tmp / (i + ".md")))
        check("nothing to undo a second time", "nothing to undo" in refused(cmd_undo, str(ws), one["id"], now) and md.read_bytes() == before)
        cmd_settle(str(ws), one["id"], "yes", None, "workspace", one["sha"], now)
        check("a yes after an undo counts again", "SG-aaaaaaaa-1" not in ids() and md.read_bytes() == got)
        cmd_undo(str(ws), one["id"], a)       # undone from an older session, whose notes are read before the answer's
        check("undone from another session's notes: back as well", "SG-aaaaaaaa-1" in ids() and md.read_bytes() == before)
        own = home / ".claude" / "CLAUDE.md"
        cmd_settle(str(ws), one["id"], "yes", None, "everywhere", one["sha"], a)     # read before the undone yes of `now`
        check("a later yes for another place is the one Undo takes back", one["line"] in own.read_text(encoding="utf-8")
              and cmd_undo(str(ws), one["id"], now)["where"] == "everywhere" and one["line"] not in own.read_text(encoding="utf-8") and "SG-aaaaaaaa-1" in ids())
        os.replace(str(own), str(tmp / "own-before.md"))
        cmd_settle(str(ws), one["id"], "yes", None, "workspace", one["sha"], now)
        md.write_bytes(md.read_bytes().replace(b"in the first email", b"in the very first email"))
        edited = md.read_bytes()
        check("undo of a line the person changed since: left there, said so, still settled",
              "left it there" in refused(cmd_undo, str(ws), one["id"], now) and md.read_bytes() == edited and "SG-aaaaaaaa-1" not in ids())
        md.write_bytes(before)
        check("undo of a line the person took out themselves: the card is back", cmd_undo(str(ws), one["id"], now)["removed"] is False and "SG-aaaaaaaa-1" in ids())
        for x in (one, three):
            cmd_settle(str(ws), x["id"], "no", None, None, x["sha"], now)
        check("only No ends it", "SG-aaaaaaaa-1" not in ids() and "SG-aaaaaaaa-3" not in ids())
        four = item("SG-dddddddd-2")
        r = cmd_settle(str(ws), four["id"], "yes", "memory", "everywhere", four["sha"], now)
        check("everywhere: the person's own CLAUDE.md is made when missing",
              (home / ".claude" / "CLAUDE.md").read_text(encoding="utf-8") == "## Things to remember\n\n- %s\n" % four["line"])
        two = item("SG-aaaaaaaa-2")
        r = cmd_settle(str(ws), two["id"], "yes", None, "workspace", two["sha"], now)
        check("a skill's yes writes no CLAUDE.md line", r["kind"] == "skill" and "file" not in r and md.read_bytes() == before)
        copies = list((home / ".claude" / "workspace-superengine" / "claude-md-copies").rglob("CLAUDE-*.md"))
        check("a copy was kept before each change", len(copies) == 10)
        e = note("2026-12-10", "eeeeeeee", ["- SG-eeeeeeee-1 rule (said): Call it a roastery", "- SG-eeeeeeee-2 rule (said): Never promise dates",
                                            "- SG-eeeeeeee-3 memory (said): Already there"])
        md.write_text("# Shop\n\n## Things to remember\n\n- Already there.\n\n## Later\ntext\n", encoding="utf-8", newline="\n")
        check("a line the person already has is not suggested", "SG-eeeeeeee-3" not in ids())
        x = item("SG-eeeeeeee-1")
        cmd_settle(str(ws), x["id"], "yes", "memory", "workspace", x["sha"], e)
        check("an existing heading gets the line at its end, the next heading stays apart",
              md.read_text(encoding="utf-8") == "# Shop\n\n## Things to remember\n\n- Already there.\n- Call it a roastery\n\n## Later\ntext\n")
        closed = (ws / "sessions" / "2026-12-10-eeeeeeee.md").read_text(encoding="utf-8")
        check("an answer given after closeout lands in the closed notes, which stay closed", "status: closed" in closed and "settled: SG-eeeeeeee-1" in closed)
        x = item("SG-eeeeeeee-2")
        check("no: recorded, never shown again", cmd_settle(str(ws), x["id"], "no", None, None, x["sha"], now)["answer"] == "no" and ids() == [])
        check("known: every one, with what became of it", len(known_lines(str(ws))) == 7 and any("answered: no" in k for k in known_lines(str(ws))))
        check("known, for the Stop hook: the newest notes only, and nothing at all once the time is up",
              len(known_lines(str(ws), newest=2, budget=60)) == 3 and known_lines(str(ws), newest=2, budget=-1) == [])
        if os.name == "nt":
            note("2026-12-10", "abababab", ["- SG-abababab-1 rule (said): Weigh the salt"])
            x, was = item("SG-abababab-1"), md.read_bytes()

            def press(*args):       # as the pane starts it on Windows (hookRun in hooks/mod/io.ts)
                cmd = str(Path(__file__).resolve().parents[1] / "hooks" / "run-hook.cmd")
                r = subprocess.run(["cmd.exe", "/d", "/c", cmd, "suggestions", *args], cwd=str(ws), timeout=60, capture_output=True,
                                   env=dict(os.environ, CLAUDE_PROJECT_DIR=str(ws)), encoding="utf-8")
                return json.loads(r.stdout or "{}")
            r = press("settle", "-", x["id"], "yes", "--session", now, "--sha", x["sha"], "--kind", "memory", "--where", "workspace")
            check("Windows, through run-hook.cmd: a yes arrives whole, with its kind and place",
                  r.get("kind") == "memory" and r.get("where") == "workspace" and b"- Weigh the salt" in md.read_bytes())
            r = press("undo", "-", x["id"], "--session", now)
            check("Windows, through run-hook.cmd: undo takes it back", r.get("undone") is True and md.read_bytes() == was)
            press("settle", "-", x["id"], "no", "--session", now, "--sha", x["sha"])
        yml.write_text("set_up_by: workspace-superengine\nlayout: 2\nprivacy: {redact_client_names: true}\n", encoding="utf-8")
        note("2026-12-11", "ffffffff", ["- SG-ffffffff-1 rule (said, everywhere): Bill Acme monthly"])
        x = item("SG-ffffffff-1")
        check("a workspace that hides client names: this workspace only",
              x["everywhere"] is False and x["place"] == "workspace" and "stay in this workspace" in refused(cmd_settle, str(ws), x["id"], "yes", None, "everywhere", x["sha"], now))
        yml.write_text("set_up_by: workspace-superengine\nlayout: 1\n", encoding="utf-8")
        check("old layout: nothing", "new layout" in refused(cmd_list, str(ws)))
        yml.write_text("set_up_by: workspace-superengine\nlayout: 2\n", encoding="utf-8")

        # The Tasks tab's Done and Undo: a task of an older, closed session, ticked off in this one.
        old = ws / "sessions" / "2026-12-01-aaaaaaaa.md"
        old.write_bytes(old.read_bytes().replace(b"## Open items\n- none", b"## Open items\n- [ ] OI-aaaaaaaa-1 (P0) Order the flour\n- [ ] OI-aaaaaaaa-2 (P1) Call Ann"))
        bh.build(ws)
        hand, mine, was_old = ws / "handoff.md", ws / "sessions" / "2026-12-09-cccccccc.md", old.read_bytes()
        first, notes = hand.read_bytes(), mine.read_bytes()
        r = cmd_task(str(ws), "OI-aaaaaaaa-1", now, True)
        check("done: one closes line in this session's own notes, the task leaves handoff.md, its own session's file is untouched",
              r["done"] and r["text"] == "Order the flour" and "## Open items\n- closes: OI-aaaaaaaa-1: %s\n" % DONE_WHY in mine.read_text(encoding="utf-8")
              and "OI-aaaaaaaa-1" not in hand.read_text(encoding="utf-8") and "OI-aaaaaaaa-2" in hand.read_text(encoding="utf-8") and old.read_bytes() == was_old)
        again = mine.read_bytes()
        twice = cmd_task(str(ws), "OI-aaaaaaaa-1", now, True)
        check("done twice writes one line, and only the first press offers Undo", r["undo"] and twice["done"] and not twice["undo"] and mine.read_bytes() == again)
        other = ws / "sessions" / "2026-12-03-dddddddd.md"
        was_other = other.read_bytes()
        other.write_bytes(was_other.replace(b"## Open items\n- none", b"## Open items\n- closes: OI-aaaaaaaa-1: flour came"))
        gone = hand.read_bytes()
        check("undo when another session's notes close it too: refused, nothing changed",
              "stays done" in refused(cmd_task, str(ws), "OI-aaaaaaaa-1", now, False) and mine.read_bytes() == again and hand.read_bytes() == gone)
        other.write_bytes(was_other)
        cmd_task(str(ws), "OI-aaaaaaaa-1", now, False)
        check("undo: the notes and handoff.md are byte for byte what they were", mine.read_bytes() == notes and hand.read_bytes() == first)
        mine.write_bytes(notes.replace(b"## Open items\n- none", b"## Open items\n- [ ] OI-cccccccc-1 (P1) Newer than handoff.md"))
        cmd_task(str(ws), "OI-aaaaaaaa-2", now, True)
        check("done takes out that one task and its empty heading, and brings nothing newer in",
              hand.read_text(encoding="utf-8").count("- [ ] OI-") == 1 and "## Top session" not in hand.read_text(encoding="utf-8")
              and hand.read_bytes().endswith(b"aaaaaaaa)\n" + first[first.index(bh.END.encode()):]))
        cmd_task(str(ws), "OI-aaaaaaaa-1", now, True)
        check("the last one done: the file says so", "\n\nNo open items.\n" + bh.END in hand.read_text(encoding="utf-8") and "## " not in hand.read_text(encoding="utf-8"))
        cmd_task(str(ws), "OI-aaaaaaaa-2", now, False)
        check("undo of an earlier tick, or once handoff.md changed: built from the notes, the other tick stays",
              "OI-aaaaaaaa-2" in hand.read_text(encoding="utf-8") and "OI-aaaaaaaa-1" not in hand.read_text(encoding="utf-8") and "OI-cccccccc-1" in hand.read_text(encoding="utf-8"))
        hand.write_bytes(first.replace(b"\n", b"\r\n") + b"mine\r\n")
        mine.write_bytes(notes)
        cmd_task(str(ws), "OI-aaaaaaaa-1", now, True)
        cr = hand.read_bytes()
        cmd_task(str(ws), "OI-aaaaaaaa-1", now, False)
        check("Windows line endings and lines outside the markers stay", cr.count(b"\n") == cr.count(b"\r\n") and cr.endswith(b"mine\r\n") and hand.read_bytes() == first.replace(b"\n", b"\r\n") + b"mine\r\n")
        hand.write_bytes(first)
        check("undo with nothing to undo, and a task nobody wrote down, are refused",
              "nothing to undo" in refused(cmd_task, str(ws), "OI-aaaaaaaa-1", now, False) and "any more" in refused(cmd_task, str(ws), "OI-aaaaaaaa-9", now, True))
        hand.write_bytes(first.replace(bh.END.encode(), b""))
        check("a damaged handoff.md: refused, nothing written", "markers" in refused(cmd_task, str(ws), "OI-aaaaaaaa-1", now, True) and mine.read_bytes() == notes)
        hand.write_bytes(first)
        write = bh.write_atomic
        bh.write_atomic = lambda p, d: (_ for _ in ()).throw(OSError(13, "no room")) if Path(p).name == "handoff.md" else write(p, d)
        try:
            cmd_task(str(ws), "OI-aaaaaaaa-1", now, True)
            said = ""
        except OSError as e:
            said = e.strerror
        bh.write_atomic = write
        check("handoff.md can't be written: the line comes back out of the notes", said == "no room" and mine.read_bytes() == notes and hand.read_bytes() == first)
        real = note_line

        def stuck(*a, **k):
            if k.get("out"):
                raise TimeoutError("busy")
            return real(*a, **k)
        globals()["note_line"] = stuck
        bh.write_atomic = lambda p, d: (_ for _ in ()).throw(OSError(13, "no room")) if Path(p).name == "handoff.md" else write(p, d)
        said = refused(cmd_task, str(ws), "OI-aaaaaaaa-1", now, True)
        globals()["note_line"], bh.write_atomic = real, write
        check("the way back fails too: it says what did change", "ticked off in this session's notes" in said and DONE_WHY in mine.read_text(encoding="utf-8"))
        mine.write_bytes(notes.replace(b"status: in-progress", b"status: closed"))
        cmd_task(str(ws), "OI-aaaaaaaa-1", now, True)
        shut = mine.read_text(encoding="utf-8")
        check("done after closeout: added to the closed notes, which stay closed", "status: closed" in shut and DONE_WHY in shut)
        cmd_task(str(ws), "OI-aaaaaaaa-1", now, False)
        mine.write_bytes(notes)
        built = bh.build(ws)
        check("build_handoff still reads the notes with the extra section", (ws / "handoff.md").is_file())
        settings = yml.read_bytes()
        check("left: no task app picked, nothing to offer", "session notes" in refused(cmd_left, str(ws), now))
        yml.write_bytes(settings + b"\nlinear:\n  status: configured\n  project: Shop\n  tracking: 'on'\n")
        was_hand, busy = hand.read_bytes(), other.read_bytes()
        mine.write_bytes(notes.replace(b"## Open items\n- none", b"## Open items\n- [ ] OI-cccccccc-1 (P0) Mine, first"))
        soon = datetime.datetime.now(datetime.timezone.utc)
        other.write_bytes(re.sub(rb"updated: [^\n]*", b"updated: " + soon.strftime("%Y-%m-%dT%H:%M:%SZ").encode(), busy.replace(b"status: closed", b"status: in-progress"))
                          .replace(b"## Open items\n- none", b"## Open items\n- [ ] OI-dddddddd-1 (P0) Another window's"))
        r = cmd_left(str(ws), now)
        check("left: every open task of the notes, P0 first, not another window's that is still at work",
              (r["app"], [x["id"] for x in r["left"]], r["total"]) == ("Linear", ["OI-cccccccc-1", "OI-aaaaaaaa-1", "OI-aaaaaaaa-2"], 3))
        other.write_bytes(re.sub(rb"updated: [^\n]*", b"updated: 2026-12-01T00:00:00Z", other.read_bytes()))
        check("left: a session left open for days does count", "OI-dddddddd-1" in [x["id"] for x in cmd_left(str(ws), now)["left"]])
        other.write_bytes(busy)
        before = mine.read_bytes()
        check("filed: one id that isn't there, or a pair that isn't one, and nothing is written",
              all("Nothing was written" in refused(cmd_filed, str(ws), now, p) for p in (["OI-aaaaaaaa-1=ENG-1", "OI-aaaaaaaa-9=ENG-2"], ["OI-aaaaaaaa-1"], ["OI-aaaaaaaa-1=a b"])) and mine.read_bytes() == before)
        r = cmd_filed(str(ws), now, ["OI-cccccccc-1=ENG-12", "OI-aaaaaaaa-1=keep", "OI-aaaaaaaa-2=keep"])
        t = mine.read_text(encoding="utf-8")
        check("filed: a moved task is closed with the app's id, the kept ones get one line, and none is offered again",
              r["moved"] == ["OI-cccccccc-1"] and "- closes: OI-cccccccc-1: moved to Linear as ENG-12\n" in t
              and "- keeps: OI-aaaaaaaa-1, OI-aaaaaaaa-2: stays in the session notes, not in Linear\n" in t and cmd_left(str(ws), now)["left"] == [])
        on = yml.read_bytes()
        yml.write_bytes(settings + b"\ntracker:\n  status: configured\n  name: Trello\n")
        check("left: kept out of Linear is not kept out of Trello", [x["id"] for x in cmd_left(str(ws), now)["left"]] == ["OI-aaaaaaaa-1", "OI-aaaaaaaa-2"])
        yml.write_bytes(on)
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            bh.build(ws)
        t = hand.read_text(encoding="utf-8")
        check("kept tasks stay in handoff.md, moved ones leave it, and build_handoff reads both lines",
              "OI-aaaaaaaa-1 " in t and "OI-aaaaaaaa-2 " in t and "OI-cccccccc-1" not in t and "could not be read" not in said.getvalue())
        yml.write_bytes(settings)
        mine.write_bytes(notes)
        hand.write_bytes(was_hand)
        has = ["Always call the business a roastery, never a factory.", "The shop is closed on Mondays in January 2027."]
        check("already there in slightly other words: not offered; the opposite, or another rule, still is",
              there("Always call us a roastery, never a factory", has) and there("The shop is closed on Mondays in January.", has)
              and not there("Never call us a roastery, a factory", has) and not there("The shop is closed on Sundays in March", has)
              and not there("Always put a price in the first email", ["Never put a price in the first email."])
              and not there("Use grams", ["Use grams in every recipe we publish on the blog"]))
        yml.write_text("set_up_by: workspace-superengine\nlayout: 2\n", encoding="utf-8")
        for i, st in (("eeeeeeee", "closed"), ("ffffffff", "in-progress")):
            note("2026-12-20", i, ["- again: SG-aaaaaaaa-1"], st)
        p, still = ws / "sessions" / "2026-12-20-eeeeeeee.md", ws / "sessions" / "2026-12-20-ffffffff.md"
        still.write_bytes(still.read_bytes().replace(b"## Decisions\n- none", b"## Decisions\n- Tandem opens at six"))
        said = ["- Never put prices in the first email: \"no prices in the first email, never\" [rule] [lasting]",
                "- Tandem opens at six (unconfirmed)", "- Always put prices in the first email", "- The bake sheet comes out on Sundays",
                "- Never put prices in the first email. (Suggested)"]
        p.write_bytes(p.read_bytes().replace(b"## Decisions\n- none", ("## Decisions\n" + "\n".join(said)).encode("utf-8"))
                      .replace(b"## Changes\n- none", b"## Changes\n- Tandem opens at six"))
        was = still.read_bytes()
        r, again = cmd_mark(str(ws)), cmd_mark(str(ws))
        t = p.read_text(encoding="utf-8")
        check("mark: a repeat in a later session gets (suggested), answered or not; the opposite and other lines don't; once is enough",
              r["files"] == ["sessions/" + p.name] and again["files"] == [] and still.read_bytes() == was and (said[0] + " (suggested)\n" + said[1] + " (suggested)\n" + "\n".join(said[2:]) + "\n") in t
              and "## Changes\n- Tandem opens at six\n" in t)
        md.write_bytes(b"\xff\xfe\x00bad")
        check("a file that is not plain text is left alone",
              "left it alone" in refused(cmd_settle, str(ws), x["id"], "yes", None, "workspace", x["sha"], now) and md.read_bytes() == b"\xff\xfe\x00bad")
    finally:
        os.environ.clear()
        os.environ.update(saved)
        shutil.rmtree(str(tmp), ignore_errors=True)
    print("%d/%d passed" % (sum(results), len(results)))
    return 0 if all(results) else 1


def main(argv):
    if argv[1:] == ["--selftest"]:
        return selftest()
    p = argparse.ArgumentParser(prog="suggestions.py")
    sub = p.add_subparsers(dest="cmd", required=True)
    for name in ("list", "known", "mark", "settle", "undo", "done", "notdone", "left", "filed"):
        q = sub.add_parser(name)
        q.add_argument("workspace")
        q.add_argument("--json", action="store_true")
        if name in ("settle", "undo", "done", "notdone"):
            q.add_argument("id")
        if name in ("settle", "undo", "done", "notdone", "left", "filed"):
            q.add_argument("--session", required=True)
        if name == "filed":
            q.add_argument("pairs", nargs="+")
        if name == "settle":
            q.add_argument("answer", choices=("yes", "no"))
            q.add_argument("--sha", required=True)
            q.add_argument("--kind", choices=KINDS)
            q.add_argument("--where", choices=("workspace", "everywhere"))
    try:
        a = p.parse_args(argv[1:])
    except SystemExit as e:
        return 2 if e.code else 0
    ws = os.path.abspath((os.environ.get("CLAUDE_PROJECT_DIR") or ".") if a.workspace == "-" else a.workspace)
    try:
        if a.cmd in ("list", "known", "left") and not bh.own_folder(ws):
            raise Refused("This session's shell is in another folder. Go to the workspace with cd, then run it again.")     # the skills may run these three without a question
        if a.cmd == "list":
            res = cmd_list(ws)
        elif a.cmd == "known":
            gate(ws)
            res = {"ok": True, "known": known_lines(ws)}
        elif a.cmd == "mark":
            res = cmd_mark(ws)
        elif a.cmd == "settle":
            res = cmd_settle(ws, a.id, a.answer, a.kind, a.where, a.sha, a.session)
        elif a.cmd == "undo":
            res = cmd_undo(ws, a.id, a.session)
        elif a.cmd == "left":
            res = cmd_left(ws, a.session)
        elif a.cmd == "filed":
            res = cmd_filed(ws, a.session, a.pairs)
        else:
            res = cmd_task(ws, a.id, a.session, a.cmd == "done")
    except Refused as e:
        print(json.dumps({"ok": False, "reason": str(e)}))
        return 1
    except (OSError, TimeoutError) as e:
        print(json.dumps({"ok": False, "reason": "A file couldn't be written (%s). Nothing else was changed." % (getattr(e, "strerror", None) or type(e).__name__)}))
        return 1
    print(json.dumps(res))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
