"""A failed or unreadable sound step keeps what was there: the last good mix, its stems, the music row and credits.

  EDITOR_SE_HOME=<state> <state python> -X utf8 -I tests/editor/sound_keep_test.py [--case NAME]
Synthetic media only, in a temp folder; no network and no changes to the installed editor state.
"""
import argparse, contextlib, io, json, os, subprocess, sys, tempfile, time
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True
import numpy as np

S = Path(__file__).resolve().parents[2] / "plugins/editor-superengine/skills/reel-sound-pass/scripts"
sys.path.insert(0, str(S))
import _media as M
import bake, mix, music_pick

results = []


def ck(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  [%s]" % (detail,)), flush=True)
    results.append(bool(ok))


def write(path, obj):
    path.write_bytes((json.dumps(obj, indent=1) + "\n").encode("utf-8"))


def tone(seconds, amp=0.4):
    t = np.arange(round(seconds * M.SR)) / M.SR
    x = amp * np.sin(2 * np.pi * 1000 * t)
    return np.stack([x, x], 1).astype(np.float32)


def fixture(root):
    (root / "sfx").mkdir(parents=True)
    M.write_wav(root / "sfx/hit.wav", tone(0.6))
    M.write_wav(root / "sfx/silent.wav", np.zeros((7200, 2), np.float32))     # fails the mix's cue check
    (root / "work/renders").mkdir(parents=True)
    subprocess.run([M.ffmpeg(), "-v", "error", "-y", "-f", "lavfi", "-i", "color=s=32x32:r=30:d=3", "-f", "lavfi",
                    "-i", "sine=f=220:d=3", "-c:v", "mpeg4", "-c:a", "aac", "-shortest",
                    str(root / "work/renders/master-fixture.mp4")], check=True)


def send(root, file="hit.wav", gain=-6, **extra):
    write(root / "sound-selection.json",
          dict(cues=[dict(id="c1", file=file, time=1.0, beat="Beat", gain_db=gain, gain_by_hand=True)], **extra))


def run(root, fn, *argv):
    out = io.StringIO()
    with patch.object(mix, "workspace", return_value=(root.parent, root.parent)), \
         patch.object(bake, "workspace", return_value=(root.parent, root.parent)), \
         patch.object(music_pick, "workspace", return_value=(root.parent, root.parent)), contextlib.redirect_stdout(out):
        try:
            code = fn(list(argv) if fn is music_pick.main else ["--reel", root.name, *argv])
        except Exception as e:  # noqa: BLE001  (the script's own guard would turn this into exit 1)
            code = "%s: %s" % (type(e).__name__, e)
    return code, out.getvalue()


def files(folder):
    return {p.relative_to(folder).as_posix(): p.read_bytes() for p in sorted(folder.rglob("*")) if p.is_file()}


def case_mix_keep(root):
    send(root)
    code, said = run(root, mix.main, "--voice", "free")
    final, partials = root / "sound/final.mp4", lambda: list((root / "sound").glob("final*.partial.mp4"))
    ck("mix_keep: a good mix is delivered", code == 0 and final.is_file() and not partials(), (code, said))
    good = final.read_bytes()
    send(root, "silent.wav")
    code, said = run(root, mix.main, "--voice", "free")
    report = json.loads((root / "sound/mix-report.json").read_text(encoding="utf-8"))
    ck("mix_keep: a failed cue check leaves the last good final.mp4", code == 1 and report["pass"] is False
       and final.read_bytes() == good and not partials(), (code, report["pass"], final.read_bytes() == good, said))
    send(root, gain=-3)                                       # a different mix from the good one
    with patch.object(mix.mix_check, "check", side_effect=RuntimeError("stopped mid-check")):
        code, said = run(root, mix.main, "--voice", "free")
    ck("mix_keep: a mix stopped mid-check leaves the last good final.mp4 and no partial",
       code != 0 and final.read_bytes() == good and not partials(), (code, final.read_bytes() == good))


def case_bake_keep(root):
    send(root)
    code, said = run(root, bake.main)
    ck("bake_keep: a good bake is written", code == 0, said)
    before = files(root / "sound")
    send(root, "silent.wav")
    read_back = bake.decode

    def broken(path, *a):                                     # the summed stem comes back wrong from disk
        x = read_back(path, *a)
        return x + 0.5 if Path(path).name == "sum.wav" else x

    with patch.object(bake, "decode", broken):
        code, said = run(root, bake.main)
    after = files(root / "sound")
    ck("bake_keep: a failed check leaves the last good stems and placement", code == 1 and after == before,
       (code, sorted(k for k in set(before) | set(after) if before.get(k) != after.get(k)), said))


def case_unreadable(root):
    (root / "sound").mkdir()
    for name, text in (("music.json", '{"file": "song.mp3"}'), ("credits.txt", "credit line"),
                       ("sound/final.mp4", "last good mix")):
        (root / name).write_text(text, encoding="utf-8")
    before = {k: v for k, v in files(root).items() if not k.startswith(("sfx/", "work/"))}
    for what, bad in (("cut off", '{"cues": [ {"id": "c1",'), ("empty", ""), ("wrong-shape", "[]")):
        (root / "sound-selection.json").write_text(bad, encoding="utf-8")
        for name, fn, argv in (("mix", mix.main, ["--voice", "free"]), ("bake", bake.main, []),
                               ("music pick", music_pick.main, ["pick", root.name])):
            code, said = run(root, fn, *argv)
            after = {k: v for k, v in files(root).items() if not k.startswith(("sfx/", "work/"))}
            after.pop("sound-selection.json")
            ck("unreadable: %s stops on an unreadable (%s) Send with one line and keeps everything" % (name, what),
               code == 1 and after == before and len(said.strip().splitlines()) == 1 and "Send" in said,
               (code, sorted(set(before) ^ set(after)), said))


def case_late_send(root):
    send(root)
    sel, placement = root / "sound-selection.json", root / "sound/placement.json"
    hour_ago = time.time_ns() - 3600 * 10 ** 9
    os.utime(sel, ns=(hour_ago, hour_ago))
    level = bake.level_sfx.level

    def send_during_bake(*a, **kw):
        send(root, gain=-3)                                   # the user presses Send again mid-bake
        return level(*a, **kw)

    with patch.object(bake.level_sfx, "level", send_during_bake):
        code, said = run(root, bake.main)
    ck("late_send: placement.json carries the time of the Send it was made from", code == 0
       and abs(placement.stat().st_mtime_ns - hour_ago) < 1000 and sel.stat().st_mtime_ns > placement.stat().st_mtime_ns,
       (code, hour_ago, placement.stat().st_mtime_ns, sel.stat().st_mtime_ns))
    sel.unlink()
    code, said = run(root, bake.main)
    ck("late_send: a voice-only bake is dated now", code == 0 and placement.stat().st_mtime_ns > hour_ago + 10 ** 12,
       (code, said))


def case_first_send(root):
    level = bake.level_sfx.level

    def send_during_bake(*a, **kw):
        time.sleep(0.1)                                       # past the file clock's step
        send(root)                                            # the first Send ever, mid voice-only bake
        return level(*a, **kw)

    with patch.object(bake.level_sfx, "level", send_during_bake):
        code, said = run(root, bake.main)
    sel, placement = (root / "sound-selection.json").stat(), (root / "sound/placement.json").stat()
    ck("first_send: a first Send made during a voice-only bake stays newer than placement.json",
       code == 0 and sel.st_mtime_ns > placement.st_mtime_ns, (code, sel.st_mtime_ns - placement.st_mtime_ns))


def case_bake_cancel(root):
    send(root)
    run(root, bake.main)
    placement = root / "sound/placement.json"
    send(root, gain=-3)
    real, done = bake.shutil.copyfile, []

    def cancelled(src, dst):
        if done:
            raise KeyboardInterrupt                           # one stem is already new
        done.append(dst)
        return real(src, dst)

    with patch.object(bake.shutil, "copyfile", cancelled):
        try:
            run(root, bake.main)
        except KeyboardInterrupt:
            pass
    ck("bake_cancel: a bake stopped mid-copy leaves no placement.json claiming the stems",
       len(done) == 1 and not placement.exists(), (len(done), placement.exists()))
    code, said = run(root, bake.main)
    ck("bake_cancel: the next bake writes it again", code == 0 and placement.is_file(), said)


def case_mix_cancel(root):
    report = lambda: json.loads((root / "sound/mix-report.json").read_text(encoding="utf-8"))
    final = root / "sound/final.mp4"
    send(root)
    run(root, mix.main, "--voice", "free")
    good = final.read_bytes()
    with patch.object(mix, "recording_loudness", return_value=-90.0):   # stops before anything changes
        run(root, mix.main, "--voice", "free")
    ck("mix_cancel: a mix refused at the door keeps the passing report", report()["pass"] is True, report())
    send(root, gain=-3)
    with patch.object(mix, "clean_voice", side_effect=KeyboardInterrupt):     # cancelled after the bake
        try:
            run(root, mix.main, "--voice", "free")
        except KeyboardInterrupt:
            pass
    ck("mix_cancel: a mix cancelled after its bake no longer says the old final.mp4 passed",
       report()["pass"] is False and final.read_bytes() == good, (report().get("pass"), final.read_bytes() == good))


def case_mix_open(root):
    report = lambda: json.loads((root / "sound/mix-report.json").read_text(encoding="utf-8"))
    final = root / "sound/final.mp4"
    send(root)
    run(root, mix.main, "--voice", "free")
    old = final.read_bytes()
    send(root, gain=-3)
    with open(final, "rb"):                                   # a player holding the last mix (Windows: no rename)
        code, said = run(root, mix.main, "--voice", "free")
    ck("mix_open: a new mix is delivered while final.mp4 is being played", code == 0 and report()["pass"] is True
       and final.read_bytes() != old and not list((root / "sound").glob("final*.partial.mp4")), (code, said))
    old = final.read_bytes()
    send(root, gain=-9)
    with patch.object(mix.rt, "promote", side_effect=OSError("final.mp4 couldn't be replaced. It is kept.")):
        code, said = run(root, mix.main, "--voice", "free")
    kept = list((root / "sound").glob("final*.partial.mp4"))
    ck("mix_open: when it can't be replaced, the finished mix is kept and the report does not claim a pass",
       code == 1 and report()["pass"] is False and len(kept) == 1 and final.read_bytes() == old
       and "couldn't be replaced" in said, (code, report()["pass"], kept, said))


CASES = {"mix_open": case_mix_open, "first_send": case_first_send, "bake_cancel": case_bake_cancel, "mix_cancel": case_mix_cancel,
         "late_send": case_late_send, "mix_keep": case_mix_keep, "bake_keep": case_bake_keep, "unreadable": case_unreadable}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--case", choices=sorted(CASES), action="append")
    a = ap.parse_args()
    for name in a.case or sorted(CASES):
        with tempfile.TemporaryDirectory(prefix="sound-keep-") as tmp:
            root = Path(tmp) / "reel"
            try:
                fixture(root)
                CASES[name](root)
            except Exception as e:  # noqa: BLE001  (a crash is a failed case)
                ck("%s: ran without crashing" % name, False, "%s: %s" % (type(e).__name__, e))
    print("%d passed, %d failed" % (sum(results), len(results) - sum(results)))
    return 0 if results and all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
