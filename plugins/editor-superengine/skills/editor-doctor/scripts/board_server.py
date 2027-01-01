"""The editor boards' local server (S4a): one per workspace, stdlib only.

Claude starts it in the background from the client's workspace folder, never the client:
  <editor python> -X utf8 -I board_server.py [--root <workspace>] [--idle 14400] [--grace 900]
It copies the boards first (board_sync.py), then prints one line, "Editor boards: http://127.0.0.1:<port>/".
A live server for the same workspace is reused: the line names it and this process exits.

URLs (the same whatever editor.config.json `paths` says; the disk folders come from `paths`):
  GET/HEAD /editor/<board>/<file>          shared board copy, <paths.editor>/<board>/ (boards in boards.json only)
  GET/HEAD /videos/<reel>/<file>           the reel's files, <paths.videos>/<reel>/ (HTTP Range -> 206, for seeking)
  GET/HEAD /videos/<reel>/config.json?picture=current   config with the current Sound Board picture (read only)
  POST     /videos/<reel>/__state?name=<board>   writes <paths.videos>/<reel>/<board>.state.json, one .prev kept
  POST     /videos/<reel>/__save?board=<board>&name=<file>   writes a Send output listed in boards.json "writes"
  POST     /heartbeat                      keeps the server alive; answers {"ok": true, "id": ...}
Every request needs Host 127.0.0.1:<port> or localhost:<port>. Every POST needs the matching Origin and
Content-Type application/json, a JSON body of at most 2 MB, and an existing reel folder (never created).
JSON, HTML and JS are sent with Cache-Control: no-store. Binds 127.0.0.1 only.
It exits on its own after --idle seconds without a heartbeat, or --grace seconds when no board ever opens.
Port: the one a cut-off server held (so an open board page reconnects), else ports.board in editor/editor.config.json
(8747), else any free port. <paths.editor>/.board-server.json
names the running server (url, port, pid, id). Exit 1 with a plain "✗ Editor boards: ..." line when it can't start.
"""
import argparse, hashlib, http.server, io, itertools, json, os, re, secrets, signal, socket, sys, tempfile, threading, time, urllib.parse, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "_shared"))
sys.path.insert(0, str(HERE))
from win_encoding import ensure_utf8_output  # noqa: E402
import runtime as rt  # noqa: E402
import board_sync  # noqa: E402
import hub_rows  # noqa: E402
from sound_picture import find_picture, picture_label  # noqa: E402

DEFAULT_PORT = 8747
MAX_BODY = 2 * 1024 * 1024
DRAIN_MAX = 8 * MAX_BODY  # ponytail: bigger bodies are refused unread; the client may then see a reset, not the 413
REEL = re.compile(r"^[A-Za-z0-9_][A-Za-z0-9_. -]{0,119}$")
INFO = ".board-server.json"


def inside(path, top):
    a, b = os.path.normcase(path), os.path.normcase(top)
    try:
        return os.path.commonpath([a, b]) == b
    except ValueError:  # different drives
        return False


def safe_reel(reel):
    return bool(REEL.match(reel)) and not reel.endswith((".", " "))


def refresh_hub(root):
    try:
        return hub_rows.refresh(root, render_frames=False)
    except (OSError, ValueError, KeyError, IndexError, hub_rows.subprocess.SubprocessError) as e:
        print(f"Editor hub refresh failed: {e}", file=sys.stderr, flush=True)
        return None


def hub_stale(videos_dir, data_path):
    """A reel file, or the Cockpit's record of what Claude has read, is newer than hub-data.json: an open page would
    show an old step or keep asking for go. Stat calls only."""
    try:
        at = data_path.stat().st_mtime_ns
        seen = data_path.with_name("cockpit-state.json")
        if seen.is_file() and seen.stat().st_mtime_ns > at:
            return True
        for reel in os.scandir(videos_dir):
            if not reel.is_dir():
                continue
            for sub in ("", "raw", "work", "renders", "sound", "motion/review", "grade", "cover", "trials"):
                folder = os.path.join(reel.path, sub)
                if os.path.isdir(folder) and (os.stat(folder).st_mtime_ns > at
                                              or any(e.stat().st_mtime_ns > at for e in os.scandir(folder) if e.is_file())):
                    return True
    except OSError:
        return True
    return False


