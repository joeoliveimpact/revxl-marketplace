#!/usr/bin/env python3
"""facts.py - what a skill needs to know before it starts, in one read-only command.

Setup, session-start, closeout and continue each need a dozen small facts. Claude gathered them with one long shell
command, and Claude Code then showed the person a page of code to approve (counted 12.31.26). This prints them all; the
skills allow it in their header (`allowed-tools`), so nobody is asked. It writes nothing.

  facts.py <workspace> [--session <id>]     one `name: value` line each; the id comes from CLAUDE_CODE_SESSION_ID
  facts.py --selftest

A fact that can't be found says so in words, never a guess. Exit 0; 2 when the folder is not there.
"""
import argparse
import datetime
import glob
import importlib.util
import json
import os
import re
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, str(path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


cap = load("wsse_session_capture", HERE.parent / "hooks" / "session_capture.py")
up = load("wsse_upgrade_layout", HERE / "upgrade_layout.py")
bh = up.bh


def settings(ws):
    """workspace.yml without its comments; a setting may stand on its own line or in `{...}`."""
    try:
        return cap.uncomment(cap.read_text(os.path.join(ws, ".claude", "workspace.yml")).replace("\r\n", "\n"))
    except OSError:
        return ""


def folder_facts(ws):
    d = up.detect(Path(ws))
    out = [("state", d["state"])]
    out += [("foreign", "%s (%s)" % (k, ", ".join(v))) for k, v in d["foreign"].items()]
    out += [("fingerprint", f) for f in d["fingerprints"]] + [("retired", f) for f in d["retired"]]
    if d["state"] == "foreign":
        return out                      # another plugin's folder: nothing more is said about it
    top, kids = bh.read_yml(Path(ws))
    has = (Path(ws) / ".claude" / "workspace.yml").is_file()
    out.append(("workspace.yml", "there" if has else "missing"))
    if not has:
        out.append(("layout", "none"))
    else:
        app = bh.app_in_use(kids)
        out += [("layout", bh.layout_of(top) or "none"), ("environment", top.get("environment") or "code"), ("verbosity", top.get("verbosity") or "standard"),
                ("goals status", kids.get("goals", {}).get("status") or "none"),
                ("redact client names", "yes" if cap.redact_names(settings(ws)) else "no"),
                ("tasks are kept in", app[0] if app else "the session notes")]
    try:
        r = subprocess.run(["git", "-C", ws, "rev-parse", "--git-dir"], capture_output=True, timeout=10, stdin=subprocess.DEVNULL)
        out.append(("git repository", "yes" if r.returncode == 0 else "no"))
    except (OSError, subprocess.SubprocessError):
        out.append(("git repository", "can't tell (git didn't run)"))
    return out


def session_facts(ws, sid):
    if not cap.RX_SID.match(sid or ""):
        return [("session id", "none: Claude Code gave no session id")]
    hits = sorted(glob.glob(os.path.join(glob.escape(os.path.join(cap.home(), ".claude", "projects")), "*", sid + ".jsonl")), key=os.path.getmtime)
    log = hits[-1] if hits else ""
    rec = cap.desktop(sid, {})          # a fresh state: nothing is saved
    out = [("session id", sid), ("earlier ids", ", ".join(rec["earlier"]) or "none"),
           ("top session id", rec["top"] or "unknown: leave the line out"),
           ("transcript", cap.fwd(log) or "none"), ("transcript bytes", os.path.getsize(log) if log else 0)]
    found = cap.summary_for(ws, sid, log, {"desktop": rec}, create=False)
    if found:
        if rec["top"] == sid:               # a resumed top session: its file keeps the first id, and so does this line
            out[2] = ("top session id", found[1].get("session_id") or sid)
        out.append(("session notes", "%s (%s)" % (cap.fwd(os.path.relpath(found[0], ws)), found[1].get("status") or "no status")))
    elif any(cap.matches(ws, i[:8]) for i in [sid] + rec["earlier"]):
        out.append(("session notes", "unclear: more than one file, or another session's, has this id"))
    else:
        out.append(("session notes", "none yet; create sessions/%s-%s.md" % (cap.transcript_start(log)[0], sid[:8])))
    return out


def helper_facts(sid):
    """The Workspace pane in this session, and Jev (optional; skills/session-closeout/references/jev-sort.md). A key is only
    looked for, never read or printed."""
    home, env = cap.home(), os.environ.get
    jev = os.path.isfile(home + "/.claude/skills/claude-x-jev/scripts/jev.py") and (
        env("JEV_API_BASE") or env("OPENROUTER_API_KEY") or os.path.isfile(home + "/.config/openrouter/api_key"))
    pane = cap.RX_SID.match(sid or "") and os.path.isfile("%s/.claude/workspace-superengine/mod/sessions/%s.json" % (home, sid))
    return [("workspace pane", "there" if pane else "not in this session"), ("jev", "set up" if jev else "not set up")]


def fewzhun_facts(ws):
    """Is the notes brain (a separate plugin) set up for this folder, and where is its command? Read here, because its own
    guard refuses a shell command that names its files. The places are hooks/mod/logic.ts cliJsonCandidates."""
    if not any((p / ".claude" / "revxl" / "fewzhun.json").is_file() for p in [Path(ws), *Path(ws).parents]):
        return [("fewzhun", "not set up here")]
    out = [("fewzhun", "set up here")]
    flag = re.search(r"(?i)feed_fewzhun[ \t]*:[ \t]*['\"]?([^\s'\",}]*)", settings(ws))
    if flag and flag.group(1).lower() not in ("true", "yes", "on"):       # anything unclear counts as no
        out.append(("fewzhun feeding", "the owner kept this workspace out"))
    home, env = cap.home(), os.environ.get
    for d in (env("LOCALAPPDATA"), home + "/AppData/Local", env("XDG_DATA_HOME"), home + "/Library/Application Support", home + "/.local/share"):
        try:
            j = json.loads(bh.read_text(Path(d or "") / "revxl" / "fewzhun-superengine" / "cli.json")) if d else None
            if j and isinstance(j["cli"], str) and isinstance(j["version"], str):
                there = os.path.isfile(j["cli"])
                return out + [("fewzhun cli", cap.fwd(j["cli"]) if there else "none: it isn't installed"), ("fewzhun version", j["version"] if there else "none")]
        except (OSError, ValueError, KeyError, TypeError):
            continue
    return out + [("fewzhun cli", "none: it isn't installed")]


def facts(ws, sid):
    out = folder_facts(ws)
    if out[0][1] != "foreign":
        out += session_facts(ws, sid) + helper_facts(sid) + fewzhun_facts(ws)
    return out + [("now (UTC)", cap.now_iso()), ("today", datetime.date.today().isoformat()), ("plugin version", cap.plugin_version()),
                  ("plugin folder", cap.fwd(HERE.parent))]


def selftest():
    import shutil
    import tempfile
    ok, tmp, env = [], tempfile.mkdtemp(prefix="wsse-facts-"), dict(os.environ)

    def case(name, cond):
        ok.append(bool(cond))
        print("%s %d %s" % ("PASS" if cond else "FAIL", len(ok), name))

    def put(rel, text):
        p = Path(tmp) / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(text.encode("utf-8"))
        return p
    try:
        os.environ.update(HOME=tmp + "/home", USERPROFILE=tmp + "/home", APPDATA=tmp + "/none", LOCALAPPDATA=tmp + "/none")
        for k in ("CLAUDE_CONFIG_DIR", "JEV_API_BASE", "OPENROUTER_API_KEY", "XDG_DATA_HOME"):
            os.environ.pop(k, None)
        sid = "aaaaaaaa-1111-4222-8333-444444444444"
        os.makedirs(tmp + "/new")
        got = dict(facts(tmp + "/new", sid))
        case("an empty folder: never set up, no layout, nothing made", got["state"] == "never-set-up" and got["layout"] == "none" and got["session notes"].startswith("none yet; create sessions/") and os.listdir(tmp + "/new") == [])
        put("ws/CLAUDE.md", "# x\n")
        put("ws/.claude/workspace.yml", "layout: 2\r\nset_up_by: workspace-superengine\r\nverbosity: beginner   # x\r\ngoals:\r\n  status: deferred\r\nlinear:\r\n  status: configured\r\nprivacy:\r\n  redact_client_names: true\r\n")
        log = put("home/.claude/projects/p/%s.jsonl" % sid, '{"timestamp":"2026-12-30T23:59:00Z"}\n')
        state = lambda: {str(p): p.read_bytes() if p.is_file() else None for p in Path(tmp).rglob("*")}  # noqa: E731
        before = state()
        got = dict(facts(tmp + "/ws", sid))
        case("a set-up workspace: its settings, comments left out", (got["state"], got["layout"], got["verbosity"], got["goals status"], got["redact client names"], got["tasks are kept in"], got["environment"])
             == ("layout-2", 2, "beginner", "deferred", "yes", "Linear", "code"))
        case("the log, and notes named by the day the session began", got["transcript"] == cap.fwd(log) and got["transcript bytes"] > 0 and got["session notes"] == "none yet; create sessions/2026-12-30-aaaaaaaa.md")
        case("nothing was written", before == state())
        put("ws/sessions/archive/2026-12-30-aaaaaaaa.md", "---\nsession_id: %s\nstatus: closed\n---\n" % sid)
        case("notes that are there, also in the archive", dict(facts(tmp + "/ws", sid))["session notes"] == "sessions/archive/2026-12-30-aaaaaaaa.md (closed)")
        put("ws/sessions/2026-12-31-aaaaaaaa.md", "---\nsession_id: %s\nstatus: closed\n---\n" % sid)
        case("two files with this id: unclear, not a pick", dict(facts(tmp + "/ws", sid))["session notes"].startswith("unclear"))
        put("app/Claude/claude-code-sessions/a/o/local_x.json", json.dumps({"sessionId": "local_x", "cliSessionId": "bbbbbbbb-1111-4222-8333-444444444444", "priorCliSessionIds": [sid]}, separators=(",", ":")))
        os.environ["APPDATA"] = tmp + "/app"
        os.remove(tmp + "/ws/sessions/2026-12-31-aaaaaaaa.md")
        got = dict(facts(tmp + "/ws", "bbbbbbbb-1111-4222-8333-444444444444"))
        case("after a resume: the file from before, and its own id as the top one", (got["session notes"], got["earlier ids"], got["top session id"]) == ("sessions/archive/2026-12-30-aaaaaaaa.md (closed)", sid, sid))
        os.environ["APPDATA"] = tmp + "/none"
        case("no session id: said, never guessed", dict(facts(tmp + "/ws", ""))["session id"].startswith("none") and "session notes" not in dict(facts(tmp + "/ws", "../x")))
        got = dict(facts(tmp + "/ws", sid))
        case("no pane, no Jev", (got["workspace pane"], got["jev"]) == ("not in this session", "not set up"))
        put("home/.claude/workspace-superengine/mod/sessions/%s.json" % sid, "{}")
        put("home/.claude/skills/claude-x-jev/scripts/jev.py", "")
        put("home/.config/openrouter/api_key", "very-private")
        got = facts(tmp + "/ws", sid)
        case("a pane and Jev, and never the key", (dict(got)["workspace pane"], dict(got)["jev"]) == ("there", "set up") and "very-private" not in str(got))
        case("no Fewzhun: said, and nothing more", dict(facts(tmp + "/ws", sid))["fewzhun"] == "not set up here" and "fewzhun cli" not in dict(facts(tmp + "/ws", sid)))
        put(".claude/revxl/fewzhun.json", "{}")                          # in a folder above
        case("Fewzhun set up, its program gone", dict(facts(tmp + "/ws", sid))["fewzhun cli"].startswith("none"))
        cli = put("prog/cli.mjs", "")
        put("home/AppData/Local/revxl/fewzhun-superengine/cli.json", json.dumps({"cli": str(cli), "version": "0.2.5"}))
        got = dict(facts(tmp + "/ws", sid))
        case("Fewzhun set up: its command and version", (got["fewzhun"], got["fewzhun cli"], got["fewzhun version"], "fewzhun feeding" in got) == ("set up here", cap.fwd(str(cli)), "0.2.5", False))
        put("ws/.claude/workspace.yml", "layout: 2\nprivacy:\n  feed_fewzhun: false\n")
        case("Fewzhun kept out by the owner", "kept" in dict(facts(tmp + "/ws", sid))["fewzhun feeding"])
        for text, client, feed in (("privacy: {redact_client_names: true, feed_fewzhun: false}", "yes", True), ("privacy:\n  redact_client_names: yes\n  feed_fewzhun: 'no'", "yes", True),
                                   ("privacy: {feed_fewzhun: true}  # feed_fewzhun: false", "no", False), ("verbosity: standard", "no", False)):
            put("ws/.claude/workspace.yml", "layout: 2\n%s\n" % text)
            got = dict(facts(tmp + "/ws", sid))
            case("privacy, however it is written: %s" % text.replace("\n", " "), got["redact client names"] == client and ("fewzhun feeding" in got) == feed)
        os.remove(cli)
        case("Fewzhun's pointer to a missing program is no program", dict(facts(tmp + "/ws", sid))["fewzhun cli"].startswith("none"))
        put("law/firm.config.json", "{}")
        put("law/.claude/workspace.yml", "verbosity: beginner\n")
        got = dict(facts(tmp + "/law", sid))
        case("another plugin's folder: its name and nothing about it", got["state"] == "foreign" and "Clawyer" in got["foreign"] and "verbosity" not in got and "session id" not in got and "fewzhun" not in got)
    finally:
        os.environ.clear()
        os.environ.update(env)
        shutil.rmtree(tmp, ignore_errors=True)
    print("%d/%d passed" % (sum(ok), len(ok)))
    return 0 if all(ok) else 1


def main(argv):
    if argv[1:] == ["--selftest"]:
        return selftest()
    p = argparse.ArgumentParser(prog="facts.py")
    p.add_argument("workspace")
    p.add_argument("--session", default=os.environ.get("CLAUDE_CODE_SESSION_ID") or "")
    a = p.parse_args(argv[1:])
    ws = os.path.abspath(a.workspace)
    if not os.path.isdir(ws):
        print("No folder at %s." % ws, file=sys.stderr)
        return 2
    sys.stdout.buffer.write("".join("%s: %s\n" % (k, re.sub(r"\s+", " ", str(v))) for k, v in facts(ws, a.session)).encode("utf-8", "replace"))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
