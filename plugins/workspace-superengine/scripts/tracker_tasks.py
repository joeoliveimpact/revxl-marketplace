#!/usr/bin/env python3
"""The open tasks of the workspace's own tracker (Linear, Notion, Trello, Google Sheets, ...), kept for the Workspace
pane's Tasks tab. Claude reads the tracker (references/tracker.md) and hands the list over here. The pane reads Linear by
itself, and any other app once "read" says how; it writes the same file (hooks/mod/io.ts pullTracker).

  tracker_tasks.py save <workspace> [file]   the list as JSON, from that file or on standard input:
        {"name": "Trello", "place": "Bakery board", "total": 12, "items": [{"id": "...", "title": "...", "pri": "High", "due": "2027-01-05"}],
         "read": {"server": "...", "tool": "...", "args": {}, "list": "cards", "id": "id", "title": "name", "pri": "", "due": "due"}}
  tracker_tasks.py save-read <workspace> [file]   the same, and "read" counts: from then on the pane calls that tool by itself.
        `save` leaves "read" out (it keeps one that is there), because the skills may run `save` without a question.
  tracker_tasks.py show <workspace>     the saved list, as the pane shows it
  tracker_tasks.py clear <workspace>    the tracker was disconnected
  tracker_tasks.py brief <workspace>    the top five for hooks/session-start, as lines: APP|, AGO|, ITEM|, MORE|, or NONE|
  tracker_tasks.py --selftest

The file sits outside the workspace, so reading the tracker never leaves a change to commit:
~/.claude/workspace-superengine/tracker/<key>.json, with the pane's own key (hooks/mod/logic.ts wsKey).
A list that can't be used is refused whole and the last one stays. Prints one JSON object (brief: lines); exit 0 saved,
1 refused.
"""
import datetime
import json
import os
import re
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_handoff as bh  # noqa: E402

MOST = 50
RX_ID = re.compile(r"[A-Za-z0-9#][A-Za-z0-9._:#/-]{0,79}\Z")


READS = set("list get search read find".split())
NAMES = set("linear notion trello asana clickup todoist jira atlassian monday github gitlab airtable google sheets highlevel ghl api".split())
WRITES = set("create update delete save send post add set move archive execute exec run write remove complete close edit assign upload import merge "
             "append clear copy share invite cancel trash upsert patch put insert submit publish reply comment rename duplicate reopen unarchive restore "
             "reorder drop toggle mark replace change start stop reset graphql fetch request".split())