def board_of(name, boards):
    """The board whose state or Send file this is. The hub's files are not a board's: nothing is versioned."""
    for board, entry in boards.items():
        if board != "hub" and (name == board + ".state.json" or name in entry.get("writes", [])):
            return board
    return None


def board_version(folder, board, boards):
    """One short mark for everything a board has saved in a reel: its state and its Sends."""
    h = hashlib.sha1()
    for name in [board + ".state.json", *boards[board].get("writes", [])]:
        try:
            with open(os.path.join(folder, name), "rb") as fh:
                data = fh.read()
        except OSError:
            data = None
        h.update(name.encode() + b"\0" + (b"-" if data is None else str(len(data)).encode() + b":" + data))
    return h.hexdigest()[:16]


def changes(path, body):
    """A save that says something new. A board may save back what it just read (the Sound Board does on opening):
    that overwrites nothing and is no newer save."""
    try:
        with open(path, "rb") as fh:
            old = json.loads(fh.read().decode("utf-8"))
    except (OSError, UnicodeDecodeError, ValueError):
        return True
    new = json.loads(body.decode("utf-8"))  # already checked to be JSON
    for doc in (old, new):
        if isinstance(doc, dict):
            doc.pop("saved_at", None)
    return old != new


def fresh_temp(folder, name, data):
    """A new file of ours in the reel folder. Never a name that was there before: a link left under it would be
    written through, to wherever it points."""
    fd, path = tempfile.mkstemp(dir=folder, prefix=name + ".", suffix=".tmp")
    with os.fdopen(fd, "wb") as fh:
        fh.write(data)
    os.chmod(path, 0o644)  # mkstemp's own is owner only
    return path


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    # Windows SO_REUSEADDR lets a second socket take a port that is already listening, which would hide a busy port.
    allow_reuse_address = sys.platform != "win32"

    def __init__(self, addr, root, boards, editor_dir, videos_dir):
        super().__init__(addr, Handler)
        self.root, self.boards = root, boards
        self.editor_dir, self.videos_dir = str(editor_dir), str(videos_dir)
        self.id = secrets.token_hex(8)
        self.lock = threading.Lock()  # ponytail: one lock for every state write; per-file locks if boards ever contend
        self.writers = {}  # (reel folder, board) -> (page, when) of the last save through here: see do_POST
        self.clock = itertools.count(time.time_ns())  # orders reads and saves, and stays ahead of an earlier run's
        self.started = self.last_beat = time.monotonic()
        self.beaten = False
        self.info_path = None  # its file's time = when a board page was last open (the Cockpit mod reads it)
        refresh_hub(root)

    def touch(self):
        self.last_beat, self.beaten = time.monotonic(), True
        if self.info_path:
            try:
                os.utime(self.info_path)
            except OSError:
                pass


