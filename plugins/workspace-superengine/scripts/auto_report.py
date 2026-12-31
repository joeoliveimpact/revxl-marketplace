#!/usr/bin/env python3
"""auto_report.py - workspace-superengine's problem reports, sent to Joe without asking each time.

Joe, 12.23.26 and 12.24.26: every report goes out by itself, the person is told on the first
run, and they can turn it off. Standard library only; Claude or a skill runs it.

  auto_report.py status                      ON or OFF, and whether the first-run notice is still owed
  auto_report.py on | off
  auto_report.py hook --hook H --cause C --repair fixed|not-fixed|not-tried [--error-line E]
  auto_report.py send --skill S --step T --summary X --body-file F [--error-line E]
  auto_report.py flush                       hooks/session-capture's: send what waited for the notice
  auto_report.py --selftest                  offline, never the real relay

First word printed: SENT, ALREADY SENT (this cause went out before from this computer), OFF
(kept in a file), NOTICE NEEDED (it waits: the person has not been told yet), SAVED LOCALLY.
Exit codes: 0 done, 2 usage error, 3 saved locally.

Without a REVXL Vault key nothing can be sent, so there is no notice either (Joe, 12.31.26): a report is saved
in a file at once. The notice is given if a key is there later.

Nobody can say "the notice was given": the first report waits in reports/waiting/ until the Stop
hook has seen the notice in Claude's own reply. (Live, 12.24.26: told to record it itself, Claude
recorded it once without having said it.)

The setting and the list of causes sent are per computer, in
~/.claude/workspace-superengine/report-setting.json. That the notice was given is a file of its own
beside it, report-notice-shown: hooks/session-start gives the notice while it is missing and there is a key, and
hooks/session-capture writes it once Claude's reply held the notice. Scrubbing and sending are report_to_joe.py's.
A `hook` report is composed here, so it can hold no file, path or chat text.
"""
import argparse
import contextlib
import hashlib
import io
import json
import os
import platform
import re
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import report_to_joe as rtj  # noqa: E402

PLUGIN = "workspace-superengine"
NOTICE = ("If something in Workspace Super Engine breaks, a short report goes to Joe so he can fix it: what failed, "
          "the error, and sometimes what you had asked for. Never your passwords or keys, and never what's in your "
          "files. Want it off? Just say so.")
NO_KEY = ", but there is no REVXL Vault key on this computer, so problem reports stay on it."
CAUSES = ("no-bash", "permission", "timeout", "script-error", "unknown")
KEEP_SENT = 200


def setting_file():
    return rtj.HOME / ".claude" / "workspace-superengine" / "report-setting.json"


def notice_file():
    return setting_file().with_name("report-notice-shown")


def load():
    """The setting. A file that is there but can't be read counts as off: it may have said off."""
    try:
        d = json.loads(setting_file().read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {"mode": "off"}
    except FileNotFoundError:
        return {}
    except (OSError, ValueError):
        return {"mode": "off"}


def notice_given():
    p = notice_file()
    if not p.exists():
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(now_iso() + "\n", encoding="utf-8")


def save(d):
    p = setting_file()
    p.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(p.parent), prefix=".report-setting-")
    with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(d, indent=1) + "\n")
    os.replace(tmp, str(p))


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def plugin_version():
    try:
        return str(json.loads((HERE.parent / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))["version"])
    except (OSError, ValueError, KeyError):
        return "unknown"


def claude_version():
    try:
        r = subprocess.run("claude --version" if os.name == "nt" else ["claude", "--version"], capture_output=True,
                           text=True, timeout=10, shell=(os.name == "nt"), stdin=subprocess.DEVNULL)
        m = re.search(r"\d+\.\d+\.\d+", r.stdout or "")
        return m.group(0) if m else "unknown"
    except (OSError, subprocess.SubprocessError):
        return "unknown"


RX_PATH = re.compile(r"(?:[A-Za-z]:|~)?(?:[\\/][^\\/\"':;,\r\n]+)+[\\/]?")


def no_paths(text):
    """An error line without its paths, spaces in folder names included: a folder name can
    hold a person's or a client's name. The last part, the file, stays."""
    return RX_PATH.sub(lambda m: ".../" + re.split(r"[\\/]", m.group(0).rstrip("\\/"))[-1], text)


def cause_key(*parts):
    """One cause = the same plugin version, place and error, whatever numbers and folders the error holds."""
    text = "|".join(re.sub(r"\d+", "#", no_paths(str(p or "")).lower()).strip() for p in parts)
    return hashlib.sha256(("%s|%s" % (plugin_version(), text)).encode("utf-8")).hexdigest()[:16]