def is_read_tool(tool):
    """hooks/mod/logic.ts isReadTool: the pane's own call asks nobody, so the name must begin with reading and say nothing else."""
    w = [x for x in re.split(r"[^a-z0-9]+", re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", tool).lower()) if x]
    verb = w[1:2] if w[:1] and w[0] in NAMES else w[:1]
    return bool(verb) and verb[0] in READS and not set(w) & WRITES


def in_use(ws):
    """The app this workspace picked, as build_handoff.py reads it: (name, place key), or None. The place key is
    hooks/mod/logic.ts placeKey: which place the saved list belongs to."""
    sys.dont_write_bytecode = True
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import build_handoff as bh
    app = bh.app_in_use(bh.read_yml(Path(ws))[1])
    return app and (app[0], app[1].get("project_id") or app[1].get("team_id") or app[1].get("project") or "")


def place_key(ws):
    app = in_use(ws)
    if not app:
        raise Refused("No task app is on in .claude/workspace.yml yet. Save that choice first, then the list.")
    return app[1]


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
    out = {"v": 1, "name": name, "place": line(o.get("place"), 80), "read_at": now, "total": total, "items": items[:MOST]}
    if o.get("read"):
        out["read"] = read_of(o["read"])
    return out


def read_of(r):
    """How the pane reads the app itself: one tool that only reads, and where its answer keeps each field."""
    if not isinstance(r, dict) or not all(isinstance(r.get(k, ""), str) for k in ("server", "tool", "list", "id", "title", "pri", "due")) or not isinstance(r.get("args", {}), dict):
        raise Refused('"read" needs server, tool, args, list, id and title.')
    if not (r.get("server") and r.get("id") and r.get("title")) or len(json.dumps(r.get("args", {}))) > 4000:
        raise Refused('"read" needs server, tool, args, list, id and title.')
    if not is_read_tool(r.get("tool", "")):
        raise Refused('"read" may only name a tool that lists or gets things; %s isn\'t one. Save without "read".' % (r.get("tool") or "none"))
    return dict({k: r.get(k, "") for k in ("server", "tool", "list", "id", "title", "pri", "due")}, args=r.get("args", {}))


def save(ws, raw, may_read=True):
    data = checked(raw, datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"))
    ignored = not may_read and data.pop("read", None) is not None
    p = path_of(ws)
    try:
        was = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        was = {}
    data["for"] = place_key(ws)
    if "read" not in data and was.get("name") == data["name"] and was.get("for") == data["for"] and was.get("read"):
        data["read"] = was["read"]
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
    return dict({"ok": True, "name": data["name"], "saved": len(data["items"]), "total": data["total"], "pane_reads_it": "read" in data},
                **({"note": "\"read\" was left out: that needs save-read, which asks the person"} if ignored else {}))


def show(ws):
    p = path_of(ws)
    return dict(json.loads(p.read_text(encoding="utf-8")), ok=True) if p.is_file() else {"ok": False, "reason": "No list is saved for this workspace yet."}


def brief(ws, now):
    """The start hook's lines. Another app's or place's list is never shown, as in the pane."""
    app = in_use(ws)
    if not app:
        return ["NONE|"]
    out = ["APP|" + line(app[0], 40)]
    try:
        d = json.loads(path_of(ws).read_text(encoding="utf-8"))
        items = [x for x in d["items"] if line(x.get("title"), 160) and RX_ID.match(str(x.get("id")))]
        if d["v"] != 1 or str(d["name"]).lower() != app[0].lower() or d.get("for", "") != app[1]:
            return out
        mins = int((now - datetime.datetime.fromisoformat(d["read_at"].replace("Z", "+00:00"))).total_seconds() // 60)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return out
    out.append("AGO|" + ("just now" if mins < 1 else "%d min ago" % mins if mins < 60 else "%d hr ago" % (mins // 60) if mins < 1440
                         else "1 day ago" if mins < 2880 else "%d days ago" % (mins // 1440)))
    for x in items[:5]:
        more = ", ".join(t for t in (line(x.get("pri"), 20), line(x.get("due"), 20) and "due " + line(x.get("due"), 20)) if t)
        out.append("ITEM|- %s%s %s" % (x["id"], " (%s)" % more if more else "", line(x["title"], 160)))
    total = d.get("total") if isinstance(d.get("total"), int) else len(items)
    left = max(total, len(items)) - len(items[:5])
    if left or d.get("more") is True:
        out.append("MORE|%d%s" % (left, "+" if d.get("more") is True else ""))
    return out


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
            os.makedirs(os.path.join(ws, ".claude"))

            def board(b):
                with open(os.path.join(ws, ".claude", "workspace.yml"), "w", encoding="utf-8") as fh:
                    fh.write("layout: 2\ntracker:\n  status: configured\n  name: Trello\n  project: 'Joe''s #1 \"Big\"'\n%s" % ("  project_id: %s\n" % b if b else ""))
            with open(os.path.join(ws, ".claude", "workspace.yml"), "w", encoding="utf-8") as fh:
                fh.write("layout: 2\n")
            try:
                save(ws, '{"name": "Trello", "items": []}')
                check("no app chosen: nothing is saved", False)
            except Refused as e:
                check("no app chosen: nothing is saved", "Save that choice first" in str(e) and not path_of(ws).exists())
            board("")
            check("a name with quotes, a hash and an apostrophe is read whole", place_key(ws) == 'Joe\'s #1 "Big"')
            board("A")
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
            way = {"server": "trello", "tool": "get_board_cards", "args": {"board": "b1"}, "list": "cards", "id": "id", "title": "name"}
            save(ws, json.dumps(dict(good, read=way)))
            save(ws, json.dumps(dict(good, place="Another label")))
            check("how the pane reads the app is kept while the board is the same, whatever it is called", show(ws)["read"]["tool"] == "get_board_cards" and show(ws)["for"] == "A")
            board("B")
            check("another board: the old board's way of reading goes", not save(ws, json.dumps(good))["pane_reads_it"] and show(ws)["for"] == "B")
            save(ws, json.dumps(dict(good, read=way)))
            import subprocess                      # the commands as Claude types them
            lf = os.path.join(ws, "list.json")
            with open(lf, "w", encoding="utf-8") as fh:
                json.dump(dict(good, read=dict(way, tool="search_threads")), fh)
            env = {k: v for k, v in os.environ.items() if k != "CLAUDE_PROJECT_DIR"}

            def cli(*words, cwd=ws):
                r = subprocess.run([sys.executable, os.path.abspath(__file__)] + list(words), capture_output=True, encoding="utf-8", cwd=cwd, env=env, timeout=60)
                return r.returncode, json.loads(r.stdout or "{}"), r.stderr
            code, out, err = cli("save", ws, lf)
            check("command line: save works, and leaves read out", code == 0 and out["ok"] and "note" in out and show(ws)["read"]["tool"] == way["tool"] and not err)
            check("command line: show, from a folder inside too", cli("show", ws)[1]["ok"] and cli("show", ws, cwd=os.path.join(ws, ".claude"))[1]["ok"])
            check("command line: save-read takes it", cli("save-read", ws, lf)[0] == 0 and show(ws)["read"]["tool"] == "search_threads")
            check("command line: another folder is refused", all(cli(c, ws, cwd=os.path.dirname(os.path.abspath(__file__)))[0] == 1 for c in ("save", "save-read", "show", "clear")) and show(ws)["ok"])
            check("command line: clear", cli("clear", ws)[1]["cleared"] is True and not show(ws)["ok"])
            save(ws, json.dumps(dict(good, read=way)))
            kept = save(ws, json.dumps(dict(good, read=dict(way, tool="search_threads"))), may_read=False)
            check("plain save never changes what the pane calls by itself", show(ws)["read"]["tool"] == way["tool"] and "save-read" in kept["note"])
            check("only a tool that reads", all(is_read_tool(t) for t in ("ListIssues", "Linear_ListIssues", "notion-search", "get_board_cards")) and not any(
                is_read_tool(t) for t in ("UpdateIssue", "COMPOSIO_MULTI_EXECUTE_TOOL", "get_or_create_card", "", "issues", "rename_list", "duplicate_list", "toggle_list_item", "mark_read", "find_and_replace", "fetch", "query", "graphql_query", "snooze_list")) and "isn't one" in refused(json.dumps(dict(good, read=dict(way, tool="delete_card")))))
            many = checked(json.dumps(dict(good, items=[{"id": "T-%d" % i, "title": "t"} for i in range(80)])), "")
            check("at most %d are kept and the total still says all" % MOST, len(many["items"]) == MOST and many["total"] == 80)
            check("an empty tracker is a list too", checked('{"name": "Trello", "items": []}', "")["total"] == 0)
            at = datetime.datetime(2027, 1, 1, 12, tzinfo=datetime.timezone.utc)
            board("B")
            path_of(ws).write_text(json.dumps({"v": 1, "name": "Trello", "for": "B", "read_at": "2027-01-01T09:30:00.123Z", "total": 200, "more": True, "items": [
                {"id": "T-%d" % i, "title": "Order\nflour | %d" % i, "pri": "High" if i == 1 else "", "due": "2027-01-05" if i < 3 else ""} for i in range(1, 8)]}), encoding="utf-8")
            check("brief: the app, its age, the top five as one line each, and how many more", brief(ws, at) == ["APP|Trello", "AGO|2 hr ago", "ITEM|- T-1 (High, due 2027-01-05) Order flour | 1",
                  "ITEM|- T-2 (due 2027-01-05) Order flour | 2", "ITEM|- T-3 Order flour | 3", "ITEM|- T-4 Order flour | 4", "ITEM|- T-5 Order flour | 5", "MORE|195+"])
            board("C")
            other = brief(ws, at)
            board("B")
            path_of(ws).write_text("{", encoding="utf-8")
            check("brief: another board's list, or a broken file, shows only the app's name", other == brief(ws, at) == ["APP|Trello"])
            path_of(ws).write_text(json.dumps({"v": 1, "name": "Trello", "for": "B", "read_at": "2027-01-01T12:00:00Z", "total": 0, "items": []}), encoding="utf-8")
            check("brief: nothing open is said by the age with no items", brief(ws, at) == ["APP|Trello", "AGO|just now"])
            with open(os.path.join(ws, ".claude", "workspace.yml"), "w", encoding="utf-8") as fh:
                fh.write("layout: 2\ntracker:\n  status: declined\n")
            check("brief: the session notes were picked", brief(ws, at) == ["NONE|"])
            check("clear removes it, twice is fine", clear(ws)["cleared"] and not path_of(ws).exists() and not clear(ws)["cleared"] and show(ws)["ok"] is False)
        finally:
            for k, v in old.items():
                os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)
    print("%d failed" % len(fails))
    return 1 if fails else 0


def main(argv):
    if argv[1:] == ["--selftest"]:
        return selftest()
    if len(argv) not in ((3, 4) if argv[1:2] in (["save"], ["save-read"]) else (3,)) or argv[1] not in ("save", "save-read", "show", "clear", "brief"):
        print("usage: tracker_tasks.py save|save-read <workspace> [file] | show <workspace> | clear <workspace> | brief <workspace>", file=sys.stderr)
        return 2
    ws = os.path.abspath(argv[2])
    if argv[1] == "brief":
        sys.stdout.buffer.write(("\n".join(brief(ws, datetime.datetime.now(datetime.timezone.utc))) + "\n").encode("utf-8", "replace"))
        return 0
    try:
        if not os.path.isdir(ws):
            raise Refused("That workspace folder doesn't exist.")
        if not bh.own_folder(ws):
            raise Refused("This session's shell is in another folder. Go to the workspace with cd, then run it again.")
        raw = b"" if not argv[1].startswith("save") else Path(argv[3]).read_bytes() if len(argv) == 4 else sys.stdin.buffer.read()
        res = save(ws, raw.decode("utf-8-sig", "replace"), argv[1] == "save-read") if argv[1].startswith("save") else show(ws) if argv[1] == "show" else clear(ws)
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