class Handler(http.server.SimpleHTTPRequestHandler):
    server_version = "EditorBoards/1"
    timeout = 15  # a client that stops sending mid-request can't hold a thread forever
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
                      ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml"}  # Windows registry can say text/plain

    def log_message(self, *args):
        pass

    def end_headers(self):
        # which version of a board's files this answer is about, so a page knows what it has read (board-client.js)
        said = getattr(self, "_version", None) or self._read_version()
        if said:
            self.send_header("X-Board-Version", said)
        # state, config and the pages that read them must never come from the browser cache
        if self.path.split("?")[0].endswith((".json", ".html", ".js", "/")):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _read_version(self):
        """For a GET of one of a board's own files (there or not): "<board> <when>.<content>"."""
        if self.command not in ("GET", "HEAD"):
            return None
        parts = urllib.parse.unquote(getattr(self, "path", "").split("?", 1)[0]).split("/")
        if len(parts) != 4 or parts[:2] != ["", "videos"] or not safe_reel(parts[2]):
            return None
        board = board_of(parts[3], self.server.boards)
        folder = os.path.realpath(os.path.join(self.server.videos_dir, parts[2]))
        if not board or not inside(folder, os.path.realpath(self.server.videos_dir)):
            return None
        return f"{board} {self._at}.{board_version(folder, board, self.server.boards)}"

    # ---- gates -----------------------------------------------------------------------------------------
    def _allowed(self, name):
        port = self.server.server_address[1]
        ok = {f"127.0.0.1:{port}", f"localhost:{port}"} if name == "Host" else \
             {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}
        vals = self.headers.get_all(name) or []
        return len(vals) == 1 and vals[0] in ok

    def _host_ok(self):
        if self._allowed("Host"):
            return True
        self.send_error(403, "Host must be 127.0.0.1 or localhost on this port")
        return False

    # ---- GET / HEAD --------------------------------------------------------------------------------------
    def do_GET(self):
        self._at = next(self.server.clock)  # before the file is opened: a save that lands meanwhile counts as newer
        if self._host_ok():
            super().do_GET()

    def do_HEAD(self):
        self._at = next(self.server.clock)
        if self._host_ok():
            super().do_HEAD()

    def list_directory(self, path):
        self.send_error(404, "File not found")
        return None

    def _target(self):
        """Real path of an allowed file, or None after the error was sent."""
        raw = self.path.split("?", 1)[0].split("#", 1)[0]
        try:
            p = urllib.parse.unquote(raw, errors="strict")
        except UnicodeDecodeError:
            self.send_error(400, "Bad path")
            return None
        parts = p.split("/")
        if parts[0] != "" or "\\" in p or "\0" in p:
            self.send_error(403, "Forbidden")
            return None
        parts = parts[1:]
        slash = len(parts) > 1 and parts[-1] == ""
        if slash:
            parts = parts[:-1]
        if len(parts) < 2 or any(s == "" or s.startswith(".") or ":" in s for s in parts):
            self.send_error(403, "Forbidden")
            return None
        top, name = parts[0], parts[1]
        if top == "editor" and name in self.server.boards:
            base_top = self.server.editor_dir
        elif top == "videos" and safe_reel(name):
            base_top = self.server.videos_dir
        else:
            self.send_error(403, "Forbidden")
            return None
        real_top = os.path.realpath(base_top)
        real_base = os.path.realpath(os.path.join(base_top, name))
        full = os.path.realpath(os.path.join(base_top, *parts[1:]))
        if not (inside(real_base, real_top) and inside(full, real_base)):  # symlinks resolved, then checked
            self.send_error(403, "Forbidden")
            return None
        if os.path.isdir(full):
            if not slash:
                q = self.path.partition("?")[2]
                self.send_response(301)
                self.send_header("Location", raw + "/" + ("?" + q if q else ""))
                self.send_header("Content-Length", "0")
                self.end_headers()
                return None
            full = os.path.join(full, "index.html")
        elif slash:
            full = ""
        if not os.path.isfile(full):
            self.send_error(404, "File not found")
            return None
        return full

    def send_head(self):
        route = urllib.parse.urlsplit(self.path)
        if route.path == '/editor/hub/hub-data.json':
            requested = urllib.parse.parse_qs(route.query).get('reel', [''])[0]
            with self.server.lock:
                try:
                    data = hub_rows.read(Path(self.server.editor_dir) / 'hub/hub-data.json', {})
                except (OSError, ValueError):
                    data = {}
                if (not data or hub_stale(Path(self.server.videos_dir), Path(self.server.editor_dir) / 'hub/hub-data.json')
                        or (requested and not any(r['id'] == requested for r in data.get('reels', [])))):
                    refresh_hub(self.server.root)
        path = self._target()
        if path is None:
            return None
        parts = urllib.parse.unquote(route.path).split('/')
        if (len(parts) == 4 and parts[1] == 'videos' and parts[3] == 'config.json'
                and route.query == 'picture=current'):
            # Resolve at page load: a sound-pass config may predate the motion preview.
            # Only the response changes; never overwrite the user's config or cue decisions.
            cfg = json.loads(Path(path).read_text(encoding='utf-8'))
            reel = Path(self.server.videos_dir) / parts[2]
            picture = find_picture(reel)
            if picture:
                cfg.update(picture=picture.name, picture_url=picture.relative_to(reel).as_posix(),
                           picture_label=picture_label(picture))
            msg = json.dumps(cfg).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(msg)))
            self.end_headers()
            return io.BytesIO(msg)
        try:
            f = open(path, "rb")
        except OSError:
            self.send_error(404, "File not found")
            return None
        size = os.fstat(f.fileno()).st_size
        rng = self.headers.get("Range")
        if not rng:
            self.send_response(200)
            self.send_header("Content-Type", self.guess_type(path))
            self.send_header("Accept-Ranges", "bytes")  # advertise Range so the browser seeks video with it
            self.send_header("Content-Length", str(size))
            self.end_headers()
            return f
        m = re.match(r"bytes=(\d*)-(\d*)", rng.strip())
        if not m or not (m.group(1) or m.group(2)):
            f.close()
            self.send_error(400, "Malformed Range header")
            return None
        if m.group(1):
            start = int(m.group(1))
            end = min(int(m.group(2)) if m.group(2) else size - 1, size - 1)
        else:  # suffix form: bytes=-N is the LAST n bytes
            start, end = max(0, size - int(m.group(2))), size - 1
        if start >= size or end < start:
            f.close()
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers()
        f.seek(start)
        return _Bounded(f, end - start + 1)

    # ---- POST and other writes ------------------------------------------------------------------------------
    def _read_body(self):
        """The body, or None when it is over MAX_BODY. Always read first, so an early refusal can't reset the socket."""
        try:
            n = max(0, int(self.headers.get("Content-Length") or 0))
        except ValueError:
            n = 0
        if n <= MAX_BODY:
            return self.rfile.read(n)
        while 0 < n <= DRAIN_MAX:
            chunk = self.rfile.read(min(n, 65536))
            if not chunk:
                break
            n -= len(chunk)
        return None

    def _write_gate(self, body):
        if not self._host_ok():
            return False
        if not self._allowed("Origin"):
            self.send_error(403, "Origin must be this board server")
            return False
        if self.headers.get_content_type() != "application/json":
            self.send_error(403, "Content-Type must be application/json")
            return False
        if body is None:
            self.send_error(413, f"Body must be at most {MAX_BODY} bytes")
            return False
        return True

    def _refuse_write(self):
        if self._write_gate(self._read_body()):
            self.send_error(405, "Only POST is supported")

    do_PUT = do_DELETE = do_PATCH = _refuse_write

    def do_POST(self):
        body = self._read_body()
        if not self._write_gate(body):
            return
        try:
            json.loads(body.decode("utf-8"))  # reject anything that is not JSON
        except (UnicodeDecodeError, ValueError):
            self.send_error(400, "Body must be UTF-8 JSON")
            return
        route, _, query = self.path.partition("?")
        if route == "/heartbeat":
            self.server.touch()
            return self._json({"ok": True, "id": self.server.id, "root": str(self.server.root)})
        parts = urllib.parse.unquote(route).split("/")
        if len(parts) != 4 or parts[:2] != ["", "videos"] or parts[3] not in ("__state", "__save"):
            self.send_error(404, "No such endpoint")
            return
        q = urllib.parse.parse_qs(query, keep_blank_values=True)
        one = {k: v[0] for k, v in q.items() if len(v) == 1}
        boards = self.server.boards
        if parts[3] == "__state":  # ?name=<board>  ->  <board>.state.json, one .prev kept
            ok = set(q) == {"name"} == set(one) and one["name"] in boards
            fname, keep_prev = one.get("name", "") + ".state.json", True
        else:  # ?board=<board>&name=<file>  ->  <file>, a Send output listed in that board's boards.json "writes"
            fname, keep_prev = one.get("name", ""), False
            ok = (set(q) == {"board", "name"} == set(one) and one["board"] in boards
                  and fname in boards[one["board"]].get("writes", [])
                  and not fname.startswith(".") and not any(c in fname for c in "/\\:") and ".." not in fname)
        if not ok or not safe_reel(parts[2]):
            self.send_error(403, "board and name must be listed in boards.json and the reel one plain folder name")
            return
        real_top = os.path.realpath(self.server.videos_dir)
        folder = os.path.realpath(os.path.join(self.server.videos_dir, parts[2]))
        if not inside(folder, real_top) or os.path.normcase(folder) == os.path.normcase(real_top) or not os.path.isdir(folder):
            self.send_error(404, "No such reel folder")
            return
        dest = os.path.join(folder, fname)
        if os.path.islink(dest):
            self.send_error(403, "Forbidden")
            return
        board = board_of(fname, boards)  # None for the hub's own lists: they are read, added to and written whole
        base, tab = self.headers.get("X-Board-Base"), self.headers.get("X-Board-Tab")
        with self.server.lock:
            new = board and changes(dest, body)
            if new and base:
                # Refused only when ANOTHER PAGE saved after this one last read or saved. What Claude's scripts rewrite
                # (a redraw, a re-cut) is not another window: the user's next click is taken, as before.
                last = self.server.writers.get((folder, board))
                when = base.split(".")[0]
                if last and last[0] != tab and last[1] > (int(when) if when.isdigit() else 0):
                    self._version = f"{board} {next(self.server.clock)}.{board_version(folder, board, boards)}"
                    return self._json({"ok": False, "error": "Saved from another window since this page opened."}, 409)
            temps = []
            try:
                temps.append(fresh_temp(folder, fname, body))
                if keep_prev and os.path.exists(dest):  # copy, so a crash between steps never leaves the board without a state file
                    with open(dest, "rb") as fh:
                        temps.append(fresh_temp(folder, fname + ".prev", fh.read()))
                    os.replace(temps[-1], dest + ".prev")
                os.replace(temps[0], dest)  # atomic: a crash never leaves half a file
            finally:
                for left in temps:
                    if os.path.lexists(left):
                        os.unlink(left)
            if board:
                at = next(self.server.clock)
                if new:
                    self.server.writers[(folder, board)] = (tab, at)
                self._version = f"{board} {at}.{board_version(folder, board, boards)}"
        self.server.touch()
        self._json({"ok": True, "wrote": f"videos/{parts[2]}/{fname}", "bytes": len(body)})

    def _json(self, obj, status=200):
        msg = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(msg)))
        self.end_headers()
        self.wfile.write(msg)


