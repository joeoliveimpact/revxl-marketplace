#!/usr/bin/env python3
"""session_capture.py ... keep this session's summary up to date while the session runs.

Called through hooks/session-capture (the bash launcher), never directly by a hook:
  post   PostToolUse on Write, Edit, Bash and AskUserQuestion. Code capture, no model:
         an AskUserQuestion answer goes to Decisions verbatim; a written path, a git
         commit, a git push or a gh pr create/merge goes to Changes.
  stop   Stop. Once the transcript has grown curate_bytes past the summary's
         `curated_to:` mark, a rule decides whether the new stretch holds anything code
         capture did not record. Yes: Claude is asked (Stop additionalContext) to start
         the session-curator agent in delta mode. No: the mark moves on. Jev, when set
         up, answers the same question in shadow mode; its answer is only logged.
  jev <request>
         The Jev shadow call, in a detached process the Stop hook starts after printing.
  --selftest
         Runs the built-in tests in a temp folder and temp home.

The summary file and its rules are docs/session-summary-format.md. This script writes
only an in-progress summary of the session that called it, found by its id (never by
date), and only in a layout 2 workspace that is not another plugin's. It fails silent:
any error prints nothing and exits 0. The only stdout it ever writes is the Stop
hook's one JSON object. Python 3.9+, standard library only.
"""

import codecs
import contextlib
import datetime
import glob
import importlib.util
import io
import json
import os
import re
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
PLUGIN = os.path.dirname(HERE)
EXTRACT_PY = os.path.join(PLUGIN, "scripts", "extract-transcript.py")
PRESET = os.path.join(PLUGIN, "skills", "session-closeout", "references", "curate-check.json")
SECTIONS = ("Decisions", "Findings", "Fixes", "Troubleshooting", "Changes", "Tools used", "Open items")
KNOWN = {s.lower() for s in SECTIONS}

# The curate threshold: transcript growth, in bytes, standing in for about 20% of a
# 200,000-token context window (40,000 tokens). The .jsonl log is far bigger than the
# context it holds: it carries JSON framing and per-line metadata the model never sees.
# Measured 12.15.26 on 317 transcripts of 200 KB or more on one Windows machine, comparing
# file growth with context growth between consecutive assistant turns (compactions
# skipped): median 12.6 bytes per context token (p10 7.7, p90 35.4, pooled 21.8).
# 40,000 x 12.6 = about 500,000 bytes. A session heavy in tool output reaches it sooner in
# tokens, so it errs toward checking more often; the check itself is code and costs no
# tokens. Override per workspace with `session_capture: {curate_bytes: N}` in
# .claude/workspace.yml; 0 turns the trigger off.
DEFAULT_CURATE_BYTES = 500_000

PENDING_STALE_S = 20 * 60       # a curator that has not moved the mark by then is presumed failed
MAX_STRETCH_READ = 16 * 1024 * 1024
MAX_EXTRACT_CHARS = 160_000
JEV_TIMEOUT_S = 3.0             # one Jev call, no retries (Joe's rule for Jev-backed hooks: 5 s or less)
AFTER = []                      # Jev requests to start once the Stop hook's output is written
LOCK_WAIT_POST_S = 3.0
LOCK_WAIT_STOP_S = 1.0
LOCK_STALE_S = 15.0
DESKTOP_BUDGET_S = 1.5
DESKTOP_MAX_FILES = 60
STATE_KEEP_DAYS = 30
EDIT_TOOLS = ("Write", "Edit", "MultiEdit", "NotebookEdit")
RX_SID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{7,}$")
RX_NAME = re.compile(r"^\d{4}-\d{2}-\d{2}-([A-Za-z0-9]{8})\.md$")
RX_HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")
RX_NONE = re.compile(r"^\s*[-*]\s+none\s*$", re.I)
RX_TODO = re.compile(r"(?i)\bTODO\b|^\s*[-*+]\s+\[ \]|\bwait(?:s|ing)? on\b|\bblocked (?:on|by)\b"
                     r"|\bstill to do\b|\bnext step\b|\bopen item\b|\bfollow[- ]up\b")
GHL = ("coach-profile.md", "pipelines.md", "follow-up.md", "client-roster.md",
       "attention-needed.md", "automation-inventory.md")

# Credentials never reach a summary, a stretch file or Jev. Same patterns as closeout's
# check (Step 3), plus session-start's long-run mask for text (not for paths).
# A key prefix counts only at the start of a word, so a path like disk-cleanup-script.ps1
# or task-runner-notes.md stays readable.
RX_CRED = re.compile(r"(?<![A-Za-z0-9])(?:sk-|vk_|gh[pousr]_|github_pat_|xox[abprs]-)[A-Za-z0-9_-]{8,}"
                     r"|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_.-]*"
                     r"|Bearer\s+[A-Za-z0-9._~+/=-]{8,}")
RX_KV = re.compile(r"(?i)\b(password|passwd|api[_-]?key|secret|token)(\s*[:=]\s*)[^\s\[\]\"',;]{6,}")
RX_LONG = re.compile(r"[A-Za-z0-9+=_]{33,}")


# --- small helpers ---------------------------------------------------------------------

def home():
    return os.path.expanduser("~")


def state_dir():
    return os.path.join(home(), ".claude", "workspace-superengine", "session-capture")


def jev_dir():
    return os.path.join(home(), ".claude", "workspace-superengine", "jev-shadow")


def now_iso():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def one_line(s):
    return " ".join(str(s).split())


def fwd(p):
    return str(p).replace("\\", "/")


def redact(text, long_runs=True):
    text = RX_CRED.sub("[REDACTED]", text)
    text = RX_KV.sub(lambda m: m.group(1) + m.group(2) + "[REDACTED]", text)
    if long_runs:
        text = RX_LONG.sub(lambda m: "[REDACTED]" if re.search(r"[0-9]", m.group(0))
                           and re.search(r"[A-Za-z]", m.group(0)) else m.group(0), text)
    return text


def read_bytes(path):
    with open(path, "rb") as fh:
        return fh.read()


def read_text(path):
    return read_bytes(path).decode("utf-8-sig", "replace")


def write_atomic(path, data):
    d = os.path.dirname(path) or "."
    fd, tmp = tempfile.mkstemp(prefix=".wsse-", suffix=".tmp", dir=d)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


def norm(p):
    return os.path.normcase(os.path.abspath(os.path.expanduser(str(p))))


def under(path, root):
    try:
        a, b = norm(path), norm(root)
        return os.path.commonpath([a, b]) == b
    except (ValueError, TypeError):
        return False


def same_path(a, b):
    try:
        return bool(a) and bool(b) and norm(a) == norm(b)
    except (ValueError, TypeError):
        return False


def scalar(v):
    v = v.strip()
    if v[:1] in ("'", '"'):
        end = v.find(v[0], 1)
        return v[1:end] if end > 0 else v[1:]
    i = v.find(" #")
    return (v[:i] if i >= 0 else ("" if v.startswith("#") else v)).strip()


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def strip_machine():
    """extract-transcript.py's filter for machine text that arrives as role user."""
    try:
        return load_module("wsse_extract_transcript", EXTRACT_PY).strip_machine
    except Exception:
        return lambda s: s.strip()


def queued_text():
    """extract-transcript.py's reader for a message typed while Claude was working."""
    try:
        return load_module("wsse_extract_transcript", EXTRACT_PY).queued_text
    except Exception:
        return lambda rec: ""


def plugin_version():
    try:
        v = json.loads(read_text(os.path.join(PLUGIN, ".claude-plugin", "plugin.json"))).get("version")
        return v if isinstance(v, str) and v else "unknown"
    except Exception:
        return "unknown"


# --- the workspace -----------------------------------------------------------------------

def uncomment(yml):
    """workspace.yml without its comments. The setup template explains each setting in a comment
    that names it (`# ... redact_client_names: true replaces ...`), and that is not the setting."""
    out = []
    for line in yml.split("\n"):
        cut, quote = None, ""
        for i, ch in enumerate(line):
            if quote:
                quote = "" if ch == quote else quote
            elif ch in "\"'":
                quote = ch
            elif ch == "#" and (i == 0 or line[i - 1] in " \t"):
                cut = i
                break
        out.append(line if cut is None else line[:cut].rstrip())
    return "\n".join(out)


def gate(ws):
    """The text of .claude/workspace.yml, without comments, when code capture may write here, else None:
    not another plugin's workspace (same marks as session-start), set up, not Cowork,
    layout 2 or higher."""
    if not ws or not os.path.isdir(ws):
        return None
    if os.path.isfile(os.path.join(ws, "firm.config.json")):
        return None
    try:
        text = uncomment(read_text(os.path.join(ws, ".claude", "workspace.yml")).replace("\r\n", "\n"))
    except OSError:
        text = None
    ours = bool(text and re.search(r"(?m)^(set_up_by|scaffolded_by):[ \t]*workspace-superengine", text))
    if not ours and sum(os.path.isfile(os.path.join(ws, f)) for f in GHL) >= 2:
        return None
    if text is None:
        return None
    env = re.search(r"(?m)^environment:[ \t]*['\"]?([A-Za-z]+)", text)
    if env and env.group(1).lower() == "cowork":
        return None
    m = re.search(r"(?m)^layout:[ \t]*['\"]?(\d+)", text)
    if not m or int(m.group(1)) < 2:
        return None
    return text


def redact_names(yml):
    """privacy: {redact_client_names: true}, block or inline form. Code cannot tell a
    client's name from any other word, so such a workspace gets no verbatim capture
    and no Jev call; the curator and closeout, which can, do that work."""
    return bool(re.search(r"(?i)redact_client_names[ \t]*:[ \t]*['\"]?(true|yes|on)\b", yml or ""))


def curate_bytes(yml):
    m = re.search(r"(?m)^[ \t{,]*curate_bytes[ \t]*:[ \t]*(\d+)", yml or "")
    if not m:
        m = re.search(r"curate_bytes[ \t]*:[ \t]*(\d+)", yml or "")
    return int(m.group(1)) if m else DEFAULT_CURATE_BYTES


def display_path(fp, ws):
    """Workspace-relative with forward slashes; outside the workspace, ~/ for the home folder."""
    if under(fp, ws):
        return fwd(os.path.relpath(os.path.abspath(fp), os.path.abspath(ws)))
    if under(fp, home()):
        return "~/" + fwd(os.path.relpath(os.path.abspath(fp), os.path.abspath(home())))
    return fwd(os.path.abspath(fp))


def skip_path(fp, ws, inp):
    """Scratch and plumbing never count as this session's changes: the scratchpad, the
    temp folder and this plugin's own state, unless the file is inside the workspace."""
    if under(fp, ws):
        return False
    roots = [os.path.join(home(), ".claude", "workspace-superengine"), inp.get("scratchpad_dir"),
             os.environ.get("TEMP"), os.environ.get("TMP"), tempfile.gettempdir()]
    return any(r and under(fp, r) for r in roots)


# --- this session's summary file ---------------------------------------------------------

def fm_span(lines):
    """Index of the closing --- of the frontmatter, or -1 when there is none."""
    if not lines or lines[0].strip() != "---":
        return -1
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            return i
    return -1


def frontmatter_of(text):
    lines = text.replace("\r\n", "\n").split("\n")
    end = fm_span(lines)
    fm = {}
    for line in lines[1:end] if end > 0 else []:
        m = re.match(r"^([A-Za-z_]+):\s*(.*)$", line)
        if m:
            fm[m.group(1)] = scalar(m.group(2))
    return fm


def sections_of(text):
    lines = text.replace("\r\n", "\n").split("\n")
    out, cur = {}, None
    for line in lines[fm_span(lines) + 1:]:
        h = RX_HEADING.match(line)
        if h:
            name = re.sub(r"\s*\(.*?\)\s*$", "", h.group(2)).strip(" :*_`").lower()
            if name in KNOWN or len(h.group(1)) <= 2:
                cur = name
                out.setdefault(cur, [])
                continue
        if cur is not None and line.strip():
            out[cur].append(line.rstrip())
    return out