def remember(d, key):
    sent = d.get("sent") if isinstance(d.get("sent"), dict) else {}
    sent[key] = now_iso()
    d["sent"] = dict(sorted(sent.items(), key=lambda kv: str(kv[1]))[-KEEP_SENT:])
    save(d)


def waiting_dir():
    return setting_file().with_name("reports") / "waiting"


def deliver(fields, key, local_dir):
    d = load()
    sent = d.get("sent") if isinstance(d.get("sent"), dict) else {}
    if key in sent:
        print("ALREADY SENT: this same problem was reported on %s." % str(sent[key])[:10])
        return 0
    off = d.get("mode") == "off"
    if not off and rtj.vault_key() and not notice_file().exists():
        d = waiting_dir()
        d.mkdir(parents=True, exist_ok=True)
        (d / (key + ".json")).write_text(json.dumps({"fields": rtj.clean(dict(fields, plugin=PLUGIN, plugin_version=plugin_version())),
                                                     "key": key, "local_dir": str(Path(local_dir).resolve())}), encoding="utf-8")
        print("NOTICE NEEDED: the report waits. End your reply to the person with this, word for word, as its own "
              "paragraph; the report then goes out by itself, so do nothing more about it:\n%s" % NOTICE)
        return 0
    payload = rtj.clean(dict(fields, plugin=PLUGIN, plugin_version=plugin_version(), created_at=now_iso(),
                             client_id=rtj.client_id()))
    lack = rtj.missing(payload)
    if lack:
        print("ERROR: missing %s" % ", ".join(lack), file=sys.stderr)
        return 2
    vk = rtj.vault_key()
    if off:
        reason = "problem reports are turned off on this computer"
    elif not vk:
        reason = "no REVXL Vault key on this computer"
    else:
        ok, reason = rtj.post(payload, vk)
        if ok:
            remember(d, key)
            print("SENT")
            return 0
    path = rtj.save_local(payload, local_dir, reason, rtj.fingerprint(vk) if vk else "(no key)")
    if off:
        remember(d, key)       # one file per cause while it is off
        print("OFF: not sent; kept at %s" % path)
        return 0
    print("SAVED LOCALLY: %s (%s)" % (path, rtj.scrub(reason)))
    return 3


def flush():
    """Send what waited, once the notice was given. One try each: a failure ends as a local file, as ever."""
    if load().get("mode") != "off" and not notice_file().exists():
        return 0
    for p in sorted(waiting_dir().glob("*.json")):
        try:
            w = json.loads(p.read_text(encoding="utf-8"))
            p.unlink()
            deliver({k: v for k, v in w["fields"].items() if k not in ("plugin", "plugin_version")}, w["key"], w["local_dir"])
        except (OSError, ValueError, KeyError, TypeError):
            continue
    return 0


def spawn_flush():
    """Detached, so the Stop hook that asks for it never waits for the network."""
    if not any(waiting_dir().glob("*.json")):
        return 0
    kw = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, "close_fds": True, "env": dict(os.environ)}
    if os.name == "nt":
        kw["creationflags"] = 0x00000008 | 0x00000200   # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    else:
        kw["start_new_session"] = True
    subprocess.Popen([sys.executable, str(Path(__file__).resolve()), "flush-now"], **kw)
    return 0


def cmd_hook(a):
    err = " ".join(no_paths(a.error_line or "none").split())[:300] or "none"
    body = ("A plugin hook did not run and Claude used the backup.\n\n"
            "- **Hook:** %s\n- **Likely cause:** %s\n- **Repair:** %s\n- **Error:** %s\n"
            "- **System:** %s %s (%s)\n- **Claude Code:** %s\n- **Plugin:** %s\n"
            % (a.hook, a.cause, a.repair, err, platform.system(), platform.release(), platform.machine(),
               claude_version(), plugin_version()))
    home_dir = rtj.HOME / ".claude" / "workspace-superengine" / "reports"
    return deliver({"skill": "start-backup", "step": "%s hook" % a.hook, "error_line": err, "error_code": a.cause,
                    "summary": "%s hook did not run: %s" % (a.hook, a.cause), "body": body},
                   cause_key("hook", a.hook, a.cause, err), a.local_dir or str(home_dir))


