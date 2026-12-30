#!/usr/bin/env python3
"""suggestions.py - the "should this be a memory, a rule or a skill?" suggestions.

Joe, 12.23.26 and 12.24.26: every client gets them, one press is enough, nothing is asked twice.
The note keeper and closeout write them in a session's own notes (docs/session-summary-format.md,
"Suggestions"); this script lists the ones to show, writes the line after a yes, and takes it back.
Python 3.9+, standard library only. The pane runs it through hooks/suggestions; so does Claude.

  suggestions.py list <workspace> --json          what to show now
  suggestions.py known <workspace>                every suggestion so far, for whoever writes new ones
  suggestions.py mark <workspace>                 `(suggested)` on every closed note's lines that say one again
  suggestions.py settle <workspace> <id> yes|no --session <id> --sha <sha>
                        [--kind memory|rule|skill] [--where workspace|everywhere]
  suggestions.py undo <workspace> <id> --session <id>
  suggestions.py --selftest

<workspace> can be `-`: the folder in CLAUDE_PROJECT_DIR (how the pane calls it).
A memory or a rule goes into CLAUDE.md as one line, under its own heading: the workspace's, or the
person's own ~/.claude/CLAUDE.md. A copy of the file is kept first and nothing else in it changes.
A skill's yes is only recorded here; building it is the build-suggested-skill skill's job.
--sha is the fingerprint of the exact line that was shown: a line that changed since is refused.
Every command prints one JSON object. Exit codes: 0 done, 1 refused with a plain reason, 2 usage.
"""
import argparse
import codecs
import contextlib
import datetime
import hashlib
import importlib.util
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
RX_ITEM = re.compile(r"^[-*]\s+(%s)\s+(memory|rule|skill)\s*\((said|seen)\)\s*:\s*(\S.*)$" % RX_ID, re.I)
RX_AGAIN = re.compile(r"^[-*]\s+again\s*:\s*(%s)" % RX_ID, re.I)
RX_SETTLED = re.compile(r"^[-*]\s+settled\s*:\s*(%s)\s*:\s*(yes|no)\b\s*,?\s*(.*)$" % RX_ID, re.I)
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
                i, kind, how, text = m.group(1), m.group(2).lower(), m.group(3).lower(), m.group(4)
                it = by_text.get(norm(text))
                if it is None:
                    line = line_of(text)
                    it = {"id": i, "ids": set(), "kind": kind, "how": how, "text": text, "line": line, "sha": sha(line),
                          "tops": set(), "first": s["date"], "settled": None}
                    out.append(it)
                    by_text[norm(text)] = it
                it["ids"].add(i)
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
        else:
            it["settled"] = "%s, %s" % (d.group(2).lower(), d.group(3).strip()) if d.group(3).strip() else d.group(2).lower()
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
                    "sessions": len(it["tops"]), "first": it["first"], "everywhere": not names})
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
    offered = list(offered) + [m.group(4) for m in map(RX_ITEM.match, lines) if m]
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
    """One line in this session's own notes; also in a closed file, where only an answer may be added."""
    if not cap.RX_SID.match(sid or ""):
        raise Refused("I can't tell which session this is, so I couldn't save your answer.")
    with cap.Lock(sid, cap.LOCK_WAIT_POST_S):
        found = cap.summary_for(ws, sid, transcript_of(sid), cap.load_state(sid))
        if not found:
            raise Refused("I couldn't find this session's notes, so I couldn't save your answer.")

        def change(lines):
            span = cap.section_span(lines, "Suggestions")
            item = "- settled: " + text
            if span is None:
                while lines and not lines[-1].strip():
                    lines.pop()
                lines += ["## Suggestions", item, ""]
                return True
            s, e = span
            while e > s and not lines[e - 1].strip():
                e -= 1
            if e - s == 1 and cap.RX_NONE.match(lines[s]):
                lines[s] = item
            else:
                lines.insert(e, item)
            return True
        change_file(Path(found[0]), change)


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
            res["file"] = cap.fwd(path)
        note_answer(ws, session, "%s: no, undone" % it["id"])
        return res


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
        check("undone means no: not shown again", "SG-aaaaaaaa-1" not in ids() and "SG-aaaaaaaa-3" not in ids())
        four = item("SG-dddddddd-2")
        r = cmd_settle(str(ws), four["id"], "yes", "memory", "everywhere", four["sha"], now)
        check("everywhere: the person's own CLAUDE.md is made when missing",
              (home / ".claude" / "CLAUDE.md").read_text(encoding="utf-8") == "## Things to remember\n\n- %s\n" % four["line"])
        two = item("SG-aaaaaaaa-2")
        r = cmd_settle(str(ws), two["id"], "yes", None, "workspace", two["sha"], now)
        check("a skill's yes writes no CLAUDE.md line", r["kind"] == "skill" and "file" not in r and md.read_bytes() == before)
        copies = list((home / ".claude" / "workspace-superengine" / "claude-md-copies").rglob("CLAUDE-*.md"))
        check("a copy was kept before each change", len(copies) == 4)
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
        yml.write_text("set_up_by: workspace-superengine\nlayout: 2\nprivacy: {redact_client_names: true}\n", encoding="utf-8")
        note("2026-12-11", "ffffffff", ["- SG-ffffffff-1 rule (said): Bill Acme monthly"])
        x = item("SG-ffffffff-1")
        check("a workspace that hides client names: this workspace only",
              x["everywhere"] is False and "stay in this workspace" in refused(cmd_settle, str(ws), x["id"], "yes", None, "everywhere", x["sha"], now))
        yml.write_text("set_up_by: workspace-superengine\nlayout: 1\n", encoding="utf-8")
        check("old layout: nothing", "new layout" in refused(cmd_list, str(ws)))
        yml.write_text("set_up_by: workspace-superengine\nlayout: 2\n", encoding="utf-8")
        built = bh.build(ws)
        check("build_handoff still reads the notes with the extra section", (ws / "handoff.md").is_file())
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
    for name in ("list", "known", "mark", "settle", "undo"):
        q = sub.add_parser(name)
        q.add_argument("workspace")
        q.add_argument("--json", action="store_true")
        if name in ("settle", "undo"):
            q.add_argument("id")
            q.add_argument("--session", required=True)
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
        if a.cmd == "list":
            res = cmd_list(ws)
        elif a.cmd == "known":
            gate(ws)
            res = {"ok": True, "known": known_lines(ws)}
        elif a.cmd == "mark":
            res = cmd_mark(ws)
        elif a.cmd == "settle":
            res = cmd_settle(ws, a.id, a.answer, a.kind, a.where, a.sha, a.session)
        else:
            res = cmd_undo(ws, a.id, a.session)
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