def matches(ws, id8):
    out = []
    for sub in ("sessions", os.path.join("sessions", "archive")):
        d = os.path.join(ws, sub)
        try:
            names = os.listdir(d)
        except OSError:
            continue
        out += [os.path.join(d, n) for n in names if (RX_NAME.match(n) or [None, None])[1] == id8]
    return out


def data_dirs():
    """Claude Desktop's data folders that hold a session store, as session-cold-takeover's
    inventory.py finds them. CLAUDE_DESKTOP_DATA, when set, is the only one."""
    env = os.environ
    if env.get("CLAUDE_DESKTOP_DATA"):
        c = [env["CLAUDE_DESKTOP_DATA"]]
    else:
        c = []
        parts = os.path.normpath(HERE).split(os.sep)
        if "rpm" in parts:
            c.append(os.sep.join(parts[:len(parts) - 1 - parts[::-1].index("rpm")]))
        if env.get("LOCALAPPDATA"):
            c += glob.glob(os.path.join(glob.escape(os.path.join(env["LOCALAPPDATA"], "Claude-Data")), "claude_*"))
        appdata = env.get("APPDATA") or (os.path.join(home(), "Library", "Application Support")
                                         if sys.platform == "darwin" else "")
        if appdata:
            c.append(os.path.join(appdata, "Claude"))
    return [x for x in dict.fromkeys(c) if x and os.path.isdir(os.path.join(x, "claude-code-sessions"))]


def find_record(sid):
    """This session's Desktop record (path, dict), read as references/desktop-record.md
    does: newest first, so a stale copy in an old folder loses. None on the CLI."""
    files = []
    for d in data_dirs():
        files += glob.glob(os.path.join(glob.escape(os.path.join(d, "claude-code-sessions")), "*", "*", "local_*.json"))

    def mtime(p):
        try:
            return os.path.getmtime(p)
        except OSError:
            return 0
    needles = (('"cliSessionId":"%s"' % sid).encode(), ('"cliSessionId": "%s"' % sid).encode())
    t0 = time.time()
    for f in sorted(files, key=mtime, reverse=True)[:DESKTOP_MAX_FILES]:
        if time.time() - t0 > DESKTOP_BUDGET_S:
            break
        try:
            data = read_bytes(f)
        except OSError:
            continue
        if any(n in data for n in needles):
            try:
                d = json.loads(data.decode("utf-8-sig", "replace"))
            except ValueError:
                continue
            if isinstance(d, dict) and d.get("cliSessionId") == sid:
                return f, d
    return None


def side_parent(d):
    if d.get("lineageDetached"):
        return None
    sf = d.get("spawnedFrom") if isinstance(d.get("spawnedFrom"), dict) else {}
    return (sf.get("sessionId") if sf.get("sideSession") else None) or d.get("displayParentSessionId") \
        or d.get("dispatchParentId")


def top_of(path, d):
    """desktop-record.md step 4: walk side-session parents to the family's top; None when
    a parent record is missing (the line is then left out)."""
    folder, cur, seen = os.path.dirname(path), d, set()
    for _ in range(12):
        parent = side_parent(cur)
        if not parent:
            return cur.get("cliSessionId") or None
        if parent in seen:
            return None
        seen.add(parent)
        name = parent if str(parent).startswith("local_") else "local_" + str(parent)
        try:
            cur = json.loads(read_text(os.path.join(folder, name + ".json")))
        except (OSError, ValueError):
            return None
        if not isinstance(cur, dict):
            return None
    return None


def desktop(sid, st):
    rec = st.get("desktop")
    if isinstance(rec, dict) and rec.get("sid") == sid:
        return rec
    rec = {"sid": sid, "earlier": [], "top": sid}
    try:
        found = find_record(sid)
        if found:
            path, d = found
            rec["earlier"] = [c for c in (d.get("priorCliSessionIds") or [])
                              if isinstance(c, str) and RX_SID.match(c) and c != sid]
            rec["top"] = top_of(path, d)
    except Exception:
        pass
    st["desktop"] = rec
    return rec


def transcript_start(tpath):
    """(start date in UTC, title) from the head of the transcript."""
    date, title = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"), ""
    try:
        with open(tpath, "rb") as fh:
            head = fh.read(512 * 1024)
    except (OSError, TypeError):
        head = b""
    m = re.search(rb'"timestamp"\s*:\s*"(\d{4}-\d{2}-\d{2})', head)
    if m:
        date = m.group(1).decode()
    strip = strip_machine() if head else None
    for raw in head.split(b"\n"):
        try:
            rec = json.loads(raw.decode("utf-8", "replace"))
        except ValueError:
            continue
        if not isinstance(rec, dict) or rec.get("isMeta") or rec.get("isSidechain"):
            continue
        msg = rec.get("message") or {}
        if msg.get("role") != "user":
            continue
        c = msg.get("content")
        texts = [c] if isinstance(c, str) else [b.get("text") or "" for b in c if isinstance(b, dict)
                                                 and b.get("type") == "text"] if isinstance(c, list) else []
        for t in texts:
            title = one_line(strip(t))
            if title:
                break
        if title:
            break
    title = redact(title)[:80].replace('"', "'").replace("\\", "/").strip()
    return date, ("In progress: " + title) if title else "In progress (closeout sets the title)"


def create_summary(ws, sid, tpath, rec):
    date, title = transcript_start(tpath)
    if redact_names(gate(ws)):   # the first prompt may name a client: no verbatim title
        title = "In progress (closeout sets the title)"
    d = os.path.join(ws, "sessions")
    os.makedirs(d, exist_ok=True)
    path = os.path.join(d, "%s-%s.md" % (date, sid[:8]))
    lines = ["---", "session_id: " + sid]
    if rec.get("top"):
        lines.append("top_session_id: " + rec["top"])
    lines += ['title: "%s"' % title, "status: in-progress", "updated: " + now_iso(),
              "transcript: " + (fwd(tpath) if tpath and os.path.isfile(tpath) else "none"),
              "plugin_version: " + plugin_version(), "format: 1", "curated_to: 0", "---", ""]
    for s in SECTIONS:
        lines += ["## " + s, "- none"]
    text = "\n".join(lines) + "\n"
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
    except FileExistsError:
        return path, frontmatter_of(read_text(path))
    with os.fdopen(fd, "wb") as fh:
        fh.write(text.encode("utf-8"))
    return path, frontmatter_of(text)


def summary_for(ws, sid, tpath, st, create=True):
    """(path, frontmatter) of this session's summary, found by id or created by closeout's
    rules; None when the match is ambiguous or names another session (never guess), or
    when there is none and create is False."""
    found = matches(ws, sid[:8])
    if len(found) > 1:
        return None
    if len(found) == 1:
        fm = frontmatter_of(read_text(found[0]))
        if fm.get("session_id") == sid or fm.get("session_id") in desktop(sid, st)["earlier"]:
            return found[0], fm
        return None
    rec = desktop(sid, st)
    for e in reversed(rec["earlier"]):
        f = matches(ws, e[:8])
        if len(f) > 1:
            return None
        if f:
            fm = frontmatter_of(read_text(f[0]))
            return (f[0], fm) if fm.get("session_id") == e else None
    return create_summary(ws, sid, tpath, rec) if create else None


def set_field(lines, key, value):
    end = fm_span(lines)
    if end < 0:
        return
    for i in range(1, end):
        if re.match(r"^%s:" % re.escape(key), lines[i]):
            lines[i] = "%s: %s" % (key, value)
            return
    lines.insert(end, "%s: %s" % (key, value))


def section_span(lines, name):
    start = None
    for i in range(fm_span(lines) + 1, len(lines)):
        h = RX_HEADING.match(lines[i])
        if not h:
            continue
        nm = re.sub(r"\s*\(.*?\)\s*$", "", h.group(2)).strip(" :*_`").lower()
        if start is not None and (nm in KNOWN or len(h.group(1)) <= 2):
            return start, i
        if nm == name.lower():
            start = i + 1
    return (start, len(lines)) if start is not None else None


def add_item(lines, section, item, dup):
    """Add one line to a section unless dup(line) holds for a line already there. A
    section's `- none` gives way to its first item. False when nothing changed."""
    span = section_span(lines, section)
    if span is None:
        later = [section_span(lines, s) for s in SECTIONS[SECTIONS.index(section) + 1:]]
        later = [sp for sp in later if sp]
        at = (later[0][0] - 1) if later else len(lines)
        while not later and at > 0 and not lines[at - 1].strip():
            at -= 1
        lines[at:at] = ["## " + section, item]
        return True
    s, e = span
    if any(dup(line) for line in lines[s:e]):
        return False
    for i in range(s, e):
        if RX_NONE.match(lines[i]):
            lines[i] = item
            return True
    j = e
    while j > s and not lines[j - 1].strip():
        j -= 1
    lines.insert(j, item)
    return True


def edit_summary(path, change):
    """Read, change(lines) -> bool, write back atomically with the file's own line ending
    and BOM. Only an in-progress file is ever changed; a closed one stays closed."""
    raw = read_bytes(path)
    bom = raw.startswith(codecs.BOM_UTF8)
    text = raw.decode("utf-8-sig", "replace")
    nl = "\r\n" if "\r\n" in text else "\n"
    lines = text.replace("\r\n", "\n").split("\n")
    if frontmatter_of(text).get("status", "").strip().lower() != "in-progress":
        return False
    if not change(lines):
        return False
    set_field(lines, "updated", now_iso())
    write_atomic(path, (codecs.BOM_UTF8 if bom else b"") + nl.join(lines).encode("utf-8"))
    return True


# --- per-session state, outside the workspace --------------------------------------------

class Lock:
    """One writer per session at a time: hooks fire in parallel for a parallel tool batch."""

    def __init__(self, sid, wait):
        self.path, self.wait, self.fd = os.path.join(state_dir(), sid + ".lock"), wait, None

    def __enter__(self):
        os.makedirs(state_dir(), exist_ok=True)
        t0 = time.time()
        while True:
            try:
                self.fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
                return self
            except FileExistsError:
                try:
                    if time.time() - os.path.getmtime(self.path) > LOCK_STALE_S:
                        os.remove(self.path)
                        continue
                except OSError:
                    pass
                if time.time() - t0 > self.wait:
                    raise TimeoutError("session-capture lock busy")
                time.sleep(0.05)

    def __exit__(self, *exc):
        try:
            os.close(self.fd)
        except OSError:
            pass
        try:
            os.remove(self.path)
        except OSError:
            pass


def load_state(sid):
    try:
        st = json.loads(read_text(os.path.join(state_dir(), sid + ".json")))
        return st if isinstance(st, dict) else {}
    except (OSError, ValueError):
        return {}


def prune_state():
    cut = time.time() - STATE_KEEP_DAYS * 86400
    for f in glob.glob(os.path.join(glob.escape(state_dir()), "*")):
        try:
            if os.path.getmtime(f) < cut:
                os.remove(f)
        except OSError:
            pass


def save_state(sid, st):
    os.makedirs(state_dir(), exist_ok=True)
    p = os.path.join(state_dir(), sid + ".json")
    if not os.path.exists(p):
        prune_state()
    write_atomic(p, json.dumps(st, indent=1).encode("utf-8"))


def write_next(sid, n):
    """The size the transcript must reach before Python is started again on Stop: the
    launcher compares it with the log's size and exits at once below it."""
    os.makedirs(state_dir(), exist_ok=True)
    write_atomic(os.path.join(state_dir(), sid + ".next"), str(int(n)).encode())


# --- code capture (PostToolUse) ----------------------------------------------------------

def qa_pairs(questions, answers):
    """(question, answer) for each answered question; a multi-select answer is joined. A
    question holding `[fz:` is Fewzhun's own approval card: Fewzhun records the answer, and it
    is no decision of this session's."""
    out = []
    answers = answers if isinstance(answers, dict) else {}
    for q in questions if isinstance(questions, list) else []:
        text = q.get("question") if isinstance(q, dict) else None
        if not isinstance(text, str) or text not in answers or "[fz:" in text:
            continue
        a = answers[text]
        a = ", ".join(str(x) for x in a) if isinstance(a, list) else str(a)
        if not a.strip() or a.lstrip().startswith("[User did not answer"):
            continue
        out.append((text, a))
    return out


