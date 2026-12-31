#!/usr/bin/env python3
"""The open tasks of the workspace's own tracker (Linear, Notion, Trello, Google Sheets, ...), kept for the Workspace
pane's Tasks tab. Claude reads the tracker (references/tracker.md) and hands the list over; the pane only draws it.

  tracker_tasks.py save <workspace> [file]   the list as JSON, from that file or on standard input:
        {"name": "Trello", "place": "Bakery board", "total": 12, "items": [{"id": "...", "title": "...", "pri": "High", "due": "2027-01-05"}]}
  tracker_tasks.py show <workspace>     the saved list, as the pane shows it
  tracker_tasks.py clear <workspace>    the tracker was disconnected
  tracker_tasks.py --selftest

The file sits outside the workspace, so reading the tracker never leaves a change to commit:
~/.claude/workspace-superengine/tracker/<key>.json, with the pane's own key (hooks/mod/logic.ts wsKey).
A list that can't be used is refused whole and the last one stays. Prints one JSON object; exit 0 saved, 1 refused.
"""
import datetime
import json
import os
import re
import sys
import tempfile
from pathlib import Path

MOST = 50
RX_ID = re.compile(r"[A-Za-z0-9#][A-Za-z0-9._:#/-]{0,79}\Z")


class Refused(Exception):
    pass


def ws_key(root):
    """hooks/mod/logic.ts wsKey: the last 40 characters of the lowercased path, then FNV-1a over its UTF-16 units."""
    r = str(root).replace("\\", "/").lower().rstrip("/")
    raw, h = r.encode("utf-16-le", "surrogatepass"), 0x811C9DC5
    for i in range(0, len(raw), 2):
        h = ((h ^ (raw[i] | raw[i + 1] << 8)) * 0x01000193) & 0xFFFFFFFF
    name = "".join(c if c in "abcdefghijklmnopqrstuvwxyz0123456789" else "__" if ord(c) > 0xFFFF else "_" for c in r)
    return "%s-%08x" % (name[-40:], h)


def path_of(ws):
    return Path(os.path.expanduser("~")) / ".claude" / "workspace-superengine" / "tracker" / (ws_key(ws) + ".json")