class _Bounded:
    """Wraps a file so copyfile() stops after the requested slice."""

    def __init__(self, fh, remaining):
        self.fh, self.remaining = fh, remaining

    def read(self, n=-1):
        if self.remaining <= 0:
            return b""
        if n is None or n < 0 or n > self.remaining:
            n = self.remaining
        data = self.fh.read(n)
        self.remaining -= len(data)
        return data

    def close(self):
        self.fh.close()


def live_server(info_path, root):
    """URL of a running server for this workspace, else None: its heartbeat must give the file's id and serve `root`
    (a copied workspace carries the first one's file, and must not open the first one's boards)."""
    try:
        info = json.loads(info_path.read_text(encoding="utf-8"))
        base = f"http://127.0.0.1:{int(info['port'])}"
        req = urllib.request.Request(base + "/heartbeat", data=b"{}", method="POST",
                                     headers={"Origin": base, "Content-Type": "application/json"})
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=3) as r:  # never a proxy
            said = json.loads(r.read())
        same = os.path.normcase(str(said.get("root"))) == os.path.normcase(str(root))
        return info["url"] if said.get("id") == info["id"] and same else None
    except (OSError, ValueError, KeyError, TypeError):
        return None


def plugin_version():
    try:
        said = json.loads((Path(__file__).resolve().parents[3] / ".claude-plugin/plugin.json").read_text(encoding="utf-8"))
        return [int(n) for n in str(said["version"]).split(".")]
    except (OSError, ValueError, KeyError, TypeError):
        return []


