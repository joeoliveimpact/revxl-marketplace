"""S5 done-test (part B): the Sound Board end to end through the board server, plus the ways it must refuse.

  EDITOR_SE_HOME=<state> python -X utf8 -I tests/editor/sound_board_test.py [--case <name>]

<state> is an installed editor state folder (node, chrome-headless-shell, puppeteer-core, ffmpeg); it is only read.
Cases: the names list in main() (default: all). A sound is in unless the user turned it off. Each case builds its own reel
by hand (config.json, waveforms.json, a tiny mp4) and opens its own browser, so any one can run alone.
Prints one "✓ <case>" / "✗ <case>: <why>" line per case, then "N passed, M failed". Exit 0 only when all pass.
"""
import argparse, contextlib, http.client, io, json, os, shutil, socket, subprocess, sys, tempfile, threading
from pathlib import Path
from unittest.mock import patch

PLUGIN = Path(__file__).resolve().parents[2] / "plugins/editor-superengine"
DOCTOR = PLUGIN / "skills/editor-doctor/scripts"
sys.path.insert(0, str(PLUGIN / "skills/_shared"))
sys.path.insert(0, str(DOCTOR))
from win_encoding import ensure_utf8_output  # noqa: E402
import runtime as rt  # noqa: E402
import check_deps  # noqa: E402  (writes editor.config.json the way the doctor does)

SERVER = DOCTOR / "board_server.py"
CLICK = Path(__file__).resolve().parent / "sound_board_click.js"
DUR = 3.0
LIBRARY = [{"file": "tick.wav", "duration": 0.3, "peak_dbfs": -3.0, "rms_dbfs": -20.0},
           {"file": "long-swoosh.wav", "duration": 2.4, "peak_dbfs": -2.0, "rms_dbfs": -18.0}]
CUES = [{"id": "c01", "beat": "Opening hit", "short": "hit", "why": "the first word", "time": 0.5, "candidates": ["tick.wav"]},
        {"id": "c02", "beat": "Second tick", "short": "tick", "why": "the list starts", "time": 0.8, "candidates": ["tick.wav"]},
        {"id": "c03", "beat": "Closer", "short": "end", "why": "the last line", "time": 2.0, "candidates": ["long-swoosh.wav"]}]
PAYLOAD_KEYS = {"project", "picture", "fps", "latency_ms", "bed", "unassigned", "cues", "rejected", "undecided",
                "music_request", "auto_level", "unmarked"}
LINE = "#musiclist .mline:nth-child(%d)"
# board bed rows, the shape new_board.py writes into config.json beds[]
BEDS = [{"file": "pack-bed.wav", "duration": 4.0, "peak_dbfs": -3.0, "rms_dbfs": -18.0, "lufs": -16.0, "title": "Pack Bed",
         "mood": "calm", "origin": "pack", "licence_ok": True, "rights_confirmed": True, "suggest_entry_s": 0.5},
        {"file": "my-track.wav", "duration": 4.0, "peak_dbfs": -3.0, "rms_dbfs": -18.0, "lufs": -16.0, "title": "My Track",
         "mood": "upbeat", "origin": "own", "licence_ok": True, "rights_confirmed": False, "suggest_entry_s": 1.5,
         "play_lufs": -14.0}]


def js(code):
    return {"do": "run", "js": code + "; 1"}


def fine(row):
    """Open Fine-tune on sound <row> (1-based, in the reel's cue order)."""
    return js(f"focusIdx={row - 1}; setView('fine')")


def key(row, k):
    return js(f"focusIdx={row - 1}; document.body.dispatchEvent(new KeyboardEvent('keydown', {{key: '{k}', bubbles: true}}))")


def off(row):
    """Fine-tune > Remove it on one of Claude's sounds (or "Add it back"), then back to the list."""
    return [fine(row), {"do": "click", "sel": "#removeit"}, js("setView('list')")]


NUDGE = "#nudges button:nth-child(4)"                  # +100 ms
TOOLONG = "#v-list [data-ids='%s'] .sw"                # a row's Swap / Add button, by the cue ids it holds
# beat_sync: the shapes new_board.py writes (beds[i].grid, library[i].peak_s), built by hand to the shared interface
GRID = {"bpm": 120.0, "period_s": 0.5, "phase_s": 0.12, "downbeat_s": 0.12, "confidence": 0.95}
SYNC_LIB = [{"file": "tick.wav", "duration": 0.5, "peak_dbfs": -3.0, "rms_dbfs": -20.0, "peak_s": 0.25},
            {"file": "long-swoosh.wav", "duration": 2.4, "peak_dbfs": -2.0, "rms_dbfs": -18.0}]
SYNC_BEDS = [dict(BEDS[0], file="grid-bed.wav", title="Grid Bed", duration=8.0, suggest_entry_s=0.5, grid=GRID),
             dict(BEDS[0], file="flat-bed.wav", title="Flat Bed", duration=8.0, suggest_entry_s=0.5, grid=None)]
# entry 0 with the offset on a beat puts the reel beats on k * 0.5 s: c01 sits 0.03 s after one (inside the
# min(period/8, 80 ms) = 62.5 ms window), c02 0.2 s after one (outside), c03 exactly on one
SYNC_CUES = [{"id": "c01", "beat": "Hit", "short": "hit", "why": "near a beat", "time": 1.03, "candidates": ["tick.wav"]},
             {"id": "c02", "beat": "Off", "short": "off", "why": "between beats", "time": 1.7, "candidates": ["long-swoosh.wav"]},
             {"id": "c03", "beat": "On", "short": "on", "why": "on a beat", "time": 2.0, "candidates": ["long-swoosh.wav"]}]


class Fail(Exception):
    pass


def need(ok, why):
    if not ok:
        raise Fail(why)


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def find_tools():
    found, missing = {}, []
    for name in ("node", "chrome", "ffmpeg"):
        try:
            found[name] = rt.tool(name)
            if not Path(found[name]).is_file():
                missing.append(name)
        except (KeyError, OSError, ValueError):
            missing.append(name)
    pup = rt.state_dir() / "hyperframes/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js"
    if not pup.is_file():
        missing.append("puppeteer-core")
    found["pup"] = str(pup)
    return found, missing


def run(args, env=None):
    return subprocess.run(args, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)


def write_json(p, obj):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, indent=1), encoding="utf-8")


