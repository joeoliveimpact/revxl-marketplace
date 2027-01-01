"""Prepare own or downloaded AI clips without audio, and log their exact bytes.

  <editor python> -X utf8 -I broll_ingest.py <reel_dir>
"""
import argparse
import hashlib
import importlib.util
import json
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path

SKILLS = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(SKILLS / "_shared"))
sys.path.insert(0, str(SKILLS / "_shared" / "checks"))
sys.path.insert(0, str(SKILLS / "reel-canvas-build" / "scripts"))
import runtime as rt
import gpu
import footage_check
import cutout
import fps
from win_encoding import ensure_utf8_output


def first_cuts(name):
    path = SKILLS / "reel-first-cuts" / "scripts" / (name + ".py")
    spec = importlib.util.spec_from_file_location("broll_" + name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


render = first_cuts("render")
probe = first_cuts("probe")
VIDEOS = {".mp4", ".mov", ".m4v", ".mkv", ".avi", ".webm", ".mts", ".m2ts", ".mpg", ".mpeg"}
STILLS = {".png", ".jpg", ".jpeg", ".webp"}
# AI tools can leave a lighter strip along a picture's edge, so the outermost 1% of each side of an AI picture is
# never shown. A user's own pictures and videos are not cropped.
AI_TRIM = "crop=trunc(iw*.98/2)*2:trunc(ih*.98/2)*2"


def still_framing(width, height):
    """(how, filter) to make a picture a 1080x1920 clip with no black anywhere: cropped to cover when little is lost,
    else whole over a blurred, darker copy of itself."""
    shape = (width / height) / (9 / 16)
    cover = "scale=1080:1920:force_original_aspect_ratio=increase:force_divisible_by=2:flags=lanczos,crop=1080:1920"
    if min(shape, 1 / shape) >= .7:
        return "cover", cover
    return "fill", ("split=2[back][front];"
                    f"[back]{cover},gblur=sigma=40,eq=brightness=-0.15[under];"
                    "[front]scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos[top];"
                    "[under][top]overlay=(W-w)/2:(H-h)/2")


def trim_picture(ffmpeg, src, dst):
    """The reel's own copy of an AI picture, without its outermost edge; it gets its name only when whole."""
    fd, temp_name = tempfile.mkstemp(prefix=".broll-", suffix=dst.suffix, dir=dst.parent)
    os.close(fd)
    partial = Path(temp_name)
    try:
        keep = ["-lossless", "1"] if dst.suffix == ".webp" else ["-q:v", "2"]
        if subprocess.run([str(ffmpeg), "-v", "error", "-y", "-i", str(src), "-vf", AI_TRIM, "-frames:v", "1", *keep,
                           str(partial)], capture_output=True, env=rt.python_env()).returncode:
            raise ValueError("the picture could not be prepared")
        os.replace(partial, dst)
    finally:
        partial.unlink(missing_ok=True)


def hold_frames(reel, rate):
    state = reel / "beat-map.state.json"
    if state.is_file():
        beats = json.loads(state.read_text(encoding="utf-8")).get("beats", [])
        if beats:   # never under 10 s: a line made longer by a new cut still holds its photo
            return max(round(10 * rate), *(b["end_f"] - b["start_f"] for b in beats))
    return round(10 * rate)


def numbered(beats):
    """(line number, beat) as the board counts them: a card lying over a line is part of that line."""
    def over(a, b):
        return a.get("start_f", 0) < b.get("end_f", 0) and b.get("start_f", 0) < a.get("end_f", 0)

    card = lambda b: b.get("layout") == "overlay" and any(  # noqa: E731
        o.get("layout") != "overlay" and over(o, b) for o in beats)
    mains = [b for b in beats if not card(b)]
    for beat in beats:
        yield next(n for n, m in enumerate(mains, 1) if m is beat or card(beat) and m.get("layout") != "overlay"
                   and over(m, beat)), beat


def used_by(reel, clip):
    """The lines (numbers) that show this picture or ask for it by name."""
    def read(rel):
        try:
            return json.loads((reel / rel).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
    marks = [json.dumps(clip[k]) for k in ("ledger_id", "src", "picture", "picture_id") if clip.get(k)]
    shows = lambda part: any(m in json.dumps(part) for m in marks)  # noqa: E731
    lines, ids = set(), {}
    for rel in ("beat-map.state.json", "beat-map-selection.json"):
        beats = list(numbered(read(rel).get("beats", [])))
        ids = ids or {b.get("id"): n for n, b in beats}
        lines |= {n for n, b in beats if shows([b.get("broll"), b.get("scene")])}
    lines |= {n for n, row in enumerate(read("work/auto-pick.json").get("beats", []), 1)
              if shows([row["pick"].get("broll"), row["pick"].get("scene")])}
    for bid, entry in read("work/line-jobs.json").items():
        files = entry.get("files") if isinstance(entry, dict) else None
        if clip["name"] in [Path(str(f)).name for f in files or []] and (bid in ids or not ids):
            lines.add(ids[bid] if ids else f"{bid} of the picture plan")   # no map yet: no line number to give
    return sorted(lines, key=str)


def save_clips(out, doc):
    tmp = out.with_suffix(".json.tmp")
    tmp.write_bytes((json.dumps(doc, indent=1) + "\n").encode("utf-8"))
    os.replace(tmp, out)


def retire(reel, names):
    """Take replaced AI pictures off the board and out of the picks. No file and no ledger row is removed."""
    out = reel / "broll" / "clips.json"
    doc = json.loads(out.read_text(encoding="utf-8"))
    code = 0
    for name in names:
        found = [c for c in doc["clips"] if Path(name).name in (c["name"], Path(c["src"]).name)]
        lines = sorted({n for c in found for n in used_by(reel, c)}, key=str)
        if not found:
            why = "no clip or picture has that name"
        elif any(c.get("origin") != "ai" for c in found):
            why = "it is theirs, not one AI made; they take it out of the broll folder themselves"
        elif lines:
            why = "it is still on line " + ", ".join(map(str, lines)) + "; give that line another picture first"
        else:
            for c in found:
                c["retired"] = True
            print(f"retired {name}: off the board and out of the picks; its files stay where they are")
            continue
        print(f"not retired {name}: {why}")
        code = 1
    save_clips(out, doc)
    return code


def reuse(reel, request_sha256):
    try:
        clips = json.loads((reel / "broll/clips.json").read_text(encoding="utf-8"))["clips"]
        ledger = footage_check.rows(reel)
        for clip in clips:
            if clip.get("origin") != "ai" or clip.get("request_sha256") != request_sha256:
                continue
            path = reel / clip["src"]
            matches = [r for r in ledger if r.get("id") == clip["ledger_id"] and
                       footage_check.normalized(footage_check.locate(reel, r)) ==
                       footage_check.normalized(path)]
            if (len(matches) == 1 and matches[0].get("role") == "broll" and
                    matches[0].get("origin") == "ai" and clip.get("job_id") and
                    matches[0].get("job_id") == clip["job_id"] and path.is_file() and
                    footage_check.digest(path) == matches[0]["sha256"]):
                if clip.pop("retired", None):  # asked for again: back on the board
                    out = reel / "broll" / "clips.json"
                    doc = json.loads(out.read_text(encoding="utf-8"))
                    for c in doc["clips"]:
                        if c["ledger_id"] == clip["ledger_id"]:
                            c.pop("retired", None)
                    save_clips(out, doc)
                print(f"reuse: {clip['ledger_id']} {clip['src']} (job {clip['job_id']})")
                return 0
    except (OSError, ValueError, KeyError, TypeError):
        pass
    print("no earlier AI clip for this exact request")
    return 1


def ingest(reel, ai=None, job_id=None, request_sha256=None, made_by=None):
    cuts = reel / "work" / "cuts.json"
    if not cuts.is_file():
        print("cut the reel first")
        return 1
    cut = json.loads(cuts.read_text(encoding="utf-8"))
    rate = fps.as_fraction(cut["fps"])
    raw = None if cut.get("takes") else json.loads(
        (reel / "work/probe.json").read_text(encoding="utf-8"))["input"]
    recordings = {}
    for use in footage_check.cut_uses(cut, raw):
        recording = footage_check.asset(reel, use["path"])
        if not recording.is_file():
            print(f"your recording {recording.name} is missing; restore it before adding B-roll")
            return 1
        recordings[footage_check.normalized(recording)] = recording
    try:
        ffmpeg, ffprobe = rt.tool("ffmpeg"), rt.tool("ffprobe")
        if not all(Path(p).is_file() for p in (ffmpeg, ffprobe)):
            raise OSError()
    except (KeyError, OSError, ValueError):
        print(render.SETUP)
        return 1
    probe.FFMPEG, probe.FFPROBE = ffmpeg, ffprobe
    folder = reel / "broll"
    out = folder / "clips.json"
    previous = json.loads(out.read_text(encoding="utf-8"))["clips"] if out.is_file() else []
    logged = {footage_check.normalized(footage_check.locate(reel, row))
              for row in footage_check.rows(reel)}
    for key, recording in recordings.items():
        if key not in logged:
            footage_check.add(reel, recording, role="aroll", origin="own", licence="own")
            print(f"logged your recording {recording.name} in the footage list, so B-roll and the final can check it")
    dest = folder / "ingested"
    dest.mkdir(parents=True, exist_ok=True)
    # An own scan refreshes own clips; adding one paid clip preserves every other pick.
    clips = list(previous) if ai else [c for c in previous if c.get("origin") == "ai"]
    stems = set()
    sources = [ai] if ai else sorted(folder.iterdir())
    failed = False
    for src in sources:
        if not src.is_file() or (not ai and src.suffix.lower() not in VIDEOS | STILLS):
            continue
        still = src.suffix.lower() in STILLS
        if src.stem.casefold() in stems:
            print(f"skipped {src.name}: another clip has this name; give it a different name")
            continue
        stems.add(src.stem.casefold())
        dst = dest / ((("ai-" + request_sha256) if ai else src.stem) + ".mp4")
        partial = None
        try:
            ledger = footage_check.rows(reel)
            matches = [r for r in ledger if footage_check.normalized(footage_check.locate(reel, r)) ==
                       footage_check.normalized(dst)]
            if dst.exists():
                sha = footage_check.digest(dst)
                # add() dedupes bytes across paths. Keep its canonical path, never invent a second row.
                if not matches:
                    matches = [r for r in ledger if r.get("sha256") == sha]
                if len(matches) != 1 or sha != matches[0]["sha256"]:
                    print(f"skipped {src.name}: the prepared clip changed after it was logged; restore it before adding clips")
                    failed = True
                    continue  # never silently bless changed bytes or create duplicate ledger paths
                ident = matches[0]["id"]
            else:
                facts = probe.video_facts(src)
                if not facts.get("width"):
                    raise ValueError("the video could not be read")
                if still:
                    frames = hold_frames(reel, rate)
                    duration = frames / float(rate)
                else:
                    info = json.loads(fps._ffprobe(src, ffprobe, ["-select_streams", "v:0", "-show_entries",
                                                                "stream=duration:format=duration", "-of", "json"], "duration"))
                    stream_duration = (info.get("streams") or [{}])[0].get("duration")
                    duration = float(stream_duration if stream_duration not in (None, "N/A") else
                                     (info.get("format") or {}).get("duration", 0))
                if not math.isfinite(duration) or duration <= 0:
                    raise ValueError("the video duration could not be read")
                framing = ([*([AI_TRIM] if ai else []), still_framing(*cutout.frame_size(src))[1]] if still else
                           ["scale=1080:1920:force_original_aspect_ratio=increase:force_divisible_by=2:flags=lanczos"])
                filters = [f"fps={rate}", *framing, "setsar=1", *render.tonemap(facts), cutout.BT709_VF]
                fd, temp_name = tempfile.mkstemp(prefix=".broll-", suffix=".mp4", dir=dest)
                os.close(fd)
                partial = Path(temp_name)
                result = subprocess.run([str(ffmpeg), "-v", "error", "-y",
                                         *(["-loop", "1", "-framerate", str(rate)] if still else []),
                                         "-i", str(src), "-map", "0:v:0", "-an",
                                         "-sn", "-dn", "-vf", ",".join(filters), "-fps_mode", "cfr", *gpu.h264(8, "fast"),
                                         "-pix_fmt", "yuv420p", *cutout.TAGS,
                                         *(["-frames:v", str(frames)] if still else []),
                                         str(partial)], capture_output=True, env=rt.python_env())
                if result.returncode:
                    raise ValueError("the video could not be prepared")
                if not cutout.cfr_close_enough(duration * float(rate), fps.frame_count(partial)):
                    raise ValueError("the prepared clip's frame count does not match its duration")
                os.replace(partial, dst)
                ident = footage_check.add(reel, dst, role="broll", origin="ai" if ai else "own",
                                          licence=("ai: " + made_by if made_by else
                                                   "ai: higgsfield (client's own plan)") if ai else "own",
                                          job_id=job_id if ai else None)
            row = next(r for r in footage_check.rows(reel) if r["id"] == ident)
            # Byte deduplication must never present own footage as AI, or attach another job's id.
            if row.get("origin") != ("ai" if ai else "own") or (ai and
                    (row.get("role") != "broll" or row.get("job_id") != job_id)):
                raise ValueError("the prepared clip belongs to a different footage entry")
            logged = footage_check.locate(reel, row).resolve()
            rel = logged.relative_to(reel).as_posix()
            if not logged.is_file() or footage_check.digest(logged) != row["sha256"]:
                raise ValueError("the logged clip is missing or changed")
            if any(c["ledger_id"] == ident for c in clips) and not ai:
                print(f"reused {src.name}: the same clip is already in the picker")
                continue
            if still:  # the picture itself is listed too, so it can fill a graphic's picture slot
                original = src
                if ai:  # an AI picture may have been downloaded anywhere: keep a copy inside the reel
                    original = dest / ("ai-" + request_sha256 + src.suffix.lower())
                    if not original.is_file():
                        trim_picture(ffmpeg, src, original)
                picture_id = footage_check.add(reel, original, role="broll", origin=row["origin"],
                                               licence=row["licence"], job_id=job_id if ai else None)
                listed = next(r for r in footage_check.rows(reel) if r["id"] == picture_id)
                picture = footage_check.locate(reel, listed).resolve().relative_to(reel).as_posix()
            width, height = cutout.frame_size(logged)
            clip = dict(ledger_id=ident, src=rel, name=src.name, origin="ai" if ai else "own",
                        frames=fps.frame_count(logged), width=width, height=height)
            if still:
                clip.update(still=True, picture=picture, picture_id=picture_id,
                            framing=still_framing(*cutout.frame_size(src))[0])
            if ai:
                clip.update(job_id=job_id, request_sha256=request_sha256)
            existing = next((i for i, c in enumerate(clips) if c["ledger_id"] == ident), None)
            if existing is None:
                clips.append(clip)
            else:
                clips[existing] = clip
        except (OSError, ValueError, KeyError, TypeError, cutout.CutoutError):
            print(f"skipped {src.name}: the video could not be read or prepared")
            failed = True
        finally:
            if partial is not None:
                partial.unlink(missing_ok=True)
    if ai and failed:
        return 1
    save_clips(out, {"fps": float(rate), "clips": clips})
    print(f"Ready: {len(clips)} B-roll clips. Pick them on the Beat Map tab, then Send.")
    return 0


def main():
    ensure_utf8_output()
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("reel_dir")
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--ai", type=Path)
    mode.add_argument("--reuse", type=Path)
    mode.add_argument("--retire", nargs="+", metavar="NAME", help="replaced AI pictures no line uses")
    ap.add_argument("--job-id")
    ap.add_argument("--request", type=Path)
    ap.add_argument("--made-by", help="with --ai: the other tool that made it")
    args = ap.parse_args()
    try:
        made_by = None
        if args.made_by is not None:
            made_by = " ".join(args.made_by.split())
            if args.ai is None or not made_by or args.job_id or args.request is not None:
                print("name the tool with --ai and --made-by alone; a job id and request file are for Higgsfield")
                return 1
        if args.ai is not None:
            if not made_by and (not args.job_id or not args.job_id.strip() or args.request is None):
                print("adding an AI clip needs both its job id and request file, or --made-by for another tool's")
                return 1
            if not args.ai.is_file():
                print("the downloaded AI clip is missing; restore it before adding it")
                return 1
        request_sha256 = None
        # Another tool hands over no request: the file itself stands for it.
        request = args.reuse if args.reuse is not None else args.ai if made_by else args.request
        if request is not None:
            try:
                request_sha256 = hashlib.sha256(request.read_bytes()).hexdigest()
            except OSError:
                print("the request file could not be read; restore it and try again")
                return 1
        reel = Path(args.reel_dir).resolve()
        if args.retire is not None:
            return retire(reel, args.retire)
        if args.reuse is not None:
            return reuse(reel, request_sha256)
        job_id = args.job_id
        if made_by:
            if any(r.get("sha256") == request_sha256 and r.get("origin") != "ai" for r in footage_check.rows(reel)):
                print("this file is already listed as their own, so it can't be added as AI; take it out of the "
                      "footage list first")
                return 1
            job_id = f"{made_by}-{request_sha256[:12]}"
        return ingest(reel, args.ai, job_id, request_sha256, made_by)
    except (OSError, ValueError, KeyError, TypeError):
        print("The B-roll step could not read the reel or its footage ledger; check them and try again.")
        return 1


if __name__ == "__main__":
    sys.exit(main())