def outdated(info_path):
    """After an update: stop a live server an older version of the plugin started, or new boards would talk to old
    code (it can't keep two windows apart). A newer one is left alone, so two versions never stop each other."""
    try:
        info = json.loads(info_path.read_text(encoding="utf-8"))
        if (info.get("plugin") or []) >= plugin_version():
            return False
        os.kill(int(info["pid"]), signal.SIGTERM)
    except (OSError, ValueError, KeyError, TypeError):
        return False
    end = time.monotonic() + 10
    while answering(int(info["port"])) and time.monotonic() < end:
        time.sleep(0.1)
    return True


def start_lock(path, wait=60):
    """One start at a time per workspace. An OS lock on an open file: the system drops it when the holder exits, so a
    crash can't leave it stuck. Close the file to release it."""
    fh = open(path, "a+b")
    end = time.monotonic() + wait
    while True:
        try:
            if os.name == "nt":
                import msvcrt
                fh.seek(0)
                msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return fh
        except OSError:
            if time.monotonic() > end:
                fh.close()
                raise
            time.sleep(0.05)


def answering(port):
    """Something already listens there. Windows lets 127.0.0.1 bind over another program's 0.0.0.0 or [::]."""
    for family, host in ((socket.AF_INET, "127.0.0.1"), (socket.AF_INET6, "::1")):
        try:
            with socket.socket(family) as s:
                s.settimeout(0.25)
                if s.connect_ex((host, port)) == 0:
                    return True
        except OSError:  # no IPv6 here
            pass
    return False