def decision_line(q, a, when):
    q, a = redact(one_line(q)), redact(one_line(a))
    if len(a) > 2000:
        a = a[:2000] + " ..."
    return "- Asked: %s Answer: %s (%s)" % (q, a, when), "Asked: %s Answer: %s (" % (q, a)


def bash_items(cmd, resp):
    if isinstance(resp, dict):
        out = "%s\n%s" % (resp.get("stdout") or "", resp.get("stderr") or "")
    else:
        out = str(resp or "")
    items = []
    if re.search(r"\bgit\b[^\n|;&]*\bcommit\b", cmd):
        for m in re.finditer(r"(?m)^\[(.+?) ([0-9a-f]{7,40})\] (.*)$", out):
            branch = m.group(1).replace("(root-commit)", "").strip()
            h = m.group(2)[:12]
            line = "- commit %s (%s): %s" % (h, redact(one_line(branch), False), redact(one_line(m.group(3)))[:120])
            items.append((line, (lambda h7: lambda l: ("commit " + h7) in l)(h[:7])))
    if re.search(r"\bgit\b[^\n|;&]*\bpush\b", cmd):
        to = re.search(r"(?m)^To (\S+)", out)
        refs = re.findall(r"(?m)^\s*(?:[+*!=-]\s+)?(?:[0-9a-f]{7,}\.\.\.?[0-9a-f]{7,}|\[new [a-z]+\])\s+(\S+ -> \S+)", out)
        if refs:
            remote = re.sub(r"//[^/@\s]+@", "//", to.group(1)) if to else "the remote"
            line = "- pushed %s to %s" % (", ".join(dict.fromkeys(refs)), redact(remote, False))
            items.append((line, (lambda x: lambda l: l.strip() == x)(line)))
    if re.search(r"\bgh\s+pr\s+create\b", cmd):
        for url in dict.fromkeys(re.findall(r"https://\S+/pull/\d+", out)):
            items.append(("- PR opened: " + url, (lambda u: lambda l: u in l)(url)))
    if re.search(r"\bgh\s+pr\s+merge\b", cmd):
        m = re.search(r"https://\S+/pull/\d+", out) or re.search(r"Merged pull request (\S*#\d+)", out)
        if m:
            ref = m.group(1) if m.lastindex else m.group(0)
        else:
            a = re.search(r"\bgh\s+pr\s+merge\s+(?:-\S+\s+)*(\d+|https://\S+/pull/\d+)", cmd)
            ref = ("#" + a.group(1)) if a and a.group(1).isdigit() else (a.group(1) if a else "")
        line = "- PR merged: " + ref if ref else "- PR merged (gh pr merge)"
        items.append((line, (lambda x: lambda l: l.strip() == x)(line)))
    return items


def capture_items(inp, ws):
    """[(section, line, dup, path_or_None)] for one tool call; path marks a written file."""
    tool, ti, tr = inp.get("tool_name"), inp.get("tool_input") or {}, inp.get("tool_response")
    if tool in ("Write", "Edit"):
        fp = ti.get("file_path")
        if not isinstance(fp, str) or not fp or skip_path(fp, ws, inp):
            return []
        rel = redact(display_path(fp, ws), False)
        what = "edited" if tool == "Edit" else (
            "new" if isinstance(tr, dict) and tr.get("type") == "create" else "rewritten")
        return [("Changes", "- %s: %s" % (rel, what), (lambda r: lambda l: l.startswith("- %s:" % r))(rel), fp)]
    if tool == "AskUserQuestion":
        answers = tr.get("answers") if isinstance(tr, dict) and isinstance(tr.get("answers"), dict) else ti.get("answers")
        questions = ti.get("questions") or (tr.get("questions") if isinstance(tr, dict) else None)
        out, when = [], now_iso()
        for q, a in qa_pairs(questions, answers):
            line, key = decision_line(q, a, when)
            out.append(("Decisions", line, (lambda k: lambda l: k in l)(key), None))
        return out
    if tool == "Bash":
        cmd = ti.get("command")
        if not isinstance(cmd, str):
            return []
        return [("Changes", line, dup, None) for line, dup in bash_items(cmd, tr)]
    return []


def on_post(inp):
    sid = inp.get("session_id") or ""
    if not RX_SID.match(sid):
        return
    ws = os.environ.get("CLAUDE_PROJECT_DIR") or inp.get("cwd") or ""
    yml = gate(ws)
    if yml is None or redact_names(yml):
        return
    items = capture_items(inp, ws)
    if not items:
        return
    st = load_state(sid)
    before = json.dumps(st, sort_keys=True)
    with Lock(sid, LOCK_WAIT_POST_S):
        found = summary_for(ws, sid, inp.get("transcript_path"), st)
        if found:
            path = found[0]
            items = [it for it in items if not (it[3] and same_path(it[3], path))]
            if items:
                edit_summary(path, lambda lines: [add_item(lines, s, l, d) for s, l, d, _ in items].count(True) > 0)
        if json.dumps(st, sort_keys=True) != before:
            save_state(sid, st)


# --- the trigger (Stop) ------------------------------------------------------------------

def read_stretch(tpath, start, size):
    """Records between byte start and the last complete line; (records, end, start). A
    stretch too long for one read is taken oldest part first; the next check takes the rest,
    so the mark never passes words nobody read."""
    size = min(size, start + MAX_STRETCH_READ)
    with open(tpath, "rb") as fh:
        prev = b"\n"
        if start > 0:
            fh.seek(start - 1)
            prev = fh.read(1)
        data = fh.read(max(0, size - start))
    if prev != b"\n":
        cut = data.find(b"\n")
        if cut < 0:
            return [], start, start
        start, data = start + cut + 1, data[cut + 1:]
    last = data.rfind(b"\n")
    if last < 0:
        return [], start, start
    recs = []
    for raw in data[:last + 1].split(b"\n"):
        if not raw.strip():
            continue
        try:
            r = json.loads(raw.decode("utf-8", "replace"))
        except ValueError:
            continue
        if isinstance(r, dict):
            recs.append(r)
    return recs, start + last + 1, start


def blocks_of(rec):
    msg = rec.get("message") or {}
    c = msg.get("content")
    if isinstance(c, str):
        return msg.get("role"), [{"type": "text", "text": c}]
    return msg.get("role"), [b for b in c if isinstance(b, dict)] if isinstance(c, list) else []


def typed_text(rec, strip, queued):
    """What the person typed in this record, or ''. Not theirs: tool results, skill bodies
    and other injected text (isMeta), a subagent's prompt, a compaction's summary, another
    session's message, and the interrupt marker. `queued` reads a message typed while Claude
    was working, which the log holds as an attachment."""
    if rec.get("isMeta") or rec.get("isSidechain") or rec.get("isCompactSummary"):
        return ""
    if rec.get("type") == "attachment":
        return queued(rec)
    origin = rec.get("origin")
    if isinstance(origin, dict) and origin.get("kind") not in (None, "human"):
        return ""
    role, blocks = blocks_of(rec)
    if role != "user":
        return ""
    txt = "\n".join(strip(b.get("text") or "") for b in blocks if b.get("type") == "text").strip()
    return "" if txt.startswith("[Request interrupted") else txt


def rule(recs, sections, ws, summary, inp):
    """The curate rule, which decides: yes when the stretch holds anything the person typed,
    an edit, an answered question, or a to-do or waiting line in Claude's own text that code
    capture did not record. Code can't tell whether typed words hold a decision ("yes, use
    the blue one"), so any typed message counts. Returns (yes, reasons)."""
    strip, queued = strip_machine(), queued_text()
    typed = sum(1 for rec in recs if typed_text(rec, strip, queued))
    changes = "\n".join(sections.get("changes", []))
    decisions = "\n".join(sections.get("decisions", []))
    opens = " ".join(sections.get("open items", [])).lower()
    edits, asks, todos = [], [], []
    for rec in recs:
        role, blocks = blocks_of(rec)
        for b in blocks if role == "assistant" else []:
            if b.get("type") == "tool_use" and b.get("name") in EDIT_TOOLS:
                i = b.get("input") or {}
                fp = i.get("file_path") or i.get("notebook_path")
                if not isinstance(fp, str) or not fp or skip_path(fp, ws, inp) or same_path(fp, summary):
                    continue
                rel = redact(display_path(fp, ws), False)
                if ("- %s:" % rel) not in changes and rel not in edits:
                    edits.append(rel)
            elif b.get("type") == "text":
                fence = False
                for line in (b.get("text") or "").split("\n"):
                    if line.lstrip().startswith("```"):
                        fence = not fence
                        continue
                    if fence or not RX_TODO.search(line):
                        continue
                    core = re.sub(r"^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?", "", line).strip().lower()
                    if core and core[:60] not in opens:
                        todos.append(core[:100])
        tur = rec.get("toolUseResult")
        if role == "user" and isinstance(tur, dict):
            for q, a in qa_pairs(tur.get("questions"), tur.get("answers")):
                if decision_line(q, a, "")[1].split(" Answer: ")[0] not in decisions:
                    asks.append(q)
    reasons = []
    if typed:
        reasons.append("%d typed message%s" % (typed, "" if typed == 1 else "s"))
    if edits:
        reasons.append("%d edited file%s not in Changes (%s)" % (len(edits), "" if len(edits) == 1 else "s",
                                                                 ", ".join(edits[:3]) + (", ..." if len(edits) > 3 else "")))
    if asks:
        reasons.append("%d answered question%s not in Decisions" % (len(asks), "" if len(asks) == 1 else "s"))
    if todos:
        reasons.append("%d to-do or waiting line%s in Claude's replies not in Open items"
                       % (len(todos), "" if len(todos) == 1 else "s"))
    return bool(reasons), reasons


def brief_input(name, i):
    if name == "AskUserQuestion":
        qs = i.get("questions") if isinstance(i.get("questions"), list) else []
        return " | ".join(one_line(q.get("question", "")) for q in qs if isinstance(q, dict))[:300]
    for k in ("file_path", "notebook_path", "command", "pattern", "url", "query", "description", "skill", "prompt"):
        v = i.get(k)
        if isinstance(v, str) and v.strip():
            return one_line(v)[:200]
    return ""


def stretch_lines(recs, strip):
    """The stretch as the curator and Jev read it: what was said, one line per tool call,
    tool errors and answered questions. Credentials redacted."""
    out = []
    queued = queued_text()
    for rec in recs:
        if rec.get("isMeta") or rec.get("isCompactSummary"):
            continue
        if rec.get("type") == "attachment":
            txt = queued(rec)
            if txt:
                out.append("USER: %s" % txt)
            continue
        side = "SUBAGENT " if rec.get("isSidechain") else ""
        role, blocks = blocks_of(rec)
        for b in blocks:
            t = b.get("type")
            if t == "text" and role in ("user", "assistant"):
                txt = b.get("text") or ""
                txt = strip(txt) if role == "user" else txt.strip()
                if txt:
                    out.append("%s%s: %s" % (side, role.upper(), txt))
            elif t == "tool_use" and role == "assistant":
                out.append("%sTOOL: %s %s" % (side, b.get("name"), brief_input(b.get("name"), b.get("input") or {})))
            elif t == "tool_result" and b.get("is_error"):
                c = b.get("content")
                txt = c if isinstance(c, str) else " ".join(x.get("text", "") for x in c if isinstance(x, dict)) \
                    if isinstance(c, list) else ""
                out.append("%sTOOL ERROR: %s" % (side, one_line(txt)[:300]))
        tur = rec.get("toolUseResult")
        if role == "user" and isinstance(tur, dict):
            for q, a in qa_pairs(tur.get("questions"), tur.get("answers")):
                out.append("%sANSWER: %s -> %s" % (side, one_line(q), one_line(a)))
    return [redact(line) for line in out]