def load(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def picture_case():
    """Picture selection + generated board config, without rendering or a browser."""
    sys.path.insert(0, str(PLUGIN / "skills/reel-sound-pass/scripts"))
    import new_board
    from _media import find_picture
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        reel = root / "videos/test"
        reel.joinpath("work/renders").mkdir(parents=True)
        reel.joinpath("renders").mkdir()
        cut = reel / "work/renders/master-1.mp4"
        cut.write_bytes(b"fixture")
        os.utime(cut, (150, 150))
        write_json(reel / "config.json", {"picture": cut.name, "picture_url": "work/renders/master-1.mp4"})
        selection = reel / "motion-review-selection.json"
        selection.write_bytes(b"{}")
        os.utime(selection, (200, 200))
        preview = reel / "renders/test Preview 720p - 11.16.26.mp4"
        preview.write_bytes(b"fixture")
        os.utime(preview, (300, 300))
        partial = preview.with_name("test Preview 720p - newer.partial.mp4")
        partial.write_bytes(b"unfinished")
        os.utime(partial, (400, 400))
        need(find_picture(reel) == preview, "newer motion preview must win")
        os.utime(selection, (400, 400))
        need(find_picture(reel) == preview, "an incomplete Motion selection must not hide a preview newer than its cut")
        for motion in ({"none": True, "sections": []}, {"sections": [{"leave": True}, {"leave": True}]}):
            write_json(selection, motion)
            os.utime(selection, (400, 400))
            need(find_picture(reel) == cut, "a preview older than the completed Motion lock must use the cut")
            os.utime(preview, (400, 400))
            need(find_picture(reel) == cut, "the preview must be strictly newer than the Motion lock")
            os.utime(preview, (500, 500))
            need(find_picture(reel) == preview, "a preview newer than both cut and Motion lock must win")
            os.utime(preview, (300, 300))
        for motion in ({"sections": []}, {"sections": [{"leave": True}, {"leave": False}]},
                       {"sections": [{"leave": "true"}]}):
            write_json(selection, motion)
            os.utime(selection, (400, 400))
            need(find_picture(reel) == preview, "Motion not done must apply only the cut rule")
        write_json(selection, {"sections": [{"leave": True}]})
        os.utime(selection, (400, 400))
        review = reel / "motion/review/review.json"
        write_json(review, {"schema": 1, "cards": []})
        os.utime(review, (500, 500))
        need(find_picture(reel) == preview, "approval older than the review is not a completed Motion lock")
        selection.write_bytes(b"invalid JSON")
        need(find_picture(reel) == preview, "malformed Motion selection must apply only the cut rule")
        need(find_picture(reel, cut) == cut, "--video must win")
        with (patch.object(new_board, "workspace", return_value=(root / "editor", root / "videos")),
              patch.object(new_board, "probe", return_value={"dur": 3, "fps": 30}),
              patch.object(new_board.measure_sfx, "measure_dir", return_value={"hits": [], "beds": []}),
              patch.object(new_board.make_waveforms, "make"),
              patch.object(new_board, "decode", side_effect=RuntimeError("No audio")),
              patch.object(new_board.music_fit, "speech_spans", return_value=[]),
              contextlib.redirect_stdout(io.StringIO())):
            need(new_board.main(["--reel", "test", "--bed-gain", "-18"]) == 0, "board generation failed")
            cfg = load(reel / "config.json")
            need(cfg["picture_url"] == preview.relative_to(reel).as_posix(), "board plays wrong picture")
            expected = "Playing your preview: test Preview 720p - 11.16.26.mp4"
            need(cfg.get("picture_label") == expected, "board must name the selected preview file")
            os.utime(preview, (100, 100))
            # Config points to the cut: an old preview must fall back to today's config order.
            write_json(reel / "config.json", {"picture_url": cut.relative_to(reel).as_posix()})
            need(find_picture(reel) == cut, "stale preview must not win")
            selection.unlink()
            need(find_picture(reel) == cut, "a preview older than the cut must not win without a selection")
            os.utime(preview, (150, 150))
            need(find_picture(reel) == cut, "equal timestamps do not prove a newer preview")
            os.utime(preview, (300, 300))
            need(find_picture(reel) == preview, "a preview newer than the cut wins without a selection")
            preview.unlink()
            write_json(reel / "config.json", {"picture_url": partial.relative_to(reel).as_posix()})
            need(find_picture(reel) == cut, "config must not resurrect a partial preview")
            write_json(reel / "config.json", {"picture_url": "work/renders/master-1.mp4"})
            need(new_board.main(["--reel", "test", "--bed-gain", "-18"]) == 0, "first cut board failed")
            need(load(reel / "config.json").get("picture_label") == "Playing the first cut (no preview yet)",
                 "board must name first cut")
            preview.write_bytes(b"fixture")
            need(new_board.main(["--reel", "test", "--video", str(cut), "--bed-gain", "-18"]) == 0, "explicit video failed")
            need(load(reel / "config.json")["picture_url"] == cut.relative_to(reel).as_posix(), "--video lost priority")
            need(load(reel / "config.json")["picture_label"] == "Playing the first cut",
                 "explicit first cut must not claim no preview yet")
            external_preview = root / "elsewhere Preview 720p - 11.16.26.mp4"
            custom = root / "custom-picture.mp4"
            for video in (external_preview, custom):
                video.write_bytes(b"fixture")
                os.utime(video, (300, 300))
            for video, label in ((preview, expected),
                                 (external_preview, "Playing your preview: elsewhere Preview 720p - 11.16.26.mp4"),
                                 (custom, "Playing custom-picture.mp4")):
                need(new_board.main(["--reel", "test", "--video", str(video), "--bed-gain", "-18"]) == 0,
                     "explicit picture failed")
                cfg = load(reel / "config.json")
                need(cfg["picture_label"] == label, f"wrong explicit picture label: {cfg['picture_label']}")
        write_json(root / "editor/sound/library-index.json", {"files": {"ding-bright.wav": {"name": "Bright ding"}}})
        with (patch.object(new_board, "workspace", return_value=(root / "editor", root / "videos")),
              patch.object(new_board, "probe", return_value={"dur": 3, "fps": 30}),
              patch.object(new_board.measure_sfx, "measure_dir",
                           return_value={"hits": [{"file": "ding-bright.wav"}, {"file": "tick.wav"}], "beds": []}),
              patch.object(new_board.make_waveforms, "make"),
              patch.object(new_board, "decode", side_effect=RuntimeError("No audio")),
              patch.object(new_board.music_fit, "speech_spans", return_value=[]),
              contextlib.redirect_stdout(io.StringIO())):
            need(new_board.main(["--reel", "test", "--video", str(cut), "--bed-gain", "-18"]) == 0, "name board failed")
        names = [r.get("name") for r in load(reel / "config.json")["library"]]
        need(names == ["Bright ding", None], f"the library index's plain name reaches the board: {names}")
        html = (PLUGIN / "skills/reel-sound-pass/boards/sound-board/index.html").read_text(encoding="utf-8")
        need('id="picture-label"' in html and '$("picture-label").textContent = cfg.picture_label' in html,
             "picture label must be visible in the board")
    print("Picture selection: cut + completed Motion lock freshness, filename, stale/partial exclusion, first cut, --video passed")
    return 0


def main():
    ensure_utf8_output()
    names = ["missing_files", "recut", "old_save", "swap", "group", "one", "add", "done", "recut_keeps", "lost_state", "sent_reload", "saved_word", "words_only_when_unknown", "retake", "old_send_recut", "rights_change", "open_writes_nothing", "last_edit", "stale_tab", "plain_text", "escape", "bar_room", "keys", "fine", "screens", "length_voice", "first_play", "send", "reload", "reject_all", "reset", "writes_guard", "tips", "hub_tab", "music", "beat_sync", "carve", "voice_only", "capped", "preview", "layout", "level", "recut_times"]
    ap = argparse.ArgumentParser(description="Sound Board done-test")
    ap.add_argument("--case", choices=names + ["all", "picture"], default="all")
    pick = ap.parse_args().case
    if pick == "picture":
        return picture_case()
    want = names if pick == "all" else [pick]
    tools, missing = find_tools()
    if missing:
        print(f"✗ This test needs an installed editor state: set EDITOR_SE_HOME to one (missing: {', '.join(missing)})")
        return 1
    scratch = Path(tempfile.mkdtemp(prefix="s5_sound_board_"))
    env = dict(os.environ, HOME=str(scratch), USERPROFILE=str(scratch))
    ws = scratch / "ws"
    check_deps.atomic_write(rt.config_path(ws), json.dumps({"ports": {"board": free_port()}}))
    assert check_deps.write_config(ws, engine=None, nle="none")
    videos = ws / rt.read_config(ws)["paths"]["videos"]
    videos.mkdir(parents=True, exist_ok=True)
    mp4 = scratch / "locked.mp4"
    S = {"server": None, "port": None, "browsers": 0}
    procs, results = [], []

    def case(name, fn):
        try:
            fn()
            results.append(True)
            print(f"✓ {name}", flush=True)
        except Exception as e:  # any crash in a case is that case's failure, the rest still run
            results.append(False)
            print(f"✗ {name}: {e.__class__.__name__ + ': ' if not isinstance(e, Fail) else ''}{e}", flush=True)

    def server():
        if S["server"]:
            return S["port"]
        p = subprocess.Popen([sys.executable, "-X", "utf8", "-I", str(SERVER), "--root", str(ws)], env=env,
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8")
        procs.append(p)
        t = threading.Timer(20, p.kill)  # a hung start fails the case instead of blocking the test
        t.start()
        line = p.stdout.readline().strip()
        t.cancel()
        need(line.startswith("Editor boards: http://127.0.0.1:") and line.endswith("/"), f"server said {line!r}")
        S["server"], S["port"] = p, int(line.rsplit(":", 1)[1].rstrip("/"))
        return S["port"]

    def reel(name, **extra):
        """A minimal reel, by hand: the config keys the board reads, waveforms, a tiny mp4 under media/."""
        if not mp4.exists():
            p = run([tools["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c=black:s=160x284:d={DUR}:r=30",
                     "-f", "lavfi", "-i", f"sine=f=440:d={DUR}", "-c:v", "mpeg4", "-c:a", "aac", "-shortest", str(mp4)])
            need(p.returncode == 0, f"ffmpeg could not make the test video: {p.stderr.strip()[-300:]}")
        d = videos / name
        (d / "media").mkdir(parents=True)
        shutil.copyfile(mp4, d / "media/locked.mp4")
        cfg = {"board_name": "Test reel sound", "project_key": name, "blurb": "Test board.", "picture": "locked.mp4",
               "picture_url": "media/locked.mp4", "fps": 30, "dur": DUR, "library": LIBRARY, "beds": [], "cues": CUES}
        cfg.update(extra)
        write_json(d / "config.json", cfg)
        write_json(d / "waveforms.json", {"bins_per_s": 20, "voice": {"peaks": [0.5] * 60, "duration": DUR}, "beds": {}})
        return d

    def browse(reel_name, actions, page="editor/sound-board/", viewport=None):
        """A NEW browser (fresh profile, so nothing comes from this browser's storage) runs the actions."""
        port = server()
        if page == "editor/hub/":
            # Refresh after creating each reel, including when the server is already running.
            for name in ("board_sync.py", "hub_rows.py"):
                p = run([sys.executable, "-X", "utf8", "-I", "-B", str(DOCTOR / name), "--root", str(ws)], env=env)
                need(p.returncode == 0, f"hub setup {name}: {p.stdout} {p.stderr}")
        S["browsers"] += 1
        job = scratch / f"job-{S['browsers']}.json"
        write_json(job, {"url": f"http://127.0.0.1:{port}/{page}?reel={reel_name}",
                         "userDataDir": str(scratch / f"profile-{S['browsers']}"), "actions": actions, "viewport": viewport})
        p = run([tools["node"], str(CLICK), tools["pup"], tools["chrome"], str(job)])
        try:
            out = json.loads(p.stdout.strip().splitlines()[-1])
        except (IndexError, ValueError):
            out = {}
        need(p.returncode == 0, f"browser: {out.get('error') or p.stderr.strip()[-500:]}; "
                                f"page showed {json.dumps(out.get('last'))[:600]}; page errors {out.get('errors')}")
        need(not out["errors"], f"page errors {out['errors']}")
        return out

    def states(read):
        return [r["state"] for r in read["rows"]]

    def disk_states(doc):
        return [c.get("state") for c in sorted(doc["cues"], key=lambda c: c["id"])]

    # ---- cases ----
    def c_preview():
        # Removing current-picture resolution must expose the old config's cut in the hub iframe.
        tab = [{"do": "goto", "noRows": True}, {"do": "waitTrue", "js": "window.Hub && Hub.ready"},
               {"do": "click", "sel": "#tab-sound-board"}, {"do": "frame", "sel": ".frame iframe"}]
        for kind in ("fresh", "partial", "none", "stale", "lock-fresh", "lock-stale", "none-lock-fresh", "none-lock-stale"):
            name = "preview-" + kind
            d = reel(name, picture="master-1.mp4", picture_url="work/renders/master-1.mp4")
            cut = d / "work/renders/master-1.mp4"
            cut.parent.mkdir(parents=True)
            shutil.copyfile(mp4, cut)
            os.utime(cut, (200, 200))
            if kind != "none":
                preview = d / "renders" / (name + " Preview 720p - 11.16.26" +
                                             (".partial" if kind == "partial" else "") + ".mp4")
                preview.parent.mkdir()
                shutil.copyfile(mp4, preview)
                os.utime(preview, (100 if kind == "stale" else 300, 100 if kind == "stale" else 300))
            if "lock" in kind:
                selection = d / "motion-review-selection.json"
                write_json(selection, {"none": True, "sections": []} if kind.startswith("none-lock")
                           else {"sections": [{"scene": "fixture", "beat": "b_001", "leave": True}]})
                lock_time = 400 if kind.endswith("stale") else 250
                os.utime(selection, (lock_time, lock_time))
            use_preview = kind in ("fresh", "lock-fresh", "none-lock-fresh")
            before = (d / "config.json").read_bytes()
            got = browse(name, tab + [{"do": "eval", "js": "({src:decodeURI(document.getElementById('v').getAttribute('src')), label:document.getElementById('picture-label').textContent, picture:CFG.picture})"}],
                         page="editor/hub/")["reads"][-1]
            url = f"/videos/{name}/" + (f"renders/{preview.name}" if use_preview else "work/renders/master-1.mp4")
            label = "Playing your preview: " + preview.name if use_preview else "Playing the first cut (no preview yet)"
            need(got == {"src": url, "label": label, "picture": preview.name if use_preview else cut.name},
                 f"{kind} preview selection: {got}")
            need((d / "config.json").read_bytes() == before, "opening the board changed config.json")

    def c_voice_only():
        (videos / "voice-only-reel").mkdir()
        read = browse("voice-only-reel", [{"do": "goto", "noRows": True},
                     {"do": "waitTrue", "js": "document.querySelector('h1')?.textContent === 'No sounds for this reel yet'"},
                     {"do": "eval", "js": "document.dispatchEvent(new KeyboardEvent('keydown', {key: ' '}))"},
                     {"do": "eval", "js": "({heading: document.querySelector('h1').innerText, text: document.body.innerText})"}])["reads"][-1]
        need(read["heading"] == "No sounds for this reel yet", f"heading: {read['heading']}")
        need(all(s not in read["text"] for s in ("404", "HTTP", "config.json")), f"raw error shown: {read['text']}")
        need("voice only" in read["text"] and "Claude" in read["text"], f"missing next step: {read['text']}")

    def c_send():
        d = reel("send-reel")
        cfg = load(d / "config.json")
        cfg["cues"][0]["beat"] = "Keep one clip with the full line visible"
        cfg["cues"][2]["beat"] = "A very long line that says what the sound lands on, with many words in it " * 2
        write_json(d / "config.json", cfg)
        fits = browse("send-reel", [{"do": "goto"}, {"do": "eval", "js": """(() => {
            const rows = [...document.querySelectorAll('#rows li')];
            return {page: document.documentElement.scrollWidth <= innerWidth,
              rows: rows.every(r => r.scrollWidth <= r.clientWidth + 1),
              text: rows.every(r => { const e = r.querySelector('.sub'); return e.scrollHeight <= e.clientHeight + 1; })};
        })()"""}], viewport={"width": 360, "height": 740})["reads"][-1]
        need(fits == {"page": True, "rows": True, "text": True}, f"rows and their words must fit at 360: {fits}")
        browse("send-reel", [{"do": "goto"}, {"do": "click", "sel": "#send"}, {"do": "waitSent"}, {"do": "waitSaved"}])
        sel = d / "sound-selection.json"
        need(sel.is_file(), "no sound-selection.json")
        need(not (d / "selection.json").exists(), "a selection.json was written too")
        doc = load(sel)
        need(set(doc) == PAYLOAD_KEYS, f"payload keys {sorted(doc)}")
        need([c["id"] for c in doc["cues"]] == ["c01", "c02", "c03"], f"one press must send every sound: {doc['cues']}")
        need(doc["cues"][0]["file"] == "tick.wav" and doc["cues"][0]["gain_db"] == 2.0, f"c01 sent as {doc['cues'][0]}")
        need(doc["unmarked"] == "kept" and doc["undecided"] == [] and doc["rejected"] == [] and doc["unassigned"] == [],
             f"unmarked {doc['unmarked']}, undecided {doc['undecided']}, rejected {doc['rejected']}")
        need(doc["fps"] == 30 and doc["picture"] == "locked.mp4", f"fps {doc['fps']}, picture {doc['picture']!r}")
        st = load(d / "sound-board.state.json")
        need(st["unmarked"] == "kept" and disk_states(st) == ["keep"] * 3, f"the press records the keeps: {disk_states(st)}")

    def c_reload():
        d = reel("reload-reel")
        browse("reload-reel", [{"do": "goto"}, key(1, "k"), *off(3), {"do": "waitSaved"}])
        need((d / "sound-board.state.json").is_file(), "no sound-board.state.json on disk")
        r = browse("reload-reel", [{"do": "goto", "before": True}, {"do": "read"}])["reads"][0]
        need(states(r) == ["keep", None, "rej"] and r["view"] == "list",
             f"after a reload in a new browser: {states(r)} on the {r['view']} screen")

    # window.confirm stubbed to say no: an in-app pane may block the pop-up, so the buttons must not use it
    NO_CONFIRM = [{"do": "eval", "js": "window.confirm = () => false, 1"}]

    def c_first_play():
        d = reel("first-reel")
        (d / "sfx").mkdir()
        for f in ("tick.wav", "long-swoosh.wav"):
            q = run([tools["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=660:d=0.3", str(d / "sfx" / f)])
            need(q.returncode == 0, f"ffmpeg could not make {f}: {q.stderr.strip()[-300:]}")
        got = browse("first-reel", [{"do": "goto", "before": True}, {"do": "read"},
            {"do": "waitTrue", "js": "Object.keys(buffers).length === 2"},          # decoded before any click
            {"do": "click", "sel": "#play"},                                         # nothing marked at all
            {"do": "waitTrue", "js": "SCHED.c01 != null && SCHED.c02 != null && SCHED.c03 != null"},
            {"do": "waitTrue", "js": "view === 'list'"},                             # it ran to the end
            {"do": "eval", "js": "document.getElementById('send').hidden"},
            {"do": "click", "sel": "#send"}, {"do": "waitSent"}])["reads"]
        need(got[0]["view"] == "before" and got[1] is False, f"first {got[0]['view']}, then Send hidden={got[1]}")
        doc = load(d / "sound-selection.json")
        need([c["id"] for c in doc["cues"]] == ["c01", "c02", "c03"],
             f"play once, press once: every sound is in the Send: {doc['cues']}")
        # the mix is made of exactly the Send's files
        cut = d / "work/renders/master-a.mp4"
        cut.parent.mkdir(parents=True)
        q = run([tools["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c=black:s=160x284:d={DUR}:r=30", "-f",
                 "lavfi", "-i", f"sine=f=440:d={DUR}", "-c:v", "mpeg4", "-c:a", "aac", "-shortest", str(cut)])
        need(q.returncode == 0, f"ffmpeg could not make the cut: {q.stderr.strip()[-300:]}")
        q = subprocess.run([sys.executable, "-X", "utf8", "-I", "-B", str(PLUGIN / "skills/reel-sound-pass/scripts/bake.py"),
                            "--reel", "first-reel"], cwd=ws, env=env, capture_output=True, text=True, encoding="utf-8",
                           errors="replace", timeout=120)
        need(q.returncode == 0, f"bake: {q.stdout} {q.stderr[-300:]}")
        mixed = [(c["id"], c["file"]) for c in load(d / "sound/levels.json")["cues"]]
        need(mixed == [(c["id"], c["file"]) for c in doc["cues"]] and len(load(d / "sound/placement.json")["cues"]) == 3,
             f"the mix's files must match the Send: {mixed}")

    def c_missing_files():
        """Sounds whose files are gone are never called "in": the board says how many won't be heard."""
        d = reel("silent-reel")
        look = [{"do": "eval", "js": "[document.getElementById('nofile').hidden ? '' : document.getElementById('nofile').textContent,"
                 " document.getElementById('count-line').textContent]"}]
        gone = browse("silent-reel", [{"do": "goto", "before": True}, {"do": "sleep", "ms": 800}, *look])["reads"][0]
        need("won't hear" in gone[0] and "3 sounds" in gone[0] and "Just listen" not in gone[1],
             f"no sound file is there, and the board says: {gone}")
        (d / "sfx").mkdir()
        for f in ("tick.wav", "long-swoosh.wav"):
            q = run([tools["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=660:d=0.3", str(d / "sfx" / f)])
            need(q.returncode == 0, f"ffmpeg could not make {f}: {q.stderr.strip()[-300:]}")
        back = browse("silent-reel", [{"do": "goto", "before": True}, {"do": "sleep", "ms": 800}, *look])["reads"][0]
        need(back == ["", "3 sounds are in. Just listen."], f"every sound file is there, and the board says: {back}")
        # playing the plain cut: the first screen says the pictures are not in it, and stops saying so once there is a preview
        (d / "work/renders").mkdir(parents=True, exist_ok=True)
        shutil.copyfile(mp4, d / "work/renders/master-100x.mp4")
        cfg = load(d / "config.json")
        (d / "config.json").write_text(json.dumps(dict(cfg, picture_url="work/renders/master-100x.mp4")), encoding="utf-8")
        look = [{"do": "eval", "js": "(e => e.checkVisibility() ? e.textContent : '')(document.getElementById('cut-only'))"}]
        said = browse("silent-reel", [{"do": "goto", "before": True}, {"do": "sleep", "ms": 500}, *look])["reads"][0]
        need("your cut" in said and "pictures" in said, f"the plain cut plays and the first screen says: {said!r}")
        (d / "renders").mkdir(exist_ok=True)
        shutil.copyfile(mp4, d / "renders/silent-reel Preview 720p - 01.01.26.mp4")
        said = browse("silent-reel", [{"do": "goto", "before": True}, {"do": "sleep", "ms": 500}, *look])["reads"][0]
        need(said == "", f"the preview plays and the first screen still says: {said!r}")

    def c_length_voice():
        lib = [{"file": "tick.wav", "duration": 3.0, "peak_dbfs": -3.0, "rms_dbfs": -20.0, "peak_s": 1.0, "max_m_lufs": -10.0}]
        cues = [dict(CUES[0], time=1.5, len=0.4), dict(CUES[1], time=2.0, len=0.8, start_on_mark=True)]
        d = reel("len-reel", library=lib, cues=cues, voice_url="media/board-voice.wav", voice_peak_dbfs=-6.0)
        (d / "sfx").mkdir()
        for f, secs in ((d / "sfx/tick.wav", 3), (d / "media/board-voice.wav", DUR)):
            q = run([tools["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", f"sine=f=440:d={secs}", str(f)])
            need(q.returncode == 0, f"ffmpeg could not make {f.name}: {q.stderr.strip()[-300:]}")
        got = browse("len-reel", [{"do": "goto", "before": True}, {"do": "click", "sel": "#play"},
            {"do": "waitTrue", "js": "!document.getElementById('vo').paused"},
            {"do": "eval", "js": "({muted: document.getElementById('v').muted, cues: payload().cues.map(c => [c.length_s, c.peak_s, c.end_mode]), gains: CUES.map(c => cueLevel(c).gain)})"}])["reads"][-1]
        need(got["muted"], "the picture's own sound must be muted when the voice track plays")
        need(got["cues"] == [[1.12, 1.0, "fade"], [0.8, 0, "fade"]],
             f"(length_s, peak_s, end) must reach the hit plus the fade, and start typing on the mark: {got}")
        need(got["gains"] == [-13, -13], f"effect peaks must sit 10 dB under a -6 dBFS voice: {got}")

    def c_old_save():
        """A board or a Send saved by an OLDER version, where unmarked meant left out, still means that."""
        d = reel("old-reel")
        old = {"userCount": 0, "auto_level": True, "bed": {"file": "", "gain": -18}, "cues": [
            {"id": c["id"], "time": c["time"], "proposed": c["time"], "pick": c["candidates"][0], "gain": 1,
             "state": st, "beat": c["beat"], "candidates": c["candidates"]} for c, st in zip(CUES, ("keep", None, "rej"))]}
        write_json(d / "sound-board.state.json", old)
        got = browse("old-reel", [{"do": "goto", "before": True}, {"do": "read"},
                                  {"do": "eval", "js": "document.getElementById('leftnote').textContent"},
                                  {"do": "click", "sel": "#send"}, {"do": "waitSent"}])["reads"]
        need(states(got[0]) == ["keep", "rej", "rej"], f"an old save opens as {states(got[0])}")
        need("2 sounds are still left out" in got[1], f"the board says: {got[1]!r}")
        doc = load(d / "sound-selection.json")
        need([c["id"] for c in doc["cues"]] == ["c01"] and len(doc["rejected"]) == 2,
             f"left out stays out of the Send: {doc['cues']}")
        r = browse("old-reel", [{"do": "goto"}, {"do": "read"}])["reads"][0]        # saved again, now marked
        need(states(r) == ["keep", "rej", "rej"], f"after a second open: {states(r)}")
        # a re-cut renames a left-out sound: the new cue at the same moment starts out too
        d = reel("renamed-reel", cues=[CUES[0], dict(CUES[1], id="n2", beat="New words"), CUES[2]])
        write_json(d / "sound-board.state.json", old)
        r = browse("renamed-reel", [{"do": "goto"}, {"do": "read"}, {"do": "eval", "js": "payload().cues.map(c => c.id)"}])["reads"]
        need(r[1] == ["c01"], f"a renamed cue must not bring a left-out sound back: {r[1]}")
        # no save at all, only the older Send
        d = reel("oldsend-reel")
        write_json(d / "sound-selection.json", {"cues": [{"id": "c01", "beat": "Opening hit", "file": "tick.wav"}],
                                                "rejected": [{"beat": "Closer", "file": "long-swoosh.wav"}],
                                                "undecided": [{"id": "c02", "beat": "Second tick"}]})
        r = browse("oldsend-reel", [{"do": "goto", "before": True}, {"do": "read"}])["reads"][0]
        need(states(r) == ["keep", "rej", "rej"] and r["view"] == "list", f"from an older Send alone: {states(r)} {r['view']}")
        # an older board nobody ever marked or sent: nothing was decided, so every sound is in
        blank = dict(old, cues=[dict(c, state=None) for c in old["cues"]])
        d = reel("blank-reel")
        write_json(d / "sound-board.state.json", blank)
        r = browse("blank-reel", [{"do": "goto"}, {"do": "read"}, {"do": "eval", "js": "payload().cues.map(c => c.id)"}])["reads"]
        need(states(r[0]) == [None] * 3 and r[1] == ["c01", "c02", "c03"], f"never marked, never sent: {states(r[0])} {r[1]}")
        # the same save after an older Send: left out, as that Send had it
        d = reel("blanksent-reel")
        write_json(d / "sound-board.state.json", blank)
        write_json(d / "sound-selection.json", {"cues": [], "rejected": [], "undecided": []})
        r = browse("blanksent-reel", [{"do": "goto"}, {"do": "read"}])["reads"][0]
        need(states(r) == ["rej"] * 3, f"never marked but sent: {states(r)}")

    def tones(d, names=("tick.wav", "long-swoosh.wav")):
        """Real sound files, so a moment can be played."""
        (d / "sfx").mkdir(exist_ok=True)
        for f in names:
            q = run([tools["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=660:d=0.3", str(d / "sfx" / f)])
            need(q.returncode == 0, f"ffmpeg could not make {f}: {q.stderr.strip()[-300:]}")
        return d

    def c_done():
        """A sub-page's one main button is Done, back to the list; Send is only on the list."""
        d = tones(reel("done-reel", beds=BEDS))
        bar = {"do": "eval", "js": """[view, [...document.querySelectorAll('footer button')].filter(e => e.checkVisibility())
            .map(e => e.textContent), document.getElementById('more').open]"""}
        done = [{"do": "click", "sel": "#done"}, bar]
        steps = [{"do": "goto"}, bar]
        for open_ in (js("openSwap(['c03'], 'list')"), js("openSwap(['c03'], 'list'); document.getElementById('seeall').click()"),
                      js("setView('music')"), js("setView('voice')"), fine(1), js("document.getElementById('more').open = true")):
            steps += [open_, {"do": "sleep", "ms": 100}, bar, *done]   # More options tells the bar a moment later
        steps += [*off(3), bar, {"do": "eval", "js": "document.getElementById('sendmsg').textContent"},
                  {"do": "click", "sel": "#send"}, {"do": "waitSent"}, bar, fine(1), bar,
                  {"do": "eval", "js": "document.getElementById('sent-panel').hidden"}]
        got = browse("done-reel", steps)["reads"]
        home = ["list", ["Keep them all, send"], False]
        need(got[0] == home, f"the list: {got[0]}")
        for i, name in enumerate(("swap", "swap", "music", "voice", "fine", "list")):
            inside, back = got[1 + 2 * i], got[2 + 2 * i]
            need(inside == [name, ["Done"], name == "list"] and back == home, f"{name}: {inside} then {back}")
        out, line, sent, sub, panel = got[13:]
        need(out[1] == ["Send"] and line.startswith("2 of 3 sounds are in."), f"with one taken out: {out} {line!r}")
        need(sent[1][-1] == "Send again" and sub == ["fine", ["Done"], False] and panel is True,
             f"after Send, then a sub-page: {sent} {sub} panel hidden={panel}")

    def c_swap():
        d = tones(reel("swap-reel"))
        got = browse("swap-reel", [{"do": "goto"}, {"do": "eval", "js": "payload().cues"},
            js("openGroups['c01 c02'] = true; renderCues()"),
            {"do": "click", "sel": TOOLONG % "c03"},
            {"do": "eval", "js": "[...document.querySelectorAll('#picks li')].map(li => [li.dataset.file, li.querySelector('.sub').textContent, li.querySelector('.use').textContent])"},
            {"do": "click", "sel": "#seeall"},
            {"do": "click", "sel": "#allpicks li[data-file='tick.wav'] .use"}, {"do": "waitSaved"},
            {"do": "eval", "js": "payload().cues"}, js("setView('list')"), {"do": "read"},
            {"do": "click", "sel": TOOLONG % "c03"}, {"do": "click", "sel": "#nosound"}, {"do": "read"},
            {"do": "click", "sel": "#send"}, {"do": "waitSent"}])["reads"]
        before, picks, after, swapped, gone = got
        need(picks == [["long-swoosh.wav", "Claude's pick", "Using"]], f"suggestions: {picks}")
        need(after[:2] == before[:2] and after[2]["file"] == "tick.wav", f"one swap changes only that sound: {after}")
        need(swapped["shown"][-1]["button"] == "Swapped \u2713", f"the row after a swap: {swapped['shown']}")
        need(gone["view"] == "list" and states(gone) == [None, None, "rej"] and gone["shown"][-1]["off"],
             f"after No sound here: {states(gone)} {gone['shown']}")
        doc = load(d / "sound-selection.json")
        need([c["id"] for c in doc["cues"]] == ["c01", "c02"] and doc["rejected"][0]["beat"] == "Closer",
             f"No sound here removes it from the Send: {doc['cues']}")

    def c_group():
        lib = [{"file": f, "duration": 0.3, "peak_dbfs": -3.0, "rms_dbfs": -20.0}
               for f in ("pop-a.wav", "pop-b.wav", "tap-mid.mp3", "long-swoosh.wav")]
        lib.append(dict(lib[0], file="v3-01_gen-sz1.wav"))
        lib.append(dict(lib[0], file="my_dog-bark 2.wav"))
        lib.append(dict(lib[0], file="ding-bright.wav", name="Bright ding"))
        cues = [{"id": "p%d" % i, "beat": w, "time": t, "candidates": [f, "ding-bright.wav"]} for i, (w, t, f) in enumerate(
            (("Grease", 0.3, "pop-a.wav"), ("Dust", 0.8, "pop-b.wav"), ("Damp", 1.3, "pop-a.wav")), 1)]
        cues.append({"id": "w1", "beat": "Your wall clip", "time": 2.0, "candidates": ["long-swoosh.wav"]})
        tones(reel("group-reel", library=lib, cues=cues), [r["file"] for r in lib if r["file"].endswith(".wav")])
        got = browse("group-reel", [{"do": "goto"}, {"do": "read"},
            {"do": "eval", "js": "['tap-mid.mp3','v3-01_gen-sz1.wav','my_dog-bark 2.wav','ding-bright.wav','sz-lib-correct-answer-ding.wav'].map(soundName)"},
            {"do": "click", "sel": TOOLONG % "p1 p2 p3"},
            {"do": "click", "sel": "#picks li[data-file='ding-bright.wav'] .use"}, js("setView('list')"),
            {"do": "eval", "js": "CUES.map(c => c.pick)"}, {"do": "read"},
            {"do": "click", "sel": "#rows li[data-ids='p1 p2 p3'] .txt"}, {"do": "read"}])["reads"]
        rows, names, picks, swapped, opened = got
        need([(r["ids"], r["name"], r["sub"].rstrip(" \u25be")) for r in rows["shown"]] ==
             [("p1 p2 p3", "Three pops", "Grease, Dust, Damp"), ("w1", "Long swoosh", "Your wall clip")],
             f"three quick pops are one row: {rows['shown']}")
        need(names == ["Tap", "Sound effect", "My dog bark", "Bright ding", "Correct answer ding"], f"plain names: {names}")
        need(picks == ["ding-bright.wav"] * 3 + ["long-swoosh.wav"], f"swapping the row swaps all of them: {picks}")
        need(swapped["shown"][0]["name"] == "Three bright dings", f"after the swap: {swapped['shown'][0]}")
        need([r["ids"] for r in opened["shown"]] == ["p1 p2 p3", "p1", "p2", "p3", "w1"], f"opened row: {opened['shown']}")

    def c_one():
        d = tones(reel("one-reel"))
        got = browse("one-reel", [{"do": "goto"}, {"do": "click", "sel": "#more > summary"}, {"do": "click", "sel": "#onebyone"},
            {"do": "eval", "js": "[view, document.getElementById('one-say').textContent, !!loopWin, document.getElementById('send').hidden]"},
            {"do": "click", "sel": "#one-keep"}, {"do": "click", "sel": "#one-swap"},
            {"do": "click", "sel": "#nosound"}, {"do": "eval", "js": "[view, document.getElementById('one-pos').textContent]"},
            {"do": "click", "sel": "#one-keep"}, {"do": "read"}])["reads"]
        need(got[0] == ["one", "A tick when \u201cOpening hit\u201d lands", True, True], f"first sound: {got[0]}")
        need(got[1] == ["one", "Sound 3 of 3"], f"after swap on the second: {got[1]}")
        need(got[2]["view"] == "list" and states(got[2]) == ["keep", "rej", "keep"], f"at the end: {states(got[2])}")

    def c_add():
        """More options > Add a sound here, then Fine-tune > Copy it and Remove it."""
        d = tones(reel("add-reel"))
        got = browse("add-reel", [{"do": "goto"}, {"do": "click", "sel": "#more > summary"}, {"do": "click", "sel": "#suggest"},
            {"do": "eval", "js": "[view, !document.getElementById('all').hidden, CUES.length]"},
            {"do": "click", "sel": "#allpicks li[data-file='tick.wav'] .use"}, {"do": "click", "sel": "#tofine"},
            {"do": "click", "sel": "#copyit"}, {"do": "click", "sel": "#tl"},
            {"do": "eval", "js": "[CUES.length, CUES.filter(c => c.dupOf).length]"},
            {"do": "click", "sel": "#removeit"}, {"do": "eval", "js": "[view, CUES.length]"}])["reads"]
        need(got == [["swap", True, 4], [5, 1], ["list", 4]], f"add, copy, remove: {got}")

    def c_keys():
        """Every keyboard shortcut still does its job."""
        d = tones(reel("keys-reel", library=LIBRARY, cues=[dict(CUES[0], candidates=["tick.wav", "long-swoosh.wav"]), *CUES[1:]]))
        k = lambda key, **mod: js("document.body.dispatchEvent(new KeyboardEvent('keydown', "
                                  + json.dumps(dict(key=key, bubbles=True, **mod)) + "))")
        at = {"do": "eval", "js": "+document.getElementById('v').currentTime.toFixed(3)"}
        one = {"do": "eval", "js": "[CUES[focusIdx].id, CUES[focusIdx].pick, CUES[focusIdx].time, CUES[focusIdx].state]"}
        got = browse("keys-reel", [{"do": "goto"}, {"do": "waitTrue", "js": "document.getElementById('v').readyState > 2"},
            k("ArrowRight"), k("ArrowRight", shiftKey=True), k("ArrowLeft"), at,
            k("ArrowDown"), k("ArrowUp"), k("]"), one, k("["), k("."), one, k(","), k("x"), one, k("k"), one,
            k("h"), one, k("Escape"), k("a"), {"do": "eval", "js": "!!loopWin"}, k("a"), {"do": "eval", "js": "!!loopWin"},
            k("a"), k("Escape"), {"do": "eval", "js": "!!loopWin"},
            k(" "), {"do": "waitTrue", "js": "!document.getElementById('v').paused"}, k(" "),
            {"do": "sleep", "ms": 700}, k("x"), {"do": "sleep", "ms": 700}, k("z", ctrlKey=True), one])["reads"]
        time, swapped, nudged, out, kept, moved, loop, again, stopped, undone = got
        need(abs(time - 10 / 30) < 0.02, f"arrows step frames: {time}")
        need(swapped[1] == "long-swoosh.wav" and nudged[1] == "tick.wav" and abs(nudged[2] - 0.533) < 0.002,
             f"brackets swap, dot nudges: {swapped} {nudged}")
        need(out[3] == "rej" and kept[3] == "keep", f"x and k: {out} {kept}")
        need(loop is True and again is False and stopped is False, f"a repeats and stops, Esc stops: {loop} {again} {stopped}")
        need(undone[3] == "keep", f"ctrl+z undoes: {undone}")

    def c_fine():
        """Shorter, longer, fade, the matched button, a music stop and the voice controls all reach the Send or the player."""
        d = tones(reel("fine-reel", beds=BEDS))
        sent = {"do": "eval", "js": "(c => [c.length_s, c.end_mode, c.fade_out_s])(payload().cues[2])"}
        got = browse("fine-reel", [{"do": "goto"}, fine(3), {"do": "click", "sel": "#shorter"}, sent,
            {"do": "click", "sel": "#longer"}, sent, {"do": "click", "sel": "#fadebtn"}, sent,
            js("setView('voice')"), {"do": "click", "sel": "#vmute"}, {"do": "set", "sel": "#vvol", "value": 50},
            {"do": "set", "sel": "#lat", "value": 20},
            {"do": "eval", "js": "[$('v').muted, $('v').volume, payload().latency_ms]"},
            js("setView('music'); $('musicmore').open = true"), {"do": "click", "sel": "#bstopadd"},
            {"do": "eval", "js": "payload().bed.stops.length"}])["reads"]
        short, longer, faded, voice, stops = got
        need(short == [1.92, "hard", None], f"shorter cuts the 2.4 s sound: {short}")
        need(longer == [None, "hard", None], f"longer gives the whole sound back: {longer}")
        need(faded == [None, "fade", 0.25], f"fade out: {faded}")
        need(voice == [True, 0.5, 20] and stops == 1, f"my voice and a music stop: {voice} {stops}")
        # on a phone, Fine-tune pins the picture and sound lines only while playing: the controls keep the room
        pinned = {"do": "eval", "js": "getComputedStyle(document.querySelector('.stagecol')).position"}
        got = browse("fine-reel", [{"do": "goto"}, fine(3), pinned, {"do": "click", "sel": "#fine-loop"},
                                   {"do": "waitTrue", "js": "!!document.body.dataset.playing"}, pinned],
                     viewport={"width": 360, "height": 740})["reads"]
        need(got == ["static", "sticky"], f"Fine-tune at 360, still then playing: {got}")

    CUT = [30, 1.0, [[1, 0, 90]]]                       # the recording's frames 0-90 are the reel
    KEPT_PICKS = "payload().cues.map(c => [c.id, c.file, +c.time.toFixed(2)])"

    def cut_reel(name, cut=CUT, **extra):
        d = tones(reel(name, voice_cut={"url": "x", "bytes": 1, "cut": cut}, **extra))
        recut_to(d, cut)
        return d

    def recut_to(d, cut, cues=None, **extra):
        """The cut list on disk and the board's config, as new_board.py writes them after a re-cut."""
        write_json(d / "work/cuts.json", {"fps": cut[0], "speed": cut[1], "segments": [
            {"take": t, "src_in_f": a, "src_out_f": b} for t, a, b in cut[2]]})
        cfg = load(d / "config.json")
        cfg.update(voice_cut={"url": "x", "bytes": 1, "cut": cut}, **extra)
        if cues is not None:
            cfg["cues"] = cues
        write_json(d / "config.json", cfg)

    def moved(times, **over):
        """The three cues after a re-cut: new ids and new words, at these times."""
        return [dict(c, id="n%d" % i, beat="New words %d" % i, time=t, **over) for i, (c, t) in enumerate(zip(CUES, times), 1)]

    def choose(name):
        """Take c01 out, swap c02, add a sound of the user's own at 2.2 s."""
        browse(name, [{"do": "goto"}, js("CUES[0].state = 'rej'; setPick(CUES[1], 'long-swoosh.wav'); mutated()"),
                      js("$('v').currentTime = 2.2"), {"do": "waitTrue", "js": "Math.abs($('v').currentTime - 2.2) < 0.05"},
                      {"do": "click", "sel": "#more > summary"}, {"do": "click", "sel": "#suggest"},
                      {"do": "click", "sel": "#allpicks li[data-file='tick.wav'] .use"}, {"do": "waitSaved"}])

    def c_recut_keeps():
        """After a re-cut: taken out stays out, kept stays (at its moment), nothing doubles, under new words and ids."""
        d = cut_reel("keeps-reel")
        choose("keeps-reel")
        recut_to(d, [30, 1.0, [[1, 15, 90]]], moved((0.0, 0.3, 1.5)))           # the first half second is cut away
        got = browse("keeps-reel", [{"do": "goto"}, {"do": "eval", "js": KEPT_PICKS}])["reads"][0]
        need(got == [["n2", "long-swoosh.wav", 0.3], ["n3", "long-swoosh.wav", 1.5], ["user1", "tick.wav", 1.7]],
             f"taken out stays out, the swap and the added sound move with their moment, nothing doubles: {got}")
        # the added sound's words are cut away: it is out for this cut, and back when they return
        recut_to(d, [30, 1.0, [[1, 0, 45]]], moved((0.5, 0.8, 1.4))[:2], dur=1.5)
        got = browse("keeps-reel", [{"do": "goto"}, js("mutated()"), {"do": "waitSaved"}, {"do": "eval", "js": KEPT_PICKS},
                                    {"do": "read"}])["reads"]
        need([r[0] for r in got[0]] == ["n2"] and all(r[2] < 1.5 for r in got[0]), f"past the end is never sent: {got[0]}")
        need(any("its words were cut" in r["sub"] for r in got[1]["shown"]), f"the board says why: {got[1]['shown']}")
        recut_to(d, CUT, moved((0.5, 0.8, 2.0)), dur=DUR)
        got = browse("keeps-reel", [{"do": "goto"}, {"do": "eval", "js": KEPT_PICKS}])["reads"][0]
        need(["n2", "long-swoosh.wav", 0.8] in got and ["user1", "tick.wav", 2.2] in got and len(got) == 3,
             f"the moment is back, so is its sound: {got}")

        # an old save (no moments) gets the old board's cut from new_board.py before a rebuild
        d = cut_reel("stamp-reel")
        write_json(d / "sound-board.state.json", {"unmarked": "kept", "bed": {"file": "", "gain": -18}, "cues": [
            {"id": "c02", "beat": "Second tick", "time": 0.8, "proposed": 0.8, "pick": "long-swoosh.wav", "gain": 1,
             "state": "rej", "candidates": ["tick.wav"]}]})
        sys.path.insert(0, str(PLUGIN / "skills/reel-sound-pass/scripts"))
        import new_board
        new_board.stamp_proposed(d)
        need(load(d / "sound-board.state.json").get("cut") == CUT, "the old board's cut was not written into the save")
        recut_to(d, [30, 1.0, [[1, 15, 90]]], moved((0.0, 0.3, 1.5)))
        got = browse("stamp-reel", [{"do": "goto"}, {"do": "eval", "js": "payload().cues.map(c => c.id)"}])["reads"][0]
        need(got == ["n1", "n3"], f"the removed sound, renamed and moved, stays out: {got}")

    def c_lost_state():
        """The board's own file is gone: the last Send gives back the swaps, the added sound, the music and what was out."""
        d = cut_reel("lost-reel", beds=BEDS, bed_default={"file": "pack-bed.wav", "gain_db": -18, "entry_s": 0,
                     "exit_s": DUR, "offset_s": 0, "fade_in_s": 0.5, "fade_out_s": 0.8})
        (d / "beds").mkdir()
        for b in BEDS:
            q = run([tools["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=220:d=4", str(d / "beds" / b["file"])])
            need(q.returncode == 0, f"ffmpeg could not make {b['file']}")
        choose("lost-reel")
        browse("lost-reel", [{"do": "goto"}, js("CUES[2].gain = -7; CUES[2].byHand = true; useBed(null); mutated()"),
                             {"do": "click", "sel": "#send"}, {"do": "waitSent"}, {"do": "waitSaved"}])
        sent = load(d / "sound-selection.json")
        (d / "sound-board.state.json").unlink()
        browse("lost-reel", [{"do": "goto"}, {"do": "click", "sel": "#send"}, {"do": "waitSent"}])
        again = load(d / "sound-selection.json")
        for k in ("cues", "rejected", "bed"):
            need(again[k] == sent[k], f"{k} from a lost board: {again[k]} != {sent[k]}")
        (d / "sound-board.state.json").unlink(missing_ok=True)
        recut_to(d, [30, 1.0, [[1, 15, 90]]], moved((0.0, 0.3, 1.5)))
        got = browse("lost-reel", [{"do": "goto"}, {"do": "eval", "js": KEPT_PICKS}])["reads"][0]
        need([r[:2] for r in got] == [["n2", "long-swoosh.wav"], ["n3", "long-swoosh.wav"], ["user1", "tick.wav"]],
             f"a lost board and a re-cut: {got}")

    def c_sent_reload():
        """A board opened again still says its Send is waiting, and says when it was changed since."""
        d = tones(reel("again-reel"))
        said = {"do": "eval", "js": "[!document.getElementById('sent-panel').hidden, document.getElementById('send').textContent, document.getElementById('sendmsg').textContent]"}
        browse("again-reel", [{"do": "goto"}, {"do": "click", "sel": "#send"}, {"do": "waitSent"}, {"do": "waitSaved"}])
        got = browse("again-reel", [{"do": "goto"}, {"do": "sleep", "ms": 600}, said, *off(1), said, *off(1), said])["reads"]
        need(got[0][:2] == [True, "Send again"], f"opened again with a Send waiting: {got[0]}")
        need(got[1][0] is False and got[1][2].count("Changed since you sent.") == 1, f"after a change: {got[1]}")
        need(got[2][0] is True, f"changed back: {got[2]}")
        # the shared strip rule is told when the user has changed something, so a finished board stops saying Done
        spy = js("watch.state = (asked, edited) => { window.told = [asked, !!edited]; return edited ? '' : 'done'; }; updateStrip()")
        told = {"do": "eval", "js": "[window.told, document.getElementById('send').textContent]"}
        r = browse("again-reel", [{"do": "goto"}, {"do": "sleep", "ms": 600}, spy, told, *off(1), told])["reads"]
        need(r[0] == [[True, False], "Send again"] and r[1] == [[False, True], "Send"], f"told: {r}")
        # a Send from an older board counts too, though it lists what it left out as undecided
        sent = load(d / "sound-selection.json")
        (d / "sound-board.state.json").unlink()
        sent.pop("unmarked")
        sent["undecided"] = [{"id": "c01", "beat": "Opening hit", "file": "tick.wav"}]
        sent["cues"] = sent["cues"][1:]
        for k in ("duck_db", "carve", "beat_sync"):
            sent["bed"].pop(k, None)
        write_json(d / "sound-selection.json", sent)
        got = browse("again-reel", [{"do": "goto"}, {"do": "sleep", "ms": 600}, said])["reads"][0]
        need(got[0] is True, f"an older Send that is waiting: {got}")

    def c_plain_text():
        """Words from the reel's files are shown as words, never run as markup."""
        bad = "<img src=x onerror=window.pwned=1>"
        reel("text-reel", blurb=bad, beds=BEDS, bed_stops=[{"start_s": 1.0, "end_s": 2.0, "label": bad}])
        got = browse("text-reel", [{"do": "goto"}, js("setView('music'); document.getElementById('musicmore').open = true"),
            {"do": "sleep", "ms": 400},
            {"do": "eval", "js": "[window.pwned === 1, document.querySelectorAll('img').length, document.getElementById('sub').textContent, document.querySelector('#bstops b').textContent]"}])["reads"][0]
        need(got == [False, 0, bad, bad], f"markup from the reel's files: {got}")

    def c_escape():
        """Esc goes back one level and says it used the key, so the hub's full view stays; with nothing open it doesn't."""
        d = tones(reel("esc-reel"))
        esc = {"do": "eval", "js": "(() => { const e = new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}); document.body.dispatchEvent(e); return [e.defaultPrevented, view, document.getElementById('more').open, !!loopWin]; })()"}
        got = browse("esc-reel", [{"do": "goto"}, esc, fine(1), esc, js("document.getElementById('more').open = true"), esc,
                                  fine(1), {"do": "click", "sel": "#fine-loop"}, esc, esc])["reads"]
        need(got == [[False, "list", False, False], [True, "list", False, False], [True, "list", False, False],
                     [True, "fine", False, False], [True, "list", False, False]], f"Esc: {got}")

    def c_bar_room():
        """The bottom bar never covers the end of the page, however tall it grows."""
        reel("bar-reel", beds=BEDS)
        clear = {"do": "eval", "js": "(() => { scrollTo(0, 9999); const last = document.querySelector('#more > summary').getBoundingClientRect(); return last.bottom <= document.querySelector('footer').getBoundingClientRect().top; })()"}
        got = browse("bar-reel", [{"do": "goto"}, {"do": "click", "sel": "#send"}, {"do": "waitSent"}, {"do": "sleep", "ms": 300}, clear,
            js("setSave('NOT SAVED: board server not reachable: only this browser has your changes. '.repeat(3), true)"),
            {"do": "sleep", "ms": 300}, clear], viewport={"width": 360, "height": 640})["reads"]
        need(got == [True, True], f"the bar covers the page's end: {got}")

    def c_last_edit():
        """A change made just before leaving the page is not lost."""
        d = reel("leave-reel")
        got = browse("leave-reel", [{"do": "goto"}, js("CUES[0].state = 'rej'; mutated()"),
                                    {"do": "goto"}, {"do": "sleep", "ms": 600}, {"do": "read"}])["reads"][0]
        need(states(got) == ["rej", None, None], f"after leaving at once: {states(got)}")
        need(disk_states(load(d / "sound-board.state.json"))[0] == "rej", "the change never reached disk")

    def c_stale_tab():
        """A second, older window can't put a removed sound back: its Send is refused and says so."""
        d = reel("tabs-reel")
        second = """(async () => { const f = document.createElement('iframe'); f.src = location.href; document.body.append(f);
            await new Promise(r => f.onload = r);
            const w = f.contentWindow; while(!w.eval('CFG && CUES.length')) await new Promise(r => setTimeout(r, 100));
            w.eval("setView('list'); CUES[0].state = 'rej'; mutated()"); await new Promise(r => setTimeout(r, 900));
            w.document.getElementById('send').click();
            while(w.document.getElementById('sent-panel').hidden) await new Promise(r => setTimeout(r, 100));
            await new Promise(r => setTimeout(r, 900)); f.remove(); return 1; })()"""
        got = browse("tabs-reel", [{"do": "goto"}, {"do": "eval", "js": second},
            js("CUES[1].gain = -9; CUES[1].byHand = true; mutated()"), {"do": "sleep", "ms": 900},
            {"do": "click", "sel": "#send"}, {"do": "sleep", "ms": 900},
            {"do": "eval", "js": "[document.getElementById('sent-panel').hidden, document.getElementById('sendmsg').textContent, !!document.getElementById('board-stale')]"}])["reads"][-1]
        doc = load(d / "sound-selection.json")
        need([c["id"] for c in doc["cues"]] == ["c02", "c03"], f"the older window put a sound back: {doc['cues']}")
        need(got[0] is True and "another window" in got[1] and got[2] is True, f"the older window says: {got}")

    def c_saved_word():
        """"Saved" is said only when the newest change is on disk, not when an older one lands."""
        reel("word-reel")
        slow = js("""const real = window.fetch; window.fetch = (u, o) => String(u).includes('__state')
            ? real(u, o).then(r => new Promise(done => setTimeout(() => done(r), 1000))) : real(u, o)""")
        said = {"do": "eval", "js": "document.getElementById('savest').textContent"}
        got = browse("word-reel", [{"do": "goto"}, slow, js("CUES[0].state = 'rej'; mutated()"), {"do": "sleep", "ms": 600},
            js("CUES[1].state = 'rej'; mutated()"), {"do": "sleep", "ms": 1000}, said, {"do": "waitSaved"},
            {"do": "fetchState"}])["reads"]
        need(got[0] == "saving...", f"an older save landed while a newer one was on its way: {got[0]!r}")
        need(disk_states(got[1]) == ["rej", "rej", None], f"after Saved the disk has: {disk_states(got[1])}")

    def c_words_only_when_unknown():
        """A sound taken out on one saying of a word stays with that moment: a later saying starts fresh."""
        d = cut_reel("again-word-reel", cues=[dict(CUES[0], beat="word", time=0.3)])
        browse("again-word-reel", [{"do": "goto"}, js("CUES[0].state = 'rej'; mutated()"), {"do": "waitSaved"}])
        later = [dict(CUES[0], id="n1", beat="word", time=1.0)]                # the second saying, 2.4 s into the take
        recut_to(d, [30, 1.0, [[1, 42, 90]]], later, dur=1.6)
        got = browse("again-word-reel", [{"do": "goto"}, {"do": "eval", "js": "payload().cues.map(c => c.id)"}])["reads"][0]
        need(got == ["n1"], f"the other saying of the word is not the one taken out: {got}")
        # the same saying, drawn a little later by Claude on the same cut, is still out
        d = cut_reel("nudged-word-reel", cues=[dict(CUES[0], beat="word", time=1.0)])
        browse("nudged-word-reel", [{"do": "goto"}, js("CUES[0].state = 'rej'; mutated()"), {"do": "waitSaved"}])
        recut_to(d, CUT, [dict(CUES[0], id="n1", beat="word", time=1.5)])
        got = browse("nudged-word-reel", [{"do": "goto"}, {"do": "eval", "js": "payload().cues.map(c => c.id)"}])["reads"][0]
        need(got == [], f"the same saying, redrawn half a second later, stays out: {got}")

    def c_retake():
        """A line swapped to another take keeps what was chosen for it: removed stays out, a swap and its nudge stay."""
        said = [dict(CUES[0], beat="word", time=0.5), dict(CUES[1], beat="other words", time=1.2)]
        again = [dict(said[0], id="n1", time=0.7), dict(said[1], id="n2", time=1.5)]     # the same lines, take 2
        d = cut_reel("retake-reel", cues=said)
        browse("retake-reel", [{"do": "goto"}, js("CUES[0].state = 'rej'; setPick(CUES[1], 'long-swoosh.wav'); CUES[1].time = 1.3; mutated()"),
                               {"do": "waitSaved"}, {"do": "click", "sel": "#send"}, {"do": "waitSent"}])
        first, sent = load(d / "sound-board.state.json"), load(d / "sound-selection.json")
        recut_to(d, [30, 1.0, [[2, 0, 90]]], again)
        got = browse("retake-reel", [{"do": "goto"}, {"do": "eval", "js": KEPT_PICKS}])["reads"][0]
        need(got == [["n2", "long-swoosh.wav", 1.6]], f"re-taken lines: removed stays out, the swap and nudge stay: {got}")
        # the same from the last Send alone
        (d / "sound-board.state.json").unlink()
        write_json(d / "sound-selection.json", sent)
        got = browse("retake-reel", [{"do": "goto"}, {"do": "eval", "js": KEPT_PICKS}])["reads"][0]
        need(got == [["n2", "long-swoosh.wav", 1.6]], f"from the Send: {got}")
        # the old cut unknown: in doubt, a removed sound stays out
        first.pop("cut", None)
        write_json(d / "sound-board.state.json", first)
        got = browse("retake-reel", [{"do": "goto"}, {"do": "eval", "js": "payload().cues.map(c => c.id)"}])["reads"][0]
        need("n1" not in got and "n2" in got, f"old cut unknown: {got}")

    def c_old_send_recut():
        """A Send from the released board (no moments, no proposals) on a shorter cut still mixes."""
        d = tones(reel("oldcut-reel", dur=1.5, cues=[dict(CUES[0], time=1.0), dict(CUES[2], time=0.6)]))
        cut = d / "work/renders/master-a.mp4"
        cut.parent.mkdir(parents=True)
        q = run([tools["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=black:s=160x284:d=1.5:r=30", "-f",
                 "lavfi", "-i", "sine=f=440:d=1.5", "-c:v", "mpeg4", "-c:a", "aac", "-shortest", str(cut)])
        need(q.returncode == 0, q.stderr[-300:])
        shutil.copyfile(cut, d / "media/locked.mp4")                  # the preview is the same length as the cut
        write_json(d / "sound-selection.json", {"cues": [
            {"id": "c01", "beat": "Opening hit", "file": "tick.wav", "time": 1.1, "gain_db": 1, "end_mode": "hard"},
            {"id": "c03", "beat": "Closer", "file": "long-swoosh.wav", "time": 2.0, "gain_db": 1, "end_mode": "hard"}],
            "rejected": [], "undecided": []})
        got = browse("oldcut-reel", [{"do": "goto"}, {"do": "eval", "js": "payload().cues.map(c => [c.id, c.time])"},
            # one of their own at the very end of the video
            js("userCount++; CUES.push({id: 'user1', beat: 'end', why: '', short: '', time: CFG.dur, candidates: [], pick: 'tick.wav', gain: 0, byHand: false, state: 'keep', user: true}); mutated()"),
            {"do": "click", "sel": "#send"}, {"do": "waitSent"}])["reads"][0]
        need(sorted(got) == [["c01", 1.1], ["c03", 0.6]], f"a nudge is kept, a time from the longer cut is not: {got}")
        q = subprocess.run([sys.executable, "-X", "utf8", "-I", "-B", str(PLUGIN / "skills/reel-sound-pass/scripts/bake.py"),
                            "--reel", "oldcut-reel"], cwd=ws, env=env, capture_output=True, text=True, encoding="utf-8",
                           errors="replace", timeout=120)
        need(q.returncode == 0, f"bake: {q.stdout[-400:]} {q.stderr[-300:]}")

    def c_rights_change():
        """Ticking "I have the rights" after a Send is a change: the board says so."""
        reel("rights-reel", beds=BEDS)
        got = browse("rights-reel", [{"do": "goto"}, js("setView('music')"), {"do": "click", "sel": LINE % 2 + " button.muse"},
            js("setView('list')"), {"do": "click", "sel": "#send"}, {"do": "waitSent"}, js("setView('music')"),
            {"do": "click", "sel": LINE % 2 + " input.mrights"}, js("setView('list')"),
            {"do": "eval", "js": "[document.getElementById('sent-panel').hidden, document.getElementById('sendmsg').textContent]"}])["reads"][-1]
        need(got[0] is True and "Changed since you sent." in got[1], f"after ticking the box: {got}")

    def c_open_writes_nothing():
        """Opening a board changes nothing on disk, however long it stays open."""
        d = reel("still-reel")
        browse("still-reel", [{"do": "goto"}, js("CUES[0].state = 'rej'; mutated()"), {"do": "waitSaved"}])
        before = (d / "sound-board.state.json").read_bytes()
        cfg = load(d / "config.json")
        cfg["cues"][1]["time"] = 1.2                          # a rebuilt board: opening it must not rewrite the save
        write_json(d / "config.json", cfg)
        browse("still-reel", [{"do": "goto"}, {"do": "sleep", "ms": 1500}])
        need((d / "sound-board.state.json").read_bytes() == before, "opening the board rewrote its save")

    def c_screens():
        """Every screen at four widths: nothing sideways, buttons at least 44 px, the main button on screen."""
        reel("screens-reel", beds=BEDS)
        check = {"do": "eval", "js": """(() => {
            const seen = e => e.checkVisibility() && e.getBoundingClientRect().width > 0;
            const small = [...document.querySelectorAll('button,summary,input:not([type=checkbox]),select,a.ts-back')]
              .filter(seen).filter(e => !e.closest('.board-split-handle')).filter(e => {
                const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; })
              .map(e => e.id || e.textContent.trim().slice(0, 20));
            const bar = [...document.querySelectorAll('footer .primary, #send')].filter(seen);
            const low = bar.every(b => b.getBoundingClientRect().bottom <= innerHeight);
            return [view, document.documentElement.scrollWidth - innerWidth, small, bar.length >= 1 && low];
        })()"""}
        names = ["before", "list", "swap", "one", "fine", "music", "voice"]
        steps = [{"do": "goto", "before": True}, check, js("setView('list'); document.getElementById('more').open = true"), check,
                 js("openSwap(['c03'], 'list')"), check, js("startOne()"), check, fine(1), check,
                 js("setView('music'); document.getElementById('musicmore').open = true"), check, js("setView('voice')"), check]
        for width in (360, 420, 900, 1380):
            got = browse("screens-reel", steps, viewport={"width": width, "height": 760})["reads"]
            need(got == [[n, 0, [], True] for n in names], f"at {width} px: {got}")

    def c_recut():
        d = reel("recut-reel")
        cut = d / "work/renders/master-a.mp4"
        cut.parent.mkdir(parents=True)
        shutil.copyfile(mp4, cut)
        q = run([tools["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", f"sine=f=440:d={DUR}", str(d / "media/board-voice.wav")])
        need(q.returncode == 0, f"ffmpeg could not make the voice: {q.stderr.strip()[-300:]}")
        cfg = load(d / "config.json")
        cfg.update(voice_url="media/board-voice.wav",
                   voice_cut={"url": "work/renders/master-a.mp4", "bytes": cut.stat().st_size})
        write_json(d / "config.json", cfg)
        state = "({off: [send.disabled, play.disabled], label: document.getElementById('picture-label').textContent})"
        same = browse("recut-reel", [{"do": "goto"}, {"do": "sleep", "ms": 900}, {"do": "eval", "js": state}])["reads"][-1]
        need(same["off"] == [False, False], f"an unchanged cut must not be refused: {same}")
        with cut.open("ab") as f:
            f.write(b"recut")
        got = browse("recut-reel", [{"do": "goto"}, {"do": "waitTrue", "js": "document.getElementById('send').disabled"},
                                    {"do": "eval", "js": state}])["reads"][-1]
        need(got["off"] == [True, True] and "cut changed" in got["label"], f"after a recut: {got}")
        # a board new_board.py made goes by the cut itself: a colour-only render changes the file, not the cut
        d = reel("colour-reel")
        cut = d / "work/renders/master-100x.mp4"
        cut.parent.mkdir(parents=True)
        shutil.copyfile(mp4, cut)
        cuts = {"fps": 30, "speed": 1.0, "segments": [{"src_in_f": 0, "src_out_f": 90, "out_in_f": 0, "out_out_f": 90}]}
        write_json(d / "work/cuts.json", cuts)
        q = subprocess.run([sys.executable, "-X", "utf8", "-I", "-B", str(PLUGIN / "skills/reel-sound-pass/scripts/new_board.py"),
                            "--reel", "colour-reel"], cwd=ws, env=env, capture_output=True, text=True, encoding="utf-8",
                           errors="replace", timeout=180)
        need(q.returncode == 0, f"new_board: {q.stdout[-600:]} {q.stderr[-300:]}")
        with cut.open("ab") as f:
            f.write(b"graded")
        look = [{"do": "goto", "noRows": True}, {"do": "sleep", "ms": 1200}, {"do": "eval", "js": state}]
        graded = browse("colour-reel", look)["reads"][-1]
        need(graded["off"] == [False, False], f"a colour-only render must not lock the board: {graded}")
        cuts["segments"][0]["src_in_f"] = 6                        # a real re-cut, same file, same length
        write_json(d / "work/cuts.json", cuts)
        recut = browse("colour-reel", look)["reads"][-1]
        need(recut["off"] == [True, True] and "cut changed" in recut["label"], f"after a recut: {recut}")

    def c_reject_all():
        d = reel("rej-reel")
        out = browse("rej-reel", [{"do": "goto"}] + NO_CONFIRM + [
            {"do": "click", "sel": "#more > summary"},
            {"do": "click", "sel": "#rejall"}, {"do": "click", "sel": "#rejall"}, {"do": "sleep", "ms": 900},   # a double-click
            {"do": "read"}, {"do": "fetchState"},
            {"do": "click", "sel": "#rejall"}, {"do": "waitSaved"},
            {"do": "read"}, {"do": "fetchState"},
            {"do": "eval", "js": "document.querySelector('#rejall b').textContent"},
            {"do": "click", "sel": "#rejall"}, {"do": "read"}])
        out["reads"] = out["reads"][1:]
        r1, s1, r2, s2, label, r3 = out["reads"]
        need(out["dialogs"] == [], f"a browser pop-up was used: {out['dialogs']}")
        need(states(r1) == [None] * 3 and s1 is None, f"after one click: rows {states(r1)}, disk {s1}")
        need(states(r2) == ["rej"] * 3 and disk_states(s2) == ["rej"] * 3, f"after OK: rows {states(r2)}, disk {disk_states(s2)}")
        need(label == "Put all sounds back" and states(r3) == ["keep"] * 3, f"putting them back: {label!r} {states(r3)}")

    def c_reset():
        reel("reset-reel")
        out = browse("reset-reel", [{"do": "goto"}] + NO_CONFIRM + [
            key(1, "k"), *off(2),
            {"do": "gain", "row": 3, "db": 6}, {"do": "waitSaved"},
            {"do": "click", "sel": "#more > summary"},
            {"do": "click", "sel": "#reset"}, {"do": "sleep", "ms": 900},
            {"do": "read"}, {"do": "fetchState"},
            {"do": "click", "sel": "#reset"}, {"do": "waitSaved"},
            {"do": "read"}, {"do": "fetchState"}])
        out["reads"] = out["reads"][1:]
        r1, s1, r2, s2 = out["reads"]
        need(out["dialogs"] == [], f"a browser pop-up was used: {out['dialogs']}")
        need(states(r1) == ["keep", "rej", None] and r1["rows"][2]["gain"] == "6", f"after one click: rows {r1['rows']}")
        need(disk_states(s1) == ["keep", "rej", None], f"after one click the disk shows {disk_states(s1)}")
        need(states(r2) == [None] * 3 and disk_states(s2) == [None] * 3, f"after two: rows {states(r2)}, disk {disk_states(s2)}")
        need(r2["rows"][2]["gain"] == "1", f"after two the closer's gain is {r2['rows'][2]['gain']}, not the seeded 1")

    def c_writes_guard():
        boards = load(DOCTOR / "boards.json")["boards"]
        need(boards["sound-board"]["writes"] == ["sound-selection.json"], f"boards.json writes {boards['sound-board']['writes']}")
        d = reel("guard-reel")
        port = server()

        def post(name):
            c = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
            c.request("POST", f"/videos/guard-reel/__save?board=sound-board&name={name}", body=b'{"v": 1}',
                      headers={"Origin": f"http://127.0.0.1:{port}", "Content-Type": "application/json"})
            status = c.getresponse().status
            c.close()
            return status
        need(post("selection.json") == 403, "a __save of selection.json for sound-board was not refused with 403")
        need(not (d / "selection.json").exists(), "selection.json was written")
        need(post("sound-selection.json") == 200 and (d / "sound-selection.json").is_file(),
             "the control __save of sound-selection.json did not write")

    def c_tips():
        reel("tips-reel", speech_spans=[{"start_s": 1.8, "end_s": 2.6}])
        out = browse("tips-reel", [{"do": "goto"}, {"do": "read"}, fine(3),
                                   {"do": "eval", "js": "document.getElementById('tips').textContent"},
                                   {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"}, {"do": "waitSent"}])
        need("long swooshes" in out["reads"][1], f"Fine-tune shows the tips: {out['reads'][1]!r}")
        tips = [r["tips"] for r in out["reads"][0]["rows"]]
        need(any("doubled" in t for t in tips[0]) and any("doubled" in t for t in tips[1]), f"doubled tips {tips[:2]}")
        need(any("long swooshes" in t for t in tips[2]) and any("over speech" in t for t in tips[2]), f"closer tips {tips[2]}")
        need(not any("long swooshes" in t or "over speech" in t for t in tips[0] + tips[1]), f"stray tips {tips[:2]}")

    def c_hub_tab():
        d = reel("hub-reel")
        out = browse("hub-reel", [
            {"do": "goto", "noRows": True}, {"do": "waitTrue", "js": "window.Hub && Hub.ready"},
            {"do": "click", "sel": "#tab-sound-board"},
            {"do": "frame", "sel": ".frame iframe"},
            {"do": "gain", "row": 1, "db": 5}, fine(1),
            {"do": "click", "sel": NUDGE}, {"do": "waitSaved"},
            {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"}, {"do": "waitSent"}, {"do": "waitSaved"}, {"do": "read"}], page="editor/hub/")
        need(not out["reads"][0]["gone"], "the board showed its server-gone banner inside the hub")
        sel = d / "sound-selection.json"
        need(sel.is_file(), "no sound-selection.json after Send inside the hub tab")
        cue = (load(sel)["cues"] or [{}])[0]
        need((cue.get("id"), cue.get("gain_db"), cue.get("time")) == ("c01", 5.0, 0.6),
             f"c01 sent as {cue} (wanted gain +3 dB to 5.0 and time +100 ms to 0.6)")
        st = load(d / "sound-board.state.json")
        c01 = next(c for c in st["cues"] if c["id"] == "c01")
        need((c01["gain"], c01["time"], c01["state"]) == (5, 0.6, "keep"), f"state file has c01 {c01}")

    def c_music():
        reel("nomusic-reel")
        r0 = browse("nomusic-reel", [{"do": "goto"}, js("setView('music')"), {"do": "read"}])["reads"][0]["music"]
        need(r0["lines"] == [] and r0["empty"] == "No music yet. Add a free track or use your own.", f"empty list shows {r0}")
        d = reel("music-reel", beds=BEDS, voice_lufs=-12.0, speech_spans=[{"start_s": 0.4, "end_s": 1.2}])
        labels = browse("music-reel", [{"do": "goto"}, js("setView('music')"),
            {"do": "eval", "js": "({track: document.querySelector('#bedsel option[value]').nextElementSibling.textContent, text: document.body.innerText, level: getComputedStyle(document.getElementById('bedvol')).display})"},
            {"do": "eval", "js": "localStorage.setItem('editor-controls', 'advanced'); BoardClient.controls.apply(); document.querySelector('#bedsel option[value]').nextElementSibling.textContent"},
            {"do": "eval", "js": "localStorage.setItem('editor-controls', 'simple'); BoardClient.controls.apply(); document.querySelector('#bedsel option[value]').nextElementSibling.textContent"}])["reads"]
        need(labels[0]["track"] == "Pack Bed (4 s)" and labels[0]["level"] != "none", f"simple controls: {labels[0]}")
        need("LUFS" not in labels[0]["text"] and "dB" not in labels[0]["text"], f"simple readouts: {labels[0]['text']}")
        need("LUFS" in labels[1] and labels[2] == "Pack Bed (4 s)", f"mode changes: {labels[1:]}")
        (d / "beds").mkdir()
        for b in BEDS:  # real files, so the preview decodes and plays
            p = run([tools["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=220:d=4", "-ac", "2",
                     str(d / "beds" / b["file"])])
            need(p.returncode == 0, f"ffmpeg could not make {b['file']}: {p.stderr.strip()[-300:]}")
        own = LINE % 2
        tab = [{"do": "goto", "noRows": True}, {"do": "waitTrue", "js": "window.Hub && Hub.ready"},
               {"do": "click", "sel": "#tab-sound-board"}, {"do": "frame", "sel": ".frame iframe"}]
        out = browse("music-reel", tab + [
            {"do": "click", "sel": "#musicchange"}, {"do": "read"},
            {"do": "click", "sel": own + " button.muse"},
            {"do": "click", "sel": own + " button.mplay"}, {"do": "waitFor", "sel": own + " button.mplay.on"},
            {"do": "click", "sel": own + " button.mplay"}, {"do": "waitNone", "sel": "button.mplay.on"},
            {"do": "set", "sel": "#bedvol", "value": -20}, {"do": "set", "sel": "#bedduck", "value": 8},
            {"do": "click", "sel": own + " input.mrights"}, {"do": "click", "sel": "#mfree"}, {"do": "waitSaved"},
            {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"}, {"do": "waitSent"}, {"do": "read"}], page="editor/hub/")
        m0, m1 = out["reads"][0]["music"], out["reads"][1]["music"]
        need(len(m0["lines"]) == 2 and all(k in m0["lines"][0] for k in ("Pack Bed", "calm", "0:04", "Starter pack"))
             and all(k in m0["lines"][1] for k in ("My Track", "upbeat", "Your track", "I have the rights")),
             f"music lines {m0['lines']}")
        need((m0["vol"], m0["duck"], m0["ticks"]) == ("-18", "6", [False]), f"defaults level {m0['vol']}, dip {m0['duck']}, ticks {m0['ticks']}")
        want = (-12.0 - BEDS[1]["play_lufs"]) + -20  # (voice LUFS - LUFS of the stretch that plays) + level = -18
        need(abs(m1["gainDb"] - want) < 1e-9, f"bed preview gain {m1['gainDb']} dB, wanted {want}")
        need(m1["request"] == ["mfree"] and "Press Send" in (m1["note"] or ""), f"request {m1['request']}, note {m1['note']!r}")
        doc = load(d / "sound-selection.json")
        need(set(doc) == PAYLOAD_KEYS, f"payload keys {sorted(doc)}")
        bed = doc["bed"]
        got = (bed["file"], bed["gain_db"], bed["duck_db"], bed["rights_confirmed"], bed["offset_s"], bed["entry_s"],
               doc["music_request"])
        need(got == ("my-track.wav", -20, 8, True, 1.5, 0, "free"),
             f"sent (file, gain_db, duck_db, rights_confirmed, offset_s, entry_s, music_request) = {got}")
        need([c["id"] for c in doc["cues"]] == ["c01", "c02", "c03"], f"cues sent: {doc['cues']}")
        r = browse("music-reel", tab + [{"do": "read"}, {"do": "click", "sel": "#more > summary"},
                                        {"do": "click", "sel": "#reset"}, {"do": "sleep", "ms": 600}, {"do": "click", "sel": "#reset"},
                                        {"do": "waitSaved"}, {"do": "read"}], page="editor/hub/")["reads"]
        back, reset = r[0]["music"], r[1]["music"]
        got = (back["bed"], back["vol"], back["duck"], back["offset"], back["entry"], back["ticks"], back["request"])
        need(got == ("my-track.wav", "-20", "8", "1.50", "0.00", [True], ["mfree"]), f"after a reload the picks show {got}")
        got = (reset["bed"], reset["vol"], reset["duck"], reset["ticks"], reset["request"])
        need(got == ("", "-18", "6", [False], []), f"after reset the music shows {got}")

    def c_carve():
        frequencies = (160, 400, 630, 1000, 1600, 2500)
        data = {"profiles": {"0.80": {
            "strength": 0.8,
            "bands": [{"freq": f, "q": 2.06, "gainDb": -14.8 if f == 1600 else -7.4} for f in frequencies],
            "points": [{"freq": f, "points": [{"t": 0, "v": 0}, {"t": 0.2, "v": -8},
                                              {"t": 2, "v": -8}, {"t": 4, "v": 0}]} for f in frequencies]}}}
        d = reel("carve-reel", beds=BEDS, carve=data)
        (d / "beds").mkdir()
        p = run([tools["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=1600:d=4", "-ac", "2",
                 str(d / "beds" / BEDS[0]["file"])])
        need(p.returncode == 0, p.stderr[-300:])
        reads = browse("carve-reel", [{"do": "goto"}, js("setView('music')"), {"do": "read"},
            {"do": "click", "sel": LINE % 1 + " button.muse"},
            {"do": "set", "sel": "#carvestrength", "value": 0.8},
            {"do": "waitSaved"}, {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"}, {"do": "waitSent"}, {"do": "read"}])["reads"]
        need(reads[0]["music"]["carve"] == {"on": True, "strength": 0.8, "visible": True, "preview": True},
             f"carve defaults: {reads[0]['music']['carve']}")
        need(load(d / "sound-selection.json")["bed"]["carve"] == {"on": True, "strength": 0.8}, "Send lost on/strength")
        need(load(d / "sound-board.state.json")["bed"]["carve"] == {"on": True, "strength": 0.8}, "save lost on/strength")
        reads = browse("carve-reel", [{"do": "goto"}, js("setView('music')"), {"do": "read"},
            {"do": "eval", "js": "window.CARVE_FILTERS = []; var ac = audio(), originalFilter = ac.createBiquadFilter.bind(ac); ac.createBiquadFilter = function(){ var f = originalFilter(), ramp = f.gain.linearRampToValueAtTime.bind(f.gain); f.carveRamps = []; f.gain.linearRampToValueAtTime = function(v,t){ f.carveRamps.push([v,t]); return ramp(v,t); }; CARVE_FILTERS.push(f); return f; }; true"},
            {"do": "click", "sel": "#bigplay"}, {"do": "waitTrue", "js": "CARVE_FILTERS.length > 0"},
            {"do": "eval", "js": "CARVE_FILTERS.map(function(f){ return {type:f.type, freq:f.frequency.value, q:f.Q.value, lastRampGain:f.carveRamps[f.carveRamps.length-1][0]}; })"},
            js("$('v').pause()"),
            {"do": "click", "sel": "#bedcarve"}, {"do": "waitSaved"}, {"do": "read"},
            {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"}, {"do": "waitSent"}])["reads"]
        need(reads[0]["music"]["carve"] == {"on": True, "strength": 0.8, "visible": True, "preview": True}, "reload lost strength")
        need(reads[3]["music"]["carve"] == {"on": False, "strength": 0.8, "visible": False, "preview": False}, "off did not hide the slider")
        need([f["freq"] for f in reads[2]] == list(frequencies)
             and all(f["type"] == "peaking" and abs(f["q"] - 2.06) < 1e-5
                     and f["lastRampGain"] == 0 for f in reads[2]),
             f"preview filter nodes: {reads[2]}")
        need(load(d / "sound-selection.json")["bed"]["carve"] == {"on": False, "strength": 0.8}, "unticking did not send on:false")
        reads = browse("carve-reel", [{"do": "goto"}, js("setView('music')"), {"do": "read"}, {"do": "dialog", "accept": True},
            js("setView('list'); document.getElementById('more').open = true"),
            {"do": "click", "sel": "#reset"}, {"do": "sleep", "ms": 600}, {"do": "click", "sel": "#reset"}, {"do": "waitSaved"}, js("setView('music')"), {"do": "read"},
            {"do": "eval", "js": "CFG.carve = null; previewCarve()"}])["reads"]
        need(not reads[0]["music"]["carve"]["on"], "off did not survive reload")
        need(reads[1]["music"]["carve"] == {"on": True, "strength": 0.8, "visible": True, "preview": True}, "reset lost defaults")
        need(reads[2] is None, "missing curves must use the dip")
        preset = {"file": BEDS[0]["file"], "gain_db": -18, "entry_s": 0, "exit_s": DUR, "offset_s": 0,
                  "fade_in_s": 0.5, "fade_out_s": 0.8, "carve": {"on": False, "strength": 0.8}}
        reel("carve-preset", beds=BEDS, carve=data, bed_default=preset)
        p = browse("carve-preset", [{"do": "goto"}, js("setView('music')"), {"do": "read"}])["reads"][0]["music"]["carve"]
        need(p == {"on": False, "strength": 0.8, "visible": False, "preview": False}, f"preset: {p}")
        # Saved sessions made before carve existed must retain their dip setting.
        old = load(d / "sound-board.state.json")
        old["bed"].pop("carve", None)
        write_json(d / "sound-board.state.json", old)
        p = browse("carve-reel", [{"do": "goto"}, js("setView('music')"), {"do": "read"}])["reads"][0]["music"]["carve"]
        need(not p["on"] and not p["visible"], f"old saved board unexpectedly enabled carve: {p}")

    def c_beat_sync():
        def make(name):
            d = reel(name, library=SYNC_LIB, beds=SYNC_BEDS, cues=SYNC_CUES)
            for sub, f, secs in (("beds", "grid-bed.wav", 8), ("beds", "flat-bed.wav", 8), ("sfx", "tick.wav", 0.5)):
                (d / sub).mkdir(exist_ok=True)  # real files, so the loop and the bed decode and play
                p = run([tools["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", f"sine=f=220:d={secs}", str(d / sub / f)])
                need(p.returncode == 0, f"ffmpeg could not make {f}: {p.stderr.strip()[-300:]}")
            return d
        tab = [{"do": "goto", "noRows": True}, {"do": "waitTrue", "js": "window.Hub && Hub.ready"},
               {"do": "click", "sel": "#tab-sound-board"}, {"do": "frame", "sel": ".frame iframe"}]
        flat, grid = LINE % 2 + " button.muse", LINE % 1 + " button.muse"
        to_snap = [js("setView('music')"), {"do": "click", "sel": flat}, {"do": "read"},   # null grid
                   {"do": "click", "sel": grid}, {"do": "read"},                       # grid, beat-sync still off
                   {"do": "click", "sel": "#bsync"}, {"do": "read"},                   # on: the offset snaps
                   {"do": "set", "sel": "#boffset", "value": 1.0}, {"do": "read"},     # a typed offset snaps too
                   {"do": "click", "sel": "#bsnap"}, {"do": "waitSaved"}, {"do": "read"}]

        def times(read):
            return [r["time"] for r in read["rows"]]

        def cues_snapped(read):  # the assert the reverse run must trip
            need(times(read) == ["1.000", "1.700", "2.000"],
                 f"after Snap cues to the beat the cue times are {times(read)} (wanted c01 1.03 -> 1.000, the rest put)")

        d = make("sync-reel")
        loop = "#fine-loop"                                          # play this moment / stop
        out = browse("sync-reel", tab + to_snap + [
            fine(1), {"do": "click", "sel": loop},
            {"do": "waitTrue", "js": "SCHED.c01 != null"}, {"do": "eval", "js": "SCHED.c01"},
            {"do": "click", "sel": loop}, {"do": "waitSaved"}, {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"}, {"do": "waitSent"}],
            page="editor/hub/")
        r_flat, r_off, r_on, r_typed, r_snap = (r["music"] for r in out["reads"][:5])
        need(r_flat["sync"] == {"checked": False, "disabled": True, "note": "no steady beat found in this track",
                                "snapDisabled": True}, f"with a null grid beat-sync shows {r_flat['sync']}")
        need(r_off["sync"]["disabled"] is False and r_off["sync"]["checked"] is False and r_off["offset"] == "0.50"
             and r_off["beatTicks"] == 0,
             f"grid bed, beat-sync off: {r_off['sync']}, offset {r_off['offset']}, {r_off['beatTicks']} ticks")
        need(r_on["sync"]["checked"] and r_on["offset"] == "0.62",
             f"toggled on: offset {r_on['offset']} (wanted the nearest beat 0.62), {r_on['sync']}")
        need(r_typed["offset"] == "1.12", f"typed 1.0 with beat-sync on: offset {r_typed['offset']} (wanted 1.12)")
        need(r_snap["beatTicks"] == 6, f"{r_snap['beatTicks']} beat ticks on the timeline (wanted 6: 0, 0.5 ... 2.5)")
        cues_snapped(out["reads"][4])
        start = out["reads"][5]
        need(isinstance(start, (int, float)) and abs(start - (1.0 - 0.25)) < 1e-3,
             f"c01 (peak_s 0.25 at 1.0 s) was scheduled to start at {start} s, wanted 0.75")
        doc = load(d / "sound-selection.json")
        need(set(doc) == PAYLOAD_KEYS, f"payload keys {sorted(doc)}")
        bed = doc["bed"]
        got = (bed["file"], bed["beat_sync"], bed["offset_s"])
        need(got == ("grid-bed.wav", True, 1.12), f"sent bed (file, beat_sync, offset_s) = {got}")
        sent = [(c["id"], c["time"], c["peak_s"]) for c in doc["cues"]]
        need(sent == [("c01", 1.0, 0.25), ("c02", 1.7, 0), ("c03", 2.0, 0)], f"sent (id, time, peak_s) = {sent}")
        r = browse("sync-reel", tab + [js("setView('music')"), {"do": "read"}, {"do": "click", "sel": "#bsync"}, {"do": "waitSaved"}, {"do": "read"}],
                   page="editor/hub/")["reads"]
        back, off = r[0], r[1]
        got = (back["music"]["bed"], back["music"]["sync"]["checked"], back["music"]["offset"], times(back))
        need(got == ("grid-bed.wav", True, "1.12", ["1.000", "1.700", "2.000"]), f"after a reload: {got}")
        got = (off["music"]["sync"]["checked"], off["music"]["offset"], times(off), off["music"]["beatTicks"])
        need(got == (False, "1.12", ["1.000", "1.700", "2.000"], 0), f"turned off, nothing moves back: {got}")
        # reverse: the same clicks with every snap turned off by the page flag; the cue assert must fail
        make("sync-rev")
        rev = browse("sync-rev", tab + [{"do": "eval", "js": "window.BEAT_SNAP_OFF = true"}] + to_snap,
                     page="editor/hub/")["reads"][-1]
        try:
            cues_snapped(rev)
        except Fail:
            pass
        else:
            raise Fail(f"with snapping off the cue check still passed: {times(rev)}")

    def c_capped():
        library = [dict(LIBRARY[0], max_m_lufs=-12), dict(LIBRARY[1], max_m_lufs=-35)]
        d = reel("capped-reel", library=library)
        tags = "CUES.map(c=>cueLevel(c).capped)"
        gains = "CUES.map(c=>cueLevel(c).gain)"
        out = browse("capped-reel", [{"do": "goto"},
            {"do": "eval", "js": tags}, {"do": "eval", "js": gains},
            {"do": "gain", "row": 3, "db": -5}, {"do": "eval", "js": tags},
            {"do": "waitSaved"}, {"do": "click", "sel": "#send"}, {"do": "waitSent"}])
        need(out["reads"][0] == [False, False, True], f"capped tags: {out['reads']}")
        need(out["reads"][1] == [2, 2, 1], f"preview gains: {out['reads']}")
        need(out["reads"][2] == [False, False, False], "hand change retained cap tag")
        doc = load(d / "sound-selection.json")
        need(doc["auto_level"] and doc["cues"][2]["gain_by_hand"] is True
             and doc["cues"][2]["gain_db"] == -5, f"hand gain Send: {doc}")
        back = browse("capped-reel", [{"do": "goto"}, {"do": "eval", "js": "CUES[2].byHand"},
            fine(1), {"do": "click", "sel": "#autolevel"}, {"do": "waitSaved"},
            {"do": "click", "sel": "#done"}, {"do": "click", "sel": "#send"}, {"do": "waitSent"}])
        need(back["reads"][0] is True and not load(d / "sound-selection.json")["auto_level"], "hand/toggle persistence")
        off = browse("capped-reel", [{"do": "goto"}, {"do": "eval", "js": "document.getElementById('autolevel').checked"}])
        need(off["reads"][0] is False, "matching off lost on reload")
        old = load(d / "sound-board.state.json")
        for c in old["cues"]:
            c.pop("byHand", None)
        old["cues"][0]["gain"] = -3
        old.pop("auto_level", None)
        write_json(d / "sound-board.state.json", old)
        restored = browse("capped-reel", [{"do": "goto"},
            {"do": "eval", "js": "({flags:CUES.map(c=>c.byHand),auto:document.getElementById('autolevel').checked})"},
            {"do": "eval", "js": "focusIdx=2; setView('fine'); document.getElementById('level').ondblclick(); CUES[2].byHand"},
            {"do": "eval", "js": "setPick(CUES[0], 'long-swoosh.wav'); CUES[0].byHand"},
            {"do": "eval", "js": "focusIdx=1; document.dispatchEvent(new KeyboardEvent('keydown',{key:'+'})); CUES[1].byHand"}])
        need(restored["reads"] == [{"flags": [True, False, True], "auto": True}, False, True, True],
             f"old-state heuristic, reset, swap and keyboard: {restored['reads']}")
        reel("silent-level-reel", library=[dict(LIBRARY[0], max_m_lufs=-12), dict(LIBRARY[1], max_m_lufs=None)])
        quiet = browse("silent-level-reel", [{"do": "goto"},
            {"do": "eval", "js": "liveLevels().map(c=>({skipped:c.skipped,gain:c.gain,capped:c.capped}))"},
            {"do": "eval", "js": tags}])["reads"]
        need(quiet == [[{"skipped": False, "gain": 2, "capped": False},
                        {"skipped": False, "gain": 2, "capped": False},
                        {"skipped": True, "gain": 1, "capped": False}], [False, False, False]],
             f"silent library row must remain in the live plan with its raw gain and no cap: {quiet}")

    def c_level():
        sys.path.insert(0, str(PLUGIN / "skills/reel-sound-pass/scripts"))
        import _media, level_sfx
        lib = [dict(LIBRARY[0], peak_dbfs=-2.8, max_m_lufs=-10.0)]     # a cap off the 0.5 dB grid
        cues = [CUES[0], CUES[1], dict(CUES[2], candidates=["tick.wav"])]
        d = reel("level-reel", library=lib, cues=cues)
        cut = d / "work/renders/master-a.mp4"
        cut.parent.mkdir(parents=True)
        (d / "sfx").mkdir()
        for args, f in ((["-f", "lavfi", "-i", f"color=c=black:s=160x284:d={DUR}:r=30", "-f", "lavfi", "-i",
                          f"aevalsrc=0.5*sin(2*PI*440*t):d={DUR}:s=48000", "-c:v", "mpeg4", "-c:a", "aac", "-shortest"], cut),
                        (["-f", "lavfi", "-i", "sine=f=660:d=0.3"], d / "sfx/tick.wav")):
            q = run([tools["ffmpeg"], "-v", "error", "-y", *args, str(f)])
            need(q.returncode == 0, f"ffmpeg could not make {f.name}: {q.stderr.strip()[-300:]}")
        cfg = load(d / "config.json")
        cfg["voice_peak_dbfs"] = level_sfx.peak_dbfs(_media.decode(cut))      # what new_board.py writes
        write_json(d / "config.json", cfg)
        # per sound: where the Fine-tune slider sits, its number, and the gain "Just the sound" really hands to the player
        shown = {"do": "eval", "js": """(() => { const real = fire, played = []; fire = (u, db) => { played.push(db); return Promise.resolve(); };
            const keep = focusIdx, back = view;
            const got = CUES.map((c, i) => { focusIdx = i; setView('fine'); document.getElementById('solo').click();
              return [+document.getElementById('level').value, parseFloat(document.getElementById('gain').textContent), played[i]]; });
            fire = real; focusIdx = keep; setView(back);
            return got; })()"""}
        # one native notch on the real slider (the board gives the arrow keys to the picture, so a drag is the way there)
        step = lambda row, how: {"do": "eval", "js": "(() => { focusIdx=%d; setView('fine'); const e = document.getElementById('level'); e.%s(); e.dispatchEvent(new Event('input', {bubbles: true})); return 1; })()" % (row - 1, how)}
        key = lambda k: {"do": "eval", "js": "focusIdx=0; document.body.dispatchEvent(new KeyboardEvent('keydown', {key: '%s', bubbles: true})); 1" % k}
        sent = [js("setView('list')"), {"do": "click", "sel": "#send"}, {"do": "waitSent"}, {"do": "waitSaved"}]
        got = browse("level-reel", [{"do": "goto"}, shown,
            step(1, "stepDown"), step(2, "stepUp"), shown] + sent)["reads"]
        start, moved = got[0], got[-1]
        cap = start[0][2]
        need(start == [[cap] * 3] * 3 and cap < -5, f"capped effects: handle, label and playing level must agree: {start}")
        down, up = round(cap - 0.5, 1), round(cap + 0.5, 1)
        need(moved == [[down] * 3, [up] * 3, [cap] * 3],
             f"one notch down from {cap} must play {down}, one notch up {up}: {moved}")
        doc = load(d / "sound-selection.json")
        need([(c["gain_db"], c["gain_by_hand"]) for c in doc["cues"]][:2] == [(down, True), (up, True)], f"Send: {doc['cues']}")
        def bake():
            q = subprocess.run([sys.executable, "-X", "utf8", "-I", "-B", str(PLUGIN / "skills/reel-sound-pass/scripts/bake.py"),
                                "--reel", "level-reel"], cwd=ws, env=env, capture_output=True, text=True, encoding="utf-8",
                               errors="replace", timeout=120)
            need(q.returncode == 0, f"bake: {q.stdout} {q.stderr[-300:]}")
            return [c["gain_db"] for c in load(d / "sound/placement.json")["cues"]]

        baked = bake()
        need(baked == [down, up, cap], f"bake must play what the board played {[down, up, cap]}: {baked}")
        # anything that changes the plan moves the handle with it
        back = browse("level-reel", [{"do": "goto"}, shown,
            {"do": "eval", "js": "focusIdx=0; setView('fine'); document.getElementById('level').ondblclick(); 1"}, shown,
            key("-"), shown, key("="), shown,
            {"do": "click", "sel": "#autolevel"}, shown, {"do": "click", "sel": "#autolevel"}, shown,
            {"do": "sleep", "ms": 600}, step(1, "stepDown"), shown,   # 600 ms: its own undo step
            {"do": "eval", "js": "undo(); 1"}, shown, {"do": "waitSaved"}])["reads"]
        reads = [r for r in back if r != 1]
        need(reads[0] == moved, f"a saved board must come back with the handles on the playing level: {reads[0]}")
        for what, r, first in zip(("reset", "- key", "= key", "matching off", "matching on", "slider", "undo"),
                                  reads[1:], (cap, down, cap, cap, cap, down, cap)):
            need(all(len(set(row)) == 1 for row in r) and r[0][2] == first, f"after {what}: {r} (row 1 should play {first})")
        cfg["voice_peak_dbfs"] = -20.0                                        # the voice level changed under a saved board
        write_json(d / "config.json", cfg)
        quiet = browse("level-reel", [{"do": "goto"}, shown,
            step(3, "stepDown"), shown])["reads"]
        quiet = [r for r in quiet if r != 1]
        low = quiet[0][2][2]
        need(low < -24 and all(len(set(row)) == 1 for r in quiet for row in r) and quiet[1][2][2] == round(low - 0.5, 1),
             f"a cap below the slider's usual floor must still show and step: {quiet}")
        # a board made by 0.2.4 has no voice_peak_dbfs: it plays with no voice cap, so the video must not get one
        del cfg["voice_peak_dbfs"]
        write_json(d / "config.json", cfg)
        (d / "sound-board.state.json").unlink()
        (d / "sound-selection.json").unlink()                                 # a board with no Send either
        was = browse("level-reel", [{"do": "goto"}, shown] + sent)["reads"][-1]
        heard = [row[2] for row in was]
        need(all(len(set(row)) == 1 for row in was) and heard == [1.8] * 3, f"a 0.2.4 board shows and plays uncapped: {was}")
        baked = bake()
        need(baked == heard, f"a 0.2.4 board's Send must bake at what it played {heard}: {baked}")
        was = [r for r in browse("level-reel", [{"do": "goto"}, step(1, "stepDown"), shown] + sent)["reads"] if r != 1][-1]
        sent_gains = [c["gain_db"] for c in load(d / "sound-selection.json")["cues"]]
        baked = bake()
        need(was[0] == [1.3] * 3 and sent_gains[0] == 1.3 and baked == [row[2] for row in was],
             f"one notch down on a 0.2.4 board: board {was}, Send {sent_gains}, bake {baked}")

    def c_recut_times():
        d = reel("times-reel")
        times = "CUES.map(c => [c.time, c.state, c.gain, c.pick])"
        opened = lambda: browse("times-reel", [{"do": "goto"}, {"do": "eval", "js": times}])["reads"][0]
        browse("times-reel", [{"do": "goto"}, key(1, "k"), {"do": "gain", "row": 1, "db": -5},
                              fine(1), {"do": "click", "sel": NUDGE}, fine(2), {"do": "click", "sel": NUDGE},
                              js("setView('list')"), *off(3), {"do": "waitSaved"}])
        nudged = [[0.6, "keep", -5, "tick.wav"], [0.9, None, 2, "tick.wav"], [2.0, "rej", 1, "long-swoosh.wav"]]
        need(opened() == nudged, "an unchanged board must give the nudged times back")
        cfg = load(d / "config.json")
        cfg["cues"][0]["time"] = 1.2                              # a re-cut moved the first graphic, not the second
        write_json(d / "config.json", cfg)
        got = opened()
        need(got == [[0.9, None, 2, "tick.wav"], [1.2, "keep", -5, "tick.wav"], nudged[2]],
             f"a moved cue takes its new time and keeps sound, level and keep; an unmoved one keeps its nudge: {got}")
        # a board saved by the released version has no proposed times: rebuilding it stamps them from the old config
        editor = ws / rt.read_config(ws)["paths"]["editor"]
        (editor / "sound").mkdir(parents=True, exist_ok=True)
        (d / "work/renders").mkdir(parents=True)
        shutil.copyfile(mp4, d / "work/renders/master-a.mp4")
        for f in ("tick.wav", "long-swoosh.wav"):
            q = run([tools["ffmpeg"], "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=660:d=0.3", str(editor / "sound" / f)])
            need(q.returncode == 0, f"ffmpeg could not make {f}: {q.stderr.strip()[-300:]}")
        state = load(d / "sound-board.state.json")
        for c in state["cues"]:
            c.pop("proposed", None)
        write_json(d / "sound-board.state.json", state)
        cfg["cues"][0]["time"] = 0.5                              # the board that save was made on
        write_json(d / "config.json", cfg)
        need(opened() == nudged, "an old save on the board it was made on keeps its times")
        moved = [dict(CUES[0], time=1.5), CUES[1], CUES[2]]
        write_json(scratch / "new-cues.json", moved)
        q = subprocess.run([sys.executable, "-X", "utf8", "-I", "-B", str(PLUGIN / "skills/reel-sound-pass/scripts/new_board.py"),
                            "--reel", "times-reel", "--cues", str(scratch / "new-cues.json")], cwd=ws, env=env,
                           capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180)
        need(q.returncode == 0, f"new_board: {q.stdout[-600:]} {q.stderr[-300:]}")
        got = opened()
        need([row[:2] for row in got] == [[0.9, None], [1.5, "keep"], [2.0, "rej"]],
             f"rebuilding a released board: the moved cue takes 1.5, the unmoved nudge stays at 0.9: {got}")

    def c_layout():
        reel("layout-reel")
        # the picture's size cap (max-height): the test mp4 has no picture headless Chrome can draw
        size = {"do": "eval", "js": "[Math.round(document.querySelector('.wrap').children[1].getBoundingClientRect().width),"
                                    " Math.round(parseFloat(getComputedStyle(document.getElementById('v')).maxHeight))]"}
        r = browse("layout-reel", [{"do": "goto"}, size,
            {"do": "drag", "sel": ".board-split-handle", "dx": -100, "dy": 0},
            {"do": "drag", "sel": ".board-video-handle", "dx": 0, "dy": -60}, size, {"do": "goto"}, size,
            {"do": "eval", "js": "[document.getElementById('more').open,"
                                 " [...document.querySelectorAll('#v-fine details.advanced-controls')].length]"}])["reads"]
        (w0, h0), (w1, h1), (w2, h2), folds = r
        need(abs(w1 - w0 - 100) <= 3, f"dragging the divider 100 px left must widen the list by 100 px: {w0} -> {w1}")
        need(h1 < h0, f"dragging the picture bar up must lower the picture's size cap: {h0} -> {h1}")
        need(abs(w2 - w1) <= 3 and abs(h2 - h1) <= 3, f"sizes must survive a reload: {(w1, h1)} -> {(w2, h2)}")
        need(folds == [False, 1], f"More options starts closed and Fine-tune has one fold of exact numbers: {folds}")

    fns = {"recut_times": ("recut_times: a rebuilt board takes a moved cue's new time and keeps every other choice", c_recut_times),
           "level": ("level: the handle sits on what plays, and one notch moves it one notch (board, Send, bake)", c_level),
           "layout": ("layout: divider and picture bar resize, sizes survive reload, list buttons on top, one fold per cue", c_layout),
           "preview": ("preview: stale config yields to previews newer than cut and completed Motion lock; config stays unchanged", c_preview),
           "capped": ("capped: clean ceiling, hand slider and toggle survive Send and reload", c_capped),
           "send": ("send: one press sends every sound, words fit at 360", c_send),
           "voice_only": ("voice_only: no config opens a plain empty state without raw errors", c_voice_only),
           "reload": ("reload: decisions come back from disk in a new browser", c_reload),
           "missing_files": ("missing_files: a sound whose file is gone is never called in", c_missing_files),
           "first_play": ("first_play: play once, press once: every sound is decoded, played and sent", c_first_play),
           "length_voice": ("length_voice: lengths reach the hit, typing starts on the mark, voice track only, levels under the voice", c_length_voice),
           "old_save": ("old_save: what an older board or Send left out stays out, also after a rename", c_old_save),
           "swap": ("swap: one swap changes only that sound; No sound here takes it out of the Send", c_swap),
           "group": ("group: quick pops are one row that swaps together; sounds have plain names", c_group),
           "one": ("one: go one by one, keep or swap each sound", c_one),
           "add": ("add: add a sound, copy it, remove the copy", c_add),
           "keys": ("keys: every keyboard shortcut still works", c_keys),
           "recut_keeps": ("recut_keeps: a re-cut never revives a removed sound, drops a kept one or doubles one", c_recut_keeps),
           "lost_state": ("lost_state: the last Send restores a lost board whole", c_lost_state),
           "sent_reload": ("sent_reload: a board opened again still shows its waiting Send", c_sent_reload),
           "plain_text": ("plain_text: file words are never run as markup", c_plain_text),
           "escape": ("escape: Esc goes back one level and keeps the hub's full view", c_escape),
           "bar_room": ("bar_room: the bottom bar never covers the page's end", c_bar_room),
           "last_edit": ("last_edit: a change made just before leaving is kept", c_last_edit),
           "stale_tab": ("stale_tab: an older window can't put a removed sound back", c_stale_tab),
           "saved_word": ("saved_word: Saved means the newest change is on disk", c_saved_word),
           "words_only_when_unknown": ("words_only_when_unknown: a taken-out sound stays with its moment, not its word", c_words_only_when_unknown),
           "retake": ("retake: a line swapped to another take keeps its removed and swapped sounds", c_retake),
           "old_send_recut": ("old_send_recut: a released Send on a shorter cut keeps nudges and still mixes", c_old_send_recut),
           "rights_change": ("rights_change: ticking the rights box counts as a change", c_rights_change),
           "open_writes_nothing": ("open_writes_nothing: opening a board writes nothing", c_open_writes_nothing),
           "done": ("done: every sub-page's button is Done; Send says only what is true", c_done),
           "fine": ("fine: shorter, longer, fade, voice and a music stop do their jobs", c_fine),
           "screens": ("screens: every screen fits at 360, 420, 900 and 1380 px with 44 px targets", c_screens),
           "recut": ("recut: a board made before a recut says so and refuses to play or send", c_recut),
           "reject_all": ("reject_all: no pop-up; one click changes nothing, a second takes every sound out", c_reject_all),
           "reset": ("reset: no pop-up; one click changes nothing, a second goes back to the proposals", c_reset),
           "writes_guard": ("writes_guard: boards.json lists sound-selection.json; selection.json is refused (403)", c_writes_guard),
           "tips": ("tips: long sound, doubled sound and closer-over-speech tips show and Send still works", c_tips),
           "hub_tab": ("hub_tab: inside the hub's iframe, a gain and nudge adjust saves and goes out on Send", c_hub_tab),
           "music": ("music: inside the hub's iframe, pick, preview, level, dip, rights tick and a free-track request "
                     "go out on Send and come back on reload", c_music),
           "carve": ("carve: defaults, Send, off, save/restore/reset, preset and peaking preview", c_carve),
           "beat_sync": ("beat_sync: inside the hub's iframe, beat-sync snaps the music start and near cues to a beat, "
                         "a hit plays peak_s early, Send and reload carry it, a null grid disables it", c_beat_sync)}
    try:
        if pick == "all":
            case("picture: preview selection and visible picture label", picture_case)
        for n in want:
            case(*fns[n])
    finally:
        for p in procs:
            if p.poll() is None:
                p.kill()
                p.wait(10)
            p.stdout.close()
        shutil.rmtree(scratch, ignore_errors=True)
    passed = sum(results)
    print(f"{passed} passed, {len(results) - passed} failed")
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