def watchdog(httpd, idle, grace):
    while True:
        time.sleep(0.25)
        now = time.monotonic()
        if (httpd.beaten and now - httpd.last_beat > idle) or (not httpd.beaten and now - httpd.started > grace):
            httpd.shutdown()
            return


def main(argv=None):
    ensure_utf8_output()
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--root", default=".", help="the client's workspace folder (default: cwd)")
    ap.add_argument("--idle", type=float, default=14400, help="seconds without a heartbeat before it stops")
    ap.add_argument("--grace", type=float, default=900, help="seconds to wait for the first heartbeat")
    a = ap.parse_args(argv)
    root = Path(a.root).resolve()
    try:
        editor_dir, videos_dir = board_sync.workspace_paths(root)
        boards = board_sync.load_manifest()
        if not board_sync.is_real(editor_dir):  # never bind or write through a link or junction
            print(f"✗ Editor boards: the {editor_dir.name} folder is a link to somewhere else, so the boards won't start.", flush=True)
            return 1
        board_sync.sync(root)
    except (OSError, ValueError, KeyError) as e:
        print(f"✗ Editor boards: couldn't prepare the boards: {e}", flush=True)
        return 1
    info_path = editor_dir / INFO
    try:  # held until this start has written its file, so the next one finds it; *.tmp is already git-ignored
        lock = start_lock(editor_dir / ".board-server.lock.tmp")
    except OSError as e:
        print(f"✗ Editor boards: another start is still busy: {e}", flush=True)
        return 1
    url = live_server(info_path, root)
    if url and not outdated(info_path):
        refresh_hub(root)
        lock.close()
        print(f"Editor boards: {url}", flush=True)
        return 0
    try:
        port = int((rt.read_config(root).get("ports") or {}).get("board") or DEFAULT_PORT)
        if not 0 < port < 65536:
            port = DEFAULT_PORT
    except (TypeError, ValueError):
        port = DEFAULT_PORT
    configured = port
    try:  # a file left by a killed server names the port its open board page still points at
        left = json.loads(info_path.read_text(encoding="utf-8"))
        old = int(left["port"]) if left.get("configured") == port else 0  # a changed ports.board wins
        seen = info_path.stat().st_mtime
    except (OSError, ValueError, KeyError, TypeError):
        old, seen = 0, None
    try:
        httpd = None
        for p in ([old] if 0 < old < 65536 else []) + [port]:
            if answering(p):
                continue
            try:
                httpd = Server(("127.0.0.1", p), root, boards, editor_dir, videos_dir)
                break
            except OSError:  # busy
                pass
        if httpd is None:
            httpd = Server(("127.0.0.1", 0), root, boards, editor_dir, videos_dir)
    except OSError as e:
        print(f"✗ Editor boards: couldn't open a local port: {e}", flush=True)
        return 1
    port = httpd.server_address[1]
    url = f"http://127.0.0.1:{port}/"
    tmp = info_path.with_name(INFO + ".tmp")
    tmp.write_text(json.dumps({"url": url, "port": port, "configured": configured, "pid": os.getpid(), "id": httpd.id,
                               "plugin": plugin_version()}) + "\n", encoding="utf-8")
    os.replace(tmp, info_path)
    if seen:  # a restore is not a page being open
        os.utime(info_path, (seen, seen))
    httpd.info_path = info_path
    lock.close()
    print(f"Editor boards: {url}", flush=True)
    threading.Thread(target=watchdog, args=(httpd, a.idle, a.grace), daemon=True).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
        try:
            if json.loads(info_path.read_text(encoding="utf-8")).get("id") == httpd.id:
                info_path.unlink()
        except (OSError, ValueError):
            pass
    print("Editor boards stopped: no board was open.", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