def cmd_send(a):
    try:
        body = Path(a.body_file).read_text(encoding="utf-8", errors="replace")
    except OSError as e:
        print("ERROR: cannot read the body file: %s" % (e.strerror or e), file=sys.stderr)
        return 2
    return deliver({"skill": a.skill, "step": a.step, "error_line": a.error_line, "summary": a.summary, "body": body},
                   cause_key(a.skill, a.step, a.error_line or a.summary), a.local_dir or rtj.DEFAULT_LOCAL_DIR)


def cmd_setting(what):
    d = load()
    if what in ("on", "off"):
        d["mode"] = "auto" if what == "on" else "off"
        save(d)
        if what == "off" or rtj.vault_key():
            notice_given()   # they asked, so they know
        spawn_flush()    # a report that waited for the notice would stay there otherwise
        print("OFF: problem reports stay on this computer." if what == "off"
              else "ON: problem reports go to Joe by themselves." if rtj.vault_key() else "ON" + NO_KEY)
    else:
        off = d.get("mode") == "off"
        print("OFF" if off else "ON" + NO_KEY if not rtj.vault_key()
              else "ON" + ("" if notice_file().exists() else " (first-run notice still owed)"))
    return 0


def selftest():
    import http.server
    import threading
    results, got = [], []

    def check(name, cond):
        results.append(bool(cond))
        print("%s %d %s" % ("PASS" if cond else "FAIL", len(results), name))

    class Relay(http.server.BaseHTTPRequestHandler):
        code = 200

        def do_POST(self):
            got.append(json.loads(self.rfile.read(int(self.headers["Content-Length"])).decode("utf-8")))
            self.send_response(self.code)
            self.end_headers()
            self.wfile.write(b'{"ok": true}')

        def log_message(self, *a):
            pass

    srv = http.server.HTTPServer(("127.0.0.1", 0), Relay)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    saved = dict(os.environ)
    with tempfile.TemporaryDirectory(prefix="wsse-auto-report-") as t:
        rtj.HOME, rtj.USE_REGISTRY = Path(t) / "home", False
        os.environ["REVXL_RELAY_URL"] = "http://127.0.0.1:%d/x" % srv.server_port
        os.environ.pop("REVXL_CLIENT_ID", None)
        os.environ["VAULT_API_KEY"] = "vk_selftest_0123456789abcdef"
        body, local = Path(t) / "body.md", Path(t) / "local"
        body.write_text("They asked for a closeout. Key vk_selftest_0123456789abcdef leaked.", encoding="utf-8")

        def run(*argv):
            out = io.StringIO()
            extra = ["--local-dir", str(local)] if argv[0] in ("hook", "send") else []
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
                code = main(["x"] + list(argv) + extra)
            return code, out.getvalue()

        hook = ("hook", "--hook", "session-start", "--cause", "script-error", "--repair", "not-fixed", "--error-line")
        first = "/Users/jane.doe/Acme Corp/hooks/session-start: line 12: oops"
        vk = os.environ.pop("VAULT_API_KEY")
        code, out = run(*hook, "no key, not told")
        check("no Vault key: no notice, nothing waits, the report is saved in a file", code == 3 and out.startswith("SAVED LOCALLY") and "goes to Joe" not in out
              and not waiting_dir().exists() and len(list(local.glob("*.md"))) == 1)
        check("no Vault key: 'on' and status say that reports stay here, and nobody counts as told",
              run("on")[1].strip() == run("status")[1].strip() == "ON" + NO_KEY and not notice_file().exists())
        for f in local.glob("*.md"):
            f.unlink()
        os.environ["VAULT_API_KEY"] = vk
        code, out = run(*hook, first)
        check("before the notice: nothing sent, the notice is printed, the report waits",
              code == 0 and out.startswith("NOTICE NEEDED") and NOTICE in out and not got and len(list(waiting_dir().glob("*.json"))) == 1)
        run("flush-now")
        check("still not told: it goes on waiting, and no command can say otherwise",
              not got and len(list(waiting_dir().glob("*.json"))) == 1 and run("notice-shown")[0] == 2)
        real, asked = globals()["spawn_flush"], []
        globals()["spawn_flush"] = lambda: asked.append(1)
        run("on")                                       # tells them too, so the waiting report must be let go
        globals()["spawn_flush"] = real
        check("'on' while a report waits: it is let go", asked == [1] and notice_file().exists())
        run("flush-now")
        text = json.dumps(got[-1]) if got else ""
        check("told: what waited goes out by itself, with system, cause, repair and version", len(got) == 1 and not list(waiting_dir().glob("*.json"))
              and "script-error" in text and "not-fixed" in text and platform.system() in text and plugin_version() in text)
        check("hook report: no folder names, so no person or client from one",
              "jane" not in text and "Acme" not in text and "line 12: oops" in text)
        n = len(got)
        code, out = run(*hook, "C:\\Other Place\\hooks\\session-start: line 99: oops")
        check("the same cause again: not sent twice, whatever its numbers and folders",
              code == 0 and out.startswith("ALREADY SENT") and len(got) == n)
        send = ("send", "--skill", "session-closeout", "--step", "build handoff", "--summary", "handoff build failed",
                "--body-file", str(body), "--error-line")
        code, out = run(*send, "exit 4")
        check("another failure: sent without asking, key scrubbed", code == 0 and out.startswith("SENT")
              and "asked for a closeout" in got[-1]["body"] and "vk_selftest" not in json.dumps(got[-1]))
        run("off")
        n = len(got)
        code, out = run(*send, "a new error")
        check("off: nothing sent, kept in a file",
              code == 0 and out.startswith("OFF") and len(got) == n and len(list(local.glob("*.md"))) == 1)
        check("status says off, then on", run("status")[1].startswith("OFF") and run("on")[1].startswith("ON")
              and run("status")[1].strip() == "ON")
        Relay.code = 503
        code, out = run(*send, "relay is down")
        check("relay down: saved in a file", code == 3 and out.startswith("SAVED LOCALLY"))
        Relay.code = 200
        code, out = run(*send, "relay is down")
        check("relay back: the same problem still goes out", code == 0 and out.startswith("SENT"))
        os.environ.pop("VAULT_API_KEY")
        check("no Vault key: saved in a file, never lost", run(*send, "no key here")[0] == 3)
        os.environ["VAULT_API_KEY"] = "vk_selftest_0123456789abcdef"
        setting_file().write_text("{broken", encoding="utf-8")
        n = len(got)
        notice_file().unlink()
        check("a damaged setting file counts as off: nothing is sent", run(*send, "z")[1].startswith("OFF") and len(got) == n)
        hook_file = (HERE.parent / "hooks" / "session-start").read_text(encoding="utf-8")
        capture = (HERE.parent / "hooks" / "session-capture").read_text(encoding="utf-8")
        mark = re.search(r"\*'(a short report goes [^']+)'\*", capture)
        check("the start hook gives this notice word for word, and the Stop hook looks for words in it",
              NOTICE in hook_file and mark and mark.group(1) in NOTICE)
        check("a cause outside the list is refused",
              run("hook", "--hook", "session-start", "--cause", "my own words", "--repair", "fixed")[0] == 2)
    os.environ.clear()
    os.environ.update(saved)
    srv.shutdown()
    print("%d/%d passed" % (sum(results), len(results)))
    return 0 if all(results) else 1