def line(v, most):
    """One plain line: no line breaks or control characters, at most `most` characters. A number counts as text."""
    v = str(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else v
    t = " ".join(re.sub(r"[\x00-\x1f\x7f-\x9f\u2028\u2029]", " ", v if isinstance(v, str) else "").split())
    return t if len(t) <= most else t[:most - 3].rstrip() + "..."


def checked(raw, now):
    try:
        o = json.loads(raw)
    except ValueError as e:
        raise Refused("That isn't valid JSON (%s)." % e)
    if not isinstance(o, dict) or not isinstance(o.get("items"), list):
        raise Refused('The list needs "name" and "items".')
    name = line(o.get("name"), 40)
    if not name:
        raise Refused('"name" is missing: the tracker\'s name, as workspace.yml has it.')
    items, seen = [], set()
    for n, x in enumerate(o["items"], 1):
        x = x if isinstance(x, dict) else {}
        tid, title = str(x.get("id") or ""), line(x.get("title"), 200)
        if not RX_ID.match(tid) or not title:
            raise Refused("Task %d needs an id (letters, digits and . _ : # / - only) and a title." % n)
        if tid in seen:
            raise Refused("The id %s is there twice." % tid)
        seen.add(tid)
        items.append({"id": tid, "title": title, "pri": line(x.get("pri"), 20), "due": line(x.get("due"), 20)})
    total = o.get("total")
    total = int(total) if isinstance(total, str) and re.fullmatch(r"[0-9]{1,9}", total) else total
    total = total if isinstance(total, int) and not isinstance(total, bool) and total >= len(items) else len(items)
    return {"v": 1, "name": name, "place": line(o.get("place"), 80), "read_at": now, "total": total, "items": items[:MOST]}


def save(ws, raw):
    data = checked(raw, datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"))
    p = path_of(ws)
    p.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(p.parent), suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write((json.dumps(data, ensure_ascii=False) + "\n").encode("utf-8", "replace"))
        os.replace(tmp, str(p))
    except OSError:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise
    return {"ok": True, "name": data["name"], "saved": len(data["items"]), "total": data["total"]}


def show(ws):
    p = path_of(ws)
    return dict(json.loads(p.read_text(encoding="utf-8")), ok=True) if p.is_file() else {"ok": False, "reason": "No list is saved for this workspace yet."}


def clear(ws):
    p = path_of(ws)
    had = p.is_file()
    if had:
        p.unlink()
    return {"ok": True, "cleared": had}


def selftest():
    fails = []

    def check(what, ok):
        print("%s %s" % ("PASS" if ok else "FAIL", what))
        if not ok:
            fails.append(what)

    def refused(raw):
        try:
            checked(raw, "now")
        except Refused as e:
            return str(e)
        return ""
    check("the key is the pane's key (tests/mod-world.ts WSKEY)", ws_key("C:\\ws") == ws_key("c:/WS/") == "c__ws-e8ff260f")
    check("also for an emoji and an accent in the path (the same pair is in tests/mod-tasks.test.ts)", ws_key("C:/Users/Pat/Caf\u00e9 \U0001F35E") == "c__users_pat_caf____-e46280eb")
    with tempfile.TemporaryDirectory() as home:
        old = {k: os.environ.get(k) for k in ("HOME", "USERPROFILE")}
        os.environ.update(HOME=home, USERPROFILE=home)
        try:
            ws = os.path.join(home, "Caf\u00e9 ws")
            good = {"name": "Trello", "place": "Bakery", "items": [{"id": "T-1", "title": "Order\nflour \u201cnow\u201d", "pri": "High", "due": "2027-01-05"}, {"id": "T-2", "title": "x" * 300}]}
            r = save(ws, json.dumps(good))
            d = json.loads(path_of(ws).read_text(encoding="utf-8"))
            check("saved, one line per title, long ones cut", r["saved"] == 2 and d["items"][0]["title"] == "Order flour \u201cnow\u201d" and len(d["items"][1]["title"]) == 200)
            check("total falls back to the count, and a bigger one is kept", d["total"] == 2 and checked(json.dumps(dict(good, total=9)), "")["total"] == 9 and checked(json.dumps(dict(good, total=1)), "")["total"] == 2)
            before = path_of(ws).read_bytes()
            bad = ["{", "[]", '{"items": []}', json.dumps(dict(good, items=[{"id": "a b", "title": "t"}])), json.dumps(dict(good, items=[{"id": "T-1"}])),
                   json.dumps(dict(good, items=[{"id": "T-1", "title": "a"}, {"id": "T-1", "title": "b"}])), json.dumps(dict(good, items=["x"]))]
            check("a list that can't be used is refused whole", all(refused(x) for x in bad) and path_of(ws).read_bytes() == before)
            odd = checked(json.dumps(dict(good, total="120", items=[{"id": "#12", "title": "t", "pri": 1}])), "")
            check("a GitHub number, a number as priority and a total in quotes are taken", (odd["items"][0]["id"], odd["items"][0]["pri"], odd["total"]) == ("#12", "1", 120))
            check("show gives the saved list back", show(ws)["items"][0]["id"] == "T-1")
            many = checked(json.dumps(dict(good, items=[{"id": "T-%d" % i, "title": "t"} for i in range(80)])), "")
            check("at most %d are kept and the total still says all" % MOST, len(many["items"]) == MOST and many["total"] == 80)
            check("an empty tracker is a list too", checked('{"name": "Trello", "items": []}', "")["total"] == 0)
            check("clear removes it, twice is fine", clear(ws)["cleared"] and not path_of(ws).exists() and not clear(ws)["cleared"] and show(ws)["ok"] is False)
        finally:
            for k, v in old.items():
                os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)
    print("%d failed" % len(fails))
    return 1 if fails else 0


def main(argv):
    if argv[1:] == ["--selftest"]:
        return selftest()
    if len(argv) not in ((3, 4) if argv[1:2] == ["save"] else (3,)) or argv[1] not in ("save", "show", "clear"):
        print("usage: tracker_tasks.py save <workspace> [file] | show <workspace> | clear <workspace>", file=sys.stderr)
        return 2
    ws = os.path.abspath(argv[2])
    try:
        if not os.path.isdir(ws):
            raise Refused("That workspace folder doesn't exist.")
        raw = b"" if argv[1] != "save" else Path(argv[3]).read_bytes() if len(argv) == 4 else sys.stdin.buffer.read()
        res = save(ws, raw.decode("utf-8-sig", "replace")) if argv[1] == "save" else show(ws) if argv[1] == "show" else clear(ws)
    except Refused as e:
        res = {"ok": False, "reason": str(e)}
    except ValueError:
        res = {"ok": False, "reason": "The saved list can't be read. Refresh it."}
    except OSError as e:
        res = {"ok": False, "reason": "The list couldn't be read or written (%s)." % (e.strerror or type(e).__name__)}
    print(json.dumps(res))
    return 0 if res["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