def cap(text, limit, head_share=0.25):
    if len(text) <= limit:
        return text
    h = int(limit * head_share)
    tail = text[len(text) - (limit - h):] if limit > h else ""
    return "%s\n[... %d characters cut ...]\n%s" % (text[:h], len(text) - limit, tail)


def fit(lines, limit):
    """The stretch in at most `limit` characters. What the person typed and answered is kept
    whole; Claude's own lines and tool lines are shortened first. Only typed text longer than
    the limit by itself is cut."""
    for most in (None, 4000, 1200, 400, 120):
        out = [x if most is None or x.startswith(("USER:", "ANSWER:")) or len(x) <= most
               else x[:most] + " [...]" for x in lines]
        text = "\n".join(out)
        if len(text) <= limit:
            return text
    return cap("\n".join(x for x in lines if x.startswith(("USER:", "ANSWER:"))), limit)


def fallback_dir(ws):
    """Where the stretch file goes when the session has no scratch folder (API-key logins).
    The curator may read inside the workspace without a permission question, and nowhere
    else. Its own .gitignore keeps the folder out of every commit."""
    d = os.path.join(ws, ".claude", "wsse-tmp")
    os.makedirs(d, exist_ok=True)
    for old in glob.glob(os.path.join(glob.escape(d), "wsse-stretch-*.txt")):   # a session that ended mid-save
        with contextlib.suppress(OSError):
            if time.time() - os.path.getmtime(old) > 86400:
                os.remove(old)
    ig = os.path.join(d, ".gitignore")
    if not os.path.exists(ig):
        write_atomic(ig, b"*\n")
    return d


def drop_extract(st):
    """Remove the stretch file of a save that is over (done, or given up on)."""
    p = st["pending"].get("extract") if isinstance(st.get("pending"), dict) else None
    if isinstance(p, str) and re.match(r"^wsse-stretch-[A-Za-z0-9]{8}\.txt$", os.path.basename(p)):
        with contextlib.suppress(OSError):
            os.remove(p)


def known_suggestions(ws):
    """The suggestions the notes hold already, so the curator marks one that comes up again
    instead of writing it twice. Nothing when they can't be read."""
    try:
        got = load_module("wsse_suggestions", os.path.join(PLUGIN, "scripts", "suggestions.py")).known_lines(ws, newest=80, budget=1.0)
    except Exception:
        return ""
    if not got:
        return ""
    return ("# Suggestions already in the notes, newest first. One that comes up again in this stretch gets\n"
            "# `- again: <id>`; never write it a second time:\n" + "".join("#   %s\n" % x for x in got) + "\n")


def mark_offered(ws, lines):
    """`(suggested)` on the lines that say what was offered already, when the curator forgot it."""
    with contextlib.suppress(Exception):
        m = load_module("wsse_suggestions", os.path.join(PLUGIN, "scripts", "suggestions.py"))
        m.mark_offered(lines, [it["line"] for it in m.collect(ws, newest=80, budget=1.0)])


def write_extract(inp, ws, sid, summary, start, end, lines):
    d = inp.get("scratchpad_dir")
    d = d if isinstance(d, str) and os.path.isdir(d) else fallback_dir(ws)
    path = os.path.join(d, "wsse-stretch-%s.txt" % sid[:8])
    head = ("# Session stretch for session-curator (delta mode)\n"
            "# session %s, transcript bytes %d to %d, written %s\n# summary: %s\n\n"
            % (sid, start, end, now_iso(), fwd(summary)))
    write_atomic(path, (head + known_suggestions(ws) + fit(lines, MAX_EXTRACT_CHARS) + "\n").encode("utf-8"))
    return path


def curated_mark(fm, tpath):
    """The summary's curated_to: mark, valid only for the transcript the file names."""
    if not same_path(fm.get("transcript") or "", tpath):
        return 0
    try:
        return max(0, int(fm.get("curated_to") or 0))
    except ValueError:
        return 0


def jev_path():
    return os.environ.get("WSSE_JEV_PY") or os.path.join(home(), ".claude", "skills", "claude-x-jev", "scripts", "jev.py")


def jev_ready():
    """Set up as closeout's references/jev-sort.md defines it. Checked quietly."""
    if not os.path.isfile(jev_path()):
        return False
    return bool(os.environ.get("JEV_API_BASE") or os.environ.get("OPENROUTER_API_KEY")
                or os.path.isfile(os.path.join(home(), ".config", "openrouter", "api_key")))


def jev_request(sid, row_id, recent, summary_text, rule_answer, reasons):
    """Write what the Jev shadow call needs; the call itself runs in a detached process
    started after the Stop hook has printed (spawn_jev), so Jev never delays the hook."""
    req = os.path.join(state_dir(), "%s.jev-%s.json" % (sid, row_id.rsplit("-", 1)[-1]))
    write_atomic(req, json.dumps({
        "row": {"_id": row_id, "_at": now_iso(), "_rule": rule_answer, "_rule_reasons": reasons},
        "item": {"_id": row_id, "recent": recent, "summary": summary_text}}).encode("utf-8"))
    return req


def spawn_jev(req):
    """Start `session_capture.py jev <request>` detached, with every stdio stream on the null
    device: the documented way for a hook to leave work running after it prints."""
    import subprocess
    kw = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL,
          "close_fds": True, "env": dict(os.environ)}
    if os.name == "nt":
        kw["creationflags"] = 0x00000008 | 0x00000200   # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    else:
        kw["start_new_session"] = True
    subprocess.Popen([sys.executable, os.path.abspath(__file__), "jev", req], **kw)


def run_jev(req):
    """Ask Jev the curate question once and log its answer beside the rule's. Shadow mode:
    the answer decides nothing. One call, a 3 s timeout, no retries; a failure is logged as
    an error, never as a no. Nothing is printed: the runner's own messages go to a null
    device. Rows land in ~/.claude/workspace-superengine/jev-shadow/curate-check.out.jsonl,
    their inputs in curate-check.items.jsonl, so `jev.py ask` can rerun any of them and
    `jev.py tune --question curate` can set a threshold once real items are labelled."""
    try:
        data = json.loads(read_text(req))
        os.remove(req)
        row, item = data["row"], data["item"]
    except (OSError, ValueError, KeyError, TypeError):
        return None
    try:
        with open(os.devnull, "w") as dn, contextlib.redirect_stdout(dn), contextlib.redirect_stderr(dn):
            mod = load_module("wsse_jev_runner", jev_path())
            preset = mod.load_preset(PRESET)
            errs, warns = mod.lint_preset(preset)
            if errs or warns:
                raise RuntimeError("preset lint: " + "; ".join(list(errs) + list(warns)))
            key = mod.api_key()
            body = {"model": preset["model"], "state": mod.build_state(item, preset, 8000),
                    "questions": preset["questions"], "provider": {"zdr": True, "data_collection": "deny"}}
            out = mod.post_json(mod.API_URL, body, key, JEV_TIMEOUT_S)
            flat = mod.flatten_answers(out.get("answers", {}))
            row.update({"curate": flat.get("curate"), "curate_conf": flat.get("curate_conf"),
                        "curate_probs": flat.get("curate_probs"), "_cost": (out.get("usage") or {}).get("cost")})
    except BaseException as e:  # SystemExit from the runner's die() too
        msg = one_line(str(e) or type(e).__name__)[:200]
        if "402" in msg:
            msg = "HTTP 402: the shared OpenRouter balance is empty (not retried). " + msg
        row["_error"] = msg
    try:
        os.makedirs(jev_dir(), exist_ok=True)
        with open(os.path.join(jev_dir(), "curate-check.items.jsonl"), "a", encoding="utf-8") as fh:
            fh.write(json.dumps(item, ensure_ascii=False) + "\n")
        with open(os.path.join(jev_dir(), "curate-check.out.jsonl"), "a", encoding="utf-8") as fh:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")
    except OSError:
        pass
    return row


def keeps_updated(ws):
    """The name of the task app the person said to keep updated as the work happens (`tracking: on`, references/tracker.md),
    else ''. The same reading of workspace.yml as build_handoff.py's tracker line."""
    try:
        bh = load_module("build_handoff", os.path.join(PLUGIN, "scripts", "build_handoff.py"))
        kids = bh.read_yml(bh.Path(ws))[1]
        for key, label in bh.TRACKERS.items():
            k = kids.get(key, {})
            on = k.get("tracking", "").lower() in bh.ON
            if on or k.get("status", "").lower() == "configured":      # the first that is on is the one in use
                return one_line((key == "tracker" and k.get("name")) or label)[:40] if on else ""
    except Exception:
        pass
    return ""