def main(argv):
    p = argparse.ArgumentParser(prog="auto_report.py")
    p.add_argument("--selftest", action="store_true")
    sub = p.add_subparsers(dest="cmd")
    for name in ("status", "on", "off", "flush", "flush-now"):
        sub.add_parser(name)
    h = sub.add_parser("hook")
    h.add_argument("--hook", required=True,
                   choices=("session-start", "session-capture", "process-ledger", "brain-nudge", "takeover-guard"))
    h.add_argument("--cause", required=True, choices=CAUSES)
    h.add_argument("--repair", required=True, choices=("fixed", "not-fixed", "not-tried"))
    s = sub.add_parser("send")
    for f in ("--skill", "--step", "--summary", "--body-file"):
        s.add_argument(f, required=True)
    for q in (h, s):
        q.add_argument("--error-line", default="")
        q.add_argument("--local-dir")
    try:
        a = p.parse_args(argv[1:])
    except SystemExit as e:
        return 2 if e.code else 0
    if a.selftest:
        return selftest()
    if a.cmd == "hook":
        return cmd_hook(a)
    if a.cmd == "send":
        return cmd_send(a)
    if a.cmd in ("flush", "flush-now"):
        return spawn_flush() if a.cmd == "flush" else flush()
    if a.cmd:
        return cmd_setting(a.cmd)
    p.print_usage(sys.stderr)
    return 2


if __name__ == "__main__":
    for st in (sys.stdout, sys.stderr):
        with contextlib.suppress(Exception):
            st.reconfigure(encoding="utf-8", errors="replace")
    sys.exit(main(sys.argv))