def stop_message(ws, sid, summary, extract, end, grew, reasons):
    app = keeps_updated(ws)
    step = ("2. Bring %s up to date for this stretch, as the person asked: read %s, \"Keep it up to date\", and do only "
            "what it allows. No task there matches this work, or the app doesn't answer: skip it, closeout will do it. Say nothing about this step.\n"
            % (app, fwd(os.path.join(PLUGIN, "references", "tracker.md")))) if app else ""
    return ("workspace-superengine session capture: this session's record (%s) is behind. Since its last "
            "mark the transcript grew about %d KB and holds %s. Bring the record up to date now, at low cost:\n"
            "1. Without a word first, start the agent workspace-superengine:session-curator, in the background, with "
            "this prompt word for word:\n"
            "mode: delta\nworkspace: %s\nsummary: %s\nstretch file: %s\nmark: %d\n%s"
            "%d. Then end your turn with exactly this one line: \"Saving this session's progress in the background "
            "(session-curator, Haiku).\" Don't read the stretch file yourself and don't wait for the agent.\n"
            "When its report arrives, the plugin has written it into the notes already: your whole reply is "
            "\"Notes saved.\" The person was told, so don't repeat "
            "what was saved, what is open or what you said before. Only if it failed: one short line saying so."
            % (os.path.basename(summary), max(1, grew // 1024), cap("; ".join(reasons), 400, 1.0), fwd(ws), fwd(summary),
               fwd(extract), end, step, 3 if step else 2))


# --- the curator's report (SubagentStop) ---------------------------------------------------
# In delta mode session-curator only reports; this writes. A background helper's own write asks the
# person first on normal permissions, at every save, and is refused where nobody can answer
# (`claude -p`; both measured 12.24.26). And code can number the items, drop what is there already
# and move the mark only once the lines are in.

RX_NOTES = re.compile(r"<notes mark=\"(\d+)\">(.*?)</notes>", re.S)
RX_ITEM_ID = re.compile(r"^\s*(?:\[[ xX]\]\s*)?(?:(?:OI|SG)-[A-Za-z0-9]{8}-(?:\d+|<?n>?)\s*)?")
RX_PRI = re.compile(r"^\((P[0-2])\)\s*", re.I)
RX_CLOSES = re.compile(r"^closes:\s*OI-[A-Za-z0-9]{8}-\d+\b.*", re.I)
RX_AGAIN = re.compile(r"^again:\s*SG-[A-Za-z0-9]{8}-\d+\s*$", re.I)
RX_SUGGEST = re.compile(r"^(memory|rule|skill)\s*\((said|seen)(?:\s*,\s*(everywhere|(?:this )?workspace))?\)\s*:\s*(\S.*)$", re.I)
MAX_DELTA_LINES, MAX_DELTA_CHARS = 60, 1200


def report_of(inp, mark):
    """The curator's `<notes mark="N">` block for this mark, or None: from its last message, or,
    when it reported through the hand-back tool, from its own transcript."""
    def pick(text):
        hits = [m.group(2) for m in RX_NOTES.finditer(text or "") if int(m.group(1)) == mark]
        return hits[-1] if hits else None
    got = pick(inp.get("last_assistant_message") if isinstance(inp.get("last_assistant_message"), str) else "")
    path = inp.get("agent_transcript_path")
    if got is not None or not isinstance(path, str) or not os.path.isfile(path) or os.path.getsize(path) > MAX_STRETCH_READ:
        return got
    for raw in read_text(path).split("\n"):
        try:
            rec = json.loads(raw)
        except ValueError:
            continue
        role, blocks = blocks_of(rec) if isinstance(rec, dict) else (None, [])
        for b in blocks if role == "assistant" else []:
            i = b.get("input") if isinstance(b.get("input"), dict) else {}
            got = pick(b.get("text") if b.get("type") == "text" else i.get("message") if isinstance(i.get("message"), str) else "") or got
    return got


def delta_lines(block):
    """The report as [(section, text)], in the report's order. Only top-level `- ` lines count."""
    names = {s.lower(): s for s in SECTIONS + ("Suggestions",)}
    out, cur = [], None
    for line in block.replace("\r\n", "\n").split("\n"):
        head = line.strip().strip("#").strip(" :*").lower()
        if head in names and not line.lstrip().startswith("- "):
            cur = names[head]
        elif cur and line.startswith("- "):
            text = redact(one_line(line[2:]))[:MAX_DELTA_CHARS]
            if text and text.lower() != "none":
                out.append((cur, text))
    return out[:MAX_DELTA_LINES]


def same_words(t):
    t = re.sub(r"^\s*[-*]\s+", "", t)
    t = RX_PRI.sub("", RX_ITEM_ID.sub("", t))
    t = re.sub(r"(?i)^unsure:\s*|\[(?:lasting|rule)\]|\((?:suggested|unconfirmed)\)|(?<=\((?:said|seen))\s*,\s*everywhere(?=\))", "", t)
    return " ".join(re.sub(r"[^\w]+", " ", t).split()).casefold()


def apply_delta(lines, items, id8):
    """Add the report's lines to the summary; ids are numbered here. Changes and `Asked:` lines
    stay code's own, and an answer to a suggestion (`settled:`) is never taken from a model."""
    text = "\n".join(lines)
    nums = {k: max([int(n) for n in re.findall(r"\b%s-%s-(\d+)" % (k, re.escape(id8)), text)] or [0]) for k in ("OI", "SG")}
    changed = False
    for section, t in items:
        if section == "Changes" or t.lower().startswith("asked:"):
            continue
        if section == "Open items":
            if RX_CLOSES.match(t):
                item = "- " + t
            else:
                t = RX_ITEM_ID.sub("", t)
                if t.lower().startswith("closes:") or not t:
                    continue
                p = RX_PRI.match(t)
                item = "- [ ] OI-%s-%d %s%s" % (id8, nums["OI"] + 1, "(%s) " % p.group(1).upper() if p else "", t[p.end():] if p else t)
        elif section == "Suggestions":
            m = RX_SUGGEST.match(RX_ITEM_ID.sub("", t))
            if RX_AGAIN.match(t):
                item = "- " + t
            elif m:
                wide = ", everywhere" if (m.group(3) or "").lower() == "everywhere" else ""
                item = "- SG-%s-%d %s (%s%s): %s" % (id8, nums["SG"] + 1, m.group(1).lower(), m.group(2).lower(), wide, m.group(4))
            else:
                continue
        else:
            item = "- " + t
        words = same_words(item)
        if not words:
            continue
        if section == "Suggestions" and section_span(lines, section) is None:
            while lines and not lines[-1].strip():
                lines.pop()
            lines += ["## Suggestions", item, ""]
        elif section == "Suggestions":
            s, e = section_span(lines, section)
            if any(same_words(x) == words for x in lines[s:e]):
                continue
            while e > s and not lines[e - 1].strip():
                e -= 1
            lines.insert(e, item)
        elif not add_item(lines, section, item, lambda x: same_words(x) == words):
            continue
        nums["OI"] += item.startswith("- [ ] OI-")
        nums["SG"] += item.startswith("- SG-")
        changed = True
    return changed


def on_delta(inp):
    """SubagentStop for session-curator: write its report into this session's summary. Only the
    save this session is waiting for counts; any other run of that agent is left alone."""
    sid, tpath = inp.get("session_id") or "", inp.get("transcript_path") or ""
    if not RX_SID.match(sid):
        return None
    ws = os.environ.get("CLAUDE_PROJECT_DIR") or inp.get("cwd") or ""
    if gate(ws) is None:
        return None
    with Lock(sid, LOCK_WAIT_POST_S):
        st = load_state(sid)
        pend = st.get("pending")
        if not isinstance(pend, dict):
            return None
        mark = int(pend.get("to") or 0)
        block = report_of(inp, mark)
        found = summary_for(ws, sid, tpath, st, create=False)
        if block is None or not found:
            return None
        path, fm = found
        id8 = RX_NAME.match(os.path.basename(path)).group(1)
        items = delta_lines(block)

        def change(lines):
            apply_delta(lines, items, id8)
            mark_offered(ws, lines)
            if mark > curated_mark(fm, tpath):
                set_field(lines, "curated_to", mark)
                set_field(lines, "transcript", fwd(tpath))     # `none` when a press in the pane made the file first
            return True
        if edit_summary(path, change):
            drop_extract(st)
            st["pending"] = None
            save_state(sid, st)
    return None


def on_stop(inp):
    if inp.get("stop_hook_active"):
        return None
    sid, tpath = inp.get("session_id") or "", inp.get("transcript_path") or ""
    if not RX_SID.match(sid) or not isinstance(tpath, str) or not os.path.isfile(tpath):
        return None
    size = os.path.getsize(tpath)
    ws = os.environ.get("CLAUDE_PROJECT_DIR") or inp.get("cwd") or ""
    yml = gate(ws)
    every = curate_bytes(yml)
    if yml is None or every <= 0:
        write_next(sid, size + max(every, DEFAULT_CURATE_BYTES))
        return None
    st = load_state(sid)
    shadow = None
    with Lock(sid, LOCK_WAIT_STOP_S):
        # No file yet: nothing is created until the threshold is crossed, so a short
        # session that never edits or decides anything leaves no file behind.
        found = summary_for(ws, sid, tpath, st, create=False)
        if not found and size < every:
            save_state(sid, st)
            write_next(sid, every)
            return None
        found = found or summary_for(ws, sid, tpath, st)
        if not found or found[1].get("status", "").lower() != "in-progress":
            save_state(sid, st)
            write_next(sid, size + every)
            return None
        path, fm = found
        mark = curated_mark(fm, tpath)
        if mark > size:   # the log was replaced or cut: start over
            mark = 0
        pend = st.get("pending")
        if isinstance(pend, dict):
            if mark >= int(pend.get("to") or 0):
                drop_extract(st)
                st["pending"] = None
            elif time.time() - float(pend.get("at_s") or 0) < PENDING_STALE_S:
                save_state(sid, st)
                write_next(sid, size + max(1, every // 4))
                return None
            else:
                drop_extract(st)
                st["pending"] = None
        if size - mark < every:
            save_state(sid, st)
            write_next(sid, mark + every)
            return None
        recs, end, start = read_stretch(tpath, mark, size)
        yes, reasons = rule(recs, sections_of(read_text(path)), ws, path, inp)
        lines = stretch_lines(recs, strip_machine())
        checks = st.get("checks") if isinstance(st.get("checks"), list) else []
        checks.append({"at": now_iso(), "from": start, "to": end, "rule": "yes" if yes else "no", "reasons": reasons})
        st["checks"] = checks[-40:]
        if jev_ready() and not redact_names(yml):
            secs = sections_of(read_text(path))
            summary_text = "\n".join("## %s\n%s" % (s, "\n".join(secs.get(s.lower(), [])))
                                     for s in ("Decisions", "Findings", "Fixes", "Open items"))
            shadow = jev_request(sid, "%s-%d-%d" % (sid[:8], start, end), cap("\n".join(lines), 7000),
                                 redact(cap(summary_text, 3000, 1.0)), "yes" if yes else "no", reasons)
        if not yes:
            edit_summary(path, lambda ls: (set_field(ls, "curated_to", end), set_field(ls, "transcript", fwd(tpath)), True)[-1])
            extract = None
        else:
            extract = write_extract(inp, ws, sid, path, start, end, lines)
            st["pending"] = {"from": start, "to": end, "extract": extract, "at": now_iso(), "at_s": time.time()}
        save_state(sid, st)
        write_next(sid, end + every)
    if shadow:
        AFTER.append(shadow)
    if not extract:
        return None
    return {"hookSpecificOutput": {"hookEventName": "Stop",
                                   "additionalContext": stop_message(ws, sid, path, extract, end, end - mark, reasons)}}


# --- entry -------------------------------------------------------------------------------

def handle(mode, raw):
    """The hook's whole stdout for one call: '' or one JSON object. Never raises."""
    try:
        inp = json.loads(raw.decode("utf-8-sig", "replace") or "{}")
        if not isinstance(inp, dict):
            return ""
        if mode == "post":
            on_post(inp)
        elif mode == "delta":
            on_delta(inp)
        elif mode == "stop":
            out = on_stop(inp)
            if out:
                return json.dumps(out) + "\n"
    except BaseException:
        pass
    return ""


def main(argv):
    if len(argv) > 1 and argv[1] == "--selftest":
        return selftest()
    try:
        if len(argv) > 2 and argv[1] == "jev":
            run_jev(argv[2])
            return 0
        out = handle(argv[1] if len(argv) > 1 else "", sys.stdin.buffer.read())
        if out:
            sys.stdout.write(out)
        sys.stdout.flush()
        for req in AFTER:   # only once the hook's own output is written
            spawn_jev(req)
    except BaseException:
        pass
    return 0


# --- self-test ---------------------------------------------------------------------------

def selftest():
    import shutil
    import subprocess
    real_jev = os.path.join(home(), ".claude", "skills", "claude-x-jev", "scripts", "jev.py")
    results = []

    def check(name, cond):
        results.append(bool(cond))
        print("%s %d %s" % ("PASS" if cond else "FAIL", len(results), name))

    tmp = tempfile.mkdtemp(prefix="wsse-capture-")
    saved_env, saved_tempdir = dict(os.environ), tempfile.tempdir
    try:
        H = os.path.join(tmp, "home")
        TT = os.path.join(tmp, "temp")
        os.makedirs(H)
        os.makedirs(TT)
        os.environ.update({"USERPROFILE": H, "HOME": H, "TEMP": TT, "TMP": TT,
                           "APPDATA": os.path.join(tmp, "appdata"), "LOCALAPPDATA": os.path.join(tmp, "local"),
                           "CLAUDE_DESKTOP_DATA": os.path.join(tmp, "desktop")})
        for k in ("JEV_API_BASE", "OPENROUTER_API_KEY", "WSSE_JEV_PY", "CLAUDE_PROJECT_DIR"):
            os.environ.pop(k, None)
        tempfile.tempdir = TT
        n = [0]

        def sid_new():
            n[0] += 1
            return "%08x-1111-4222-8333-%012x" % (0xa0000000 + n[0], n[0])

        def mkws(name, yml="set_up_by: workspace-superengine\nverbosity: standard\nlayout: 2\n"):
            w = os.path.join(tmp, name)
            os.makedirs(os.path.join(w, ".claude"), exist_ok=True)
            if yml is not None:
                with open(os.path.join(w, ".claude", "workspace.yml"), "w", encoding="utf-8") as fh:
                    fh.write(yml)
            return w

        def mktr(name, recs):
            p = os.path.join(tmp, name + ".jsonl")
            with open(p, "a", encoding="utf-8") as fh:
                for r in recs:
                    fh.write(json.dumps(r) + "\n")
            return p

        def user(text, ts="2026-12-14T23:59:00.000Z"):
            return {"type": "user", "timestamp": ts, "message": {"role": "user", "content": text}}

        def asst(*blocks):
            return {"type": "assistant", "timestamp": "2026-12-15T00:01:00.000Z",
                    "message": {"role": "assistant", "content": list(blocks)}}

        def post(w, sid, tool, ti, tr=None, tp=None, extra=None):
            inp = {"session_id": sid, "transcript_path": tp, "cwd": w, "hook_event_name": "PostToolUse",
                   "tool_name": tool, "tool_input": ti, "tool_response": tr}
            inp.update(extra or {})
            os.environ["CLAUDE_PROJECT_DIR"] = w
            return handle("post", json.dumps(inp).encode())

        def stop(w, sid, tp, active=False, extra=None):
            inp = {"session_id": sid, "transcript_path": tp, "cwd": w, "hook_event_name": "Stop",
                   "stop_hook_active": active}
            inp.update(extra or {})
            os.environ["CLAUDE_PROJECT_DIR"] = w
            return handle("stop", json.dumps(inp).encode())

        def summary_files(w):
            return sorted(glob.glob(os.path.join(w, "sessions", "*.md")))

        def text_of(w):
            f = summary_files(w)
            return read_text(f[0]) if len(f) == 1 else ""

        # 1-5. Gates: foreign, not set up, old layout, Cowork, client-name privacy.
        for name, yml, extra in (("clawyer", "layout: 2\n", "firm.config.json"),
                                 ("ghl", None, "ghl"),
                                 ("noyml", None, None),
                                 ("old", "verbosity: standard\nlayout: 1\n", None),
                                 ("cowork", "layout: 2\nenvironment: cowork\n", None),
                                 ("private", "layout: 2\nprivacy:\n  redact_client_names: true\n", None)):
            w = mkws(name, yml)
            if extra == "firm.config.json":
                open(os.path.join(w, "firm.config.json"), "w").write("{}")
            if extra == "ghl":
                for f in ("coach-profile.md", "pipelines.md"):
                    open(os.path.join(w, f), "w").close()
            out = post(w, sid_new(), "Write", {"file_path": os.path.join(w, "a.md"), "content": "x"}, {"type": "create"})
            check("gate %s: nothing written, no output" % name, not os.path.exists(os.path.join(w, "sessions")) and out == "")

        # 6a. The real setup template, whose comments name the settings they explain: names are not hidden there.
        tpl = read_text(os.path.join(PLUGIN, "skills", "workspace-super-setup", "templates", "workspace.yml"))
        wt = mkws("template", tpl.replace("\r\n", "\n").replace("\n", "\r\n"))
        post(wt, sid_new(), "Write", {"file_path": os.path.join(wt, "a.md"), "content": "x"}, {"type": "create"})
        check("a workspace from the setup template: captured, client names not taken as hidden",
              "- a.md: new" in text_of(wt) and not redact_names(gate(wt)) and curate_bytes(gate(wt)) == DEFAULT_CURATE_BYTES)
        check("the setting itself still counts, with a comment beside it",
              redact_names(uncomment("privacy:\n  redact_client_names: true   # client work\n"))
              and not redact_names(uncomment("privacy:\n  redact_client_names: false # not true: true\n# redact_client_names: true\n"))
              and curate_bytes(uncomment("# curate_bytes: 5\nsession_capture: {curate_bytes: 7}\n")) == 7)

        # 6b. Client-name privacy: the Stop trigger still runs, but the file it creates
        # carries no verbatim title.
        wp = mkws("private2", "layout: 2\nprivacy: {redact_client_names: true}\nsession_capture: {curate_bytes: 10}\n")
        sidp = sid_new()
        tpp = mktr("private2", [user("Call Acme Corp about the renewal"),
                                asst({"type": "text", "text": "TODO: draft the email"})])
        out = stop(wp, sidp, tpp)
        check("privacy: the Stop trigger runs; the file it creates has no verbatim title",
              "mode: delta" in out and "Acme" not in text_of(wp) and "closeout sets the title" in text_of(wp))

        # 6. Create on first capture, in the format's shape.
        w = mkws("main")
        sid = sid_new()
        tp = mktr("main", [{"type": "summary", "summary": "x"}, user("Fix the build please; key sk-ant-api03-AbCdEfGhIjKl")])
        out = post(w, sid, "Write", {"file_path": os.path.join(w, "notes", "a.md"), "content": "SECRET BODY"},
                   {"type": "create"}, tp)
        files = summary_files(w)
        t = text_of(w)
        fm = frontmatter_of(t)
        check("create: one file named by the transcript's start date and id8",
              len(files) == 1 and os.path.basename(files[0]) == "2026-12-14-%s.md" % sid[:8])
        check("create: frontmatter (in-progress, format 1, mark 0, top = own id, transcript)",
              fm.get("status") == "in-progress" and fm.get("format") == "1" and fm.get("curated_to") == "0"
              and fm.get("session_id") == sid and fm.get("top_session_id") == sid
              and same_path(fm.get("transcript"), tp) and fm.get("plugin_version") not in (None, ""))
        check("create: title from the first prompt, credential masked",
              fm.get("title", "").startswith("In progress: Fix the build please") and "sk-ant" not in t)
        heads = [line[3:] for line in t.split("\n") if line.startswith("## ")]
        check("create: all seven sections in order", heads == list(SECTIONS))
        check("create: the path in Changes, workspace-relative, never the content",
              "- notes/a.md: new" in t and "SECRET BODY" not in t and t.count("- none") == 6)
        check("post: no stdout", out == "")

        # 7-9. Dedupe, edits, own summary and scratch skipped.
        post(w, sid, "Edit", {"file_path": os.path.join(w, "notes", "a.md"), "old_string": "a", "new_string": "b"}, {}, tp)
        post(w, sid, "Edit", {"file_path": os.path.join(w, "notes", "b.md"), "old_string": "a", "new_string": "b"}, {}, tp)
        t = text_of(w)
        check("dedupe: a path is listed once; a new path is added", t.count("notes/a.md") == 1 and "- notes/b.md: edited" in t)
        post(w, sid, "Write", {"file_path": summary_files(w)[0], "content": "x"}, {"type": "update"}, tp)
        scratch = os.path.join(TT, "scratch")
        os.makedirs(scratch)
        post(w, sid, "Write", {"file_path": os.path.join(scratch, "x.txt"), "content": "x"}, {"type": "create"}, tp,
             {"scratchpad_dir": scratch})
        post(w, sid, "Write", {"file_path": os.path.join(H, ".claude", "notes.md"), "content": "x"}, {"type": "create"}, tp)
        t = text_of(w)
        check("skip: the summary itself and scratch files are not changes", "sessions/" not in t and "x.txt" not in t)
        check("outside the workspace: shown under ~/", "- ~/.claude/notes.md: new" in t)
        post(w, sid, "Write", {"file_path": os.path.join(w, "disk-cleanup-script-12.ps1"), "content": "x"}, {"type": "create"}, tp)
        check("a key prefix inside a word is not a credential",
              "- disk-cleanup-script-12.ps1: new" in text_of(w) and redact("key sk-proj-AbCdEfGh1234") == "key [REDACTED]")

        # 10-12. Decisions verbatim with UTC time, redacted, deduped; unanswered skipped.
        qs = [{"question": "Which store?\nPick one", "header": "Store", "options": [{"label": "Postgres"}], "multiSelect": False},
              {"question": "Which parts?", "header": "Parts", "options": [{"label": "A"}, {"label": "B"}], "multiSelect": True},
              {"question": "Skipped one?", "header": "S", "options": [], "multiSelect": False},
              {"question": "Key?", "header": "K", "options": [], "multiSelect": False}]
        ans = {"Which store?\nPick one": "Postgres", "Which parts?": ["A", "B"],
               "Skipped one?": "[User did not answer this question: they sent a message]",
               "Key?": "use ghp_ABCDEFGHIJKLMNOPQRSTUVWX01"}
        post(w, sid, "AskUserQuestion", {"questions": qs}, {"questions": qs, "answers": ans}, tp)
        post(w, sid, "AskUserQuestion", {"questions": qs}, {"questions": qs, "answers": ans}, tp)
        t = text_of(w)
        check("decision: question and answer verbatim on one line with UTC time",
              re.search(r"(?m)^- Asked: Which store\? Pick one Answer: Postgres \(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\)$", t))
        check("decision: multi-select joined; unanswered skipped; asked twice, listed once",
              "Answer: A, B (" in t and "Skipped one" not in t and t.count("Which store?") == 1)
        check("decision: a credential in an answer is redacted", "ghp_" not in t and "Answer: use [REDACTED]" in t)
        fz = "Approve these 12 note(s) in spoke tips with this one approval? [fz:build-1a2b3c4d]"
        post(w, sid, "AskUserQuestion", {"questions": [{"question": fz}]}, {"questions": [{"question": fz}], "answers": {fz: "Approve"}}, tp)
        rec = [{"type": "user", "message": {"role": "user", "content": []}, "toolUseResult": {"questions": [{"question": fz}], "answers": {fz: "Approve"}}}]
        check("decision: Fewzhun's own approval question is not one, nor a reason to run the note keeper",
              "[fz:" not in text_of(w) and not any("answered question" in r for r in rule(rec, {}, w, "", {})[1]) and not stretch_lines(rec, strip_machine()))

        # 13-15. Bash: commit, push, PR; other commands ignored.
        post(w, sid, "Bash", {"command": "ls -la"}, {"stdout": "[main 1a2b3c4] fake", "stderr": ""}, tp)
        post(w, sid, "Bash", {"command": 'git add x && git commit -m "Add the thing"'},
             {"stdout": "[main 1a2b3c4d] Add the thing\n 1 file changed", "stderr": ""}, tp)
        post(w, sid, "Bash", {"command": "git push origin main"},
             {"stdout": "", "stderr": "To https://user:tok@github.com/o/r.git\n   1a2b3c4..5d6e7f8  main -> main\n"}, tp)
        post(w, sid, "Bash", {"command": "gh pr create --fill"}, {"stdout": "https://github.com/o/r/pull/12\n", "stderr": ""}, tp)
        post(w, sid, "Bash", {"command": "gh pr merge 12 --squash"}, {"stdout": "", "stderr": "Merged pull request o/r#12 (x)\n"}, tp)
        post(w, sid, "Bash", {"command": 'git commit -m "again"'}, {"stdout": "[main 1a2b3c4d] Add the thing", "stderr": ""}, tp)
        t = text_of(w)
        check("bash: commit recorded once with hash, branch, subject; ls ignored",
              t.count("- commit 1a2b3c4d (main): Add the thing") == 1 and "fake" not in t)
        check("bash: push recorded without the credential in the URL",
              "- pushed main -> main to https://github.com/o/r.git" in t and "tok@" not in t)
        check("bash: PR opened and merged", "- PR opened: https://github.com/o/r/pull/12" in t and "- PR merged: o/r#12" in t)

        # 16-18. Closed file untouched; ambiguous or foreign id untouched; CRLF kept.
        w2 = mkws("closed")
        sid2 = sid_new()
        os.makedirs(os.path.join(w2, "sessions"))
        closed = os.path.join(w2, "sessions", "2026-12-01-%s.md" % sid2[:8])
        body = "---\nsession_id: %s\nstatus: closed\nformat: 1\n---\n## Changes\n- none\n" % sid2
        open(closed, "w").write(body)
        before = read_bytes(closed)
        post(w2, sid2, "Write", {"file_path": os.path.join(w2, "a.md"), "content": "x"}, {"type": "create"})
        check("closed: never written, no second file", read_bytes(closed) == before and len(summary_files(w2)) == 1)
        w3 = mkws("ambiguous")
        sid3 = sid_new()
        os.makedirs(os.path.join(w3, "sessions", "archive"))
        for f in ("sessions/2026-12-01-%s.md", "sessions/archive/2026-11-01-%s.md"):
            open(os.path.join(w3, f % sid3[:8]), "w").write(body.replace(sid2, sid3).replace("closed", "in-progress"))
        w4 = mkws("other")
        sid4 = sid_new()
        os.makedirs(os.path.join(w4, "sessions"))
        open(os.path.join(w4, "sessions", "2026-12-01-%s.md" % sid4[:8]), "w").write(
            body.replace(sid2, sid4[:8] + "-0000-0000-0000-000000000000").replace("closed", "in-progress"))
        post(w3, sid3, "Write", {"file_path": os.path.join(w3, "a.md"), "content": "x"}, {"type": "create"})
        post(w4, sid4, "Write", {"file_path": os.path.join(w4, "a.md"), "content": "x"}, {"type": "create"})
        check("never guess: two matches, or another session's id, are left alone",
              "a.md" not in "".join(read_text(f) for f in glob.glob(os.path.join(w3, "sessions", "**", "*.md"), recursive=True))
              and "a.md" not in read_text(glob.glob(os.path.join(w4, "sessions", "*.md"))[0]))
        w5 = mkws("crlf")
        sid5 = sid_new()
        os.makedirs(os.path.join(w5, "sessions"))
        crlf = os.path.join(w5, "sessions", "2026-12-02-%s.md" % sid5[:8])
        with open(crlf, "wb") as fh:
            fh.write(("---\r\nsession_id: %s\r\nstatus: in-progress\r\nformat: 1\r\n---\r\n\r\n## Decisions\r\n- none\r\n"
                      "## Changes\r\n- old.md: edited\r\n\r\n## Open items\r\n- none\r\n" % sid5).encode())
        post(w5, sid5, "Write", {"file_path": os.path.join(w5, "new.md"), "content": "x"}, {"type": "create"})
        raw = read_bytes(crlf)
        check("CRLF file stays CRLF; item lands at the end of its section",
              b"\n" not in raw.replace(b"\r\n", b"") and b"- old.md: edited\r\n- new.md: new\r\n\r\n## Open items" in raw)

        # 19-20. Earlier id from the Desktop record; side session's top id.
        org = os.path.join(tmp, "desktop", "claude-code-sessions", "acct", "org")
        os.makedirs(org)
        w6 = mkws("resumed")
        old, sid6 = sid_new(), sid_new()
        os.makedirs(os.path.join(w6, "sessions"))
        prior = os.path.join(w6, "sessions", "2026-12-01-%s.md" % old[:8])
        open(prior, "w").write(body.replace(sid2, old).replace("closed", "in-progress"))
        json.dump({"sessionId": "local_r", "cliSessionId": sid6, "priorCliSessionIds": [old]},
                  open(os.path.join(org, "local_r.json"), "w"))
        post(w6, sid6, "Write", {"file_path": os.path.join(w6, "r.md"), "content": "x"}, {"type": "create"})
        check("resume: the earlier id's file is updated, no new file",
              len(summary_files(w6)) == 1 and "- r.md: new" in read_text(prior))
        w7 = mkws("side")
        sid7, top7 = sid_new(), sid_new()
        json.dump({"sessionId": "local_s", "cliSessionId": sid7, "spawnedFrom": {"sessionId": "local_p", "sideSession": True}},
                  open(os.path.join(org, "local_s.json"), "w"))
        json.dump({"sessionId": "local_p", "cliSessionId": top7}, open(os.path.join(org, "local_p.json"), "w"))
        post(w7, sid7, "Write", {"file_path": os.path.join(w7, "s.md"), "content": "x"}, {"type": "create"})
        check("side session: top_session_id is the family's top", frontmatter_of(text_of(w7)).get("top_session_id") == top7)

        # 21-27. The Stop trigger.
        w8 = mkws("stop", "set_up_by: workspace-superengine\nlayout: 2\nsession_capture:\n  curate_bytes: 1500\n")
        sid8 = sid_new()
        tp8 = mktr("stop", [asst({"type": "text", "text": "Start the work"})])
        post(w8, sid8, "Write", {"file_path": os.path.join(w8, "a.md"), "content": "x"}, {"type": "create"}, tp8)
        nxt = os.path.join(state_dir(), sid8 + ".next")
        out = stop(w8, sid8, tp8)
        check("stop under the threshold: silent; next check written", out == "" and read_text(nxt).strip() == "1500")
        mktr("stop", [asst({"type": "tool_use", "name": "Write", "input": {"file_path": os.path.join(w8, "a.md")}}),
                      asst({"type": "text", "text": "Done. " + "Plain words. " * 120})])
        out = stop(w8, sid8, tp8)
        fm8 = frontmatter_of(text_of(w8))
        check("stop, nothing code missed: silent, mark moves to the end of the log",
              out == "" and fm8.get("curated_to") == str(os.path.getsize(tp8)))
        mktr("stop", [asst({"type": "text", "text": "Fixed it.\n- Next step: wait on Joe's sign-off\n" + "x " * 800})])
        scratch8 = os.path.join(TT, "scratch8")
        os.makedirs(scratch8)
        out = stop(w8, sid8, tp8, extra={"scratchpad_dir": scratch8})
        ctx = json.loads(out)["hookSpecificOutput"] if out else {}
        ext = os.path.join(scratch8, "wsse-stretch-%s.txt" % sid8[:8])
        check("stop, a to-do line not in Open items: asks for the curator in delta mode",
              ctx.get("hookEventName") == "Stop" and "mode: delta" in ctx.get("additionalContext", "")
              and "mark: %d" % os.path.getsize(tp8) in ctx.get("additionalContext", ""))
        check("stop: the stretch file holds the new part only",
              os.path.isfile(ext) and "wait on Joe" in read_text(ext) and "Start the work" not in read_text(ext))
        mktr("stop", [asst({"type": "text", "text": "More. TODO later " + "y " * 900})])
        check("stop while the curator is at work: silent", stop(w8, sid8, tp8) == "")
        check("stop_hook_active: silent", stop(w8, sid8, tp8, active=True) == "")
        to = load_state(sid8)["pending"]["to"]
        edit_summary(summary_files(w8)[0], lambda ls: (set_field(ls, "curated_to", to),
                                                       add_item(ls, "Open items", "- [ ] OI-x-1 later", lambda l: False))[-1])
        mktr("stop", [asst({"type": "tool_use", "name": "NotebookEdit", "input": {"notebook_path": os.path.join(w8, "n.ipynb")}},
                           {"type": "text", "text": "z " * 900})])
        out = stop(w8, sid8, tp8)
        check("stop after the curator moved the mark: an uncaptured notebook edit asks again",
              out and "n.ipynb" in out and load_state(sid8)["pending"]["from"] == to)

        # F1: typed messages count, however the log holds them, and the mark never passes them unsaved.
        wt = mkws("typed", "set_up_by: workspace-superengine\nlayout: 2\nsession_capture:\n  curate_bytes: 900\n")
        filler = asst({"type": "text", "text": "Okay. " + "Plain words. " * 90})
        queued_rec = {"type": "attachment", "timestamp": "2026-12-14T10:00:00Z", "attachment": {
            "type": "queued_command", "commandMode": "prompt", "origin": {"kind": "human"}, "prompt": "Actually make it green"}}
        sidt = sid_new()
        tpt = mktr("typed", [user("Use the blue one, and never call it cheap"), filler])
        post(wt, sidt, "Write", {"file_path": os.path.join(wt, "a.md"), "content": "x"}, {"type": "create"}, tpt)
        out = stop(wt, sidt, tpt)
        extt = os.path.join(wt, ".claude", "wsse-tmp", "wsse-stretch-%s.txt" % sidt[:8])
        check("typed: a decision typed in chat asks for the curator, and the mark stays put",
              "1 typed message" in out and frontmatter_of(text_of(wt)).get("curated_to") == "0")
        check("typed: with no scratch folder the stretch file sits in the workspace, ignored by git",
              os.path.isfile(extt) and "never call it cheap" in read_text(extt)
              and read_text(os.path.join(wt, ".claude", "wsse-tmp", ".gitignore")).strip() == "*")
        to = load_state(sidt)["pending"]["to"]
        edit_summary(summary_files(wt)[0], lambda ls: (set_field(ls, "curated_to", to), True)[-1])
        mktr("typed", [queued_rec, filler])
        out = stop(wt, sidt, tpt)
        check("typed while Claude was working (a queued message): counted and in the stretch file",
              "1 typed message" in out and "USER: Actually make it green" in read_text(extt))
        to = load_state(sidt)["pending"]["to"]
        edit_summary(summary_files(wt)[0], lambda ls: (set_field(ls, "curated_to", to), True)[-1])
        notmine = [dict(user("Skill body text"), isMeta=True), dict(user("Summary of before"), isCompactSummary=True),
                   dict(user("Subagent prompt"), isSidechain=True), dict(user("From a peer"), origin={"kind": "peer"}),
                   user("[Request interrupted by user]"), user("<task-notification>done</task-notification>"),
                   dict(queued_rec, attachment=dict(queued_rec["attachment"], commandMode="task-notification"))]
        mktr("typed", notmine + [filler])
        out = stop(wt, sidt, tpt)
        check("not typed (skill text, compaction summary, subagent, peer, interrupt, notices): silent, mark moves",
              out == "" and frontmatter_of(text_of(wt)).get("curated_to") == str(os.path.getsize(tpt)))
        check("the stretch file goes once its save is done", not os.path.exists(extt))
        longs = ["USER: keep me whole " + "k" * 500] + ["ASSISTANT: " + "a" * 5000] * 60 + ["USER: and me"]
        fitted = fit(longs, 40_000)
        check("fit: typed words stay whole when the stretch is shortened",
              len(fitted) <= 40_000 and longs[0] in fitted and fitted.endswith("USER: and me"))
        global MAX_STRETCH_READ
        was, MAX_STRETCH_READ = MAX_STRETCH_READ, 1200
        recs, end, start = read_stretch(tpt, 0, os.path.getsize(tpt))
        MAX_STRETCH_READ = was
        check("a stretch too long for one read: the oldest part first, and the mark stops where the reading stopped",
              start == 0 and 0 < end <= 1200 and typed_text(recs[0], strip_machine(), queued_text()).startswith("Use the blue one"))

        # The curator's report: code writes it, numbers it, drops repeats, and moves the mark.
        def finish(w, sid, tp, text, extra=None):
            inp = {"session_id": sid, "transcript_path": tp, "cwd": w, "hook_event_name": "SubagentStop",
                   "agent_type": "workspace-superengine:session-curator", "last_assistant_message": text}
            inp.update(extra or {})
            os.environ["CLAUDE_PROJECT_DIR"] = w
            return handle("delta", json.dumps(inp).encode())
        mktr("typed", [user("Never call it cheap. And remember we close on Mondays"), filler])
        stop(wt, sidt, tpt)
        due = load_state(sidt)["pending"]["to"]
        was = read_text(summary_files(wt)[0])
        finish(wt, sidt, tpt, "All done, nothing in a block.")
        finish(wt, sidt, tpt, '<notes mark="1">\nDecisions\n- wrong mark\n</notes>')
        check("curator report: no block, or another mark, changes nothing", read_text(summary_files(wt)[0]) == was and load_state(sidt)["pending"])
        id8 = sidt[:8]
        os.makedirs(os.path.join(wt, "sessions", "archive"), exist_ok=True)
        with open(os.path.join(wt, "sessions", "archive", "2026-01-02-aaaaaaaa.md"), "w", encoding="utf-8") as fh:
            fh.write("---\nformat: 1\nsession_id: aaaaaaaa-1111-4222-8333-444455556666\nstatus: closed\n---\n\n## Suggestions\n- SG-aaaaaaaa-2 rule (seen): Write weights in grams, never ounces\n- settled: SG-aaaaaaaa-2: no\n")
        rep = ("Here it is.\n<notes mark=\"%d\">\nDecisions\n- \"Use the blue one\"\n- Never call it cheap\n- Weights in grams, never ounces [lasting]\n- Asked: made up? Answer: yes\n"
               "Findings\n- none\n- unsure: The key is sk-ant-api03-AbCdEfGhIjKl\nChanges\n- made/up.md: new\n## Open items\n- [ ] OI-%s-7 (p1) Order the boxes\n"
               "- unsure: Call Ann\n- closes: OI-aaaaaaaa-1: done today\nSuggestions\n- SG-%s-n rule (said): Never call it cheap\n- memory (said, this workspace): Closed on Mondays\n"
               "- rule (said, everywhere): Never call it cheap.\n- rule (Seen, Everywhere): Short sentences\n"
               "- settled: SG-aaaaaaaa-1: yes, rule, everywhere\n- again: SG-aaaaaaaa-2\n</notes>" % (due, id8, id8))
        mine = summary_files(wt)[0]
        kept = read_text(mine)
        with open(mine, "w", encoding="utf-8", newline="") as fh:       # as the pane makes it before the first message
            fh.write(re.sub(r"(?m)^transcript: .*$", "transcript: none", kept, count=1))
        out = finish(wt, sidt, tpt, rep)
        t = text_of(wt)
        check("curator report: lines land in their sections, ids numbered by code, credentials masked", out == ""
              and "## Decisions\n- \"Use the blue one\"\n- Never call it cheap" in t and "## Findings\n- unsure: The key is [REDACTED]\n" in t
              and ("- [ ] OI-%s-1 (P1) Order the boxes\n- [ ] OI-%s-2 unsure: Call Ann\n- closes: OI-aaaaaaaa-1: done today" % (id8, id8)) in t
              and ("## Suggestions\n- SG-%s-1 rule (said): Never call it cheap\n- SG-%s-2 memory (said): Closed on Mondays\n- SG-%s-3 rule (seen, everywhere): Short sentences\n- again: SG-aaaaaaaa-2" % (id8, id8, id8)) in t)
        check("curator report: code marks what was offered, in this session or an earlier one, when the curator forgot",
              "- Never call it cheap (suggested)\n- Weights in grams, never ounces [lasting] (suggested)\n" in t and "blue one\" (s" not in t)
        check("curator report: never a made-up change, question or answer to a suggestion", "made/up" not in t and "made up?" not in t and "settled:" not in t)
        check("curator report: the mark moves and the save is over", frontmatter_of(t).get("curated_to") == str(due) and not load_state(sidt)["pending"])
        check("curator report: notes made before there was a log now name it, so the mark counts", curated_mark(frontmatter_of(t), tpt) == due)
        mktr("typed", [user("One more thing"), filler])
        stop(wt, sidt, tpt)
        due = load_state(sidt)["pending"]["to"]
        at = os.path.join(tmp, "agent.jsonl")
        with open(at, "w", encoding="utf-8") as fh:
            fh.write(json.dumps({"type": "assistant", "message": {"role": "assistant", "content": [{"type": "tool_use", "name": "SubagentHandback", "input": {
                "message": "<notes mark=\"%d\">\nDecisions\n- never call it CHEAP!\nOpen items\n- (P0) Order the boxes.\n- Send the invoice\n</notes>" % due}}]}}) + "\n")
        finish(wt, sidt, tpt, "", {"agent_transcript_path": at})
        t = text_of(wt)
        check("curator report through the hand-back tool: read too; what is there already in other spelling is not added twice",
              sum(x.startswith("- ") and "never call it cheap" in x.lower() for x in t.split("\n")) == 2 and t.count("Order the boxes") == 1 and ("- [ ] OI-%s-3 Send the invoice" % id8) in t
              and frontmatter_of(t).get("curated_to") == str(due))

        # 28-30. Jev shadow mode: logged beside the rule, flags sent, failures are errors.
        fake = os.path.join(tmp, "fakejev.py")
        sent = os.path.join(tmp, "sent.json")
        open(fake, "w").write(
            "import json, os\nAPI_URL = 'http://x/alpha/decisions'\n"
            "def load_preset(p):\n    d = json.load(open(p)); d['_path'] = p; return d\n"
            "def lint_preset(p):\n    return [], []\n"
            "def api_key():\n    return ''\n"
            "def build_state(item, preset, n):\n    return {k: v for k, v in item.items() if not k.startswith('_')}\n"
            "def flatten_answers(a):\n    c = a['curate']; return {'curate': c['choice'], 'curate_conf': c['confidence'], 'curate_probs': {}}\n"
            "def post_json(url, body, key, timeout):\n"
            "    print('noise'); json.dump({'body': body, 'timeout': timeout}, open(%r, 'w'))\n"
            "    if os.environ.get('FAKE_FAIL'): raise RuntimeError('HTTP Error 402: Payment Required')\n"
            "    return {'answers': {'curate': {'type': 'choice', 'choice': 'no', 'confidence': 0.81}}, 'usage': {'cost': 2e-05}}\n"
            % sent)
        os.environ.update({"WSSE_JEV_PY": fake, "JEV_API_BASE": "http://x"})
        w9 = mkws("jev", "set_up_by: workspace-superengine\nlayout: 2\nsession_capture:\n  curate_bytes: 1000\n")
        sid9 = sid_new()
        tp9 = mktr("jev", [user("Go"), asst({"type": "text", "text": "Blocked on the vendor. " + "w " * 600})])
        post(w9, sid9, "Write", {"file_path": os.path.join(w9, "a.md"), "content": "x"}, {"type": "create"}, tp9)
        del AFTER[:]
        out = stop(w9, sid9, tp9)
        reqs = list(AFTER)
        del AFTER[:]
        outlog = os.path.join(jev_dir(), "curate-check.out.jsonl")
        check("jev: the hook prints before Jev runs; one request queued for the detached call",
              out.startswith('{"hookSpecificOutput"') and len(reqs) == 1 and not os.path.exists(outlog))
        if reqs:
            spawn_jev(reqs[0])
            t1 = time.time()
            while not os.path.exists(outlog) and time.time() - t1 < 20:
                time.sleep(0.2)
            time.sleep(0.3)
        rows = [json.loads(line) for line in open(outlog, encoding="utf-8")] if os.path.exists(outlog) else [{}]
        b = json.load(open(sent)) if os.path.exists(sent) else {"body": {}, "timeout": 0}
        check("jev (detached process): answer logged beside the rule's, the rule still decides",
              rows[-1].get("curate") == "no" and rows[-1].get("_rule") == "yes" and not glob.glob(
                  os.path.join(state_dir(), "*.jev-*.json")))
        check("jev: zdr and data_collection deny sent; timeout at most 3 s",
              b["body"].get("provider") == {"zdr": True, "data_collection": "deny"} and 0 < b["timeout"] <= JEV_TIMEOUT_S
              and set(b["body"].get("state") or {}) == {"recent", "summary"})
        os.environ["FAKE_FAIL"] = "1"
        mktr("jev", [asst({"type": "text", "text": "Waiting on the build. " + "v " * 600})])
        edit_summary(summary_files(w9)[0], lambda ls: (set_field(ls, "curated_to", load_state(sid9)["pending"]["to"]), True)[-1])
        out = stop(w9, sid9, tp9)
        leaked = io.StringIO()
        with contextlib.redirect_stdout(leaked), contextlib.redirect_stderr(leaked):
            for req in AFTER:
                run_jev(req)
        del AFTER[:]
        rows = [json.loads(line) for line in open(outlog, encoding="utf-8")]
        check("jev failure: logged as an error, never as an answer; nothing printed; the rule's decision stands",
              "402" in rows[-1].get("_error", "") and "curate" not in rows[-1] and "mode: delta" in out
              and leaked.getvalue() == "")
        for k in ("FAKE_FAIL", "WSSE_JEV_PY", "JEV_API_BASE"):
            os.environ.pop(k, None)

        # 31. The shipped preset passes the real runner's lint with no warning.
        if os.path.isfile(real_jev):
            mod = load_module("wsse_jev_real", real_jev)
            e, wn = mod.lint_preset(mod.load_preset(PRESET))
            check("preset: jev.py lint is clean (%s)" % "; ".join(e + wn), not e and not wn)
        else:
            print("SKIP preset lint: jev.py is not on this machine")

        check("cap: keeps the head, the tail, or both, within the limit",
              len(cap("a" * 50 + "b" * 50, 40, 1.0)) < 70 and cap("a" * 50 + "b" * 50, 40, 1.0).startswith("a" * 40)
              and "b" * 30 in cap("a" * 50 + "b" * 50, 40) and cap("short", 40) == "short")

        # 32. Bad input is silent.
        check("bad input: silent", handle("post", b"not json") == "" and handle("stop", b"{}") == ""
              and handle("stop", b"[1]") == "")

        # 33-34. The bash launcher end to end, and its Stop fast path.
        bash = shutil.which("bash")
        if bash:
            w10 = mkws("launcher")
            sid10 = sid_new()
            env = dict(os.environ, CLAUDE_PROJECT_DIR=w10)
            inp = json.dumps({"session_id": sid10, "cwd": w10, "tool_name": "Write",
                              "tool_input": {"file_path": os.path.join(w10, "l.md")}, "tool_response": {"type": "create"}})
            t1 = time.time()
            r = subprocess.run([bash, os.path.join(HERE, "session-capture"), "post"], input=inp.encode(),
                               capture_output=True, env=env, timeout=60)
            ms = int((time.time() - t1) * 1000)
            check("launcher post: file written, no stdout, exit 0 (%d ms)" % ms,
                  r.returncode == 0 and r.stdout == b"" and "- l.md: new" in text_of(w10))
            with open(os.path.join(w10, ".claude", "workspace.yml"), "a", encoding="utf-8") as fh:
                fh.write("session_capture:\n  curate_bytes: 10\n")
            tp10 = mktr("launcher", [user("hi"), asst({"type": "text", "text": "TODO: ship it"})])
            sin = json.dumps({"session_id": sid10, "transcript_path": tp10, "cwd": w10}).encode()
            write_next(sid10, 10 ** 12)
            r = subprocess.run([bash, os.path.join(HERE, "session-capture"), "stop"], input=sin,
                               capture_output=True, env=env, timeout=60)
            os.remove(os.path.join(state_dir(), sid10 + ".next"))
            r2 = subprocess.run([bash, os.path.join(HERE, "session-capture"), "stop"], input=sin,
                                capture_output=True, env=env, timeout=60)
            check("launcher stop: below the next check, Python is never started; without it, the curate request",
                  r.returncode == 0 and r.stdout == b"" and r2.returncode == 0 and b'"hookEventName": "Stop"' in r2.stdout)
        else:
            print("SKIP launcher: no bash on PATH")

        # 35. extract-transcript.py --from-byte prints only what follows the mark.
        tp11 = mktr("extract", [user("first words")])
        mark = os.path.getsize(tp11)
        mktr("extract", [asst({"type": "text", "text": "later words"})])
        r = subprocess.run([sys.executable, EXTRACT_PY, tp11, "--from-byte", str(mark - 5)], capture_output=True, timeout=60)
        o = r.stdout.decode("utf-8", "replace")
        check("extract --from-byte: only the part after the mark", r.returncode == 0 and "later words" in o
              and "first words" not in o)

        # 36. The save during a session also asks for the task app, only where the person said to keep it updated.
        tw = os.path.join(tmp, "tracked")
        os.makedirs(os.path.join(tw, ".claude"))

        def asked(block):
            with open(os.path.join(tw, ".claude", "workspace.yml"), "w", encoding="utf-8") as fh:
                fh.write("layout: 2\nset_up_by: workspace-superengine\n" + block)
            return stop_message(tw, "s", "sum.md", "x.txt", 1, 2048, ["1 typed message"])
        on = asked('tracker:\n  status: configured\n  name: Trello\n  tracking: "on"\nlinear:\n  tracking: on\n')
        off = [asked(b) for b in ("", "linear:\n  status: configured\n", "linear:\n  status: configured\n  tracking: read\n",
                                  "tracker:\n  status: configured\n  name: Trello\nlinear:\n  tracking: on\n")]
        check("stop message: keep the task app up to date, only with tracking on for the app in use",
              "2. Bring Trello up to date" in on and "references/tracker.md" in on and "\n3. Then end your turn" in on
              and all("up to date for this stretch" not in o and "\n2. Then end your turn" in o for o in off))
    finally:
        os.environ.clear()
        os.environ.update(saved_env)
        tempfile.tempdir = saved_tempdir
        shutil.rmtree(tmp, ignore_errors=True)
    bad = results.count(False)
    print("%d/%d passed" % (len(results) - bad, len(results)))
    return 1 if bad or not results else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
